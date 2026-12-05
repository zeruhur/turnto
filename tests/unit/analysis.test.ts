import { describe, expect, it } from "vitest";
import { Diagnostics, analyze, type AnalysisOptions } from "../../src/index.js";
import { imageSize } from "../../src/analysis/images.js";
import { HEAD, parseText } from "./helpers.js";

const STATE = `::: state
stat     SKILL    "SKILL"    1d6+6
stat     STAMINA  "STAMINA"  2d6+12
counter  gold     "gold piece" "gold pieces"  0..50
item     rope     "the rope"
codeword WET
rule     STAMINA <= 0 -> dead
:::

# dead
@end death
`;

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

// W105, W106 and W114 are left out unless asked for, because most small test books set or check state loosely.
const STATE_CODES = ["W105", "W106", "W114", "W116"];

function run(body: string, opts: Partial<AnalysisOptions> = {}, head = HEAD, files: Record<string, Uint8Array> = {}, keep: string[] = []) {
  const r = parseText(head + STATE + body);
  expect(r.diagnostics.items).toEqual([]);
  const diags = new Diagnostics();
  analyze(r.book, diags, {
    genericCopies: 5,
    minDpi: 300,
    lock: null,
    readBinary: (p) => {
      const key = Object.keys(files).find((k) => p.endsWith("/" + k));
      return key ? files[key]! : null;
    },
    ...opts,
  });
  return diags.items
    .filter((d) => !STATE_CODES.includes(d.code) || keep.includes(d.code))
    .map((d) => `${d.code}${d.section ? " " + d.section : d.element ? " " + d.element : ""}`);
}

const START = "# s\n@start\n";

describe("errors", () => {
  it("E016: no start, or more than one", () => {
    expect(run("# s\n-> dead\n")).toContain("E016");
    expect(run(START + "-> t\n# t\n@start\n-> dead\n")).toContain("E016 t");
  });
  it("E001: missing targets in choices, rolls, duels, rules and references", () => {
    expect(run(START + "See [[nowhere]].\n-> nope\n")).toEqual(["E001 s", "E001 s"]);
    expect(run(START + "! roll 1d6\n  1-6 -> nope\n")).toEqual(["E001 s"]);
  });
  it("E003: undeclared ids in conditions", () => {
    expect(run(START + '? ghost -> dead "x"\nelse -> dead\n')).toEqual(["E003 s"]);
  });
  it("E010: type errors", () => {
    expect(run(START + '? gold -> dead "x"\nelse -> dead\n')).toEqual(["E010 s"]);
    expect(run(START + '? rope >= 1 -> dead "x"\nelse -> dead\n')).toEqual(["E010 s"]);
    expect(run(START + "+ rope 2\n+ gold\n- WET lost\n-> dead\n")).toEqual(["E010 s", "E010 s", "E010 s"]);
    expect(run(START + "! roll 2d6 <= WET\n  pass -> dead\n  fail -> dead\n")).toEqual(["E010 s"]);
  });
  it("E011 and E015: duels need metadata and a death rule", () => {
    const duel = START + '::: duel\nenemy "Rat" SKILL 4 STAMINA 3\nwin -> dead\n:::\n';
    expect(run(duel)).toEqual(["E015 s"]);
    const withMeta = HEAD.replace("---\n\n", "duel: { attack: SKILL, health: STAMINA, damage: 2, flee_cost: 2 }\n---\n\n");
    expect(run(duel, {}, withMeta)).toEqual([]);
    expect(run(duel.replace("SKILL 4 ", ""), {}, withMeta)).toEqual(["E010 s"]);
  });
  it("E013: misuse of generic sections", () => {
    expect(run(START + "-> return\n")).toEqual(["E013 s"]);
    expect(run(START + "-> g\n# g\n@generic\n-> h\n# h\n@generic\n-> return\n")).toContain("E013 g");
    expect(run(START + "See [[g]].\n-> g\n# g\n@generic\n-> return\n")).toEqual(["E013 s"]);
  });
  it("E014 and E007: fixed numbers and the lock file", () => {
    expect(run(START + "@fixed 9\n-> dead\n")).toContain("E014 s");
    expect(run(START + "@fixed 1\n-> t\n# t\n@fixed 1\n-> dead\n")).toContain("E014 t");
    const lock = (numbers: Record<string, unknown>) => ({ lock: { path: "book.numbers.lock", numbers } });
    expect(run(START + "-> dead\n", lock({ s: 1, dead: 2 }))).toEqual([]);
    expect(run(START + "-> dead\n", lock({ s: 1, gone: 2 }))).toEqual(["E007"]);
    expect(run(START + "-> dead\n", lock({ s: 1, dead: 1 }))).toEqual(["E014"]);
    expect(run(START + "@fixed 2\n-> dead\n", lock({ s: 1 }))).toEqual(["E014 s"]);
  });
});

describe("warnings", () => {
  it("W101 and W107: unreachable sections, decoys and references", () => {
    expect(run(START + "-> dead\n# lost\n-> dead\n")).toEqual(["W101 lost"]);
    expect(run(START + "-> dead\n# lost\n@decoy\n-> dead\n")).toEqual([]);
    expect(run(START + "See [[lore]].\n-> dead\n# lore\n-> dead\n")).toEqual(["W107 lore"]);
  });
  it("counts rule targets and front references as reachable", () => {
    expect(run(START + "-> s\n")).toEqual([]); // 'dead' is reached through the rule
    expect(run("# intro\n@front\nRules at [[rules]].\n" + START + "-> dead\n# rules\n-> dead\n")).toEqual(["W107 rules"]);
  });
  it("W102 and W109", () => {
    expect(run(START + "-> t\n# t\nNothing.\n")).toEqual(["W102 t"]);
    expect(run(START + '? rope -> dead "a"\n? WET -> dead "b"\n')).toEqual(["W109 s"]);
  });
  it("W110: generic copies over the threshold", () => {
    const book = START + "-> a\n# a\n-> g\n# b\n-> g\n# g\n@generic\n-> return\n";
    expect(run(book.replace("-> a\n# a\n-> g", "-> g\n-> a\n# a\n-> g") + "", { genericCopies: 1 })).toContain("W110 g");
  });
  it("W111, W112, W113 and E008: images", () => {
    const files = { "big.png": png(2000, 2000), "small.png": png(100, 100), "page.png": png(1820, 2552), "square.png": png(2600, 2600) };
    const body = (img: string) => START + img + "\n-> dead\n";
    expect(run(body("![An orc](big.png){spot right width=50%}"), {}, HEAD, files)).toEqual([]);
    expect(run(body("![An orc](small.png){spot right width=50%}"), {}, HEAD, files)).toEqual(["W111 s"]);
    expect(run(body("![](big.png){spot left}"), {}, HEAD, files)).toEqual(["W113 s"]);
    expect(run(body("![](big.png){spot center width=20%}"), {}, HEAD, files)).toEqual([]);
    expect(run(body("![x](missing.png)"), {}, HEAD, files)).toEqual(["E008 s"]);
    const plate = (file: string) => `# s\n@start\n@plate ${file} "Caption" bleed\n-> dead\n`;
    expect(run(plate("page.png"), {}, HEAD, files)).toEqual([]);
    expect(run(plate("square.png"), {}, HEAD, files)).toEqual(["W112 s"]);
    expect(run(plate("small.png"), {}, HEAD, files)).toEqual(["W111 s", "W112 s"]);
  });
});

describe("image headers", () => {
  it("reads PNG and JPEG sizes", () => {
    expect(imageSize(png(640, 480))).toEqual({ width: 640, height: 480 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03]);
    expect(imageSize(jpeg)).toEqual({ width: 640, height: 480 });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("set, checked and farmed state", () => {
  const keep = (body: string) => run(body, {}, HEAD, {}, ["W105", "W106", "W114"]);
  it("W105: set but never checked", () => {
    expect(keep(START + "+ WET\n-> dead\n")).toEqual(["W105 WET"]);
    expect(keep(START + '+ WET\n? WET -> dead "x"\nelse -> dead\n')).toEqual([]);
  });
  it("W106: checked but never given, also through the initial choice", () => {
    expect(keep(START + '? rope -> dead "x"\nelse -> dead\n')).toEqual(["W106 rope"]);
    const withChoose = STATE_CODES && START + '? rope -> dead "x"\nelse -> dead\n';
    const r = parseText(HEAD + "::: state\nitem rope \"the rope\"\nchoose 1 of [rope]\n:::\n" + withChoose.replace("-> dead", "-> s"));
    const d = new Diagnostics();
    analyze(r.book, d, { genericCopies: 5, minDpi: 300, lock: null, readBinary: () => null });
    expect(d.items.map((x) => x.code)).not.toContain("W106");
  });
  it("W114: a loop that farms a counter, unless something lowers it or a rule bounds it", () => {
    expect(keep(START + "+ gold 1\n-> s\n-> dead\n")).toEqual(["W114 s"]);
    expect(keep(START + "+ gold 1\n-> t\n-> dead\n# t\n- gold 1\n-> s\n")).toEqual([]);
    expect(keep(START + "? not WET + gold 1\n+ WET\n? WET -> s\n-> dead\n")).toEqual([]);
  });
  it("W114 follows return out of generic sections", () => {
    expect(keep(START + "-> g\n-> dead\n# g\n@generic\n+ gold 1\n-> return\n")).toEqual(["W114 g"]);
  });
});

describe("W116: conditions the printed book cannot state", () => {
  const w116 = (body: string, head = HEAD) => run(body, {}, head, {}, ["W116"]).filter((c) => c.startsWith("W116"));
  it("needs a text on conditional effects", () => {
    expect(w116(START + "? not WET + WET\n-> dead\n")).toEqual(["W116 s"]);
    expect(w116(START + '? not WET + WET "If you are dry"\n-> dead\n')).toEqual([]);
  });
  it("needs a text on rules unless they are a single comparison with a number", () => {
    const codesFor = (rule: string) => {
      const r = parseText(HEAD + `::: state\nstat STAMINA "STAMINA" 10\ncodeword WET\n${rule}\n:::\n\n# s\n@start\n+ WET\n-> s\n`);
      expect(r.diagnostics.items).toEqual([]);
      const d = new Diagnostics();
      analyze(r.book, d, { genericCopies: 5, minDpi: 300, lock: null, readBinary: () => null });
      return d.items.map((x) => x.code).filter((c) => c === "W116");
    };
    expect(codesFor("rule STAMINA <= 0 -> s")).toEqual([]);
    expect(codesFor("rule WET and STAMINA <= 2 -> s")).toEqual(["W116"]);
    expect(codesFor('rule WET and STAMINA <= 2 -> s "If you are wet and weak"')).toEqual([]);
  });
});

describe("W117: references across outputs", () => {
  it("warns when a shared section refers to a section of one output only", () => {
    expect(run(START + "See [[web]].\n-> dead\n-> web\n# web\n@only html\n-> dead\n")).toEqual(["W117 s"]);
    expect(run(START + "-> dead\n-> web\n# web\n@only html\nSee [[web]].\n-> dead\n")).toEqual([]);
  });
});

describe("W114 with generic sections called from several places", () => {
  it("follows return only back to the caller that entered the copy", () => {
    const keep = (body: string) => run(body, {}, HEAD, {}, ["W114"]);
    // c rests at g and comes back to c; later b rests at g and comes back to b. The gold in a sits between them:
    // only a "return" to any caller would make a loop c -> a -> b -> g -> c, and that cannot happen.
    const book = START + "-> c\n# c\n-> g\n-> a\n# a\n+ gold 1\n-> b\n# b\n-> g\n-> dead\n# g\n@generic\n-> return\n";
    expect(keep(book)).toEqual([]);
    // A section that calls the generic section itself can come back to it, so its gold is farmable.
    expect(keep(START + "-> a\n# a\n+ gold 1\n-> g\n-> dead\n# g\n@generic\n-> return\n")).toEqual(["W114 a"]);
  });
});
