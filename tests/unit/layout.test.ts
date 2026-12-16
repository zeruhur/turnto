import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  adjacentPairs,
  buildModel,
  checkBook,
  flow,
  layoutUnits,
  loadTemplate,
  measuredCost,
  numberSections,
  searchNumbers,
  type LayoutUnit,
  type Mark,
} from "../../src/index.js";
import { pageGeometry } from "../../src/analysis/page.js";
import { HEAD, parseText } from "./helpers.js";

const TYPST = process.env.TURNTO_TYPST ?? "typst";
const hasTypst = spawnSync(TYPST, ["--version"]).status === 0;

/** A book of `n` sections in a chain with a few side links, where section i has `paras(i)` long paragraphs. */
function longBook(n: number, paras: (i: number) => number): string {
  const sentence = "The road runs on under a grey sky and the wind brings rain from the hills while you walk past ruined farms. ";
  const out = ["---", "turnto: 0.1", "title: Long", "shuffle: jukebox", "---", ""];
  for (let i = 0; i < n; i++) {
    out.push(`# s${i}`);
    if (i === 0) out.push("@start");
    if (i === n - 1) {
      out.push("@end victory", "You are home.", "");
      continue;
    }
    for (let p = 0; p < paras(i); p++) out.push(sentence.repeat(4).trim(), "");
    out.push(`-> s${i + 1} "If you go on"`);
    if (i + 3 < n) out.push(`-> s${i + 3} "If you take the short cut"`);
    out.push("");
  }
  return out.join("\n");
}

describe("templates", () => {
  it("knows classic and pocket, with their page and margin", () => {
    const classic = loadTemplate("classic");
    expect(classic).toMatchObject({ name: "classic", page: "a5", margin: 15, keepChars: 1400 });
    const pocket = loadTemplate("pocket");
    expect(pocket).toMatchObject({ name: "pocket", page: "pocket", margin: 11, keepChars: 900 });
    expect(readFileSync(pocket.lib, "utf8")).toContain("#let running-head()");
  });

  it("centres the section number: the sticky block around it takes the whole width", () => {
    // A block without a width shrinks to its content, so align(center) inside it does nothing (0.2.0, 0.2.1).
    for (const name of ["classic", "pocket"]) {
      const lib = readFileSync(loadTemplate(name).lib, "utf8");
      const sticky = lib.split("\n").find((l) => l.includes("sticky: true"));
      expect(sticky, name).toContain("width: 100%");
      expect(sticky, name).toContain("align(center");
    }
  });

    it("loads a template from a folder next to the book, and refuses unknown names", () => {
    const dir = mkdtempSync(join(tmpdir(), "turnto-tpl-"));
    writeFileSync(join(dir, "lib.typ"), "// my template\n");
    writeFileSync(join(dir, "template.json"), JSON.stringify({ name: "mine", page: "6x9in", margin: "0.75in" }));
    const mine = loadTemplate("./", dir);
    expect(mine).toMatchObject({ name: "mine", page: "6x9in" });
    expect(mine.margin).toBeCloseTo(19.05, 5);
    expect(() => loadTemplate("nope")).toThrow(/unknown template 'nope'/);
    expect(() => loadTemplate("./missing", dir)).toThrow(/has no lib.typ/);
  });

  it("gives the page geometry of a template when the book does not set the page", () => {
    expect(pageGeometry(undefined, { page: "pocket", margin: 11 })).toMatchObject({ width: 108, height: 174.5, margin: 11, column: 86 });
    expect(pageGeometry({ size: "a5" }, { page: "pocket", margin: 11 })).toMatchObject({ width: 148, margin: 11 });
  });

  it("reports an unknown template in turnto.toml as E015", () => {
    const dir = mkdtempSync(join(tmpdir(), "turnto-tpl-"));
    writeFileSync(join(dir, "book.turn"), HEAD + "# a\n@start\n@end victory\nThe end.\n");
    const r = checkBook(join(dir, "book.turn"), { build: { template: "nope" } }, 0);
    expect(r.diagnostics.items.map((d) => d.code)).toContain("E015");
  });
});

describe("page flow model", () => {
  const area = { top: 50, bottom: 550 };
  const unit = (key: string, links: string[] = [], movable = true): LayoutUnit => ({ key, links, movable, section: { directives: { plate: null } } as never });

  function model(heights: Record<string, number>, keep: Record<string, boolean> = {}) {
    const units = Object.keys(heights).map((k) => unit(k));
    // Fake marks: every section alone on its own page, so the heights are measured exactly.
    const marks: Mark[] = Object.entries(heights).map(([key, h], i) => ({ key, startPage: i + 1, endPage: i + 1, startY: 50, endY: 50 + h }));
    const numbers = Object.fromEntries(Object.keys(heights).map((k, i) => [k, i + 1]));
    const m = buildModel(units, marks, numbers, area, (u) => keep[u.key] ?? false)!;
    return { m: { ...m, gapTop: 0, gapMid: 10, firstPage: 1 }, units, numbers };
  }

  it("moves a section kept together to the next page, and splits a breakable one", () => {
    const { m } = model({ a: 300, b: 250, c: 250 }, { b: true });
    const pages = flow(m, ["a", "b", "c"]);
    expect(pages.get("a")).toEqual({ start: 1, end: 1 });
    expect(pages.get("b")).toEqual({ start: 2, end: 2 });
    expect(pages.get("c")).toEqual({ start: 2, end: 3 });
  });

  it("counts a section taller than a page across as many pages as it needs", () => {
    const { m } = model({ a: 1200 });
    expect(flow(m, ["a"]).get("a")).toEqual({ start: 1, end: 3 });
  });

  it("finds numbers with fewer split sections, never moving pinned units nor adding adjacent references", () => {
    const heights: Record<string, number> = { s0: 100 };
    for (let i = 1; i < 30; i++) heights[`s${i}`] = [120, 260, 380, 90][i % 4]!;
    const { m, numbers } = model(heights);
    const units = Object.keys(heights).map((k, i) => unit(k, i + 3 < 30 ? [`s${i + 3}`] : [], k !== "s0" && k !== "s29"));
    const cost = (n: Record<string, number>) => {
      const order = Object.keys(n).sort((a, b) => n[a]! - n[b]!);
      const pages = flow(m, order);
      return [...pages.values()].filter((p) => p.start !== p.end).length;
    };
    const after = searchNumbers(m, units, numbers, 1);
    expect(cost(after)).toBeLessThan(cost(numbers));
    expect(after.s0).toBe(numbers.s0);
    expect(after.s29).toBe(numbers.s29);
    expect(adjacentPairs(units, after).length).toBeLessThanOrEqual(adjacentPairs(units, numbers).length);
    expect(Object.values(after).sort((a, b) => a - b)).toEqual(Object.values(numbers).sort((a, b) => a - b));
  });
});

describe("layout units", () => {
  it("pins the start, the only victory, @fixed and locked numbers", () => {
    const r = parseText(HEAD + "# a\n@start\n-> b\n# b\n@fixed 3\n-> c\n# c\n-> d\n# d\n-> e\n# e\n@end victory\nEnd.\n");
    const numbering = numberSections(r.book, { seed: 1, lock: { d: 2 } });
    const movable = Object.fromEntries(layoutUnits(r.book, numbering, { d: 2 }).map((u) => [u.key, u.movable]));
    expect(movable).toEqual({ a: false, b: false, c: true, d: false, e: false });
  });

  it("counts the targets visible on the same spread as their choice", () => {
    const units = [
      { key: "a", links: ["b"], movable: true },
      { key: "b", links: ["c"], movable: true },
      { key: "c", links: [], movable: true },
    ] as LayoutUnit[];
    // Page 1 is alone; pages 2 and 3 face each other.
    const marks: Mark[] = [
      { key: "a", startPage: 1, endPage: 2, startY: 0, endY: 0 },
      { key: "b", startPage: 3, endPage: 3, startY: 0, endY: 0 },
      { key: "c", startPage: 4, endPage: 4, startY: 0, endY: 0 },
    ];
    expect(measuredCost(units, marks)).toEqual({ split: 1, visible: 1 });
  });
});

describe.skipIf(!hasTypst)("layout loop with Typst", () => {
  const run = (args: string[], cwd: string) =>
    execFileSync(process.execPath, ["--import", "tsx", resolve("src/cli.ts"), ...args], { cwd: resolve("."), encoding: "utf8", env: { ...process.env, TURNTO_TYPST: TYPST } }).replaceAll(cwd, "");

  it("reduces the split sections, and the web version gets the same numbers", () => {
    const dir = mkdtempSync(join(tmpdir(), "turnto-layout-"));
    const file = join(dir, "long.turn");
    writeFileSync(file, longBook(40, (i) => [1, 3, 5, 2, 4][i % 5]!));
    const split = (out: string) => Number(/I202 {2}(\d+) sections/.exec(out)?.[1] ?? 0);
    const plain = run(["build", "pdf", "--no-layout", file], dir);
    const laid = run(["build", "pdf", file], dir);
    expect(split(plain)).toBeGreaterThan(0);
    expect(split(laid)).toBeLessThan(split(plain));
    expect(laid).toMatch(/Layout: split sections \d+ -> \d+/);
    const layout = JSON.parse(readFileSync(join(dir, "build/long.layout.json"), "utf8")) as { numbers: Record<string, number> };
    expect(layout.numbers.s0).toBe(1);
    expect(layout.numbers.s39).toBe(40);
    run(["build", "html", file], dir);
    expect(JSON.parse(readFileSync(join(dir, "build/long.numbers.json"), "utf8"))).toEqual(layout.numbers);
    // A PDF with another template is still the printed book: the other builds follow its numbers.
    run(["build", "pdf", "--template", "pocket", file], dir);
    const pocket = JSON.parse(readFileSync(join(dir, "build/long.layout.json"), "utf8")) as { template: string; numbers: Record<string, number> };
    expect(pocket.template).toBe("pocket");
    expect(run(["build", "html", file], dir)).not.toContain("Note:");
    expect(JSON.parse(readFileSync(join(dir, "build/long.numbers.json"), "utf8"))).toEqual(pocket.numbers);
    // A comment does not change the book, so the layout still applies; a new sentence does.
    writeFileSync(file, longBook(40, (i) => [1, 3, 5, 2, 4][i % 5]!) + "\n% a comment\n");
    expect(run(["build", "html", file], dir)).not.toContain("Note:");
    writeFileSync(file, longBook(40, (i) => [1, 3, 5, 2, 4][i % 5]!).replace("You are home.", "You are home at last."));
    expect(run(["build", "html", file], dir)).toContain("Note: no layout for this version of the book yet");
  }, 120000);

  it("prints a pocket book with the section range at the top of the pages", () => {
    const dir = mkdtempSync(join(tmpdir(), "turnto-pocket-"));
    const file = join(dir, "book.turn");
    writeFileSync(file, longBook(20, () => 1));
    expect(run(["build", "pdf", "--template", "pocket", file], dir)).toContain("template pocket");
    const typ = readFileSync(join(dir, "build/book.typ"), "utf8");
    expect(typ).toContain('#import "_turnto/template.typ": *');
    const q = spawnSync(TYPST, ["query", "--root", dir, join(dir, "build/book.typ"), "<turnto-number>", "--field", "value"], { encoding: "utf8" });
    expect(JSON.parse(q.stdout)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  }, 120000);
});
