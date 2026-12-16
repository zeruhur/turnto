// Simulations: many games played through the shared evaluator with different choice policies.
// They give the statistics of the report and estimate the warnings that depend on the game state:
// W103 (impossible condition), W104 (dead-end state), W108 (lost item obtainable again),
// W115 (effect below the minimum). These warnings are marked as "probable".

import type { Diagnostics } from "../diagnostics.js";
import type { Book, Cond, Dice, EndKind, Section } from "../ir.js";
import { condIds } from "../parser/conditions.js";
import { seededDice, seededRandom } from "../engine/dice.js";
import { duelMath } from "../plugins/duel.js";
import { Game, GameError, type GameEvent } from "../engine/game.js";
import type { BlockPlugin } from "../plugins/contract.js";

export type Policy = "random" | "cautious" | "greedy";
export const POLICIES: Policy[] = ["random", "cautious", "greedy"];

export interface SimOptions {
  runs: number;
  seed: number;
  /** A game that takes more section entries than this is considered stuck in a loop. */
  maxSteps?: number;
  /** The block plugins of the book. */
  plugins?: readonly BlockPlugin[];
}

/** Exact odds of the exits of a plugin block, for the lowest, average and highest starting stats. */
export interface BlockReport {
  section: string;
  plugin: string;
  odds: Record<string, { min: number; average: number; max: number }>;
}

export interface PolicyStats {
  policy: Policy;
  games: number;
  victories: number;
  endings: Record<EndKind | "stuck", number>;
  /** Average number of section entries in the games that reached an ending. */
  averageLength: number;
}

export interface DuelReport {
  section: string;
  /** Probability of winning at the minimum, average and maximum starting stats. */
  win: { min: number; average: number; max: number };
}

export interface SimReport {
  policies: PolicyStats[];
  /** Total entries of each section over all games. */
  visits: Record<string, number>;
  /** How many games reached each ending section. */
  endings: Record<string, number>;
  duels: DuelReport[];
  blocks: BlockReport[];
}

interface Observations {
  /** section -> choice index -> [visits, times available] */
  choices: Map<string, Map<number, [number, number]>>;
  traps: Map<string, number>;
  regained: Map<string, { section: string; count: number }>;
  underflows: Map<string, { section: string; id: string; count: number; at: Section }>;
}

/** Runs the simulations, adds the probable warnings to `diags` and returns the statistics. */
export function simulate(book: Book, diags: Diagnostics, options: SimOptions): SimReport {
  const maxSteps = options.maxSteps ?? 1000;
  const sections = new Map(book.sections.map((s) => [s.id, s]));
  const obs: Observations = { choices: new Map(), traps: new Map(), regained: new Map(), underflows: new Map() };
  const visits: Record<string, number> = {};
  const endingVisits: Record<string, number> = {};
  const policies: PolicyStats[] = [];
  const random = seededRandom(options.seed ^ 0x5eed);
  const dice = seededDice(options.seed);
  const perPolicy = Math.max(1, Math.round(options.runs / POLICIES.length));

  for (const policy of POLICIES) {
    const stats: PolicyStats = { policy, games: 0, victories: 0, endings: { victory: 0, death: 0, other: 0, stuck: 0 }, averageLength: 0 };
    let totalLength = 0;
    let finished = 0;
    for (let run = 0; run < perPolicy; run++) {
      const result = playOne(book, sections, policy, random, dice, maxSteps, obs, visits, options.plugins ?? []);
      stats.games++;
      if (result.ending !== "stuck") {
        totalLength += result.steps;
        finished++;
      }
      stats.endings[result.ending]++;
      if (result.ending === "victory") stats.victories++;
      if (result.endSection) endingVisits[result.endSection] = (endingVisits[result.endSection] ?? 0) + 1;
    }
    stats.averageLength = finished ? totalLength / finished : 0;
    policies.push(stats);
  }

  report(book, sections, obs, diags);
  return { policies, visits, endings: endingVisits, duels: duelReports(book), blocks: blockReports(book, options.plugins ?? []) };
}

// ---------- one game ----------

function playOne(
  book: Book,
  sections: Map<string, Section>,
  policy: Policy,
  random: () => number,
  dice: ReturnType<typeof seededDice>,
  maxSteps: number,
  obs: Observations,
  visits: Record<string, number>,
  plugins: readonly BlockPlugin[],
): { ending: EndKind | "stuck"; steps: number; endSection: string | null } {
  const chosen = book.choose ? pickSome(book.choose.items, book.choose.count, random) : [];
  const game = new Game(book, dice, { chosen, plugins });
  const lostSoFar = new Set<string>();
  const recent: string[] = [];
  const firstSeen = new Map<string, number>();

  const observe = (events: GameEvent[]) => {
    for (const e of events) {
      if (e.type === "enter") {
        visits[e.section] = (visits[e.section] ?? 0) + 1;
        if (!firstSeen.has(e.section)) firstSeen.set(e.section, firstSeen.size);
        recent.push(e.section);
        if (recent.length > 60) recent.shift();
      } else if (e.type === "effect") {
        if (e.effect.lost) lostSoFar.add(e.effect.id);
        else if (e.effect.op === "+" && lostSoFar.has(e.effect.id)) {
          const r = obs.regained.get(e.effect.id) ?? { section: game.state.section, count: 0 };
          r.count++;
          obs.regained.set(e.effect.id, r);
        }
      } else if (e.type === "underflow") {
        const key = `${game.state.section}:${e.effect.id}`;
        const u = obs.underflows.get(key) ?? { section: game.state.section, id: e.effect.id, count: 0, at: sections.get(game.state.section)! };
        u.count++;
        obs.underflows.set(key, u);
      }
    }
  };

  try {
    observe(game.start());
    while (game.state.steps <= maxSteps) {
      const pending = game.pending;
      if (pending === "end") return { ending: game.state.ended!, steps: game.state.steps, endSection: game.state.section };
      if (pending === "stuck") {
        // A section with no exits is W102, reported by the static analysis; only real dead ends count here.
        if (game.current.exit !== null) obs.traps.set(game.state.section, (obs.traps.get(game.state.section) ?? 0) + 1);
        return { ending: "stuck", steps: game.state.steps, endSection: null };
      }
      if (pending === "inventory") {
        const keep = policy !== "cautious" && random() < 0.5;
        observe(game.resolveInventory(keep ? game.state.items[Math.floor(random() * game.state.items.length)]! : null));
        continue;
      }
      if (pending === "roll") {
        observe(game.roll());
        continue;
      }
      if (pending === "block" || pending === "duel") {
        // Random takes any action. Cautious takes the first safe action, or else the first one;
        // greedy takes the first action that is not marked safe, or else the first one.
        const actions = game.blockActions();
        const pick =
          policy === "random"
            ? actions[Math.floor(random() * actions.length)]!
            : policy === "cautious"
              ? (actions.find((a) => a.cautious) ?? actions[0]!)
              : (actions.find((a) => !a.cautious) ?? actions[0]!);
        observe(game.blockAct(pick.id));
        continue;
      }
      const views = game.choices();
      let perSection = obs.choices.get(game.state.section);
      if (!perSection) obs.choices.set(game.state.section, (perSection = new Map()));
      for (const v of views) {
        const c = perSection.get(v.index) ?? [0, 0];
        c[0]++;
        if (v.available) c[1]++;
        perSection.set(v.index, c);
      }
      const pick = choose(views.filter((v) => v.available), policy, sections, random);
      observe(game.choose(pick));
    }
  } catch (e) {
    if (!(e instanceof GameError)) throw e;
    return { ending: "stuck", steps: game.state.steps, endSection: null };
  }

  // Too many steps: a loop. Report it only if no available choice leads out of it.
  const loop = new Set(recent);
  const leaves = game.pending === "choice" && game.choices().some((v) => v.available && !loop.has(v.target));
  if (!leaves && game.pending === "choice") {
    // The trap is reported where the reader first entered it.
    const entry = [...loop].sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0))[0] ?? game.state.section;
    obs.traps.set(entry, (obs.traps.get(entry) ?? 0) + 1);
  }
  return { ending: "stuck", steps: game.state.steps, endSection: null };
}

function choose(
  available: { index: number; target: string; isElse: boolean }[],
  policy: Policy,
  sections: Map<string, Section>,
  random: () => number,
): number {
  const any = () => available[Math.floor(random() * available.length)]!.index;
  if (policy === "random" || random() < 0.2) return any();
  const score = (target: string) => {
    const s = sections.get(target);
    if (!s) return 0;
    const gains = s.effects.filter((e) => e.op === "+").length - s.effects.filter((e) => e.op === "-").length;
    if (policy === "greedy") return gains;
    // Cautious: avoids losses and endings other than victory.
    return -s.effects.filter((e) => e.op === "-").length - (s.directives.end && s.directives.end !== "victory" ? 10 : 0);
  };
  let best = available[0]!;
  for (const v of available) if (score(v.target) > score(best.target)) best = v;
  return best.index;
}

function pickSome<T>(list: T[], n: number, random: () => number): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, n);
}

// ---------- warnings ----------

const MIN_EVIDENCE = 20;

function report(book: Book, sections: Map<string, Section>, obs: Observations, diags: Diagnostics): void {
  const probable = { probable: true };
  for (const [sid, perChoice] of obs.choices) {
    const s = sections.get(sid)!;
    if (s.exit?.type !== "choices") continue;
    for (const [index, [seen, available]] of perChoice) {
      const choice = s.exit.choices[index];
      if (!choice?.cond || available > 0 || seen < MIN_EVIDENCE) continue;
      diags.add("W103", `the condition of this choice was never true in ${seen} visits`, choice.src, sid, probable);
    }
  }
  for (const [sid, count] of obs.traps) {
    const s = sections.get(sid)!;
    diags.add("W104", `${count} simulated games got stuck here, with no way to reach an ending`, s.src, sid, probable);
  }
  const decls = new Map(book.state.map((d) => [d.id, d]));
  for (const [id, r] of obs.regained) {
    const d = decls.get(id)!;
    diags.add("W108", `'${id}' was lost for good, but ${r.count} simulated games obtained it again`, d.src, undefined, { element: id, probable: true });
  }
  const ruled = new Set(book.rules.flatMap((r) => condIds(r.cond).map((c) => c.id)));
  for (const u of obs.underflows.values()) {
    if (ruled.has(u.id)) continue;
    const effect = u.at.effects.find((e) => e.id === u.id && e.op === "-");
    diags.add("W115", `in ${u.count} simulated games this effect took ${u.id} below its minimum`, effect?.src ?? u.at.src, u.section, { element: u.id, probable: true });
  }
}

// ---------- duel odds ----------

function range(v: number | Dice): { min: number; average: number; max: number } {
  if (typeof v === "number") return { min: v, average: v, max: v };
  return { min: v.count + v.modifier, average: Math.round((v.count * (v.sides + 1)) / 2 + v.modifier), max: v.count * v.sides + v.modifier };
}

function duelReports(book: Book): DuelReport[] {
  const cfg = book.meta.duel;
  if (!cfg) return [];
  const stat = (id: string) => book.state.find((d) => d.id === id);
  const attack = stat(cfg.attack);
  const health = stat(cfg.health);
  if (attack?.type !== "stat" || health?.type !== "stat") return [];
  const deathRules = book.rules.filter((r) => condIds(r.cond).some((c) => c.id === cfg.health));
  const isDead = (h: number) => deathRules.some((r) => evalWith(r.cond, cfg.health, h));
  const a = range(attack.initial);
  const h = range(health.initial);
  const out: DuelReport[] = [];
  for (const s of book.sections) {
    if (s.exit?.type !== "duel") continue;
    const enemies = s.exit.enemies.map((e) => ({ attack: e.stats[cfg.attack] ?? 0, health: e.stats[cfg.health] ?? 0 }));
    const odds = (pa: number, ph: number) => duelMath.odds({ playerAttack: pa, playerHealth: ph, enemies, damage: cfg.damage, isDead }).win;
    out.push({ section: s.id, win: { min: odds(a.min, h.min), average: odds(a.average, h.average), max: odds(a.max, h.max) } });
  }
  return out;
}

/** Starting values of every stat at its lowest, average and highest, and of every counter at its start. */
function startingNumbers(book: Book): { min: Record<string, number>; average: Record<string, number>; max: Record<string, number> } {
  const out = { min: {} as Record<string, number>, average: {} as Record<string, number>, max: {} as Record<string, number> };
  for (const d of book.state) {
    if (d.type === "stat") {
      const r = range(d.initial);
      out.min[d.id] = r.min;
      out.average[d.id] = r.average;
      out.max[d.id] = r.max;
    } else if (d.type === "counter") {
      out.min[d.id] = out.average[d.id] = out.max[d.id] = d.start;
    }
  }
  return out;
}

function blockReports(book: Book, plugins: readonly BlockPlugin[]): BlockReport[] {
  const byName = new Map(plugins.map((p) => [p.name, p]));
  const start = startingNumbers(book);
  const out: BlockReport[] = [];
  for (const s of book.sections) {
    const exit = s.exit;
    if (exit?.type !== "plugin") continue;
    const plugin = byName.get(exit.plugin);
    if (!plugin?.odds) continue;
    const config = book.meta.pluginSettings?.[plugin.name] as never;
    const at = (numbers: Record<string, number>) => plugin.odds!(exit.params, config, { ...numbers });
    const [lo, mid, hi] = [at(start.min), at(start.average), at(start.max)];
    const odds: BlockReport["odds"] = {};
    // Only the exits the plugin gives odds for: the others depend on the reader's choices.
    for (const x of exit.exits) if (x.key in mid) odds[x.key] = { min: lo[x.key] ?? 0, average: mid[x.key] ?? 0, max: hi[x.key] ?? 0 };
    out.push({ section: s.id, plugin: plugin.name, odds });
  }
  return out;
}

/** Evaluates a condition where `id` has the value `v` and every other number is 0 and every item absent. */
function evalWith(cond: Cond, id: string, v: number): boolean {
  switch (cond.op) {
    case "and":
      return cond.args.every((c) => evalWith(c, id, v));
    case "or":
      return cond.args.some((c) => evalWith(c, id, v));
    case "not":
      return !evalWith(cond.arg, id, v);
    case "has":
      return false;
    case "cmp": {
      const a = cond.id === id ? v : 0;
      const b = cond.value.type === "int" ? cond.value.value : cond.value.id === id ? v : 0;
      return cond.cmp === "<" ? a < b : cond.cmp === "<=" ? a <= b : cond.cmp === "=" ? a === b : cond.cmp === ">=" ? a >= b : a > b;
    }
  }
}

/** Formats the statistics for the terminal. */
export function formatReport(r: SimReport, book: Book): string {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const lines: string[] = [];
  for (const p of r.policies) {
    const e = p.endings;
    lines.push(
      `SIM   ${p.games} games, ${p.policy} policy: victory ${pct(p.victories / p.games)}, death ${pct(e.death / p.games)}, other ${pct(e.other / p.games)}, stuck ${pct(e.stuck / p.games)}, average length ${p.averageLength.toFixed(1)}`,
    );
  }
  const ends = Object.entries(r.endings).sort((a, b) => b[1] - a[1]);
  if (ends.length) lines.push(`ENDS  ${ends.map(([id, n]) => `${id} ${n}`).join(", ")}`);
  const numbered = book.sections.filter((s) => !s.directives.front && !s.directives.decoy);
  const sorted = numbered.map((s) => [s.id, r.visits[s.id] ?? 0] as const).sort((a, b) => b[1] - a[1]);
  lines.push(`MOST  ${sorted.slice(0, 5).map(([id, n]) => `${id} ${n}`).join(", ")}`);
  lines.push(`LEAST ${sorted.slice(-5).reverse().map(([id, n]) => `${id} ${n}`).join(", ")}`);
  for (const d of r.duels) {
    lines.push(`DUEL  ${d.section}: win ${pct(d.win.min)} with the lowest starting stats, ${pct(d.win.average)} average, ${pct(d.win.max)} highest`);
  }
  for (const b of r.blocks) {
    const odds = Object.entries(b.odds).map(([k, o]) => `${k} ${pct(o.min)} / ${pct(o.average)} / ${pct(o.max)}`);
    lines.push(`BLOCK ${b.section} (${b.plugin}): ${odds.join(", ")} (lowest / average / highest starting stats)`);
  }
  return lines.join("\n");
}
