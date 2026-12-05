import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Numbering } from "./numbering.js";

export function readLock(path: string): Record<string, number> | undefined {
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, number>;
}

/** Writes the lock file from a numbering, with keys in number order. */
export function writeLock(path: string, numbering: Numbering): void {
  const sorted = Object.entries(numbering.numbers).sort((a, b) => a[1] - b[1]);
  writeFileSync(path, JSON.stringify(Object.fromEntries(sorted), null, 2) + "\n");
}

/** Renames an id in the lock file, including the copies of a generic section. */
export function renameInLock(path: string, from: string, to: string): number {
  const lock = readLock(path);
  if (!lock) throw new Error(`no lock file at ${path}`);
  let renamed = 0;
  const out: Record<string, number> = {};
  for (const [key, n] of Object.entries(lock)) {
    const [id, caller] = key.split("@");
    const newId = id === from ? to : id!;
    const newCaller = caller === from ? to : caller;
    const newKey = newCaller !== undefined ? `${newId}@${newCaller}` : newId;
    if (newKey !== key) renamed++;
    out[newKey] = n;
  }
  writeFileSync(path, JSON.stringify(out, null, 2) + "\n");
  return renamed;
}
