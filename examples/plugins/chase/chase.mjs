// chase: an example block plugin for Turnto (block plugin API 1).
//
// A pursuit on a track. Each round the reader and the pursuer roll two dice and add their
// speed. The higher total moves the lead one step its way; on a tie the reader loses one
// point of stamina, if the book names a stamina stat. At the escape mark the reader is
// away; at 0 the reader is caught. With a `hide` line the reader can slip away once the
// lead is 2 or more.
//
//   ::: chase
//   pursuer "The hounds" 7
//   lead    2
//   escape  4 -> safe_house
//   caught  -> captured
//   hide    -> barn
//   :::
//
// Metadata:  chase: { speed: AGILITY, stamina: STAMINA }   (stamina is optional)
//
// Dedicated to the public domain under CC0, like every Turnto example.

/** Distribution of the total of two six-sided dice: P[total]. */
const TWO_D6 = (() => {
  const p = {};
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) p[a + b] = (p[a + b] ?? 0) + 1 / 36;
  return p;
})();

/** Probabilities that the reader wins, loses or ties a round, given the two speeds. */
function round(readerSpeed, pursuerSpeed) {
  let win = 0;
  let lose = 0;
  for (const [x, px] of Object.entries(TWO_D6)) {
    for (const [y, py] of Object.entries(TWO_D6)) {
      const r = Number(x) + readerSpeed;
      const q = Number(y) + pursuerSpeed;
      if (r > q) win += px * py;
      else if (r < q) lose += px * py;
    }
  }
  return { win, lose };
}

export default {
  kind: "block",
  api: 1,
  name: "chase",

  schema: {
    params: {
      type: "object",
      required: ["pursuer", "speed", "lead", "escape"],
      properties: {
        pursuer: { type: "string", minLength: 1 },
        speed: { type: "integer", minimum: 0 },
        lead: { type: "integer", minimum: 1 },
        escape: { type: "integer", minimum: 2 },
        canHide: { type: "boolean" },
      },
      additionalProperties: false,
    },
    config: {
      type: "object",
      required: ["speed"],
      properties: { speed: { type: "string" }, stamina: { type: "string" } },
      additionalProperties: false,
    },
  },

  // ---- Validator contract ----

  parse(lines) {
    const params = { pursuer: "", speed: 0, lead: 1, escape: 2, canHide: false };
    const exits = [];
    for (const line of lines) {
      const c = line.cursor();
      const word = c.id("pursuer, lead, escape, caught or hide");
      if (word === "pursuer") {
        params.pursuer = c.string("the name of the pursuer");
        params.speed = c.int("the speed of the pursuer");
      } else if (word === "lead") {
        params.lead = c.int("the starting lead");
      } else if (word === "escape") {
        params.escape = c.int("the lead that means escape");
        exits.push({ key: "escape", target: c.target(), label: "escape" });
      } else if (word === "caught") {
        exits.push({ key: "caught", target: c.target(), label: "caught" });
      } else if (word === "hide") {
        params.canHide = true;
        exits.push({ key: "hide", target: c.target(), label: "hide" });
      } else c.fail("expected pursuer, lead, escape, caught or hide");
      c.end();
    }
    // A plain Error is reported at the first line of the block.
    if (!params.pursuer) throw new Error("a chase needs a 'pursuer' line");
    for (const key of ["escape", "caught"]) {
      if (!exits.some((e) => e.key === key)) throw new Error(`a chase needs a '${key} -> section' line`);
    }
    return { params, exits };
  },

  reads(params, config) {
    return [config?.speed, config?.stamina].filter(Boolean);
  },

  writes(params, config) {
    return config?.stamina ? [config.stamina] : [];
  },

  check(params, ctx) {
    const out = [];
    if (params.lead >= params.escape) out.push({ level: "error", message: `the lead (${params.lead}) must be lower than the escape mark (${params.escape})` });
    if (ctx.config?.speed && ctx.state[ctx.config.speed] !== "stat") out.push({ level: "error", message: `'${ctx.config.speed}' must be a stat` });
    if (ctx.config?.stamina && !ctx.ruled(ctx.config.stamina)) {
      out.push({ level: "warning", message: `ties cost ${ctx.config.stamina}, but no global rule watches it` });
    }
    return out;
  },

  /** Exact odds when the reader always runs: a gambler's ruin on the lead. The stamina cost of ties is left out. */
  odds(params, config, numbers) {
    const { win, lose } = round(numbers[config?.speed] ?? 0, params.speed);
    const decisive = win + lose;
    if (decisive === 0) return { escape: 0, caught: 0 };
    const p = win / decisive;
    const q = lose / decisive;
    const L = params.lead;
    const E = params.escape;
    const escape = Math.abs(p - q) < 1e-12 ? L / E : (1 - (q / p) ** L) / (1 - (q / p) ** E);
    return { escape, caught: 1 - escape };
  },

  // ---- Execution ----

  start(params) {
    return { lead: params.lead, round: 0 };
  },

  actions(params, config, run) {
    const out = [{ id: "run", label: { key: "run" }, dice: 4 }];
    if (params.canHide && run.lead >= 2) out.push({ id: "hide", label: { key: "hide" }, cautious: true });
    return out;
  },

  act(params, config, run, state, action, dice) {
    if (action === "hide") return { run, changes: [], log: [{ key: "hidden" }], exit: "hide" };
    const [a, b] = dice.roll(2, 6);
    const [c, d] = dice.roll(2, 6);
    const you = a + b + (state.numbers[config?.speed] ?? 0);
    const them = c + d + params.speed;
    const next = { lead: run.lead, round: run.round + 1 };
    const changes = [];
    let key = "tie";
    if (you > them) {
      next.lead++;
      key = "gain";
    } else if (you < them) {
      next.lead--;
      key = "lose";
    } else if (config?.stamina) {
      changes.push({ id: config.stamina, add: -1 });
    }
    const log = [{ key, vars: { you, them, pursuer: params.pursuer, lead: next.lead } }];
    if (next.lead >= params.escape) return { run: next, changes, log: [...log, { key: "away" }], exit: "escape" };
    if (next.lead <= 0) return { run: next, changes, log: [...log, { key: "caughtNow", vars: { pursuer: params.pursuer } }], exit: "caught" };
    return { run: next, changes, log };
  },

  view(params, config, run) {
    return {
      table: { headers: [{ key: "pursuer" }, { key: "speed" }, { key: "lead" }], rows: [[params.pursuer, String(params.speed), `${run.lead} / ${params.escape}`]], current: 0 },
      lines: [{ key: "status", vars: { lead: run.lead, escape: params.escape } }],
    };
  },

  // ---- Print rendering ----

  // A track of boxes from 0 to the escape mark; the reader ticks where the lead stands.
  typst: `
#let chase-track(lead, escape, caught, away) = {
  let cell(i) = box(width: 1.6em, height: 1.6em, stroke: 0.6pt, inset: 0pt,
    align(center + horizon, if i == lead { sym.circle.filled } else if i == 0 { caught } else if i == escape { away } else { str(i) }))
  block(above: 0.8em, below: 0.8em, stack(dir: ltr, spacing: 3pt, ..range(escape + 1).map(cell)))
}
`,

  print(params, ctx) {
    const sentences = [
      ctx.t("printed.start", { pursuer: params.pursuer, speed: params.speed, lead: params.lead }),
      ctx.t("printed.escape", { n: ctx.n("escape") }),
      ctx.t("printed.caught", { n: ctx.n("caught") }),
    ];
    if (params.canHide) sentences.push(ctx.t("printed.hide", { n: ctx.n("hide") }));
    return `#chase-track(${params.lead}, ${params.escape}, ${ctx.str("✗")}, ${ctx.str("✓")})\n${sentences.map((s) => ctx.text(s)).join(" ")}`;
  },

  rules(ctx) {
    const paragraphs = [ctx.t("rules.round", { SPEED: ctx.label(ctx.config?.speed ?? "speed") })];
    if (ctx.config?.stamina) paragraphs.push(ctx.t("rules.tie", { STAMINA: ctx.label(ctx.config.stamina) }));
    return paragraphs;
  },

  messages: {
    en: {
      title: "Chases",
      "rules.round": "In a chase, mark the lead on the track. Each round, roll two dice and add your {SPEED}; then roll two dice for your pursuer and add its speed. If your total is higher, move the mark one box towards ✓; if it is lower, one box towards ✗.",
      "rules.tie": "On a tie, lose 1 point of {STAMINA}.",
      "printed.start": "{pursuer} (speed {speed}) is after you. Your lead starts at {lead}.",
      "printed.escape": "If you reach ✓, turn to {n}.",
      "printed.caught": "If the mark reaches ✗, turn to {n}.",
      "printed.hide": "When your lead is 2 or more, you can hide instead: turn to {n}.",
      run: "Run",
      hide: "Hide",
      pursuer: "Pursuer",
      speed: "Speed",
      lead: "Lead",
      status: "Your lead: {lead} of {escape}.",
      gain: "You {you}, {pursuer} {them}: you gain ground (lead {lead}).",
      lose: "You {you}, {pursuer} {them}: they gain on you (lead {lead}).",
      tie: "You {you}, {pursuer} {them}: neither gains.",
      away: "You leave them behind.",
      caughtNow: "{pursuer} catches you.",
      hidden: "You slip out of sight.",
    },
    it: {
      title: "Inseguimenti",
      "rules.round": "In un inseguimento, segna il distacco sul percorso. A ogni round tira due dadi e aggiungi il tuo punteggio di {SPEED}; poi tira due dadi per chi ti insegue e aggiungi la sua velocità. Se il tuo totale è più alto, sposta il segno di una casella verso ✓; se è più basso, di una casella verso ✗.",
      "rules.tie": "In caso di parità perdi 1 punto di {STAMINA}.",
      "printed.start": "{pursuer} (velocità {speed}) ti insegue. Il tuo distacco parte da {lead}.",
      "printed.escape": "Se arrivi a ✓, vai al {n}.",
      "printed.caught": "Se il segno arriva a ✗, vai al {n}.",
      "printed.hide": "Quando il distacco è 2 o più, puoi invece nasconderti: vai al {n}.",
      run: "Corri",
      hide: "Nasconditi",
      pursuer: "Inseguitore",
      speed: "Velocità",
      lead: "Distacco",
      status: "Il tuo distacco: {lead} su {escape}.",
      gain: "Tu {you}, {pursuer} {them}: guadagni terreno (distacco {lead}).",
      lose: "Tu {you}, {pursuer} {them}: ti stanno raggiungendo (distacco {lead}).",
      tie: "Tu {you}, {pursuer} {them}: nessuno guadagna.",
      away: "Li lasci indietro.",
      caughtNow: "{pursuer} ti raggiunge.",
      hidden: "Sparisci alla vista.",
    },
  },
};
