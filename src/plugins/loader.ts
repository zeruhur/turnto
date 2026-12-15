import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";

export interface Report {
  blocked: number;
  warnings: string[];
  [key: string]: unknown;
}

/** Experimental whole-book backend. Never import code selected by a manuscript. */
export interface Backend<T = unknown> {
  api: 1;
  name: string;
  blocks: string[];
  schema: object;
  typst: string;
  parse(source: string, entry: string): T;
  check(book: T): Report;
  html(book: T): string;
}

export function validateBackend(value: unknown): Backend {
  const p = value as Backend;
  if (!p || p.api !== 1 || typeof p.name !== "string" || !/^[a-z][a-z0-9-]*$/.test(p.name)
    || !Array.isArray(p.blocks) || !p.blocks.length || new Set(p.blocks).size !== p.blocks.length
    || !p.blocks.every(b => typeof b === "string" && b.startsWith(p.name + "-") && /^[a-z][a-z0-9-]+$/.test(b))
    || !p.schema || typeof p.schema !== "object" || Array.isArray(p.schema) || !Object.keys(p.schema).length
    || typeof p.typst !== "string" || !p.typst.trim()
    || [p.parse, p.check, p.html].some(fn => typeof fn !== "function")) {
    throw new Error("E006: invalid plugin backend (expected API 1)");
  }
  return p;
}

export async function loadBackend(specifier: string, source: string): Promise<Backend> {
  const header = /^---\r?\n([\s\S]*?)^---\r?$/m.exec(source);
  const names = header?.index === 0 && parse(header[1]!)?.plugins;
  if (!Array.isArray(names) || names.length !== 1 || typeof names[0] !== "string")
    throw new Error("E006: declare exactly one plugin in the book metadata");
  const require = createRequire(resolve("turnto-loader.cjs"));
  const file = require.resolve(specifier);
  const backend = validateBackend((await import(pathToFileURL(file).href)).default);
  if (backend.name !== names[0]) throw new Error("E006: plugin name does not match the book");
  return backend;
}
