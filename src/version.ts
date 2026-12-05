import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FORMAT_VERSION } from "./ir.js";

/** Version of the Turnto tool, from package.json. The format version is separate: see FORMAT_VERSION. */
export function toolVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const pkg = JSON.parse(readFileSync(resolve(here, "../package.json"), "utf8")) as { version: string };
  return pkg.version;
}

export function versionLine(): string {
  return `turnto ${toolVersion()} (format ${FORMAT_VERSION})`;
}
