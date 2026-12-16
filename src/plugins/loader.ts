// Experimental whole-book backends (API 1): a trusted module, chosen on the command line,
// that parses, checks and builds the web version of a book instead of the core.
// See "Experimental: whole-book backends" in section 9 of the specification.

import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";
import { frontMatter } from "../parser/parser.js";

export interface BackendContext {
  metadata: Record<string, unknown>;
  draftTargets: string[] | null;
}

export interface Report {
  /** Problems that stop the build; any value but 0 means no output. */
  blocked: number;
  warnings: string[];
  [key: string]: unknown;
}

/** Experimental whole-book backend. Never import code selected by a manuscript. */
export interface Backend<T = unknown> {
  api: 1;
  name: string;
  /** Block names the backend reads, each prefixed with its name: `NAME-...`. */
  blocks: string[];
  /** Declared for the future block contract; the core does not use it yet. */
  schema: object;
  /** Declared for the future block contract; the core does not use it yet. */
  typst: string;
  supportsDraft?: boolean;
  parse(source: string, entry: string, context: BackendContext): T;
  check(book: T): Report;
  html(book: T): string;
}

/** Checks that a module exports a complete backend of API 1 (E017). */
export function validateBackend(value: unknown): Backend {
  const p = value as Backend;
  if (!p || p.api !== 1 || typeof p.name !== "string" || !/^[a-z][a-z0-9-]*$/.test(p.name)
    || !Array.isArray(p.blocks) || !p.blocks.length || new Set(p.blocks).size !== p.blocks.length
    || !p.blocks.every((b) => typeof b === "string" && b.startsWith(p.name + "-") && /^[a-z][a-z0-9-]+$/.test(b))
    || !p.schema || typeof p.schema !== "object" || Array.isArray(p.schema) || !Object.keys(p.schema).length
    || typeof p.typst !== "string" || !p.typst.trim()
    || [p.parse, p.check, p.html].some((fn) => typeof fn !== "function")) {
    throw new Error("E017: the module is not a complete plugin backend of API 1");
  }
  return p;
}

/** The plugin names a book declares in its metadata, read with the rules of the parser. */
export function declaredPlugins(source: string): unknown {
  const front = frontMatter(source);
  if (!front) return undefined;
  try {
    return (parseYaml(front.yaml) as { plugins?: unknown } | null)?.plugins;
  } catch {
    return undefined;
  }
}

/**
 * Loads the backend a book needs. The book must declare exactly one plugin (E018), checked
 * before any code is imported; the module must be a valid backend (E017) with that name (E018).
 * Module paths and package names resolve from the working directory.
 */
export async function loadBackend(specifier: string, source: string): Promise<Backend> {
  declaredBackend(source);
  const require = createRequire(resolve("turnto-loader.cjs"));
  const file = require.resolve(specifier);
  return useBackend((await import(pathToFileURL(file).href)).default, source);
}

/** The one plugin name a backend book declares (E018 otherwise). Checked before any code is imported. */
export function declaredBackend(source: string): string {
  const names = declaredPlugins(source);
  if (!Array.isArray(names) || names.length !== 1 || typeof names[0] !== "string")
    throw new Error("E018: the book must declare exactly one plugin in its metadata (plugins: [name])");
  return names[0];
}

/** Checks an imported module as the backend of a book: complete (E017) and with the declared name (E018). */
export function useBackend(value: unknown, source: string): Backend {
  const name = declaredBackend(source);
  const backend = validateBackend(value);
  if (backend.name !== name) throw new Error(`E018: the book declares the plugin '${name}', but the module is '${backend.name}'`);
  return backend;
}

/** Draft mode is opt-in on both sides. A backend must verify the actual missing references. */
export function backendContext(source: string, backend: Backend, draft: boolean): BackendContext {
  const metadata = parseYaml(frontMatter(source)!.yaml);
  const ids = metadata.draft_targets;
  if (!draft) {
    if (ids !== undefined) throw new Error("E020: the book has draft_targets: remove them for a release, or build with --draft");
    return { metadata, draftTargets: null };
  }
  if (backend.supportsDraft !== true) throw new Error(`E020: the backend '${backend.name}' does not support --draft`);
  // Section ids start with a letter (ID in the grammar of section 15).
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== "string" || !/^[A-Za-z][A-Za-z0-9_]*$/.test(id)))
    throw new Error("E020: --draft needs draft_targets, a non-empty list of distinct section ids");
  return { metadata, draftTargets: ids };
}
