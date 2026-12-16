// turnto map: one self-contained HTML file with the graph of the book.
// The layout is computed here; the page only pans, zooms, searches and shows details.

import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { type BookMap, type MapLayout, type MapNode, NODE_H, NODE_W } from "../map.js";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r = (n: number) => Math.round(n * 10) / 10;

/** The map runtime, bundled for the browser. Works from the sources (tsx) and from dist. */
export function mapScript(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const entry = ["../player/map-runtime.ts", "../player/map-runtime.js"].map((p) => resolve(here, p)).find(existsSync);
  if (!entry) throw new Error("map runtime not found");
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: "iife", platform: "browser", target: "es2020", minify: true, legalComments: "none" });
  return out.outputFiles[0]!.text;
}

/** A smooth path through the points (uniform B-spline, as d3's curveBasis). */
function basis(points: { x: number; y: number }[]): string {
  if (points.length < 3) return `M${points.map((p) => `${r(p.x)},${r(p.y)}`).join("L")}`;
  const p = points;
  let d = `M${r(p[0]!.x)},${r(p[0]!.y)}`;
  d += `L${r((5 * p[0]!.x + p[1]!.x) / 6)},${r((5 * p[0]!.y + p[1]!.y) / 6)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1]!;
    const b = p[i]!;
    const c = p[i + 1]!;
    d += `C${r((2 * a.x + b.x) / 3)},${r((2 * a.y + b.y) / 3)} ${r((a.x + 2 * b.x) / 3)},${r((a.y + 2 * b.y) / 3)} ${r((a.x + 4 * b.x + c.x) / 6)},${r((a.y + 4 * b.y + c.y) / 6)}`;
  }
  const a = p[p.length - 2]!;
  const b = p[p.length - 1]!;
  d += `C${r((2 * a.x + b.x) / 3)},${r((2 * a.y + b.y) / 3)} ${r((a.x + 2 * b.x) / 3)},${r((a.y + 2 * b.y) / 3)} ${r(b.x)},${r(b.y)}`;
  return d;
}

function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}

const KIND_LABEL: Record<MapNode["kind"], string> = {
  start: "start",
  victory: "victory",
  death: "death",
  other: "other ending",
  section: "section",
  generic: "generic section",
  decoy: "decoy",
};

function svg(map: BookMap, lay: MapLayout): string {
  const maxVisits = Math.max(1, ...map.nodes.map((n) => n.visits ?? 0));
  const edges = map.edges
    .map((e, i) => {
      const p = lay.edges[i]!;
      const label =
        p.labelX !== null && p.labelY !== null && e.label
          ? `<g class="elabel" transform="translate(${r(p.labelX)},${r(p.labelY)})"><rect x="${-Math.min(70, 3.5 * e.label.length + 5)}" y="-8" width="${Math.min(140, 7 * e.label.length + 10)}" height="16" rx="3"/><text dy="4">${esc(clip(e.label, 19))}</text></g>`
          : "";
      return `<g class="edge ${e.kind}" data-from="${esc(e.from)}" data-to="${esc(e.to)}"><path d="${basis(p.points)}" marker-end="url(#arrow)"/>${label}</g>`;
    })
    .join("\n");
  const nodes = map.nodes
    .map((n, i) => {
      const p = lay.nodes[i]!;
      const x = r(p.x - NODE_W / 2);
      const y = r(p.y - NODE_H / 2);
      const num = n.numbers.length === 0 ? "" : n.numbers.length === 1 ? String(n.numbers[0]) : `${n.numbers[0]}+${n.numbers.length - 1}`;
      const warnings = n.diagnostics.length;
      const heat = n.visits === null ? 0 : Math.log1p(n.visits) / Math.log1p(maxVisits);
      const classes = ["node", n.kind, n.unreachable ? "unreachable" : "", warnings ? "warned" : "", n.webOnly ? "web-only" : ""].filter(Boolean).join(" ");
      const aria = `${num ? `Section ${num}, ` : ""}${n.id}${n.title ? `, ${n.title}` : ""}, ${KIND_LABEL[n.kind]}${warnings ? `, ${warnings} warnings` : ""}`;
      return `<g class="${classes}" data-id="${esc(n.id)}" transform="translate(${x},${y})" tabindex="0" role="button" aria-label="${esc(aria)}" style="--heat:${heat.toFixed(3)}">
<rect class="box" width="${NODE_W}" height="${NODE_H}" rx="6"/>
<text class="num" x="10" y="21">${esc(num || "·")}</text>
<text class="id" x="${num.length > 3 ? 58 : 46}" y="21">${esc(clip(n.id, num.length > 3 ? 15 : 17))}</text>
<text class="title" x="10" y="40">${esc(clip(n.title ?? "", 24))}</text>
${warnings ? `<g class="badge" transform="translate(${NODE_W - 4},4)"><circle r="9"/><text dy="3.5">${warnings}</text></g>` : ""}
</g>`;
    })
    .join("\n");
  return `<svg id="map" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r(lay.width)} ${r(lay.height)}" data-width="${r(lay.width)}" data-height="${r(lay.height)}" role="group" aria-label="Map of the sections">
<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="context-stroke"/></marker></defs>
<g id="viewport">
<g class="edges">${edges}</g>
<g class="nodes">${nodes}</g>
</g>
</svg>`;
}

const CSS = `
:root { --paper: #eef1ee; --card: #fbfcfa; --ink: #1d2b27; --muted: #56655f; --rule: #c4cec8; --spine: #23604a; --death: #8c2f2f; --other: #5b6b78; --ochre: #b07a1c; --heat-color: 35, 120, 90; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --paper: #131b18; --card: #1c2622; --ink: #e1e8e4; --muted: #9aaba4; --rule: #3a4a43; --spine: #6cbf98; --death: #d46a6a; --other: #93a4b3; --ochre: #e0a84a; --heat-color: 108, 191, 152; } }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { background: var(--paper); color: var(--ink); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; display: grid; grid-template-rows: auto 1fr; overflow: hidden; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem 1.25rem; padding: .6rem 1rem; border-bottom: 1px solid var(--rule); background: var(--card); }
h1 { font: 700 1.15rem/1.2 Georgia, "Iowan Old Style", serif; margin: 0; }
.stats { color: var(--muted); font-size: .9rem; }
.tools { display: flex; flex-wrap: wrap; gap: .4rem; margin-left: auto; align-items: center; }
input[type=search] { font: inherit; padding: .3rem .55rem; border: 1px solid var(--rule); border-radius: 5px; background: var(--paper); color: var(--ink); width: 12rem; }
button { font: inherit; font-size: .9rem; padding: .3rem .65rem; border: 1px solid var(--rule); border-radius: 5px; background: var(--paper); color: var(--ink); cursor: pointer; }
button:hover { border-color: var(--spine); }
button[aria-pressed=true] { background: var(--spine); color: var(--card); border-color: var(--spine); }
:focus-visible { outline: 3px solid var(--ochre); outline-offset: 2px; }
.stage { position: relative; overflow: hidden; display: grid; grid-template-columns: 1fr auto; min-height: 0; }
#map { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; user-select: none; }
#map.dragging { cursor: grabbing; }
.edge path { fill: none; stroke: var(--muted); stroke-width: 1.3; }
.edge.conditional path, .edge.else path { stroke-dasharray: 5 4; }
.edge.roll path, .edge.win path, .edge.flee path, .edge.block path { stroke-width: 2.2; }
.edge.return path, .edge.reference path { stroke-dasharray: 1.5 4; stroke-linecap: round; opacity: .7; }
.elabel rect { fill: var(--paper); stroke: var(--rule); }
.elabel text { font-size: 10px; fill: var(--muted); text-anchor: middle; }
.node { cursor: pointer; }
.node .box { fill: var(--card); stroke: var(--ink); stroke-width: 1.2; }
.node .num { font: 800 15px Georgia, serif; fill: var(--ink); }
.node .id { font: 600 12px ui-monospace, Menlo, Consolas, monospace; fill: var(--ink); }
.node .title { font-size: 11.5px; fill: var(--muted); }
.node.start .box { stroke: var(--spine); stroke-width: 3; }
.node.victory .box { fill: var(--spine); stroke: var(--spine); }
.node.death .box { fill: var(--death); stroke: var(--death); }
.node.other .box { fill: var(--other); stroke: var(--other); }
.node.victory text, .node.death text, .node.other text { fill: var(--card); }
.node.generic .box { stroke-dasharray: 5 3; }
.node.decoy .box { stroke: var(--muted); stroke-dasharray: 2 3; }
.node.web-only .box { stroke-dasharray: 8 3 2 3; }
.node.unreachable .box { stroke: var(--ochre); stroke-width: 3; }
.badge circle { fill: var(--ochre); }
.badge text { fill: #fff !important; font: 700 10px system-ui, sans-serif; text-anchor: middle; }
.heat .node:not(.victory):not(.death):not(.other) .box { fill: rgba(var(--heat-color), calc(var(--heat) * .75)); }
.focus .node, .focus .edge { opacity: .18; }
.focus .node.lit, .focus .edge.lit { opacity: 1; }
.node.selected .box { stroke: var(--ochre); stroke-width: 3.5; }
.edge.lit path { stroke: var(--ink); stroke-width: 2.2; }
aside { width: min(24rem, 100vw); border-left: 1px solid var(--rule); background: var(--card); overflow: auto; padding: 1rem 1.15rem 2rem; }
aside[hidden] { display: none; }
aside h2 { font: 800 2.2rem/1 Georgia, serif; margin: 0 0 .2rem; }
aside .sid { font-family: ui-monospace, Menlo, monospace; font-size: .9rem; }
aside h3 { font-size: .95rem; margin: 1.1rem 0 .35rem; }
aside p { margin: 0 0 .5rem; }
aside ul { margin: 0; padding-left: 1.1rem; }
aside li { margin-bottom: .3rem; }
aside .excerpt { font-family: Georgia, "Iowan Old Style", serif; font-size: 1rem; }
aside .muted { color: var(--muted); font-size: .9rem; }
aside a { color: var(--spine); cursor: pointer; }
.diag { color: var(--ochre); }
.close { float: right; }
.legend { position: absolute; left: .75rem; bottom: .75rem; background: var(--card); border: 1px solid var(--rule); border-radius: 6px; padding: .45rem .65rem; font-size: .78rem; line-height: 1.3; display: grid; grid-template-columns: auto auto; gap: .2rem .6rem; align-items: center; max-width: calc(100% - 1.5rem); }
.legend svg { width: 34px; height: 14px; }
.legend[hidden] { display: none; }
@media (max-width: 700px) { .stage { grid-template-columns: 1fr; } aside { position: absolute; inset: auto 0 0 0; width: 100%; max-height: 55%; border-left: 0; border-top: 1px solid var(--rule); } input[type=search] { width: 9rem; } .legend { display: none; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;

function legend(): string {
  const box = (cls: string) => `<svg viewBox="0 0 34 14" aria-hidden="true"><rect class="${cls}" x="1" y="1" width="32" height="12" rx="3"/></svg>`;
  const line = (cls: string) => `<svg viewBox="0 0 34 14" aria-hidden="true"><g class="edge ${cls}"><path d="M2,7H32"/></g></svg>`;
  return `<div class="legend" id="legend">
${box("lg start")}<span>Start</span>
${box("lg victory")}<span>Victory</span>
${box("lg death")}<span>Death</span>
${box("lg other")}<span>Other ending</span>
${box("lg generic")}<span>Generic section</span>
${box("lg unreachable")}<span>Unreachable</span>
${line("choice")}<span>Choice</span>
${line("conditional")}<span>Choice with a condition</span>
${line("roll")}<span>Dice, fight or plugin block</span>
${line("return")}<span>Return, or a [[reference]] in the text</span>
</div>
<style>
.lg { fill: var(--card); stroke: var(--ink); stroke-width: 1.2; }
.lg.start { stroke: var(--spine); stroke-width: 2.5; } .lg.victory { fill: var(--spine); stroke: var(--spine); } .lg.death { fill: var(--death); stroke: var(--death); } .lg.other { fill: var(--other); stroke: var(--other); } .lg.generic { stroke-dasharray: 4 2; } .lg.unreachable { stroke: var(--ochre); stroke-width: 2.5; }
</style>`;
}

export function buildMapHtml(map: BookMap, lay: MapLayout): string {
  const endings = map.nodes.filter((n) => n.kind === "victory" || n.kind === "death" || n.kind === "other").length;
  const unreachable = map.nodes.filter((n) => n.unreachable).length;
  const warned = map.nodes.filter((n) => n.diagnostics.length).length;
  const stats = [`${map.nodes.length} sections`, `${map.edges.length} links`, `${endings} endings`];
  if (unreachable) stats.push(`${unreachable} unreachable`);
  if (warned) stats.push(`${warned} with warnings`);
  if (map.games) stats.push(`${map.games.toLocaleString("en")} games simulated`);
  const data = JSON.stringify({ nodes: map.nodes, edges: map.edges, games: map.games }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Turnto">
<title>${esc(map.title)}: map</title>
<style>${CSS}</style>
</head>
<body>
<header>
  <h1>${esc(map.title)}</h1>
  <span class="stats">${stats.join(", ")}</span>
  <div class="tools">
    <input type="search" id="find" placeholder="Number, id or title" aria-label="Find a section">
    ${map.games ? `<button type="button" id="heat" aria-pressed="false" title="Colour sections by how often the simulated games entered them">Visits</button>` : ""}
    <button type="button" id="legend-toggle" aria-pressed="true">Legend</button>
    <button type="button" id="zoom-out" aria-label="Zoom out">−</button>
    <button type="button" id="zoom-in" aria-label="Zoom in">+</button>
    <button type="button" id="fit">Fit</button>
  </div>
</header>
<div class="stage">
  ${svg(map, lay)}
  <aside id="panel" hidden aria-live="polite"></aside>
  ${legend()}
</div>
<script type="application/json" id="map-data">${data}</script>
<script>${mapScript()}</script>
</body>
</html>
`;
}
