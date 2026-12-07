// The layout loop (section 11 of the specification): renumber the free sections so that
// fewer sections run across two pages (I202) and fewer choices show their target on the
// same spread (I203).
//
// 1. Typst compiles the book; the markers give the page and height of every section.
// 2. A model of the page flow, fed with those heights, tries many swaps of free numbers.
// 3. The best numbering is compiled again and measured. It is kept only if it is really better.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { seededRandom } from "../engine/dice.js";
import type { Book } from "../ir.js";
import { adjacentPairs, type LayoutUnit, type Numbering } from "../numbering.js";
import type { Mark } from "./pdf.js";

/** Points per millimetre. */
const PT = 72 / 25.4;

export interface LayoutGeometry {
  /** Top and bottom of the text area, in points from the top of the page. */
  top: number;
  bottom: number;
}

export function textArea(geo: { height: number; bleed: number; margin: number }): LayoutGeometry {
  return { top: (geo.margin + geo.bleed) * PT, bottom: (geo.height + geo.bleed - geo.margin) * PT };
}

export interface LayoutCost {
  /** Sections that start and end on different pages. */
  split: number;
  /** Links from a section to a target that starts on the same spread as the end of the section. */
  visible: number;
}

export const score = (c: LayoutCost) => c.split * 10 + c.visible;

/** The spread of a page, with page 1 alone on the right: (1), (2, 3), (4, 5)... */
const spread = (page: number) => Math.floor(page / 2);

/** Measures the cost of a compiled book from its markers. */
export function measuredCost(units: LayoutUnit[], marks: Mark[], ignore: Set<string> = new Set()): LayoutCost {
  const at = new Map(marks.map((m) => [m.key, m]));
  let split = 0;
  let visible = 0;
  for (const u of units) {
    const m = at.get(u.key);
    if (!m) continue;
    if (m.startPage !== m.endPage && !ignore.has(u.key)) split++;
    for (const l of new Set(u.links)) {
      const t = at.get(l);
      if (t && l !== u.key && spread(t.startPage) === spread(m.endPage)) visible++;
    }
  }
  return { split, visible };
}

/** The sections the reader can see together with their target, as pairs of keys. */
export function visiblePairs(units: LayoutUnit[], marks: Mark[]): [string, string][] {
  const at = new Map(marks.map((m) => [m.key, m]));
  const out: [string, string][] = [];
  for (const u of units) {
    const m = at.get(u.key);
    if (!m) continue;
    for (const l of new Set(u.links)) {
      const t = at.get(l);
      if (t && l !== u.key && spread(t.startPage) === spread(m.endPage)) out.push([u.key, l]);
    }
  }
  return out;
}

interface Model {
  height: Map<string, number>;
  keep: Map<string, boolean>;
  plate: Map<string, boolean>;
  /** Space between the end of one section and the start marker of the next, on the same page and at the top of a page. */
  gapMid: number;
  gapTop: number;
  firstPage: number;
  area: LayoutGeometry;
}

const median = (xs: number[], fallback: number) => {
  if (!xs.length) return fallback;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Builds the model of the page flow from one compilation. Returns null if the template records no positions. */
export function buildModel(units: LayoutUnit[], marks: Mark[], numbers: Record<string, number>, area: LayoutGeometry, keep: (u: LayoutUnit) => boolean): Model | null {
  const at = new Map(marks.map((m) => [m.key, m]));
  if (!marks.length || marks.some((m) => m.startY === null || m.endY === null)) return null;
  const content = area.bottom - area.top;
  const height = new Map<string, number>();
  for (const u of units) {
    const m = at.get(u.key);
    if (!m) continue;
    const h = m.startPage === m.endPage ? m.endY! - m.startY! : area.bottom - m.startY! + (m.endPage - m.startPage - 1) * content + (m.endY! - area.top);
    height.set(u.key, Math.max(0, h));
  }
  const ordered = units.filter((u) => at.has(u.key)).sort((a, b) => numbers[a.key]! - numbers[b.key]!);
  const mids: number[] = [];
  const tops: number[] = [];
  for (let i = 1; i < ordered.length; i++) {
    const a = at.get(ordered[i - 1]!.key)!;
    const b = at.get(ordered[i]!.key)!;
    if (a.endPage === b.startPage) mids.push(b.startY! - a.endY!);
    else tops.push(b.startY! - area.top);
  }
  const first = at.get(ordered[0]?.key ?? "");
  return {
    height,
    keep: new Map(units.map((u) => [u.key, keep(u)])),
    plate: new Map(units.map((u) => [u.key, u.section.directives.plate !== null])),
    gapMid: median(mids, 28),
    gapTop: median(tops, 22),
    firstPage: first?.startPage ?? 1,
    area,
  };
}

/** Flows the sections in number order through the pages of the model, and returns where each starts and ends. */
export function flow(model: Model, order: string[]): Map<string, { start: number; end: number }> {
  const { top, bottom } = model.area;
  const content = bottom - top;
  const out = new Map<string, { start: number; end: number }>();
  let page = model.firstPage;
  let y = top;
  let plates = 0;
  const newPage = () => {
    page += 1 + plates;
    plates = 0;
    y = top;
  };
  for (const key of order) {
    const h = model.height.get(key);
    if (h === undefined) continue;
    let gap = y === top ? model.gapTop : model.gapMid;
    if (y + gap + h <= bottom + 0.5) {
      out.set(key, { start: page, end: page });
      y += gap + h;
    } else if (model.keep.get(key) && model.gapTop + h <= content) {
      newPage();
      out.set(key, { start: page, end: page });
      y = top + model.gapTop + h;
    } else {
      // A breakable section: Typst starts it here if at least a couple of lines fit.
      if (bottom - y < gap + 24) {
        newPage();
        gap = model.gapTop;
      }
      const start = page;
      let rest = y + gap + h - bottom;
      if (rest <= 0) {
        out.set(key, { start, end: page });
        y += gap + h;
      } else {
        newPage();
        while (rest > content) {
          rest -= content;
          newPage();
        }
        y = top + rest;
        out.set(key, { start, end: page });
      }
    }
    if (model.plate.get(key)) plates++;
  }
  return out;
}

function modelCost(model: Model, units: LayoutUnit[], numbers: Record<string, number>): LayoutCost {
  const order = units.map((u) => u.key).sort((a, b) => numbers[a]! - numbers[b]!);
  const pages = flow(model, order);
  let split = 0;
  let visible = 0;
  for (const u of units) {
    const p = pages.get(u.key);
    if (!p) continue;
    if (p.start !== p.end && model.height.get(u.key)! <= model.area.bottom - model.area.top) split++;
    for (const l of new Set(u.links)) {
      const t = pages.get(l);
      if (t && l !== u.key && spread(t.start) === spread(p.end)) visible++;
    }
  }
  return { split, visible };
}

/** Searches for a better numbering of the movable units in the model. Never adds references between adjacent numbers. */
export function searchNumbers(model: Model, units: LayoutUnit[], start: Record<string, number>, seed: number, steps?: number): Record<string, number> {
  const numbers = { ...start };
  const movable = units.filter((u) => u.movable && model.height.has(u.key));
  if (movable.length < 2) return numbers;
  const random = seededRandom(seed);
  const maxAdjacent = adjacentPairs(units, numbers).length;
  let best = score(modelCost(model, units, numbers));
  const n = steps ?? Math.min(30000, 80 * movable.length);
  for (let i = 0; i < n && best > 0; i++) {
    const a = movable[Math.floor(random() * movable.length)]!;
    const b = movable[Math.floor(random() * movable.length)]!;
    if (a === b) continue;
    [numbers[a.key], numbers[b.key]] = [numbers[b.key]!, numbers[a.key]!];
    const c = score(modelCost(model, units, numbers));
    // Equal moves are accepted, so the search can walk across plateaus.
    if (c <= best && adjacentPairs(units, numbers).length <= maxAdjacent) best = c;
    else [numbers[a.key], numbers[b.key]] = [numbers[b.key]!, numbers[a.key]!];
  }
  return numbers;
}

export interface LayoutReport {
  before: LayoutCost;
  after: LayoutCost;
  compilations: number;
  /** Sections taller than a page: they are split whatever their number. */
  tall: string[];
  /** Why the loop stopped. */
  stop: "nothing to improve" | "no better numbering" | "iteration limit" | "no positions in the template" | "nothing to move";
}

/** Sections taller than the text area of a page, from the markers of one compilation. */
export function tallSections(units: LayoutUnit[], marks: Mark[], numbers: Record<string, number>, area: LayoutGeometry): string[] {
  const model = buildModel(units, marks, numbers, area, () => false);
  if (!model) return [];
  return [...model.height.entries()].filter(([, h]) => h > area.bottom - area.top).map(([k]) => k);
}

/**
 * Runs the layout loop. `compile` compiles the book with the given numbers and returns its markers;
 * the last call is always made with the numbers that the loop returns, so the files on disk match them.
 */
export function layoutLoop(opts: {
  units: LayoutUnit[];
  numbering: Numbering;
  area: LayoutGeometry;
  keep: (u: LayoutUnit) => boolean;
  compile: (numbers: Record<string, number>) => Mark[];
  iterations: number;
  seed: number;
}): { numbering: Numbering; marks: Mark[]; report: LayoutReport } {
  const { units, area, keep, compile } = opts;
  let bestNumbers = { ...opts.numbering.numbers };
  let bestMarks = compile(bestNumbers);
  let lastCompiled = bestNumbers;
  let compilations = 1;
  const before = measuredCost(units, bestMarks);
  // Sections taller than a page are split wherever they go: the loop does not try to fix them.
  const tallKeys = new Set(tallSections(units, bestMarks, bestNumbers, area));
  let best = measuredCost(units, bestMarks, tallKeys);
  // The model is rebuilt from the last compilation, good or bad: every compilation measures the sections again.
  let measured = { marks: bestMarks, numbers: bestNumbers };
  let failures = 0;
  const done = (stop: LayoutReport["stop"]) => {
    if (lastCompiled !== bestNumbers) {
      bestMarks = compile(bestNumbers);
      compilations++;
    }
    const numbering: Numbering = { ...opts.numbering, numbers: bestNumbers, adjacent: adjacentPairs(units, bestNumbers) };
    const tall = tallSections(units, bestMarks, bestNumbers, area);
    return { numbering, marks: bestMarks, report: { before, after: measuredCost(units, bestMarks), compilations, tall, stop } };
  };
  if (!units.some((u) => u.movable)) return done("nothing to move");
  for (let round = 0; round < opts.iterations; round++) {
    if (score(best) === 0) return done("nothing to improve");
    const model = buildModel(units, measured.marks, measured.numbers, area, keep);
    if (!model) return done("no positions in the template");
    const candidate = searchNumbers(model, units, bestNumbers, opts.seed + round);
    if (units.every((u) => candidate[u.key] === bestNumbers[u.key])) return done(failures ? "no better numbering" : "nothing to improve");
    const marks = compile(candidate);
    compilations++;
    lastCompiled = candidate;
    measured = { marks, numbers: candidate };
    const cost = measuredCost(units, marks, tallKeys);
    if (score(cost) < score(best)) {
      best = cost;
      bestNumbers = candidate;
      bestMarks = marks;
      lastCompiled = bestNumbers;
    } else {
      failures++;
    }
  }
  return done("iteration limit");
}

// ---------------------------------------------------------------- shared with the web build

/**
 * A fingerprint of the book, the seed and the lock. Every build of this same book reuses the
 * numbers of the last layout loop, whatever template that PDF used, so all the outputs share
 * the numbers of the printed book.
 */
export function layoutKey(book: Book, seed: number, lock: Record<string, number> | undefined): string {
  const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x) => (k === "src" ? undefined : x)));
  return createHash("sha256")
    .update(JSON.stringify({ book: strip({ meta: book.meta, state: book.state, rules: book.rules, sections: book.sections }), seed, lock: lock ?? null }))
    .digest("hex")
    .slice(0, 16);
}

export function layoutFile(outDir: string, name: string): string {
  return `${outDir}/${name}.layout.json`;
}

/** Writes the numbers of a layout loop; the template is recorded for people, not compared. */
export function writeLayout(path: string, key: string, numbers: Record<string, number>, template?: string): void {
  writeFileSync(path, JSON.stringify({ key, template, numbers }, null, 2) + "\n");
}

/** The numbers of the last layout loop, if they were made for this fingerprint. */
export function readLayout(path: string, key: string): Record<string, number> | null {
  if (!existsSync(path)) return null;
  try {
    const data = JSON.parse(readFileSync(path, "utf8")) as { key?: string; numbers?: Record<string, number> };
    return data.key === key && data.numbers ? data.numbers : null;
  } catch {
    return null;
  }
}
