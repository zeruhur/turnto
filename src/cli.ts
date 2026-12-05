#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkBook } from "./check.js";
import { type Diagnostic, formatDiagnostic } from "./diagnostics.js";
import { parseBook } from "./parser/parser.js";
import { parse as parseToml } from "./toml.js";

const USAGE = `Usage:
  turnto check [file] [--format json] [--strict]
  turnto parse [file]          print the IR as JSON

If no file is given, the entry of turnto.toml in the current folder is used.`;

function entryFrom(args: string[]): string | null {
  const file = args.find((a) => !a.startsWith("--"));
  if (file) return file;
  const toml = join(process.cwd(), "turnto.toml");
  if (!existsSync(toml)) return null;
  const cfg = parseToml(readFileSync(toml, "utf8"));
  const entry = (cfg.book as Record<string, unknown> | undefined)?.entry;
  return typeof entry === "string" ? entry : null;
}

function main(argv: string[]): number {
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
  if (cmd === "check") {
    const { book, diagnostics } = checkBook(entry);
    if (rest.includes("--format") && rest[rest.indexOf("--format") + 1] === "json") {
      console.log(JSON.stringify(diagnostics.items, null, 2));
    } else {
      printText(diagnostics.items, process.stdout);
      const errors = diagnostics.items.filter((d) => d.level === "error").length;
      const warnings = diagnostics.items.filter((d) => d.level === "warning").length;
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
  for (const d of sorted) out.write(formatDiagnostic(d) + "\n");
}

process.exitCode = main(process.argv.slice(2));
