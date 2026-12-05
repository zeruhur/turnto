import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { checkBook } from "../../src/index.js";
import { parseFile } from "./helpers.js";

const schema = JSON.parse(readFileSync("schema/ir-0.1.schema.json", "utf8"));
const ajv = new Ajv2020.default({ allErrors: true });
const validate = ajv.compile(schema);

function expectValidIr(book: unknown) {
  const ok = validate(book);
  expect(validate.errors ?? []).toEqual([]);
  expect(ok).toBe(true);
}

describe("test book: The Salt Road", () => {
  const { book, diagnostics } = parseFile("tests/books/salt-road/salt-road.turn");

  it("parses with no errors", () => {
    expect(diagnostics.items.filter((d) => d.level === "error")).toEqual([]);
  });
  it("produces IR that matches the JSON Schema", () => expectValidIr(book));
  it("has 35 numbered sections and one front section", () => {
    expect(book.sections.filter((s) => !s.directives.front)).toHaveLength(35);
    expect(book.sections.filter((s) => s.directives.front).map((s) => s.id)).toEqual(["how_to_play"]);
  });
  it("reports exactly the planted static warnings of expected.json", () => {
    const expected = JSON.parse(readFileSync("tests/books/salt-road/expected.json", "utf8"));
    // Warnings marked "probable" come from the simulations, which are not implemented yet.
    const want = expected.warnings
      .filter((w: { probable?: boolean }) => !w.probable)
      .map((w: { code: string; section: string }) => `${w.code} ${w.section}`)
      .sort();
    const { diagnostics: d } = checkBook("tests/books/salt-road/salt-road.turn");
    expect(d.items.filter((x) => x.level === "error")).toEqual([]);
    const got = d.items.filter((x) => x.level === "warning").map((x) => `${x.code} ${x.section}`).sort();
    expect(got).toEqual(want);
  });
  it("uses every exit type", () => {
    const types = new Set(book.sections.map((s) => s.exit?.type ?? "none"));
    expect([...types].sort()).toEqual(["choices", "duel", "end", "none", "roll"]);
  });
});

describe("example book", () => {
  it("parses with no errors and valid IR", () => {
    const { book, diagnostics } = parseFile("examples/varno.turn");
    expect(diagnostics.items).toEqual([]);
    expectValidIr(book);
  });
});

const dir = "tests/fixtures/errors";

describe("error fixtures", () => {
  for (const name of readdirSync(dir).sort()) {
    const path = statSync(join(dir, name)).isDirectory() ? join(dir, name, "book.turn") : join(dir, name);
    const expected = /^% expect: (E\d{3})/.exec(readFileSync(path, "utf8"))?.[1];
    if (!expected) continue;
    it(`${name}: ${expected}`, () => {
      const errors = new Set(checkBook(path).diagnostics.items.filter((d) => d.level === "error").map((d) => d.code));
      expect([...errors]).toEqual([expected]);
    });
  }
});
