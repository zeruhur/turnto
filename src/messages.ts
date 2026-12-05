// Message catalogues (section 7 of the specification). The print template and the web player
// build every generated sentence from these, so the book and the player say the same thing.

import type { Book, Dice, Effect, StateDecl } from "./ir.js";

export type Lang = "en" | "it";
export type Catalog = Record<string, string>;

const EN: Catalog = {
  choice: "{text}, turn to {n}.",
  goto: "Turn to {n}.",
  else: "Otherwise, turn to {n}.",
  "item.gain": "You take {item}.",
  "item.lose": "You lose {item}.",
  "item.lost": "This loss is permanent.",
  "codeword.gain": "Note the codeword {CODEWORD}.",
  "codeword.lose": "Cross out the codeword {CODEWORD}.",
  "counter.gain": "You gain {n} {unit}.",
  "counter.lose": "You lose {n} {unit}.",
  "stat.gain": "Restore {n} {STAT} {points}.",
  "stat.lose": "Lose {n} {STAT} {points}.",
  "stat.point": "point",
  "stat.points": "points",
  "roll.test.le": "Roll {dice}. If the total is equal to or less than {target}, turn to {n1}. Otherwise turn to {n2}.",
  "roll.test.ge": "Roll {dice}. If the total is equal to or more than {target}, turn to {n1}. Otherwise turn to {n2}.",
  "roll.target.stat": "your {STAT} score",
  "roll.table": "Roll {dice} and check the table.",
  "roll.row": "{range}: turn to {n}.",
  "plate.caption": "{caption} (see {n})",
  "end.victory": "The End.",
  "end.death": "The End.",
  "end.other": "The End.",
  "dice.1": "one die",
  "dice.2": "two dice",
  "dice.3": "three dice",
  "dice.n": "{count} dice",
  "dice.plus": "{dice} and add {k}",
  "dice.minus": "{dice} and subtract {k}",
  "duel.intro": "Fight your opponents one at a time.",
  "duel.round": "In each round, roll two dice and add your {ATTACK}; then roll two dice for your opponent and add its {ATTACK}. The higher total wins the round, and the loser loses {damage} {HEALTH} points. On a tie, nobody loses points.",
  "duel.win": "If you win, turn to {n}.",
  "duel.flee": "After {rounds} rounds you can flee: lose {cost} {HEALTH} points and turn to {n}.",
  "ui.begin": "Begin",
  "ui.newGame": "New game",
  "ui.continue": "Continue",
  "ui.undo": "Undo",
  "ui.sheet": "Character sheet",
  "ui.items": "Items",
  "ui.codewords": "Codewords",
  "ui.none": "none",
  "ui.roll": "Roll the dice",
  "ui.rolled": "You rolled {faces} = {total}.",
  "ui.fight": "Fight a round",
  "ui.flee": "Flee",
  "ui.enemy": "Opponent",
  "ui.health": "Health",
  "ui.youHit": "You hit {enemy} ({you} against {them}).",
  "ui.youAreHit": "{enemy} hits you ({you} against {them}).",
  "ui.tie": "Tie ({you} against {them}).",
  "ui.defeated": "{enemy} is defeated.",
  "ui.fled": "You flee.",
  "ui.ruleFired": "Turn to {n}.",
  "ui.choose": "Choose {count} of the following items.",
  "ui.full": "Your inventory is full. To take {item}, drop one of your items, or leave it.",
  "ui.drop": "Drop {item}",
  "ui.leave": "Leave {item}",
  "ui.enterDice": "Enter the {count} dice you rolled:",
  "ui.stuck": "There is no way on from here.",
  "ui.theEnd": "The End",
  "ui.export": "Save to file",
  "ui.import": "Load from file",
  "ui.debug": "Debug",
  "ui.jump": "Jump to",
  "ui.state": "State",
  "ui.apply": "Apply",
  "ui.close": "Close",
  "ui.section": "Section {n}",
};

const IT: Catalog = {
  choice: "{text}, vai al {n}.",
  goto: "Vai al {n}.",
  else: "Altrimenti, vai al {n}.",
  "item.gain": "Prendi {item}.",
  "item.lose": "Perdi {item}.",
  "item.lost": "Questa perdita è definitiva.",
  "codeword.gain": "Annota la parola chiave {CODEWORD}.",
  "codeword.lose": "Cancella la parola chiave {CODEWORD}.",
  "counter.gain": "Ottieni {n} {unit}.",
  "counter.lose": "Perdi {n} {unit}.",
  "stat.gain": "Recuperi {n} {points} di {STAT}.",
  "stat.lose": "Perdi {n} {points} di {STAT}.",
  "stat.point": "punto",
  "stat.points": "punti",
  "roll.test.le": "Tira {dice}. Se il risultato è minore o uguale a {target}, vai al {n1}. Altrimenti vai al {n2}.",
  "roll.test.ge": "Tira {dice}. Se il risultato è maggiore o uguale a {target}, vai al {n1}. Altrimenti vai al {n2}.",
  "roll.target.stat": "il tuo punteggio di {STAT}",
  "roll.table": "Tira {dice} e consulta la tabella.",
  "roll.row": "{range}: vai al {n}.",
  "plate.caption": "{caption} (vedi {n})",
  "end.victory": "Fine.",
  "end.death": "Fine.",
  "end.other": "Fine.",
  "dice.1": "un dado",
  "dice.2": "due dadi",
  "dice.3": "tre dadi",
  "dice.n": "{count} dadi",
  "dice.plus": "{dice} e aggiungi {k}",
  "dice.minus": "{dice} e togli {k}",
  "duel.intro": "Combatti contro gli avversari uno alla volta.",
  "duel.round": "In ogni round tira due dadi e aggiungi il tuo punteggio di {ATTACK}; poi tira due dadi per l'avversario e aggiungi il suo punteggio di {ATTACK}. Il totale più alto vince il round, e chi perde perde {damage} punti di {HEALTH}. In caso di parità nessuno perde punti.",
  "duel.win": "Se vinci, vai al {n}.",
  "duel.flee": "Dopo {rounds} round puoi fuggire: perdi {cost} punti di {HEALTH} e vai al {n}.",
  "ui.begin": "Inizia",
  "ui.newGame": "Nuova partita",
  "ui.continue": "Continua",
  "ui.undo": "Annulla",
  "ui.sheet": "Scheda del personaggio",
  "ui.items": "Oggetti",
  "ui.codewords": "Parole chiave",
  "ui.none": "nessuno",
  "ui.roll": "Tira i dadi",
  "ui.rolled": "Hai tirato {faces} = {total}.",
  "ui.fight": "Combatti un round",
  "ui.flee": "Fuggi",
  "ui.enemy": "Avversario",
  "ui.health": "Salute",
  "ui.youHit": "Colpisci {enemy} ({you} contro {them}).",
  "ui.youAreHit": "{enemy} ti colpisce ({you} contro {them}).",
  "ui.tie": "Parità ({you} contro {them}).",
  "ui.defeated": "{enemy} è sconfitto.",
  "ui.fled": "Fuggi.",
  "ui.ruleFired": "Vai al {n}.",
  "ui.choose": "Scegli {count} tra i seguenti oggetti.",
  "ui.full": "Il tuo inventario è pieno. Per prendere {item}, lascia uno dei tuoi oggetti, oppure rinuncia.",
  "ui.drop": "Lascia {item}",
  "ui.leave": "Rinuncia a {item}",
  "ui.enterDice": "Inserisci i {count} dadi che hai tirato:",
  "ui.stuck": "Da qui non c'è modo di proseguire.",
  "ui.theEnd": "Fine",
  "ui.export": "Salva su file",
  "ui.import": "Carica da file",
  "ui.debug": "Debug",
  "ui.jump": "Vai a",
  "ui.state": "Stato",
  "ui.apply": "Applica",
  "ui.close": "Chiudi",
  "ui.section": "Sezione {n}",
};

export const CATALOGS: Record<Lang, Catalog> = { en: EN, it: IT };

export class Messages {
  readonly catalog: Catalog;
  private readonly decls: Map<string, StateDecl>;

  constructor(book: Book) {
    this.catalog = { ...CATALOGS[book.meta.lang], ...(book.meta.messages ?? {}) };
    this.decls = new Map(book.state.map((d) => [d.id, d]));
  }

  t(key: string, vars: Record<string, string | number> = {}): string {
    const template = this.catalog[key] ?? key;
    return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  }

  choice(text: string | null, n: number | string): string {
    return text ? this.t("choice", { text, n }) : this.t("goto", { n });
  }

  dice(d: Dice): string {
    const base = d.count <= 3 ? this.t(`dice.${d.count}`) : this.t("dice.n", { count: d.count });
    if (d.modifier > 0) return this.t("dice.plus", { dice: base, k: d.modifier });
    if (d.modifier < 0) return this.t("dice.minus", { dice: base, k: -d.modifier });
    return base;
  }

  label(id: string): string {
    const d = this.decls.get(id);
    if (!d) return id;
    if (d.type === "item" || d.type === "stat") return d.label;
    if (d.type === "counter") return d.plural;
    return d.id;
  }

  /** The printed sentence of an effect. */
  effect(e: Effect): string {
    const d = this.decls.get(e.id);
    if (!d) return "";
    const gain = e.op === "+";
    switch (d.type) {
      case "item": {
        const s = this.t(gain ? "item.gain" : "item.lose", { item: d.label });
        return e.lost ? `${s} ${this.t("item.lost")}` : s;
      }
      case "codeword":
        return this.t(gain ? "codeword.gain" : "codeword.lose", { CODEWORD: d.id });
      case "counter": {
        const n = e.amount ?? 0;
        return this.t(gain ? "counter.gain" : "counter.lose", { n, unit: n === 1 ? d.singular : d.plural });
      }
      case "stat": {
        const n = e.amount ?? 0;
        return this.t(gain ? "stat.gain" : "stat.lose", { n, STAT: d.label, points: this.t(n === 1 ? "stat.point" : "stat.points") });
      }
    }
  }
}
