import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { play, seededDice, streamIO } from "../../src/index.js";
import { parseFile } from "./helpers.js";

async function run(path: string, input: string, seed = 1): Promise<string> {
  const { book } = parseFile(path);
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  let out = "";
  stdout.on("data", (c) => (out += String(c)));
  const io = streamIO(stdin, stdout);
  stdin.end(input);
  await play(book, seededDice(seed), io);
  io.close();
  return out;
}

describe("terminal player", () => {
  it("plays the example book to an ending with scripted input", async () => {
    const out = await run("examples/varno.turn", "1\n1\n1\n1\n");
    expect(out).toContain("== The broken bridge ==");
    expect(out).toContain("(gained: the rope)");
    expect(out).toContain("*** THE END (victory) ***");
  });
  it("stops cleanly when input ends", async () => {
    const out = await run("examples/varno.turn", "1\n");
    expect(out).not.toContain("THE END");
  });
  it("asks for the initial choice of items", async () => {
    const out = await run("tests/books/salt-road/salt-road.turn", "1 1\n1 3\ns\n");
    expect(out).toContain("Please choose 2 different numbers.");
    expect(out).toContain("Items: the rope, the sword, the salt amulet");
  });
});
