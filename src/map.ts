// turnto map: the graph of a book. Sections are nodes, exits are edges.
// The same graph gives the interactive HTML map, Graphviz DOT and Mermaid.

import { Graph, layout } from "@dagrejs/dagre";
import type { Diagnostic } from "./diagnostics.js";
import type { Block, Book, Cond, Inline, Section } from "./ir.js";
import type { Numbering } from "./numbering.js";
import type { SimReport } from "./analysis/simulate.js";

export type NodeKind = "start" | "victory" | "death" | "other" | "section" | "generic" | "decoy";

export interface MapNode {
  id: string;
  title: string | null;
  kind: NodeKind;
  /** Printed numbers: one for a section, one per copy for a generic section. Empty for a section left out of print. */
  numbers: number[];
  webOnly: boolean;
  pdfOnly: boolean;
  tags: string[];
  /** The start of the prose, as plain text. */
  excerpt: string;
  line: number;
  file: string;
  /** Entries of this section in the simulations, or null when no simulation ran. */
  visits: number | null;
  /** Warnings and errors about this section. */
  diagnostics: { code: string; message: string; probable: boolean }[];
  /** True when the checker found no path from the start (W101). */
  unreachable: boolean;
  /** Global rules that lead here, as source text. */
  rules: string[];
}

export type EdgeKind = "choice" | "conditional" | "else" | "roll" | "win" | "flee" | "block" | "return" | "reference";

export interface MapEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  /** A short label: the condition, the roll result, "win" or "flee". */
  label: string | null;
  /** The choice text, when there is one. */
  text: string | null;
}

export interface BookMap {
  title: string;
  nodes: MapNode[];
  edges: MapEdge[];
  /** Games simulated, when the map has visit counts. */
  games: number | null;
}

/** Source text of a condition, as the author wrote it. */
export function condSource(c: Cond, parent: "and" | "or" | null = null): string {
  switch (c.op) {
    case "has":
      return c.id;
    case "cmp":
      return `${c.id} ${c.cmp} ${c.value.type === "int" ? c.value.value : c.value.id}`;
    case "not":
      return `not ${c.arg.op === "and" || c.arg.op === "or" ? `(${condSource(c.arg)})` : condSource(c.arg)}`;
    case "and":
    case "or": {
      const s = c.args.map((a) => condSource(a, c.op)).join(` ${c.op} `);
      return parent && parent !== c.op ? `(${s})` : s;
    }
  }
}

function plain(list: Inline[]): string {
  return list.map((i) => (i.type === "text" ? i.value : i.type === "ref" ? `[[${i.target}]]` : plain(i.children))).join("");
}

function excerpt(blocks: Block[], max = 280): string {
  const text = blocks
    .map((b) => (b.type === "paragraph" ? plain(b.inlines) : b.type === "list" ? b.items.map(plain).join("; ") : ""))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? text.slice(0, max - 1).replace(/\s+\S*$/, "") + "…" : text;
}

function kindOf(s: Section): NodeKind {
  if (s.directives.start) return "start";
  if (s.directives.end) return s.directives.end;
  if (s.directives.generic) return "generic";
  if (s.directives.decoy) return "decoy";
  return "section";
}

export function bookMap(book: Book, numbering: Numbering, diagnostics: Diagnostic[], sim: SimReport | null): BookMap {
  const sections = book.sections.filter((s) => !s.directives.front);
  const ids = new Set(sections.map((s) => s.id));
  const byId = new Map(sections.map((s) => [s.id, s]));
  const edges: MapEdge[] = [];
  const callers = new Map<string, Set<string>>();

  for (const s of sections) {
    const e = s.exit;
    if (!e) continue;
    const add = (to: string, kind: EdgeKind, label: string | null, text: string | null = null) => {
      if (to === "return") return;
      if (!ids.has(to)) return;
      edges.push({ from: s.id, to, kind, label, text });
      if (byId.get(to)?.directives.generic) {
        if (!callers.has(to)) callers.set(to, new Set());
        callers.get(to)!.add(s.id);
      }
    };
    switch (e.type) {
      case "choices":
        for (const c of e.choices) add(c.target, c.cond ? "conditional" : "choice", c.cond ? condSource(c.cond) : null, c.text);
        if (e.else) add(e.else.target, "else", "else", e.else.text);
        break;
      case "roll":
        for (const b of e.branches) add(b.target, "roll", b.when === "range" ? (b.from === b.to ? String(b.from) : `${b.from}-${b.to}`) : b.when);
        break;
      case "duel":
        add(e.win, "win", "win");
        if (e.flee) add(e.flee.target, "flee", `flee after ${e.flee.after}`);
        break;
      case "plugin":
        for (const x of e.exits) add(x.target, "block", x.label);
        break;
      case "end":
        break;
    }
  }
  // A [[reference]] in the prose: the reader may turn there by hand.
  const refs = (list: Inline[], out: Set<string>) => {
    for (const i of list) {
      if (i.type === "ref") out.add(i.target);
      else if (i.type === "em" || i.type === "strong") refs(i.children, out);
    }
  };
  for (const s of sections) {
    const found = new Set<string>();
    for (const b of s.body) {
      if (b.type === "paragraph") refs(b.inlines, found);
      else if (b.type === "list") b.items.forEach((item) => refs(item, found));
    }
    for (const t of found) if (ids.has(t) && t !== s.id) edges.push({ from: s.id, to: t, kind: "reference", label: null, text: null });
  }
  // A generic section returns to each of its callers.
  for (const s of sections) {
    if (!s.directives.generic || !s.exit || s.exit.type !== "choices") continue;
    const returns = [...s.exit.choices, ...(s.exit.else ? [s.exit.else] : [])].filter((c) => c.target === "return");
    if (!returns.length) continue;
    for (const caller of callers.get(s.id) ?? []) edges.push({ from: s.id, to: caller, kind: "return", label: "return", text: returns[0]!.text });
  }

  const rules = new Map<string, string[]>();
  for (const r of book.rules) rules.set(r.target, [...(rules.get(r.target) ?? []), r.text ?? condSource(r.cond)]);

  const nodes: MapNode[] = sections.map((s) => {
    const numbers = Object.entries(numbering.numbers)
      .filter(([key]) => key === s.id || key.startsWith(`${s.id}@`))
      .map(([, n]) => n)
      .sort((a, b) => a - b);
    const diags = diagnostics.filter((d) => d.section === s.id && d.level !== "info");
    return {
      id: s.id,
      title: s.title,
      kind: kindOf(s),
      numbers,
      webOnly: s.directives.only === "html",
      pdfOnly: s.directives.only === "pdf",
      tags: s.directives.tags,
      excerpt: excerpt(s.body),
      line: s.src.line,
      file: s.src.file,
      visits: sim ? (sim.visits[s.id] ?? 0) : null,
      diagnostics: diags.map((d) => ({ code: d.code, message: d.message, probable: !!d.probable })),
      unreachable: diags.some((d) => d.code === "W101"),
      rules: rules.get(s.id) ?? [],
    };
  });
  const games = sim ? sim.policies.reduce((n, p) => n + p.games, 0) : null;
  return { title: book.meta.title, nodes, edges, games };
}

// ---------------------------------------------------------------- DOT and Mermaid

const dotString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function nodeLabel(n: MapNode): string {
  const num = n.numbers.length ? n.numbers.join(", ") : "-";
  return n.title ? `${num}: ${n.id}\n${n.title}` : `${num}: ${n.id}`;
}

export function toDot(map: BookMap): string {
  const fill: Record<NodeKind, string> = {
    start: "#d7eadf",
    victory: "#23604a",
    death: "#8c2f2f",
    other: "#5b6b78",
    section: "#ffffff",
    generic: "#ffffff",
    decoy: "#eeeeee",
  };
  const lines = [
    `digraph ${dotString(map.title)} {`,
    `  graph [rankdir=TB, fontname="Helvetica", label=${dotString(map.title)}, labelloc=t];`,
    `  node [shape=box, style="rounded,filled", fontname="Helvetica", fontsize=11, fillcolor="#ffffff"];`,
    `  edge [fontname="Helvetica", fontsize=9];`,
  ];
  for (const n of map.nodes) {
    const attrs = [`label=${dotString(nodeLabel(n))}`, `fillcolor="${fill[n.kind]}"`];
    if (n.kind === "victory" || n.kind === "death" || n.kind === "other") attrs.push(`fontcolor="#ffffff"`);
    if (n.kind === "start") attrs.push("penwidth=2");
    if (n.kind === "generic") attrs.push(`style="rounded,filled,dashed"`);
    if (n.unreachable) attrs.push(`color="#b07a1c"`, "penwidth=2");
    lines.push(`  ${dotString(n.id)} [${attrs.join(", ")}];`);
  }
  for (const e of map.edges) {
    const attrs: string[] = [];
    if (e.label) attrs.push(`label=${dotString(e.label)}`);
    if (e.kind === "conditional" || e.kind === "else") attrs.push("style=dashed");
    if (e.kind === "roll" || e.kind === "win" || e.kind === "flee" || e.kind === "block") attrs.push("style=bold");
    if (e.kind === "return" || e.kind === "reference") attrs.push("style=dotted");
    lines.push(`  ${dotString(e.from)} -> ${dotString(e.to)}${attrs.length ? ` [${attrs.join(", ")}]` : ""};`);
  }
  lines.push("}");
  return lines.join("\n") + "\n";
}

export function toMermaid(map: BookMap): string {
  // Mermaid ids cannot be every Turnto id (for example "end"), so nodes get short ids.
  const key = new Map(map.nodes.map((n, i) => [n.id, `s${i}`]));
  const text = (s: string) => s.replace(/"/g, "#quot;");
  const lines = ["flowchart TB"];
  for (const n of map.nodes) {
    const label = text(nodeLabel(n).replace("\n", "<br>"));
    const shape = n.kind === "victory" || n.kind === "death" || n.kind === "other" ? [`(["`, `"])`] : n.kind === "start" ? [`[["`, `"]]`] : [`["`, `"]`];
    lines.push(`  ${key.get(n.id)}${shape[0]}${label}${shape[1]}`);
  }
  for (const e of map.edges) {
    const arrow = e.kind === "conditional" || e.kind === "else" || e.kind === "return" || e.kind === "reference" ? "-.->" : e.kind === "roll" || e.kind === "win" || e.kind === "flee" || e.kind === "block" ? "==>" : "-->";
    lines.push(`  ${key.get(e.from)} ${arrow}${e.label ? `|"${text(e.label)}"|` : ""} ${key.get(e.to)}`);
  }
  const classes: Record<string, string> = {
    victory: "fill:#23604a,color:#fff,stroke:#23604a",
    death: "fill:#8c2f2f,color:#fff,stroke:#8c2f2f",
    other: "fill:#5b6b78,color:#fff,stroke:#5b6b78",
    start: "fill:#d7eadf,stroke:#23604a,stroke-width:2px",
    unreachable: "stroke:#b07a1c,stroke-width:3px",
  };
  for (const [name, style] of Object.entries(classes)) lines.push(`  classDef ${name} ${style}`);
  for (const kind of ["victory", "death", "other", "start"] as const) {
    const list = map.nodes.filter((n) => n.kind === kind).map((n) => key.get(n.id));
    if (list.length) lines.push(`  class ${list.join(",")} ${kind}`);
  }
  const lost = map.nodes.filter((n) => n.unreachable).map((n) => key.get(n.id));
  if (lost.length) lines.push(`  class ${lost.join(",")} unreachable`);
  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------- layout

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacedEdge {
  index: number;
  points: { x: number; y: number }[];
  labelX: number | null;
  labelY: number | null;
}

export interface MapLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
}

export const NODE_W = 168;
export const NODE_H = 52;

/** Lays the graph out from top to bottom, with the start at the top and the endings of global rules at the bottom. */
export function layoutMap(map: BookMap): MapLayout {
  const g = new Graph({ multigraph: true });
  g.setGraph({ rankdir: "TB", nodesep: 28, ranksep: 56, edgesep: 12, marginx: 24, marginy: 24 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of map.nodes) g.setNode(n.id, { width: NODE_W, height: NODE_H });
  const labelled = (e: MapEdge) => !!e.label && e.kind !== "return";
  map.edges.forEach((e, i) => {
    if (e.from === e.to) return; // drawn by hand below
    const label = labelled(e) ? { width: Math.min(140, 7 * e.label!.length + 10), height: 16, labelpos: "c" } : {};
    // Edges that go back (returns, references) should not pull their target down.
    const weak = e.kind === "return" || e.kind === "reference";
    g.setEdge(e.from, e.to, { ...label, weight: weak ? 0 : 1, minlen: 1 }, `e${i}`);
  });

  // Sections nothing leads to would sit at the top. Hang them where they belong.
  const start = map.nodes.find((n) => n.kind === "start");
  if (start) {
    const depth = new Map<string, number>([[start.id, 0]]);
    const queue = [start.id];
    while (queue.length) {
      const id = queue.shift()!;
      for (const e of map.edges) {
        if (e.from !== id || e.kind === "return" || depth.has(e.to)) continue;
        depth.set(e.to, depth.get(id)! + 1);
        queue.push(e.to);
      }
    }
    const deepest = [...depth.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? start.id;
    const entered = new Set(map.edges.filter((e) => e.from !== e.to).map((e) => e.to));
    for (const n of map.nodes) {
      if (n.id === start.id || entered.has(n.id)) continue;
      // Endings of global rules can happen anywhere: below everything else. Other orphans: under the start.
      const from = n.rules.length ? deepest : start.id;
      g.setEdge(from, n.id, { weight: 0, minlen: 1 }, `hang-${n.id}`);
    }
  }

  layout(g);
  const graph = g.graph();
  const nodes = map.nodes.map((n) => {
    const p = g.node(n.id) as { x: number; y: number; width: number; height: number };
    return { id: n.id, x: p.x, y: p.y, width: p.width, height: p.height };
  });
  const pos = new Map(nodes.map((n) => [n.id, n]));
  let width = graph.width ?? 0;
  const edges = map.edges.map((e, i) => {
    if (e.from === e.to) {
      // A loop on the right side of the section.
      const p = pos.get(e.from)!;
      const x = p.x + NODE_W / 2;
      width = Math.max(width, x + 60);
      return {
        index: i,
        points: [
          { x, y: p.y - 12 },
          { x: x + 34, y: p.y - 22 },
          { x: x + 34, y: p.y + 22 },
          { x: x + 1, y: p.y + 12 },
        ],
        labelX: labelled(e) ? x + 40 : null,
        labelY: labelled(e) ? p.y : null,
      };
    }
    const p = g.edge({ v: e.from, w: e.to, name: `e${i}` }) as { points: { x: number; y: number }[]; x?: number; y?: number };
    return { index: i, points: p.points, labelX: labelled(e) ? (p.x ?? null) : null, labelY: labelled(e) ? (p.y ?? null) : null };
  });
  return { width, height: graph.height ?? 0, nodes, edges };
}
