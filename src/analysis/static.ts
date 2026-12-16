import { dirname, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import type { BlockPlugin } from "../plugins/contract.js";
import type { PluginRegistry } from "../plugins/registry.js";
import type { Diagnostics } from "../diagnostics.js";
import type { Book, Cond, Image, Operand, PluginExit, Section, SourceLoc, StateDecl } from "../ir.js";
import { condIds } from "../parser/conditions.js";
import { imageSize } from "./images.js";
import { KNOWN_PAGE_SIZES, lengthMm, type PageGeometry, pageGeometry } from "./page.js";

export interface AnalysisOptions {
  /** W110 fires when a generic section would be copied more times than this. */
  genericCopies: number;
  /** W111 fires below this resolution at the printed size. */
  minDpi: number;
  /** Reads a file as bytes, or returns null if it does not exist. */
  readBinary: (path: string) => Uint8Array | null;
  /** The number lock file, if there is one. */
  lock: { path: string; numbers: Record<string, unknown> } | null;
  /** The block plugins of the build. */
  plugins?: PluginRegistry;
  /** Default page size and margin of the print template (classic when missing). */
  template?: { page: string; margin: number };
}

export const DEFAULT_OPTIONS: Omit<AnalysisOptions, "readBinary"> = { genericCopies: 5, minDpi: 300, lock: null };

/**
 * Static analysis: every check that needs the whole book but not the game state.
 * Errors: E001, E003 (conditions), E007, E008, E010, E011, E013, E014, E015 (page), E016.
 * Warnings: W101, W102, W105, W106, W107, W109, W110, W111, W112, W113, W114, W116, W117.
 */
export function analyze(book: Book, diags: Diagnostics, options: AnalysisOptions): void {
  new Analyzer(book, diags, options).run();
}

class Analyzer {
  private readonly sections = new Map<string, Section>();
  private readonly state = new Map<string, StateDecl>();

  constructor(
    private readonly book: Book,
    private readonly diags: Diagnostics,
    private readonly opts: AnalysisOptions,
  ) {
    for (const s of book.sections) if (!this.sections.has(s.id)) this.sections.set(s.id, s);
    for (const d of book.state) this.state.set(d.id, d);
  }

  private add(code: string, message: string, at: SourceLoc, section?: string, element?: string): void {
    this.diags.add(code, message, at, section, element === undefined ? {} : { element });
  }

  run(): void {
    this.checkStart();
    this.checkTargets();
    this.checkTypes();
    this.checkDuels();
    this.checkPlugins();
    this.checkGeneric();
    const callers = this.genericCallers();
    this.checkNumbers(callers);
    this.checkReachability();
    this.checkExits();
    this.checkImages();
    this.checkSetAndChecked();
    this.checkFarming();
    this.checkPrintableConditions();
  }

  // ---------- W116: conditions the printed book cannot state ----------

  private checkPrintableConditions(): void {
    for (const s of this.book.sections) {
      for (const e of s.effects) {
        if (e.cond && e.text === null) {
          this.add("W116", "a conditional effect needs a text to be printed, for example: ? not WET + WET \"If you are not wet yet\"", e.src, s.id);
        }
      }
    }
    for (const r of this.book.rules) {
      if (r.text === null && !isSimpleComparison(r.cond)) {
        this.add("W116", "this rule needs a text to be printed: only a single comparison with a number gets one automatically", r.src);
      }
    }
  }

  // ---------- graph helpers ----------

  /** Section ids that a section can lead to through its exit. "return" is left out. */
  private targets(s: Section): { target: string; at: SourceLoc }[] {
    const e = s.exit;
    if (!e) return [];
    switch (e.type) {
      case "choices":
        return [...e.choices, ...(e.else ? [e.else] : [])].map((c) => ({ target: c.target, at: c.src }));
      case "roll":
        return e.branches.map((b) => ({ target: b.target, at: b.src }));
      case "duel":
        return [{ target: e.win, at: e.src }, ...(e.flee ? [{ target: e.flee.target, at: e.src }] : [])];
      case "plugin":
        return e.exits.map((x) => ({ target: x.target, at: e.src }));
      case "end":
        return [];
    }
  }

  private refs(s: Section): { target: string; at: SourceLoc }[] {
    const out: { target: string; at: SourceLoc }[] = [];
    const walk = (inlines: import("../ir.js").Inline[]) => {
      for (const i of inlines) {
        if (i.type === "ref") out.push({ target: i.target, at: i.src });
        else if (i.type === "em" || i.type === "strong") walk(i.children);
      }
    };
    for (const b of s.body) {
      if (b.type === "paragraph") walk(b.inlines);
      else if (b.type === "list") b.items.forEach(walk);
    }
    return out;
  }

  private numbered(): Section[] {
    return this.book.sections.filter((s) => !s.directives.front);
  }

  // ---------- E016: start ----------

  private checkStart(): void {
    const starts = this.book.sections.filter((s) => s.directives.start);
    if (starts.length === 0) {
      const first = this.book.sections[0];
      const at = first?.src ?? { file: "", line: 1, col: 1 };
      this.add("E016", "the book has no @start section", at);
    }
    for (const s of starts.slice(1)) this.add("E016", "the book has more than one @start section", s.src, s.id);
  }

  // ---------- E001: references ----------

  private checkTargets(): void {
    for (const s of this.book.sections) {
      for (const { target, at } of this.targets(s)) {
        if (target !== "return" && !this.sections.has(target)) this.add("E001", `section '${target}' does not exist`, at, s.id);
      }
      for (const { target, at } of this.refs(s)) {
        const t = this.sections.get(target);
        if (!t) this.add("E001", `section '${target}' does not exist`, at, s.id);
        else if (t.directives.only && s.directives.only !== t.directives.only) {
          this.add("W117", `[[${target}]] points to a section that exists only in the ${t.directives.only.toUpperCase()} output: the other output prints a number with no section`, at, s.id);
        }
      }
    }
    for (const r of this.book.rules) {
      if (!this.sections.has(r.target)) this.add("E001", `section '${r.target}' does not exist`, r.src);
    }
  }

  // ---------- E003 and E010: state ids and types ----------

  private isNumeric(id: string): boolean {
    const t = this.state.get(id)?.type;
    return t === "stat" || t === "counter";
  }

  private checkCond(cond: Cond, at: SourceLoc, section?: string): void {
    for (const { id, numeric } of condIds(cond)) {
      const decl = this.state.get(id);
      if (!decl) {
        this.add("E003", `'${id}' is not declared in the state block`, at, section);
        continue;
      }
      if (numeric && !this.isNumeric(id)) {
        this.add("E010", `'${id}' is ${article(decl.type)}: it cannot be compared with a number`, at, section);
      }
      if (!numeric && this.isNumeric(id)) {
        this.add("E010", `'${id}' is ${article(decl.type)}: compare it with a number, for example '${id} >= 1'`, at, section);
      }
    }
  }

  private checkOperand(op: Operand, at: SourceLoc, section?: string): void {
    if (op.type !== "id") return;
    const decl = this.state.get(op.id);
    if (!decl) this.add("E003", `'${op.id}' is not declared in the state block`, at, section);
    else if (!this.isNumeric(op.id)) this.add("E010", `'${op.id}' is ${article(decl.type)}, not a number`, at, section);
  }

  private checkTypes(): void {
    for (const r of this.book.rules) this.checkCond(r.cond, r.src);
    if (this.book.choose) {
      for (const id of this.book.choose.items) {
        const decl = this.state.get(id);
        if (!decl) this.add("E003", `'${id}' is not declared in the state block`, this.book.choose.src);
        else if (decl.type !== "item") this.add("E010", `'choose' lists '${id}', which is ${article(decl.type)}, not an item`, this.book.choose.src);
      }
    }
    for (const s of this.book.sections) {
      for (const e of s.effects) {
        if (e.cond) this.checkCond(e.cond, e.src, s.id);
        const decl = this.state.get(e.id);
        if (!decl) continue; // already reported as E003 by the parser
        const numeric = decl.type === "stat" || decl.type === "counter";
        if (numeric && e.amount === null) this.add("E010", `'${e.id}' is ${article(decl.type)}: the effect needs a number`, e.src, s.id);
        if (!numeric && e.amount !== null) this.add("E010", `'${e.id}' is ${article(decl.type)}: the effect takes no number`, e.src, s.id);
        if (e.lost && decl.type !== "item") this.add("E010", `'lost' applies only to items, and '${e.id}' is ${article(decl.type)}`, e.src, s.id);
      }
      const ex = s.exit;
      if (ex?.type === "choices") {
        for (const c of ex.choices) if (c.cond) this.checkCond(c.cond, c.src, s.id);
      } else if (ex?.type === "roll" && ex.test) {
        this.checkOperand(ex.test.target, ex.src, s.id);
      }
    }
  }

  // ---------- E010, E011, E015: duels ----------

  private checkDuels(): void {
    const duels = this.book.sections.filter((s) => s.exit?.type === "duel");
    if (duels.length === 0) return;
    const cfg = this.book.meta.duel;
    if (!cfg) {
      this.add("E015", "the book has duels, so the metadata needs a 'duel' key", duels[0]!.src, duels[0]!.id);
      return;
    }
    for (const id of [cfg.attack, cfg.health]) {
      const decl = this.state.get(id);
      if (!decl) this.add("E003", `duel stat '${id}' is not declared in the state block`, duels[0]!.src, duels[0]!.id);
      else if (decl.type !== "stat") this.add("E010", `duel stat '${id}' must be a stat, not ${article(decl.type)}`, decl.src);
    }
    const expected = [cfg.attack, cfg.health].sort().join(",");
    for (const s of duels) {
      if (s.exit?.type !== "duel") continue;
      for (const enemy of s.exit.enemies) {
        const got = Object.keys(enemy.stats).sort().join(",");
        if (got !== expected) {
          this.add("E010", `enemy '${enemy.name}' must have exactly ${cfg.attack} and ${cfg.health}, as set in the duel metadata`, enemy.src, s.id);
        }
      }
    }
    const guarded = this.book.rules.some((r) => condIds(r.cond).some((c) => c.id === cfg.health));
    if (!guarded) {
      this.add("E011", `the book has duels, but no global rule on ${cfg.health}, for example 'rule ${cfg.health} <= 0 -> death'`, duels[0]!.src, duels[0]!.id);
    }
  }

  // ---------- E013: generic sections ----------

  private checkGeneric(): void {
    for (const s of this.book.sections) {
      const d = s.directives;
      if (!d.generic) {
        for (const { target, at } of this.targets(s)) {
          if (target === "return") this.add("E013", "'return' is allowed only inside a @generic section", at, s.id);
        }
      } else {
        if (d.start || d.fixed !== null || d.front) this.add("E013", "a @generic section cannot have @start, @fixed or @front", s.src, s.id);
        for (const { target, at } of this.targets(s)) {
          if (this.sections.get(target)?.directives.generic) this.add("E013", `a generic section cannot lead to another generic section ('${target}')`, at, s.id);
        }
      }
      for (const { target, at } of this.refs(s)) {
        if (this.sections.get(target)?.directives.generic) this.add("E013", `[[${target}]] points to a generic section, which has no single number`, at, s.id);
      }
    }
  }

  /** For each generic section, the distinct sections that lead to it. */
  private genericCallers(): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>();
    for (const s of this.book.sections) if (s.directives.generic) out.set(s.id, new Set());
    for (const s of this.book.sections) {
      for (const { target } of this.targets(s)) out.get(target)?.add(s.id);
    }
    return out;
  }

  // ---------- E007, E014, W110: numbers ----------

  private checkNumbers(callers: Map<string, Set<string>>): void {
    let total = 0;
    for (const s of this.numbered()) {
      if (s.directives.generic) {
        const n = callers.get(s.id)?.size ?? 0;
        total += Math.max(1, n);
        if (n > this.opts.genericCopies) {
          this.add("W110", `generic section is reached from ${n} sections, so it will be printed ${n} times (threshold ${this.opts.genericCopies})`, s.src, s.id);
        }
      } else total += 1;
    }

    const fixedBy = new Map<number, Section>();
    for (const s of this.numbered()) {
      const n = s.directives.fixed;
      if (n === null) continue;
      if (n > total) this.add("E014", `@fixed ${n} is beyond the last section number (${total})`, s.src, s.id);
      const other = fixedBy.get(n);
      if (other) this.add("E014", `@fixed ${n} is already used by '${other.id}'`, s.src, s.id);
      else fixedBy.set(n, s);
    }

    const lock = this.opts.lock;
    if (!lock) return;
    const at = { file: lock.path, line: 1, col: 1 };
    const lockedBy = new Map<number, string>();
    for (const [id, value] of Object.entries(lock.numbers)) {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
        this.add("E014", `the lock file gives '${id}' an invalid number`, at);
        continue;
      }
      // A copy of a generic section is locked as `generic@caller`.
      const [base, caller] = id.split("@") as [string, string | undefined];
      const s = this.sections.get(base);
      if (!s || s.directives.front || (caller !== undefined && (!s.directives.generic || !this.sections.has(caller)))) {
        this.add("E007", `the lock file names '${id}', which is no longer a numbered section (use 'turnto lock rename' if it was renamed)`, at);
        continue;
      }
      const prev = lockedBy.get(value);
      if (prev) this.add("E014", `the lock file gives number ${value} to both '${prev}' and '${id}'`, at);
      else lockedBy.set(value, id);
      const fixed = s.directives.fixed;
      if (fixed !== null && fixed !== value) this.add("E014", `'${id}' has @fixed ${fixed}, but the lock file gives it ${value}`, s.src, s.id);
      const holder = fixedBy.get(value);
      if (holder && holder.id !== id) this.add("E014", `the lock file gives ${value} to '${id}', but '${holder.id}' has @fixed ${value}`, holder.src, holder.id);
    }
  }

  // ---------- W101, W107: reachability ----------

  private checkReachability(): void {
    const starts = this.book.sections.filter((s) => s.directives.start).map((s) => s.id);
    const graph = this.reach(starts, false);
    const fronts = this.book.sections.filter((s) => s.directives.front);
    const viaRefs = this.reach([...graph, ...fronts.flatMap((f) => this.refs(f).map((r) => r.target))], true);
    for (const s of this.book.sections) {
      if (s.directives.front || s.directives.decoy || graph.has(s.id)) continue;
      if (viaRefs.has(s.id)) this.add("W107", "this section can be reached only through a [[reference]] in the prose", s.src, s.id);
      else this.add("W101", "no path from the start leads to this section", s.src, s.id);
    }
  }

  private reach(from: string[], withRefs: boolean): Set<string> {
    const seen = new Set<string>();
    const queue = from.filter((id) => this.sections.has(id));
    let rulesAdded = false;
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const s = this.sections.get(id)!;
      const next = this.targets(s).map((t) => t.target);
      if (withRefs) next.push(...this.refs(s).map((r) => r.target));
      for (const t of next) if (this.sections.has(t) && !seen.has(t)) queue.push(t);
      if (!rulesAdded) {
        // Global rules can fire from any section, so their targets are reachable once the game has started.
        rulesAdded = true;
        for (const r of this.book.rules) if (this.sections.has(r.target)) queue.push(r.target);
      }
    }
    return seen;
  }

  // ---------- W102, W109: exits ----------

  private checkExits(): void {
    for (const s of this.book.sections) {
      if (s.directives.front) continue;
      if (s.exit === null) {
        this.add("W102", "this section has no exits and no @end", s.src, s.id);
        continue;
      }
      if (s.exit.type === "choices" && !s.exit.else && s.exit.choices.length > 0 && s.exit.choices.every((c) => c.cond)) {
        this.add("W109", "every choice has a condition and there is no 'else': a reader may get stuck", s.src, s.id);
      }
    }
  }

  // ---------- E008, E015, W111, W112, W113: images ----------

  private checkImages(): void {
    const page = this.book.meta.page;
    const geo = pageGeometry(page, this.opts.template);
    if (!geo) {
      const known = KNOWN_PAGE_SIZES.join(", ");
      this.add("E015", `unknown page size or bleed in 'page' (sizes: ${known}; bleed as a length such as 3mm)`, this.book.sections[0]?.src ?? { file: "", line: 1, col: 1 });
    }
    for (const s of this.book.sections) {
      for (const b of s.body) if (b.type === "image") this.checkSpot(b, s, geo);
      const plate = s.directives.plate;
      if (plate) {
        const size = this.load(plate.path, plate.src, s.id);
        if (size && geo) this.checkPlate(plate.path, size, plate.bleed, plate.src, s.id, geo);
      }
    }
  }

  private load(path: string, at: SourceLoc, section?: string): { width: number; height: number } | null {
    const full = resolve(dirname(at.file), path);
    const data = this.opts.readBinary(full);
    if (data === null) {
      this.add("E008", `image file '${path}' does not exist`, at, section);
      return null;
    }
    const size = imageSize(data);
    if (!size) this.add("E008", `image file '${path}' is not a PNG or JPEG file`, at, section);
    return size;
  }

  private checkSpot(img: Image, s: Section, geo: PageGeometry | null): void {
    if (img.alt.trim() === "" && img.align !== "center") {
      this.add("W113", `image '${img.path}' has no alternative text`, img.src, s.id);
    }
    const size = this.load(img.path, img.src, s.id);
    if (!size || !geo) return;
    let widthMm = geo.column;
    if (img.width) {
      const pct = /^(\d+(?:\.\d+)?)%$/.exec(img.width);
      const len = pct ? (geo.column * Number(pct[1])) / 100 : lengthMm(img.width);
      if (len === null) {
        this.add("E000", `invalid image width '${img.width}': use a percentage or a length such as 40mm`, img.src, s.id);
        return;
      }
      widthMm = len;
    }
    const dpi = size.width / (widthMm / 25.4);
    if (dpi < this.opts.minDpi) {
      const needed = Math.ceil((widthMm / 25.4) * this.opts.minDpi);
      this.add("W111", `image '${img.path}' prints at ${Math.round(dpi)} dpi (${size.width} px over ${widthMm.toFixed(0)} mm); it needs at least ${needed} px for ${this.opts.minDpi} dpi`, img.src, s.id);
    }
  }

  private checkPlate(path: string, size: { width: number; height: number }, bleed: boolean, at: SourceLoc, section: string, geo: PageGeometry): void {
    const boxW = bleed ? geo.width + 2 * geo.bleed : geo.width - 2 * geo.margin;
    const boxH = bleed ? geo.height + 2 * geo.bleed : geo.height - 2 * geo.margin;
    // A bleed plate covers the box (and may be cropped); a plate inside the margins fits in it.
    const mmPerPx = bleed ? Math.max(boxW / size.width, boxH / size.height) : Math.min(boxW / size.width, boxH / size.height);
    const dpi = 25.4 / mmPerPx;
    if (dpi < this.opts.minDpi) {
      this.add("W111", `plate '${path}' prints at ${Math.round(dpi)} dpi; it needs at least ${this.opts.minDpi} dpi`, at, section);
    }
    if (bleed) {
      const want = boxW / boxH;
      const got = size.width / size.height;
      if (Math.abs(got - want) / want > 0.02) {
        this.add("W112", `plate '${path}' is ${size.width}x${size.height} px, but the page with bleed is ${boxW.toFixed(0)}x${boxH.toFixed(0)} mm: it will be cropped`, at, section);
      }
    }
  }

  // ---------- E003, E019, W118: plugin blocks ----------

  /** The plugin blocks of the book, with their plugin; blocks of a missing plugin were reported by the parser. */
  private pluginBlocks(): { s: Section; e: PluginExit; plugin: BlockPlugin }[] {
    const out: { s: Section; e: PluginExit; plugin: BlockPlugin }[] = [];
    for (const s of this.book.sections) {
      const e = s.exit;
      const plugin = e?.type === "plugin" ? this.opts.plugins?.get(e.plugin) : undefined;
      if (e?.type === "plugin" && plugin) out.push({ s, e, plugin });
    }
    return out;
  }

  private checkPlugins(): void {
    const blocks = this.pluginBlocks();
    // Every declared plugin must have a module, and every module a declaration.
    for (const name of this.book.meta.plugins) {
      const reported = this.diags.items.some((d) => d.code === "E018" && d.message.includes(`'${name}'`));
      if (!this.opts.plugins?.has(name) && !reported) {
        this.add("E018", `the book declares the plugin '${name}', but no module gives it: pass --plugin or list it in [plugins] of turnto.toml`, this.metaAt());
      }
    }
    for (const name of this.opts.plugins?.names ?? []) {
      if (!this.book.meta.plugins.includes(name)) this.add("E018", `a module gives the plugin '${name}', but the book does not declare it in 'plugins'`, this.metaAt());
    }
    const ajv = new Ajv2020.default({ allErrors: true, strict: false });
    const schemaError = (schema: object, value: unknown): string | null => {
      try {
        const validate = ajv.compile(schema);
        return validate(value) ? null : ajv.errorsText(validate.errors, { dataVar: "" });
      } catch (e) {
        return `invalid JSON Schema in the plugin: ${(e as Error).message}`;
      }
    };
    const kinds: Record<string, "stat" | "counter" | "item" | "codeword"> = {};
    for (const d of this.book.state) if (d.type === "stat" || d.type === "counter" || d.type === "item" || d.type === "codeword") kinds[d.id] = d.type;
    const checkedConfig = new Set<string>();
    for (const { s, e, plugin } of blocks) {
      const config = this.book.meta.pluginSettings?.[plugin.name];
      if (!checkedConfig.has(plugin.name)) {
        checkedConfig.add(plugin.name);
        const cs = plugin.schema.config;
        if (cs) {
          const err = config === undefined ? `the book uses '${plugin.name}' blocks, so the metadata needs a '${plugin.name}' key` : schemaError(cs, config);
          if (err) this.add("E019", `${plugin.name} settings: ${err}`, this.metaAt());
        }
      }
      const err = schemaError(plugin.schema.params, e.params);
      if (err) this.add("E019", `${plugin.name} block: ${err}`, e.src, s.id);
      try {
        for (const id of [...plugin.reads(e.params, config as never), ...plugin.writes(e.params, config as never)]) {
          if (!kinds[id]) this.add("E003", `'${id}', used by the ${plugin.name} block, is not declared in the state block`, e.src, s.id);
        }
        const problems = plugin.check?.(e.params, { config: config as never, state: kinds, ruled: (id) => this.book.rules.some((r) => condIds(r.cond).some((c) => c.id === id)) }) ?? [];
        for (const p of problems) this.add(p.level === "error" ? "E019" : "W118", `${plugin.name}: ${p.message}`, e.src, s.id);
      } catch (x) {
        this.add("E019", `plugin '${plugin.name}' failed to check the block: ${(x as Error).message}`, e.src, s.id);
      }
    }
  }

  private metaAt(): SourceLoc {
    return { file: this.book.sections[0]?.src.file ?? "", line: 1, col: 1 };
  }

  // ---------- W105, W106: items and codewords that are set or checked ----------

  private allConds(): { cond: Cond; at: SourceLoc }[] {
    const out: { cond: Cond; at: SourceLoc }[] = this.book.rules.map((r) => ({ cond: r.cond, at: r.src }));
    for (const s of this.book.sections) {
      for (const e of s.effects) if (e.cond) out.push({ cond: e.cond, at: e.src });
      if (s.exit?.type === "choices") for (const c of s.exit.choices) if (c.cond) out.push({ cond: c.cond, at: c.src });
    }
    return out;
  }

  private checkSetAndChecked(): void {
    const checked = new Map<string, SourceLoc>();
    for (const { cond, at } of this.allConds()) for (const { id } of condIds(cond)) if (!checked.has(id)) checked.set(id, at);
    const gained = new Set<string>(this.book.choose?.items ?? []);
    for (const s of this.book.sections) for (const e of s.effects) if (e.op === "+") gained.add(e.id);
    // Plugin blocks read and change state too.
    for (const { s, e, plugin } of this.pluginBlocks()) {
      const config = this.book.meta.pluginSettings?.[plugin.name] as never;
      try {
        for (const id of plugin.reads(e.params, config)) if (!checked.has(id)) checked.set(id, e.src);
        for (const id of plugin.writes(e.params, config)) gained.add(id);
      } catch {
        // Reported by checkPlugins.
      }
      void s;
    }
    for (const d of this.book.state) {
      if (d.type !== "item" && d.type !== "codeword") continue;
      const what = d.type === "item" ? "item" : "codeword";
      if (gained.has(d.id) && !checked.has(d.id)) {
        this.add("W105", `${what} '${d.id}' can be obtained, but no condition ever checks it`, d.src, undefined, d.id);
      }
      const at = checked.get(d.id);
      if (at && !gained.has(d.id)) {
        this.add("W106", `${what} '${d.id}' is checked, but nothing in the book gives it`, d.src, undefined, d.id);
      }
    }
  }

  // ---------- W114: farmable counters ----------

  private checkFarming(): void {
    const ruled = new Set(this.book.rules.flatMap((r) => condIds(r.cond).map((c) => c.id)));
    // Nodes are sections, plus one node per copy of a generic section ("g@caller"): `return` leads back
    // only to the caller that entered the copy, as in the printed book.
    const isGeneric = (id: string) => this.sections.get(id)?.directives.generic === true;
    const sectionOf = (node: string) => this.sections.get(node.split("@")[0]!);
    const next = (node: string): string[] => {
      const [id, caller] = node.split("@") as [string, string | undefined];
      const s = this.sections.get(id);
      if (!s) return [];
      const out: string[] = [];
      for (const { target } of this.targets(s)) {
        if (target === "return") {
          if (caller) out.push(caller);
        } else out.push(isGeneric(target) ? `${target}@${id}` : target);
      }
      return out;
    };
    const nodes: string[] = this.book.sections.filter((s) => !s.directives.generic).map((s) => s.id);
    for (const [g, callers] of this.genericCallers()) for (const c of callers) nodes.push(`${g}@${c}`);
    const reported = new Set<string>();
    for (const node of nodes) {
      const s = sectionOf(node)!;
      for (const e of s.effects) {
        const d = this.state.get(e.id);
        if (e.op !== "+" || e.cond || d?.type !== "counter" || ruled.has(e.id) || reported.has(`${s.id}:${e.id}`)) continue;
        // Can the reader come back here without passing through a section that lowers the counter?
        const lowers = (x: Section) => x.effects.some((f) => f.id === e.id && f.op === "-");
        const seen = new Set<string>();
        const stack = next(node);
        let loop = false;
        while (stack.length && !loop) {
          const n = stack.pop()!;
          if (n === node) loop = true;
          if (seen.has(n)) continue;
          seen.add(n);
          const x = sectionOf(n);
          if (x && !lowers(x)) stack.push(...next(n));
        }
        if (loop) {
          reported.add(`${s.id}:${e.id}`);
          this.add("W114", `the reader can come back here and gain ${e.id} again and again, with no cost and no codeword guard`, e.src, s.id, e.id);
        }
      }
    }
  }

}

/** A rule condition that the message catalogue can print on its own: `ID op NUMBER`. */
export function isSimpleComparison(cond: Cond): boolean {
  return cond.op === "cmp" && cond.value.type === "int";
}

function article(type: string): string {
  return type === "item" ? "an item" : `a ${type}`;
}
