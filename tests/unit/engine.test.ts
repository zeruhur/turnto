import { describe, expect, it } from "vitest";
import { Game, distribution, duelOdds, recordedDice, roundOdds, seededDice } from "../../src/index.js";
import { HEAD, parseFile, parseText } from "./helpers.js";

const DUEL_HEAD = HEAD.replace("---\n\n", "duel: { attack: SKILL, health: STAMINA, damage: 2, flee_cost: 2 }\n---\n\n");

function book(text: string, head = HEAD) {
  const r = parseText(head + text);
  expect(r.diagnostics.items).toEqual([]);
  return r.book;
}

function game(text: string, faces: number[] = [], head = HEAD) {
  const g = new Game(book(text, head), recordedDice(faces));
  g.start();
  return g;
}

const STATE = `::: state
stat     SKILL    "SKILL"    8
stat     STAMINA  "STAMINA"  10
counter  gold     "gold piece" "gold pieces"  0..20  start 5
item     rope     "the rope"
item     lamp     "the lamp"
item     sword    "the sword"
codeword WET
inventory max 2
rule     STAMINA <= 0 -> dead
:::

# dead
@end death
`;

describe("dice", () => {
  it("computes the distribution of 2d6", () => {
    const d = distribution({ count: 2, sides: 6, modifier: 0 });
    expect(d.get(7)).toBeCloseTo(6 / 36);
    expect(d.get(2)).toBeCloseTo(1 / 36);
    expect([...d.values()].reduce((a, b) => a + b)).toBeCloseTo(1);
  });
  it("gives the same games for the same seed", () => {
    const b = book(STATE + "# s\n@start\n! roll 2d6\n  2-7 -> dead\n  8-12 -> s\n");
    const run = (seed: number) => {
      const g = new Game(b, seededDice(seed));
      g.start();
      const path: string[] = [];
      for (let i = 0; i < 20 && g.pending === "roll"; i++) path.push(g.roll().map((e) => (e.type === "roll" ? e.total : "")).join(""));
      return path.join(",");
    };
    expect(run(42)).toBe(run(42));
    expect(run(42)).not.toBe(run(43));
  });
});

describe("effects and rules", () => {
  it("applies effects in order and clamps to the limits", () => {
    const g = game(STATE + "# s\n@start\n+ gold 100\n+ STAMINA 5\n- SKILL 20\n+ WET\n+ rope\n-> dead\n");
    expect(g.state.numbers).toMatchObject({ gold: 20, STAMINA: 10, SKILL: 0 });
    expect(g.state.items).toEqual(["rope"]);
    expect(g.state.codewords).toEqual(["WET"]);
  });
  it("evaluates conditional effects on the state of the moment", () => {
    const g = game(STATE + "# s\n@start\n? not WET + gold 1\n+ WET\n? not WET + gold 10\n-> dead\n");
    expect(g.state.numbers.gold).toBe(6);
  });
  it("fires a global rule after an effect and skips the remaining effects", () => {
    const g = game(STATE + "# s\n@start\n- STAMINA 10\n+ gold 5\n-> s\n");
    expect(g.state.ended).toBe("death");
    expect(g.state.section).toBe("dead");
    expect(g.state.numbers.gold).toBe(5);
    expect(g.events.map((e) => e.type)).toEqual(["enter", "effect", "rule", "enter", "end"]);
  });
  it("re-applies effects on every visit", () => {
    const g = game(STATE + "# s\n@start\n+ gold 1\n-> s\n");
    g.choose(0);
    g.choose(0);
    expect(g.state.numbers.gold).toBe(8);
  });
  it("asks the reader when the inventory is full", () => {
    const g = game(STATE + "# s\n@start\n+ rope\n+ lamp\n+ sword\n-> dead\n");
    expect(g.pending).toBe("inventory");
    expect(() => g.choose(0)).toThrow();
    g.resolveInventory("rope");
    expect(g.state.items.sort()).toEqual(["lamp", "sword"]);
    expect(g.pending).toBe("choice");
  });
  it("records items lost for good", () => {
    const g = game(STATE + "# s\n@start\n+ rope\n- rope lost\n-> dead\n");
    expect(g.state.items).toEqual([]);
    expect(g.state.lost).toEqual(["rope"]);
  });
});

describe("choices", () => {
  const text = STATE + '# s\n@start\n? rope -> dead "Rope"\n? WET -> dead "Wet"\nelse -> t "Otherwise"\n# t\n@end other\n';
  it("offers else only when no conditional choice is available", () => {
    const g = game(text);
    expect(g.choices().map((c) => c.available)).toEqual([false, false, true]);
    g.choose(2);
    expect(g.state.ended).toBe("other");
  });
  it("hides else when a conditional choice is available", () => {
    const g = game(text.replace("@start\n", "@start\n+ WET\n"));
    expect(g.choices().map((c) => c.available)).toEqual([false, true, false]);
    expect(() => g.choose(2)).toThrow(/not available/);
  });
  it("goes back from a generic section with return", () => {
    const g = game(STATE + "# s\n@start\n+ gold 1\n-> g\n-> dead\n# g\n@generic\n+ WET\n-> return\n");
    g.choose(0);
    expect(g.state.returnTo).toBe("s");
    expect(g.choices()[0]!.target).toBe("s");
    g.choose(0);
    expect(g.state.section).toBe("s");
    expect(g.state.numbers.gold).toBe(7);
  });
});

describe("rolls", () => {
  const text = STATE + "# s\n@start\n! roll 2d6 <= SKILL\n  pass -> p\n  fail -> f\n# p\n@end victory\n# f\n@end death\n";
  it("passes and fails a test", () => {
    const pass = game(text, [4, 4]);
    pass.roll();
    expect(pass.state.ended).toBe("victory");
    const fail = game(text, [4, 5]);
    fail.roll();
    expect(fail.state.ended).toBe("death");
  });
  it("follows a dice table", () => {
    const g = game(STATE + "# s\n@start\n! roll 1d6\n  1-3 -> dead\n  4-6 -> t\n# t\n@end victory\n", [5]);
    g.roll();
    expect(g.state.section).toBe("t");
  });
});

describe("duels", () => {
  const text = STATE + '# s\n@start\n::: duel\nenemy "Rat" SKILL 5 STAMINA 2\nenemy "Big rat" SKILL 6 STAMINA 4\nwin -> won\nflee 1 -> away\n:::\n# won\n@end victory\n# away\n@end other\n';
  it("fights enemies one at a time and goes to win", () => {
    // Each round uses four faces: two for the reader, two for the enemy.
    const g = game(text, [6, 6, 1, 1, 3, 3, 3, 3, 1, 1, 6, 6, 6, 6, 1, 1], DUEL_HEAD);
    g.duelRound(); // reader 20 vs 7: Rat down
    expect(g.state.block?.run).toMatchObject({ enemy: 1, enemyHealth: 4, round: 1 });
    g.duelRound(); // 14 vs 12: Big rat 2
    g.duelRound(); // 10 vs 18: reader loses 2
    expect(g.state.numbers.STAMINA).toBe(8);
    expect(g.state.section).toBe("s");
    expect(() => g.choose(0)).toThrow();
    g.duelRound(); // Big rat 0: the duel is won
    expect(g.state.ended).toBe("victory");
  });
  it("ends in death through the global rule", () => {
    const g = game(text.replace("STAMINA  \"STAMINA\"  10", 'STAMINA  "STAMINA"  2'), [1, 1, 6, 6], DUEL_HEAD);
    g.duelRound();
    expect(g.state.ended).toBe("death");
  });
  it("lets the reader flee after the given rounds, at a cost", () => {
    const g = game(text, [3, 3, 3, 3], DUEL_HEAD);
    expect(g.canFlee).toBe(false);
    g.duelRound();
    expect(g.canFlee).toBe(true);
    g.flee();
    expect(g.state.numbers.STAMINA).toBe(8);
    expect(g.state.ended).toBe("other");
  });
});

describe("exact duel odds", () => {
  it("is even for equal sides", () => {
    expect(roundOdds(8, 8).win).toBeCloseTo(roundOdds(8, 8).lose);
    const odds = duelOdds({ playerAttack: 8, playerHealth: 10, enemies: [{ attack: 8, health: 10 }], damage: 2, isDead: (h) => h <= 0 });
    expect(odds.win).toBeCloseTo(0.5, 10);
  });
  it("matches games played through the engine", () => {
    const b = book(STATE + '# s\n@start\n::: duel\nenemy "Orc" SKILL 7 STAMINA 8\nenemy "Rat" SKILL 4 STAMINA 2\nwin -> won\n:::\n# won\n@end victory\n', DUEL_HEAD);
    const exact = duelOdds({
      playerAttack: 8,
      playerHealth: 10,
      enemies: [{ attack: 7, health: 8 }, { attack: 4, health: 2 }],
      damage: 2,
      isDead: (h) => h <= 0,
    }).win;
    const dice = seededDice(7);
    const n = 20000;
    let wins = 0;
    for (let i = 0; i < n; i++) {
      const g = new Game(b, dice);
      g.start();
      while (g.pending === "duel") g.duelRound();
      if (g.state.ended === "victory") wins++;
    }
    const sigma = Math.sqrt((exact * (1 - exact)) / n);
    expect(Math.abs(wins / n - exact)).toBeLessThan(4 * sigma);
  });
});

describe("The Salt Road, with recorded dice", () => {
  it("plays from Saltgate to the altar", () => {
    const { book: salt } = parseFile("tests/books/salt-road/salt-road.turn");
    const win = [6, 6, 1, 1];
    const faces = [4, 5, 5, 3, ...Array(6).fill(win).flat(), 6, ...Array(5).fill(win).flat()];
    const dice = recordedDice(faces);
    const g = new Game(salt, dice, { chosen: ["rope", "sword"] });
    g.start();
    expect(g.state.numbers).toMatchObject({ SKILL: 10, STAMINA: 22, LUCK: 9, gold: 10, days: 0 });
    expect(g.state.items).toEqual(["rope", "sword", "amulet"]);

    const pick = (target: string) => {
      const c = g.choices().find((x) => x.target === target && x.available);
      if (!c) throw new Error(`no available choice to ${target} in ${g.state.section}`);
      g.choose(c.index);
    };
    pick("road_north");
    pick("wolves");
    while (g.pending === "duel") g.duelRound();
    expect(g.state.section).toBe("wolves_fled");
    pick("crossroads");
    pick("shrine");
    expect(g.state.codewords).toContain("BELL");
    pick("crossroads"); // through return
    pick("marsh");
    pick("hill_fort");
    expect(g.state.items).toContain("lantern");
    pick("locked_gate");
    expect(g.choices().map((c) => c.available)).toEqual([false, true]);
    pick("tower");
    pick("fog_valley");
    g.roll();
    expect(g.state.section).toBe("chapel_door");
    pick("flooded_cellar");
    pick("chapel_crypt");
    pick("drowned_knight");
    while (g.pending === "duel") g.duelRound();
    expect(g.state.ended).toBe("victory");
    expect(g.state.items).not.toContain("amulet");
    expect(g.state.numbers.days).toBe(7);
    expect(dice.remaining()).toBe(0);
  });
});
