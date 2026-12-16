# Turnto manual

This manual explains how to write, check, play and publish a gamebook with Turnto 0.3. The [specification](spec.md) is the complete reference: this manual is the path through it.

This manual is licensed under [CC BY-SA 4.0](LICENSE.md). The examples in it are [CC0](../examples/LICENSE.md): copy them freely into your books.

## Contents

1. [Install](#1-install)
2. [Your first book](#2-your-first-book)
3. [Sections and prose](#3-sections-and-prose)
4. [Choices](#4-choices)
5. [Game state](#5-game-state)
6. [Effects](#6-effects)
7. [Dice](#7-dice)
8. [Combat](#8-combat)
9. [Special sections](#9-special-sections)
10. [Images](#10-images)
11. [Checking a book](#11-checking-a-book)
12. [Playing and simulating](#12-playing-and-simulating)
13. [The web version](#13-the-web-version)
14. [The printed book](#14-the-printed-book)
15. [Numbers, editions and the lock file](#15-numbers-editions-and-the-lock-file)
16. [Demos and partial builds](#16-demos-and-partial-builds)
17. [Configuration](#17-configuration)
18. [Language](#18-language)
19. [Common problems](#19-common-problems)
20. [Versioning](#versioning)

## 1. Install

You need [Node.js](https://nodejs.org) 20 or later. For the printed book you also need [Typst](https://typst.app) 0.13 or later.

```
npm install -g @zeruhur/turnto
turnto --version
```

The package is `@zeruhur/turnto` (npm does not accept the plain name `turnto`); the command it installs is `turnto`.

To update, run the same command again. To try the latest changes before a release, install from GitHub: `npm install -g github:zeruhur/turnto`.

To work on Turnto itself, clone the repository and run `npm install`, then `npm run turnto -- <command>`.

If Typst is not on your path, set the `TURNTO_TYPST` environment variable to the full path of the `typst` program.

## 2. Your first book

A book is a folder with a `.turn` file and, optionally, a `turnto.toml` file with settings. Create `book.turn`:

```
---
turnto: 0.1
title: The Old Mill
author: Your Name
---

# start
@start
The mill wheel has stopped. The door creaks in the wind.

-> inside "If you want to go in"
-> leave "If you want to walk away"

# inside
@end victory
Inside, a fire is still warm. You are safe for the night.

# leave
@end death
The storm finds you on the open road.
```

Then, from that folder:

```
turnto check book.turn       # look for errors and problems
turnto play book.turn        # play it in the terminal
turnto build html book.turn  # build/book.html, playable in a browser
turnto build pdf book.turn   # build/book.pdf, ready to print
```

You never write section numbers. You name sections (`start`, `inside`), and Turnto numbers and shuffles them. In the printed book, "If you want to go in" becomes "If you want to go in, turn to **2**."

A file has three parts, in this order: the metadata between `---` lines, an optional state block, and the sections. A long book can span several files: write `@include chapter2.turn` on its own line between sections. An included file contains only sections.

## 3. Sections and prose

A section starts with `#`, a space and an id, and ends where the next one starts:

```
# broken_bridge | The broken bridge
The bridge has collapsed. The river roars below you.

A ferryman waits on the far bank.
```

- The **id** has letters, digits and underscores, and starts with a letter. Use lower case for sections.
- The **title** after `|` is optional. It appears in the web player's debug mode, not in the printed book.
- **Prose** is a small subset of Markdown: paragraphs separated by blank lines, `*italic*`, `**bold**`, bulleted lists with `*`. Write straight quotes: the printed book turns them into curly ones.
- **Comments** are lines that start with `%`. They appear in no output.
- **References**: `[[broken_bridge]]` in the prose prints the number of that section ("the rules of combat are at 12"). In the web player it is a link that shows the section without moving the reader. Use it only for information; the reader moves through choices.

Some characters at the start of a line have a meaning: `#`, `@`, `->`, `?`, `+`, `-`, `!`, `else`, `:::` and `%`. If a line of prose must start with one of them, put a backslash before it: `\- Wait!`. Dialogue that starts with a hyphen usually needs nothing, because Turnto reads `- Who goes there?` as prose: see [Common problems](#19-common-problems).

There is no conditional text in prose: "if you have the lantern, you see a door" cannot be part of a paragraph, because the printed book cannot hide words. Write it as a choice instead.

## 4. Choices

```
-> ford "If you want to wade across the river"
-> ferry "If you want to call the ferryman"
-> camp
```

A choice is `->`, the target id and an optional text. The printed book adds ", turn to N." to the text. A choice without text is a forced move: "Turn to N."

A **condition** with `?` makes a choice available only to some readers:

```
? rope -> climb "If you have a rope"
? gold >= 5 and not WET -> ferry "If you pay the ferryman"
else -> ford "Otherwise"
```

- An item or codeword on its own is true if the reader has it.
- Stats and counters are compared with `<`, `<=`, `=`, `>=`, `>`, against a number or another stat.
- Conditions combine with `not`, `and`, `or` and parentheses.
- `else` is available only when none of the conditional choices before it is; it must be the last choice. Use it whenever all choices have conditions, or a reader may get stuck.

On paper, the reader checks the condition. In the web player, a choice that is not available is hidden (or shown disabled, if you prefer: see [Configuration](#17-configuration)).

## 5. Game state

Everything the reader tracks on the character sheet is declared in the state block, after the metadata:

```
::: state
stat      SKILL    "SKILL"      1d6+6
stat      STAMINA  "STAMINA"    2d6+12
counter   gold     "gold piece" "gold pieces"  0..50  start 10
item      rope     "the rope"
item      lantern  "the lantern"
codeword  WET
inventory max 4
choose 2 of [rope, lantern]
rule      STAMINA <= 0 -> death
:::
```

| Line | Meaning |
| --- | --- |
| `stat ID "Name" VALUE` | A score. The value is a number or dice the reader rolls at the start. It cannot go below 0 or above its starting value, unless you add `min N`, `max N` or `max none`. |
| `counter ID "singular" "plural" MIN..MAX` | A number with a range, such as money or days. `start N` sets its first value (default: the minimum). |
| `item ID "name"` | Something the reader carries. The name includes its article, as it should appear in a sentence: "the rope". |
| `codeword ID` | A word the reader ticks on the sheet, to remember an event. |
| `inventory max N` | The most items the reader can carry. |
| `choose N of [...]` | The reader picks N items at the start. |
| `rule CONDITION -> ID` | A global rule, checked after every change: when the condition is true, the reader goes at once to the target. |

All state ids share one namespace, and they are case-sensitive. Write stats and codewords in upper case, by convention.

The printed book needs to say every rule in words. A rule with a single comparison gets its sentence automatically ("If your STAMINA drops to 0 or less, turn to 33 at once."). Any other rule needs a text:

```
rule WET and STAMINA <= 2 -> collapse "If you are wet and weak"
```

Turnto writes the rules page of the printed book and the character sheet from these declarations.

## 6. Effects

Effects change the state when the reader enters a section:

```
# market
+ rope
- gold 3
+ WET
- STAMINA 2
- lantern lost
The lamp seller takes your coins.
```

- `+` gives and `-` takes away. Stats and counters need a number; items and codewords take none.
- `lost` marks an item lost for good: the printed book adds "This loss is permanent.", and the validator warns if the book gives it back later.
- Effects apply in the order you write them, and each one prints where you write it: before the paragraph, after it, or between two paragraphs.
- Effects apply on every visit, as they would on paper. To give something only once, guard it with a codeword.

An effect can have a condition. Because the printed book cannot state a condition by itself, give it a text:

```
? not ROPE_TAKEN + rope "If you have not taken it yet"
? not ROPE_TAKEN + ROPE_TAKEN "If you have not taken it yet"
```

This prints "If you have not taken it yet, you take the rope." Without the text, the validator warns (W116).

Values stop at their limits: a counter never goes below its minimum, a stat never above its maximum. A cost the reader might not be able to pay is reported by the simulations (W115); guard it with a condition on the choice that leads there.

## 7. Dice

A roll is the only exit of its section:

```
! roll 2d6 <= SKILL
  pass -> safe_landing
  fail -> fall

! roll 1d6
  1-2 -> ambush
  3-6 -> quiet_road
```

- With a test (`<=` or `>=`, against a stat or a number) the roll has a `pass` and a `fail` branch.
- Without a test it is a table: the ranges must cover every possible total, with no gaps and no overlaps.
- Dice are written `NdM`, with an optional modifier: `2d6`, `1d6+2`.

The branches are indented under the roll. The printed book writes the sentence ("Roll two dice. If the total is equal to or less than your SKILL score, turn to 45. Otherwise turn to 300.") or the table.

## 8. Combat

Turnto 0.1 has one combat system, a duel with two stats. Name the stats in the metadata:

```
---
turnto: 0.1
title: The Salt Road
duel: { attack: SKILL, health: STAMINA, damage: 2, flee_cost: 2 }
---
```

A duel is a block, and it is the only exit of its section:

```
# wolves
The wolves circle you.

::: duel
enemy  "First wolf"   SKILL 7  STAMINA 6
enemy  "Second wolf"  SKILL 6  STAMINA 5
win    -> after_the_fight
flee   2 -> run_away
:::
```

Each round, the reader rolls two dice and adds their attack, then rolls for the enemy. The higher total wins the round, and the loser loses `damage` health. Enemies fight one at a time. With `flee N`, the reader can run after N rounds, at a cost of `flee_cost` health. A book with duels needs a global rule on the health stat, such as `rule STAMINA <= 0 -> death`.

The printed book explains the combat rules once, in the rules page, and shows each duel as a table with boxes to tick off the enemies' health. `turnto sim` gives the exact odds of winning each duel, for the weakest, average and strongest starting reader: use them to balance your fights.

### Other mechanics: plugins

A **block plugin** adds another kind of block, for a chase, a card draw or a combat system of your own. A plugin is a JavaScript module; the [specification](spec.md#9-combat-and-plugins) describes what it must contain. `examples/plugins/chase/` has a complete one.

Name the plugins your book uses in the metadata, with their settings under the plugin's name:

```
---
turnto: 0.1
title: The Hounds of Varrow
plugins: [chase]
chase: { speed: AGILITY, stamina: STAMINA }
---
```

Then write its block at the end of a section, like a duel:

```
::: chase
pursuer "The hounds" 8
lead    1
escape  3 -> river
caught  -> taken
:::
```

The book does not say where the code is. Give the module to Turnto when you build, on the command line or once in `turnto.toml`:

```
turnto check hounds.turn --plugin ./chase.mjs
```

```toml
[plugins]
chase = "./chase.mjs"
```

Every command then uses the plugin: `turnto check` checks its blocks and reports their odds, `turnto play` and the web version play them, `turnto build pdf` prints them and adds their rules to the rules page, and `turnto map` draws their exits. A plugin runs with all the rights of your computer, and the web version puts its code in the page: use only plugins you trust.

## 9. Special sections

Directives go on the lines right after the section header.

| Directive | Use |
| --- | --- |
| `@start` | The first section. Exactly one per book. It gets number 1. |
| `@end victory`, `@end death`, `@end other` | An ending: no exits. If the book has only one victory, it gets the last number, as in classic gamebooks. |
| `@fixed N` | Gives the section a fixed number. |
| `@front` | An unnumbered section before section 1, for the introduction or the rules of your world. |
| `@generic` | A section you reach from several places, which leads back with `-> return`. See below. |
| `@decoy` | A section no choice leads to, for readers who cheat by browsing. The validator does not report it. |
| `@only pdf`, `@only html` | The section exists only in one output. Choices that lead to it disappear from the other. |
| `@tag NAME` | A label, for demos and partial builds. |
| `@keep-together` | Asks the printed book not to split the section across two pages. |
| `@plate PATH "Caption" [bleed]` | A full-page illustration for the section. See [Images](#10-images). |

**Generic sections.** On paper there is no "go back to where you were". A generic section solves it: the printed book prints one copy for each section that leads to it, and in each copy `return` becomes the right number.

```
# shrine | The road shrine
@generic
+ STAMINA 2
You rest a while.

-> return "When you are ready to go on"
```

Each copy costs a number and space on the page, so the validator warns when a generic section is reached from too many places (W110).

## 10. Images

**Spot art** goes inside the prose, as a Markdown image with attributes:

```
![An orc with a club](art/orc.png){spot center width=40%}
```

`center`, `left` or `right`, and a width as a percentage of the text column or a length (`40mm`). In Turnto 0.1, `left` and `right` print as images on their own line. The text in brackets is the alternative text for readers who cannot see the image: write it, except for purely decorative ornaments.

**Plates** fill a whole page:

```
# dragon | The dragon
@plate art/dragon.png "The dragon rises from the water" bleed
```

The caption gets the section number ("see 147"), because in a shuffled book the plate lands between unrelated sections. A plate goes on the next page with room for it. With `bleed`, it covers the page past the trim edge.

The validator checks every image: missing files (E008), resolution below 300 dpi at the printed size (W111), plates that will be cropped because their shape differs from the page (W112), and missing alternative text (W113). Use PNG or JPEG files, inside the book folder.

## 11. Checking a book

```
turnto check book.turn
```

The report lists errors (E), warnings (W) and statistics. Errors stop the builds; warnings are problems you should look at. Each line gives the code, the file, the line, the section and an explanation. The [specification](spec.md#10-validation) lists every code.

The most useful warnings:

| Code | What it means | What to do |
| --- | --- | --- |
| W101 | No path leads to this section | Add a choice to it, mark it `@decoy`, or delete it |
| W102 | A section with no exits and no `@end` | Add exits, or make it an ending |
| W103 | A choice whose condition is never true (probable) | Check that the book gives what the condition needs, on a path that leads here |
| W104 | Readers get stuck in a loop with no way out (probable) | Add an exit that every reader can take |
| W105 | Something the reader gets, but nothing ever checks | Use it, or remove it |
| W106 | Something checked, but nothing in the book gives it | Give it somewhere |
| W109 | Only conditional choices and no `else` | Add `else`, or make sure the conditions cover every reader |
| W114 | The reader can collect a counter forever | Add a cost, or guard the gain with a codeword |
| W116 | A condition the printed book cannot state | Add a text to the conditional effect or the rule |

Warnings marked **(probable)** come from simulated games, not from a proof: Turnto plays the book many times and reports what never happened, or what went wrong. They are very likely right, but check them. The others are certain.

`turnto check` plays 1,500 games. The statistics at the end show how often each kind of player wins, dies or gets stuck, how long a game lasts, which endings are most common, which sections are most and least visited, and the odds of each duel.

### The map of the book

```
turnto map book.turn
```

writes `build/book.map.html`, a map of the whole book. Open it in a browser. Each box is a section, with its number, id and title; each arrow is a way out of it. Dashed arrows have a condition, thick ones are dice and fights, dotted ones are returns from generic sections and `[[references]]` in the text. The start has a green border, endings are filled, unreachable sections have an ochre border, and a small badge counts the warnings of a section.

Drag to move, use the wheel or two fingers to zoom, type a number or an id in the search box to go to a section. Click a section to see its text, where it leads, what leads to it, its problems and its line in the source. The **Visits** button colours each section by how often the simulated games entered it: a pale section that should matter is a section that readers rarely see.

To put the graph in a document, write it as text:

```
turnto map book.turn --format mermaid > map.mmd
turnto map book.turn --format dot | dot -Tsvg > map.svg
```

Mermaid renders on GitHub and in many editors; DOT needs [Graphviz](https://graphviz.org).

## 12. Playing and simulating

```
turnto play book.turn --seed 5
```

plays the book in the terminal: the text, the effects, the rolls and the duels round by round. Type `s` to see your sheet and `q` to quit. With the same `--seed`, the dice repeat, so you can replay a game.

```
turnto sim book.turn --runs 20000
```

plays more games than `turnto check` (10,000 by default) and prints the same report, with more reliable statistics and probable warnings. Turnto plays a third of the games with each of three policies: random, cautious (avoids losses, flees when hurt) and greedy (goes for gains). A book that the random player wins much more often than the cautious one may reward reckless play; a book where most games get stuck has a trap.

The file or folder argument is optional: in a folder with a `turnto.toml`, `turnto check` uses its `book.entry`.

## 13. The web version

```
turnto build html book.turn
```

writes `build/book.html`: one file, with the images inside, that works offline on any device. Send it, put it on a website, or open it from a phone.

The player shows the introduction and the initial choice of items, then the numbered sections with the same sentences as the printed book. It plays rolls and duels, asks what to drop when the inventory is full, saves the game in the browser, and can save it to a file and load it back. In debug mode (the Debug button, or `#debug` at the end of the address) it shows the section ids and the state, lets you jump to any section, edit the state and undo.

In `turnto.toml` you can choose whether unavailable choices are hidden or disabled, whether the dice roll themselves or the reader types the results of real dice, and whether undo is always available or only in debug mode.

## 14. The printed book

```
turnto build pdf book.turn
```

writes `build/book.typ` (the Typst source) and `build/book.pdf`. The book has a title page, the `@front` sections, a rules page written from your declarations, the character sheet with a codeword grid, and the numbered sections in order.

Set the page in the metadata:

```
page: { size: a5, bleed: 3mm }
```

Known sizes: `a4`, `a5`, `a6`, `b5`, `letter`, `digest` (5.5 x 8.5 in), `6x9in`, `5x8in` and `pocket` (4.25 x 6.87 in, the mass-market paperback). Without `page`, the book takes the size of its template, with 3 mm of bleed, which print-on-demand services such as Lulu and Amazon KDP expect.

### Templates

A template decides how the book looks. Turnto has two:

| Template | Page | Look |
| --- | --- | --- |
| `classic` | A5 | 10 pt type, centred section numbers, page numbers at the foot. The default. |
| `pocket` | 4.25 x 6.87 in | 9 pt type, and at the top outer corner of each page the range of sections on it, such as **12–15**, so the reader finds a number by flipping through the book, as in the paperback gamebooks of the 1980s. |

Choose one in `turnto.toml`:

```toml
[build]
template = "pocket"
```

or for one build: `turnto build pdf book.turn --template pocket`.

To change fonts, sizes or decorations, copy a template folder (`templates/classic` in the Turnto package) next to your book, edit `lib.typ`, and give its path: `template = "./my-template"`. The `template.json` in the folder sets the default page size, the margin, and how long a section can be before it may break across pages. The [specification](spec.md#typst-template-interface) lists the functions a template must provide.

### Sections across pages

A section number never stays alone at the foot of a page: it moves to the next page with its text. Short sections and sections marked `@keep-together` never split across two pages. Longer ones can, and a reader who turns to a section and finds it continues overleaf loses the flow.

So `turnto build pdf` runs a **layout loop**. It compiles the book, measures where every section falls, and renumbers the free sections so that fewer of them run across two pages, and fewer choices show their target on the same spread, where the reader could read ahead. It never moves the start, the victory, `@fixed` or locked numbers, and it never puts a choice and its target at adjacent numbers. Then it compiles again and keeps the new numbers only if the book is really better. A typical report:

```
Layout: split sections 23 -> 0, targets visible on the same spread 7 -> 0 (4 compilations)
```

Sections longer than a page always split; the report says how many (`I202  7 sections are split across two pages ... (7 of them longer than a page)`). Shorten them, or accept it.

The loop writes its numbers to `build/book.layout.json`. The web version, demos and `turnto lock` use them, so every output has the same numbers: **build the PDF first**, then the rest. If the book has changed since the last PDF, the other builds say so. To keep the shuffled numbers, use `--no-layout` or set `layout = false` in `[build]`. With `shuffle: none`, the loop does not run: the order is yours.

## 15. Numbers, editions and the lock file

Turnto numbers the sections every time you build: the start is 1, the only victory is the last, `@fixed` sections keep their number, and the rest are shuffled so that no choice leads to the next or previous number. The same book with the same `build.seed` always gets the same numbers, and the PDF and the web version always share them.

While you write, let Turnto renumber freely. When the book is ready to print, build the PDF one last time, so that the layout loop has its say, then lock the numbers:

```
turnto build pdf book.turn
turnto lock book.turn
```

This writes `book.numbers.lock` next to the book. From then on, sections keep their numbers, and new sections get new ones. A corrected second edition keeps the numbers of the first, so errata, reviews and walkthroughs stay valid. Keep the lock file with your book, in version control.

If you rename a section after locking, tell the lock file:

```
turnto lock rename old_id new_id
```

Otherwise the validator reports the lock file entry as stale (E007).

## 16. Demos and partial builds

Tag the sections of a free preview with `@tag demo`, then:

```
turnto build pdf book.turn --demo
turnto build html book.turn --demo
```

The demo contains only the tagged sections (and the `@front` ones). Every choice that leads out of the demo goes to a final section with the text you set in the metadata:

```
demo: { ending: "The story goes on in the full book." }
```

The demo keeps the numbers of the full book, so a reader who buys it finds the same numbers. `--only TAG` and `--exclude TAG` make other partial builds. Turnto checks the filtered book as a book of its own before building it.

## 17. Configuration

`turnto.toml`, next to the book, holds the settings of the build. Every key is optional.

```toml
[book]
entry = "book.turn"        # the file to use when no file is given

[build]
out = "build/"             # where outputs go
seed = 42                  # the seed of the shuffle and of the simulations
template = "classic"       # or "pocket", or the path to a template folder
layout = true              # the layout loop of turnto build pdf
layout_iterations = 4      # compilations the loop may try

[validate]
check_runs = 1500          # games played by turnto check
sim_runs = 10000           # games played by turnto sim
generic_copies = 5         # W110 above this many copies of a generic section
min_dpi = 300              # W111 below this resolution

[player]
unavailable_choices = "hidden"   # or "disabled"
dice = "auto"                    # or "manual"
undo = "debug"                   # or "always"

[plugins]
chase = "./plugins/chase.mjs"    # the module of each block plugin, relative to the book
```

`--plugin MODULE` on the command line adds a module, or replaces the one `turnto.toml` gives for the same plugin.

## 18. Language

Set `lang: en` or `lang: it` in the metadata. Every sentence that Turnto writes (choices, effects, rolls, rules, the sheet, the player's buttons) comes from a catalogue in that language. Your prose stays as you wrote it.

In Italian, Turnto elides the preposition before numbers read with a vowel ("vai al 12" but "vai all'8", "vai all'11", "vai all'80") and joins a preposition with an article ("a il" becomes "al"), in every sentence of the catalogue, including those you override.

There is also an [Italian translation of this manual](it/manual.md).

To change a sentence, override its key in the metadata:

```
messages:
  goto: "Go to {n}."
  item.gain: "You pick up {item}."
```

The keys and their placeholders are in the [specification](spec.md#7-printed-text-and-language) and in `src/messages.ts`.

## 19. Common problems

**A line of dialogue became an effect, or E003 says an id is not declared.** A line that starts with `+` or `-` is an effect only if it is exactly one id with an optional number. `- Who goes there?` is prose, but `- Wait` looks like an effect. Write `\- Wait`.

**W109 on a section where every reader has one of the conditions.** The validator cannot always see that your conditions cover every case. Add `else` to the last one, or rewrite them as one condition and `else`.

**W103 on a choice you know is possible.** Probable warnings come from simulations: a path that is very rare may never be played. Raise `check_runs`, or check that the path is not blocked by an earlier condition.

**The printed book shows a number with no section (W117).** A `[[reference]]` points to a section that exists only in the other output. Move the reference into a section with the same `@only`.

**E018 says a plugin has no module.** The book declares a plugin in `plugins:`, but you did not give its module. Add `--plugin ./module.mjs`, or the plugin to `[plugins]` in `turnto.toml`.

**Typst was not found.** Install Typst, or set `TURNTO_TYPST` to its path.

## Versioning

Turnto has two version numbers.

- **The tool** (`turnto --version`, `package.json`) follows [Semantic Versioning](https://semver.org/). Before 1.0, a minor version (0.2.0) can change behaviour; a patch version (0.1.1) only fixes bugs.
- **The format** (`turnto: 0.1` in every book, and the version of the IR schema) has a major and a minor number. A compiler accepts books of its own format version and older ones, and refuses newer ones (E012). A new minor format version only adds; a new major one may change the meaning of existing books.

Turnto 0.2 implements format 0.1. Every release is listed in the [CHANGELOG](../CHANGELOG.md). To make a release, raise the version in `package.json`, add its section to the CHANGELOG and merge the change into `main`: the release workflow sees a version with no tag, tests the code, creates the tag `vX.Y.Z`, publishes a GitHub release with the package, and publishes the same package [on npm](https://www.npmjs.com/package/@zeruhur/turnto), with provenance. A tag `vX.Y.Z` pushed by hand also starts a release, if it matches `package.json`.
