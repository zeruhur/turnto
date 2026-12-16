// Block plugins (specification, section 9): the contract, loading, and every tool that uses them.

import { execFileSync } from "node:child_process";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdtempSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, test } from "vitest";
import chase from "../../examples/plugins/chase/chase.mjs";
import {
  Diagnostics, Game, PluginRegistry, analyze, bookMap, buildHtml, buildTypst, numberSections, parseBook,
  pluginSources, recordedDice, simulate, toDot, validateBlockPlugin, DEFAULT_OPTIONS,
} from "../../src/index.js";
import type { BlockPlugin } from "../../src/index.js";

const registry = () => new PluginRegistry([{ plugin: chase as BlockPlugin, file: resolve("examples/plugins/chase/chase.mjs") }]);
const HOUNDS = readFileSync("examples/plugins/chase/hounds.turn", "utf8");

function parse(text: string, plugins = registry()) {
  return parseBook("book.turn", () => text, plugins);
}

function check(text: string, plugins = registry()) {
  const r = parse(text, plugins);
  analyze(r.book, r.diagnostics, { ...DEFAULT_OPTIONS, plugins });
  return r;
}

const codes = (r: { diagnostics: Diagnostics }) => r.diagnostics.items.map((d) => d.code);

describe("the block plugin contract", () => {
  test("accepts the chase example", () => expect(validateBlockPlugin(chase)).toBe(chase));

  test.each(["parse", "reads", "writes"])("a module without %s breaks the validator contract (E006)", (key) => {
    expect(() => validateBlockPlugin({ ...chase, [key]: undefined })).toThrow("E006");
  });

  test.each(["schema", "start", "actions", "act", "view", "typst", "print", "messages"])("a module without %s is incomplete (E017)", (key) => {
    expect(() => validateBlockPlugin({ ...chase, [key]: undefined })).toThrow("E017");
  });

  test("Typst functions must start with the plugin name (E017)", () => {
    expect(() => validateBlockPlugin({ ...chase, typst: "#let track() = []" })).toThrow("E017");
  });

  test("a plugin cannot take a reserved name, and two modules cannot share a name (E017, E018)", () => {
    expect(() => validateBlockPlugin({ ...chase, name: "duel" })).toThrow();
    expect(() => new PluginRegistry([{ plugin: chase as BlockPlugin, file: "a.mjs" }, { plugin: chase as BlockPlugin, file: "b.mjs" }])).toThrow("E018");
  });
});

describe("loading", () => {
  it("takes --plugin from the working folder and turnto.toml from the book's folder", () => {
    const sources = pluginSources(["./a.mjs"], { chase: "./chase.mjs" }, "/books/hounds");
    expect(sources).toEqual([{ specifier: "./a.mjs", base: process.cwd() }, { specifier: "./chase.mjs", base: "/books/hounds", name: "chase" }]);
  });
});

describe("parsing", () => {
  it("reads chase blocks into plugin exits, with the targets by key", () => {
    const r = parse(HOUNDS);
    expect(codes(r)).toEqual([]);
    const road = r.book.sections.find((s) => s.id === "road")!;
    expect(road.exit).toMatchObject({
      type: "plugin",
      plugin: "chase",
      params: { pursuer: "The hounds", speed: 8, lead: 1, escape: 3, canHide: true },
      exits: [{ key: "escape", target: "river" }, { key: "caught", target: "taken" }, { key: "hide", target: "barn" }],
    });
    expect(r.book.meta.pluginSettings).toEqual({ chase: { speed: "AGILITY", stamina: "STAMINA" } });
  });

  it("gives an IR that the JSON Schema of the IR accepts", () => {
    const ajv = new Ajv2020.default({ allErrors: true, strict: false });
    const validate = ajv.compile(JSON.parse(readFileSync("schema/ir-0.1.schema.json", "utf8")));
    const ok = validate(JSON.parse(JSON.stringify(parse(HOUNDS).book)));
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it("says what is missing: a block nobody declared (E000), a declared plugin with no module (E018)", () => {
    const undeclared = HOUNDS.replace("plugins: [chase]\n", "").replace(/^chase: .*\n/m, "");
    expect(codes(parse(undeclared, new PluginRegistry()))).toContain("E000");
    expect(codes(parse(undeclared))).toContain("E018");
    expect(codes(parse(HOUNDS, new PluginRegistry()))).toContain("E018");
  });

  it("reports the plugin's own syntax errors at the right line", () => {
    const r = parse(HOUNDS.replace("lead    2", "lead    two"));
    const d = r.diagnostics.items.find((x) => x.code === "E000")!;
    expect(d.message).toMatch(/chase/);
    expect(HOUNDS.split("\n")[d.line - 1]).toMatch(/^lead/);
  });
});

describe("checks", () => {
  it("passes the example with no errors or warnings", () => {
    expect(codes(check(HOUNDS))).toEqual([]);
  });

  it("checks the settings and the parameters against the schemas (E019)", () => {
    expect(codes(check(HOUNDS.replace(/^chase: .*\n/m, "")))).toContain("E019");
    expect(codes(check(HOUNDS.replace("chase: { speed: AGILITY", "chase: { pace: AGILITY, speed: AGILITY")))).toContain("E019");
  });

  it("reports the plugin's own checks as E019 and W118", () => {
    expect(codes(check(HOUNDS.replace("lead    2", "lead    5")))).toContain("E019");
    expect(codes(check(HOUNDS.replace("rule      STAMINA <= 0 -> exhausted\n", "")))).toContain("W118");
  });

  it("finds ids the block reads or writes that the state does not declare (E003)", () => {
    expect(codes(check(HOUNDS.replace("speed: AGILITY", "speed: SPEED")))).toContain("E003");
  });
});

describe("the engine", () => {
  it("runs a chase with the plugin's actions and takes the exit by key", () => {
    const { book } = parse(HOUNDS);
    // Starting stats (1d6+6, 2d6+12), then a round on the road: 6+6+AGILITY against 1+1+8.
    const g = new Game(book, recordedDice([3, 4, 4, 6, 6, 1, 1]), { plugins: [chase as BlockPlugin] });
    g.start();
    g.choose(g.choices().find((c) => c.target === "road")!.index);
    expect(g.pending).toBe("block");
    expect(g.blockActions().map((a) => a.id)).toEqual(["run"]);
    expect(g.blockView().table?.rows).toEqual([["The hounds", "8", "1 / 3"]]);
    const events = g.blockAct("run");
    expect(events).toContainEqual(expect.objectContaining({ type: "block", plugin: "chase" }));
    expect(g.state.block?.run).toEqual({ lead: 2, round: 1 });
    expect(g.blockActions().map((a) => a.id)).toEqual(["run", "hide"]);
    g.blockAct("hide");
    expect(g.state.section).toBe("barn");
  });

  it("applies the plugin's changes through the global rules", () => {
    const text = HOUNDS.replace("2d6+12", "1");
    const { book } = parse(text);
    // A tie on the road: 6+1+AGILITY(7) against 3+3+8 costs a point of STAMINA, and the rule ends the game.
    const g = new Game(book, recordedDice([1, 6, 1, 3, 3]), { plugins: [chase as BlockPlugin] });
    g.start();
    g.choose(g.choices().find((c) => c.target === "road")!.index);
    g.blockAct("run");
    expect(g.state.section).toBe("exhausted");
  });

  it("runs a duel through the built-in duel block", () => {
    const { book } = parseBook("tests/books/salt-road/salt-road.turn", (p) => readFileSync(p, "utf8"));
    const g = new Game(book, recordedDice(Array(200).fill(6)), { chosen: ["rope", "sword"] });
    g.start();
    expect(g.state.block).toBeNull();
  });
});

describe("simulation", () => {
  it("plays chases with every policy and reports the exact odds of each exit", () => {
    const { book, diagnostics } = parse(HOUNDS);
    const r = simulate(book, diagnostics, { runs: 300, seed: 1, plugins: [chase as BlockPlugin] });
    expect(r.policies.every((p) => p.endings.stuck === 0)).toBe(true);
    const road = r.blocks.find((b) => b.section === "road")!;
    expect(Object.keys(road.odds)).toEqual(["escape", "caught"]);
    expect(road.odds.escape!.average + road.odds.caught!.average).toBeCloseTo(1);
  });
});

describe("outputs", () => {
  const { book } = parse(HOUNDS);
  const numbering = numberSections(book, { seed: 1, lock: null });

  it("prints the block with the plugin's Typst and the reader's rules", () => {
    const src = buildTypst(book, numbering, { root: ".", plugins: registry() }).typst;
    expect(src).toContain("#let chase-track(");
    expect(src).toContain("#chase-track(1, 3,");
    expect(src).toContain("Chase");
  });

  it("bundles the plugin into the web page", () => {
    const html = buildHtml(book, numbering, { plugins: registry() });
    expect(html).toContain("TURNTO_PLUGINS");
    expect(html).toContain("chase-track");
  });

  it("draws the block's exits on the map", () => {
    const dot = toDot(bookMap(book, numbering, [], null));
    expect(dot).toMatch(/road.*->.*barn/s);
  });
});

describe("the command line", () => {
  const cli = resolve("src/cli.ts");
  const tsx = resolve("node_modules/tsx/dist/esm/index.mjs");
  const run = (args: string[], cwd: string) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, ["--import", tsx, cli, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
    } catch (e) {
      const err = e as { status: number; stdout: string; stderr: string };
      return { code: err.status, out: err.stdout + err.stderr };
    }
  };
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), "turnto-blocks-"));
    cpSync("examples/plugins/chase", dir, { recursive: true });
    return dir;
  };

  it("loads the module named in turnto.toml", () => {
    const r = run(["check", "hounds.turn"], folder());
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/BLOCK road \(chase\): escape/);
  });

  it("loads the module given with --plugin", () => {
    const dir = folder();
    writeFileSync(join(dir, "turnto.toml"), "");
    expect(run(["check", "hounds.turn"], dir).out).toContain("E018");
    expect(run(["check", "hounds.turn", "--plugin", "./chase.mjs"], dir).code).toBe(0);
  });

  it("lets --plugin replace the module of turnto.toml, and checks the names in turnto.toml", () => {
    const dir = folder();
    writeFileSync(join(dir, "other.mjs"), readFileSync(join(dir, "chase.mjs"), "utf8"));
    expect(run(["check", "hounds.turn", "--plugin", "./other.mjs"], dir).code).toBe(0);
    writeFileSync(join(dir, "turnto.toml"), '[plugins]\nrun = "./chase.mjs"\n');
    expect(run(["check", "hounds.turn"], dir).out).toContain("E018");
  });

  it("never loads code because the book asks for it", () => {
    const dir = folder();
    writeFileSync(join(dir, "turnto.toml"), "");
    writeFileSync(join(dir, "hounds.turn"), HOUNDS.replace("plugins: [chase]", "plugins: [./chase.mjs]"));
    expect(run(["check", "hounds.turn"], dir).code).not.toBe(0);
  });
});
