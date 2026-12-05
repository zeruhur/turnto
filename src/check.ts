import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type AnalysisOptions, DEFAULT_OPTIONS, analyze } from "./analysis/static.js";
import { parseBook, type ParseResult } from "./parser/parser.js";
import { parse as parseToml } from "./toml.js";

export interface Config {
  book?: { entry?: string };
  validate?: { generic_copies?: number; min_dpi?: number; sim_runs?: number };
  [key: string]: unknown;
}

/** Path of the number lock file for an entry file: book.turn -> book.numbers.lock. */
export function lockPath(entry: string): string {
  return join(dirname(entry), basename(entry).replace(/\.turn$/, "") + ".numbers.lock");
}

/** Reads turnto.toml from the folder of the entry file, if there is one. */
export function loadConfig(dir: string): Config {
  const path = join(dir, "turnto.toml");
  return existsSync(path) ? (parseToml(readFileSync(path, "utf8")) as Config) : {};
}

/** Parses and analyses a book from disk. */
export function checkBook(entry: string, config: Config = loadConfig(dirname(entry))): ParseResult {
  const result = parseBook(entry, (p) => readFileSync(p, "utf8"));
  // A syntax error leaves the IR incomplete, so the analysis would only add noise.
  if (result.diagnostics.items.some((d) => d.code === "E000")) return result;

  const lockFile = lockPath(entry);
  let lock: AnalysisOptions["lock"] = null;
  if (existsSync(lockFile)) {
    try {
      lock = { path: lockFile, numbers: JSON.parse(readFileSync(lockFile, "utf8")) };
    } catch {
      result.diagnostics.add("E007", "the number lock file is not valid JSON", { file: lockFile, line: 1 });
    }
  }
  analyze(result.book, result.diagnostics, {
    genericCopies: config.validate?.generic_copies ?? DEFAULT_OPTIONS.genericCopies,
    minDpi: config.validate?.min_dpi ?? DEFAULT_OPTIONS.minDpi,
    lock,
    readBinary: (p) => (existsSync(p) ? new Uint8Array(readFileSync(p)) : null),
  });
  return result;
}
