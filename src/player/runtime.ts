// Web player runtime. Bundled into the HTML file by `turnto build html`.
// It uses the same Game class as the simulations, so the player and the validator agree.

import type { Book, Inline, Section } from "../ir.js";
import { type DiceSource, seededDice } from "../engine/dice.js";
import { Game, GameError, type GameEvent } from "../engine/game.js";
import { Messages } from "../messages.js";
import { copyKey, type Numbering, numberOf } from "../numbering.js";

export interface PlayerData {
  book: Book;
  numbering: Numbering;
  config: { unavailableChoices: "hidden" | "disabled"; dice: "auto" | "manual"; undo: "debug" | "always" };
  images: Record<string, string>;
}

interface Saved {
  version: 1;
  chosen: string[];
  snapshot: string;
  events: GameEvent[];
  undo: { snapshot: string; events: GameEvent[] }[];
}

declare global {
  interface Window {
    TURNTO_DATA: PlayerData;
  }
}

type Child = Node | string | null | undefined | false;

function h(tag: string, attrs: Record<string, string | boolean | ((e: Event) => void)> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false) el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Dice entered by the reader, in manual mode. */
class ManualDice implements DiceSource {
  queue: number[] = [];
  die(sides: number): number {
    const f = this.queue.shift();
    if (f === undefined || f < 1 || f > sides) throw new GameError("missing dice");
    return f;
  }
}

export class Player {
  private readonly book: Book;
  private readonly msg: Messages;
  private readonly sections: Map<string, Section>;
  private readonly storageKey: string;
  private readonly auto: DiceSource;
  private readonly manual = new ManualDice();
  private game: Game | null = null;
  private chosen: string[] = [];
  private events: GameEvent[] = [];
  private undoStack: { snapshot: string; events: GameEvent[] }[] = [];
  private debug: boolean;

  constructor(
    private readonly data: PlayerData,
    private readonly root: HTMLElement,
  ) {
    this.book = data.book;
    this.msg = new Messages(this.book);
    this.sections = new Map(this.book.sections.map((s) => [s.id, s]));
    this.storageKey = `turnto:${this.book.meta.title}`;
    this.auto = seededDice(Math.floor(Math.random() * 2 ** 31));
    this.debug = location.hash.includes("debug");
    document.documentElement.lang = this.book.meta.lang;
    document.title = this.book.meta.title;
  }

  private get dice(): DiceSource {
    return this.data.config.dice === "manual" ? this.manual : this.auto;
  }

  start(): void {
    if (!this.load()) this.renderIntro();
    else this.render();
  }

  // ---------- saving ----------

  private save(): void {
    if (!this.game) return;
    const saved: Saved = { version: 1, chosen: this.chosen, snapshot: this.game.snapshot(), events: this.events, undo: this.undoStack.slice(-50) };
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(saved));
    } catch {
      // Storage can be full or disabled; the game goes on without saving.
    }
  }

  private load(json?: string): boolean {
    let text = json;
    if (text === undefined) {
      try {
        text = localStorage.getItem(this.storageKey) ?? undefined;
      } catch {
        return false;
      }
    }
    if (!text) return false;
    try {
      const saved = JSON.parse(text) as Saved;
      if (saved.version !== 1) return false;
      this.chosen = saved.chosen;
      this.game = new Game(this.book, this.dice, { chosen: saved.chosen });
      this.game.restore(saved.snapshot);
      this.events = saved.events;
      this.undoStack = saved.undo ?? [];
      return true;
    } catch {
      return false;
    }
  }

  private newGame(): void {
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      // ignore
    }
    this.game = null;
    this.events = [];
    this.undoStack = [];
    this.renderIntro();
  }

  /** Runs one action of the game, keeping an undo step. */
  private act(fn: (g: Game) => GameEvent[]): void {
    const g = this.game;
    if (!g) return;
    const before = { snapshot: g.snapshot(), events: this.events };
    try {
      this.events = fn(g);
    } catch (e) {
      if (e instanceof GameError) {
        alert(e.message);
        return;
      }
      throw e;
    }
    this.undoStack.push(before);
    this.save();
    this.render();
    window.scrollTo?.(0, 0);
  }

  private undo(): void {
    const step = this.undoStack.pop();
    if (!step || !this.game) return;
    this.game.restore(step.snapshot);
    this.events = step.events;
    this.save();
    this.render();
  }

  // ---------- text ----------

  private numberFor(target: string, from: string): string {
    const s = this.sections.get(target);
    const n = s?.directives.generic ? this.data.numbering.numbers[copyKey(target, from)] : this.data.numbering.numbers[target];
    return n === undefined ? target : String(n);
  }

  private inlines(list: Inline[]): Node[] {
    return list.map((i) => {
      switch (i.type) {
        case "text":
          return document.createTextNode(i.value);
        case "em":
          return h("em", {}, ...this.inlines(i.children));
        case "strong":
          return h("strong", {}, ...this.inlines(i.children));
        case "ref": {
          const n = this.data.numbering.numbers[i.target];
          return h("a", { href: "#", class: "ref", onclick: (e: Event) => (e.preventDefault(), this.showSection(i.target)) }, String(n ?? i.target));
        }
      }
    });
  }

  private body(s: Section): HTMLElement {
    const div = h("div", { class: "body" });
    for (const b of s.body) {
      if (b.type === "paragraph") div.append(h("p", {}, ...this.inlines(b.inlines)));
      else if (b.type === "list") div.append(h("ul", {}, ...b.items.map((i) => h("li", {}, ...this.inlines(i)))));
      else {
        const src = this.data.images[b.path];
        if (src) div.append(h("img", { src, alt: b.alt, class: `spot ${b.align ?? "block"}`, style: b.width ? `width:${b.width}` : "" }));
      }
    }
    return div;
  }

  private showSection(id: string): void {
    const s = this.sections.get(id);
    if (!s) return;
    const n = this.data.numbering.numbers[id];
    this.modal(h("div", {}, h("h2", {}, n === undefined ? (s.title ?? id) : this.msg.t("ui.section", { n })), this.body(s)));
  }

  private modal(content: HTMLElement): void {
    const dlg = h("dialog", { class: "modal", "aria-modal": "true" }, content, h("button", { onclick: () => dlg.remove() }, this.msg.t("ui.close")));
    document.body.append(dlg);
    (dlg as HTMLDialogElement).showModal?.();
    if (!(dlg as HTMLDialogElement).open) dlg.setAttribute("open", "");
  }

  // ---------- screens ----------

  private frame(main: HTMLElement): void {
    const g = this.game;
    const canUndo = g && this.undoStack.length > 0 && (this.data.config.undo === "always" || this.debug);
    const nav = h(
      "nav",
      {},
      g && h("button", { onclick: () => this.toggleSheet() }, this.msg.t("ui.sheet")),
      canUndo && h("button", { onclick: () => this.undo() }, this.msg.t("ui.undo")),
      g && h("button", { onclick: () => this.exportGame() }, this.msg.t("ui.export")),
      h("button", { onclick: () => this.importGame() }, this.msg.t("ui.import")),
      g && h("button", { onclick: () => this.newGame() }, this.msg.t("ui.newGame")),
      h("button", { class: "debug-toggle", "aria-pressed": String(this.debug), onclick: () => ((this.debug = !this.debug), this.render()) }, this.msg.t("ui.debug")),
    );
    this.root.replaceChildren(h("header", {}, h("h1", {}, this.book.meta.title), nav), main, g ? this.sheet() : "", this.debug && g ? this.debugPanel() : "");
  }

  private renderIntro(): void {
    const main = h("main", { id: "page" });
    for (const f of this.book.sections.filter((s) => s.directives.front)) {
      main.append(h("section", { class: "front" }, f.title ? h("h2", {}, f.title) : "", this.body(f)));
    }
    const choose = this.book.choose;
    const picked = new Set<string>();
    const begin = h("button", { class: "primary", onclick: () => this.begin([...picked], manualInputs) }, this.msg.t("ui.begin")) as HTMLButtonElement;
    if (choose) {
      begin.disabled = true;
      const boxes = choose.items.map((id) =>
        h(
          "label",
          {},
          h("input", {
            type: "checkbox",
            value: id,
            onchange: (e: Event) => {
              const box = e.target as HTMLInputElement;
              if (box.checked) picked.add(id);
              else picked.delete(id);
              begin.disabled = picked.size !== choose.count;
            },
          }),
          " " + this.msg.label(id),
        ),
      );
      main.append(h("fieldset", { class: "choose" }, h("legend", {}, this.msg.t("ui.choose", { count: choose.count })), ...boxes));
    }
    const manualInputs: HTMLInputElement[] = [];
    if (this.data.config.dice === "manual") {
      for (const d of this.book.state) {
        if (d.type !== "stat" || typeof d.initial === "number") continue;
        const fs = h("fieldset", { class: "dice" }, h("legend", {}, `${d.label}: ${this.msg.dice(d.initial)}`));
        for (let i = 0; i < d.initial.count; i++) {
          const input = h("input", { type: "number", min: "1", max: String(d.initial.sides), required: true, "aria-label": `${d.label} ${i + 1}` }) as HTMLInputElement;
          manualInputs.push(input);
          fs.append(input);
        }
        main.append(fs);
      }
    }
    main.append(begin);
    this.frame(main);
  }

  private begin(chosen: string[], manualInputs: HTMLInputElement[]): void {
    this.manual.queue = manualInputs.map((i) => Number(i.value));
    this.chosen = chosen;
    this.game = new Game(this.book, this.dice, { chosen });
    this.undoStack = [];
    this.events = this.game.start();
    this.save();
    this.render();
  }

  render(): void {
    const g = this.game;
    if (!g) return this.renderIntro();
    const s = g.current;
    const main = h("main", { id: "page" });

    const notes = this.notes();
    if (notes.length) main.append(h("div", { class: "notes", role: "status" }, ...notes.map((n) => h("p", {}, n))));

    const caller = s.directives.generic ? g.state.returnTo : null;
    const n = numberOf(this.data.numbering, s.id, caller);
    main.append(h("h2", { class: "number" }, n === undefined ? (s.title ?? s.id) : String(n), this.debug ? h("small", {}, ` ${s.id}${s.title ? " | " + s.title : ""}`) : ""));

    const plate = s.directives.plate;
    if (plate && this.data.images[plate.path]) {
      main.append(h("figure", { class: "plate" }, h("img", { src: this.data.images[plate.path]!, alt: plate.caption }), h("figcaption", {}, plate.caption)));
    }
    main.append(this.body(s));

    const effects = this.effectsOfCurrent();
    if (effects.length) main.append(h("ul", { class: "effects" }, ...effects.map((e) => h("li", {}, e))));

    main.append(this.exits(g));
    this.frame(main);
  }

  /** Roll results, duel rounds and rule jumps from the last action. */
  private notes(): string[] {
    const out: string[] = [];
    for (const e of this.events) {
      if (e.type === "roll") out.push(this.msg.t("ui.rolled", { faces: e.faces.join(" + "), total: e.total }));
      else if (e.type === "duel-round") {
        const key = e.winner === "player" ? "ui.youHit" : e.winner === "enemy" ? "ui.youAreHit" : "ui.tie";
        out.push(this.msg.t(key, { enemy: e.enemy, you: e.playerTotal, them: e.enemyTotal }));
      } else if (e.type === "duel-won") out.push(this.msg.t("ui.defeated", { enemy: e.enemy }));
      else if (e.type === "flee") out.push(this.msg.t("ui.fled"));
      else if (e.type === "drop") out.push(e.kept ? this.msg.t("item.lose", { item: this.msg.label(e.item) }) : this.msg.t("ui.leave", { item: this.msg.label(e.item) }));
    }
    return out;
  }

  /** Sentences of the effects applied on entering the current section, and of a rule that moved the reader. */
  private effectsOfCurrent(): string[] {
    const out: string[] = [];
    let last = -1;
    this.events.forEach((e, i) => {
      if (e.type === "enter") last = i;
    });
    const before = this.events.slice(0, Math.max(0, last));
    const rule = before.filter((e) => e.type === "rule").pop();
    for (const e of this.events.slice(last + 1)) if (e.type === "effect") out.push(this.msg.effect(e.effect));
    if (rule && rule.type === "rule") {
      const fired = this.events.slice(0, last).filter((e) => e.type === "effect").map((e) => (e.type === "effect" ? this.msg.effect(e.effect) : ""));
      return [...fired, ...out];
    }
    return out;
  }

  private exits(g: Game): HTMLElement {
    const box = h("div", { class: "exits" });
    const pending = g.pending;
    const s = g.current;
    if (pending === "end") {
      box.append(h("p", { class: "end" }, this.msg.t(`end.${g.state.ended}`)), h("button", { class: "primary", onclick: () => this.newGame() }, this.msg.t("ui.newGame")));
      return box;
    }
    if (pending === "inventory") {
      const item = g.state.pendingItems[0]!;
      box.append(h("p", {}, this.msg.t("ui.full", { item: this.msg.label(item) })));
      for (const own of g.state.items) box.append(h("button", { onclick: () => this.act((x) => x.resolveInventory(own)) }, this.msg.t("ui.drop", { item: this.msg.label(own) })));
      box.append(h("button", { onclick: () => this.act((x) => x.resolveInventory(null)) }, this.msg.t("ui.leave", { item: this.msg.label(item) })));
      return box;
    }
    if (pending === "roll" && s.exit?.type === "roll") {
      const exit = s.exit;
      if (exit.test) {
        const target = exit.test.target.type === "int" ? String(exit.test.target.value) : this.msg.t("roll.target.stat", { STAT: this.msg.label(exit.test.target.id) });
        const pass = exit.branches.find((b) => b.when === "pass")!.target;
        const fail = exit.branches.find((b) => b.when === "fail")!.target;
        box.append(h("p", {}, this.msg.t(`roll.test.${exit.test.cmp === "<=" ? "le" : "ge"}`, { dice: this.msg.dice(exit.dice), target, n1: this.numberFor(pass, s.id), n2: this.numberFor(fail, s.id) })));
      } else {
        box.append(h("p", {}, this.msg.t("roll.table", { dice: this.msg.dice(exit.dice) })));
        box.append(
          h("ul", { class: "table" }, ...exit.branches.map((b) => h("li", {}, this.msg.t("roll.row", { range: b.when === "range" ? (b.from === b.to ? String(b.from) : `${b.from}-${b.to}`) : b.when, n: this.numberFor(b.target, s.id) })))),
        );
      }
      box.append(this.diceButton(exit.dice.count, this.msg.t("ui.roll"), (x) => x.roll()));
      return box;
    }
    if (pending === "duel" && s.exit?.type === "duel" && g.state.duel) {
      const exit = s.exit;
      const cfg = this.book.meta.duel!;
      const rows = exit.enemies.map((e, i) => {
        const health = i < g.state.duel!.enemy ? 0 : i === g.state.duel!.enemy ? g.state.duel!.enemyHealth : (e.stats[cfg.health] ?? 0);
        return h("tr", { class: i === g.state.duel!.enemy ? "current" : "" }, h("td", {}, e.name), h("td", {}, String(e.stats[cfg.attack] ?? "")), h("td", {}, String(health)));
      });
      box.append(
        h("table", { class: "enemies" }, h("thead", {}, h("tr", {}, h("th", {}, this.msg.t("ui.enemy")), h("th", {}, this.msg.label(cfg.attack)), h("th", {}, this.msg.label(cfg.health)))), h("tbody", {}, ...rows)),
        h("p", {}, `${this.msg.label(cfg.health)}: ${g.state.numbers[cfg.health]}`),
      );
      box.append(this.diceButton(4, this.msg.t("ui.fight"), (x) => x.duelRound()));
      if (g.canFlee) box.append(h("button", { onclick: () => this.act((x) => x.flee()) }, this.msg.t("ui.flee")));
      return box;
    }
    const choices = g.choices();
    let shown = 0;
    for (const c of choices) {
      if (!c.available && this.data.config.unavailableChoices === "hidden") continue;
      const text = this.msg.choice(c.isElse ? (c.text ?? null) : c.text, this.numberFor(c.target, s.id));
      const label = c.isElse && !c.text ? this.msg.t("else", { n: this.numberFor(c.target, s.id) }) : text;
      box.append(h("button", { class: "choice", disabled: !c.available, onclick: () => this.act((x) => x.choose(c.index)) }, label));
      shown++;
    }
    if (shown === 0) box.append(h("p", { class: "end" }, this.msg.t("ui.stuck")));
    return box;
  }

  /** A button that rolls `count` dice: automatic, or with inputs for the reader's own dice. */
  private diceButton(count: number, label: string, fn: (g: Game) => GameEvent[]): HTMLElement {
    if (this.data.config.dice !== "manual") return h("button", { class: "primary", onclick: () => this.act(fn) }, label);
    const inputs = Array.from({ length: count }, (_, i) => h("input", { type: "number", min: "1", max: "6", required: true, "aria-label": `${i + 1}` }) as HTMLInputElement);
    const form = h(
      "form",
      {
        class: "dice",
        onsubmit: (e: Event) => {
          e.preventDefault();
          this.manual.queue = inputs.map((i) => Number(i.value));
          this.act(fn);
        },
      },
      h("p", {}, this.msg.t("ui.enterDice", { count })),
      ...inputs,
      h("button", { class: "primary", type: "submit" }, label),
    );
    return form;
  }

  // ---------- sheet ----------

  private toggleSheet(): void {
    const sheet = document.getElementById("sheet");
    if (sheet) sheet.hidden = !sheet.hidden;
  }

  private sheet(): HTMLElement {
    const g = this.game!;
    const st = g.state;
    const rows = this.book.state
      .filter((d) => d.type === "stat" || d.type === "counter")
      .map((d) => {
        const max = st.maxima[d.id];
        return h("tr", {}, h("th", {}, this.msg.label(d.id)), h("td", {}, `${st.numbers[d.id]}${max !== null && max !== undefined && d.type === "stat" ? " / " + max : ""}`));
      });
    const list = (ids: string[]) => (ids.length ? ids.map((i) => this.msg.label(i)).join(", ") : this.msg.t("ui.none"));
    return h(
      "aside",
      { id: "sheet", hidden: true, "aria-label": this.msg.t("ui.sheet") },
      h("h2", {}, this.msg.t("ui.sheet")),
      h("table", {}, h("tbody", {}, ...rows)),
      h("p", {}, h("strong", {}, this.msg.t("ui.items") + ": "), list(st.items)),
      h("p", {}, h("strong", {}, this.msg.t("ui.codewords") + ": "), st.codewords.length ? st.codewords.join(", ") : this.msg.t("ui.none")),
    );
  }

  // ---------- files ----------

  private exportGame(): void {
    this.save();
    let text = "";
    try {
      text = localStorage.getItem(this.storageKey) ?? "";
    } catch {
      return;
    }
    const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: `${this.book.meta.title}.json` });
    a.click();
  }

  private importGame(): void {
    const input = h("input", { type: "file", accept: "application/json" }) as HTMLInputElement;
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = await file.text();
      if (this.load(text)) {
        this.save();
        this.render();
      }
    });
    input.click();
  }

  // ---------- debug ----------

  private debugPanel(): HTMLElement {
    const g = this.game!;
    const select = h("select", {}, ...this.book.sections.filter((s) => !s.directives.front).map((s) => h("option", { value: s.id, selected: s.id === g.state.section }, `${this.data.numbering.numbers[s.id] ?? "-"} ${s.id}`))) as HTMLSelectElement;
    const area = h("textarea", { rows: "12", spellcheck: "false" }) as HTMLTextAreaElement;
    area.value = JSON.stringify(g.state, null, 2);
    return h(
      "aside",
      { class: "debug" },
      h("h2", {}, this.msg.t("ui.debug")),
      h("label", {}, this.msg.t("ui.jump") + " ", select, h("button", { onclick: () => this.act((x) => x.jump(select.value)) }, "->")),
      h("h3", {}, this.msg.t("ui.state")),
      area,
      h(
        "button",
        {
          onclick: () => {
            try {
              JSON.parse(area.value);
            } catch {
              return;
            }
            this.undoStack.push({ snapshot: g.snapshot(), events: this.events });
            g.restore(area.value);
            this.events = [];
            this.save();
            this.render();
          },
        },
        this.msg.t("ui.apply"),
      ),
    );
  }
}

if (typeof window !== "undefined" && window.TURNTO_DATA) {
  const root = document.getElementById("app");
  if (root) new Player(window.TURNTO_DATA, root).start();
}
