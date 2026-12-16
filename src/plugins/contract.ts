// The block plugin contract, API 1 (section 9 of the specification).
//
// A block plugin adds a block, `::: NAME ... :::`, that ends a section the way a roll or
// a duel does. The same object runs in four places: the compiler (parse, check, print),
// the simulations, the terminal player and the web player. So every function here is
// pure: it receives data and returns data. Nothing touches the game state, the page or
// the file system directly, and the core applies every change.
//
// A plugin never names section ids at run time. Its block declares exits by key
// ("win", "flee", "fail"), and the core keeps the target of each key. This lets the core
// renumber, filter demos and draw maps without knowing the plugin.

/** A line of the block, with a cursor over its tokens. */
export interface BlockLine {
  /** The line as written, without the leading spaces. */
  text: string;
  /** Line and column in the source file, for messages. */
  line: number;
  col: number;
  /** Reads the tokens of the line: ids, numbers, dice, quoted texts and operators such as `->`. */
  cursor(): BlockCursor;
}

/** The token reader a plugin uses in `parse`. Every reader throws a parse error the core reports as E000. */
export interface BlockCursor {
  readonly done: boolean;
  /** An id (letters, digits, underscores). */
  id(what?: string): string;
  int(what?: string): number;
  string(what?: string): string;
  optString(): string | null;
  isWord(value: string): boolean;
  isOp(value: string): boolean;
  expectWord(value: string): void;
  expectOp(value: string): void;
  /** `-> id`: reads an arrow and the id of a section. */
  target(): string;
  /** Fails unless the line is fully read. */
  end(): void;
  /** Reports a parse error at the current token. */
  fail(message: string): never;
}

/** An exit of a block: where the reader can go from it. */
export interface BlockExit {
  /** A name for this exit, unique in the block: "win", "flee". */
  key: string;
  /** A section id. */
  target: string;
  /** A short label for maps and reports: "win", "flee after 3". */
  label: string;
}

/** What `parse` returns: the parameters of the block and all its exits. */
export interface ParsedBlock<P> {
  params: P;
  exits: BlockExit[];
}

/** A read-only view of the reader's state. */
export interface StateView {
  /** Stats and counters. */
  numbers: Readonly<Record<string, number>>;
  /** Upper limits of stats and counters; null means none. */
  maxima: Readonly<Record<string, number | null>>;
  items: readonly string[];
  codewords: readonly string[];
}

/** A change the plugin asks the core to make. The core keeps stats and counters within their limits. */
export type StateChange =
  | { id: string; add: number }
  | { id: string; set: boolean };

/** A message of the plugin, translated by the core: `key` is looked up as `NAME.key`. */
export interface MessageRef {
  key: string;
  vars?: Record<string, string | number>;
}

/** Something the reader can do now. */
export interface BlockAction {
  /** A name the plugin understands in `act`. */
  id: string;
  /** The text of the button or of the terminal prompt. */
  label: MessageRef;
  /** True for the safe action: the cautious simulated player takes it when it is offered. */
  cautious?: boolean;
  /**
   * How many six-sided dice the action rolls, if any. The web player shows a dice button,
   * and with manual dice it asks the reader for that many results.
   */
  dice?: number;
}

/** The result of an action. */
export interface BlockStep<R> {
  /** The new run state of the block; it must be plain JSON. */
  run: R;
  changes: StateChange[];
  /** Lines for the log: what happened, translated by the core. */
  log: MessageRef[];
  /** The key of the exit to take, if the block is over. */
  exit?: string;
}

/** What the reader sees while the block is running. */
export interface BlockView {
  /** A table, for example the enemies and their health. */
  table?: { headers: MessageRef[]; rows: string[][]; current?: number };
  lines?: MessageRef[];
}

/** Dice for `act`: the core passes seeded dice in simulations and recorded dice in tests. */
export interface PluginDice {
  /** The faces of `count` dice with `sides` sides. */
  roll(count: number, sides: number): number[];
}

/** A problem the plugin finds in a block. Errors are E019, warnings W118. */
export interface BlockProblem {
  level: "error" | "warning";
  message: string;
}

/** What `check` can see. */
export interface CheckContext<C> {
  config: C | undefined;
  /** Declared state elements by id, with their kind. */
  state: Readonly<Record<string, "stat" | "counter" | "item" | "codeword">>;
  /** True when a global rule watches this id. */
  ruled(id: string): boolean;
}

/** Help for printing a block. */
export interface PrintContext<C> {
  config: C | undefined;
  /** The printed number of an exit of this block, ready to put in a sentence for `text` (which prints it in bold). */
  n(key: string): string;
  /** A translated sentence: a key of the plugin (`NAME.key`) or of the core catalogue. */
  t(key: string, vars?: Record<string, string | number>): string;
  /** The printed name of a stat, counter or item. */
  label(id: string): string;
  /** Typst markup for a sentence: escapes it and prints section numbers in bold. */
  text(sentence: string): string;
  /** A Typst string literal. */
  str(value: string): string;
}

/** The block plugin contract, API 1. */
export interface BlockPlugin<P = unknown, C = unknown, R = unknown> {
  kind: "block";
  api: 1;
  /** The block name, `::: NAME`, also the metadata key of its settings: lowercase letters, digits, hyphens. */
  name: string;

  // ---- Schema ----
  /** JSON Schemas: `params` for what `parse` returns, `config` for the metadata key named like the plugin. */
  schema: { params: object; config?: object };

  // ---- Validator contract ----
  /** Reads the block. Throw with `cursor.fail` for a syntax error. */
  parse(lines: BlockLine[], context: { section: string; config: C | undefined }): ParsedBlock<P>;
  /** The state ids the block reads and changes, for the state checks (W105, W106). */
  reads(params: P, config: C | undefined): string[];
  writes(params: P, config: C | undefined): string[];
  /** Plugin-specific checks of a block. */
  check?(params: P, context: CheckContext<C>): BlockProblem[];
  /**
   * The exact probability of each exit for a reader with these numbers, if the plugin can
   * compute it. Without it, the simulations estimate the probabilities.
   */
  odds?(params: P, config: C | undefined, numbers: Record<string, number>): Record<string, number>;

  // ---- Execution ----
  start(params: P, config: C | undefined, state: StateView): R;
  actions(params: P, config: C | undefined, run: R, state: StateView): BlockAction[];
  act(params: P, config: C | undefined, run: R, state: StateView, action: string, dice: PluginDice): BlockStep<R>;
  view(params: P, config: C | undefined, run: R, state: StateView): BlockView;

  // ---- Print rendering ----
  /** Typst definitions; every name defined with `#let` starts with `NAME-`. */
  typst: string;
  /** Typst markup for the block at the end of its section. */
  print(params: P, context: PrintContext<C>): string;
  /** Paragraphs for the rules page, once per book, when the book has at least one such block. */
  rules?(context: PrintContext<C>): string[];

  /** Sentences, by language: `en` is required, other languages fall back to it. */
  messages: { en: Record<string, string> } & Partial<Record<"it", Record<string, string>>>;
}

/** A plugin as the core keeps it, with the place it came from. */
export interface LoadedPlugin {
  plugin: BlockPlugin;
  /** The module file; null for plugins built into Turnto. */
  file: string | null;
}
