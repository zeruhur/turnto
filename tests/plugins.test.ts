import { expect, test } from "vitest";
import { loadBackend, validateBackend } from "../src/plugins/loader.js";

const backend = {
  api: 1, name: "sample", blocks: ["sample-test"], schema: { type: "object" },
  typst: "#let sample() = []", parse: String, check: () => ({ blocked: 0, warnings: [] }), html: String,
};
test("accepts a complete backend", () => expect(validateBackend(backend)).toBe(backend));
test.each(Object.keys(backend))("rejects missing %s", key => {
  expect(() => validateBackend({ ...backend, [key]: undefined })).toThrow("E006");
});
test("rejects ambiguous declarations before import", async () => {
  await expect(loadBackend("./missing", "---\nplugins: [a,b]\n---")).rejects.toThrow("E006");
});
