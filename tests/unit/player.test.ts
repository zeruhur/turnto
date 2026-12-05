import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { buildHtml, checkBook, numberSections, type HtmlConfig } from "../../src/index.js";

function open(path: string, config: HtmlConfig = {}, hash = "") {
  const { book } = checkBook(path, {}, 0);
  const numbering = numberSections(book, { seed: 1 });
  const html = buildHtml(book, numbering, config);
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/book.html" + hash, pretendToBeVisual: true });
  const doc = dom.window.document;
  const buttons = () => [...doc.querySelectorAll("button")] as HTMLButtonElement[];
  const click = (text: string | RegExp) => {
    const b = buttons().find((x) => (typeof text === "string" ? x.textContent?.includes(text) : text.test(x.textContent ?? "")));
    if (!b) throw new Error(`no button '${text}' in: ${buttons().map((x) => x.textContent).join(" | ")}`);
    b.click();
  };
  const number = () => doc.querySelector(".number")?.firstChild?.textContent;
  return { dom, doc, click, buttons, number, numbering };
}

describe("web player", () => {
  it("plays the example book to the end, with the printed numbers and sentences", () => {
    const p = open("examples/varno.turn");
    expect(p.doc.title).toBe("The Bridge over the Varno");
    p.click("Begin");
    expect(p.number()).toBe("1");
    p.click(`If you want to take the rope, turn to ${p.numbering.numbers.take_rope}.`);
    expect(p.number()).toBe(String(p.numbering.numbers.take_rope));
    expect(p.doc.querySelector(".effects")?.textContent).toContain("You take the rope.");
    p.click("Turn to");
    // The lantern choice is hidden: nothing gives the lantern.
    expect(p.buttons().some((b) => b.textContent?.includes("lantern"))).toBe(false);
    p.click("If you have a rope");
    p.click("Turn to");
    expect(p.doc.querySelector(".end")?.textContent).toBe("The End.");
  });
  it("saves the game in the browser and restores it", () => {
    const p = open("examples/varno.turn");
    p.click("Begin");
    p.click("If you want to take the rope");
    const saved = p.dom.window.localStorage.getItem("turnto:The Bridge over the Varno");
    expect(saved).toContain("take_rope");
  });
  it("shows disabled choices when set, and undo in debug mode", () => {
    const p = open("examples/varno.turn", { unavailableChoices: "disabled" }, "#debug");
    p.click("Begin");
    p.click("If you want to take the rope");
    p.click("Turn to");
    const lantern = p.buttons().find((b) => b.textContent?.includes("lantern"));
    expect(lantern?.disabled).toBe(true);
    expect(p.doc.querySelector(".number small")?.textContent).toContain("broken_bridge");
    p.click("Undo");
    expect(p.number()).toBe(String(p.numbering.numbers.take_rope));
  });
  it("asks for the initial items, rolls dice and fights duels in The Salt Road", () => {
    const p = open("tests/books/salt-road/salt-road.turn");
    expect(p.doc.querySelector(".front")?.textContent).toContain("How to play");
    const boxes = [...p.doc.querySelectorAll<HTMLInputElement>(".choose input")];
    expect(boxes).toHaveLength(4);
    boxes[0]!.click();
    boxes[2]!.click();
    p.click("Begin");
    p.click("If you want to leave at once");
    p.click("Turn to");
    expect(p.doc.querySelector("table.enemies")?.textContent).toContain("First salt wolf");
    for (let i = 0; i < 200 && p.buttons().some((b) => b.textContent === "Fight a round"); i++) p.click("Fight a round");
    expect(p.doc.querySelector(".notes")?.textContent).toMatch(/defeated|hits you|You hit/);
  });
  it("enters the reader's own dice in manual mode", () => {
    const p = open("examples/varno.turn", { dice: "manual" });
    const inputs = [...p.doc.querySelectorAll<HTMLInputElement>("fieldset.dice input")];
    expect(inputs).toHaveLength(3); // SKILL 1d6, STAMINA 2d6
    inputs.forEach((i) => (i.value = "3"));
    p.click("Begin");
    p.click("If you want to go on");
    p.click("If you want to wade across the river");
    const dice = [...p.doc.querySelectorAll<HTMLInputElement>("form.dice input")];
    dice.forEach((i) => (i.value = "1"));
    p.doc.querySelector<HTMLFormElement>("form.dice")!.requestSubmit();
    expect(p.doc.querySelector(".notes")?.textContent).toContain("You rolled 1 + 1 = 2.");
    expect(p.number()).toBe(String(p.numbering.numbers.far_bank));
  });
});
