import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type SimReport, simulate } from "./analysis/simulate.js";
import { type AnalysisOptions, DEFAULT_OPTIONS, analyze } from "./analysis/static.js";
import { parseBook, type ParseResult } from "./parser/parser.js";
import { parse as parseToml } from "./toml.js";
import { loadTemplate, type TemplateInfo } from "./templates.js";
import { PluginRegistry } from "./plugins/registry.js";

export interface Config {
  book?: { entry?: string };
  build?: { seed?: number; out?: string; template?: string; layout?: boolean; layout_iterations?: number };
  /** Plugin name = module path (relative to the book) or package name. */
  plugins?: Record<string, unknown>;
  player?: { unavailable_choices?: string; dice?: string; undo?: string };
  validate?: { generic_copies?: number; min_dpi?: number; sim_runs?: number; check_runs?: number };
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

export interface CheckResult extends ParseResult {
  /** Statistics of the simulations, when they ran (no errors, and runs > 0). */
  sim: SimReport | null;
}

/**
 * Parses, analyses and simulates a book from disk.
 * `runs` overrides the number of simulated games; by default `validate.check_runs` (1500).
 */
/** `plugins` holds the block plugins of the build (see loadPlugins); without it, a book with plugin blocks fails with E018. */
export function checkBook(entry: string, config: Config = loadConfig(dirname(entry)), runs?: number, plugins: PluginRegistry = new PluginRegistry()): CheckResult {
  const parsed = parseBook(entry, (p) => readFileSync(p, "utf8"), plugins);
  const result: CheckResult = { ...parsed, sim: null };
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
  let template: TemplateInfo | undefined;
  try {
    template = loadTemplate(config.build?.template, dirname(entry));
  } catch (e) {
    result.diagnostics.add("E015", `turnto.toml: ${(e as Error).message}`, { file: join(dirname(entry), "turnto.toml"), line: 1 });
  }
  analyze(result.book, result.diagnostics, {
    plugins,
    template,
    genericCopies: config.validate?.generic_copies ?? DEFAULT_OPTIONS.genericCopies,
    minDpi: config.validate?.min_dpi ?? DEFAULT_OPTIONS.minDpi,
    lock,
    readBinary: (p) => (existsSync(p) ? new Uint8Array(readFileSync(p)) : null),
  });
  const n = runs ?? config.validate?.check_runs ?? 1500;
  if (n > 0 && !result.diagnostics.hasErrors) {
    result.sim = simulate(result.book, result.diagnostics, { runs: n, seed: config.build?.seed ?? 1, plugins: plugins.loaded.map((l) => l.plugin) });
  }
  return result;
}
