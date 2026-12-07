// The desk on the home page: turn the pages of the printed book and follow
// each section in the source. Without JavaScript the first page stays visible.
(() => {
  const pane = document.querySelector(".page-pane");
  const source = document.querySelector(".source-pane pre");
  if (!pane || !source) return;
  const paper = pane.querySelector(".paper");
  const leaves = new Map([...pane.querySelectorAll(".leaf")].map((l) => [l.dataset.n, l]));
  const start = pane.dataset.start;
  let current = null;

  for (const leaf of leaves.values()) {
    if (leaf.querySelector(".ending")) {
      const again = document.createElement("button");
      again.type = "button";
      again.className = "restart";
      again.textContent = pane.dataset.restart || "Start again";
      again.addEventListener("click", () => show(start, true));
      leaf.append(again);
    }
  }

  function show(n, focus) {
    const leaf = leaves.get(String(n));
    if (!leaf) return;
    if (current) current.hidden = true;
    leaf.hidden = false;
    leaf.classList.remove("turning");
    void leaf.offsetWidth;
    leaf.classList.add("turning");
    paper.scrollTop = 0;
    current = leaf;

    for (const s of source.querySelectorAll(".src-section.current")) s.classList.remove("current");
    const block = source.querySelector(`.src-section[data-id="${leaf.dataset.id}"]`);
    if (block) {
      block.classList.add("current");
      const top = block.offsetTop - source.offsetTop - 16;
      source.scrollTo({ top: Math.max(0, top) });
    }
    if (focus) {
      const number = leaf.querySelector(".number");
      number.tabIndex = -1;
      number.focus({ preventScroll: true });
    }
  }

  pane.addEventListener("click", (event) => {
    const button = event.target.closest(".turn");
    if (button) show(button.dataset.to, true);
  });

  // The first page, without the turning animation.
  const first = leaves.get(String(start));
  if (first) {
    first.hidden = false;
    current = first;
    const block = source.querySelector(`.src-section[data-id="${first.dataset.id}"]`);
    if (block) {
      block.classList.add("current");
      source.scrollTop = Math.max(0, block.offsetTop - source.offsetTop - 16);
    }
  }
})();
