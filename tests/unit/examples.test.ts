import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildHtml, checkBook, numberSections } from "../../src/index.js";

const dir = "examples/gamebookformat";
const expected = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8")) as Record<string, string[]>;

describe("gamebookformat examples rewritten in Turnto", () => {
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".turn")).sort()) {
    it(`${name}: no errors, the expected warnings, and an HTML build`, () => {
      const { book, diagnostics } = checkBook(join(dir, name), {});
      const got = diagnostics.items.map((d) => `${d.code} ${d.section ?? d.element ?? ""}`.trim()).sort();
      expect(got).toEqual(expected[name]);
      const html = buildHtml(book, numberSections(book, { seed: 1 }));
      expect(html).toContain(book.meta.title);
    });
  }
});

describe("The Bridge over the Varno, in English and in Italian", () => {
  it("has the same three planted defects in both languages, and Italian sentences in Italian", () => {
    const codes = (file: string) => checkBook(file, {}).diagnostics.items.map((d) => d.code).sort();
    expect(codes("examples/varno-it.turn")).toEqual(codes("examples/varno.turn"));
    expect(codes("examples/varno.turn")).toEqual(["W103", "W105", "W106"]);
    const { book } = checkBook("examples/varno-it.turn", {}, 0);
    const html = buildHtml(book, numberSections(book, { seed: 1 }));
    expect(html).toContain('lang="it"');
  });
});
