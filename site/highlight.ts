// A small syntax highlighter for Turnto sources, for the website only.
// It works line by line and marks the parts a reader looks for: section
// headers, directives, choices and their targets, conditions, effects, rolls,
// strings and comments. Prose stays plain.

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const span = (cls: string, text: string) => `<span class="t-${cls}">${escapeHtml(text)}</span>`;

/** Strings, references and arrows inside the rest of an instruction line. */
function rest(text: string): string {
  const out: string[] = [];
  const re = /("[^"]*")|(\[\[[\w@]+\]\])|(->)|(\b\d+d\d+(?:[+-]\d+)?\b)|(<=|>=|==|!=|<|>|\band\b|\bor\b|\bnot\b)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push(escapeHtml(text.slice(last, m.index)));
    if (m[1]) out.push(span("str", m[1]));
    else if (m[2]) out.push(span("ref", m[2]));
    else if (m[3]) {
      // An arrow, then the target id.
      const after = /^(\s*)([A-Za-z_][\w]*)/.exec(text.slice(m.index + 2));
      out.push(span("arrow", "->"));
      if (after) {
        out.push(escapeHtml(after[1]!) + span("target", after[2]!));
        re.lastIndex = m.index + 2 + after[0].length;
      }
    } else if (m[4]) out.push(span("dice", m[4]));
    else if (m[5]) out.push(span("op", m[5]));
    last = re.lastIndex;
  }
  out.push(escapeHtml(text.slice(last)));
  return out.join("");
}

/** Prose: references, emphasis and spot art. */
function prose(text: string): string {
  return escapeHtml(text)
    .replace(/\[\[([\w@]+)\]\]/g, '<span class="t-ref">[[$1]]</span>')
    .replace(/\{spot [^}]*\}/g, (m) => `<span class="t-directive">${m}</span>`);
}

export function highlightTurn(source: string): string {
  let front = false;
  let frontSeen = false;
  let block: string | null = null;
  return source
    .split("\n")
    .map((line, i) => {
      if (line.trim() === "---" && (i === 0 || front)) {
        front = !front;
        frontSeen = true;
        return span("punct", line);
      }
      if (front) {
        const m = /^(\s*)([\w.-]+)(:)(.*)$/.exec(line);
        return m ? `${m[1]}${span("key", m[2]!)}${span("punct", m[3]!)}${rest(m[4]!)}` : escapeHtml(line);
      }
      void frontSeen;
      if (/^\s*%/.test(line)) return span("comment", line);
      const fence = /^(:::)(\s*)(\w*)(.*)$/.exec(line);
      if (fence) {
        block = fence[3] ? fence[3] : null;
        return `${span("fence", fence[1]!)}${fence[2]}${fence[3] ? span("fence", fence[3]) : ""}${rest(fence[4]!)}`;
      }
      if (block === "state") {
        const m = /^(\s*)(stat|counter|item|codeword|inventory|choose|rule)(\s+)(\S+)?(.*)$/.exec(line);
        if (m) return `${m[1]}${span("keyword", m[2]!)}${m[3]}${m[4] ? span("name", m[4]) : ""}${rest(m[5] ?? "")}`;
        return rest(line);
      }
      if (block) return rest(line);
      const header = /^(#)(\s+)([A-Za-z_][\w]*)(\s*\|\s*)?(.*)$/.exec(line);
      if (header) {
        return `${span("hash", header[1]!)}${header[2]}${span("section", header[3]!)}${header[4] ? span("punct", header[4]) : ""}${header[5] ? span("title", header[5]) : ""}`;
      }
      const directive = /^(\s*)(@[\w-]+)(.*)$/.exec(line);
      if (directive) return `${directive[1]}${span("directive", directive[2]!)}${rest(directive[3]!)}`;
      const instr = /^(\s*)(->|\?|else\b|\+|-(?=\s)|!|pass\b|fail\b|win\b|flee\b|\d+(?:-\d+)?(?=\s*->))(.*)$/.exec(line);
      if (instr) {
        const head = instr[2]!;
        if (head === "->") return `${instr[1]}${rest(head + instr[3])}`;
        const cls = head === "+" || head === "-" ? "effect" : head === "?" || head === "else" ? "cond" : "keyword";
        return `${instr[1]}${span(cls, head)}${rest(instr[3]!)}`;
      }
      return prose(line);
    })
    .join("\n");
}

/** True when an unlabelled code block in the docs is Turnto source rather than a shell session or a grammar. */
export function looksLikeTurn(text: string): boolean {
  const lines = text.split("\n");
  if (lines.some((l) => /^(turnto|npm|git|cd) /.test(l))) return false;
  return lines.some((l) => /^# [A-Za-z_]\w*/.test(l) || /^\s*(->|\? |::: |@(start|end|generic|fixed|tag|only|front|decoy|plate|keep-together))/.test(l) || /^turnto: \d/.test(l));
}
