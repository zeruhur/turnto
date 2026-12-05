import { describe, expect, it } from "vitest";
import type { Section } from "../../src/index.js";
import { HEAD, codes, parseText } from "./helpers.js";

const STATE = `::: state
stat     SKILL  "SKILL"  1d6+6
counter  gold   "gold piece" "gold pieces"  0..50  start 10
item     rope   "the rope"
codeword WET
:::

`;

function section(text: string, id = "s"): Section {
  const r = parseText(HEAD + STATE + text);
  expect(codes(r)).toEqual([]);
  const s = r.book.sections.find((x) => x.id === id);
  if (!s) throw new Error(`no section ${id}`);
  return s;
}

describe("metadata", () => {
  it("reads defaults", () => {
    const r = parseText(HEAD + "# s\n@end victory\n");
    expect(codes(r)).toEqual([]);
    expect(r.book.meta).toMatchObject({ title: "Test", lang: "en", shuffle: "jukebox", plates: { near: 4 } });
  });
  it("rejects unknown keys and missing title", () => {
    const r = parseText("---\nturnto: 0.1\ntitel: x\n---\n# s\n@end victory\n");
    expect(codes(r)).toEqual(["E015", "E015"]);
  });
  it("rejects a newer format version", () => {
    expect(codes(parseText("---\nturnto: 0.2\ntitle: x\n---\n"))).toEqual(["E012"]);
    expect(codes(parseText("---\nturnto: 1.0\ntitle: x\n---\n"))).toEqual(["E012"]);
  });
  it("allows comments before the metadata", () => {
    expect(codes(parseText("% hello\n" + HEAD + "# s\n@end victory\n"))).toEqual([]);
  });
  it("rejects text before the first section", () => {
    expect(codes(parseText(HEAD + "Some text\n# s\n@end victory\n"))).toEqual(["E015"]);
  });
});

describe("state block", () => {
  it("reads every declaration type", () => {
    const r = parseText(HEAD + `::: state
stat      STAMINA "STAMINA" 2d6+12 min 0 max none
counter   days "day" "days" 0..10
item      lamp "the lamp"
codeword  DONE
inventory max 3
choose 1 of [lamp]
rule      STAMINA <= 0 -> s
:::
# s
@end death
`);
    expect(codes(r)).toEqual([]);
    expect(r.book.state.map((d) => d.type)).toEqual(["stat", "counter", "item", "codeword"]);
    expect(r.book.state[0]).toMatchObject({ initial: { count: 2, sides: 6, modifier: 12 }, min: 0, max: null });
    expect(r.book.state[1]).toMatchObject({ min: 0, max: 10, start: 0 });
    expect(r.book.inventoryMax).toBe(3);
    expect(r.book.choose).toMatchObject({ count: 1, items: ["lamp"] });
    expect(r.book.rules[0]).toMatchObject({ target: "s", cond: { op: "cmp", id: "STAMINA", cmp: "<=" } });
  });
  it("reports a counter without a range as E004", () => {
    expect(codes(parseText(HEAD + '::: state\ncounter gold "g" "gs"\n:::\n'))).toEqual(["E004"]);
  });
  it("reports duplicate state ids as E002", () => {
    expect(codes(parseText(HEAD + '::: state\nitem a "a"\ncodeword a\n:::\n'))).toEqual(["E002"]);
  });
  it("reports an unclosed state block as E000", () => {
    expect(codes(parseText(HEAD + "::: state\ncodeword A\n\n# s\n@end victory\n"))).toContain("E000");
  });
});

describe("sections", () => {
  it("reads header, title and directives", () => {
    const s = section('# s | The title\n@start\n@fixed 1\n@tag demo\n@keep-together\n@plate art/p.png "A \\"quoted\\" caption" bleed facing\nText.\n-> s\n');
    expect(s.title).toBe("The title");
    expect(s.directives).toMatchObject({ start: true, fixed: 1, tags: ["demo"], keepTogether: true });
    expect(s.directives.plate).toMatchObject({ path: "art/p.png", caption: 'A "quoted" caption', bleed: true, placement: "facing" });
  });
  it("rejects a directive after the body", () => {
    expect(codes(parseText(HEAD + "# s\nText.\n@start\n@end victory\n"))).toContain("E000");
  });
  it("reports duplicate section ids as E002", () => {
    expect(codes(parseText(HEAD + "# s\n@end victory\n# s\n@end victory\n"))).toEqual(["E002"]);
  });
  it("joins prose lines into paragraphs and reads lists", () => {
    const s = section("# s\nOne\ntwo.\n\nThree.\n* a\n* b\n-> s\n");
    expect(s.body.map((b) => b.type)).toEqual(["paragraph", "paragraph", "list"]);
    expect(s.body[0]).toMatchObject({ inlines: [{ type: "text", value: "One two." }] });
  });
  it("parses inline emphasis and references, and keeps snake_case as text", () => {
    const s = section("# s\nSee **bold** and *it* and _it_ at [[s]] with salt_road here.\n-> s\n");
    const p = s.body[0];
    if (p?.type !== "paragraph") throw new Error("expected paragraph");
    expect(p.inlines.map((i) => i.type)).toEqual(["text", "strong", "text", "em", "text", "em", "text", "ref", "text"]);
    expect(p.inlines.at(-1)).toMatchObject({ value: " with salt_road here." });
  });
  it("includes other files", () => {
    const r = parseText(HEAD + "# a\n-> b\n@include part.turn\n", { "part.turn": "# b\n@end victory\n" });
    expect(codes(r)).toEqual([]);
    expect(r.book.sections.map((s) => s.id)).toEqual(["a", "b"]);
  });
  it("rejects metadata in an included file", () => {
    const r = parseText(HEAD + "@include part.turn\n", { "part.turn": "---\ntitle: x\n---\n# b\n@end victory\n" });
    expect(codes(r)).toContain("E000");
  });
});

describe("instructions", () => {
  it("reads choices, conditions and else", () => {
    const s = section('# s\n? rope and not WET or gold >= 5 -> s "If"\n-> s\nelse -> s "Otherwise"\n');
    // else after an unconditional choice is still valid if a conditional choice comes before it
    expect(s.exit).toMatchObject({ type: "choices", else: { target: "s", text: "Otherwise" } });
    if (s.exit?.type !== "choices") throw new Error();
    expect(s.exit.choices[0]!.cond).toEqual({
      op: "or",
      args: [
        { op: "and", args: [{ op: "has", id: "rope" }, { op: "not", arg: { op: "has", id: "WET" } }] },
        { op: "cmp", id: "gold", cmp: ">=", value: { type: "int", value: 5 } },
      ],
    });
  });
  it("reads effects, conditional effects and lost", () => {
    const s = section("# s\n+ rope\n- gold 3\n? not WET + WET\n- rope lost\n@x\n".replace("@x\n", "-> s\n"));
    expect(s.effects.map((e) => [e.op, e.id, e.amount, e.lost, e.cond !== null])).toEqual([
      ["+", "rope", null, false, false],
      ["-", "gold", 3, false, false],
      ["+", "WET", null, false, true],
      ["-", "rope", null, true, false],
    ]);
  });
  it("reads dialogue lines that start with a hyphen as prose", () => {
    const s = section("# s\n- Who goes there?\n- I said: who goes there!\n-> s\n");
    expect(s.effects).toEqual([]);
    expect(s.body).toHaveLength(1);
  });
  it("reports a one-word hyphen line with an undeclared id as E003, unless escaped", () => {
    expect(codes(parseText(HEAD + STATE + "# s\n- Wait\n-> s\n"))).toEqual(["E003"]);
    expect(codes(parseText(HEAD + STATE + "# s\n\\- Wait\n-> s\n"))).toEqual([]);
  });
  it("reads rolls with a test and with a table", () => {
    const a = section("# s\n! roll 2d6 <= SKILL\n  pass -> s\n  fail -> s\n");
    expect(a.exit).toMatchObject({ type: "roll", dice: { count: 2, sides: 6 }, test: { cmp: "<=", target: { type: "id", id: "SKILL" } } });
    const b = section("# s\n! roll 1d6+1\n  2-4 -> s\n  5-7 -> s\n");
    expect(b.exit).toMatchObject({ type: "roll", test: null, branches: [{ from: 2, to: 4 }, { from: 5, to: 7 }] });
  });
  it("reports gaps, overlaps and impossible values in dice tables as E005", () => {
    expect(codes(parseText(HEAD + "# s\n! roll 1d6\n  1-2 -> s\n  4-6 -> s\n"))).toEqual(["E005"]);
    expect(codes(parseText(HEAD + "# s\n! roll 1d6\n  1-3 -> s\n  3-6 -> s\n"))).toEqual(["E005"]);
    expect(codes(parseText(HEAD + "# s\n! roll 1d6\n  1-6 -> s\n  7 -> s\n"))).toEqual(["E005"]);
  });
  it("rejects roll comparisons other than <= and >=", () => {
    expect(codes(parseText(HEAD + "# s\n! roll 2d6 < 7\n  pass -> s\n  fail -> s\n"))).toEqual(["E000"]);
  });
  it("reads a duel block", () => {
    const s = section('# s\n::: duel\nenemy "Orc" SKILL 7 STAMINA 8\nwin -> s\nflee 2 -> s\n:::\n');
    expect(s.exit).toMatchObject({ type: "duel", win: "s", flee: { after: 2, target: "s" }, enemies: [{ name: "Orc", stats: { SKILL: 7, STAMINA: 8 } }] });
  });
  it("reads spot art and plain images", () => {
    const s = section("# s\n![An orc](art/orc.png){spot right width=35%}\n![](a.png)\n-> s\n");
    expect(s.body).toMatchObject([
      { type: "image", path: "art/orc.png", alt: "An orc", align: "right", width: "35%" },
      { type: "image", path: "a.png", alt: "", align: null, width: null },
    ]);
  });
});

describe("E009: invalid exit combinations", () => {
  const cases: [string, string][] = [
    ["an ending with a choice", "# s\n@end victory\n-> s\n"],
    ["a roll with a choice", "# s\n! roll 1d6\n  1-6 -> s\n-> s\n"],
    ["a duel with a choice", '# s\n::: duel\nenemy "Rat" SKILL 1\nwin -> s\n:::\n-> s\n'],
    ["else not last", '# s\n? rope -> s\nelse -> s\n-> s\n'],
    ["else without a conditional choice", "# s\n-> s\nelse -> s\n"],
    ["a front section with a choice", "# s\n@front\n-> s\n"],
  ];
  for (const [name, text] of cases) {
    it(name, () => expect(codes(parseText(HEAD + STATE + text))).toContain("E009"));
  }
});
