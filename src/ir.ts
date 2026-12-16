// Intermediate representation (IR) of a Turnto book, format version 0.1.
// The JSON Schema in schema/ir-0.1.schema.json describes the same shape.

export const FORMAT_VERSION = "0.1";

export interface SourceLoc {
  file: string;
  line: number;
  col: number;
}

export interface Book {
  turnto: string;
  meta: Meta;
  state: StateDecl[];
  choose: Choose | null;
  inventoryMax: number | null;
  rules: Rule[];
  sections: Section[];
}

export interface Meta {
  turnto: string;
  title: string;
  author?: string;
  lang: "en" | "it";
  shuffle: "jukebox" | "random" | "none";
  page?: { size?: string; bleed?: string };
  plates: { near: number };
  fillers: string[];
  duel?: DuelConfig;
  messages?: Record<string, string>;
  demo?: { ending: string };
  plugins: string[];
  /** The metadata keys named like a declared plugin: the settings of that plugin, as written. */
  pluginSettings?: Record<string, unknown>;
}

export interface DuelConfig {
  attack: string;
  health: string;
  damage: number;
  flee_cost: number;
}

export interface Dice {
  count: number;
  sides: number;
  modifier: number;
}

export type StateDecl = StatDecl | CounterDecl | ItemDecl | CodewordDecl;

export interface StatDecl {
  type: "stat";
  id: string;
  label: string;
  /** A fixed number or a dice roll made at the start of the game. */
  initial: number | Dice;
  min: number;
  /** "initial" means: equal to the initial value as rolled. null means no limit. */
  max: number | "initial" | null;
  src: SourceLoc;
}

export interface CounterDecl {
  type: "counter";
  id: string;
  singular: string;
  plural: string;
  min: number;
  max: number;
  start: number;
  src: SourceLoc;
}

export interface ItemDecl {
  type: "item";
  id: string;
  label: string;
  src: SourceLoc;
}

export interface CodewordDecl {
  type: "codeword";
  id: string;
  src: SourceLoc;
}

export interface Choose {
  count: number;
  items: string[];
  src: SourceLoc;
}

export interface Rule {
  cond: Cond;
  target: string;
  /** Printed text of the condition, required unless the condition is a single comparison. */
  text: string | null;
  src: SourceLoc;
}

export type CmpOp = "<" | "<=" | "=" | ">=" | ">";

export type Cond =
  | { op: "and"; args: Cond[] }
  | { op: "or"; args: Cond[] }
  | { op: "not"; arg: Cond }
  /** An item or codeword id on its own: true if the reader has it. */
  | { op: "has"; id: string }
  | { op: "cmp"; id: string; cmp: CmpOp; value: Operand };

export type Operand = { type: "int"; value: number } | { type: "id"; id: string };

export interface Section {
  id: string;
  title: string | null;
  directives: Directives;
  effects: Effect[];
  body: Block[];
  exit: Exit | null;
  src: SourceLoc;
}

export type EndKind = "victory" | "death" | "other";

export interface Directives {
  start: boolean;
  end: EndKind | null;
  generic: boolean;
  front: boolean;
  decoy: boolean;
  keepTogether: boolean;
  fixed: number | null;
  only: "pdf" | "html" | null;
  tags: string[];
  plate: Plate | null;
}

export interface Plate {
  path: string;
  caption: string;
  bleed: boolean;
  placement: "near" | "facing";
  src: SourceLoc;
}

export interface Effect {
  op: "+" | "-";
  id: string;
  amount: number | null;
  lost: boolean;
  cond: Cond | null;
  /** Printed text of the condition of a conditional effect, for example "If you have not taken it yet". */
  text: string | null;
  /** Number of body blocks before the effect line: where the effect is printed. */
  pos: number;
  src: SourceLoc;
}

export type Block = Paragraph | List | Image;

export interface Paragraph {
  type: "paragraph";
  inlines: Inline[];
  src: SourceLoc;
}

export interface List {
  type: "list";
  items: Inline[][];
  src: SourceLoc;
}

export interface Image {
  type: "image";
  path: string;
  alt: string;
  /** null for a plain Markdown image without spot attributes. */
  align: "left" | "right" | "center" | null;
  width: string | null;
  src: SourceLoc;
}

export type Inline =
  | { type: "text"; value: string }
  | { type: "em"; children: Inline[] }
  | { type: "strong"; children: Inline[] }
  | { type: "ref"; target: string; src: SourceLoc };

export type Exit = ChoicesExit | RollExit | DuelExit | PluginExit | EndExit;

export interface ChoicesExit {
  type: "choices";
  choices: Choice[];
  else: Choice | null;
}

export interface Choice {
  /** A section id, or "return" inside a generic section. */
  target: string;
  text: string | null;
  cond: Cond | null;
  src: SourceLoc;
}

export interface RollExit {
  type: "roll";
  dice: Dice;
  test: { cmp: "<=" | ">="; target: Operand } | null;
  branches: RollBranch[];
  src: SourceLoc;
}

export type RollBranch =
  | { when: "pass" | "fail"; target: string; src: SourceLoc }
  | { when: "range"; from: number; to: number; target: string; src: SourceLoc };

export interface DuelExit {
  type: "duel";
  enemies: Enemy[];
  win: string;
  flee: { after: number; target: string } | null;
  src: SourceLoc;
}

/** A block of a plugin, `::: NAME ... :::`, that ends its section. */
export interface PluginExit {
  type: "plugin";
  /** The plugin name, which is also the block name. */
  plugin: string;
  /** What the plugin's `parse` returned: plain JSON, opaque to the core. */
  params: unknown;
  /** Every way out of the block. The plugin refers to them by key; the core keeps the targets. */
  exits: { key: string; target: string; label: string }[];
  src: SourceLoc;
}

export interface Enemy {
  name: string;
  stats: Record<string, number>;
  src: SourceLoc;
}

export interface EndExit {
  type: "end";
  kind: EndKind;
}
