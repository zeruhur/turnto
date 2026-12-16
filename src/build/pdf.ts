// turnto build pdf: writes a Typst source for the book and compiles it with the Typst CLI.

import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pageGeometry, type PageGeometry } from "../analysis/page.js";
import { loadTemplate, type TemplateInfo } from "../templates.js";
import type { BlockPlugin, PrintContext } from "../plugins/contract.js";
import { PluginRegistry } from "../plugins/registry.js";
import { asPluginExit, duelBlock } from "../plugins/duel.js";
import type { Block, Book, Exit, Inline, Section } from "../ir.js";
import { Messages } from "../messages.js";
import { copyKey, forOutput, type Numbering } from "../numbering.js";

/** Marks a section number inside a generated sentence, so it can be printed in bold. */
const NUM = (n: number | string) => `\u0001${n}\u0002`;

/** A Typst string literal. */
function str(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
}

/** Curly quotes and apostrophes for prose written with straight ones. */
export function typographic(s: string): string {
  let open = true;
  return s
    .replace(/(\w)'(\w)/g, "$1’$2")
    .replace(/'(?=\w)/g, "‘")
    .replace(/'/g, "’")
    .replace(/"/g, () => ((open = !open) ? "”" : "“"));
}

/** Text as Typst markup: plain text in string literals, section numbers in bold. */
function text(s: string, prose = true): string {
  return s
    .split(/(\u0001[^\u0002]*\u0002)/)
    .filter(Boolean)
    .map((part) => (part.startsWith("\u0001") ? `#strong[${part.slice(1, -1)}]` : `#${str(prose ? typographic(part) : part)}`))
    .join("");
}

export interface PdfOptions {
  /** Folder of the entry file: Typst reads images relative to it. */
  root: string;
  /** The print template; classic when missing. */
  template?: TemplateInfo;
  /** The block plugins of the build. */
  plugins?: PluginRegistry;
}

/** The page of a book in a template: the size from the book or the template, the margin from the template. */
export function bookGeometry(book: Book, template: TemplateInfo): PageGeometry {
  return pageGeometry(book.meta.page, template) ?? { width: 148, height: 210, bleed: 3, margin: template.margin, column: 148 - 2 * template.margin };
}

/** True when a section is printed as one unbreakable block. */
export function keptTogether(s: Section, template: TemplateInfo): boolean {
  return s.directives.keepTogether || JSON.stringify(s.body).length < template.keepChars;
}

export interface PdfSource {
  typst: string;
  /** Pairs of (absolute image path, root-relative path) used by the book. */
  images: string[];
}

/** Generates the Typst source of the printed book. */
export function buildTypst(fullBook: Book, numbering: Numbering, options: PdfOptions): PdfSource {
  const book = forOutput(fullBook, "pdf");
  const plugins = options.plugins ?? new PluginRegistry();
  const used = plugins.loaded.map((l) => l.plugin).filter((p) => book.sections.some((s) => s.exit?.type === "plugin" && s.exit.plugin === p.name));
  // The built-in duel explains its rules like a plugin, before the others.
  if (book.meta.duel && book.sections.some((s) => s.exit?.type === "duel")) used.unshift(duelBlock as BlockPlugin);
  const msg = new Messages(book, used);
  const sections = new Map(book.sections.map((s) => [s.id, s]));
  const template = options.template ?? loadTemplate();
  const geo = bookGeometry(book, template);
  const mm = (n: number) => `${Math.round(n * 100) / 100}mm`;
  const images: string[] = [];

  const imagePath = (path: string, from: string): string => {
    const abs = resolve(dirname(from), path);
    const rel = relative(options.root, abs);
    if (rel.startsWith("..")) throw new Error(`image '${path}' is outside the book folder`);
    images.push(abs);
    return "/" + rel.split(sep).join("/");
  };

  const num = (target: string, from: string, caller: string | null): number | string => {
    if (target === "return") return numbering.numbers[caller ?? ""] ?? "?";
    if (sections.get(target)?.directives.generic) return numbering.numbers[copyKey(target, from)] ?? "?";
    return numbering.numbers[target] ?? "?";
  };

  const inlines = (list: Inline[]): string =>
    list
      .map((i) => {
        switch (i.type) {
          case "text":
            return text(i.value);
          case "em":
            return `#emph[${inlines(i.children)}]`;
          case "strong":
            return `#strong[${inlines(i.children)}]`;
          case "ref":
            return text(NUM(numbering.numbers[i.target] ?? "?"));
        }
      })
      .join("");

  const block = (b: Block, s: Section): string => {
    switch (b.type) {
      case "paragraph":
        return inlines(b.inlines);
      case "list":
        return b.items.map((i) => `- ${inlines(i)}`).join("\n");
      case "image": {
        const width = b.width ?? "100%";
        const position = b.align === "left" ? "left" : b.align === "right" ? "right" : "center";
        return `#spot(${str(imagePath(b.path, b.src.file))}, width: ${width}, position: ${position}, alt: ${b.alt ? str(b.alt) : "none"})`;
      }
    }
    void s;
  };

  const exit = (e: Exit | null, s: Section, caller: string | null): string[] => {
    if (!e) return [];
    const n = (t: string) => NUM(num(t, s.id, caller));
    switch (e.type) {
      case "end":
        return [`#ending[${text(msg.t(`end.${e.kind}`))}]`];
      case "choices": {
        const out = e.choices.map((c) => `#choice[${text(msg.choice(c.text, n(c.target)))}]`);
        if (e.else) out.push(`#choice[${text(e.else.text ? msg.choice(e.else.text, n(e.else.target)) : msg.t("else", { n: n(e.else.target) }))}]`);
        return out;
      }
      case "roll": {
        if (e.test) {
          const target = e.test.target.type === "int" ? String(e.test.target.value) : msg.t("roll.target.stat", { STAT: msg.label(e.test.target.id) });
          const pass = e.branches.find((b) => b.when === "pass")!.target;
          const fail = e.branches.find((b) => b.when === "fail")!.target;
          return [`#roll[${text(msg.t(`roll.test.${e.test.cmp === "<=" ? "le" : "ge"}`, { dice: msg.dice(e.dice), target, n1: n(pass), n2: n(fail) }))}]`];
        }
        const rows = e.branches
          .map((b) => {
            const range = b.when === "range" ? (b.from === b.to ? String(b.from) : `${b.from}–${b.to}`) : b.when;
            return `[${text(range, false)}], [${text(msg.t("goto", { n: n(b.target) }))}]`;
          })
          .join(", ");
        return [`#roll[${text(msg.t("roll.table", { dice: msg.dice(e.dice) }))}]`, `#roll-table((${rows},))`];
      }
      case "duel":
      case "plugin": {
        // A duel is printed by the built-in duel block, like any plugin block.
        const block = e.type === "duel" ? asPluginExit(e) : e;
        const plugin = block.plugin === "duel" ? (duelBlock as BlockPlugin) : plugins.get(block.plugin);
        if (!plugin) throw new Error(`the plugin '${block.plugin}' is not loaded`);
        const targets = new Map(block.exits.map((x) => [x.key, x.target]));
        return [plugin.print(block.params, printContext(plugin, (key) => {
          const t = targets.get(key);
          if (t === undefined) throw new Error(`plugin '${plugin.name}' printed an unknown exit '${key}'`);
          return n(t);
        }))];
      }
    }
  };

  /** What a plugin can use to print: numbers of its exits, sentences, labels and Typst escaping. */
  const printContext = (plugin: BlockPlugin, n: (key: string) => string): PrintContext<unknown> => ({
    config: plugin.name === "duel" ? book.meta.duel : book.meta.pluginSettings?.[plugin.name],
    n,
    t: (key, vars) => msg.plugin(plugin.name, key, vars),
    label: (id) => msg.label(id),
    text: (sentence) => text(sentence),
    str: (value) => str(value),
  });

  const sectionBody = (s: Section, caller: string | null): string => {
    const parts: string[] = [];
    const effectsAt = (pos: number) => s.effects.filter((e) => e.pos === pos).map((e) => `#effect[${text(msg.effect(e))}]`);
    s.body.forEach((b, i) => {
      parts.push(...effectsAt(i));
      parts.push(block(b, s));
    });
    parts.push(...effectsAt(s.body.length));
    parts.push(...exit(s.exit, s, caller));
    return parts.join("\n\n");
  };

  const out: string[] = [];
  out.push(`// Generated by Turnto from "${book.meta.title.replace(/\n/g, " ")}". Edit the .turn source, not this file.`);
  out.push(`#import "_turnto/template.typ": *`);
  // The Typst functions of the plugins the book uses; their names start with the plugin name.
  for (const p of used) if (p.typst.trim()) out.push(`// Plugin ${p.name}\n${p.typst.trim()}`);
  out.push(
    `#show: book.with(title: ${str(book.meta.title)}, author: ${str(book.meta.author ?? "")}, lang: ${str(book.meta.lang)}, width: ${mm(geo.width)}, height: ${mm(geo.height)}, bleed: ${mm(geo.bleed)}, margin: ${mm(geo.margin)})`,
  );
  out.push(`#title-page(${str(book.meta.title)}, ${str(book.meta.author ?? "")})`);

  for (const f of book.sections.filter((s) => s.directives.front)) {
    out.push(`#front(${f.title ? str(f.title) : "none"})[\n${f.body.map((b) => block(b, f)).join("\n\n")}\n]`);
  }

  // Rules generated from the declarations.
  const rules: string[] = [];
  for (const d of book.state) {
    if (d.type === "stat") {
      rules.push(typeof d.initial === "number" ? msg.t("rules.stat.fixed", { STAT: d.label, n: d.initial }) : msg.t("rules.stat.dice", { STAT: d.label, dice: msg.dice(d.initial) }));
    } else if (d.type === "counter" && d.start > 0) {
      rules.push(msg.t("rules.counter", { n: d.start, unit: d.start === 1 ? d.singular : d.plural }));
    }
  }
  if (book.state.some((d) => d.type === "stat" && d.max === "initial")) rules.push(msg.t("rules.stat.max"));
  if (book.inventoryMax !== null) rules.push(msg.t("rules.inventory", { n: book.inventoryMax }));
  const ruleBlocks = rules.map((r) => text(r));
  if (book.choose) {
    ruleBlocks.push(text(msg.t("ui.choose", { count: book.choose.count })) + "\n\n" + book.choose.items.map((id) => `- ${text(msg.label(id))}`).join("\n"));
  }
  for (const r of book.rules) ruleBlocks.push(text(msg.rule(r, NUM(numbering.numbers[r.target] ?? "?"))));
  // Each plugin the book uses explains its rules once.
  for (const p of used) {
    if (!p.rules) continue;
    const paragraphs = p.rules(printContext(p, () => "?"));
    const title = msg.catalog[`${p.name}.title`] !== undefined ? `#strong[${text(msg.t(`${p.name}.title`))}]\n\n` : "";
    if (paragraphs.length) ruleBlocks.push(title + paragraphs.map((x) => text(x)).join("\n\n"));
  }
  const start = book.sections.find((s) => s.directives.start);
  if (start) ruleBlocks.push(text(msg.t("rules.start", { n: NUM(numbering.numbers[start.id] ?? 1) })));
  out.push(`#rules(${str(msg.t("rules.title"))})[\n${ruleBlocks.join("\n\n")}\n]`);

  // Character sheet.
  const stats = book.state.filter((d) => d.type === "stat").map((d) => str(d.type === "stat" ? d.label : d.id));
  const counters = book.state.filter((d) => d.type === "counter").map((d) => str(d.type === "counter" ? d.plural : d.id));
  const codewords = book.state.filter((d) => d.type === "codeword").map((d) => str(d.id));
  const arr = (a: string[]) => `(${a.join(", ")}${a.length === 1 ? "," : ""})`;
  out.push(
    `#sheet(title: ${str(msg.t("sheet.title"))}, initial: ${str(msg.t("sheet.initial"))}, current: ${str(msg.t("sheet.current"))}, stats: ${arr(stats)}, counters: ${arr(counters)}, inventory-title: ${str(msg.t("sheet.inventory"))}, inventory: ${book.inventoryMax ?? 10}, codewords-title: ${str(msg.t("sheet.codewords"))}, codewords: ${arr(codewords)}, notes-title: ${str(msg.t("sheet.notes"))})`,
  );

  // Sections, in number order.
  out.push("#sections-start()");
  // Every numbered unit whose section is in this output: web-only sections are already gone.
  const units = Object.entries(numbering.numbers).sort((a, b) => a[1] - b[1]);
  const area = geo.height - 2 * geo.margin;
  for (const [key, n] of units) {
    const [id, caller] = key.split("@") as [string, string | undefined];
    const s = sections.get(id);
    // Sections left out of a filtered build keep their numbers, so the printed numbers have gaps.
    if (!s || (caller !== undefined && !sections.has(caller))) continue;
    // Short sections are kept on one page; the threshold comes from the template.
    const keep = keptTogether(s, template);
    // The template places the start marker on the line of the number, so a number left alone at the foot of a page counts as split.
    out.push(`#section(${n}, keep: ${keep}, key: ${str(key)})[\n${sectionBody(s, caller ?? null)}\n#marker(${str(key)}, "end")\n]`);
    const plate = s.directives.plate;
    if (plate) {
      const caption = msg.t("plate.caption", { caption: plate.caption, n });
      out.push(
        `#plate(${str(imagePath(plate.path, plate.src.file))}, caption: ${str(typographic(caption))}, bleed: ${plate.bleed}, area: ${mm(area)}, page-w: ${mm(geo.width + 2 * geo.bleed)}, page-h: ${mm(geo.height + 2 * geo.bleed)}, offset: ${mm(geo.margin + geo.bleed)})`,
      );
    }
  }
  return { typst: out.join("\n\n") + "\n", images };
}

/** Path of the lib.typ of a template (classic by default). */
export function templatePath(name?: string): string {
  return loadTemplate(name).lib;
}

/** Where a section starts and ends on the page, read from the markers of the template. */
export interface Mark {
  key: string;
  startPage: number;
  endPage: number;
  /** Vertical positions in points from the top of the page, when the template records them. */
  startY: number | null;
  endY: number | null;
}

export interface CompileResult {
  typ: string;
  pdf: string;
  /** Unit keys of the sections that start and end on different pages. */
  split: string[];
  marks: Mark[];
}

/** Reads the section markers of a compiled book. */
export function readMarks(bin: string, typ: string, root: string): Mark[] {
  const run = spawnSync(bin, ["query", "--root", root, typ, "metadata"], { encoding: "utf8" });
  if (run.status !== 0) return [];
  const items = JSON.parse(run.stdout) as { value?: { id?: string; edge?: string; page?: number; y?: number } }[];
  const marks = new Map<string, Mark>();
  for (const { value } of items) {
    if (!value?.id || value.page === undefined) continue;
    const m = marks.get(value.id) ?? { key: value.id, startPage: value.page, endPage: value.page, startY: null, endY: null };
    if (value.edge === "start") {
      m.startPage = value.page;
      m.startY = value.y ?? null;
    } else if (value.edge === "end") {
      m.endPage = value.page;
      m.endY = value.y ?? null;
    }
    marks.set(value.id, m);
  }
  return [...marks.values()];
}

/** Reads the section markers of a compiled book and returns the sections split across two pages. */
export function splitSections(bin: string, typ: string, root: string): string[] {
  return readMarks(bin, typ, root)
    .filter((m) => m.startPage !== m.endPage)
    .map((m) => m.key);
}

export function typstBinary(): string {
  return process.env.TURNTO_TYPST ?? "typst";
}

/** Writes the Typst source into `outDir`, copies the template next to it and runs `typst compile`. */
export function compilePdf(source: PdfSource, outDir: string, name: string, root: string, template: TemplateInfo = loadTemplate()): CompileResult {
  const dest = join(outDir, "_turnto");
  mkdirSync(dest, { recursive: true });
  // The whole template folder, so that a template can bring its own files; lib.typ is imported as template.typ.
  cpSync(template.dir, dest, { recursive: true });
  copyFileSync(template.lib, join(dest, "template.typ"));
  const typ = join(outDir, `${name}.typ`);
  const pdf = join(outDir, `${name}.pdf`);
  writeFileSync(typ, source.typst);
  const bin = typstBinary();
  const run = spawnSync(bin, ["compile", "--root", root, typ, pdf], { encoding: "utf8" });
  if (run.error) {
    const missing = (run.error as NodeJS.ErrnoException).code === "ENOENT";
    throw new Error(missing ? `Typst was not found. Install it from https://typst.app (or set TURNTO_TYPST to its path).` : run.error.message);
  }
  if (run.status !== 0) throw new Error(`Typst failed:\n${run.stderr}`);
  const marks = readMarks(bin, typ, root);
  return { typ, pdf, marks, split: marks.filter((m) => m.startPage !== m.endPage).map((m) => m.key) };
}
