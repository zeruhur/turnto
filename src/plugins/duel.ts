// The duel, built on the block plugin contract (section 9 of the specification).
//
// The core still parses `::: duel` and checks its metadata (E010, E011, E015), and the IR
// keeps its own `duel` exit, so books and IR consumers see no change. Everything else,
// the rounds, the reader's actions, what the player shows, the printed block and the
// rules page, comes from this object, through the same contract as any plugin.
//
// The duel uses the sentences of the core catalogue (duel.*, ui.*), so books that
// override them keep working.

import type { DuelConfig, DuelExit, PluginExit } from "../ir.js";
import { duelOdds } from "../engine/duel-math.js";
import type { BlockPlugin } from "./contract.js";

export interface DuelParams {
  enemies: { name: string; stats: Record<string, number> }[];
  /** Rounds after which the reader may flee, or null. */
  fleeAfter: number | null;
}

export interface DuelRun {
  enemy: number;
  enemyHealth: number;
  round: number;
}

export const duelBlock: BlockPlugin<DuelParams, DuelConfig, DuelRun> = {
  kind: "block",
  api: 1,
  name: "duel",
  schema: {
    params: {
      type: "object",
      required: ["enemies", "fleeAfter"],
      properties: {
        enemies: { type: "array", minItems: 1, items: { type: "object", required: ["name", "stats"] } },
        fleeAfter: { type: ["integer", "null"], minimum: 0 },
      },
    },
    config: { type: "object", required: ["attack", "health", "damage", "flee_cost"] },
  },

  // The core parses duels itself (it keeps the IR of format 0.1); see asPluginExit.
  parse() {
    throw new Error("the duel is parsed by the core");
  },
  reads: (_p, config) => (config ? [config.attack, config.health] : []),
  writes: (_p, config) => (config ? [config.health] : []),

  start(params, config) {
    return { enemy: 0, enemyHealth: params.enemies[0]!.stats[config!.health] ?? 0, round: 0 };
  },

  actions(params, config, run, state) {
    const out: ReturnType<BlockPlugin["actions"]> = [{ id: "fight", label: { key: "ui.fight" }, dice: 4 }];
    if (params.fleeAfter !== null && run.round >= params.fleeAfter) {
      // The cautious reader flees once health is down to a third.
      const health = state.numbers[config!.health] ?? 0;
      const max = state.maxima[config!.health] ?? health;
      out.push({ id: "flee", label: { key: "ui.flee" }, cautious: health <= max / 3 });
    }
    return out;
  },

  act(params, config, run, state, action, dice) {
    const cfg = config!;
    if (action === "flee") {
      return { run, changes: [{ id: cfg.health, add: -cfg.flee_cost }], log: [{ key: "ui.fled" }], exit: "flee" };
    }
    const enemy = params.enemies[run.enemy]!;
    // Two dice for the reader, then two for the enemy: the order of the core before 0.3.
    const [a, b] = dice.roll(2, 6);
    const [c, d] = dice.roll(2, 6);
    const you = a! + b! + (state.numbers[cfg.attack] ?? 0);
    const them = c! + d! + (enemy.stats[cfg.attack] ?? 0);
    const next = { ...run, round: run.round + 1 };
    const vars = { enemy: enemy.name, you, them };
    if (you < them) return { run: next, changes: [{ id: cfg.health, add: -cfg.damage }], log: [{ key: "ui.youAreHit", vars }] };
    if (you === them) return { run: next, changes: [], log: [{ key: "ui.tie", vars }] };
    next.enemyHealth -= cfg.damage;
    const log = [{ key: "ui.youHit", vars }];
    if (next.enemyHealth > 0) return { run: next, changes: [], log };
    log.push({ key: "ui.defeated", vars });
    const following = params.enemies[run.enemy + 1];
    if (!following) return { run: next, changes: [], log, exit: "win" };
    return { run: { ...next, enemy: run.enemy + 1, enemyHealth: following.stats[cfg.health] ?? 0 }, changes: [], log };
  },

  view(params, config, run) {
    const cfg = config!;
    return {
      table: {
        headers: [{ key: "ui.enemy" }, { key: `label:${cfg.attack}` }, { key: `label:${cfg.health}` }],
        rows: params.enemies.map((e, i) => [
          e.name,
          String(e.stats[cfg.attack] ?? ""),
          String(i < run.enemy ? 0 : i === run.enemy ? run.enemyHealth : (e.stats[cfg.health] ?? 0)),
        ]),
        current: run.enemy,
      },
    };
  },

  // The template provides #duel; built-in plugins may use template functions.
  typst: "",

  print(params, ctx) {
    const cfg = ctx.config!;
    const headers = `(${[ctx.t("ui.enemy"), ctx.label(cfg.attack), ctx.label(cfg.health)].map(ctx.str).join(", ")},)`;
    const enemies = params.enemies.map((x) => `(${ctx.str(x.name)}, ${x.stats[cfg.attack] ?? 0}, ${x.stats[cfg.health] ?? 0})`).join(", ");
    const sentences = [ctx.t("duel.win", { n: ctx.n("win") })];
    if (params.fleeAfter !== null) sentences.push(ctx.t("duel.flee", { rounds: params.fleeAfter, cost: cfg.flee_cost, HEALTH: ctx.label(cfg.health), n: ctx.n("flee") }));
    return `#duel(headers: ${headers}, enemies: (${enemies},))[${sentences.map((x) => ctx.text(x)).join(" ")}]`;
  },

  rules(ctx) {
    const cfg = ctx.config!;
    return [ctx.t("duel.intro") + " " + ctx.t("duel.round", { ATTACK: ctx.label(cfg.attack), HEALTH: ctx.label(cfg.health), damage: cfg.damage })];
  },

  // The duel's sentences are in the core catalogue.
  messages: { en: {} },
};

/** The odds of a duel, for the simulation report (DUEL lines). */
export const duelMath = { odds: duelOdds };

/** A duel of the IR as the block it is: the duel plugin, its parameters and its exits. */
export function asPluginExit(e: DuelExit): PluginExit {
  return {
    type: "plugin",
    plugin: "duel",
    params: { enemies: e.enemies.map((x) => ({ name: x.name, stats: x.stats })), fleeAfter: e.flee?.after ?? null } satisfies DuelParams,
    exits: [{ key: "win", target: e.win, label: "win" }, ...(e.flee ? [{ key: "flee", target: e.flee.target, label: `flee after ${e.flee.after}` }] : [])],
    src: e.src,
  };
}
