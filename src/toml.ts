import { parse as parseSmol } from "smol-toml";

export function parse(text: string): Record<string, unknown> {
  return parseSmol(text) as Record<string, unknown>;
}
