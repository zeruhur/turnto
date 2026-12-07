import { describe, expect, it } from "vitest";
import { elideItalian, Messages } from "../../src/index.js";
import { HEAD, parseText } from "./helpers.js";

describe("Italian elision before section numbers", () => {
  it("writes all'8, all'11, all'80 and all'800, and leaves al 12, al 18 and al 1000", () => {
    const cases: [number, string][] = [
      [1, "vai all'1."],
      [8, "vai all'8."],
      [11, "vai all'11."],
      [12, "vai al 12."],
      [18, "vai al 18."],
      [80, "vai all'80."],
      [89, "vai all'89."],
      [90, "vai al 90."],
      [181, "vai al 181."],
      [800, "vai all'800."],
      [1000, "vai al 1000."],
      [8000, "vai all'8000."],
    ];
    for (const [n, want] of cases) expect(elideItalian(`vai al ${n}.`)).toBe(want);
  });

  it("handles dal, del, nel and sul, capitals, and the number markers of the print backend", () => {
    expect(elideItalian("Torna dal 8, poi nel 11 e sul 80.")).toBe("Torna dall'8, poi nell'11 e sull'80.");
    expect(elideItalian("Al 8 trovi una porta.")).toBe("All'8 trovi una porta.");
    expect(elideItalian("vai al \u00018\u0002.")).toBe("vai all'\u00018\u0002.");
    expect(elideItalian("il canale 8, tale 11, normal 80")).toBe("il canale 8, tale 11, normal 80");
  });

  it("joins a preposition with the article that starts a placeholder", () => {
    expect(elideItalian("uguale a il tuo punteggio di ABILITÀ")).toBe("uguale al tuo punteggio di ABILITÀ");
    expect(elideItalian("di il fiume, da la riva, in i boschi, su gli scogli, a le porte")).toBe("del fiume, dalla riva, nei boschi, sugli scogli, alle porte");
    expect(elideItalian("casa il gatto, la porta")).toBe("casa il gatto, la porta");
  });

  it("applies to every sentence of an Italian book and to no English one", () => {
    const it = new Messages(parseText(HEAD.replace("title: Test", "title: Test\nlang: it") + "# a\n@start\n@end victory\nFine.\n").book);
    expect(it.choice("Se vuoi entrare", 8)).toBe("Se vuoi entrare, vai all'8.");
    expect(it.t("else", { n: 11 })).toBe("Altrimenti, vai all'11.");
    expect(it.t("rule.cmp.<=", { STAT: "RESISTENZA", v: 0, n: 80 })).toBe("Se RESISTENZA scende a 0 o meno, vai subito all'80.");
    const target = it.t("roll.target.stat", { STAT: "ABILITÀ" });
    expect(it.t("roll.test.le", { dice: "due dadi", target, n1: 45, n2: 8 })).toBe(
      "Tira due dadi. Se il risultato è minore o uguale al tuo punteggio di ABILITÀ, vai al 45. Altrimenti vai all'8.",
    );
    const en = new Messages(parseText(HEAD + "# a\n@start\n@end victory\nThe end.\n").book);
    expect(en.choice("If you go in", 8)).toBe("If you go in, turn to 8.");
  });
});
