import { describe, expect, it } from "vitest";
import { buildHtml, checkBook, numberSections } from "../../src/index.js";

// The performance criteria of the MVP (check under 1 s, PDF under 10 s for 400 sections) are measured with the
// built CLI and recorded in docs/spec.md; this test only checks that the book stays valid and has 400 sections.
describe("The Long Road: 400 sections", () => {
  const { book, diagnostics } = checkBook("tests/books/large/large.turn", {});
  it("checks with no errors and no warnings", () => {
    expect(diagnostics.items).toEqual([]);
  });
  it("has 400 numbered sections, from the start at 1 to the victory at 400", () => {
    const n = numberSections(book, { seed: 1 });
    expect(n.printed).toBe(400);
    expect(n.numbers.s001).toBe(1);
    expect(n.numbers.victory).toBe(400);
    expect(n.adjacent).toEqual([]);
  });
  it("builds the HTML player", () => {
    expect(buildHtml(book, numberSections(book, { seed: 1 })).length).toBeGreaterThan(100_000);
  });
});
