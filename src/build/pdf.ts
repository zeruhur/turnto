// turnto build pdf: writes a Typst source for the book and compiles it with the Typst CLI.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CLASSIC_MARGIN_MM, pageGeometry } from "../analysis/page.js";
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
}

export interface PdfSource {
  typst: string;
  /** Pairs of (absolute image path, root-relative path) used by the book. */
  images: string[];
}

/** Generates the Typst source of the printed book. */
export function buildTypst(fullBook: Book, numbering: Numbering, options: PdfOptions): PdfSource {
  const book = forOutput(fullBook, "pdf");
  const msg = new Messages(book);
  const sections = new Map(book.sections.map((s) => [s.id, s]));
  const geo = pageGeometry(book.meta.page) ?? { width: 148, height: 210, bleed: 3, column: 118 };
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
      case "duel": {
        const cfg = book.meta.duel!;
        const headers = `(${[msg.t("ui.enemy"), msg.label(cfg.attack), msg.label(cfg.health)].map(str).join(", ")},)`;
        const enemies = e.enemies.map((x) => `(${str(x.name)}, ${x.stats[cfg.attack] ?? 0}, ${x.stats[cfg.health] ?? 0})`).join(", ");
        const sentences = [msg.t("duel.win", { n: n(e.win) })];
        if (e.flee) sentences.push(msg.t("duel.flee", { rounds: e.flee.after, cost: cfg.flee_cost, HEALTH: msg.label(cfg.health), n: n(e.flee.target) }));
        return [`#duel(headers: ${headers}, enemies: (${enemies},))[${sentences.map((x) => text(x)).join(" ")}]`];
      }
    }
  };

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
  out.push(`#import "_turnto/classic.typ": *`);
  out.push(
    `#show: book.with(title: ${str(book.meta.title)}, author: ${str(book.meta.author ?? "")}, lang: ${str(book.meta.lang)}, width: ${mm(geo.width)}, height: ${mm(geo.height)}, bleed: ${mm(geo.bleed)}, margin: ${mm(CLASSIC_MARGIN_MM)})`,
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
  const cfg = book.meta.duel;
  if (cfg && book.sections.some((s) => s.exit?.type === "duel")) {
    ruleBlocks.push(`#strong[${text(msg.t("duel.title"))}]\n\n` + text(msg.t("duel.intro") + " " + msg.t("duel.round", { ATTACK: msg.label(cfg.attack), HEALTH: msg.label(cfg.health), damage: cfg.damage })));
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
  const area = geo.height - 2 * CLASSIC_MARGIN_MM;
  for (const [key, n] of units) {
    const [id, caller] = key.split("@") as [string, string | undefined];
    const s = sections.get(id);
    // Sections left out of a filtered build keep their numbers, so the printed numbers have gaps.
    if (!s || (caller !== undefined && !sections.has(caller))) continue;
    // Short sections are kept on one page; the threshold is about a third of an A5 page of text.
    const length = JSON.stringify(s.body).length;
    const keep = s.directives.keepTogether || length < 1400;
    out.push(`#section(${n}, keep: ${keep})[\n#marker(${str(key)}, "start")\n${sectionBody(s, caller ?? null)}\n#marker(${str(key)}, "end")\n]`);
    const plate = s.directives.plate;
    if (plate) {
      const caption = msg.t("plate.caption", { caption: plate.caption, n });
      out.push(
        `#plate(${str(imagePath(plate.path, plate.src.file))}, caption: ${str(typographic(caption))}, bleed: ${plate.bleed}, area: ${mm(area)}, page-w: ${mm(geo.width + 2 * geo.bleed)}, page-h: ${mm(geo.height + 2 * geo.bleed)}, offset: ${mm(CLASSIC_MARGIN_MM + geo.bleed)})`,
      );
    }
  }
  return { typst: out.join("\n\n") + "\n", images };
}

/** Path of the classic template, from the sources or from dist. */
export function templatePath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const path = resolve(here, "../../templates/classic/lib.typ");
  if (!existsSync(path)) throw new Error(`template not found at ${path}`);
  return path;
}

export interface CompileResult {
  typ: string;
  pdf: string;
  /** Unit keys of the sections that start and end on different pages. */
  split: string[];
}

/** Reads the section markers of a compiled book and returns the sections split across two pages. */
export function splitSections(bin: string, typ: string, root: string): string[] {
  const run = spawnSync(bin, ["query", "--root", root, typ, "metadata"], { encoding: "utf8" });
  if (run.status !== 0) return [];
  const items = JSON.parse(run.stdout) as { value?: { id?: string; edge?: string; page?: number } }[];
  const start = new Map<string, number>();
  const split: string[] = [];
  for (const { value } of items) {
    if (!value?.id || value.page === undefined) continue;
    if (value.edge === "start") start.set(value.id, value.page);
    else if (value.edge === "end" && start.get(value.id) !== value.page) split.push(value.id);
  }
  return split;
}

/** Writes the Typst source into `outDir`, copies the template next to it and runs `typst compile`. */
export function compilePdf(source: PdfSource, outDir: string, name: string, root: string): CompileResult {
  mkdirSync(join(outDir, "_turnto"), { recursive: true });
  copyFileSync(templatePath(), join(outDir, "_turnto", "classic.typ"));
  const typ = join(outDir, `${name}.typ`);
  const pdf = join(outDir, `${name}.pdf`);
  writeFileSync(typ, source.typst);
  const bin = process.env.TURNTO_TYPST ?? "typst";
  const run = spawnSync(bin, ["compile", "--root", root, typ, pdf], { encoding: "utf8" });
  if (run.error) {
    const missing = (run.error as NodeJS.ErrnoException).code === "ENOENT";
    throw new Error(missing ? `Typst was not found. Install it from https://typst.app (or set TURNTO_TYPST to its path).` : run.error.message);
  }
  if (run.status !== 0) throw new Error(`Typst failed:\n${run.stderr}`);
  return { typ, pdf, split: splitSections(bin, typ, root) };
}
