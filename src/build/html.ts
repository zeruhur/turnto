// turnto build html: one self-contained HTML file with the book, the numbers, the images and the player.

import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import type { Book } from "../ir.js";
import type { Numbering } from "../numbering.js";
import { forOutput } from "../numbering.js";
import type { PlayerData } from "../player/runtime.js";
import { PLAYER_CSS } from "./player-css.js";
import type { PluginRegistry } from "../plugins/registry.js";

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };

/** The player runtime, bundled for the browser. Works from the sources (tsx) and from dist. */
export function playerScript(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const entry = ["../player/runtime.ts", "../player/runtime.js"].map((p) => resolve(here, p)).find(existsSync);
  if (!entry) throw new Error("player runtime not found");
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: "iife", platform: "browser", target: "es2020", minify: true, legalComments: "none" });
  return out.outputFiles[0]!.text;
}

function images(book: Book): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (path: string, from: string) => {
    if (out[path]) return;
    const full = resolve(dirname(from), path);
    const mime = MIME[extname(full).toLowerCase()];
    if (!mime || !existsSync(full)) return;
    out[path] = `data:${mime};base64,${readFileSync(full).toString("base64")}`;
  };
  for (const s of book.sections) {
    for (const b of s.body) if (b.type === "image") add(b.path, b.src.file);
    if (s.directives.plate) add(s.directives.plate.path, s.directives.plate.src.file);
  }
  return out;
}

export interface HtmlConfig {
  unavailableChoices?: "hidden" | "disabled";
  dice?: "auto" | "manual";
  undo?: "debug" | "always";
  /** The block plugins of the build: the modules the book uses are bundled into the page. */
  plugins?: PluginRegistry;
}

/**
 * The code of the plugins the book uses, bundled for the browser. It sets window.TURNTO_PLUGINS
 * before the player starts. A plugin that needs Node (files, network) cannot run in a page:
 * esbuild then fails, and the error names the module.
 */
export function pluginScript(book: Book, plugins: PluginRegistry): string {
  const used = plugins.loaded.filter((l) => l.file && book.sections.some((s) => s.exit?.type === "plugin" && s.exit.plugin === l.plugin.name));
  if (!used.length) return "";
  const contents = used.map((l, i) => `import p${i} from ${JSON.stringify(l.file)};`).join("\n") + `\nwindow.TURNTO_PLUGINS = [${used.map((_, i) => `p${i}`).join(", ")}];\n`;
  try {
    const out = buildSync({ stdin: { contents, resolveDir: process.cwd(), loader: "js" }, bundle: true, write: false, format: "iife", platform: "browser", target: "es2020", minify: true, legalComments: "none", logLevel: "silent" });
    return out.outputFiles[0]!.text;
  } catch (e) {
    const first = (e as { errors?: { text: string }[] }).errors?.[0]?.text ?? (e as Error).message;
    throw new Error(`a plugin cannot run in the web player: ${first}`);
  }
}

export function buildHtml(fullBook: Book, numbering: Numbering, config: HtmlConfig = {}): string {
  const book = forOutput(fullBook, "html");
  const data: PlayerData = {
    book,
    numbering,
    config: { unavailableChoices: config.unavailableChoices ?? "hidden", dice: config.dice ?? "auto", undo: config.undo ?? "debug" },
    images: images(book),
  };
  // "</" would close the script element early.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const title = book.meta.title.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!DOCTYPE html>
<html lang="${book.meta.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Turnto">
<title>${title}</title>
<style>${PLAYER_CSS}</style>
</head>
<body>
<div id="app"><noscript>This gamebook needs JavaScript.</noscript></div>
<script>window.TURNTO_DATA = ${json};</script>
${config.plugins ? `<script>${pluginScript(book, config.plugins).replace(/<\/script/gi, "<\\/script")}</script>` : ""}
<script>${playerScript()}</script>
</body>
</html>
`;
}
