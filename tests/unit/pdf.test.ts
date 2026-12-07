import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Messages, buildTypst, checkBook, compilePdf, numberSections, typographic } from "../../src/index.js";
import { HEAD, parseText } from "./helpers.js";

const TYPST = process.env.TURNTO_TYPST ?? "typst";
const hasTypst = spawnSync(TYPST, ["--version"]).status === 0;

function salt() {
  const path = "tests/books/salt-road/salt-road.turn";
  const { book } = checkBook(path, {}, 0);
  const numbering = numberSections(book, { seed: 1 });
  return { book, numbering, src: buildTypst(book, numbering, { root: resolve("tests/books/salt-road") }) };
}

/** The Typst source of one section, from its number to the next. */
function sectionSource(typst: string, n: number): string {
  const start = typst.indexOf(`#section(${n},`);
  return typst.slice(start, typst.indexOf("#section(", start + 1));
}

describe("Typst source", () => {
  const { numbering, src } = salt();
  const n = numbering.numbers;

  it("prints every numbered section once, in order, with start and end markers", () => {
    const numbers = [...src.typst.matchAll(/#section\((\d+),/g)].map((m) => Number(m[1]));
    expect(numbers).toEqual(Array.from({ length: 36 }, (_, i) => i + 1));
    // The start marker is placed by the template, on the line of the number: the source passes the key.
    expect(src.typst.match(/#section\(\d+, keep: (true|false), key: "[^"]+"\)/g)).toHaveLength(36);
    expect(src.typst.match(/#marker\(/g)).toHaveLength(36);
  });
  it("prints effects where they are written and section numbers in bold", () => {
    const start = sectionSource(src.typst, 1);
    expect(start.indexOf("You take the salt amulet.")).toBeLessThan(start.indexOf("The abbess of Saltgate"));
    expect(start).toContain(`#strong[${n.market}]`);
  });
  it("prints conditional effects with their text", () => {
    expect(sectionSource(src.typst, n.lost_in_fog!)).toContain("If you have no rations, lose 2 STAMINA points.");
  });
  it("prints one copy of the generic section per caller, with return resolved", () => {
    for (const caller of ["market", "crossroads", "hill_fort"]) {
      expect(sectionSource(src.typst, n[`shrine@${caller}`]!)).toContain(`go on, turn to "#strong[${n[caller]}]`);
    }
  });
  it("leaves out the web-only section and the choice that leads to it", () => {
    expect(src.typst).not.toContain("notice board");
    expect(src.typst).not.toContain("web edition");
  });
  it("writes the rules, the sheet and the codeword grid from the declarations", () => {
    expect(src.typst).toContain("If your STAMINA drops to 0 or less, turn to");
    expect(src.typst).toContain("If you reach 10 days or more, turn to");
    expect(src.typst).toContain('codewords: ("WET", "TOLL_PAID", "BELL")');
    expect(src.typst).toContain("Choose 2 of the following items.");
  });
  it("prints rolls, dice tables and duels", () => {
    expect(sectionSource(src.typst, n.bandits!)).toContain("Roll two dice. If the total is equal to or more than 8, turn to");
    expect(sectionSource(src.typst, n.fog_valley!)).toContain("#roll-table(");
    expect(sectionSource(src.typst, n.wolves!)).toContain('("First salt wolf", 7, 6)');
    expect(sectionSource(src.typst, n.wolves!)).toContain("After 2 rounds you can flee: lose 2 STAMINA points and turn to");
  });
  it("adds the plate after its section, with the section number in the caption", () => {
    expect(src.typst).toContain(`#plate("/art/chapel.png", caption: "The Drowned Chapel at low tide (see ${n.chapel_door})", bleed: true`);
  });
});

describe("messages", () => {
  it("uses curly quotes and apostrophes in prose", () => {
    expect(typographic(`The witch's "short way"`)).toBe("The witch’s “short way”");
  });
  it("speaks Italian when the book does", () => {
    const r = parseText(HEAD.replace("---\n\n", "lang: it\n---\n\n") + '::: state\nitem rope "la corda"\nstat STAMINA "RESISTENZA" 10\ncodeword WET\n:::\n# s\n@start\n@end victory\n');
    const m = new Messages(r.book);
    const fx = (text: string) => parseText(HEAD + '::: state\nitem rope "la corda"\nstat STAMINA "RESISTENZA" 10\ncodeword WET\n:::\n# s\n@start\n' + text + "\n-> s\n").book.sections[0]!.effects[0]!;
    expect(m.effect(fx("+ rope"))).toBe("Prendi la corda.");
    expect(m.effect(fx("- STAMINA 1"))).toBe("Perdi 1 punto di RESISTENZA.");
    expect(m.effect(fx('? not WET - STAMINA 2 "Se sei asciutto"'))).toBe("Se sei asciutto, perdi 2 punti di RESISTENZA.");
    expect(m.choice("Se vuoi entrare", 12)).toBe("Se vuoi entrare, vai al 12.");
  });
});

describe.skipIf(!hasTypst)("PDF compilation (needs Typst)", () => {
  it("compiles The Salt Road", () => {
    const { src } = salt();
    const out = mkdtempSync(join(tmpdir(), "turnto-"));
    // The output folder must be inside the root, so compile into a folder of the book.
    const result = compilePdf(src, resolve("tests/books/salt-road/build/test"), "salt-road", resolve("tests/books/salt-road"));
    expect(result.pdf.endsWith(".pdf")).toBe(true);
    expect(result.split).toEqual([]);
    void out;
  });
  it("reports a section split across two pages", () => {
    const dir = mkdtempSync(join(tmpdir(), "turnto-"));
    const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} of a very long section that cannot fit on one page of the book.`).join("\n\n");
    const text = HEAD + `# s\n@start\n${long}\n-> e\n# e\n@end victory\n`;
    writeFileSync(join(dir, "book.turn"), text);
    const { book } = checkBook(join(dir, "book.turn"), {}, 0);
    const numbering = numberSections(book, { seed: 1 });
    const result = compilePdf(buildTypst(book, numbering, { root: dir }), join(dir, "build"), "book", dir);
    expect(result.split).toEqual(["s"]);
  });
});
