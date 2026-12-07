// Builds the project website in _site/. Run with `npm run site`.
//
// The site has a home page, the manual, the specification, the changelog and
// the example books. Each book is built with the real compiler (dist/cli.js):
// the web version is the page itself, the PDF and the source sit next to it.
// The paths salt-road/, varno/ and long-road/ are stable: other pages link them.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked, type Tokens } from "marked";
import { checkBook, Messages, forOutput, toolVersion, FORMAT_VERSION, type Book, type Section, type Inline, type Exit } from "../src/index.js";
import { highlightTurn, looksLikeTurn, escapeHtml } from "./highlight.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "_site");
const cli = join(root, "dist", "cli.js");
const repo = "https://github.com/zeruhur/turnto";
const blob = `${repo}/blob/main`;
const version = toolVersion();

// ---------------------------------------------------------------- books

interface BookSpec {
  slug: string;
  /** Folder to copy, or a single .turn file. */
  source: string;
  blurb: string;
}

const BOOKS: BookSpec[] = [
  {
    slug: "salt-road",
    source: "tests/books/salt-road",
    blurb:
      "The test book of the MVP. A salt caravan, a witch, a bridge, wolves and a duel with a bandit chief. It uses almost every construct of the format, and fifteen problems are planted in it on purpose, so the checker has something to find.",
  },
  {
    slug: "varno",
    source: "examples/varno.turn",
    blurb: "Ten sections and a river to cross. The example of the specification: short enough to read in one sitting, with three deliberate defects.",
  },
  {
    slug: "long-road",
    source: "tests/books/large/large.turn",
    blurb: "Four hundred sections made by a generator, to test the compiler at the size of a real gamebook. It has no warnings, and the victory is at 400.",
  },
];

/** The section numbers each build gave, by book. */
const NUMBERS = new Map<string, Record<string, number>>();

interface BuiltBook {
  spec: BookSpec;
  title: string;
  sections: number;
  warnings: number;
  sourceName: string;
}

function run(args: string[], cwd: string): string {
  return execFileSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function buildBook(spec: BookSpec): BuiltBook {
  const work = mkdtempSync(join(tmpdir(), "turnto-site-"));
  const src = join(root, spec.source);
  let entry: string;
  if (spec.source.endsWith(".turn")) {
    cpSync(src, join(work, basename(src)));
    entry = basename(src);
  } else {
    cpSync(src, work, { recursive: true, filter: (p) => !p.split(/[\\/]/).includes("build") || p === src });
    entry = ".";
  }
  // The PDF first: its layout loop decides the numbers, and the web version takes the same ones.
  run(["build", "pdf", entry], work);
  run(["build", "html", entry], work);
  run(["map", entry], work);

  const built = join(work, "build");
  const html = readdirSync(built).find((f) => f.endsWith(".html") && !f.endsWith(".map.html"))!;
  const pdf = readdirSync(built).find((f) => f.endsWith(".pdf"))!;
  const dest = join(out, spec.slug);
  mkdirSync(dest, { recursive: true });
  cpSync(join(built, html), join(dest, "index.html"));
  cpSync(join(built, pdf), join(dest, `${spec.slug}.pdf`));
  cpSync(join(built, readdirSync(built).find((f) => f.endsWith(".map.html"))!), join(dest, "map.html"));
  const numbersFile = readdirSync(built).find((f) => f.endsWith(".numbers.json"));
  if (numbersFile) NUMBERS.set(spec.slug, JSON.parse(readFileSync(join(built, numbersFile), "utf8")) as Record<string, number>);

  const turnFile = spec.source.endsWith(".turn") ? src : join(src, readdirSync(src).find((f) => f.endsWith(".turn"))!);
  const sourceName = basename(turnFile);
  cpSync(turnFile, join(dest, sourceName));

  const result = checkBook(turnFile);
  rmSync(work, { recursive: true, force: true });
  return {
    spec,
    title: result.book.meta.title,
    sections: Object.keys(NUMBERS.get(spec.slug) ?? {}).length,
    warnings: result.diagnostics.items.filter((d) => d.level === "warning").length,
    sourceName,
  };
}

// ---------------------------------------------------------------- markdown

function slug(text: string): string {
  // The same ids GitHub gives to headings, so links into the docs work on both.
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

/** Rewrites a link from a document in the repository to the matching place on the site or on GitHub. */
function rewriteLink(href: string, from: string): string {
  if (/^[a-z]+:/i.test(href) || href.startsWith("#")) return href;
  const [path, hash] = href.split("#") as [string, string | undefined];
  const target = join(dirname(from), path).replace(/\\/g, "/");
  const pages: Record<string, string> = {
    "docs/manual.md": "../manual/",
    "docs/spec.md": "../spec/",
    "CHANGELOG.md": "../changelog/",
  };
  const base = pages[target] ?? `${blob}/${target}`;
  return hash ? `${base}#${hash}` : base;
}

interface Heading {
  depth: number;
  text: string;
  id: string;
}

function renderMarkdown(file: string): { html: string; headings: Heading[]; title: string } {
  // The sidebar lists the sections, so a "Contents" section in the document is left out.
  const text = readFileSync(join(root, file), "utf8").replace(/^## Contents\n[\s\S]*?(?=^## )/m, "");
  const headings: Heading[] = [];
  const used = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token: Tokens.Heading) {
        const inner = this.parser.parseInline(token.tokens);
        let id = slug(token.text);
        const n = used.get(id) ?? 0;
        used.set(id, n + 1);
        if (n > 0) id = `${id}-${n}`;
        headings.push({ depth: token.depth, text: inner.replace(/<[^>]+>/g, ""), id });
        const anchor = token.depth > 1 ? `<a class="anchor" href="#${id}" aria-label="Link to this heading">#</a>` : "";
        return `<h${token.depth} id="${id}">${inner}${anchor}</h${token.depth}>\n`;
      },
      link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token: Tokens.Link) {
        const inner = this.parser.parseInline(token.tokens);
        return `<a href="${escapeHtml(rewriteLink(token.href, file))}">${inner}</a>`;
      },
      code(token: Tokens.Code) {
        const lang = (token.lang ?? "").trim();
        if (lang === "mermaid") return `<pre class="mermaid">${escapeHtml(token.text)}</pre>\n`;
        if (lang === "turn" || (!lang && looksLikeTurn(token.text))) {
          return `<pre class="code turn"><code>${highlightTurn(token.text)}</code></pre>\n`;
        }
        return `<pre class="code"><code>${escapeHtml(token.text)}</code></pre>\n`;
      },
      table(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token: Tokens.Table) {
        const cell = (c: Tokens.TableCell, tag: string) =>
          `<${tag}${c.align ? ` style="text-align:${c.align}"` : ""}>${this.parser.parseInline(c.tokens)}</${tag}>`;
        const head = `<tr>${token.header.map((c) => cell(c, "th")).join("")}</tr>`;
        const body = token.rows.map((r) => `<tr>${r.map((c) => cell(c, "td")).join("")}</tr>`).join("\n");
        return `<div class="table"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>\n`;
      },
    },
  });
  const html = marked.parse(text, { async: false }) as string;
  const title = headings.find((h) => h.depth === 1)?.text ?? basename(file);
  return { html, headings, title };
}

// ---------------------------------------------------------------- layout

type Nav = "home" | "manual" | "spec" | "examples" | "changelog";

function layout(opts: { title: string; nav: Nav; depth: number; body: string; description?: string; extraHead?: string; bodyClass?: string }): string {
  const up = opts.depth === 0 ? "./" : "../".repeat(opts.depth);
  const link = (key: Nav, href: string, label: string) =>
    `<a href="${up}${href}"${opts.nav === key ? ' aria-current="page"' : ""}>${label}</a>`;
  const description = opts.description ?? "Turnto is a markup language and a compiler for gamebooks: one source gives a printable PDF and a web version anyone can play.";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="${up}assets/fonts/alegreya.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}assets/style.css">
${opts.extraHead ?? ""}
</head>
<body${opts.bodyClass ? ` class="${opts.bodyClass}"` : ""}>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <a class="wordmark" href="${up}">Turnto</a>
  <nav aria-label="Main">
    ${link("manual", "manual/", "Manual")}
    ${link("spec", "spec/", "Specification")}
    ${link("examples", "examples/", "Examples")}
    ${link("changelog", "changelog/", "Changelog")}
    <a href="${repo}">GitHub</a>
  </nav>
</header>
<main id="main">
${opts.body}
</main>
<footer class="colophon">
  <p>Turnto ${version}, format ${FORMAT_VERSION}. Made by Roberto Bisceglie for <a href="https://zotiquestgames.com">Zotiquest Games</a>.</p>
  <p>Software under the <a href="${blob}/LICENSE">MIT licence</a>. Documentation under <a href="${blob}/docs/LICENSE.md">CC BY-SA 4.0</a>. Example books under <a href="${blob}/examples/LICENSE.md">CC0</a>. Several ideas come from <a href="https://github.com/lifelike/gamebookformat">gamebookformat</a> by Pelle Nilsson.</p>
</footer>
</body>
</html>
`;
}

function docPage(file: string, nav: Nav, dir: string, intro?: string): void {
  const { html, headings, title } = renderMarkdown(file);
  const toc = headings
    .filter((h) => h.depth === 2)
    .map((h) => `<li><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
    .join("\n");
  const mermaid = html.includes('class="mermaid"')
    ? `<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs"; mermaid.initialize({ startOnLoad: true, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "neutral" });</script>`
    : "";
  const body = `<div class="doc">
  <nav class="toc" aria-label="On this page">
    <details open>
      <summary>Contents</summary>
      <ol>${toc}</ol>
    </details>
    <p class="source"><a href="${blob}/${file}">Source on GitHub</a></p>
  </nav>
  <article class="prose">
    ${intro ?? ""}
    ${html}
  </article>
</div>`;
  // On a narrow screen the contents start closed, so the text comes first.
  const closeToc = `<script>if (matchMedia("(max-width: 860px)").matches) document.querySelector(".toc details")?.removeAttribute("open");</script>`;
  write(join(dir, "index.html"), layout({ title: `${title} | Turnto`, nav, depth: 1, body: body + closeToc, extraHead: mermaid }));
}

function write(path: string, content: string): void {
  mkdirSync(dirname(join(out, path)), { recursive: true });
  writeFileSync(join(out, path), content);
}

// ---------------------------------------------------------------- the book page on the home page

/** The Varno book as numbered, printed sections, for the demo on the home page. */
function printedDemo(): { source: string; pages: string; start: number } {
  const file = join(root, "examples/varno.turn");
  const { book: full } = checkBook(file, undefined, 0);
  const book: Book = forOutput(full, "pdf");
  const map = NUMBERS.get("varno");
  if (!map) throw new Error("the varno build wrote no numbers file");
  const msg = new Messages(book);
  const num = (id: string) => map[id] ?? 0;
  const turn = (sentence: string, target: string) => {
    const n = num(target);
    return escapeHtml(sentence).replace(new RegExp(`\\b${n}\\b(?=\\.?$|\\.)`), `<button type="button" class="turn" data-to="${n}">${n}</button>`);
  };
  const inline = (list: Inline[]): string =>
    list
      .map((i) => {
        switch (i.type) {
          case "text":
            return escapeHtml(i.value);
          case "em":
            return `<em>${inline(i.children)}</em>`;
          case "strong":
            return `<strong>${inline(i.children)}</strong>`;
          case "ref":
            return `<button type="button" class="turn" data-to="${num(i.target)}">${num(i.target)}</button>`;
        }
      })
      .join("");
  const exit = (e: Exit | null): string[] => {
    if (!e) return [];
    switch (e.type) {
      case "end":
        return [`<p class="ending">${escapeHtml(msg.t(`end.${e.kind}`))}</p>`];
      case "choices": {
        const lines = e.choices.map((c) => `<p class="choice">${turn(msg.choice(c.text, num(c.target)), c.target)}</p>`);
        if (e.else) lines.push(`<p class="choice">${turn(e.else.text ? msg.choice(e.else.text, num(e.else.target)) : msg.t("else", { n: num(e.else.target) }), e.else.target)}</p>`);
        return lines;
      }
      case "roll": {
        if (!e.test) return [];
        const target = e.test.target.type === "int" ? String(e.test.target.value) : msg.t("roll.target.stat", { STAT: msg.label(e.test.target.id) });
        const pass = e.branches.find((b) => b.when === "pass")!.target;
        const fail = e.branches.find((b) => b.when === "fail")!.target;
        let s = escapeHtml(msg.t(`roll.test.${e.test.cmp === "<=" ? "le" : "ge"}`, { dice: msg.dice(e.dice), target, n1: num(pass), n2: num(fail) }));
        for (const t of [pass, fail]) s = s.replace(new RegExp(`\\b${num(t)}\\b(?![^<]*</button>)`), `<button type="button" class="turn" data-to="${num(t)}">${num(t)}</button>`);
        return [`<p class="choice">${s}</p>`];
      }
      default:
        return [];
    }
  };
  const page = (s: Section): string => {
    const parts: string[] = [];
    const effects = (pos: number) => s.effects.filter((e) => e.pos === pos).map((e) => `<p class="effect">${escapeHtml(msg.effect(e))}</p>`);
    s.body.forEach((b, i) => {
      parts.push(...effects(i));
      if (b.type === "paragraph") parts.push(`<p>${inline(b.inlines)}</p>`);
    });
    parts.push(...effects(s.body.length));
    parts.push(...exit(s.exit));
    return `<section class="leaf" data-n="${num(s.id)}" data-id="${s.id}"${s.directives.start ? "" : " hidden"}>
  <h3 class="number">${num(s.id)}</h3>
  ${parts.join("\n  ")}
</section>`;
  };
  const sections = book.sections.filter((s) => num(s.id) > 0).sort((a, b) => num(a.id) - num(b.id));
  const start = num(book.sections.find((s) => s.directives.start)!.id);

  // Source, with every section wrapped so the page can point at it.
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  const out: string[] = [];
  let open = false;
  for (const line of lines) {
    const m = /^# ([A-Za-z_][\w]*)/.exec(line);
    if (m) {
      if (open) out.push("</span>");
      out.push(`<span class="src-section" data-id="${m[1]}">`);
      open = true;
    }
    out.push(highlightTurn(line) + "\n");
  }
  if (open) out.push("</span>");
  return { source: out.join("").replace(/\n$/, ""), pages: sections.map(page).join("\n"), start };
}

// ---------------------------------------------------------------- pages

function homePage(books: BuiltBook[]): void {
  const demo = printedDemo();
  const varnoCheck = run(["check", "varno.turn"], join(out, "varno"))
    .trim()
    .split("\n")
    .filter((l) => !l.startsWith("SIM") && !l.startsWith("ENDS") && !l.startsWith("MOST") && !l.startsWith("LEAST"))
    .join("\n");
  const sim = run(["sim", "varno.turn", "--runs", "3000"], join(out, "varno"))
    .trim()
    .split("\n")
    .filter((l) => l.startsWith("SIM") || l.startsWith("ENDS"))
    .join("\n");
  const salt = books.find((b) => b.spec.slug === "salt-road")!;

  const body = `
<section class="hero">
  <h1>Write the gamebook once.<br>Print it, and play it.</h1>
  <p class="lede">Turnto is a markup language for gamebooks and a compiler for it. You write named sections, the game state and the prose. Turnto checks the book, numbers and shuffles the sections, typesets the printed volume and builds a web version that anyone can play offline.</p>
  <div class="actions">
    <a class="button" href="manual/">Read the manual</a>
    <a class="button secondary" href="salt-road/">Play The Salt Road</a>
  </div>
</section>

<section class="desk" aria-labelledby="desk-title">
  <h2 id="desk-title" class="visually-hidden">One source, one printed book</h2>
  <figure class="pane source-pane">
    <figcaption>varno.turn</figcaption>
    <pre class="code turn" tabindex="0"><code>${demo.source}</code></pre>
  </figure>
  <figure class="pane page-pane" data-start="${demo.start}">
    <figcaption>The printed book</figcaption>
    <div class="paper" aria-live="polite">
${demo.pages}
    </div>
    <p class="hint">Press a section number to turn to it. The source on the left follows you.</p>
  </figure>
</section>

<section class="jobs">
  <h2>What the compiler does</h2>
  <dl>
    <div>
      <dt>Checks</dt>
      <dd>Unreachable sections, choices that can never open, items nobody gives, codewords nobody reads, dead ends, images too small to print. Every problem has a code, a line and an explanation.</dd>
    </div>
    <div>
      <dt>Draws</dt>
      <dd>A map of the whole book: every section and every way out of it, the problems the checker found, and how often the simulated games passed there. See the <a href="salt-road/map.html">map of The Salt Road</a>.</dd>
    </div>
    <div>
      <dt>Simulates</dt>
      <dd>Thousands of games with three kinds of player: one who chooses at random, one who plays safe, one who takes every risk. You get the odds of winning, the length of a game and the exact odds of every fight.</dd>
    </div>
    <div>
      <dt>Numbers</dt>
      <dd>The start is 1 and the victory is the last number. The rest are shuffled so that the next section is never next on the page. A lock file keeps the numbers stable from one edition to the next.</dd>
    </div>
    <div>
      <dt>Typesets</dt>
      <dd>A PDF through <a href="https://typst.app">Typst</a>, ready for print: the rules written from your declarations, the character sheet, the codeword grid, the fights with boxes to tick, full-page plates.</dd>
    </div>
    <div>
      <dt>Builds</dt>
      <dd>One HTML file that plays in any browser, offline. It rolls the dice, keeps the adventure sheet, saves the game and can undo a choice.</dd>
    </div>
  </dl>
  <div class="terminal-pair">
    <figure class="terminal">
      <figcaption>turnto check varno.turn</figcaption>
      <pre><code>${escapeHtml(varnoCheck)}</code></pre>
    </figure>
    <figure class="terminal">
      <figcaption>turnto sim varno.turn --runs 3000</figcaption>
      <pre><code>${escapeHtml(sim)}</code></pre>
    </figure>
  </div>
  <p class="note">This is the real output for the book above: nothing in it gives the lantern, so the cave can never open.</p>
</section>

<section class="books">
  <h2>Books to play</h2>
  <p>Each one was built by the same compiler from one source file. ${escapeHtml(salt.title)} has ${salt.sections} sections and ${salt.warnings} problems planted for the checker.</p>
  ${bookList(books, "")}
  <p><a href="examples/">All examples</a></p>
</section>

<section class="start">
  <h2>Start</h2>
  <ol class="steps">
    <li>
      <p>Install <a href="https://nodejs.org">Node.js</a> 20 or later and, for the PDF, <a href="https://typst.app">Typst</a> 0.13 or later. Then install Turnto:</p>
      <pre class="code"><code>npm install -g github:zeruhur/turnto
turnto --version</code></pre>
    </li>
    <li>
      <p>Write a book in a <code>.turn</code> file. The <a href="manual/#2-your-first-book">first chapter of the manual</a> has one of three sections to copy.</p>
    </li>
    <li>
      <p>Check it, play it in the terminal, then build it:</p>
      <pre class="code"><code>turnto check book.turn
turnto play book.turn
turnto build html book.turn
turnto build pdf book.turn</code></pre>
    </li>
  </ol>
</section>
<script src="assets/desk.js" defer></script>
`;
  write("index.html", layout({ title: "Turnto: write gamebooks, print them and play them", nav: "home", depth: 0, body, bodyClass: "home" }));
}

function bookList(books: BuiltBook[], up: string): string {
  return `<ul class="shelf">
${books
  .map(
    (b) => `  <li>
    <h3><a href="${up}${b.spec.slug}/">${escapeHtml(b.title)}</a></h3>
    <p class="facts">${b.sections} numbered sections${b.warnings ? `, ${b.warnings} warnings` : ", no warnings"}</p>
    <p>${escapeHtml(b.spec.blurb)}</p>
    <p class="links"><a href="${up}${b.spec.slug}/">Play in the browser</a> <a href="${up}${b.spec.slug}/${b.spec.slug}.pdf">Printed book (PDF)</a> <a href="${up}${b.spec.slug}/map.html">Map</a> <a href="${up}${b.spec.slug}/${b.sourceName}" download>Source</a></p>
  </li>`,
  )
  .join("\n")}
</ul>`;
}

function examplesPage(books: BuiltBook[]): void {
  const gbf = readdirSync(join(root, "examples/gamebookformat")).filter((f) => f.endsWith(".turn")).sort();
  const body = `<div class="narrow prose">
  <h1>Examples</h1>
  <p>Every book here was built from its source by Turnto ${version}. The web version is a single HTML file: save it and it plays offline. The PDF is the printed book, with its rules and character sheet.</p>
  ${bookList(books, "../")}
  <h2 id="gamebookformat">The gamebookformat examples</h2>
  <p>Turnto takes several ideas from <a href="https://github.com/lifelike/gamebookformat">gamebookformat</a> by Pelle Nilsson. Its examples, rewritten in Turnto, are part of the test corpus. They are small, and each one shows one feature.</p>
  <ul class="plain">
${gbf.map((f) => `    <li><a href="${blob}/examples/gamebookformat/${f}"><code>${f}</code></a></li>`).join("\n")}
  </ul>
  <p>All the example books are dedicated to the public domain under <a href="${blob}/examples/LICENSE.md">CC0</a>: copy from them freely.</p>
</div>`;
  write("examples/index.html", layout({ title: "Examples | Turnto", nav: "examples", depth: 1, body }));
}

function notFound(): void {
  const body = `<div class="narrow prose lost">
  <p class="number">404</p>
  <h1>This section is not in the book</h1>
  <p>The page you asked for does not exist. Maybe it was renumbered.</p>
  <p class="choice">If you want to start again, turn to <a href="/turnto/">the home page</a>.</p>
</div>`;
  write("404.html", layout({ title: "Not found | Turnto", nav: "home", depth: 0, body }).replaceAll('href="./', 'href="/turnto/'));
}

// ---------------------------------------------------------------- main

function main(): void {
  if (!existsSync(cli)) throw new Error("dist/cli.js is missing: run `npm run build` first");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const assets = join(out, "assets");
  mkdirSync(join(assets, "fonts"), { recursive: true });
  for (const f of ["style.css", "desk.js", "favicon.svg"]) cpSync(join(root, "site", f), join(assets, f));
  const fonts: [string, string][] = [
    ["@fontsource-variable/alegreya/files/alegreya-latin-wght-normal.woff2", "alegreya.woff2"],
    ["@fontsource-variable/alegreya/files/alegreya-latin-wght-italic.woff2", "alegreya-italic.woff2"],
    ["@fontsource-variable/alegreya/files/alegreya-latin-ext-wght-normal.woff2", "alegreya-ext.woff2"],
    ["@fontsource-variable/alegreya/files/alegreya-latin-ext-wght-italic.woff2", "alegreya-ext-italic.woff2"],
    ["@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2", "jetbrains-mono.woff2"],
  ];
  for (const [from, to] of fonts) cpSync(join(root, "node_modules", from), join(assets, "fonts", to));

  const books = BOOKS.map(buildBook);
  homePage(books);
  examplesPage(books);
  docPage("docs/manual.md", "manual", "manual");
  docPage("docs/spec.md", "spec", "spec");
  docPage("CHANGELOG.md", "changelog", "changelog");
  notFound();
  writeFileSync(join(out, ".nojekyll"), "");
  console.log(`Wrote _site/ (Turnto ${version}): ${books.map((b) => b.spec.slug).join(", ")}, manual, spec, changelog`);
}

main();
