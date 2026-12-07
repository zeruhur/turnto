import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { bookMap, buildMapHtml, checkBook, condSource, layoutMap, numberSections, toDot, toMermaid, type Cond } from "../../src/index.js";
import { HEAD, parseText } from "./helpers.js";

const VARNO = resolve("examples/varno.turn");
const SALT = resolve("tests/books/salt-road/salt-road.turn");

function mapOf(file: string, runs = 0) {
  const { book, diagnostics, sim } = checkBook(file, undefined, runs);
  return bookMap(book, numberSections(book, { seed: 1 }), diagnostics.items, sim);
}

describe("condSource", () => {
  it("writes conditions back as source, with parentheses only where they are needed", () => {
    const c: Cond = {
      op: "and",
      args: [
        { op: "not", arg: { op: "has", id: "WET" } },
        { op: "or", args: [{ op: "has", id: "rope" }, { op: "cmp", id: "gold", cmp: ">=", value: { type: "int", value: 5 } }] },
      ],
    };
    expect(condSource(c)).toBe("not WET and (rope or gold >= 5)");
    expect(condSource({ op: "not", arg: { op: "and", args: [{ op: "has", id: "a" }, { op: "has", id: "b" }] } })).toBe("not (a and b)");
    expect(condSource({ op: "cmp", id: "SKILL", cmp: "<", value: { type: "id", id: "LUCK" } })).toBe("SKILL < LUCK");
  });
});

describe("book map", () => {
  it("has a node per section and an edge per exit, with the kind and label of each", () => {
    const m = mapOf(VARNO);
    expect(m.nodes).toHaveLength(10);
    const edge = (from: string, to: string) => m.edges.find((e) => e.from === from && e.to === to);
    expect(edge("road", "take_rope")).toMatchObject({ kind: "choice", label: null, text: "If you want to take the rope" });
    expect(edge("broken_bridge", "ferry")).toMatchObject({ kind: "conditional", label: "gold >= 5" });
    expect(edge("ford", "far_bank")).toMatchObject({ kind: "roll", label: "pass" });
    expect(edge("ford", "current")).toMatchObject({ kind: "roll", label: "fail" });
    expect(m.nodes.find((n) => n.id === "road")!.kind).toBe("start");
    expect(m.nodes.find((n) => n.id === "far_bank")!.kind).toBe("victory");
    expect(m.nodes.find((n) => n.id === "drowned")!.rules).toEqual(["STAMINA <= 0"]);
    expect(m.nodes.find((n) => n.id === "road")!.numbers).toEqual([1]);
  });

  it("marks unreachable sections, warnings, generic copies, returns and references", () => {
    const m = mapOf(SALT);
    const node = (id: string) => m.nodes.find((n) => n.id === id)!;
    expect(node("old_well").unreachable).toBe(true);
    expect(node("dice_game").diagnostics.map((d) => d.code)).toContain("W114");
    expect(node("shrine").kind).toBe("generic");
    expect(node("shrine").numbers.length).toBe(3);
    expect(m.edges.filter((e) => e.from === "shrine" && e.kind === "return").map((e) => e.to).sort()).toEqual(
      m.edges.filter((e) => e.to === "shrine" && e.kind !== "return").map((e) => e.from).sort(),
    );
    expect(m.edges.find((e) => e.from === "crossroads" && e.to === "salt_lore")?.kind).toBe("reference");
    expect(m.edges.find((e) => e.from === "dice_game" && e.to === "dice_game")).toBeDefined();
    // @front sections are not part of the graph.
    expect(m.nodes.some((n) => n.kind === ("front" as never))).toBe(false);
  });

  it("carries the visits of the simulations when they ran", () => {
    const m = mapOf(VARNO, 300);
    expect(m.games).toBe(300);
    expect(m.nodes.find((n) => n.id === "road")!.visits).toBe(300);
    expect(m.nodes.find((n) => n.id === "cave")!.visits).toBe(0);
    expect(mapOf(VARNO).nodes[0]!.visits).toBeNull();
  });
});

describe("layout", () => {
  it("puts the start at the top and the endings of global rules at the bottom", () => {
    const m = mapOf(SALT);
    const lay = layoutMap(m);
    const y = (id: string) => lay.nodes.find((n) => n.id === id)!.y;
    const all = lay.nodes.map((n) => n.y);
    expect(y("start")).toBe(Math.min(...all));
    expect(y("death")).toBe(Math.max(...all));
    expect(y("too_late")).toBe(Math.max(...all));
    for (const n of lay.nodes) {
      expect(n.x).toBeGreaterThan(0);
      expect(n.x).toBeLessThan(lay.width);
    }
    expect(lay.edges).toHaveLength(m.edges.length);
    for (const e of lay.edges) expect(e.points.length).toBeGreaterThanOrEqual(2);
  });

  it("lays out a book of 400 sections", () => {
    const m = mapOf(resolve("tests/books/large/large.turn"));
    const lay = layoutMap(m);
    expect(lay.nodes).toHaveLength(m.nodes.length);
    expect(m.nodes.length).toBeGreaterThan(390);
  });
});

describe("text formats", () => {
  it("writes Graphviz DOT", () => {
    const dot = toDot(mapOf(VARNO));
    expect(dot.startsWith('digraph "The Bridge over the Varno" {')).toBe(true);
    expect(dot).toContain('"road" -> "take_rope";');
    expect(dot).toContain('"broken_bridge" -> "ferry" [label="gold >= 5", style=dashed];');
    expect(dot.trim().endsWith("}")).toBe(true);
  });

  it("writes Mermaid with safe node ids", () => {
    const r = parseText(HEAD + "# end\n@start\n-> b \"Go\"\n# b\n@end victory\n");
    expect(r.diagnostics.items.filter((d) => d.level === "error")).toEqual([]);
    const mm = toMermaid(bookMap(r.book, numberSections(r.book, { seed: 1 }), [], null));
    expect(mm.split("\n")[0]).toBe("flowchart TB");
    expect(mm).toContain("s0 --> s1");
    expect(mm).not.toMatch(/^\s+end\b/m);
  });
});

describe("HTML map", () => {
  it("is one file with the drawing, the data and no external resources", () => {
    const m = mapOf(SALT, 200);
    const html = buildMapHtml(m, layoutMap(m));
    const dom = new JSDOM(html);
    const doc = dom.window.document;
    expect(doc.querySelectorAll("#map .node")).toHaveLength(m.nodes.length);
    expect(doc.querySelectorAll("#map .edge")).toHaveLength(m.edges.length);
    expect(JSON.parse(doc.getElementById("map-data")!.textContent!).nodes).toHaveLength(m.nodes.length);
    expect(doc.querySelector(".node.unreachable")?.getAttribute("data-id")).toBe("old_well");
    expect(doc.querySelector('.node[data-id="start"]')?.getAttribute("aria-label")).toContain("Section 1, start");
    expect(doc.getElementById("heat")).not.toBeNull();
    expect(html).not.toMatch(/(src|href)="https?:/);
  });

  it("is written by turnto map, and DOT and Mermaid go to the standard output", () => {
    const work = mkdtempSync(join(tmpdir(), "turnto-map-"));
    cpSync(VARNO, join(work, "varno.turn"));
    const file = join(work, "varno.turn");
    const run = (...args: string[]) => execFileSync(process.execPath, ["--import", "tsx", resolve("src/cli.ts"), ...args], { encoding: "utf8" });
    expect(run("map", file, "--runs", "60")).toContain("varno.map.html (10 sections, 12 links)");
    expect(readFileSync(join(work, "build/varno.map.html"), "utf8")).toContain("60 games simulated");
    expect(run("map", file, "--format", "dot")).toContain("digraph");
    expect(run("map", file, "--format", "mermaid")).toContain("flowchart TB");
  }, 60000);
});
