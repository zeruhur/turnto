// Browser side of `turnto map`: pan, zoom, find, select a section and show its details.

interface NodeData {
  id: string;
  title: string | null;
  kind: string;
  numbers: number[];
  webOnly: boolean;
  pdfOnly: boolean;
  tags: string[];
  excerpt: string;
  line: number;
  file: string;
  visits: number | null;
  diagnostics: { code: string; message: string; probable: boolean }[];
  unreachable: boolean;
  rules: string[];
}

interface EdgeData {
  from: string;
  to: string;
  kind: string;
  label: string | null;
  text: string | null;
}

const data = JSON.parse(document.getElementById("map-data")!.textContent!) as { nodes: NodeData[]; edges: EdgeData[]; games: number | null };
const nodes = new Map(data.nodes.map((n) => [n.id, n]));
const svg = document.getElementById("map") as unknown as SVGSVGElement;
const panel = document.getElementById("panel")!;
const full = { w: Number(svg.dataset.width), h: Number(svg.dataset.height) };
let view = { x: 0, y: 0, w: full.w, h: full.h };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const numberOf = (n: NodeData) => (n.numbers.length ? n.numbers.join(", ") : "not printed");

// ---------------------------------------------------------------- view

function apply(): void {
  svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
}

/** The view box with the aspect ratio of the element, so that zoom and pan map 1:1 to the screen. */
function fit(): void {
  const rect = svg.getBoundingClientRect();
  const ratio = rect.width / Math.max(1, rect.height);
  let w = full.w;
  let h = full.h;
  if (w / h > ratio) h = w / ratio;
  else w = h * ratio;
  // A large book opens on its start, at a readable size, instead of fitting a tiny whole.
  const minScale = 0.45;
  if (rect.width / w < minScale) {
    w = rect.width / minScale;
    h = rect.height / minScale;
    const start = document.querySelector<SVGGElement>(".node.start");
    const c = start ? centre(start) : { x: full.w / 2, y: h / 2 };
    view = { x: c.x - w / 2, y: Math.max(-20, c.y - h * 0.15), w, h };
  } else {
    view = { x: (full.w - w) / 2, y: (full.h - h) / 2, w, h };
  }
  apply();
}

function zoom(factor: number, cx = view.x + view.w / 2, cy = view.y + view.h / 2): void {
  const w = Math.min(full.w * 4 + 2000, Math.max(120, view.w / factor));
  const k = w / view.w;
  view = { x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k, w, h: view.h * k };
  apply();
}

function toSvg(clientX: number, clientY: number): { x: number; y: number } {
  const rect = svg.getBoundingClientRect();
  return { x: view.x + ((clientX - rect.left) / rect.width) * view.w, y: view.y + ((clientY - rect.top) / rect.height) * view.h };
}

function centre(g: SVGGElement): { x: number; y: number } {
  const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute("transform") ?? "");
  const box = g.querySelector("rect")!;
  return { x: Number(m?.[1] ?? 0) + Number(box.getAttribute("width")) / 2, y: Number(m?.[2] ?? 0) + Number(box.getAttribute("height")) / 2 };
}

function show(id: string): void {
  const g = nodeEl(id);
  if (!g) return;
  const c = centre(g);
  // Keep the zoom unless the section would be too small to read.
  const rect = svg.getBoundingClientRect();
  if (rect.width / view.w < 0.8) {
    const k = rect.width / 0.9 / view.w;
    view.w *= k;
    view.h *= k;
  }
  view.x = c.x - view.w / 2;
  view.y = c.y - view.h / 2;
  apply();
}

// Drag to pan, two fingers to zoom, wheel to zoom.
const pointers = new Map<number, { x: number; y: number }>();
let moved = false;
let pinch = 0;
svg.addEventListener("pointerdown", (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  moved = false;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
  }
});
svg.addEventListener("pointermove", (e) => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  if (pointers.size === 2) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    const mid = toSvg((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
    if (pinch > 0) zoom(d / pinch, mid.x, mid.y);
    pinch = d;
    moved = true;
    return;
  }
  const dx = e.clientX - last.x;
  const dy = e.clientY - last.y;
  if (!moved && Math.hypot(dx, dy) < 4) return;
  if (!moved) svg.setPointerCapture(e.pointerId);
  moved = true;
  svg.classList.add("dragging");
  const rect = svg.getBoundingClientRect();
  view.x -= (dx / rect.width) * view.w;
  view.y -= (dy / rect.height) * view.h;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  apply();
});
const release = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = 0;
  svg.classList.remove("dragging");
};
svg.addEventListener("pointerup", release);
svg.addEventListener("pointercancel", release);
svg.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const p = toSvg(e.clientX, e.clientY);
    zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), p.x, p.y);
  },
  { passive: false },
);

document.getElementById("zoom-in")!.addEventListener("click", () => zoom(1.3));
document.getElementById("zoom-out")!.addEventListener("click", () => zoom(1 / 1.3));
document.getElementById("fit")!.addEventListener("click", fit);
// When the panel opens or the window changes, keep the scale and the centre of the view.
let lastWidth = 0;
new ResizeObserver(() => {
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  if (!lastWidth) {
    lastWidth = rect.width;
    return;
  }
  const scale = lastWidth / view.w;
  const cx = view.x + view.w / 2;
  const cy = view.y + view.h / 2;
  view.w = rect.width / scale;
  view.h = rect.height / scale;
  view.x = cx - view.w / 2;
  view.y = cy - view.h / 2;
  lastWidth = rect.width;
  apply();
}).observe(svg);

// ---------------------------------------------------------------- selection

const nodeEl = (id: string) => svg.querySelector<SVGGElement>(`.node[data-id="${CSS.escape(id)}"]`);
let selected: string | null = null;

function link(id: string): string {
  const n = nodes.get(id);
  if (!n) return esc(id);
  const num = n.numbers[0];
  return `<a data-go="${esc(id)}">${num !== undefined ? `${num} ` : ""}<span class="sid">${esc(id)}</span></a>`;
}

function exitLine(e: EdgeData, dir: "out" | "in"): string {
  const other = dir === "out" ? e.to : e.from;
  const parts: string[] = [];
  if (e.kind === "conditional") parts.push(`if <code>${esc(e.label ?? "")}</code>`);
  else if (e.kind === "else") parts.push("otherwise");
  else if (e.kind === "roll") parts.push(`roll: ${esc(e.label ?? "")}`);
  else if (e.kind === "win") parts.push("win the fight");
  else if (e.kind === "flee") parts.push(esc(e.label ?? "flee"));
  else if (e.kind === "block") parts.push(`block: ${esc(e.label ?? "")}`);
  else if (e.kind === "return") parts.push("return");
  else if (e.kind === "reference") parts.push("reference in the text");
  if (e.text) parts.push(`“${esc(e.text)}”`);
  return `<li>${link(other)}${parts.length ? ` <span class="muted">${parts.join(", ")}</span>` : ""}</li>`;
}

function select(id: string | null, centreOn = false): void {
  for (const el of svg.querySelectorAll(".lit, .selected")) el.classList.remove("lit", "selected");
  selected = id;
  if (!id) {
    svg.classList.remove("focus");
    panel.hidden = true;
    return;
  }
  const n = nodes.get(id)!;
  const g = nodeEl(id)!;
  svg.classList.add("focus");
  g.classList.add("lit", "selected");
  const out = data.edges.filter((e) => e.from === id);
  const inc = data.edges.filter((e) => e.to === id);
  for (const el of svg.querySelectorAll<SVGGElement>(".edge")) {
    if (el.dataset.from === id || el.dataset.to === id) {
      el.classList.add("lit");
      nodeEl(el.dataset.from === id ? el.dataset.to! : el.dataset.from!)?.classList.add("lit");
    }
  }
  const kind: Record<string, string> = { start: "Start", victory: "Victory", death: "Death", other: "Other ending", generic: "Generic section", decoy: "Decoy" };
  const facts = [kind[n.kind], n.webOnly ? "web only" : "", n.pdfOnly ? "print only" : "", ...n.tags.map((t) => `#${t}`)].filter((x): x is string => !!x);
  const visits =
    n.visits !== null && data.games
      ? `<p class="muted">Entered ${n.visits.toLocaleString("en")} times in ${data.games.toLocaleString("en")} simulated games.</p>`
      : "";
  panel.innerHTML = `
    <button type="button" class="close" aria-label="Close the details">Close</button>
    <h2>${esc(numberOf(n))}</h2>
    <p><span class="sid">${esc(n.id)}</span>${n.title ? `: ${esc(n.title)}` : ""}</p>
    ${facts.length ? `<p class="muted">${facts.map(esc).join(", ")}</p>` : ""}
    ${n.excerpt ? `<p class="excerpt">${esc(n.excerpt)}</p>` : ""}
    ${visits}
    ${n.diagnostics.length ? `<h3>Problems</h3><ul>${n.diagnostics.map((d) => `<li class="diag"><strong>${esc(d.code)}</strong> ${esc(d.message)}${d.probable ? " (probable)" : ""}</li>`).join("")}</ul>` : ""}
    <h3>Exits</h3>${out.length ? `<ul>${out.map((e) => exitLine(e, "out")).join("")}</ul>` : `<p class="muted">${n.kind === "victory" || n.kind === "death" || n.kind === "other" ? "An ending." : "None."}</p>`}
    <h3>Reached from</h3>${inc.length ? `<ul>${inc.map((e) => exitLine(e, "in")).join("")}</ul>` : `<p class="muted">${n.kind === "start" ? "The start of the book." : "Nothing."}</p>`}
    ${n.rules.length ? `<h3>Global rules</h3><ul>${n.rules.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
    <p class="muted">${esc(n.file.split(/[\\/]/).pop() ?? n.file)}, line ${n.line}</p>`;
  panel.hidden = false;
  if (centreOn) show(id);
}

panel.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const go = t.closest<HTMLElement>("[data-go]");
  if (go) {
    select(go.dataset.go!, true);
    nodeEl(go.dataset.go!)?.focus({ preventScroll: true });
  }
  if (t.closest(".close")) select(null);
});
svg.addEventListener("click", (e) => {
  if (moved) return;
  const g = (e.target as Element).closest<SVGGElement>(".node");
  select(g ? g.dataset.id! : null);
});
svg.addEventListener("keydown", (e) => {
  const g = (e.target as Element).closest<SVGGElement>(".node");
  if (g && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    select(g.dataset.id!, true);
  }
});
// Moving the view on focus is for the keyboard only: on a click it would move the node from under the pointer.
let pointerDown = false;
svg.addEventListener("pointerdown", () => (pointerDown = true), true);
window.addEventListener("pointerup", () => setTimeout(() => (pointerDown = false), 0), true);
svg.addEventListener("focusin", (e) => {
  const g = (e.target as Element).closest<SVGGElement>(".node");
  if (g && !pointerDown) show(g.dataset.id!);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") select(null);
});

// ---------------------------------------------------------------- find, visits, legend

const find = document.getElementById("find") as HTMLInputElement;
find.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const q = find.value.trim().toLowerCase();
  if (!q) return;
  const asNumber = Number(q);
  const hit =
    data.nodes.find((n) => Number.isInteger(asNumber) && n.numbers.includes(asNumber)) ??
    data.nodes.find((n) => n.id.toLowerCase() === q) ??
    data.nodes.find((n) => n.id.toLowerCase().includes(q) || (n.title ?? "").toLowerCase().includes(q));
  if (hit) {
    select(hit.id, true);
    find.setCustomValidity("");
  } else {
    find.setCustomValidity("No section matches");
    find.reportValidity();
  }
});
find.addEventListener("input", () => find.setCustomValidity(""));

const heat = document.getElementById("heat");
heat?.addEventListener("click", () => {
  const on = heat.getAttribute("aria-pressed") !== "true";
  heat.setAttribute("aria-pressed", String(on));
  document.body.classList.toggle("heat", on);
});
const legendToggle = document.getElementById("legend-toggle")!;
legendToggle.addEventListener("click", () => {
  const legend = document.getElementById("legend")!;
  legend.hidden = !legend.hidden;
  legendToggle.setAttribute("aria-pressed", String(!legend.hidden));
});

fit();
void selected;
