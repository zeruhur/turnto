// Exact probability of winning a duel, as a Markov chain over (reader health, enemy health).
// Rules of the duel: section 9 of the specification.

import { distribution } from "./dice.js";

export interface DuelOdds {
  /** Probability of defeating every enemy. */
  win: number;
  /** Probability distribution of the reader's health after a win. */
  healthAfterWin: Map<number, number>;
}

export interface DuelSetup {
  playerAttack: number;
  playerHealth: number;
  enemies: { attack: number; health: number }[];
  damage: number;
  /** True if this health value makes a global rule end the duel (usually: health <= 0). */
  isDead: (health: number) => boolean;
}

const TWO_D6 = distribution({ count: 2, sides: 6, modifier: 0 });

/** Probabilities that the reader wins, loses or ties one round. */
export function roundOdds(playerAttack: number, enemyAttack: number): { win: number; lose: number; tie: number } {
  let win = 0;
  let lose = 0;
  let tie = 0;
  for (const [a, pa] of TWO_D6) {
    for (const [b, pb] of TWO_D6) {
      const diff = a + playerAttack - (b + enemyAttack);
      if (diff > 0) win += pa * pb;
      else if (diff < 0) lose += pa * pb;
      else tie += pa * pb;
    }
  }
  return { win, lose, tie };
}

export function duelOdds(setup: DuelSetup): DuelOdds {
  if (setup.damage <= 0) throw new Error("damage must be positive, or a duel never ends");
  // Distribution of the reader's health at the start of each enemy.
  let current = new Map<number, number>([[setup.playerHealth, 1]]);
  for (const enemy of setup.enemies) {
    const odds = roundOdds(setup.playerAttack, enemy.attack);
    const decided = odds.win + odds.lose;
    // Ties change nothing, so they drop out of the chain.
    const p = decided === 0 ? 0 : odds.win / decided;
    const memo = new Map<string, Map<number, number>>();
    const fight = (ph: number, eh: number): Map<number, number> => {
      if (eh <= 0) return new Map([[ph, 1]]);
      if (setup.isDead(ph)) return new Map();
      const key = `${ph},${eh}`;
      const cached = memo.get(key);
      if (cached) return cached;
      const out = new Map<number, number>();
      for (const [h, q] of fight(ph, eh - setup.damage)) out.set(h, (out.get(h) ?? 0) + p * q);
      for (const [h, q] of fight(ph - setup.damage, eh)) out.set(h, (out.get(h) ?? 0) + (1 - p) * q);
      memo.set(key, out);
      return out;
    };
    const next = new Map<number, number>();
    for (const [ph, w] of current) {
      for (const [h, q] of fight(ph, enemy.health)) next.set(h, (next.get(h) ?? 0) + w * q);
    }
    current = next;
  }
  let win = 0;
  for (const q of current.values()) win += q;
  return { win, healthAfterWin: current };
}
