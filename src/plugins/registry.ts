// Loading and checking block plugins (section 9 of the specification).
//
// The code of a plugin is chosen only by whoever runs the compiler: with --plugin on the
// command line (resolved from the working directory) or in the [plugins] table of
// turnto.toml (resolved from the folder of the book). A book only declares the names
// of the plugins it needs, in `plugins: [...]`.

import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { BlockPlugin, LoadedPlugin } from "./contract.js";

/** Block names the core owns: a plugin cannot take them. */
export const RESERVED_BLOCKS = new Set(["duel", "state"]);

const NAME = /^[a-z][a-z0-9-]*$/;

export class PluginError extends Error {
  constructor(
    readonly code: "E006" | "E017" | "E018",
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}

/**
 * Checks that a value is a complete block plugin of API 1.
 * A missing validator contract (parse, reads, writes) is E006, any other missing part E017.
 */
export function validateBlockPlugin(value: unknown, where = "the module"): BlockPlugin {
  const p = value as Partial<BlockPlugin> & Record<string, unknown>;
  if (!p || typeof p !== "object") throw new PluginError("E017", `${where} has no default export`);
  if (p.kind !== "block" || p.api !== 1) throw new PluginError("E017", `${where} is not a block plugin of API 1 (kind: "block", api: 1)`);
  if (typeof p.name !== "string" || !NAME.test(p.name)) throw new PluginError("E017", `${where}: the name must be lowercase letters, digits and hyphens`);
  if (RESERVED_BLOCKS.has(p.name)) throw new PluginError("E017", `${where}: '${p.name}' is a block of the core`);
  const fn = (k: string) => typeof p[k] === "function";
  const contract = ["parse", "reads", "writes"].filter((k) => !fn(k));
  if (contract.length) throw new PluginError("E006", `plugin '${p.name}' has no validator contract: missing ${contract.join(", ")}`);
  const missing = ["start", "actions", "act", "view", "print"].filter((k) => !fn(k));
  for (const k of ["check", "odds", "rules"]) if (p[k] !== undefined && !fn(k)) missing.push(k);
  const schema = p.schema as { params?: unknown; config?: unknown } | undefined;
  const isObject = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObject(schema) || !isObject(schema!.params)) missing.push("schema.params");
  if (schema && schema.config !== undefined && !isObject(schema.config)) missing.push("schema.config");
  if (typeof p.typst !== "string") missing.push("typst");
  const messages = p.messages as Record<string, unknown> | undefined;
  if (!isObject(messages) || !isObject(messages!.en)) missing.push("messages.en");
  if (missing.length) throw new PluginError("E017", `plugin '${p.name}' is incomplete: ${missing.join(", ")}`);
  // Typst names share one file with the template and the other plugins.
  for (const m of (p.typst as string).matchAll(/#let\s+([A-Za-z][\w-]*)/g)) {
    if (!m[1]!.startsWith(`${p.name}-`)) throw new PluginError("E017", `plugin '${p.name}': the Typst function '${m[1]}' must start with '${p.name}-'`);
  }
  return p as BlockPlugin;
}

/** Where to find the module of a plugin: a path or a package name, and the folder it is relative to. */
export interface PluginSource {
  specifier: string;
  base: string;
  /** The plugin name, for modules named in [plugins] of turnto.toml. */
  name?: string;
}

/** The module sources of a build: --plugin values (from the working directory), then [plugins] of turnto.toml (from the book). */
export function pluginSources(cli: string[], toml: Record<string, unknown> | undefined, bookDir: string): PluginSource[] {
  const out: PluginSource[] = cli.map((specifier) => ({ specifier, base: process.cwd() }));
  for (const [name, value] of Object.entries(toml ?? {})) {
    if (typeof value !== "string") throw new PluginError("E018", `turnto.toml: [plugins] ${name} must be the path or package name of a module`);
    out.push({ specifier: value, base: bookDir, name });
  }
  return out;
}

/** Resolves a module like Node's require.resolve, from a folder. */
export function resolveModule(source: PluginSource): string {
  const require = createRequire(join(resolve(source.base), "turnto-plugins.cjs"));
  return require.resolve(source.specifier);
}

/**
 * Imports the default export of each module. A module from turnto.toml is skipped when a
 * --plugin module already gives a block plugin with its name: the command line wins.
 * Block plugins are checked by the caller; anything else is returned as is, for the caller to judge.
 */
export async function importPlugins(sources: PluginSource[]): Promise<{ file: string; value: unknown }[]> {
  const out: { file: string; value: unknown }[] = [];
  const given = new Set<string>();
  for (const source of sources) {
    if (source.name !== undefined && given.has(source.name)) continue;
    let file: string;
    try {
      file = resolveModule(source);
    } catch {
      throw new PluginError("E018", `cannot find the plugin module '${source.specifier}' from ${source.base}`);
    }
    const value = ((await import(pathToFileURL(file).href)) as { default?: unknown }).default;
    const name = isBlockPlugin(value) ? (value as { name?: unknown }).name : undefined;
    if (source.name !== undefined && isBlockPlugin(value) && name !== source.name) {
      throw new PluginError("E018", `turnto.toml: [plugins] ${source.name} names a module of the plugin '${String(name)}'`);
    }
    if (source.name === undefined && typeof name === "string") given.add(name);
    out.push({ file, value });
  }
  return out;
}

/** The block plugins of a build, by name. */
export class PluginRegistry {
  private readonly byName = new Map<string, LoadedPlugin>();

  constructor(plugins: LoadedPlugin[] = []) {
    for (const p of plugins) {
      if (this.byName.has(p.plugin.name)) throw new PluginError("E018", `two modules give the plugin '${p.plugin.name}'`);
      this.byName.set(p.plugin.name, p);
    }
  }

  get(name: string): BlockPlugin | undefined {
    return this.byName.get(name)?.plugin;
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  get names(): string[] {
    return [...this.byName.keys()];
  }

  get loaded(): LoadedPlugin[] {
    return [...this.byName.values()];
  }

  /** Module files, for the web player bundle. */
  get files(): string[] {
    return this.loaded.map((p) => p.file).filter((f): f is string => f !== null);
  }
}

export function isBlockPlugin(value: unknown): boolean {
  return value !== null && typeof value === "object" && (value as { kind?: unknown }).kind === "block";
}
