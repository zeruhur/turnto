import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("npm package", () => {
  it("contains every file the installed tool reads at run time", () => {
    const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { encoding: "utf8" });
    const files = (JSON.parse(out) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path);
    expect(files).toContain("package.json");
    expect(files).toContain("schema/ir-0.1.schema.json");
    expect(files).toContain("templates/classic/lib.typ");
  });
});
