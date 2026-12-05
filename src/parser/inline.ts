import type { Inline, SourceLoc } from "../ir.js";

// Inline prose: **strong**, *em* or _em_, [[ref]]. Everything else is text.

export function parseInline(text: string, at: SourceLoc): Inline[] {
  return merge(parseRun(text, 0, text.length, at));
}

function parseRun(text: string, start: number, end: number, at: SourceLoc): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  let i = start;
  const flush = () => {
    if (buf) out.push({ type: "text", value: buf });
    buf = "";
  };
  while (i < end) {
    if (text.startsWith("[[", i)) {
      const close = text.indexOf("]]", i + 2);
      const id = close >= 0 && close < end ? text.slice(i + 2, close) : "";
      if (/^[A-Za-z][A-Za-z0-9_]*$/.test(id)) {
        flush();
        out.push({ type: "ref", target: id, src: { ...at, col: at.col + i } });
        i = close + 2;
        continue;
      }
    }
    if (text.startsWith("**", i)) {
      const close = text.indexOf("**", i + 2);
      if (close > i + 2 && close < end) {
        flush();
        out.push({ type: "strong", children: merge(parseRun(text, i + 2, close, at)) });
        i = close + 2;
        continue;
      }
    }
    const ch = text[i]!;
    // An underscore opens emphasis only at a word boundary, so snake_case words stay text.
    const opensEm = ch === "*" || (ch === "_" && !/\w/.test(text[i - 1] ?? ""));
    if (opensEm && text[i + 1] !== " " && text[i + 1] !== undefined) {
      const close = findClose(text, ch, i + 1, end);
      if (close > i + 1 && text[close - 1] !== " ") {
        flush();
        out.push({ type: "em", children: merge(parseRun(text, i + 1, close, at)) });
        i = close + 1;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function findClose(text: string, ch: string, from: number, end: number): number {
  for (let j = from; j < end; j++) {
    if (text[j] !== ch) continue;
    if (ch === "*" && text[j + 1] === "*") {
      j++;
      continue;
    }
    if (ch === "_" && /\w/.test(text[j + 1] ?? "")) continue;
    return j;
  }
  return -1;
}

function merge(list: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const node of list) {
    const last = out[out.length - 1];
    if (node.type === "text" && last?.type === "text") last.value += node.value;
    else out.push(node);
  }
  return out;
}
