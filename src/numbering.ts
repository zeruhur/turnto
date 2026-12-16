// Section numbering, shared by the PDF and the HTML outputs (section 11 of the specification).

import type { Book, Section } from "./ir.js";
import { seededRandom } from "./engine/dice.js";

/** Key of a numbered unit: a section id, or `generic@caller` for a copy of a generic section. */
export type UnitKey = string;

export interface Numbering {
  /** Number of every unit. */
  numbers: Record<UnitKey, number>;
  /** Highest printed number. Sections with `@only html` come after it. */
  printed: number;
  /** Pairs of linked units with adjacent numbers that the shuffle could not avoid. */
  adjacent: [UnitKey, UnitKey][];
}

export function copyKey(generic: string, caller: string): UnitKey {
  return `${generic}@${caller}`;
}

/** The number a reader sees for a section, given where they came from for a generic section. */
export function numberOf(n: Numbering, section: string, caller: string | null): number | undefined {
  return n.numbers[section] ?? (caller ? n.numbers[copyKey(section, caller)] : undefined);
}

interface Unit {
  key: UnitKey;
  section: Section;
  /** Keys this unit leads to. */
  links: UnitKey[];
}

/** Section ids a section leads to through its exit, without "return". */
export function exitTargets(s: Section): string[] {
  const e = s.exit;
  if (!e) return [];
  switch (e.type) {
    case "choices":
      return [...e.choices, ...(e.else ? [e.else] : [])].map((c) => c.target).filter((t) => t !== "return");
    case "roll":
      return e.branches.map((b) => b.target);
    case "duel":
      return [e.win, ...(e.flee ? [e.flee.target] : [])];
    case "plugin":
      return e.exits.map((x) => x.target);
    case "end":
      return [];
  }
}

/** Builds the numbered units: every section except @front, with one copy of each generic section per caller. */
function units(book: Book): Unit[] {
  const byId = new Map(book.sections.map((s) => [s.id, s]));
  const callers = new Map<string, string[]>();
  for (const s of book.sections) {
    for (const t of new Set(exitTargets(s))) {
      if (byId.get(t)?.directives.generic) callers.set(t, [...(callers.get(t) ?? []), s.id]);
    }
  }
  const keyFor = (target: string, from: string): UnitKey => (byId.get(target)?.directives.generic ? copyKey(target, from) : target);
  const out: Unit[] = [];
  for (const s of book.sections) {
    if (s.directives.front) continue;
    if (s.directives.generic) {
      const list = callers.get(s.id) ?? [];
      for (const caller of list.length ? list : [""]) {
        const links = exitTargets(s).map((t) => keyFor(t, s.id));
        if (caller) links.push(caller);
        out.push({ key: caller ? copyKey(s.id, caller) : s.id, section: s, links });
      }
    } else {
      out.push({ key: s.id, section: s, links: exitTargets(s).map((t) => keyFor(t, s.id)) });
    }
  }
  return out;
}

/** A printed unit as the layout loop sees it. */
export interface LayoutUnit {
  key: UnitKey;
  section: Section;
  /** Keys this unit leads to, including the caller for a generic copy. */
  links: UnitKey[];
  /** False for locked and @fixed numbers, the start at 1 and the only victory at the end. */
  movable: boolean;
}

/** The printed units of a book with their links, and which ones the layout loop may renumber. */
export function layoutUnits(book: Book, numbering: Numbering, lock?: Record<string, number>): LayoutUnit[] {
  const printed = units(book).filter((u) => u.section.directives.only !== "html" && numbering.numbers[u.key] !== undefined);
  const victories = printed.filter((u) => u.section.directives.end === "victory" && !u.section.directives.generic);
  return printed.map((u) => {
    const d = u.section.directives;
    const n = numbering.numbers[u.key]!;
    const pinned =
      lock?.[u.key] !== undefined || d.fixed !== null || (d.start && n === 1) || (victories.length === 1 && victories[0]!.key === u.key && n === numbering.printed);
    return { key: u.key, section: u.section, links: u.links, movable: !pinned };
  });
}

/** Pairs of linked units with adjacent numbers. */
export function adjacentPairs(list: { key: UnitKey; links: UnitKey[] }[], numbers: Record<UnitKey, number>): [UnitKey, UnitKey][] {
  const seen = new Set<string>();
  const out: [UnitKey, UnitKey][] = [];
  for (const u of list) {
    for (const l of u.links) {
      if (l === u.key || numbers[l] === undefined || numbers[u.key] === undefined) continue;
      if (Math.abs(numbers[u.key]! - numbers[l]!) !== 1) continue;
      const [a, b] = u.key < l ? [u.key, l] : [l, u.key];
      if (seen.has(`${a}\u0000${b}`)) continue;
      seen.add(`${a}\u0000${b}`);
      out.push([a, b]);
    }
  }
  return out;
}

export interface NumberingOptions {
  seed: number;
  /** Locked numbers, from the lock file. */
  lock?: Record<string, number>;
  /** Iterations of the local search that removes adjacent references. */
  iterations?: number;
}

export function numberSections(book: Book, options: NumberingOptions): Numbering {
  const all = units(book);
  const printedUnits = all.filter((u) => u.section.directives.only !== "html");
  const htmlOnly = all.filter((u) => u.section.directives.only === "html");
  const total = printedUnits.length;
  const numbers: Record<UnitKey, number> = {};
  const taken = new Set<number>();
  const assign = (key: UnitKey, n: number) => {
    numbers[key] = n;
    taken.add(n);
  };

  // 1. Locked numbers, then @fixed, then the start section at 1 if it is still free.
  for (const u of printedUnits) {
    const locked = options.lock?.[u.key];
    if (locked !== undefined && !taken.has(locked)) assign(u.key, locked);
  }
  for (const u of printedUnits) {
    const f = u.section.directives.fixed;
    if (numbers[u.key] === undefined && f !== null && !taken.has(f)) assign(u.key, f);
  }
  const start = printedUnits.find((u) => u.section.directives.start);
  if (start && numbers[start.key] === undefined && !taken.has(1)) assign(start.key, 1);
  // As in classic gamebooks, the true ending is the last section: the only victory ending takes the last number.
  const victories = printedUnits.filter((u) => u.section.directives.end === "victory" && !u.section.directives.generic);
  const victory = victories.length === 1 ? victories[0]! : null;
  if (victory && numbers[victory.key] === undefined && !taken.has(total)) assign(victory.key, total);

  // 2. Free units take the free numbers.
  const free = printedUnits.filter((u) => numbers[u.key] === undefined);
  const slots: number[] = [];
  for (let n = 1; slots.length < free.length; n++) if (!taken.has(n)) slots.push(n);
  const random = seededRandom(options.seed);
  const shuffle = book.meta.shuffle;
  const order = [...free];
  if (shuffle !== "none") {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
  }
  order.forEach((u, i) => assign(u.key, slots[i]!));

  // 3. Jukebox: swap free units to avoid references between adjacent numbers.
  const neighbours = new Map<UnitKey, Set<UnitKey>>();
  for (const u of printedUnits) {
    for (const l of u.links) {
      if (l === u.key || numbers[l] === undefined) continue;
      if (!neighbours.has(u.key)) neighbours.set(u.key, new Set());
      if (!neighbours.has(l)) neighbours.set(l, new Set());
      neighbours.get(u.key)!.add(l);
      neighbours.get(l)!.add(u.key);
    }
  }
  const cost = (key: UnitKey): number => {
    let c = 0;
    for (const other of neighbours.get(key) ?? []) if (Math.abs(numbers[key]! - numbers[other]!) === 1) c++;
    return c;
  };
  if (shuffle === "jukebox" && free.length > 1) {
    const iterations = options.iterations ?? 200 * free.length;
    for (let i = 0; i < iterations; i++) {
      const a = free[Math.floor(random() * free.length)]!;
      if (cost(a.key) === 0) continue;
      const b = free[Math.floor(random() * free.length)]!;
      if (a === b) continue;
      const before = cost(a.key) + cost(b.key);
      [numbers[a.key], numbers[b.key]] = [numbers[b.key]!, numbers[a.key]!];
      if (cost(a.key) + cost(b.key) > before) [numbers[a.key], numbers[b.key]] = [numbers[b.key]!, numbers[a.key]!];
    }
  }

  // 4. Sections only in the HTML output come after the printed ones, in source order.
  htmlOnly.forEach((u, i) => (numbers[u.key] = options.lock?.[u.key] ?? total + i + 1));

  const adjacent: [UnitKey, UnitKey][] = [];
  for (const [a, set] of neighbours) {
    for (const b of set) if (a < b && Math.abs(numbers[a]! - numbers[b]!) === 1) adjacent.push([a, b]);
  }
  return { numbers, printed: total, adjacent };
}

/**
 * The book as one output sees it: sections only in the other output are removed,
 * and so are choices that lead to them (section 11 of the specification).
 */
export function forOutput(book: Book, output: "pdf" | "html"): Book {
  const other = output === "pdf" ? "html" : "pdf";
  const kept = new Set(book.sections.filter((s) => s.directives.only !== other).map((s) => s.id));
  const sections = book.sections
    .filter((s) => kept.has(s.id))
    .map((s) => {
      if (s.exit?.type !== "choices") return s;
      const keep = (t: string) => t === "return" || kept.has(t);
      const choices = s.exit.choices.filter((c) => keep(c.target));
      const els = s.exit.else && keep(s.exit.else.target) ? s.exit.else : null;
      return { ...s, exit: { ...s.exit, choices, else: els } };
    });
  return { ...book, sections };
}
