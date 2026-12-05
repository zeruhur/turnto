import { describe, expect, it } from "vitest";
import { forOutput, numberSections } from "../../src/index.js";
import { HEAD, parseFile, parseText } from "./helpers.js";

function book(text: string, shuffle = "jukebox") {
  const r = parseText(HEAD.replace("---\n\n", `shuffle: ${shuffle}\n---\n\n`) + text);
  expect(r.diagnostics.items).toEqual([]);
  return r.book;
}

const chain = (n: number) =>
  "# s0\n@start\n-> s1\n" + Array.from({ length: n - 1 }, (_, i) => `# s${i + 1}\n${i + 2 < n ? `-> s${i + 2}` : "@end victory"}\n`).join("");

describe("numbering", () => {
  it("gives every section a distinct number from 1 to N, with the start at 1", () => {
    const b = book(chain(30));
    const n = numberSections(b, { seed: 1 });
    expect(Object.values(n.numbers).sort((a, c) => a - c)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(n.numbers.s0).toBe(1);
    expect(n.printed).toBe(30);
  });
  it("keeps source order with shuffle: none", () => {
    const n = numberSections(book(chain(5), "none"), { seed: 1 });
    expect(n.numbers).toEqual({ s0: 1, s1: 2, s2: 3, s3: 4, s4: 5 });
  });
  it("avoids references between adjacent numbers with jukebox", () => {
    const n = numberSections(book(chain(40)), { seed: 3 });
    expect(n.adjacent).toEqual([]);
  });
  it("is repeatable for the same seed", () => {
    const b = book(chain(20));
    expect(numberSections(b, { seed: 9 }).numbers).toEqual(numberSections(b, { seed: 9 }).numbers);
    expect(numberSections(b, { seed: 9 }).numbers).not.toEqual(numberSections(b, { seed: 10 }).numbers);
  });
  it("respects @fixed and the lock file", () => {
    const b = book(chain(10).replace("# s9\n", "# s9\n@fixed 10\n"));
    const n = numberSections(b, { seed: 1, lock: { s3: 7 } });
    expect(n.numbers.s9).toBe(10);
    expect(n.numbers.s3).toBe(7);
  });
  it("keeps locked numbers when sections are added", () => {
    const before = numberSections(book(chain(10)), { seed: 1 });
    const after = numberSections(book(chain(10).replace("@end victory", "-> extra\n# extra\n@end victory")), { seed: 1, lock: before.numbers });
    for (const [id, num] of Object.entries(before.numbers)) expect(after.numbers[id]).toBe(num);
    expect(after.numbers.extra).toBe(11);
  });
  it("numbers one copy of a generic section per caller", () => {
    const b = book("# s\n@start\n-> g\n-> t\n# t\n-> g\n# g\n@generic\n-> return\n");
    const n = numberSections(b, { seed: 1 });
    expect(Object.keys(n.numbers).sort()).toEqual(["g@s", "g@t", "s", "t"]);
  });
  it("puts @only html sections after the printed ones, and removes choices to them in the PDF", () => {
    const b = book("# s\n@start\n-> web\n-> e\n# web\n@only html\n-> s\n# e\n@end victory\n");
    const n = numberSections(b, { seed: 1 });
    expect(n.printed).toBe(2);
    expect(n.numbers.web).toBe(3);
    const pdf = forOutput(b, "pdf");
    expect(pdf.sections.map((s) => s.id)).toEqual(["s", "e"]);
    const exit = pdf.sections[0]!.exit;
    expect(exit?.type === "choices" && exit.choices.map((c) => c.target)).toEqual(["e"]);
  });
  it("numbers The Salt Road: 36 printed sections, the web-only notice board after them", () => {
    const { book: salt } = parseFile("tests/books/salt-road/salt-road.turn");
    const n = numberSections(salt, { seed: 1 });
    expect(n.printed).toBe(36);
    expect(n.numbers.notice_board).toBe(37);
    expect(n.numbers.start).toBe(1);
    expect(["shrine@market", "shrine@crossroads", "shrine@hill_fort"].every((k) => n.numbers[k] !== undefined)).toBe(true);
  });
});

describe("the victory ending", () => {
  it("takes the last number when it is the only one", () => {
    const n = numberSections(book(chain(30)), { seed: 1 });
    expect(n.numbers.s29).toBe(30);
  });
  it("keeps its @fixed number, and is not moved when there are several victories", () => {
    expect(numberSections(book(chain(10).replace("# s9\n", "# s9\n@fixed 5\n")), { seed: 1 }).numbers.s9).toBe(5);
    const two = book("# s\n@start\n-> a\n-> b\n# a\n@end victory\n# b\n@end victory\n# c\n-> s\n# d\n-> s\n");
    for (let seed = 1; seed < 5; seed++) {
      const n = numberSections(two, { seed });
      expect([n.numbers.a, n.numbers.b]).not.toContain(undefined);
    }
  });
  it("is the last section of The Salt Road", () => {
    const { book: salt } = parseFile("tests/books/salt-road/salt-road.turn");
    expect(numberSections(salt, { seed: 1 }).numbers.victory).toBe(36);
  });
});
