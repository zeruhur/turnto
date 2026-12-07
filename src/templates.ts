// Print templates. A template is a folder with lib.typ (the Typst functions of the
// template interface) and template.json (its default page size, margin and the
// length under which a section is kept on one page).

import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lengthMm } from "./analysis/page.js";

export interface TemplateInfo {
  name: string;
  description: string;
  /** Folder of the template. */
  dir: string;
  /** Path of lib.typ. */
  lib: string;
  /** Page size used when the book does not set `page`. */
  page: string;
  /** Margin on every side, in millimetres. */
  margin: number;
  /** Sections shorter than this (in characters of source) are printed as unbreakable blocks. */
  keepChars: number;
}

export const DEFAULT_TEMPLATE = "classic";

/** Folder of the templates that come with Turnto, from the sources or from dist. */
export function builtinTemplatesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of ["../templates", "../../templates"]) {
    const dir = resolve(here, p);
    if (existsSync(join(dir, DEFAULT_TEMPLATE, "lib.typ"))) return dir;
  }
  throw new Error("the templates folder was not found");
}

/**
 * Finds a template by name ("classic", "pocket") or by path to a folder, relative to the book.
 * Throws an Error with a message for the author when the template cannot be used.
 */
export function loadTemplate(name: string = DEFAULT_TEMPLATE, bookDir: string = process.cwd()): TemplateInfo {
  const isPath = name.includes("/") || name.includes("\\") || name.startsWith(".");
  const dir = isPath ? (isAbsolute(name) ? name : resolve(bookDir, name)) : join(builtinTemplatesDir(), name);
  const lib = join(dir, "lib.typ");
  if (!existsSync(lib)) {
    throw new Error(isPath ? `template folder '${name}' has no lib.typ` : `unknown template '${name}' (templates: classic, pocket, or the path to a folder)`);
  }
  let raw: Record<string, unknown> = {};
  const info = join(dir, "template.json");
  if (existsSync(info)) {
    try {
      raw = JSON.parse(readFileSync(info, "utf8")) as Record<string, unknown>;
    } catch {
      throw new Error(`template.json of template '${name}' is not valid JSON`);
    }
  }
  const margin = typeof raw.margin === "string" ? lengthMm(raw.margin) : null;
  if (raw.margin !== undefined && margin === null) throw new Error(`template '${name}': margin must be a length such as 15mm`);
  return {
    name: typeof raw.name === "string" ? raw.name : name,
    description: typeof raw.description === "string" ? raw.description : "",
    dir,
    lib,
    page: typeof raw.page === "string" ? raw.page : "a5",
    margin: margin ?? 15,
    keepChars: typeof raw.keep_chars === "number" ? raw.keep_chars : 1400,
  };
}
