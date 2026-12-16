#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { relative } from "node:path";
import { formatReport } from "./analysis/simulate.js";
import { buildHtml } from "./build/html.js";
import { buildMapHtml } from "./build/map-html.js";
import { bookMap, layoutMap, toDot, toMermaid } from "./map.js";
import { bookGeometry, buildTypst, compilePdf, keptTogether } from "./build/pdf.js";
import { layoutFile, layoutKey, layoutLoop, measuredCost, readLayout, textArea, writeLayout } from "./build/layout.js";
import { loadTemplate, type TemplateInfo } from "./templates.js";
import { checkBook, loadConfig, lockPath, type Config } from "./check.js";
import type { Book } from "./ir.js";
import type { Numbering } from "./numbering.js";
import { readLock, renameInLock, writeLock } from "./lock.js";
import { adjacentPairs, layoutUnits, numberSections } from "./numbering.js";
import { analyze } from "./analysis/static.js";
import { Diagnostics } from "./diagnostics.js";
import { FILTER_END, filterBook, isFiltered } from "./filter.js";
import { Messages } from "./messages.js";
import { type Diagnostic, formatDiagnostic } from "./diagnostics.js";
import { parseBook } from "./parser/parser.js";
import { seededDice } from "./engine/dice.js";
import { play, streamIO } from "./play.js";
import { parse as parseToml } from "./toml.js";
import { versionLine } from "./version.js";
import { backendContext, useBackend } from "./plugins/loader.js";
import { importPlugins, isBlockPlugin, pluginSources, PluginRegistry, validateBlockPlugin } from "./plugins/registry.js";

const USAGE = `Usage:
  turnto --version
  turnto check [file] [--format json] [--strict]
  every command: --plugin MODULE   load a trusted plugin module (repeatable); see also [plugins] in turnto.toml
  turnto check|build html [file] --plugin BACKEND [--draft]
                                  experimental: a whole-book backend instead of the core
  turnto parse [file]          print the IR as JSON
  turnto sim [file] [--runs N]    simulate games and print the statistics
  turnto build html [file]        build the playable HTML file in build/
  turnto build pdf [file]         build the printable PDF in build/ (needs Typst)
      build options: --demo, --only TAG[,TAG], --exclude TAG[,TAG]
      pdf options:   --template NAME|PATH, --no-layout (keep the shuffled numbers)
  turnto map [file] [--format html|dot|mermaid] [--runs N]
                                  draw the graph of the sections: build/NAME.map.html,
                                  or DOT or Mermaid on the standard output
  turnto lock [file]              lock the current section numbers before printing
  turnto lock rename OLD NEW      rename a section id in the lock file
  turnto play [file] [--seed N]   play the book in the terminal

[file] can be a .turn file or a folder with a turnto.toml. If it is missing, the\nentry of turnto.toml in the current folder is used.`;

function entryFrom(args: string[]): string | null {
  const file = args.find((a, i) => !a.startsWith("--") && !["--seed", "--format", "--runs", "--only", "--exclude", "--template"].includes(args[i - 1] ?? ""));
  // A folder, or no argument at all, means: the entry of the turnto.toml in that folder.
  const dir = file === undefined ? process.cwd() : existsSync(file) && statSync(file).isDirectory() ? file : null;
  if (dir === null) return file ?? null;
  const toml = join(dir, "turnto.toml");
  if (!existsSync(toml)) return null;
  const cfg = parseToml(readFileSync(toml, "utf8"));
  const entry = (cfg.book as Record<string, unknown> | undefined)?.entry;
  return typeof entry === "string" ? join(dir, entry) : null;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...args] = argv;
  // "build html" and "lock rename" take a subcommand before the file.
  const sub = (cmd === "build" || cmd === "lock") && args[0] && !args[0].includes(".") && !args[0].includes("/") ? args[0] : null;
  const rest = sub ? args.slice(sub === "rename" ? 3 : 1) : args;
  if (cmd === "--version" || cmd === "-v" || cmd === "version") {
    console.log(versionLine());
    return 0;
  }
  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(USAGE);
    return cmd ? 0 : 1;
  }
  // --plugin MODULE can be given several times; its values are never the book.
  const pluginArgs: string[] = [];
  const plain: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] !== "--plugin") {
      plain.push(rest[i]!);
      continue;
    }
    const value = rest[i + 1];
    if (!value || value.startsWith("--")) {
      console.error("--plugin needs the path or package name of a module");
      return 1;
    }
    pluginArgs.push(value);
    i++;
  }
  const entry = entryFrom(plain);
  if (!entry) {
    console.error("No source file given, and no turnto.toml with book.entry in this folder.");
    return 1;
  }
  // Plugin modules: from --plugin (relative to the working directory) and [plugins] of turnto.toml (relative to the book).
  let plugins = new PluginRegistry();
  let backendModule: unknown = null;
  try {
    const cfg = loadConfig(dirname(entry));
    const imported = await importPlugins(pluginSources(pluginArgs, cfg.plugins, dirname(resolve(entry))));
    const blocks = imported.filter((m) => isBlockPlugin(m.value));
    const others = imported.filter((m) => !isBlockPlugin(m.value));
    if (others.length) {
      if (others.length > 1 || blocks.length) throw new Error("E018: a whole-book backend must be the only plugin module of a build");
      backendModule = others[0]!.value;
    } else {
      plugins = new PluginRegistry(blocks.map((m) => ({ plugin: validateBlockPlugin(m.value, m.file), file: m.file })));
    }
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
  if (plain.includes("--draft") && backendModule === null) {
    console.error("E020: --draft works only with a whole-book backend given with --plugin");
    return 1;
  }
  if (backendModule !== null) {
    // Experimental: a trusted whole-book backend replaces the core for check and build html.
    try {
      const draft = plain.includes("--draft");
      const others = plain.filter((arg) => arg !== "--draft");
      if (!(cmd === "check" || (cmd === "build" && sub === "html"))) throw new Error("a whole-book backend works only with turnto check and turnto build html");
      if (others.some((a) => a.startsWith("--"))) throw new Error("a whole-book backend takes no other options than --draft");
      if (others.length > 1) throw new Error("a whole-book backend takes one book");
      const source = readFileSync(entry, "utf8");
      const backend = useBackend(backendModule, source);
      const book = backend.parse(source, resolve(entry), backendContext(source, backend, draft));
      const report = backend.check(book);
      console.log(JSON.stringify(report, null, 2));
      if (report.blocked !== 0) return 1;
      if (cmd === "build") {
        const cfg = loadConfig(dirname(entry));
        const output = join(dirname(resolve(entry)), cfg.build?.out ?? "build", basename(entry).replace(/\.turn$/, "") + (draft ? ".draft.html" : ".html"));
        mkdirSync(dirname(output), { recursive: true });
        writeFileSync(output, backend.html(book));
        console.log(`Wrote ${relative(process.cwd(), output)} (plugin ${backend.name})`);
      }
      return 0;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }
  if (cmd === "parse") {
    const { book, diagnostics } = parseBook(entry, (p) => readFileSync(p, "utf8"), plugins);
    if (diagnostics.hasErrors) {
      printText(diagnostics.items, process.stderr);
      return 1;
    }
    console.log(JSON.stringify(book, null, 2));
    return 0;
  }
  if (cmd === "play") {
    const { book, diagnostics } = checkBook(entry, loadConfig(dirname(entry)), undefined, plugins);
    if (diagnostics.hasErrors) {
      printText(diagnostics.items.filter((d) => d.level === "error"), process.stderr);
      return 1;
    }
    const i = rest.indexOf("--seed");
    const seed = i >= 0 ? Number(rest[i + 1]) : Math.floor(Math.random() * 2 ** 31);
    const io = streamIO(process.stdin, process.stdout);
    try {
      await play(book, seededDice(seed), io, plugins.loaded.map((l) => l.plugin));
    } finally {
      io.close();
    }
    console.log(`(seed ${seed})`);
    return 0;
  }
  if (cmd === "build") {
    if (sub !== "html" && sub !== "pdf") {
      console.error(`Unknown build target '${sub ?? ""}': use 'html' or 'pdf'.`);
      return 1;
    }
    const cfg = loadConfig(dirname(entry));
    // --template overrides build.template of turnto.toml for this build.
    const ti = rest.indexOf("--template");
    if (ti >= 0) cfg.build = { ...(cfg.build ?? {}), template: rest[ti + 1] };
    const { book: full, diagnostics } = checkBook(entry, cfg, 0, plugins);
    printText(diagnostics.items.filter((d) => d.level === "error"), process.stderr);
    if (diagnostics.hasErrors) return 1;
    const listArg = (flag: string) => {
      const i = rest.indexOf(flag);
      return i >= 0 && rest[i + 1] ? rest[i + 1]!.split(",") : [];
    };
    const filters = { only: [...listArg("--only"), ...(rest.includes("--demo") ? ["demo"] : [])], exclude: listArg("--exclude") };
    // Numbers come from the full book, so a demo or partial build keeps the numbers of the full one.
    const lock = readLock(lockPath(entry));
    const seed = cfg.build?.seed ?? 1;
    let numbered: ReturnType<typeof bookNumbers>;
    try {
      numbered = bookNumbers(entry, cfg, full, lock, rest.includes("--no-layout"));
    } catch (e) {
      console.error((e as Error).message);
      return 1;
    }
    const template = numbered.template;
    const loop = numbered.laid !== null && sub === "pdf" && !isFiltered(filters);
    // The loop starts from the shuffled numbers; every other build takes the numbers of the last loop.
    let numbering = loop ? numberSections(full, { seed, lock }) : numbered.numbering;
    if (!loop && numbered.laid === false) {
      console.log("Note: no layout for this version of the book yet. Build the PDF first: its layout loop may renumber sections, and every output must use the same numbers.");
    }
    let book = full;
    if (isFiltered(filters)) {
      book = filterBook(full, filters, full.meta.demo?.ending ?? new Messages(full).t("demo.ending"));
      if (book.sections.some((s) => s.id === FILTER_END)) numbering.numbers[FILTER_END] = Math.max(...Object.values(numbering.numbers)) + 1;
      // The filtered build is checked as a book of its own.
      const d = new Diagnostics();
      analyze(book, d, { plugins, template, genericCopies: cfg.validate?.generic_copies ?? 5, minDpi: cfg.validate?.min_dpi ?? 300, lock: null, readBinary: (p) => (existsSync(p) ? new Uint8Array(readFileSync(p)) : null) });
      const errors = d.items.filter((x) => x.level === "error");
      printText(errors, process.stderr);
      if (errors.length) {
        console.error("The filtered build has errors.");
        return 1;
      }
    }
    const root = dirname(resolve(entry));
    const out = join(root, cfg.build?.out ?? "build");
    mkdirSync(out, { recursive: true });
    const suffix = rest.includes("--demo") ? "-demo" : isFiltered(filters) ? "-partial" : "";
    const name = basename(entry).replace(/\.turn$/, "") + suffix;
    if (sub === "pdf") {
      try {
        const compile = (numbers: Record<string, number>) => compilePdf(buildTypst(book, { ...numbering, numbers }, { root, template, plugins }), out, name, root, template);
        const units = layoutUnits(book, numbering, lock);
        let marks;
        let tall = new Set<number>();
        if (loop) {
          const result = layoutLoop({
            units,
            numbering,
            area: textArea(bookGeometry(book, template)),
            keep: (u) => keptTogether(u.section, template),
            compile: (numbers) => compile(numbers).marks,
            iterations: cfg.build?.layout_iterations ?? 4,
            seed,
          });
          numbering = result.numbering;
          marks = result.marks;
          const { before, after, compilations } = result.report;
          tall = new Set(result.report.tall.map((k) => numbering.numbers[k] ?? 0));
          if (before.split !== after.split || before.visible !== after.visible) {
            console.log(`Layout: split sections ${before.split} -> ${after.split}, targets visible on the same spread ${before.visible} -> ${after.visible} (${compilations} compilations)`);
          }
          writeLayout(numbered.path, numbered.key, numbering.numbers, template.name);
        } else {
          marks = compile(numbering.numbers).marks;
        }
        const split = marks.filter((m) => m.startPage !== m.endPage).map((m) => numbering.numbers[m.key] ?? 0);
        if (split.length) {
          const long = split.filter((n) => tall.has(n)).length;
          console.log(`I202  ${split.length} sections are split across two pages: ${split.sort((a, b) => a - b).join(", ")}${long ? ` (${long} of them longer than a page)` : ""}`);
        }
        const visible = measuredCost(units, marks).visible;
        if (visible) console.log(`I203  ${visible} choices have their target on the same spread`);
        console.log(`Wrote ${relative(process.cwd(), join(out, name + ".pdf"))} (${numbering.printed} numbered sections, template ${template.name})`);
      } catch (e) {
        console.error((e as Error).message);
        return 1;
      }
    } else {
      const player = (cfg.player ?? {}) as { unavailable_choices?: "hidden" | "disabled"; dice?: "auto" | "manual"; undo?: "debug" | "always" };
      const html = buildHtml(book, numbering, { unavailableChoices: player.unavailable_choices, dice: player.dice, undo: player.undo, plugins });
      writeFileSync(join(out, `${name}.html`), html);
      console.log(`Wrote ${relative(process.cwd(), join(out, name + ".html"))} (${Math.round(html.length / 1024)} KB, ${numbering.printed} numbered sections)`);
    }
    writeFileSync(join(out, `${name}.numbers.json`), JSON.stringify(numbering.numbers, null, 2) + "\n");
    if (numbering.adjacent.length) console.log(`I201  ${numbering.adjacent.length} references between adjacent numbers could not be avoided`);
    return 0;
  }
  if (cmd === "lock") {
    const path = lockPath(entry);
    if (sub === "rename") {
      const [from, to] = [args[1], args[2]];
      if (!from || !to) {
        console.error("Usage: turnto lock rename OLD NEW [file]");
        return 1;
      }
      const n = renameInLock(path, from, to);
      console.log(`Renamed ${n} entries in ${relative(process.cwd(), path)}`);
      return 0;
    }
    const cfg = loadConfig(dirname(entry));
    const { book, diagnostics } = checkBook(entry, cfg, 0, plugins);
    printText(diagnostics.items.filter((d) => d.level === "error"), process.stderr);
    if (diagnostics.hasErrors) return 1;
    let numbered: ReturnType<typeof bookNumbers>;
    try {
      numbered = bookNumbers(entry, cfg, book, readLock(path));
    } catch (e) {
      console.error((e as Error).message);
      return 1;
    }
    const { numbering, laid } = numbered;
    if (laid === false) console.log("Note: no layout for this version of the book yet. Build the PDF first, so that the lock keeps the numbers of the printed book.");
    writeLock(path, numbering);
    console.log(`Locked ${Object.keys(numbering.numbers).length} numbers in ${relative(process.cwd(), path)}`);
    return 0;
  }
  if (cmd === "map") {
    const cfg = loadConfig(dirname(entry));
    const fi = rest.indexOf("--format");
    const format = fi >= 0 ? rest[fi + 1] : "html";
    if (format !== "html" && format !== "dot" && format !== "mermaid") {
      console.error(`Unknown map format '${format ?? ""}': use html, dot or mermaid.`);
      return 1;
    }
    const ri = rest.indexOf("--runs");
    // The HTML map shows how often the simulated games entered each section; text formats need no simulation.
    const runs = ri >= 0 ? Number(rest[ri + 1]) : format === "html" ? undefined : 0;
    const { book, diagnostics, sim } = checkBook(entry, cfg, runs, plugins);
    const errors = diagnostics.items.filter((d) => d.level === "error");
    printText(errors, process.stderr);
    if (errors.length) return 1;
    // The map shows the numbers of the printed book: those of the last layout loop, when there is one.
    let numbering: Numbering;
    try {
      numbering = bookNumbers(entry, cfg, book, readLock(lockPath(entry))).numbering;
    } catch (e) {
      console.error((e as Error).message);
      return 1;
    }
    const map = bookMap(book, numbering, diagnostics.items, sim);
    if (format === "dot") {
      process.stdout.write(toDot(map));
      return 0;
    }
    if (format === "mermaid") {
      process.stdout.write(toMermaid(map));
      return 0;
    }
    const out = join(dirname(resolve(entry)), cfg.build?.out ?? "build");
    mkdirSync(out, { recursive: true });
    const file = join(out, `${basename(entry).replace(/\.turn$/, "")}.map.html`);
    writeFileSync(file, buildMapHtml(map, layoutMap(map)));
    console.log(`Wrote ${relative(process.cwd(), file)} (${map.nodes.length} sections, ${map.edges.length} links)`);
    return 0;
  }
  if (cmd === "sim") {
    const i = rest.indexOf("--runs");
    const cfg = loadConfig(dirname(entry));
    const runs = i >= 0 ? Number(rest[i + 1]) : (cfg.validate?.sim_runs ?? 10000);
    const { book, diagnostics, sim } = checkBook(entry, cfg, runs, plugins);
    printText(diagnostics.items, process.stdout);
    if (sim) console.log(formatReport(sim, book));
    return diagnostics.hasErrors ? 1 : 0;
  }
  if (cmd === "check") {
    const { book, diagnostics, sim } = checkBook(entry, loadConfig(dirname(entry)), undefined, plugins);
    if (rest.includes("--format") && rest[rest.indexOf("--format") + 1] === "json") {
      console.log(JSON.stringify(diagnostics.items, null, 2));
    } else {
      printText(diagnostics.items, process.stdout);
      const errors = diagnostics.items.filter((d) => d.level === "error").length;
      const warnings = diagnostics.items.filter((d) => d.level === "warning").length;
      if (sim) console.log(formatReport(sim, book));
      console.log(`${book.sections.length} sections, ${errors} errors, ${warnings} warnings`);
    }
    if (diagnostics.hasErrors) return 1;
    if (rest.includes("--strict") && diagnostics.items.some((d) => d.level === "warning")) return 2;
    return 0;
  }
  console.error(`Unknown command '${cmd}'.\n\n${USAGE}`);
  return 1;
}

/**
 * The numbers of a book: the shuffled numbering, replaced by the numbers of the last layout loop
 * (build/NAME.layout.json) when that loop ran on this same book, seed and lock, with any template.
 * `laid` is null when the layout loop does not apply (shuffle: none, or layout = false).
 */
function bookNumbers(entry: string, cfg: Config, full: Book, lock: Record<string, number> | undefined, noLayout = false): { numbering: Numbering; laid: boolean | null; key: string; path: string; template: TemplateInfo } {
  const seed = cfg.build?.seed ?? 1;
  const template = loadTemplate(cfg.build?.template, dirname(entry));
  const numbering = numberSections(full, { seed, lock });
  const key = layoutKey(full, seed, lock);
  const out = join(dirname(resolve(entry)), cfg.build?.out ?? "build");
  const path = layoutFile(out, basename(entry).replace(/\.turn$/, ""));
  if (full.meta.shuffle === "none" || cfg.build?.layout === false || noLayout) return { numbering, laid: null, key, path, template };
  const laid = readLayout(path, key);
  if (!laid) return { numbering, laid: false, key, path, template };
  const numbers = { ...numbering.numbers, ...laid };
  return { numbering: { ...numbering, numbers, adjacent: adjacentPairs(layoutUnits(full, numbering, lock), numbers) }, laid: true, key, path, template };
}

function printText(items: Diagnostic[], out: NodeJS.WriteStream): void {
  const sorted = [...items].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col);
  for (const d of sorted) out.write(formatDiagnostic({ ...d, file: relative(process.cwd(), d.file) || d.file }) + "\n");
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
