import { readFileSync } from "node:fs";
import { parseBook } from "../../src/index.js";

/** Parses an in-memory book. Extra files can be given for @include. */
export function parseText(text: string, files: Record<string, string> = {}) {
  const all: Record<string, string> = { "book.turn": text, ...files };
  return parseBook("book.turn", (p) => {
    const key = Object.keys(all).find((k) => p === k || p.endsWith("/" + k));
    if (key === undefined) throw new Error(`no such file ${p}`);
    return all[key]!;
  });
}

export function parseFile(path: string) {
  return parseBook(path, (p) => readFileSync(p, "utf8"));
}

export const HEAD = "---\nturnto: 0.1\ntitle: Test\n---\n\n";

export function codes(result: ReturnType<typeof parseText>): string[] {
  return result.diagnostics.items.map((d) => d.code);
}
