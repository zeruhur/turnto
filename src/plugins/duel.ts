import { roll, type DiceSource } from "../engine/dice.js";
import { duelOdds } from "../engine/duel-math.js";

export const duel = {
  name: "duel",
  odds: duelOdds,
  round(dice: DiceSource, attack: number, enemyAttack: number) {
    const two = { count: 2, sides: 6, modifier: 0 };
    const playerTotal = roll(two, dice).total + attack;
    const enemyTotal = roll(two, dice).total + enemyAttack;
    const winner = playerTotal > enemyTotal ? "player" : playerTotal < enemyTotal ? "enemy" : "tie";
    return { playerTotal, enemyTotal, winner } as const;
  },
};
