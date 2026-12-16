import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, test } from "vitest";
import { declaredPlugins, loadBackend, validateBackend } from "../../src/plugins/loader.js";

const backend = {
  api: 1, name: "sample", blocks: ["sample-test"], schema: { type: "object" },
  typst: "#let sample() = []", parse: String, check: () => ({ blocked: 0, warnings: [] }), html: String,
};

describe("backend validation", () => {
  test("accepts a complete backend", () => expect(validateBackend(backend)).toBe(backend));
  test.each(Object.keys(backend))("rejects missing %s with E017", (key) => {
    expect(() => validateBackend({ ...backend, [key]: undefined })).toThrow("E017");
  });
  test("rejects block names without the prefix, duplicates and a wrong API", () => {
    expect(() => validateBackend({ ...backend, blocks: ["test"] })).toThrow("E017");
    expect(() => validateBackend({ ...backend, blocks: ["sample-a", "sample-a"] })).toThrow("E017");
    expect(() => validateBackend({ ...backend, api: 2 })).toThrow("E017");
  });
});

describe("plugin declaration", () => {
  it("reads the metadata with the rules of the parser: comments and blank lines may come first", () => {
    expect(declaredPlugins("---\nplugins: [a]\n---\n")).toEqual(["a"]);
    expect(declaredPlugins("% a comment\n\n% another\n---\ntitle: T\nplugins: [a]\n---\n# s\n")).toEqual(["a"]);
    expect(declaredPlugins("text\n---\nplugins: [a]\n---\n")).toBeUndefined();
    expect(declaredPlugins("---\nplugins: [a]\n")).toBeUndefined();
  });

  it("rejects no plugin or several before importing anything (E018)", async () => {
    await expect(loadBackend("./missing", "---\nplugins: [a,b]\n---")).rejects.toThrow("E018");
    await expect(loadBackend("./missing", "---\ntitle: T\n---")).rejects.toThrow("E018");
  });
});

/** A folder with a toy backend module and a book that uses it. */
function workspace(opts: { name?: string; blocked?: number; comment?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "turnto-plugin-"));
  writeFileSync(
    join(dir, "toy.mjs"),
    `export default {
  api: 1, name: "toy", blocks: ["toy-roll"], schema: { type: "object", properties: {} }, typst: "#let toy() = []",
  parse(source, entry) { return { entry, sections: (source.match(/^# /gm) || []).length }; },
  check(book) { return { blocked: ${opts.blocked ?? 0}, warnings: ["looked at " + book.sections + " sections"] }; },
  html(book) { return "<!doctype html><p>" + book.sections + " sections</p>"; },
};\n`,
  );
  const book = `${opts.comment ? "% A book for the toy backend.\n\n" : ""}---\nturnto: 0.1\ntitle: Toy\nplugins: [${opts.name ?? "toy"}]\n---\n\n# a\n@start\n-> b\n# b\n@end victory\nEnd.\n`;
  writeFileSync(join(dir, "book.turn"), book);
  return dir;
}

const cli = resolve("src/cli.ts");
// The books live in temporary folders, where Node would not find tsx by name.
const tsx = import.meta.resolve("tsx");
function run(args: string[], cwd: string): { code: number; out: string } {
  try {
    return { code: 0, out: execFileSync(process.execPath, ["--import", tsx, cli, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: err.stdout + err.stderr };
  }
}

describe("turnto --plugin", () => {
  it("checks a book with the backend and prints its report", async () => {
    const dir = workspace({ comment: true });
    const backendLoaded = await loadBackend(join(dir, "toy.mjs"), readFileSync(join(dir, "book.turn"), "utf8"));
    expect(backendLoaded.name).toBe("toy");
    const r = run(["check", "book.turn", "--plugin", "./toy.mjs"], dir);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toEqual({ blocked: 0, warnings: ["looked at 2 sections"] });
  }, 60000);

  it("builds the web version into build.out, with --plugin anywhere and the book from turnto.toml", () => {
    const dir = workspace();
    writeFileSync(join(dir, "turnto.toml"), '[book]\nentry = "book.turn"\n\n[build]\nout = "dist"\n');
    const r = run(["build", "html", "--plugin", "./toy.mjs"], dir);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Wrote dist/book.html (plugin toy)");
    expect(readFileSync(join(dir, "dist/book.html"), "utf8")).toContain("2 sections");
  }, 60000);

  it("writes nothing when the report blocks the build", () => {
    const dir = workspace({ blocked: 1 });
    expect(run(["build", "html", "book.turn", "--plugin", "./toy.mjs"], dir).code).toBe(1);
    expect(existsSync(join(dir, "build/book.html"))).toBe(false);
  }, 60000);

  it("refuses a module whose name the book does not declare (E018)", () => {
    const dir = workspace({ name: "other" });
    const r = run(["check", "book.turn", "--plugin", "./toy.mjs"], dir);
    expect(r.code).toBe(1);
    expect(r.out).toContain("E018: the book declares the plugin 'other', but the module is 'toy'");
  }, 60000);

  it("works only with check and build html, and with no other option", () => {
    const dir = workspace();
    mkdirSync(join(dir, "x"));
    expect(run(["build", "pdf", "book.turn", "--plugin", "./toy.mjs"], dir).out).toContain("a whole-book backend works only with turnto check and turnto build html");
    expect(run(["sim", "book.turn", "--plugin", "./toy.mjs"], dir).out).toContain("a whole-book backend works only with");
    expect(run(["check", "book.turn", "--strict", "--plugin", "./toy.mjs"], dir).out).toContain("a whole-book backend takes no other options");
    expect(run(["check", "book.turn", "--plugin"], dir).out).toContain("--plugin needs the path or package name of a module");
  }, 60000);
});

it("isolates drafts and requires explicit support and declared targets", () => {
  const dir = workspace();
  const file = join(dir, "book.turn");
  const mod = join(dir, "toy.mjs");
  const args = ["build", "html", "book.turn", "--plugin", "./toy.mjs"];
  expect(run([...args, "--draft"], dir).out).toContain("does not support");
  writeFileSync(mod, readFileSync(mod, "utf8").replace("parse(source, entry) {",
    'supportsDraft: true, parse(source, entry, context) { if (context.metadata.title !== "Toy" || context.draftTargets[0] !== "next") throw Error("Bad context");'));
  expect(run([...args, "--draft"], dir).code).toBe(1);
  writeFileSync(file, readFileSync(file, "utf8").replace("title: Toy", "title: Toy\ndraft_targets: [next]"));
  expect(run(args, dir).code).toBe(1);
  expect(run([...args, "--draft"], dir).code).toBe(0);
  expect(existsSync(join(dir, "build/book.draft.html"))).toBe(true);
  expect(existsSync(join(dir, "build/book.html"))).toBe(false);
  expect(run(["check", "book.turn", "--draft"], dir).code).toBe(1);
}, 60000);
