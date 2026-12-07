// Builds the project website in _site/. Run with `npm run site`.
//
// The site has a home page, the manual, the specification, the changelog and
// the example books. Each book is built with the real compiler (dist/cli.js):
// the web version is the page itself, the PDF and the source sit next to it.
// The paths salt-road/, varno/ and long-road/ are stable: other pages link them.
// The Italian pages live under it/: home, manual and examples. The specification
// and the changelog exist only in English.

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

type Lang = "en" | "it";

interface BookSpec {
  slug: string;
  /** Folder to copy, or a single .turn file. */
  source: string;
  blurb: Record<Lang, string>;
}

const BOOKS: BookSpec[] = [
  {
    slug: "salt-road",
    source: "tests/books/salt-road",
    blurb: {
      en: "The test book of the MVP. A salt caravan, a witch, a bridge, wolves and a duel with a bandit chief. It uses almost every construct of the format, and fifteen problems are planted in it on purpose, so the checker has something to find.",
      it: "Il libro di prova dell'MVP, in inglese. Una carovana del sale, una strega, un ponte, i lupi e un duello con un capo dei briganti. Usa quasi tutti i costrutti del formato, e contiene quindici problemi messi apposta, perché il controllo abbia qualcosa da trovare.",
    },
  },
  {
    slug: "varno",
    source: "examples/varno.turn",
    blurb: {
      en: "Ten sections and a river to cross. The example of the specification: short enough to read in one sitting, with three deliberate defects.",
      it: "Dieci sezioni e un fiume da attraversare, in inglese. L'esempio della specifica: si legge in pochi minuti, e ha tre difetti voluti.",
    },
  },
  {
    slug: "varno-it",
    source: "examples/varno-it.turn",
    blurb: {
      en: "The same ten sections in Italian, to show a book in another language: every sentence Turnto writes comes from the Italian catalogue.",
      it: "Le stesse dieci sezioni in italiano: ogni frase che Turnto scrive, da \"vai all'8\" alla scheda del personaggio, viene dal catalogo italiano.",
    },
  },
  {
    slug: "long-road",
    source: "tests/books/large/large.turn",
    blurb: {
      en: "Four hundred sections made by a generator, to test the compiler at the size of a real gamebook. It has no warnings, and the victory is at 400.",
      it: "Quattrocento sezioni create da un generatore, in inglese, per provare il compilatore alle dimensioni di un vero librogame. Nessun avviso, e la vittoria è al 400.",
    },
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

/** Rewrites a link from a document in the repository to the matching place on the site or on GitHub. `up` leads to the root of the site. */
function rewriteLink(href: string, from: string, up: string): string {
  if (/^[a-z]+:/i.test(href) || href.startsWith("#")) return href;
  const [path, hash] = href.split("#") as [string, string | undefined];
  const target = join(dirname(from), path).replace(/\\/g, "/");
  const pages: Record<string, string> = {
    "docs/manual.md": "manual/",
    "docs/it/manual.md": "it/manuale/",
    "docs/spec.md": "spec/",
    "CHANGELOG.md": "changelog/",
  };
  const base = pages[target] !== undefined ? up + pages[target] : `${blob}/${target}`;
  return hash ? `${base}#${hash}` : base;
}

interface Heading {
  depth: number;
  text: string;
  id: string;
}

function renderMarkdown(file: string, up: string, lang: Lang): { html: string; headings: Heading[]; title: string } {
  // The sidebar lists the sections, so a "Contents" section in the document is left out.
  const text = readFileSync(join(root, file), "utf8").replace(/^## (Contents|Indice)\n[\s\S]*?(?=^## )/m, "");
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
        const anchor = token.depth > 1 ? `<a class="anchor" href="#${id}" aria-label="${T[lang].anchor}">#</a>` : "";
        return `<h${token.depth} id="${id}">${inner}${anchor}</h${token.depth}>\n`;
      },
      link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token: Tokens.Link) {
        const inner = this.parser.parseInline(token.tokens);
        return `<a href="${escapeHtml(rewriteLink(token.href, file, up))}">${inner}</a>`;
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

type Page = "home" | "manual" | "spec" | "examples" | "changelog";

/** Where each page lives, by language. The specification and the changelog are only in English. */
const PATHS: Record<Lang, Partial<Record<Page, string>>> = {
  en: { home: "", manual: "manual/", spec: "spec/", examples: "examples/", changelog: "changelog/" },
  it: { home: "it/", manual: "it/manuale/", examples: "it/esempi/" },
};

const T = {
  en: {
    skip: "Skip to content",
    nav: { manual: "Manual", spec: "Specification", examples: "Examples", changelog: "Changelog" },
    other: "Italiano",
    otherLang: "it" as Lang,
    description: "Turnto is a markup language and a compiler for gamebooks: one source gives a printable PDF and a web version anyone can play.",
    footer1: (v: string, f: string) => `Turnto ${v}, format ${f}. Made by Roberto Bisceglie for <a href="https://zotiquestgames.com">Zotiquest Games</a>.`,
    footer2: `Software under the <a href="${blob}/LICENSE">MIT licence</a>. Documentation under <a href="${blob}/docs/LICENSE.md">CC BY-SA 4.0</a>. Example books under <a href="${blob}/examples/LICENSE.md">CC0</a>. Several ideas come from <a href="https://github.com/lifelike/gamebookformat">gamebookformat</a> by Pelle Nilsson.`,
    contents: "Contents",
    onThisPage: "On this page",
    source: "Source on GitHub",
    anchor: "Link to this heading",
    facts: (n: number, w: number) => `${n} numbered sections, ${w ? `${w} warnings` : "no warnings"}`,
    play: "Play in the browser",
    pdf: "Printed book (PDF)",
    map: "Map",
    src: "Source",
  },
  it: {
    skip: "Vai al contenuto",
    nav: { manual: "Manuale", spec: "Specifica (EN)", examples: "Esempi", changelog: "Novità (EN)" },
    other: "English",
    otherLang: "en" as Lang,
    description: "Turnto è un linguaggio di markup per librogame, con il suo compilatore: da un solo sorgente, un PDF da stampare e una versione web che chiunque può giocare.",
    footer1: (v: string, f: string) => `Turnto ${v}, formato ${f}. Creato da Roberto Bisceglie per <a href="https://zotiquestgames.com">Zotiquest Games</a>.`,
    footer2: `Software con licenza <a href="${blob}/LICENSE">MIT</a>. Documentazione con licenza <a href="${blob}/docs/LICENSE.md">CC BY-SA 4.0</a>. Libri d'esempio in <a href="${blob}/examples/LICENSE.md">CC0</a>. Diverse idee vengono da <a href="https://github.com/lifelike/gamebookformat">gamebookformat</a> di Pelle Nilsson.`,
    contents: "Indice",
    onThisPage: "In questa pagina",
    source: "Sorgente su GitHub",
    anchor: "Link a questo titolo",
    facts: (n: number, w: number) => `${n} sezioni numerate, ${w ? `${w} avvisi` : "nessun avviso"}`,
    play: "Gioca nel browser",
    pdf: "Libro stampato (PDF)",
    map: "Mappa",
    src: "Sorgente",
  },
};

function layout(opts: { lang: Lang; page: Page; title: string; body: string; description?: string; extraHead?: string; bodyClass?: string }): string {
  const t = T[opts.lang];
  const here = PATHS[opts.lang][opts.page] ?? PATHS.en[opts.page]!;
  const depth = here.split("/").filter(Boolean).length;
  const up = depth === 0 ? "./" : "../".repeat(depth);
  const link = (key: Exclude<Page, "home">) => {
    const path = PATHS[opts.lang][key] ?? PATHS.en[key]!;
    return `<a href="${up}${path}"${opts.page === key ? ' aria-current="page"' : ""}${PATHS[opts.lang][key] ? "" : ' hreflang="en"'}>${t.nav[key]}</a>`;
  };
  // The same page in the other language, or its home when the page exists in one language only.
  const otherPath = PATHS[t.otherLang][opts.page] ?? PATHS[t.otherLang].home!;
  const alternates = (["en", "it"] as Lang[])
    .filter((l) => PATHS[l][opts.page] !== undefined)
    .map((l) => `<link rel="alternate" hreflang="${l}" href="${up}${PATHS[l][opts.page]}">`)
    .join("\n");
  return `<!doctype html>
<html lang="${opts.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
<meta name="description" content="${escapeHtml(opts.description ?? t.description)}">
${alternates}
<link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="${up}assets/fonts/alegreya.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}assets/style.css">
${opts.extraHead ?? ""}
</head>
<body${opts.bodyClass ? ` class="${opts.bodyClass}"` : ""}>
<a class="skip" href="#main">${t.skip}</a>
<header class="masthead">
  <a class="wordmark" href="${up}${PATHS[opts.lang].home}">Turnto</a>
  <nav aria-label="Main">
    ${link("manual")}
    ${link("spec")}
    ${link("examples")}
    ${link("changelog")}
    <a href="${repo}">GitHub</a>
    <a class="lang" href="${up}${otherPath}" hreflang="${t.otherLang}" lang="${t.otherLang}">${t.other}</a>
  </nav>
</header>
<main id="main">
${opts.body}
</main>
<footer class="colophon">
  <p>${t.footer1(version, FORMAT_VERSION)}</p>
  <p>${t.footer2}</p>
</footer>
</body>
</html>
`;
}

/** Relative path from a page to the root of the site. */
function upFrom(lang: Lang, page: Page): string {
  const here = PATHS[lang][page] ?? PATHS.en[page]!;
  const depth = here.split("/").filter(Boolean).length;
  return depth === 0 ? "./" : "../".repeat(depth);
}

function docPage(file: string, lang: Lang, page: Page): void {
  const t = T[lang];
  const up = upFrom(lang, page);
  const { html, headings, title } = renderMarkdown(file, up, lang);
  const toc = headings
    .filter((h) => h.depth === 2)
    .map((h) => `<li><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
    .join("\n");
  const mermaid = html.includes('class="mermaid"')
    ? `<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs"; mermaid.initialize({ startOnLoad: true, theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "neutral" });</script>`
    : "";
  const body = `<div class="doc">
  <nav class="toc" aria-label="${t.onThisPage}">
    <details open>
      <summary>${t.contents}</summary>
      <ol>${toc}</ol>
    </details>
    <p class="source"><a href="${blob}/${file}">${t.source}</a></p>
  </nav>
  <article class="prose">
    ${html}
  </article>
</div>`;
  // On a narrow screen the contents start closed, so the text comes first.
  const closeToc = `<script>if (matchMedia("(max-width: 860px)").matches) document.querySelector(".toc details")?.removeAttribute("open");</script>`;
  write(join(PATHS[lang][page]!, "index.html"), layout({ lang, page, title: `${title} | Turnto`, body: body + closeToc, extraHead: mermaid }));
}

function write(path: string, content: string): void {
  mkdirSync(dirname(join(out, path)), { recursive: true });
  writeFileSync(join(out, path), content);
}

// ---------------------------------------------------------------- the book page on the home page

/** A book as numbered, printed sections, for the demo on the home page. */
function printedDemo(slugName: string, sourceFile: string): { source: string; pages: string; start: number } {
  const file = join(root, sourceFile);
  const { book: full } = checkBook(file, undefined, 0);
  const book: Book = forOutput(full, "pdf");
  const map = NUMBERS.get(slugName);
  if (!map) throw new Error(`the ${slugName} build wrote no numbers file`);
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

const HOME = {
  en: {
    title: "Turnto: write gamebooks, print them and play them",
    h1: "Write the gamebook once.<br>Print it, and play it.",
    lede: "Turnto is a markup language for gamebooks and a compiler for it. You write named sections, the game state and the prose. Turnto checks the book, numbers and shuffles the sections, typesets the printed volume and builds a web version that anyone can play offline.",
    read: "Read the manual",
    playLink: "salt-road/",
    play: "Play The Salt Road",
    deskTitle: "One source, one printed book",
    printed: "The printed book",
    hint: "Press a section number to turn to it. The source on the left follows you.",
    restart: "Start again",
    jobsTitle: "What the compiler does",
    jobs: [
      ["Checks", "Unreachable sections, choices that can never open, items nobody gives, codewords nobody reads, dead ends, images too small to print. Every problem has a code, a line and an explanation."],
      ["Draws", `A map of the whole book: every section and every way out of it, the problems the checker found, and how often the simulated games passed there. See the <a href="salt-road/map.html">map of The Salt Road</a>.`],
      ["Simulates", "Thousands of games with three kinds of player: one who chooses at random, one who plays safe, one who takes every risk. You get the odds of winning, the length of a game and the exact odds of every fight."],
      ["Numbers", "The start is 1 and the victory is the last number. The rest are shuffled so that the next section is never next on the page, then renumbered so that sections do not run across two pages. A lock file keeps the numbers stable from one edition to the next."],
      ["Typesets", `A PDF through <a href="https://typst.app">Typst</a>, ready for print, in A5 or as a pocket paperback: the rules written from your declarations, the character sheet, the codeword grid, the fights with boxes to tick, full-page plates.`],
      ["Builds", "One HTML file that plays in any browser, offline. It rolls the dice, keeps the adventure sheet, saves the game and can undo a choice."],
    ],
    note: "This is the real output for the book above: nothing in it gives the lantern, so the cave can never open.",
    booksTitle: "Books to play",
    booksIntro: (title: string, n: number, w: number) => `Each one was built by the same compiler from one source file. ${escapeHtml(title)} has ${n} sections and ${w} problems planted for the checker.`,
    all: "All examples",
    startTitle: "Start",
    step1: `Install <a href="https://nodejs.org">Node.js</a> 20 or later and, for the PDF, <a href="https://typst.app">Typst</a> 0.13 or later. Then install Turnto:`,
    step2: `Write a book in a <code>.turn</code> file. The <a href="manual/#2-your-first-book">first chapter of the manual</a> has one of three sections to copy.`,
    step3: "Check it, play it in the terminal, then build it, the PDF first:",
    file: "book.turn",
  },
  it: {
    title: "Turnto: scrivi librogame, stampali e giocali",
    h1: "Scrivi il librogame una volta.<br>Stampalo, e giocalo.",
    lede: "Turnto è un linguaggio di markup per librogame, con il suo compilatore. Scrivi sezioni con un nome, lo stato del gioco e il testo. Turnto controlla il libro, numera e mescola le sezioni, impagina il volume stampato e costruisce una versione web che chiunque può giocare offline.",
    read: "Leggi il manuale",
    playLink: "../varno-it/",
    play: "Gioca Il ponte sul Varno",
    deskTitle: "Un sorgente, un libro stampato",
    printed: "Il libro stampato",
    hint: "Premi il numero di una sezione per andarci. Il sorgente a sinistra ti segue.",
    restart: "Ricomincia",
    jobsTitle: "Cosa fa il compilatore",
    jobs: [
      ["Controlla", "Sezioni irraggiungibili, scelte che non si aprono mai, oggetti che nessuno dà, parole chiave che nessuno legge, vicoli ciechi, immagini troppo piccole per la stampa. Ogni problema ha un codice, una riga e una spiegazione."],
      ["Disegna", `La mappa di tutto il libro: ogni sezione e ogni uscita, i problemi trovati dal controllo, e quanto spesso le partite simulate sono passate di lì. Guarda la <a href="../varno-it/map.html">mappa del Ponte sul Varno</a>.`],
      ["Simula", "Migliaia di partite con tre tipi di giocatore: uno che sceglie a caso, uno prudente, uno che corre ogni rischio. Ottieni le probabilità di vittoria, la durata di una partita e le probabilità esatte di ogni combattimento."],
      ["Numera", "La partenza è 1 e la vittoria è l'ultimo numero. Le altre sezioni vengono mescolate, perché la successiva non sia mai la prossima sulla pagina, poi rinumerate perché non si dividano su due pagine. Un file di blocco mantiene i numeri uguali da un'edizione all'altra."],
      ["Impagina", `Un PDF con <a href="https://typst.app">Typst</a>, pronto per la stampa, in A5 o come tascabile: le regole scritte dalle tue dichiarazioni, la scheda del personaggio, la griglia delle parole chiave, i combattimenti con le caselle da spuntare, le tavole a piena pagina.`],
      ["Costruisce", "Un solo file HTML che si gioca in qualsiasi browser, offline. Tira i dadi, tiene la scheda, salva la partita e può annullare una scelta."],
    ],
    note: "È l'output vero del libro qui sopra: nessuna sezione dà la lanterna, quindi la grotta non si apre mai. I messaggi della riga di comando sono in inglese.",
    booksTitle: "Libri da giocare",
    booksIntro: () => "Ognuno è stato costruito dallo stesso compilatore a partire da un solo file sorgente. I libri di prova sono in inglese; Il ponte sul Varno esiste anche in italiano.",
    all: "Tutti gli esempi",
    startTitle: "Per cominciare",
    step1: `Installa <a href="https://nodejs.org">Node.js</a> 20 o successivo e, per il PDF, <a href="https://typst.app">Typst</a> 0.13 o successivo. Poi installa Turnto:`,
    step2: `Scrivi un libro in un file <code>.turn</code>. Il <a href="manuale/#2-il-primo-libro">primo capitolo del manuale</a> ne ha uno di tre sezioni da copiare.`,
    step3: "Controllalo, giocalo nel terminale, poi costruiscilo, prima il PDF:",
    file: "libro.turn",
  },
};

function homePage(books: BuiltBook[], lang: Lang): void {
  const h = HOME[lang];
  const up = upFrom(lang, "home");
  const demoSlug = lang === "it" ? "varno-it" : "varno";
  const demoFile = lang === "it" ? "examples/varno-it.turn" : "examples/varno.turn";
  const demoName = basename(demoFile);
  const demo = printedDemo(demoSlug, demoFile);
  const checkOut = run(["check", demoName], join(out, demoSlug))
    .trim()
    .split("\n")
    .filter((l) => !l.startsWith("SIM") && !l.startsWith("ENDS") && !l.startsWith("MOST") && !l.startsWith("LEAST"))
    .join("\n");
  const sim = run(["sim", demoName, "--runs", "3000"], join(out, demoSlug))
    .trim()
    .split("\n")
    .filter((l) => l.startsWith("SIM") || l.startsWith("ENDS"))
    .join("\n");
  const salt = books.find((b) => b.spec.slug === "salt-road")!;
  const shelf = lang === "it" ? books : books.filter((b) => b.spec.slug !== "varno-it");

  const body = `
<section class="hero">
  <h1>${h.h1}</h1>
  <p class="lede">${h.lede}</p>
  <div class="actions">
    <a class="button" href="${up}${PATHS[lang].manual}">${h.read}</a>
    <a class="button secondary" href="${h.playLink}">${h.play}</a>
  </div>
</section>

<section class="desk" aria-labelledby="desk-title">
  <h2 id="desk-title" class="visually-hidden">${h.deskTitle}</h2>
  <figure class="pane source-pane">
    <figcaption>${demoName}</figcaption>
    <pre class="code turn" tabindex="0"><code>${demo.source}</code></pre>
  </figure>
  <figure class="pane page-pane" data-start="${demo.start}" data-restart="${h.restart}">
    <figcaption>${h.printed}</figcaption>
    <div class="paper" aria-live="polite" lang="${lang}">
${demo.pages}
    </div>
    <p class="hint">${h.hint}</p>
  </figure>
</section>

<section class="jobs">
  <h2>${h.jobsTitle}</h2>
  <dl>
${h.jobs.map(([dt, dd]) => `    <div>\n      <dt>${dt}</dt>\n      <dd>${dd}</dd>\n    </div>`).join("\n")}
  </dl>
  <div class="terminal-pair">
    <figure class="terminal">
      <figcaption>turnto check ${demoName}</figcaption>
      <pre lang="en"><code>${escapeHtml(checkOut)}</code></pre>
    </figure>
    <figure class="terminal">
      <figcaption>turnto sim ${demoName} --runs 3000</figcaption>
      <pre lang="en"><code>${escapeHtml(sim)}</code></pre>
    </figure>
  </div>
  <p class="note">${h.note}</p>
</section>

<section class="books">
  <h2>${h.booksTitle}</h2>
  <p>${h.booksIntro(salt.title, salt.sections, salt.warnings)}</p>
  ${bookList(shelf, up, lang)}
  <p><a href="${up}${PATHS[lang].examples}">${h.all}</a></p>
</section>

<section class="start">
  <h2>${h.startTitle}</h2>
  <ol class="steps">
    <li>
      <p>${h.step1}</p>
      <pre class="code"><code>npm install -g @zeruhur/turnto
turnto --version</code></pre>
    </li>
    <li>
      <p>${h.step2}</p>
    </li>
    <li>
      <p>${h.step3}</p>
      <pre class="code"><code>turnto check ${h.file}
turnto play ${h.file}
turnto build pdf ${h.file}
turnto build html ${h.file}</code></pre>
    </li>
  </ol>
</section>
<script src="${up}assets/desk.js" defer></script>
`;
  write(join(PATHS[lang].home!, "index.html"), layout({ lang, page: "home", title: h.title, body, bodyClass: "home" }));
}

function bookList(books: BuiltBook[], up: string, lang: Lang): string {
  const t = T[lang];
  return `<ul class="shelf">
${books
  .map(
    (b) => `  <li>
    <h3><a href="${up}${b.spec.slug}/">${escapeHtml(b.title)}</a></h3>
    <p class="facts">${t.facts(b.sections, b.warnings)}</p>
    <p>${escapeHtml(b.spec.blurb[lang])}</p>
    <p class="links"><a href="${up}${b.spec.slug}/">${t.play}</a> <a href="${up}${b.spec.slug}/${b.spec.slug}.pdf">${t.pdf}</a> <a href="${up}${b.spec.slug}/map.html">${t.map}</a> <a href="${up}${b.spec.slug}/${b.sourceName}" download>${t.src}</a></p>
  </li>`,
  )
  .join("\n")}
</ul>`;
}

const EXAMPLES = {
  en: {
    title: "Examples",
    intro: (v: string) => `Every book here was built from its source by Turnto ${v}. The web version is a single HTML file: save it and it plays offline. The PDF is the printed book, with its rules and character sheet. The map shows every section and every way out of it.`,
    gbfTitle: "The gamebookformat examples",
    gbf: `Turnto takes several ideas from <a href="https://github.com/lifelike/gamebookformat">gamebookformat</a> by Pelle Nilsson. Its examples, rewritten in Turnto, are part of the test corpus. They are small, and each one shows one feature.`,
    cc0: `All the example books are dedicated to the public domain under <a href="${blob}/examples/LICENSE.md">CC0</a>: copy from them freely.`,
  },
  it: {
    title: "Esempi",
    intro: (v: string) => `Ogni libro qui è stato costruito dal suo sorgente con Turnto ${v}. La versione web è un solo file HTML: salvalo e si gioca offline. Il PDF è il libro stampato, con le regole e la scheda del personaggio. La mappa mostra ogni sezione e ogni sua uscita.`,
    gbfTitle: "Gli esempi di gamebookformat",
    gbf: `Turnto prende diverse idee da <a href="https://github.com/lifelike/gamebookformat">gamebookformat</a> di Pelle Nilsson. I suoi esempi, riscritti in Turnto e in inglese, fanno parte dei test. Sono brevi, e ognuno mostra una funzione.`,
    cc0: `Tutti i libri d'esempio sono di pubblico dominio con <a href="${blob}/examples/LICENSE.md">CC0</a>: copiali liberamente.`,
  },
};

function examplesPage(books: BuiltBook[], lang: Lang): void {
  const e = EXAMPLES[lang];
  const up = upFrom(lang, "examples");
  const gbf = readdirSync(join(root, "examples/gamebookformat")).filter((f) => f.endsWith(".turn")).sort();
  const body = `<div class="narrow prose">
  <h1>${e.title}</h1>
  <p>${e.intro(version)}</p>
  ${bookList(books, up, lang)}
  <h2 id="gamebookformat">${e.gbfTitle}</h2>
  <p>${e.gbf}</p>
  <ul class="plain">
${gbf.map((f) => `    <li><a href="${blob}/examples/gamebookformat/${f}"><code>${f}</code></a></li>`).join("\n")}
  </ul>
  <p>${e.cc0}</p>
</div>`;
  write(join(PATHS[lang].examples!, "index.html"), layout({ lang, page: "examples", title: `${e.title} | Turnto`, body }));
}

function notFound(): void {
  const body = `<div class="narrow prose lost">
  <p class="number">404</p>
  <h1>This section is not in the book</h1>
  <p>The page you asked for does not exist. Maybe it was renumbered.</p>
  <p class="choice">If you want to start again, turn to <a href="/turnto/">the home page</a>. <span lang="it">La pagina non esiste: torna alla <a href="/turnto/it/">pagina iniziale</a>.</span></p>
</div>`;
  write("404.html", layout({ lang: "en", page: "home", title: "Not found | Turnto", body }).replaceAll('href="./', 'href="/turnto/'));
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
  for (const lang of ["en", "it"] as Lang[]) {
    homePage(books, lang);
    examplesPage(books, lang);
  }
  docPage("docs/manual.md", "en", "manual");
  docPage("docs/it/manual.md", "it", "manual");
  docPage("docs/spec.md", "en", "spec");
  docPage("CHANGELOG.md", "en", "changelog");
  notFound();
  writeFileSync(join(out, ".nojekyll"), "");
  console.log(`Wrote _site/ (Turnto ${version}): ${books.map((b) => b.spec.slug).join(", ")}, manual, spec, changelog, and the Italian pages`);
}

main();
