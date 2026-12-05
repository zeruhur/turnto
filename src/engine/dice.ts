import type { Dice } from "../ir.js";

/** A source of die faces. Seeded in games and simulations, recorded in tests. */
export interface DiceSource {
  /** Returns a face between 1 and `sides`. */
  die(sides: number): number;
}

/** Mulberry32: a small, fast, seeded generator. Returns numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededDice(seed: number): DiceSource {
  const next = seededRandom(seed);
  return { die: (sides) => 1 + Math.floor(next() * sides) };
}

/** Returns the given faces in order. Throws when they run out, so a test sees exactly how many dice it used. */
export function recordedDice(faces: number[]): DiceSource & { remaining(): number } {
  let i = 0;
  return {
    die(sides) {
      if (i >= faces.length) throw new Error(`recorded dice ran out after ${faces.length} rolls`);
      const f = faces[i++]!;
      if (f < 1 || f > sides) throw new Error(`recorded face ${f} is not valid for a d${sides}`);
      return f;
    },
    remaining: () => faces.length - i,
  };
}

export interface RollResult {
  total: number;
  faces: number[];
}

export function roll(d: Dice, src: DiceSource): RollResult {
  const faces = Array.from({ length: d.count }, () => src.die(d.sides));
  return { total: faces.reduce((a, b) => a + b, 0) + d.modifier, faces };
}

/** Probability of each total of NdM+K, as a map from total to probability. */
export function distribution(d: Dice): Map<number, number> {
  let dist = new Map<number, number>([[0, 1]]);
  for (let i = 0; i < d.count; i++) {
    const next = new Map<number, number>();
    for (const [sum, p] of dist) {
      for (let f = 1; f <= d.sides; f++) next.set(sum + f, (next.get(sum + f) ?? 0) + p / d.sides);
    }
    dist = next;
  }
  return new Map([...dist].map(([sum, p]) => [sum + d.modifier, p]));
}
