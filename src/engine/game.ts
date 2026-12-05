// The shared evaluator: the execution semantics of section 6 of the specification.
// The web player, the simulations and the terminal player all run games through this class.

import type { Book, Choice, Cond, Effect, EndKind, Operand, Section, StateDecl } from "../ir.js";
import { type DiceSource, roll } from "./dice.js";

export interface GameState {
  /** Current section id. */
  section: string;
  /** Current value of every stat and counter. */
  numbers: Record<string, number>;
  /** Upper limit of every stat and counter; null means no limit. Stat limits are fixed when the initial value is rolled. */
  maxima: Record<string, number | null>;
  items: string[];
  codewords: string[];
  /** Items removed with `lost`. */
  lost: string[];
  /** Where `return` leads, set when the reader enters a generic section. */
  returnTo: string | null;
  ended: EndKind | null;
  duel: DuelProgress | null;
  /** Items the reader gained with a full inventory: the reader must drop something or leave them. */
  pendingItems: string[];
  /** Number of section entries so far. */
  steps: number;
}

export interface DuelProgress {
  enemy: number;
  enemyHealth: number;
  round: number;
}

export type GameEvent =
  | { type: "enter"; section: string }
  | { type: "effect"; effect: Effect; before: number | boolean; after: number | boolean }
  | { type: "rule"; target: string }
  | { type: "roll"; faces: number[]; total: number; target: string }
  | { type: "duel-round"; enemy: string; playerTotal: number; enemyTotal: number; winner: "player" | "enemy" | "tie"; playerHealth: number; enemyHealth: number }
  | { type: "duel-won"; enemy: string }
  | { type: "flee"; cost: number }
  | { type: "inventory-full"; item: string }
  /** An effect tried to take a stat or counter below its minimum and was stopped there. */
  | { type: "underflow"; effect: Effect; before: number; wanted: number }
  | { type: "drop"; item: string; kept: string | null }
  | { type: "end"; kind: EndKind };

export interface ChoiceView {
  index: number;
  text: string | null;
  /** The section the choice leads to, with `return` already resolved. */
  target: string;
  available: boolean;
  isElse: boolean;
}

export class GameError extends Error {}

const MAX_CHAIN = 100;

export class Game {
  state: GameState;
  /** Events of the last action. */
  events: GameEvent[] = [];
  private readonly sections = new Map<string, Section>();
  private readonly decls = new Map<string, StateDecl>();

  constructor(
    readonly book: Book,
    private readonly dice: DiceSource,
    options: { chosen?: string[] } = {},
  ) {
    for (const s of book.sections) this.sections.set(s.id, s);
    for (const d of book.state) this.decls.set(d.id, d);
    this.state = this.initialState(options.chosen ?? []);
  }

  // ---------- setup ----------

  private initialState(chosen: string[]): GameState {
    const numbers: Record<string, number> = {};
    const maxima: Record<string, number | null> = {};
    for (const d of this.book.state) {
      if (d.type === "stat") {
        const value = typeof d.initial === "number" ? d.initial : roll(d.initial, this.dice).total;
        numbers[d.id] = value;
        maxima[d.id] = d.max === "initial" ? value : d.max;
      } else if (d.type === "counter") {
        numbers[d.id] = d.start;
        maxima[d.id] = d.max;
      }
    }
    const choose = this.book.choose;
    if (choose) {
      if (chosen.length !== choose.count) throw new GameError(`choose exactly ${choose.count} items`);
      for (const id of chosen) if (!choose.items.includes(id)) throw new GameError(`'${id}' is not one of the items to choose from`);
    } else if (chosen.length) throw new GameError("this book has no initial choice of items");
    const start = this.book.sections.find((s) => s.directives.start);
    if (!start) throw new GameError("the book has no @start section");
    return {
      section: start.id,
      numbers,
      maxima,
      items: [...new Set(chosen)],
      codewords: [],
      lost: [],
      returnTo: null,
      ended: null,
      duel: null,
      pendingItems: [],
      steps: 0,
    };
  }

  /** Enters the start section. Call once, after the constructor. */
  start(): GameEvent[] {
    return this.act(() => this.enter(this.state.section, 0));
  }

  get current(): Section {
    const s = this.sections.get(this.state.section);
    if (!s) throw new GameError(`unknown section '${this.state.section}'`);
    return s;
  }

  /** What the reader must do next. */
  get pending(): "end" | "inventory" | "roll" | "duel" | "choice" | "stuck" {
    if (this.state.ended) return "end";
    if (this.state.pendingItems.length) return "inventory";
    const exit = this.current.exit;
    if (exit?.type === "roll") return "roll";
    if (exit?.type === "duel") return "duel";
    if (exit?.type === "choices" && this.choices().some((c) => c.available)) return "choice";
    return "stuck";
  }

  snapshot(): string {
    return JSON.stringify(this.state);
  }

  restore(snapshot: string): void {
    this.state = JSON.parse(snapshot) as GameState;
    this.events = [];
  }

  private act(fn: () => void): GameEvent[] {
    this.events = [];
    fn();
    return this.events;
  }

  // ---------- conditions ----------

  evalCond(cond: Cond): boolean {
    switch (cond.op) {
      case "and":
        return cond.args.every((c) => this.evalCond(c));
      case "or":
        return cond.args.some((c) => this.evalCond(c));
      case "not":
        return !this.evalCond(cond.arg);
      case "has":
        return this.state.items.includes(cond.id) || this.state.codewords.includes(cond.id);
      case "cmp": {
        const a = this.state.numbers[cond.id] ?? 0;
        const b = this.operand(cond.value);
        switch (cond.cmp) {
          case "<":
            return a < b;
          case "<=":
            return a <= b;
          case "=":
            return a === b;
          case ">=":
            return a >= b;
          case ">":
            return a > b;
        }
      }
    }
  }

  private operand(op: Operand): number {
    return op.type === "int" ? op.value : (this.state.numbers[op.id] ?? 0);
  }

  // ---------- entering sections ----------

  /** Enters a section and applies it. Returns true if a global rule moved the reader elsewhere. */
  private enter(id: string, depth: number): void {
    if (depth > MAX_CHAIN) throw new GameError(`more than ${MAX_CHAIN} sections in one chain: check the global rules for a loop`);
    const s = this.sections.get(id);
    if (!s) throw new GameError(`unknown section '${id}'`);
    const prev = this.sections.get(this.state.section);
    if (s.directives.generic && prev && !prev.directives.generic && this.state.steps > 0) this.state.returnTo = prev.id;
    this.state.section = id;
    this.state.steps++;
    this.state.duel = null;
    this.events.push({ type: "enter", section: id });

    for (const e of s.effects) {
      if (e.cond && !this.evalCond(e.cond)) continue;
      if (this.apply(e) && this.fireRules(depth)) return;
    }
    if (s.directives.end) {
      this.state.ended = s.directives.end;
      this.events.push({ type: "end", kind: s.directives.end });
      return;
    }
    if (s.exit?.type === "duel") {
      const first = s.exit.enemies[0]!;
      this.state.duel = { enemy: 0, enemyHealth: first.stats[this.duelConfig().health] ?? 0, round: 0 };
    }
  }

  /** Checks the global rules after a change of state. Returns true if one fired. */
  private fireRules(depth: number): boolean {
    if (this.state.ended) return false;
    for (const r of this.book.rules) {
      if (r.target !== this.state.section && this.evalCond(r.cond)) {
        this.events.push({ type: "rule", target: r.target });
        this.enter(r.target, depth + 1);
        return true;
      }
    }
    return false;
  }

  /** Applies one effect. Returns true if the state changed. */
  private apply(e: Effect): boolean {
    const d = this.decls.get(e.id);
    if (!d) throw new GameError(`'${e.id}' is not declared`);
    const st = this.state;
    if (d.type === "item") {
      const had = st.items.includes(e.id);
      if (e.op === "+") {
        if (had) return false;
        if (this.book.inventoryMax !== null && st.items.length >= this.book.inventoryMax) {
          st.pendingItems.push(e.id);
          this.events.push({ type: "inventory-full", item: e.id });
          return false;
        }
        st.items.push(e.id);
      } else {
        if (!had) return false;
        st.items = st.items.filter((i) => i !== e.id);
        if (e.lost && !st.lost.includes(e.id)) st.lost.push(e.id);
      }
      this.events.push({ type: "effect", effect: e, before: had, after: !had });
      return true;
    }
    if (d.type === "codeword") {
      const had = st.codewords.includes(e.id);
      if (e.op === "+" ? had : !had) return false;
      st.codewords = e.op === "+" ? [...st.codewords, e.id] : st.codewords.filter((c) => c !== e.id);
      this.events.push({ type: "effect", effect: e, before: had, after: !had });
      return true;
    }
    const before = st.numbers[e.id] ?? 0;
    const wanted = before + (e.op === "+" ? 1 : -1) * (e.amount ?? 0);
    if (wanted < d.min) this.events.push({ type: "underflow", effect: e, before, wanted });
    const after = this.clamp(e.id, wanted);
    if (after === before) return false;
    st.numbers[e.id] = after;
    this.events.push({ type: "effect", effect: e, before, after });
    return true;
  }

  private clamp(id: string, value: number): number {
    const d = this.decls.get(id);
    const min = d?.type === "stat" || d?.type === "counter" ? d.min : 0;
    const max = this.state.maxima[id] ?? null;
    return Math.max(min, max === null ? value : Math.min(max, value));
  }

  /** Debug: enters any section and applies it, as if the reader had turned to it. */
  jump(id: string): GameEvent[] {
    if (!this.sections.has(id)) throw new GameError(`unknown section '${id}'`);
    return this.act(() => {
      this.state.ended = null;
      this.state.pendingItems = [];
      this.enter(id, 0);
    });
  }

  // ---------- choices ----------

  choices(): ChoiceView[] {
    const exit = this.current.exit;
    if (exit?.type !== "choices") return [];
    const views: ChoiceView[] = exit.choices.map((c, index) => ({
      index,
      text: c.text,
      target: this.resolve(c),
      available: c.cond ? this.evalCond(c.cond) : true,
      isElse: false,
    }));
    if (exit.else) {
      const anyConditional = exit.choices.some((c, i) => c.cond && views[i]!.available);
      views.push({ index: views.length, text: exit.else.text, target: exit.else.target, available: !anyConditional, isElse: true });
    }
    return views;
  }

  private resolve(c: Choice): string {
    if (c.target !== "return") return c.target;
    return this.state.returnTo ?? c.target;
  }

  choose(index: number): GameEvent[] {
    if (this.pending !== "choice") throw new GameError(`cannot choose now: the game is waiting for ${this.pending}`);
    const view = this.choices()[index];
    if (!view) throw new GameError(`there is no choice ${index}`);
    if (!view.available) throw new GameError(`choice ${index} is not available`);
    if (view.target === "return") throw new GameError("'return' has nowhere to go");
    return this.act(() => this.enter(view.target, 0));
  }

  // ---------- inventory ----------

  /** Resolves the first pending item: drop `drop` to keep it, or pass null to leave it. */
  resolveInventory(drop: string | null): GameEvent[] {
    const item = this.state.pendingItems[0];
    if (item === undefined) throw new GameError("no item is waiting");
    return this.act(() => {
      this.state.pendingItems.shift();
      if (drop === null) {
        this.events.push({ type: "drop", item, kept: null });
        return;
      }
      if (!this.state.items.includes(drop)) throw new GameError(`the reader does not have '${drop}'`);
      this.state.items = [...this.state.items.filter((i) => i !== drop), item];
      this.events.push({ type: "drop", item: drop, kept: item });
    });
  }

  // ---------- rolls ----------

  roll(): GameEvent[] {
    const exit = this.current.exit;
    if (this.pending !== "roll" || exit?.type !== "roll") throw new GameError("there is no roll to make");
    return this.act(() => {
      const r = roll(exit.dice, this.dice);
      let target: string | undefined;
      if (exit.test) {
        const v = this.operand(exit.test.target);
        const pass = exit.test.cmp === "<=" ? r.total <= v : r.total >= v;
        target = exit.branches.find((b) => b.when === (pass ? "pass" : "fail"))?.target;
      } else {
        target = exit.branches.find((b) => b.when === "range" && r.total >= b.from && r.total <= b.to)?.target;
      }
      if (!target) throw new GameError(`no branch for a roll of ${r.total}`);
      this.events.push({ type: "roll", faces: r.faces, total: r.total, target });
      this.enter(target, 0);
    });
  }

  // ---------- duels ----------

  private duelConfig() {
    const cfg = this.book.meta.duel;
    if (!cfg) throw new GameError("the book has duels but no duel metadata");
    return cfg;
  }

  get canFlee(): boolean {
    const exit = this.current.exit;
    return exit?.type === "duel" && exit.flee !== null && (this.state.duel?.round ?? 0) >= exit.flee.after;
  }

  /** Plays one round of the current duel. */
  duelRound(): GameEvent[] {
    const exit = this.current.exit;
    const progress = this.state.duel;
    if (this.pending !== "duel" || exit?.type !== "duel" || !progress) throw new GameError("there is no duel to fight");
    const cfg = this.duelConfig();
    return this.act(() => {
      const enemy = exit.enemies[progress.enemy]!;
      const two = { count: 2, sides: 6, modifier: 0 };
      const playerTotal = roll(two, this.dice).total + (this.state.numbers[cfg.attack] ?? 0);
      const enemyTotal = roll(two, this.dice).total + (enemy.stats[cfg.attack] ?? 0);
      progress.round++;
      const winner = playerTotal > enemyTotal ? "player" : playerTotal < enemyTotal ? "enemy" : "tie";
      if (winner === "player") progress.enemyHealth -= cfg.damage;
      if (winner === "enemy") this.state.numbers[cfg.health] = this.clamp(cfg.health, (this.state.numbers[cfg.health] ?? 0) - cfg.damage);
      this.events.push({
        type: "duel-round",
        enemy: enemy.name,
        playerTotal,
        enemyTotal,
        winner,
        playerHealth: this.state.numbers[cfg.health] ?? 0,
        enemyHealth: progress.enemyHealth,
      });
      if (winner === "enemy" && this.fireRules(0)) return;
      if (progress.enemyHealth <= 0) {
        this.events.push({ type: "duel-won", enemy: enemy.name });
        const next = exit.enemies[progress.enemy + 1];
        if (next) {
          progress.enemy++;
          progress.enemyHealth = next.stats[cfg.health] ?? 0;
        } else this.enter(exit.win, 0);
      }
    });
  }

  flee(): GameEvent[] {
    const exit = this.current.exit;
    if (!this.canFlee || exit?.type !== "duel" || !exit.flee) throw new GameError("the reader cannot flee now");
    const cfg = this.duelConfig();
    const target = exit.flee.target;
    return this.act(() => {
      this.state.numbers[cfg.health] = this.clamp(cfg.health, (this.state.numbers[cfg.health] ?? 0) - cfg.flee_cost);
      this.events.push({ type: "flee", cost: cfg.flee_cost });
      if (this.fireRules(0)) return;
      this.enter(target, 0);
    });
  }
}
