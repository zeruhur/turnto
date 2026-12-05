// Tokenizer for instruction lines: conditions, choices, effects, rolls, declarations.

export type Token =
  | { kind: "id"; value: string; col: number }
  | { kind: "int"; value: number; col: number }
  | { kind: "dice"; count: number; sides: number; modifier: number; col: number }
  | { kind: "string"; value: string; col: number }
  | { kind: "op"; value: string; col: number };

export class TokenError extends Error {
  constructor(
    message: string,
    readonly col: number,
  ) {
    super(message);
  }
}

const OPS = ["->", "<=", ">=", "..", "<", ">", "=", "(", ")", "[", "]", ",", "+", "-", "?", "!"];

/** Splits a line into tokens. `offset` is the 1-based column of text[0] in the source line. */
export function tokenize(text: string, offset = 1): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const col = offset + i;
    if (ch === " " || ch === "\t") {
      i++;
      continue;
    }
    if (ch === '"') {
      let value = "";
      i++;
      let closed = false;
      while (i < text.length) {
        const c = text[i]!;
        if (c === "\\" && text[i + 1] === '"') {
          value += '"';
          i += 2;
          continue;
        }
        if (c === '"') {
          closed = true;
          i++;
          break;
        }
        value += c;
        i++;
      }
      if (!closed) throw new TokenError("unterminated string", col);
      out.push({ kind: "string", value, col });
      continue;
    }
    const dice = /^(\d+)d(\d+)(?:([+-])(\d+))?(?![\w])/.exec(text.slice(i));
    if (dice) {
      const modifier = dice[3] ? Number(dice[4]) * (dice[3] === "-" ? -1 : 1) : 0;
      out.push({ kind: "dice", count: Number(dice[1]), sides: Number(dice[2]), modifier, col });
      i += dice[0].length;
      continue;
    }
    const num = /^\d+/.exec(text.slice(i));
    if (num) {
      out.push({ kind: "int", value: Number(num[0]), col });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z][A-Za-z0-9_]*/.exec(text.slice(i));
    if (id) {
      out.push({ kind: "id", value: id[0], col });
      i += id[0].length;
      continue;
    }
    const op = OPS.find((o) => text.startsWith(o, i));
    if (op) {
      out.push({ kind: "op", value: op, col });
      i += op.length;
      continue;
    }
    throw new TokenError(`unexpected character '${ch}'`, col);
  }
  return out;
}

/** A cursor over a token list, with helpers for recursive descent parsing. */
export class Cursor {
  private pos = 0;

  constructor(
    readonly tokens: Token[],
    private readonly endCol: number,
  ) {}

  peek(n = 0): Token | undefined {
    return this.tokens[this.pos + n];
  }

  next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  get done(): boolean {
    return this.pos >= this.tokens.length;
  }

  get col(): number {
    return this.peek()?.col ?? this.endCol;
  }

  isOp(value: string): boolean {
    const t = this.peek();
    return t?.kind === "op" && t.value === value;
  }

  isWord(value: string): boolean {
    const t = this.peek();
    return t?.kind === "id" && t.value === value;
  }

  expectOp(value: string): void {
    if (!this.isOp(value)) throw new TokenError(`expected '${value}'`, this.col);
    this.pos++;
  }

  expectWord(value: string): void {
    if (!this.isWord(value)) throw new TokenError(`expected '${value}'`, this.col);
    this.pos++;
  }

  id(what = "an id"): string {
    const t = this.peek();
    if (t?.kind !== "id") throw new TokenError(`expected ${what}`, this.col);
    this.pos++;
    return t.value;
  }

  int(what = "a number"): number {
    const t = this.peek();
    if (t?.kind !== "int") throw new TokenError(`expected ${what}`, this.col);
    this.pos++;
    return t.value;
  }

  string(what = "a quoted text"): string {
    const t = this.peek();
    if (t?.kind !== "string") throw new TokenError(`expected ${what}`, this.col);
    this.pos++;
    return t.value;
  }

  optString(): string | null {
    const t = this.peek();
    if (t?.kind !== "string") return null;
    this.pos++;
    return t.value;
  }

  end(): void {
    if (!this.done) throw new TokenError("unexpected text at the end of the line", this.col);
  }
}
