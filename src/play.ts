// Terminal player: plays a book through the shared evaluator, for playtesting before the web player exists.

import { createInterface } from "node:readline";
import type { Book, Inline, Section } from "./ir.js";
import { Game, type GameEvent } from "./engine/game.js";
import type { DiceSource } from "./engine/dice.js";
import type { BlockPlugin, MessageRef } from "./plugins/contract.js";
import { Messages } from "./messages.js";

export interface PlayIO {
  /** Shows a prompt and returns the next line typed by the reader. */
  ask: (prompt: string) => Promise<string>;
  write: (text: string) => void;
}

/** Line-based IO over streams. Lines that arrive before a prompt are kept, so piped input works. When input ends, every prompt answers "q". */
export function streamIO(input: NodeJS.ReadableStream, output: NodeJS.WritableStream): PlayIO & { close(): void } {
  const rl = createInterface({ input, terminal: false });
  const lines: string[] = [];
  const waiting: ((line: string) => void)[] = [];
  let closed = false;
  rl.on("line", (line) => {
    const w = waiting.shift();
    if (w) w(line);
    else lines.push(line);
  });
  rl.on("close", () => {
    closed = true;
    for (const w of waiting.splice(0)) w("q");
  });
  return {
    write: (t) => void output.write(t),
    ask: (prompt) => {
      output.write(prompt);
      const line = lines.shift();
      if (line !== undefined) return Promise.resolve(line);
      if (closed) return Promise.resolve("q");
      return new Promise((resolve) => waiting.push(resolve));
    },
    close: () => rl.close(),
  };
}

export function inlineText(inlines: Inline[]): string {
  return inlines
    .map((i) => {
      switch (i.type) {
        case "text":
          return i.value;
        case "em":
        case "strong":
          return inlineText(i.children);
        case "ref":
          return `[${i.target}]`;
      }
    })
    .join("");
}

function sectionText(s: Section): string {
  const out: string[] = [];
  for (const b of s.body) {
    if (b.type === "paragraph") out.push(inlineText(b.inlines));
    else if (b.type === "list") out.push(b.items.map((i) => "  * " + inlineText(i)).join("\n"));
    else out.push(`[image: ${b.alt || b.path}]`);
  }
  return out.join("\n\n");
}

export async function play(book: Book, dice: DiceSource, io: PlayIO, plugins: readonly BlockPlugin[] = []): Promise<void> {
  const msg = new Messages(book, plugins);
  const say = (plugin: string, m: MessageRef) => msg.plugin(plugin, m.key, m.vars ?? {});
  const { write } = io;
  const ask = async (q: string) => (await io.ask(q)).trim();
  const labels = new Map(book.state.map((d) => [d.id, d.type === "item" ? d.label : d.type === "stat" ? d.label : d.id]));

  for (const front of book.sections.filter((s) => s.directives.front)) {
    write(`\n== ${front.title ?? front.id} ==\n${sectionText(front)}\n`);
  }

  let chosen: string[] = [];
  if (book.choose) {
    const { count, items } = book.choose;
    write(`\nChoose ${count} of: ${items.map((id, i) => `${i + 1}. ${labels.get(id) ?? id}`).join("   ")}\n`);
    for (;;) {
      const picks = (await ask(`Your ${count} choices (numbers separated by spaces): `)).split(/[\s,]+/).map(Number);
      const ids = picks.map((n) => items[n - 1]).filter((x): x is string => x !== undefined);
      if (new Set(ids).size === count && ids.length === count) {
        chosen = ids;
        break;
      }
      write(`Please choose ${count} different numbers.\n`);
    }
  }

  const game = new Game(book, dice, { chosen, plugins });
  const show = (events: GameEvent[]) => {
    for (const e of events) write(describe(e, game, labels, say));
  };
  show(game.start());

  for (;;) {
    const p = game.pending;
    if (p === "end") {
      write(`\n*** THE END (${game.state.ended}) ***\n`);
      return;
    }
    if (p === "stuck") {
      write("\nThere is no way on from here: this section has no available exit.\n");
      return;
    }
    if (p === "inventory") {
      const item = game.state.pendingItems[0]!;
      write(`\nYour pack is full. To take ${labels.get(item)}, drop one of: ${game.state.items.map((id, i) => `${i + 1}. ${labels.get(id)}`).join("   ")}\n`);
      const a = await ask("Number to drop, or 0 to leave it: ");
      const drop = Number(a) === 0 ? null : (game.state.items[Number(a) - 1] ?? null);
      show(game.resolveInventory(drop));
      continue;
    }
    if (p === "roll") {
      if ((await ask("\n[Enter] to roll, s for your sheet, q to quit: ")) === "q") return;
      show(game.roll());
      continue;
    }
    if (p === "block" || p === "duel") {
      const exit = game.current.exit;
      if (exit?.type !== "plugin" && exit?.type !== "duel") return;
      const plugin = exit.type === "duel" ? "duel" : exit.plugin;
      const view = game.blockView();
      if (view.table) {
        write("\n  " + view.table.headers.map((h) => say(plugin, h)).join(" | ") + "\n");
        view.table.rows.forEach((r, i) => write(`${i === view.table!.current ? "> " : "  "}${r.join(" | ")}\n`));
      }
      for (const l of view.lines ?? []) write(`  ${say(plugin, l)}\n`);
      const actions = game.blockActions();
      write(actions.map((a, i) => `  ${i + 1}. ${say(plugin, a.label)}`).join("\n") + "\n");
      const a = await ask("Your action (s for your sheet, q to quit): ");
      if (a === "q") return;
      if (a === "s") {
        write(sheet(game, labels));
        continue;
      }
      const pick = actions[Number(a || "1") - 1];
      if (!pick) {
        write("Please type the number of an action.\n");
        continue;
      }
      show(game.blockAct(pick.id));
      continue;
    }
    const choices = game.choices().filter((c) => c.available);
    write("\n" + choices.map((c, i) => `  ${i + 1}. ${c.text ?? "Go on"} (${c.target})`).join("\n") + "\n");
    const a = await ask("Your choice (s for your sheet, q to quit): ");
    if (a === "q") return;
    if (a === "s") {
      write(sheet(game, labels));
      continue;
    }
    const pick = choices[Number(a) - 1];
    if (!pick) {
      write("Please type the number of a choice.\n");
      continue;
    }
    show(game.choose(pick.index));
  }
}

function describe(e: GameEvent, game: Game, labels: Map<string, string>, say: (plugin: string, m: MessageRef) => string): string {
  switch (e.type) {
    case "enter": {
      const s = game.book.sections.find((x) => x.id === e.section)!;
      return `\n== ${s.title ?? s.id} ==\n${sectionText(s)}\n`;
    }
    case "effect": {
      const name = labels.get(e.effect.id) ?? e.effect.id;
      if (typeof e.before === "number") return `  (${name}: ${e.before} -> ${e.after})\n`;
      return `  (${e.effect.op === "+" ? "gained" : "lost"}: ${name})\n`;
    }
    case "rule":
      return `  (a global rule sends you to ${e.target})\n`;
    case "roll":
      return `  (you roll ${e.faces.join(" + ")} = ${e.total})\n`;
    case "block":
      return e.log.map((m) => `  (${say(e.plugin, m)})\n`).join("");
    case "inventory-full":
    case "underflow":
      return "";
    case "drop":
      return e.kept ? `  (you drop ${labels.get(e.item)} and take ${labels.get(e.kept)})\n` : `  (you leave ${labels.get(e.item)})\n`;
    case "end":
      return "";
  }
}

function sheet(game: Game, labels: Map<string, string>): string {
  const st = game.state;
  const nums = Object.entries(st.numbers).map(([id, v]) => `${labels.get(id) ?? id} ${v}${st.maxima[id] !== null && st.maxima[id] !== undefined ? "/" + st.maxima[id] : ""}`);
  return `\n  ${nums.join("   ")}\n  Items: ${st.items.map((i) => labels.get(i)).join(", ") || "none"}\n  Codewords: ${st.codewords.join(", ") || "none"}\n`;
}
