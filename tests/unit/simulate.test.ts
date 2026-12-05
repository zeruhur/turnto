import { describe, expect, it } from "vitest";
import { Diagnostics, duelOdds, simulate } from "../../src/index.js";
import { HEAD, parseText } from "./helpers.js";

const STATE = `::: state
stat     SKILL    "SKILL"    8
stat     STAMINA  "STAMINA"  10
counter  gold     "gold piece" "gold pieces"  0..20  start 3
item     rope     "the rope"
item     key      "the key"
codeword SEEN
:::

`;

function sim(text: string, head = HEAD, runs = 300) {
  const r = parseText(head + STATE + text);
  expect(r.diagnostics.items).toEqual([]);
  const d = new Diagnostics();
  const report = simulate(r.book, d, { runs, seed: 1 });
  return { report, codes: d.items.map((x) => `${x.code} ${x.section ?? x.element}`).sort(), items: d.items };
}

describe("simulated warnings", () => {
  it("W103: a condition that is never true", () => {
    const { codes, items } = sim('# s\n@start\n? key -> win "If you have the key"\n-> win "Go on"\n# win\n@end victory\n');
    expect(codes).toEqual(["W103 s"]);
    expect(items[0]!.probable).toBe(true);
  });
  it("W104: a trap with no way to an ending, reported where the reader enters it", () => {
    const { codes } = sim('# s\n@start\n-> a\n# a\n? key -> win "Key"\n-> b "Look around"\n# b\n-> a\n# win\n@end victory\n');
    expect(codes).toContain("W104 a");
    expect(codes).not.toContain("W104 b");
  });
  it("does not report a loop the reader can leave", () => {
    const { codes } = sim("# s\n@start\n-> s\n-> win\n# win\n@end victory\n");
    expect(codes).toEqual([]);
  });
  it("W108: an item lost for good that comes back", () => {
    const { codes } = sim("# s\n@start\n+ rope\n- rope lost\n-> t\n# t\n+ rope\n-> win\n# win\n@end victory\n");
    expect(codes).toEqual(["W108 rope"]);
  });
  it("W115: a cost the reader cannot always pay, unless a global rule covers it", () => {
    const book = "# s\n@start\n- gold 5\n-> win\n# win\n@end victory\n";
    expect(sim(book).codes).toEqual(["W115 s"]);
    expect(sim(book.replace("# s", "# s").replace(":::\n", ":::\n"), HEAD).codes).toEqual(["W115 s"]);
    const ruled = STATE.replace(":::\n\n", "rule gold <= 0 -> broke\n:::\n\n# broke\n@end death\n\n");
    const r = parseText(HEAD + ruled + book);
    const d = new Diagnostics();
    simulate(r.book, d, { runs: 100, seed: 1 });
    expect(d.items.map((x) => x.code)).toEqual([]);
  });
});

describe("statistics", () => {
  const book = "# s\n@start\n! roll 1d6\n  1-2 -> lose\n  3-6 -> win\n# win\n@end victory\n# lose\n@end death\n";
  it("counts victories, endings and lengths per policy", () => {
    const { report } = sim(book, HEAD, 3000);
    expect(report.policies.map((p) => p.policy)).toEqual(["random", "cautious", "greedy"]);
    for (const p of report.policies) {
      expect(p.games).toBe(1000);
      expect(p.victories / p.games).toBeGreaterThan(0.6);
      expect(p.victories / p.games).toBeLessThan(0.73);
      expect(p.averageLength).toBe(2);
    }
    expect((report.endings.win ?? 0) + (report.endings.lose ?? 0)).toBe(3000);
  });
  it("gives the same report for the same seed", () => {
    expect(JSON.stringify(sim(book).report)).toBe(JSON.stringify(sim(book).report));
  });
  it("reports exact duel odds at the lowest, average and highest starting stats", () => {
    const head = HEAD.replace("---\n\n", "duel: { attack: SKILL, health: STAMINA, damage: 2, flee_cost: 2 }\n---\n\n");
    const state = STATE.replace('stat     SKILL    "SKILL"    8', 'stat     SKILL    "SKILL"    1d6+6').replace(":::\n\n", "rule STAMINA <= 0 -> dead\n:::\n\n# dead\n@end death\n\n");
    const r = parseText(head + state + '# s\n@start\n::: duel\nenemy "Orc" SKILL 8 STAMINA 6\nwin -> won\n:::\n# won\n@end victory\n');
    expect(r.diagnostics.items).toEqual([]);
    const report = simulate(r.book, new Diagnostics(), { runs: 3, seed: 1 });
    const exact = (a: number) => duelOdds({ playerAttack: a, playerHealth: 10, enemies: [{ attack: 8, health: 6 }], damage: 2, isDead: (h) => h <= 0 }).win;
    expect(report.duels).toEqual([{ section: "s", win: { min: exact(7), average: exact(10), max: exact(12) } }]);
  });
});
