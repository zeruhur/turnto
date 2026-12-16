// Filtered builds: --demo, --only and --exclude (section 11 of the specification).

import type { Book, Exit, Section } from "./ir.js";

export interface FilterOptions {
  /** Keep only sections with at least one of these tags. `--demo` is `only: ["demo"]`. */
  only?: string[];
  /** Drop sections with any of these tags. */
  exclude?: string[];
}

/** Id of the ending that replaces every exit leading out of a filtered build. */
export const FILTER_END = "turnto_end_of_build";

export function isFiltered(f: FilterOptions): boolean {
  return Boolean(f.only?.length || f.exclude?.length);
}

/**
 * Keeps the sections that pass the filter. Every exit and rule that leads to a dropped section leads
 * instead to one generated ending, with the text of `demo.ending`. Front sections are always kept.
 */
export function filterBook(book: Book, f: FilterOptions, endingText: string): Book {
  if (!isFiltered(f)) return book;
  const keep = (s: Section) =>
    s.directives.front ||
    ((!f.only?.length || s.directives.tags.some((t) => f.only!.includes(t))) && !s.directives.tags.some((t) => f.exclude?.includes(t)));
  const kept = new Set(book.sections.filter(keep).map((s) => s.id));
  const to = (t: string) => (t === "return" || kept.has(t) ? t : FILTER_END);
  let redirected = false;
  const retarget = (t: string) => {
    const r = to(t);
    if (r !== t) redirected = true;
    return r;
  };
  const exit = (e: Exit | null): Exit | null => {
    if (!e) return e;
    switch (e.type) {
      case "choices":
        return { ...e, choices: e.choices.map((c) => ({ ...c, target: retarget(c.target) })), else: e.else ? { ...e.else, target: retarget(e.else.target) } : null };
      case "roll":
        return { ...e, branches: e.branches.map((b) => ({ ...b, target: retarget(b.target) })) };
      case "duel":
        return { ...e, win: retarget(e.win), flee: e.flee ? { ...e.flee, target: retarget(e.flee.target) } : null };
      case "plugin":
        return { ...e, exits: e.exits.map((x) => ({ ...x, target: retarget(x.target) })) };
      case "end":
        return e;
    }
  };
  const sections = book.sections.filter((s) => kept.has(s.id)).map((s) => ({ ...s, exit: exit(s.exit) }));
  const rules = book.rules.map((r) => ({ ...r, target: retarget(r.target) }));
  if (redirected) {
    const src = { file: book.sections[0]?.src.file ?? "", line: 1, col: 1 };
    sections.push({
      id: FILTER_END,
      title: null,
      directives: { start: false, end: "other", generic: false, front: false, decoy: false, keepTogether: false, fixed: null, only: null, tags: [], plate: null },
      effects: [],
      body: [{ type: "paragraph", inlines: [{ type: "text", value: endingText }], src }],
      exit: { type: "end", kind: "other" },
      src,
    });
  }
  return { ...book, sections, rules };
}
