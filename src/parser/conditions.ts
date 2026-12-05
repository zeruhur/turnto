import type { CmpOp, Cond, Operand } from "../ir.js";
import { type Cursor, TokenError } from "./tokens.js";

// cond  = and { "or" and }
// and   = unary { "and" unary }
// unary = "not" unary | "(" cond ")" | atom
// atom  = ID [ cmp operand ]

const CMP: readonly string[] = ["<", "<=", "=", ">=", ">"];
const RESERVED = new Set(["and", "or", "not"]);

export function parseCond(c: Cursor): Cond {
  const args = [parseAnd(c)];
  while (c.isWord("or")) {
    c.next();
    args.push(parseAnd(c));
  }
  return args.length === 1 ? args[0]! : { op: "or", args };
}

function parseAnd(c: Cursor): Cond {
  const args = [parseUnary(c)];
  while (c.isWord("and")) {
    c.next();
    args.push(parseUnary(c));
  }
  return args.length === 1 ? args[0]! : { op: "and", args };
}

function parseUnary(c: Cursor): Cond {
  if (c.isWord("not")) {
    c.next();
    return { op: "not", arg: parseUnary(c) };
  }
  if (c.isOp("(")) {
    c.next();
    const inner = parseCond(c);
    c.expectOp(")");
    return inner;
  }
  const t = c.peek();
  if (t?.kind !== "id" || RESERVED.has(t.value)) throw new TokenError("expected a condition", c.col);
  c.next();
  const op = c.peek();
  if (op?.kind === "op" && CMP.includes(op.value)) {
    c.next();
    return { op: "cmp", id: t.value, cmp: op.value as CmpOp, value: parseOperand(c) };
  }
  return { op: "has", id: t.value };
}

export function parseOperand(c: Cursor): Operand {
  const t = c.peek();
  if (t?.kind === "int") {
    c.next();
    return { type: "int", value: t.value };
  }
  if (t?.kind === "id" && !RESERVED.has(t.value)) {
    c.next();
    return { type: "id", id: t.value };
  }
  throw new TokenError("expected a number or an id", c.col);
}

/** Every state id that a condition reads, in order. */
export function condIds(cond: Cond): { id: string; numeric: boolean }[] {
  switch (cond.op) {
    case "and":
    case "or":
      return cond.args.flatMap(condIds);
    case "not":
      return condIds(cond.arg);
    case "has":
      return [{ id: cond.id, numeric: false }];
    case "cmp": {
      const out = [{ id: cond.id, numeric: true }];
      if (cond.value.type === "id") out.push({ id: cond.value.id, numeric: true });
      return out;
    }
  }
}
