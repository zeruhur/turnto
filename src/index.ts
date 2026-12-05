export * from "./ir.js";
export * from "./diagnostics.js";
export { parseBook, type ParseResult, type ReadFile } from "./parser/parser.js";
export { analyze, type AnalysisOptions, DEFAULT_OPTIONS } from "./analysis/static.js";
export { checkBook, loadConfig, lockPath, type Config } from "./check.js";
export { Game, GameError, type GameState, type GameEvent, type ChoiceView, type DuelProgress } from "./engine/game.js";
export { type DiceSource, seededDice, seededRandom, recordedDice, roll, distribution } from "./engine/dice.js";
export { duelOdds, roundOdds, type DuelOdds, type DuelSetup } from "./engine/duel-math.js";
export { play, streamIO, inlineText, type PlayIO } from "./play.js";
