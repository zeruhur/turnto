import { dirname, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { Diagnostics } from "../diagnostics.js";
import {
  type Block,
  type Book,
  type Choice,
  type Choose,
  type Cond,
  type Dice,
  type Directives,
  type DuelExit,
  type PluginExit,
  type Effect,
  type Enemy,
  type Exit,
  FORMAT_VERSION,
  type Inline,
  type Meta,
  type RollBranch,
  type RollExit,
  type Rule,
  type Section,
  type SourceLoc,
  type StateDecl,
} from "../ir.js";
import { parseCond, parseOperand } from "./conditions.js";
import { parseInline } from "./inline.js";
import { Cursor, TokenError, tokenize } from "./tokens.js";
import type { BlockCursor, BlockLine } from "../plugins/contract.js";
import type { PluginRegistry } from "../plugins/registry.js";

export interface ParseResult {
  book: Book;
  diagnostics: Diagnostics;
}

export type ReadFile = (path: string) => string;

/** Blank lines and comment lines can stand anywhere, also before the metadata. */
export function skippableLine(text: string): boolean {
  const t = text.trim();
  return t === "" || t.startsWith("%");
}

/**
 * The YAML text of the metadata block, read with the same rules as the parser:
 * blank and comment lines may come first, then `---`, the YAML, and `---`.
 * Null when the file has no closed metadata block.
 */
export function frontMatter(source: string): { yaml: string; line: number } | null {
  const lines = source.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && skippableLine(lines[i]!)) i++;
  if (lines[i]?.trim() !== "---") return null;
  const end = lines.findIndex((l, j) => j > i && l.trim() === "---");
  return end < 0 ? null : { yaml: lines.slice(i + 1, end).join("\n"), line: i + 1 };
}

interface Line {
  text: string;
  file: string;
  line: number;
}

const META_KEYS = new Set([
  "turnto", "title", "author", "lang", "shuffle", "page", "plates", "fillers", "duel", "messages", "demo", "plugins",
]);
const SECTION_ID = /^[A-Za-z][A-Za-z0-9_]*$/;
const HEADER = /^#\s+(\S+)\s*(?:\|\s*(.*?))?\s*$/;
const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*(?:\{([^}]*)\})?\s*$/;

/** Parses a Turnto book from its entry file. Included files are read through `readFile`. */
export function parseBook(entry: string, readFile: ReadFile, plugins?: PluginRegistry): ParseResult {
  return new Parser(readFile, plugins).parse(entry);
}

class Parser {
  private readonly diags = new Diagnostics();
  private meta: Meta = defaultMeta();
  private readonly state: StateDecl[] = [];
  private readonly stateIds = new Map<string, StateDecl>();
  private choose: Choose | null = null;
  private inventoryMax: number | null = null;
  private readonly rules: Rule[] = [];
  private readonly sections: Section[] = [];
  private readonly including = new Set<string>();

  constructor(
    private readonly readFile: ReadFile,
    readonly plugins?: PluginRegistry,
  ) {}

  /** The plugin for a block name, if the book declares it and a module gives it. */
  pluginFor(name: string): { declared: boolean; plugin: ReturnType<PluginRegistry["get"]> } {
    return { declared: this.meta.plugins.includes(name), plugin: this.plugins?.get(name) };
  }

  /** The settings of a plugin from the metadata key named like it. */
  pluginSettings(name: string): unknown {
    return this.meta.pluginSettings?.[name];
  }

  parse(entry: string): ParseResult {
    const lines = this.load(entry);
    if (lines) {
      this.including.add(resolve(entry));
      let i = this.parseFront(lines, entry);
      i = this.parseState(lines, i);
      this.parseSections(lines, i, true);
    }
    this.checkDuplicateSections();
    const book: Book = {
      turnto: FORMAT_VERSION,
      meta: this.meta,
      state: this.state,
      choose: this.choose,
      inventoryMax: this.inventoryMax,
      rules: this.rules,
      sections: this.sections,
    };
    return { book, diagnostics: this.diags };
  }

  // ---------- helpers ----------

  private load(path: string, from?: Line): Line[] | null {
    let text: string;
    try {
      text = this.readFile(path);
    } catch {
      const at = from ?? { file: path, line: 1 };
      this.diags.add("E000", `cannot read file '${path}'`, at);
      return null;
    }
    return text.split(/\r?\n/).map((t, n) => ({ text: t, file: path, line: n + 1 }));
  }

  private error(code: string, message: string, l: Line, col = 1, section?: string): void {
    this.diags.add(code, message, { file: l.file, line: l.line, col }, section);
  }

  private loc(l: Line, col = 1): SourceLoc {
    return { file: l.file, line: l.line, col };
  }

  private static skippable(l: Line): boolean {
    return skippableLine(l.text);
  }

  /** Tokenizes and runs `fn`, turning token errors into E000. Returns undefined on error. */
  private tok<T>(l: Line, text: string, offset: number, fn: (c: Cursor) => T, section?: string): T | undefined {
    try {
      const c = new Cursor(tokenize(text, offset), offset + text.length);
      return fn(c);
    } catch (e) {
      if (e instanceof TokenError) {
        this.error("E000", e.message, l, e.col, section);
        return undefined;
      }
      throw e;
    }
  }

  // ---------- metadata ----------

  private parseFront(lines: Line[], entry: string): number {
    let i = 0;
    while (i < lines.length && Parser.skippable(lines[i]!)) i++;
    const first = lines[i];
    if (!first || first.text.trim() !== "---") {
      this.diags.add("E015", "missing metadata block: the file must start with '---'", { file: entry, line: first?.line ?? 1 });
      return i;
    }
    const start = i + 1;
    let end = start;
    while (end < lines.length && lines[end]!.text.trim() !== "---") end++;
    if (end >= lines.length) {
      this.error("E000", "metadata block is not closed with '---'", first);
      return lines.length;
    }
    let data: unknown;
    try {
      data = parseYaml(lines.slice(start, end).map((l) => l.text).join("\n"));
    } catch (e) {
      this.error("E000", `invalid YAML in metadata: ${(e as Error).message.split("\n")[0]}`, first);
      return end + 1;
    }
    this.readMeta(data, first);
    return end + 1;
  }

  private readMeta(data: unknown, at: Line): void {
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      this.error("E015", "metadata must be a set of keys and values", at);
      return;
    }
    const raw = data as Record<string, unknown>;
    // A key named like a declared plugin holds the settings of that plugin.
    const declared = Array.isArray(raw.plugins) ? raw.plugins.map(String) : [];
    for (const key of Object.keys(raw)) {
      if (!META_KEYS.has(key) && !declared.includes(key)) this.error("E015", `unknown metadata key '${key}'`, at);
    }
    const meta = defaultMeta();

    if (raw.turnto === undefined) this.error("E015", "missing required metadata key 'turnto'", at);
    else {
      const v = typeof raw.turnto === "number" && Number.isInteger(raw.turnto) ? `${raw.turnto}.0` : String(raw.turnto);
      meta.turnto = v;
      const m = /^(\d+)\.(\d+)$/.exec(v);
      const [cMajor, cMinor] = FORMAT_VERSION.split(".").map(Number) as [number, number];
      if (!m) this.error("E015", `invalid format version '${v}'`, at);
      else if (Number(m[1]) > cMajor || (Number(m[1]) === cMajor && Number(m[2]) > cMinor)) {
        this.error("E012", `format version ${v} is newer than this compiler (${FORMAT_VERSION})`, at);
      }
    }

    if (typeof raw.title !== "string" || raw.title.trim() === "") this.error("E015", "missing required metadata key 'title'", at);
    else meta.title = raw.title;

    if (raw.author !== undefined) meta.author = String(raw.author);

    if (raw.lang !== undefined) {
      if (raw.lang === "en" || raw.lang === "it") meta.lang = raw.lang;
      else this.error("E015", `unsupported language '${String(raw.lang)}': use 'en' or 'it'`, at);
    }

    if (raw.shuffle !== undefined) {
      if (raw.shuffle === "jukebox" || raw.shuffle === "random" || raw.shuffle === "none") meta.shuffle = raw.shuffle;
      else this.error("E015", `invalid shuffle '${String(raw.shuffle)}': use jukebox, random or none`, at);
    }

    if (raw.page !== undefined) {
      if (isRecord(raw.page)) {
        meta.page = {};
        if (raw.page.size !== undefined) meta.page.size = String(raw.page.size);
        if (raw.page.bleed !== undefined) meta.page.bleed = String(raw.page.bleed);
      } else this.error("E015", "'page' must be { size, bleed }", at);
    }

    if (raw.plates !== undefined) {
      if (isRecord(raw.plates) && Number.isInteger(raw.plates.near)) meta.plates = { near: raw.plates.near as number };
      else this.error("E015", "'plates' must be { near: N }", at);
    }

    if (raw.fillers !== undefined) {
      if (Array.isArray(raw.fillers)) meta.fillers = raw.fillers.map(String);
      else this.error("E015", "'fillers' must be a list of image paths", at);
    }

    if (raw.duel !== undefined) {
      const d = raw.duel;
      if (
        isRecord(d) &&
        typeof d.attack === "string" &&
        typeof d.health === "string" &&
        Number.isInteger(d.damage) &&
        Number.isInteger(d.flee_cost)
      ) {
        meta.duel = { attack: d.attack, health: d.health, damage: d.damage as number, flee_cost: d.flee_cost as number };
      } else this.error("E015", "'duel' must be { attack, health, damage, flee_cost }", at);
    }

    if (raw.messages !== undefined) {
      if (isRecord(raw.messages)) meta.messages = Object.fromEntries(Object.entries(raw.messages).map(([k, v]) => [k, String(v)]));
      else this.error("E015", "'messages' must map message keys to texts", at);
    }

    if (raw.demo !== undefined) {
      if (isRecord(raw.demo) && typeof raw.demo.ending === "string") meta.demo = { ending: raw.demo.ending };
      else this.error("E015", "'demo' must be { ending: \"text\" }", at);
    }

    for (const name of declared) {
      if (raw[name] !== undefined && !META_KEYS.has(name)) (meta.pluginSettings ??= {})[name] = raw[name];
    }
    if (raw.plugins !== undefined) {
      if (Array.isArray(raw.plugins)) meta.plugins = raw.plugins.map(String);
      else this.error("E015", "'plugins' must be a list", at);
    }

    this.meta = meta;
  }

  // ---------- state block ----------

  private parseState(lines: Line[], i: number): number {
    while (i < lines.length && Parser.skippable(lines[i]!)) i++;
    const head = lines[i];
    if (!head || !/^:::\s*state\s*$/.test(head.text.trim())) return i;
    i++;
    for (; i < lines.length; i++) {
      const l = lines[i]!;
      const t = l.text.trim();
      if (t === ":::") return i + 1;
      if (Parser.skippable(l) ) continue;
      if (t.startsWith("# ")) break;
      this.parseDecl(l);
    }
    this.error("E000", "state block is not closed with ':::'", head);
    return i;
  }

  private parseDecl(l: Line): void {
    const indent = l.text.length - l.text.trimStart().length;
    this.tok(l, l.text.trim(), indent + 1, (c) => {
      const kindTok = c.peek();
      const kind = kindTok?.kind === "id" ? kindTok.value : "";
      c.next();
      switch (kind) {
        case "stat": {
          const id = c.id("a stat id");
          const label = c.string("a display name");
          const t = c.next();
          let initial: number | Dice;
          if (t?.kind === "int") initial = t.value;
          else if (t?.kind === "dice") initial = { count: t.count, sides: t.sides, modifier: t.modifier };
          else throw new TokenError("expected an initial value (a number or dice)", t?.col ?? c.col);
          let min = 0;
          let max: number | "initial" | null = "initial";
          while (!c.done) {
            if (c.isWord("min")) {
              c.next();
              min = c.int();
            } else if (c.isWord("max")) {
              c.next();
              if (c.isWord("none")) {
                c.next();
                max = null;
              } else max = c.int();
            } else throw new TokenError("expected 'min' or 'max'", c.col);
          }
          this.declare({ type: "stat", id, label, initial, min, max, src: this.loc(l) }, l);
          return;
        }
        case "counter": {
          const id = c.id("a counter id");
          const singular = c.string("a singular display name");
          const plural = c.string("a plural display name");
          if (c.peek()?.kind !== "int") {
            this.error("E004", `counter '${id}' has no range: write it as MIN..MAX`, l, c.col);
            return;
          }
          const min = c.int();
          c.expectOp("..");
          const max = c.int("the upper bound of the range");
          let start = min;
          if (c.isWord("start")) {
            c.next();
            start = c.int();
          }
          c.end();
          if (max < min) throw new TokenError("the upper bound is lower than the lower bound", l.text.length);
          this.declare({ type: "counter", id, singular, plural, min, max, start, src: this.loc(l) }, l);
          return;
        }
        case "item": {
          const id = c.id("an item id");
          const label = c.string("a display name");
          c.end();
          this.declare({ type: "item", id, label, src: this.loc(l) }, l);
          return;
        }
        case "codeword": {
          const id = c.id("a codeword id");
          c.end();
          this.declare({ type: "codeword", id, src: this.loc(l) }, l);
          return;
        }
        case "inventory": {
          c.expectWord("max");
          this.inventoryMax = c.int();
          c.end();
          return;
        }
        case "choose": {
          const count = c.int();
          c.expectWord("of");
          c.expectOp("[");
          const items = [c.id("an item id")];
          while (c.isOp(",")) {
            c.next();
            items.push(c.id("an item id"));
          }
          c.expectOp("]");
          c.end();
          if (this.choose) this.error("E000", "only one 'choose' is allowed", l);
          this.choose = { count, items, src: this.loc(l) };
          return;
        }
        case "rule": {
          const cond = parseCond(c);
          c.expectOp("->");
          const target = c.id("a target section");
          const text = c.optString();
          c.end();
          this.rules.push({ cond, target, text, src: this.loc(l) });
          return;
        }
        default:
          throw new TokenError("expected stat, counter, item, codeword, inventory, choose or rule", kindTok?.col ?? 1);
      }
    });
  }

  private declare(decl: StateDecl, l: Line): void {
    if (this.stateIds.has(decl.id)) {
      this.error("E002", `state element '${decl.id}' is declared twice`, l);
      return;
    }
    this.stateIds.set(decl.id, decl);
    this.state.push(decl);
  }

  // ---------- sections ----------

  private parseSections(lines: Line[], i: number, isEntry: boolean): void {
    let current: SectionBuilder | null = null;
    const close = () => {
      if (current) this.sections.push(current.finish());
      current = null;
    };
    for (; i < lines.length; i++) {
      const l = lines[i]!;
      const t = l.text.trim();

      if (t.startsWith("@include")) {
        close();
        this.include(l, t);
        continue;
      }
      if (/^#\s/.test(t)) {
        close();
        const m = HEADER.exec(t);
        if (!m || !SECTION_ID.test(m[1]!)) {
          this.error("E000", "invalid section header: expected '# id' or '# id | Title'", l);
          continue;
        }
        if (m[1] === "return") {
          this.error("E000", "'return' is reserved and cannot be a section id", l, 3);
          continue;
        }
        current = new SectionBuilder(this, m[1]!, m[2] ? m[2] : null, this.loc(l));
        continue;
      }
      if (!current) {
        if (!Parser.skippable(l)) {
          const what = !isEntry && (t === "---" || t.startsWith(":::")) ? "an included file can contain only sections" : "text before the first section";
          this.error(isEntry ? "E015" : "E000", what, l);
        }
        continue;
      }
      i = (current as SectionBuilder).line(lines, i);
    }
    close();
  }

  private include(l: Line, t: string): void {
    const m = /^@include\s+(\S+)\s*$/.exec(t);
    if (!m) {
      this.error("E000", "expected '@include path'", l);
      return;
    }
    const path = resolve(dirname(l.file), m[1]!);
    if (this.including.has(path)) {
      this.error("E000", `circular @include of '${m[1]}'`, l);
      return;
    }
    const lines = this.load(path, l);
    if (!lines) return;
    this.including.add(path);
    this.parseSections(lines, 0, false);
    this.including.delete(path);
  }

  private checkDuplicateSections(): void {
    const seen = new Map<string, Section>();
    for (const s of this.sections) {
      const prev = seen.get(s.id);
      if (prev) {
        this.diags.add("E002", `section '${s.id}' is defined twice (first at line ${prev.src.line})`, s.src, s.id);
      } else seen.set(s.id, s);
    }
  }

  // Accessors used by SectionBuilder.
  get diagnostics(): Diagnostics {
    return this.diags;
  }
  isDeclared(id: string): boolean {
    return this.stateIds.has(id);
  }
  tokens<T>(l: Line, text: string, offset: number, fn: (c: Cursor) => T, section?: string): T | undefined {
    return this.tok(l, text, offset, fn, section);
  }
  err(code: string, message: string, l: Line, col: number, section: string): void {
    this.error(code, message, l, col, section);
  }
}

class SectionBuilder {
  private readonly directives: Directives = {
    start: false,
    end: null,
    generic: false,
    front: false,
    decoy: false,
    keepTogether: false,
    fixed: null,
    only: null,
    tags: [],
    plate: null,
  };
  private readonly effects: Effect[] = [];
  private readonly body: Block[] = [];
  private readonly choices: Choice[] = [];
  private elseChoice: Choice | null = null;
  private choiceAfterElse = false;
  private readonly rolls: RollExit[] = [];
  private readonly duels: DuelExit[] = [];
  private readonly plugins: PluginExit[] = [];
  private directivePhase = true;
  private para: { lines: string[]; src: SourceLoc } | null = null;
  private list: { items: Inline[][]; src: SourceLoc } | null = null;

  constructor(
    private readonly p: Parser,
    readonly id: string,
    readonly title: string | null,
    readonly src: SourceLoc,
  ) {}

  private err(code: string, message: string, l: Line, col = 1): void {
    this.p.err(code, message, l, col, this.id);
  }

  private loc(l: Line, col = 1): SourceLoc {
    return { file: l.file, line: l.line, col };
  }

  private flushProse(): void {
    if (this.para) {
      this.body.push({ type: "paragraph", inlines: parseInline(this.para.lines.join(" "), this.para.src), src: this.para.src });
      this.para = null;
    }
    if (this.list) {
      this.body.push({ type: "list", items: this.list.items, src: this.list.src });
      this.list = null;
    }
  }

  /** Handles the line at index i. Returns the index of the last line consumed. */
  line(lines: Line[], i: number): number {
    const l = lines[i]!;
    const raw = l.text;
    const t = raw.trim();
    const col = raw.length - raw.trimStart().length + 1;

    if (t === "") {
      this.flushProse();
      return i;
    }
    if (t.startsWith("%")) return i;

    if (t.startsWith("@")) {
      if (!this.directivePhase) {
        this.err("E000", "a directive must come right after the section header", l, col);
        return i;
      }
      this.directive(l, t, col);
      return i;
    }
    this.directivePhase = false;

    if (t.startsWith("\\")) {
      this.prose(l, t.slice(1), col + 1);
      return i;
    }
    if (t.startsWith(":::")) return this.block(lines, i, t, col);

    const img = IMAGE.exec(t);
    if (img) {
      this.flushProse();
      this.image(l, img, col);
      return i;
    }
    if (t.startsWith("!")) return this.roll(lines, i, t, col);
    if (t.startsWith("->")) {
      this.flushProse();
      this.choice(l, t, col, null);
      return i;
    }
    if (t.startsWith("?")) {
      this.flushProse();
      this.conditional(l, t, col);
      return i;
    }
    if (/^else\b/.test(t)) {
      this.flushProse();
      this.elseLine(l, t, col);
      return i;
    }
    if (t.startsWith("+") || t.startsWith("-")) {
      const effect = this.tryEffect(l, t, col, null);
      if (effect !== "prose") {
        this.flushProse();
        return i;
      }
    }
    if (t.startsWith("* ")) {
      if (this.para) this.flushProse();
      if (!this.list) this.list = { items: [], src: this.loc(l, col) };
      this.list.items.push(parseInline(t.slice(2).trim(), this.loc(l, col + 2)));
      return i;
    }
    this.prose(l, t, col);
    return i;
  }

  private prose(l: Line, text: string, col: number): void {
    if (this.list) this.flushProse();
    if (!this.para) this.para = { lines: [], src: this.loc(l, col) };
    this.para.lines.push(text);
  }

  // ---------- directives ----------

  private directive(l: Line, t: string, col: number): void {
    const name = /^@([A-Za-z][A-Za-z0-9-]*)/.exec(t)?.[1] ?? "";
    const rest = t.slice(name.length + 1).trim();
    const d = this.directives;
    const noArgs = () => {
      if (rest) this.err("E000", `@${name} takes no arguments`, l, col);
    };
    switch (name) {
      case "start":
        noArgs();
        d.start = true;
        return;
      case "generic":
        noArgs();
        d.generic = true;
        return;
      case "front":
        noArgs();
        d.front = true;
        return;
      case "decoy":
        noArgs();
        d.decoy = true;
        return;
      case "keep-together":
        noArgs();
        d.keepTogether = true;
        return;
      case "end":
        if (rest === "victory" || rest === "death" || rest === "other") d.end = rest;
        else this.err("E000", "@end needs a type: victory, death or other", l, col);
        return;
      case "fixed":
        if (/^\d+$/.test(rest) && Number(rest) > 0) d.fixed = Number(rest);
        else this.err("E000", "@fixed needs a positive number", l, col);
        return;
      case "only":
        if (rest === "pdf" || rest === "html") d.only = rest;
        else this.err("E000", "@only needs 'pdf' or 'html'", l, col);
        return;
      case "tag":
        if (/^[A-Za-z0-9_-]+$/.test(rest)) d.tags.push(rest);
        else this.err("E000", "@tag needs one name", l, col);
        return;
      case "plate": {
        const m = /^(\S+)\s+"((?:[^"\\]|\\.)*)"\s*(.*)$/.exec(rest);
        if (!m) {
          this.err("E000", "expected '@plate path \"caption\" [bleed] [near|facing]'", l, col);
          return;
        }
        let bleed = false;
        let placement: "near" | "facing" = "near";
        for (const opt of m[3]!.split(/\s+/).filter(Boolean)) {
          if (opt === "bleed") bleed = true;
          else if (opt === "near" || opt === "facing") placement = opt;
          else this.err("E000", `unknown @plate option '${opt}'`, l, col);
        }
        d.plate = { path: m[1]!, caption: m[2]!.replace(/\\"/g, '"'), bleed, placement, src: this.loc(l, col) };
        return;
      }
      default:
        this.err("E000", `unknown directive '@${name}'`, l, col);
    }
  }

  // ---------- instructions ----------

  private addChoice(choice: Choice, l: Line, col: number): void {
    if (this.elseChoice) this.choiceAfterElse = true;
    this.choices.push(choice);
    void l;
    void col;
  }

  private choice(l: Line, t: string, col: number, cond: Cond | null): void {
    this.p.tokens(l, t, col, (c) => {
      c.expectOp("->");
      const target = c.id("a target section");
      const text = c.optString();
      c.end();
      this.addChoice({ target, text, cond, src: this.loc(l, col) }, l, col);
    }, this.id);
  }

  private conditional(l: Line, t: string, col: number): void {
    this.p.tokens(l, t, col, (c) => {
      c.expectOp("?");
      const cond = parseCond(c);
      if (c.isOp("->")) {
        c.next();
        const target = c.id("a target section");
        const text = c.optString();
        c.end();
        this.addChoice({ target, text, cond, src: this.loc(l, col) }, l, col);
        return;
      }
      const opTok = c.peek();
      if (opTok?.kind === "op" && (opTok.value === "+" || opTok.value === "-")) {
        c.next();
        this.flushProse();
        const effect = this.effectTail(c, opTok.value, cond, l, col);
        if (effect && !this.p.isDeclared(effect.id)) {
          this.err("E003", `'${effect.id}' is not declared in the state block`, l, col);
        }
        if (effect) this.effects.push(effect);
        return;
      }
      throw new TokenError("expected '->' or an effect after the condition", c.col);
    }, this.id);
  }

  private elseLine(l: Line, t: string, col: number): void {
    this.p.tokens(l, t, col, (c) => {
      c.expectWord("else");
      c.expectOp("->");
      const target = c.id("a target section");
      const text = c.optString();
      c.end();
      if (this.elseChoice) this.err("E009", "a section can have only one 'else'", l, col);
      this.elseChoice = { target, text, cond: null, src: this.loc(l, col) };
    }, this.id);
  }

  private effectTail(c: Cursor, op: string, cond: Cond | null, l: Line, col: number): Effect {
    const id = c.id("an id after the sign");
    let amount: number | null = null;
    let lost = false;
    if (c.peek()?.kind === "int") amount = c.int();
    if (c.isWord("lost")) {
      c.next();
      lost = true;
    }
    const text = c.optString();
    c.end();
    if (lost && op !== "-") throw new TokenError("'lost' is allowed only with '-'", col);
    return { op: op as "+" | "-", id, amount, lost, cond, text, pos: this.body.length, src: this.loc(l, col) };
  }

  /** A line that starts with + or -: an effect if it has the exact shape of one, otherwise prose. */
  private tryEffect(l: Line, t: string, col: number, cond: Cond | null): "effect" | "prose" {
    const m = /^([+-])\s*([A-Za-z][A-Za-z0-9_]*)(?:\s+(\d+))?(?:\s+(lost))?\s*$/.exec(t);
    if (!m) return "prose";
    const [, op, id, amount, lost] = m;
    if (lost && op !== "-") return "prose";
    if (!this.p.isDeclared(id!)) {
      this.err("E003", `'${id}' is not declared in the state block (start the line with '\\' if it is prose)`, l, col);
      return "effect";
    }
    this.flushProse();
    this.effects.push({
      op: op as "+" | "-",
      id: id!,
      amount: amount ? Number(amount) : null,
      lost: Boolean(lost),
      cond,
      text: null,
      pos: this.body.length,
      src: this.loc(l, col),
    });
    return "effect";
  }

  // ---------- images ----------

  private image(l: Line, m: RegExpExecArray, col: number): void {
    const [, alt, path, attrs] = m;
    let align: "left" | "right" | "center" | null = null;
    let width: string | null = null;
    if (attrs !== undefined) {
      const parts = attrs.trim().split(/\s+/);
      if (parts[0] !== "spot") {
        this.err("E000", "image attributes must start with 'spot'", l, col);
        return;
      }
      for (const p of parts.slice(1)) {
        if (p === "left" || p === "right" || p === "center") align = p;
        else if (p.startsWith("width=")) width = p.slice(6);
        else this.err("E000", `unknown image attribute '${p}'`, l, col);
      }
      if (!align) align = "center";
    }
    this.body.push({ type: "image", path: path!, alt: alt!, align, width, src: this.loc(l, col) });
  }

  // ---------- rolls ----------

  private roll(lines: Line[], i: number, t: string, col: number): number {
    this.flushProse();
    const l = lines[i]!;
    const head = this.p.tokens(l, t, col, (c) => {
      c.expectOp("!");
      c.expectWord("roll");
      const d = c.next();
      if (d?.kind !== "dice") throw new TokenError("expected dice, for example 2d6", d?.col ?? c.col);
      const dice: Dice = { count: d.count, sides: d.sides, modifier: d.modifier };
      let test: RollExit["test"] = null;
      const op = c.peek();
      if (op?.kind === "op" && ["<", "<=", "=", ">=", ">"].includes(op.value)) {
        if (op.value !== "<=" && op.value !== ">=") throw new TokenError("a roll test supports only '<=' and '>='", op.col);
        c.next();
        test = { cmp: op.value, target: parseOperand(c) };
      }
      c.end();
      return { dice, test };
    }, this.id);

    const branches: RollBranch[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const bl = lines[j]!;
      if (bl.text.trim() === "" || !/^[ \t]/.test(bl.text)) break;
      const bt = bl.text.trim();
      if (bt.startsWith("%")) continue;
      const bcol = bl.text.length - bl.text.trimStart().length + 1;
      const branch = this.p.tokens(bl, bt, bcol, (c): RollBranch => {
        const first = c.next();
        let b: RollBranch;
        if (first?.kind === "id" && (first.value === "pass" || first.value === "fail")) {
          c.expectOp("->");
          b = { when: first.value, target: c.id("a target section"), src: this.loc(bl, bcol) };
        } else if (first?.kind === "int") {
          let to = first.value;
          if (c.isOp("-")) {
            c.next();
            to = c.int();
          }
          c.expectOp("->");
          b = { when: "range", from: first.value, to, target: c.id("a target section"), src: this.loc(bl, bcol) };
        } else throw new TokenError("expected 'pass', 'fail' or a range", first?.col ?? bcol);
        c.end();
        return b;
      }, this.id);
      if (branch) branches.push(branch);
    }
    if (head) {
      const roll: RollExit = { type: "roll", dice: head.dice, test: head.test, branches, src: this.loc(l, col) };
      this.checkBranches(roll, l, col);
      this.rolls.push(roll);
    }
    return j - 1;
  }

  private checkBranches(roll: RollExit, l: Line, col: number): void {
    if (roll.branches.length === 0) {
      this.err("E000", "a roll needs indented branches on the lines below it", l, col);
      return;
    }
    if (roll.test) {
      const kinds = roll.branches.map((b) => b.when).sort().join(",");
      if (kinds !== "fail,pass") this.err("E000", "a roll with a test needs exactly one 'pass' and one 'fail' branch", l, col);
      return;
    }
    if (roll.branches.some((b) => b.when !== "range")) {
      this.err("E000", "'pass' and 'fail' need a test, for example '! roll 2d6 <= SKILL'", l, col);
      return;
    }
    const lo = roll.dice.count + roll.dice.modifier;
    const hi = roll.dice.count * roll.dice.sides + roll.dice.modifier;
    const hits = new Map<number, number>();
    for (const b of roll.branches) {
      if (b.when !== "range") continue;
      for (let v = b.from; v <= b.to; v++) hits.set(v, (hits.get(v) ?? 0) + 1);
    }
    const missing: number[] = [];
    const twice: number[] = [];
    for (let v = lo; v <= hi; v++) {
      const n = hits.get(v) ?? 0;
      if (n === 0) missing.push(v);
      if (n > 1) twice.push(v);
    }
    const outside = [...hits.keys()].filter((v) => v < lo || v > hi);
    if (missing.length) this.err("E005", `the dice table does not cover ${missing.join(", ")}`, l, col);
    if (twice.length) this.err("E005", `the dice table covers ${twice.join(", ")} more than once`, l, col);
    if (outside.length) this.err("E005", `the dice table covers ${outside.join(", ")}, which ${roll.dice.count}d${roll.dice.sides} cannot roll`, l, col);
  }

  // ---------- blocks ----------

  private block(lines: Line[], i: number, t: string, col: number): number {
    this.flushProse();
    const l = lines[i]!;
    const name = /^:::\s*([A-Za-z][A-Za-z0-9-]*)\s*$/.exec(t)?.[1];
    let j = i + 1;
    while (j < lines.length && lines[j]!.text.trim() !== ":::" && !/^#\s/.test(lines[j]!.text.trim())) j++;
    const closed = j < lines.length && lines[j]!.text.trim() === ":::";
    if (!closed) {
      this.err("E000", "block is not closed with ':::'", l, col);
      return j - 1;
    }
    if (name === "duel") {
      this.duel(lines.slice(i + 1, j), l, col);
      return j;
    }
    if (!name) {
      this.err("E000", "expected a block name after ':::'", l, col);
      return j;
    }
    const { declared, plugin } = this.p.pluginFor(name);
    if (!plugin) {
      this.err(
        declared ? "E018" : "E000",
        declared
          ? `the book declares the plugin '${name}', but no module gives it: pass --plugin or list it in [plugins] of turnto.toml`
          : `unknown block '${name}': a plugin block needs 'plugins: [${name}]' in the metadata and the plugin module`,
        l,
        col,
      );
      return j;
    }
    if (!declared) {
      this.err("E018", `the block '${name}' needs 'plugins: [${name}]' in the metadata`, l, col);
      return j;
    }
    this.pluginBlock(plugin, lines.slice(i + 1, j), l, col);
    return j;
  }

  private pluginBlock(plugin: NonNullable<ReturnType<Parser["pluginFor"]>["plugin"]>, body: Line[], l: Line, col: number): void {
    const lines: BlockLine[] = body
      .filter((bl) => bl.text.trim() !== "" && !bl.text.trim().startsWith("%"))
      .map((bl) => {
        const bcol = bl.text.length - bl.text.trimStart().length + 1;
        const text = bl.text.trim();
        return { text, line: bl.line, col: bcol, cursor: () => blockCursor(text, bl.line, bcol) };
      });
    try {
      const parsed = plugin.parse(lines, { section: this.id, config: this.p.pluginSettings(plugin.name) as never });
      const exits = Array.isArray(parsed?.exits) ? parsed.exits : [];
      const keys = new Set<string>();
      for (const e of exits) {
        if (typeof e?.key !== "string" || typeof e.target !== "string" || keys.has(e.key)) throw new BlockSyntaxError(`plugin '${plugin.name}' returned an invalid or repeated exit`, l.line, col);
        keys.add(e.key);
      }
      if (exits.length === 0) throw new BlockSyntaxError(`a '${plugin.name}' block needs at least one exit`, l.line, col);
      this.plugins.push({
        type: "plugin",
        plugin: plugin.name,
        params: JSON.parse(JSON.stringify(parsed.params ?? null)),
        exits: exits.map((e) => ({ key: e.key, target: e.target, label: typeof e.label === "string" ? e.label : e.key })),
        src: this.loc(l, col),
      });
    } catch (e) {
      // Errors from the cursor name the plugin; the core's own messages already do.
      if (e instanceof BlockSyntaxError) this.err("E000", e.message.includes(`'${plugin.name}'`) ? e.message : `${plugin.name}: ${e.message}`, { ...l, line: e.line } as Line, e.col);
      else if (e instanceof TokenError) this.err("E000", `${plugin.name}: ${e.message}`, l, e.col);
      else this.err("E000", `${plugin.name}: ${(e as Error).message}`, l, col);
    }
  }

  private duel(body: Line[], l: Line, col: number): void {
    const enemies: Enemy[] = [];
    let win: string | null = null;
    let flee: DuelExit["flee"] = null;
    for (const bl of body) {
      if (bl.text.trim() === "" || bl.text.trim().startsWith("%")) continue;
      const bcol = bl.text.length - bl.text.trimStart().length + 1;
      this.p.tokens(bl, bl.text.trim(), bcol, (c) => {
        const kw = c.id("enemy, win or flee");
        if (kw === "enemy") {
          const name = c.string("the enemy's name");
          const stats: Record<string, number> = {};
          while (!c.done) {
            const stat = c.id("a stat id");
            stats[stat] = c.int();
          }
          enemies.push({ name, stats, src: this.loc(bl, bcol) });
        } else if (kw === "win") {
          c.expectOp("->");
          win = c.id("a target section");
          c.end();
        } else if (kw === "flee") {
          const after = c.int("a number of rounds");
          c.expectOp("->");
          flee = { after, target: c.id("a target section") };
          c.end();
        } else throw new TokenError("expected enemy, win or flee", bcol);
      }, this.id);
    }
    if (enemies.length === 0) this.err("E000", "a duel needs at least one enemy", l, col);
    if (!win) this.err("E000", "a duel needs a 'win -> section' line", l, col);
    if (enemies.length && win) this.duels.push({ type: "duel", enemies, win, flee, src: this.loc(l, col) });
  }

  // ---------- finish ----------

  finish(): Section {
    this.flushProse();
    const d = this.directives;
    const at = { file: this.src.file, line: this.src.line, col: 1 };
    const hasChoices = this.choices.length > 0 || this.elseChoice !== null;
    const blocks = this.duels.length + this.plugins.length;
    const kinds = [hasChoices, this.rolls.length > 0, blocks > 0].filter(Boolean).length;
    const report = (msg: string) => this.p.diagnostics.add("E009", msg, at, this.id);

    if (this.rolls.length > 1) report("a section can have only one roll");
    if (blocks > 1) report("a section can have only one duel or plugin block");
    if (kinds > 1) report("a roll, a duel or a plugin block must be the only exit of its section");
    if (d.end && kinds > 0) report("an ending section cannot have exits");
    if (d.front && (kinds > 0 || this.effects.length > 0)) report("a @front section cannot have exits or effects");
    if (this.elseChoice) {
      if (this.choiceAfterElse) report("'else' must be the last choice of the section");
      if (!this.choices.some((ch) => ch.cond)) report("'else' must follow at least one conditional choice");
    }

    let exit: Exit | null = null;
    if (d.end) exit = { type: "end", kind: d.end };
    else if (this.rolls[0]) exit = this.rolls[0];
    else if (this.duels[0]) exit = this.duels[0];
    else if (this.plugins[0]) exit = this.plugins[0];
    else if (hasChoices) exit = { type: "choices", choices: this.choices, else: this.elseChoice };

    return {
      id: this.id,
      title: this.title,
      directives: d,
      effects: this.effects,
      body: this.body,
      exit,
      src: this.src,
    };
  }
}

function defaultMeta(): Meta {
  return { turnto: FORMAT_VERSION, title: "", lang: "en", shuffle: "jukebox", plates: { near: 4 }, fillers: [], plugins: [] };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** A parse error a plugin raises on a given line of its block. */
class BlockSyntaxError extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly col: number,
  ) {
    super(message);
  }
}

/** The token reader handed to plugins: the parser's cursor, with `target` and `fail`. Errors carry the line they belong to. */
function blockCursor(text: string, line: number, col: number): BlockCursor {
  const c = new Cursor(tokenize(text, col), col + text.length);
  const at = <T>(f: () => T): T => {
    try {
      return f();
    } catch (e) {
      if (e instanceof TokenError) throw new BlockSyntaxError(e.message, line, e.col);
      throw e;
    }
  };
  return {
    get done() {
      return c.done;
    },
    id: (what) => at(() => c.id(what)),
    int: (what) => at(() => c.int(what)),
    string: (what) => at(() => c.string(what)),
    optString: () => at(() => c.optString()),
    isWord: (v) => c.isWord(v),
    isOp: (v) => c.isOp(v),
    expectWord: (v) => at(() => c.expectWord(v)),
    expectOp: (v) => at(() => c.expectOp(v)),
    target: () =>
      at(() => {
        c.expectOp("->");
        return c.id("a target section");
      }),
    end: () => at(() => c.end()),
    fail: (message) => {
      throw new BlockSyntaxError(message, line, c.col);
    },
  };
}
