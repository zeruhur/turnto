#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { relative } from "node:path";
import { formatReport } from "./analysis/simulate.js";
import { checkBook, loadConfig } from "./check.js";
import { type Diagnostic, formatDiagnostic } from "./diagnostics.js";
import { parseBook } from "./parser/parser.js";
import { seededDice } from "./engine/dice.js";
import { play, streamIO } from "./play.js";
import { parse as parseToml } from "./toml.js";

const USAGE = `Usage:
  turnto check [file] [--format json] [--strict]
  turnto parse [file]          print the IR as JSON
  turnto sim [file] [--runs N]    simulate games and print the statistics
  turnto play [file] [--seed N]   play the book in the terminal

[file] can be a .turn file or a folder with a turnto.toml. If it is missing, the\nentry of turnto.toml in the current folder is used.`;

function entryFrom(args: string[]): string | null {
  const file = args.find((a, i) => !a.startsWith("--") && !["--seed", "--format", "--runs"].includes(args[i - 1] ?? ""));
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
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(USAGE);
    return cmd ? 0 : 1;
  }
  const entry = entryFrom(rest);
  if (!entry) {
    console.error("No source file given, and no turnto.toml with book.entry in this folder.");
    return 1;
  }
  if (cmd === "parse") {
    const { book, diagnostics } = parseBook(entry, (p) => readFileSync(p, "utf8"));
    if (diagnostics.hasErrors) {
      printText(diagnostics.items, process.stderr);
      return 1;
    }
    console.log(JSON.stringify(book, null, 2));
    return 0;
  }
  if (cmd === "play") {
    const { book, diagnostics } = checkBook(entry);
    if (diagnostics.hasErrors) {
      printText(diagnostics.items.filter((d) => d.level === "error"), process.stderr);
      return 1;
    }
    const i = rest.indexOf("--seed");
    const seed = i >= 0 ? Number(rest[i + 1]) : Math.floor(Math.random() * 2 ** 31);
    const io = streamIO(process.stdin, process.stdout);
    try {
      await play(book, seededDice(seed), io);
    } finally {
      io.close();
    }
    console.log(`(seed ${seed})`);
    return 0;
  }
  if (cmd === "sim") {
    const i = rest.indexOf("--runs");
    const cfg = loadConfig(dirname(entry));
    const runs = i >= 0 ? Number(rest[i + 1]) : (cfg.validate?.sim_runs ?? 10000);
    const { book, diagnostics, sim } = checkBook(entry, cfg, runs);
    printText(diagnostics.items, process.stdout);
    if (sim) console.log(formatReport(sim, book));
    return diagnostics.hasErrors ? 1 : 0;
  }
  if (cmd === "check") {
    const { book, diagnostics, sim } = checkBook(entry);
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

function printText(items: Diagnostic[], out: NodeJS.WriteStream): void {
  const sorted = [...items].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col);
  for (const d of sorted) out.write(formatDiagnostic({ ...d, file: relative(process.cwd(), d.file) || d.file }) + "\n");
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
