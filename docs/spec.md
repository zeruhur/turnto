# Turnto specification, v0.1

Format version 0.1, implemented by Turnto 0.2.0. The MVP was Turnto 0.1.0. Author: Roberto Bisceglie. For a guide to writing books, see the [manual](manual.md).

This document is licensed under [CC BY-SA 4.0](LICENSE.md). Code examples in this document and in the `examples/` folder are dedicated to the public domain under [CC0 1.0](../examples/LICENSE.md).

## Contents

1. [Purpose and principles](#1-purpose-and-principles)
2. [MVP scope](#2-mvp-scope)
3. [File structure and declarations](#3-file-structure-and-declarations)
4. [Sections, prose and references](#4-sections-prose-and-references)
5. [Instructions](#5-instructions)
6. [Execution semantics](#6-execution-semantics)
7. [Printed text and language](#7-printed-text-and-language)
8. [Images](#8-images)
9. [Combat and plugins](#9-combat-and-plugins)
10. [Validation](#10-validation)
11. [Pipeline and stack](#11-pipeline-and-stack)
12. [Contracts between components](#12-contracts-between-components)
13. [Web player](#13-web-player)
14. [MVP acceptance criteria](#14-mvp-acceptance-criteria)
15. [Complete example](#15-complete-example)
16. [Decisions and open questions](#16-decisions-and-open-questions)
17. [Appendix: grammar](#appendix-grammar)

## 1. Purpose and principles

Turnto is a markup language that describes a gamebook once. A compiler turns it into a printed book, with numbered and shuffled sections, and into a version that can be played in a browser. Before it generates anything, a validator checks the section graph and the game state.

**Principles**

1. **Print first.** Every construct has a printed form. If a construct cannot be printed, the compiler reports an error.
2. **Prose at the centre.** A source file reads like a text. Instructions go on their own lines, each with a prefix.
3. **Declared, typed state.** No variable comes into existence inside the text. Every element of the state has a place on the reader's character sheet.
4. **One semantics.** The same evaluator serves the validator, the web player and the simulations.
5. **Small core.** Game-specific mechanics come as plugins. The only exception in the MVP is the duel (see [section 9](#9-combat-and-plugins)).
6. **English keywords.** The markup uses English keywords. Printed sentences come from localised message catalogues.

### Prior art

Numbering and shuffling sections is a solved problem. As far as an initial search shows, no existing tool validates the game state or lays out the book under constraints. Turnto adds something new on these two points.

| Tool | What it does | What it does not do |
| --- | --- | --- |
| [Pangamebook](https://github.com/lifelike/pangamebook) | Pandoc filter: shuffles and numbers sections, writes the graph as DOT | Page layout: the author considers it out of scope ([discussion](https://intfiction.org/t/pangamebook/52856)) |
| [gamebookformat](https://github.com/antlas1/gamebookformat) (by Pelle Nilsson) | Its own markup, output for print, ebook and HTML, DOT graph | State validation |
| [AsciiHero](https://mrombout.github.io/asciihero) | AsciiDoc extension with shuffling and templates | Still a draft |
| [gamebooklib](https://www.ctan.org/tex-archive/macros/latex/contrib/gamebooklib) | LaTeX package, "jukebox" shuffling that avoids adjacent references | State, digital output |
| [Gordian Book](https://intfiction.org/t/gordian-book-a-tool-for-turning-twine-games-into-pdf-cyoa-games/68594) | Converts Twine games to PDF | The source stays Twine, which is designed for the screen |

**What Turnto takes from gamebookformat.** Since 2020 gamebookformat is in the public domain (CC0). Its code (Python 2.7, archived repository) is not reused, but several of its ideas are: the section number map, sections copied once for each place that leads to them, the "otherwise" case, filtered builds, the initial choice of items, permanently lost items and decoy sections. Turnto also reuses three concrete things: its examples with their expected output as a first test corpus, an importer for the `.gamebook` format (after the MVP), and the logic of its HTML player as a reference.

## 2. MVP scope

The MVP compiles a Turnto source into a printable PDF and a playable HTML file, with static validation, simulations and combat. The layout loop, full state exploration and external plugins come later.

| Feature | In the MVP | After the MVP |
| --- | --- | --- |
| Parser, IR, complete grammar | Yes | |
| Static analysis | Yes: all errors (E), plus W101, W102, W105, W106, W107, W109 to W114 | |
| State analysis | Estimated with simulations: W103, W104, W108, W115 reported as "probable" | Full exploration, with certain warnings |
| Combat | Duel in the core, built on the plugin contract | External block plugins (done: see [section 9](#9-combat-and-plugins)) |
| Numbering | Jukebox shuffle, `@fixed`, number lock file; `turnto build pdf` reports split sections (I202) | Layout loop (I202 to I205) |
| Full-page plates | Float to the next page with room after the section; with `bleed` the image covers the page | `facing`, guaranteed `near`, filler images |
| Spot art | `center` and block images | Text that wraps around the image |
| `@generic`, `else`, `lost`, `choose`, `@decoy`, `@only`, `@front`, `--demo`, `--only`, `--exclude` | Yes | |
| `@keep-together` | Yes, as an unbreakable block in Typst | Weighed by the layout loop |
| HTML player | Yes (see [section 13](#13-web-player)) | Gallery of unlocked plates |
| Print template | One: `classic`, in English and Italian | More templates |
| `.gamebook` importer, language server, Obsidian plugin | No | Yes |

## 3. File structure and declarations

A file has three parts, in this order: metadata, the state block, the sections. Text before the first section, other than metadata and the state block, is an error (E015). A book can span several files, joined with `@include chapter2.turn` on its own line between sections. An included file contains sections only: no metadata and no state block. Source files use the `.turn` extension. The command-line tool is `turnto`.

### Metadata

```
---
turnto: 0.1
title: The Bridge over the Varno
author: Roberto Bisceglie
lang: en
shuffle: jukebox
---
```

The metadata block is YAML. `turnto` is the version of the format. The compiler rejects a file with a newer major or minor version than its own (E012) and warns about older ones. The metadata describes the book. Build and validation settings go in `turnto.toml` (see [section 12](#12-contracts-between-components)).

| Key | Required | Values | Default |
| --- | --- | --- | --- |
| `turnto` | Yes | Format version, for example `0.1` | |
| `title` | Yes | Text | |
| `author` | No | Text | |
| `lang` | No | `en` or `it` in the MVP. Selects the message catalogue. | `en` |
| `shuffle` | No | `jukebox` (avoids adjacent references), `random`, `none` (numbers in source order) | `jukebox` |
| `page` | No | `{ size, bleed }`, for example `{ size: a5, bleed: 3mm }` | Set by the template |
| `plates` | No | `{ near: N }` | `{ near: 4 }` |
| `fillers` | No | List of image paths (after the MVP) | `[]` |
| `duel` | If the book has duels | See [section 9](#9-combat-and-plugins) | |
| `messages` | No | Message overrides, by key (see [section 7](#7-printed-text-and-language)) | |
| `demo` | No | `{ ending: "text" }`, the ending text of a demo build | Template text |
| `plugins` | No | Names of the block plugins the book uses (see [section 9](#9-combat-and-plugins)) | `[]` |
| A plugin name | If the plugin has a config schema | The settings of a declared plugin, for example `chase: { speed: AGILITY }` | |
| `draft_targets` | No | Reserved to whole-book backends with `--draft` (see [section 9](#9-combat-and-plugins)) | |

Unknown keys are an error (E015), so that a typo does not pass silently.

### State block

Every element of the state is declared here, with a type. The validator rejects any reference to an undeclared element (E003). All state ids share one namespace: an item and a codeword cannot have the same id. Ids are case-sensitive. By convention, `stat` and `codeword` ids are upper case.

```
::: state
stat      SKILL    "SKILL"      1d6+6
stat      STAMINA  "STAMINA"    2d6+12
counter   gold     "gold piece" "gold pieces"  0..50  start 10
item      rope     "the rope"
item      lantern  "the lantern"
inventory max 8
codeword  WET
codeword  BRIDGE_SEEN
rule      STAMINA <= 0 -> death
:::
```

| Type | Values | Printed form | Digital form |
| --- | --- | --- | --- |
| `stat` | Integer, with a display name and an initial value (a number or a dice roll, made by the reader at the start of the game). Minimum 0, maximum equal to the initial value as rolled, unless `min` and `max` are given (`max none` removes the limit). | Box with "initial" and "current" on the sheet | Bar or number in the side panel |
| `counter` | Integer in a closed range, with singular and plural display names. Starts at `start`, or at the lower bound if `start` is missing. | Number box, updated in pencil | Number in the side panel |
| `item` | Present or absent, with the display name as it appears in a sentence, article included | Line in the inventory | Inventory list |
| `codeword` | True or false. The display name is the id. | Tick box in the codeword grid | Codeword list |
| `inventory max` | Maximum number of items | Numbered lines on the sheet | Warning when the inventory is full |
| `rule` | Global condition with a target section, and an optional text: `rule WET and STAMINA <= 2 -> collapse "If you are wet and weak"`. A single comparison with a number needs no text ("If your STAMINA drops to 0 or less, turn to 33 at once."); any other condition does (W116). | Paragraph in the rules of the book | Checked after every effect |

**Printability rule.** The reader must be able to track the state with a pencil. So there are no strings, no decimal numbers and no counters without a range. A `counter` without a range is an error (E004).

**Initial choice.** The reader can choose part of the starting equipment.

```
choose 2 of [rope, lantern, sword, rations]
```

Every id in the list must be a declared `item`. Print: "Choose 2 of the following items" in the rules at the start of the book. Digital: a character creation screen. The validator treats each combination as a different initial state (6 in this example).

## 4. Sections, prose and references

A section starts with `# id` and ends where the next section starts. The id is the name the author uses. The section number is assigned only at compile time.

```
# broken_bridge | The broken bridge
@tag chapter1

The bridge has collapsed. The river roars below you.
```

- **Id:** letters, digits and underscore, starting with a letter. Unique in the whole book. By convention, section ids are lower case.
- **Title** after `|`: optional. Used by the web player and for debugging. It is not printed unless the template asks for it.
- **Directives** immediately below the header, with the `@` prefix (see [section 5](#5-instructions)).
- **Prose:** a subset of Markdown. Paragraphs, italic, bold, bulleted lists with `*`, images. No headings inside a section, because `#` opens a new section.
- **Comments:** lines that start with `%`. They do not go into any output.

### References in prose

`[[id]]` inside the text becomes the section number. In the web player it is a clickable link. It is only for informative references, for example "the combat rules are at [[combat_rules]]". Navigation always goes through instructions, because the web player must know which choices exist. The validator warns if a `[[id]]` is the only way to reach a section (W107). A `[[id]]` cannot point to a generic section, because a generic section has no single number (E013).

**No conditional text.** A sentence such as "if you have the lantern, you see a door" cannot be part of the prose. On paper it must become a choice: "If you have the lantern, turn to 212". The markup forces the author to write it that way, so the book and the web version stay identical.

### Generic sections and return

On paper, "go back to where you were" does not exist. A section marked `@generic` can use `return` as a target.

```
# merchant | The merchant
@generic
A merchant shows you his wares.

-> return "If you buy nothing"
```

In the web player, `return` goes back to the section the reader came from. In print, the compiler makes one copy of the section for each section that leads to it, and in each copy `return` becomes the correct number. Each copy uses a number and space on the page, so the validator warns when the copies exceed a threshold (W110).

Restrictions in v0.1, all reported as E013:

- `return` is allowed only inside a generic section.
- A generic section cannot lead to another generic section.
- A generic section cannot have `@start`, `@fixed` or `@front`, and cannot be the target of `[[id]]`.

### Front matter sections

A section marked `@front` holds the introduction or the rules of the book. It is printed before section 1, without a number, in source order, and it is not shuffled. It is not part of the section graph, so it cannot have exits or effects (E009). The web player shows the front sections before the first section of play.

```
# how_to_play | How to play
@front
Roll one die and add 6: this is your SKILL...
```

## 5. Instructions

An instruction takes one line and starts with a prefix. Choices appear to the reader in the order in which they are written. Effects apply when the reader enters the section, in the order in which they are written (see [section 6](#6-execution-semantics)). The printed sentence comes from the message catalogue: the author writes only the variable part.

### Choice: `->`

```
-> ford "If you want to wade across the river"
```

Print: "If you want to wade across the river, turn to **212**." Without quoted text, the choice is a forced move: "Turn to **212**."

### Condition: `?`

A condition comes before a choice or an effect.

```
? rope -> climb "If you have a rope"
? not WET and gold >= 5 -> ferry "If you pay the ferryman"
? SKILL >= 9 -> jump "If your SKILL score is 9 or more"
```

An item or codeword id on its own is true if the reader has it. `stat` and `counter` ids are compared with `<`, `<=`, `=`, `>=`, `>`. Conditions combine with `not`, `and`, `or` and parentheses; `and` binds more tightly than `or`. On paper the reader checks the condition. In the web player an unavailable choice is hidden or disabled, depending on a setting.

### Otherwise: `else`

```
? rope -> climb "If you have a rope"
? gold >= 5 -> ferry "If you pay the ferryman"
else -> ford "Otherwise"
```

Print: "Otherwise, turn to **88**." In the web player the `else` choice appears only if none of the conditional choices before it is true. `else` must be the last choice of the section and must follow at least one conditional choice (E009). A section with only conditional choices should end with `else`, or the reader can get stuck (W109).

### Effects: `+` and `-`

```
+ rope
+ WET
+ gold 5
- STAMINA 2
- lantern
? not ROPE_TAKEN + rope "If you have not taken it yet"
```

The kind of effect comes from the declared id, so the line does not repeat the type. Items and codewords take no number; stats and counters require one (E010). Print: "You take the rope.", "Note the codeword WET.", "Lose 2 STAMINA points." An effect can have a condition, as in the last line. A conditional effect needs a text for its condition, because the printed book cannot state a condition on its own: it prints "If you have not taken it yet, you take the rope." Without the text the validator warns (W116).

**Effects and prose.** Many languages write dialogue with a hyphen at the start of a line ("- Who goes there?"). So a line that starts with `+` or `-` is an effect only if the rest of the line has the exact shape of an effect: one id, then an optional number, then an optional `lost`. Any other line is prose. A line with the shape of an effect but an undeclared id is an error (E003): a one-word line of dialogue such as "- Wait" must start with `\` to be read as prose. Bulleted lists in prose use `*`.

An item removed with `- lantern lost` is lost for good. The printed text adds "This loss is permanent.", and the validator warns if the book makes the item available again (W108).

### Roll: `!`

```
! roll 2d6 <= SKILL
  pass -> safe_landing
  fail -> fall

! roll 1d6
  1-2 -> ambush
  3-6 -> quiet_road
```

A roll with a test has `pass` and `fail` branches. The test compares the total with a stat or a number; the MVP supports `<=` and `>=`. Print: "Roll two dice. If the total is equal to or less than your SKILL score, turn to **45**. Otherwise turn to **300**." A roll without a test has range branches, and the ranges must cover every possible result without overlaps (E005). The indented lines are the branches.

### Directives: `@`

| Directive | Effect |
| --- | --- |
| `@start` | Starting section. Exactly one per book (E016). |
| `@fixed 400` | Fixed number, excluded from the shuffle. The number must be within the total number of sections and used only once (E014). |
| `@end victory` | Ending. Types: `victory`, `death`, `other`. A section with no exits must have it, and an ending cannot have exits (E009). |
| `@front` | Unnumbered introduction or rules section, printed before section 1 (see [section 4](#4-sections-prose-and-references)) |
| `@generic` | Reusable section, with `return` as a target. In print it is copied once for each section that leads to it. |
| `@decoy` | Trap section for readers who cheat. No choice leads to it, and the validator does not report it as unreachable. |
| `@only pdf` | The section exists only in that output (`pdf` or `html`). See [section 11](#11-pipeline-and-stack) for numbering. |
| `@tag name` | Label for filters, statistics and partial builds (`@tag demo` for previews) |
| `@keep-together` | Asks the layout not to split the section across two pages (strong constraint) |
| `@plate path "caption" options` | Full-page plate attached to the section (see [section 8](#8-images)) |

## 6. Execution semantics

The reader on paper, the web player, the validator and the simulations all follow the same model. A game is a sequence of section entries, and each entry follows a fixed order.

### Order of evaluation on entering a section

1. **Effects**, in the order in which they are written. An effect with a condition is evaluated when its turn comes, on the state at that moment.
2. **Global rules**, checked after every change of state, including each round of a duel. The first rule that is true, in declaration order, goes straight to its target, and the remaining effects do not apply.
3. **Ending.** If the section has `@end`, the game ends here.
4. **Roll or duel.** If the section has one, its result is the only exit. A section with `!` or `::: duel` cannot have other choices (E009).
5. **Choices.** Conditions are evaluated on the state after the effects. `else` is available only if none of the conditional choices before it is true.

### Repeated visits

Effects apply on every visit, as they do on paper. For an effect that must apply only once, the author uses a codeword as a guard (`? not ROPE_TAKEN + rope "If you have not taken it yet"`). The validator warns about loops that let the reader farm a counter (W114).

### Limits

| Case | Behaviour |
| --- | --- |
| `counter` or `stat` above its maximum | Stops at the maximum |
| `counter` or `stat` below its minimum | Stops at the minimum. The validator warns if this happens in a reachable state, because it is usually an unchecked cost (W115). |
| `+` of an item the reader already has, or of a codeword already noted | No effect |
| `-` of an item the reader does not have | No effect |
| `+` of an item with a full inventory | The reader can drop an item to take the new one, or leave it. The player asks after the effects of the section, before the exits. In simulations, the choice policy decides. |
| `return` | Goes back to the last non-generic section visited. One level only. |

### Dice

Notation `NdM` with an optional modifier: `2d6`, `1d6+2`, `2d6-1`. The web player rolls automatically, or accepts the result of physical dice (setting). Simulations use a seeded random number generator.

## 7. Printed text and language

Every instruction becomes a printed sentence, taken from a message catalogue for the language of the book (`lang`). The author can override any message in the metadata (`messages:`) or in a file such as `messages.en.toml`.

**Display names.** The catalogue knows nothing about gender or articles, so display names come ready-made from the declarations:

- `item`: the name with its article, as it appears in a sentence ("the rope").
- `counter`: singular and plural ("gold piece", "gold pieces"). The template picks one by number.
- `stat`: the name ("STAMINA"). The unit "point" or "points" comes from the catalogue.
- `codeword`: the id itself.

Catalogue sentences avoid gender agreement. In Italian, for example, "al tuo punteggio di ABILITÀ" works for every stat, while "alla tua ABILITÀ" does not.

**Italian contractions.** After filling the placeholders of an Italian sentence, the catalogue applies two rules of the language, to its own sentences and to the ones the author overrides. A preposition followed by an article becomes one word ("a il tuo punteggio" becomes "al tuo punteggio"; also `da`, `di`, `in`, `su` with `il`, `lo`, `la`, `i`, `gli`, `le`). And `al`, `dal`, `del`, `nel`, `sul` elide before a number whose Italian name starts with a vowel: 1, 8, 11, 80 to 89, 800 to 899, and the thousands of those ("vai al 12", but "vai all'8", "vai all'11", "vai all'80").

| Key | English | Italian |
| --- | --- | --- |
| `choice` | {text}, turn to {n}. | {testo}, vai al {n}. |
| `goto` | Turn to {n}. | Vai al {n}. |
| `else` | Otherwise, turn to {n}. | Altrimenti, vai al {n}. |
| `item.gain` | You take {item}. | Prendi {item}. |
| `item.lose` | You lose {item}. | Perdi {item}. |
| `item.lost` | This loss is permanent. | Questa perdita è definitiva. |
| `codeword.gain` | Note the codeword {CODEWORD}. | Annota la parola chiave {CODEWORD}. |
| `codeword.lose` | Cross out the codeword {CODEWORD}. | Cancella la parola chiave {CODEWORD}. |
| `counter.gain` | You gain {n} {unit}. | Ottieni {n} {unità}. |
| `counter.lose` | You lose {n} {unit}. | Perdi {n} {unità}. |
| `stat.gain` | Restore {n} {STAT} {point/points}. | Recuperi {n} {punto/punti} di {STAT}. |
| `stat.lose` | Lose {n} {STAT} {point/points}. | Perdi {n} {punto/punti} di {STAT}. |
| `roll.test.le` | Roll {dice}. If the total is equal to or less than {target}, turn to {n1}. Otherwise turn to {n2}. | Tira {dadi}. Se il risultato è minore o uguale a {target}, vai al {n1}. Altrimenti vai al {n2}. |
| `roll.test.ge` | Roll {dice}. If the total is equal to or more than {target}, turn to {n1}. Otherwise turn to {n2}. | Tira {dadi}. Se il risultato è maggiore o uguale a {target}, vai al {n1}. Altrimenti vai al {n2}. |
| `roll.target.stat` | your {STAT} score | il tuo punteggio di {STAT} |
| `roll.table` | Roll {dice} and check the table. | Tira {dadi} e consulta la tabella. |
| `plate.caption` | {caption} (see {n}) | {didascalia} (vedi {n}) |
| `cond.effect` | {text}, {effect} | {text}, {effect} |
| `rule.cmp.<=` (and `<`, `=`, `>=`, `>`) | If your {STAT} drops to {v} or less, turn to {n} at once. | Se {STAT} scende a {v} o meno, vai subito al {n}. |
| `rule.counter.>=` (and the other comparisons) | If you reach {v} {unit} or more, turn to {n} at once. | Se arrivi a {v} {unit} o più, vai subito al {n}. |
| `rule.text` | {text}, turn to {n} at once. | {text}, vai subito al {n}. |
| `end.victory`, `end.death`, `end.other` | The End. | Fine. |

When the target of a roll test is a number, `{target}` is the number itself. Dice counts are written as words up to three ("one die", "two dice", "three dice") and as digits above three. The complete catalogue, with the messages for duels, rules, the character sheet and the web player, is in `src/messages.ts`.

## 8. Images

Turnto has two kinds of image, because on paper they behave in opposite ways. Spot art flows with the text of the section. A full-page plate takes a whole page, so it is part of the layout problem.

### Spot art

A Markdown image with attributes, inside the prose of a section.

```
![An orc with a club](art/orc.png){spot right width=35%}
![](art/ornament.png){spot center width=20%}
```

| Attribute | Values | Effect |
| --- | --- | --- |
| Alignment | `left`, `right`, `center` | `left` and `right`: the text wraps around the image. `center`: the image stands alone on its line (ornaments, section endings). |
| `width` | Percentage of the column, or a length (`40mm`) | Printed width. The height follows the aspect ratio. |
| Alternative text | The text in `[ ]` | Required in the web player, for accessibility. A decorative ornament can leave it empty. |

Typst does not wrap text around an image natively. External packages exist for this: the prototype must check whether they are good enough. If they are not, `left` and `right` become block images, with a warning. In the MVP, `left` and `right` are always block images.

A section with spot art weighs more in the layout. If the section also has `@keep-together`, the layout treats it as a single block.

### Full-page plates

A directive attaches the plate to its section.

```
# dragon_rises | The dragon
@plate art/dragon.png "The dragon rises from the water" bleed facing
```

| Option | Effect |
| --- | --- |
| `bleed` | The image runs past the trim edge. Without `bleed` the image stays inside the margins. |
| `facing` | The plate goes on the page facing the section, on the same spread. This is the strongest constraint. |
| `near` | The plate goes within N pages of the section (default; N is set in the metadata) |
| Caption | The quoted text. The template adds the number: "The dragon rises from the water (see 147)". |

Three rules for print:

- **The caption always carries the section number.** In a shuffled book the plate lands between unrelated sections. The number tells the reader which section it belongs to.
- **The position of a plate is part of the layout loop.** The cost counts plates far from their section and blank pages. For a `facing` plate, the numbering can move the section itself.
- **Blank pages get filled.** If the layout leaves an empty page (because of a `@keep-together` section or a `facing` plate), it uses a filler image. Filler images are declared in the metadata.

```
---
page: { size: a5, bleed: 3mm }
plates: { near: 4 }
fillers: [art/fill-1.png, art/fill-2.png, art/fill-3.png]
---
```

In the MVP a plate is a float: Typst puts it on the next page with room for it, so the text goes on around it without a blank half page. `facing` and fillers are not supported yet.

**In the web player.** Spot art appears inside the text. A plate appears large when the reader enters its section. Filler images do not appear.

**Outside sections.** The cover, the frontispiece and the images in the rules go in the front matter of the book, outside the shuffle. Their markup comes with the front matter, in a later version.

## 9. Combat and plugins

A **block plugin** adds a block to the format: `::: NAME ... :::`, at the end of a section, where a roll or a duel would stand. The duel is the first block plugin: it is built into Turnto, and it uses the same contract as the plugins that authors write. Plugins combine with the rest of the book: the core parses the book, checks it, numbers it, prints it and plays it, and calls the plugin only for its blocks.

```
::: duel
enemy  "Orc"     SKILL 7  STAMINA 8
enemy  "Goblin"  SKILL 5  STAMINA 4
win    -> orc_defeated
flee   2 -> escape
:::
```

### Declaring and loading a plugin

A book never chooses the code that runs. It only names the plugins it uses; the person who compiles the book says where their modules are.

- **In the book.** The metadata lists the plugins, `plugins: [chase]`. The settings of a plugin go under a metadata key with the plugin's name, for example `chase: { speed: AGILITY, stamina: STAMINA }`. Such a key is allowed only for a declared plugin; any other unknown key is still E015.
- **On the command line.** `--plugin MODULE` gives a module path or an installed package name, resolved from the working directory as Node's `require.resolve` does. The option can be repeated, and works with every command that reads a book.
- **In `turnto.toml`.** The `[plugins]` table maps a name to a module, resolved from the folder of the book: `chase = "./plugins/chase.mjs"`. The key must be the name of the plugin the module gives (E018 otherwise).
- When `--plugin` and `[plugins]` give the same plugin, the module from the command line wins. Two `--plugin` modules that give the same plugin, a module that cannot be found, and a declared plugin with no module are E018. A module for a plugin the book does not declare is E018 too, so that a typo in `plugins:` does not pass silently.

**Only load trusted modules.** The tools run them with all the rights of Node, and the web version includes them in the page.

A module whose default export is not a block plugin (`kind: "block"`) is treated as an experimental whole-book backend (see below).

### The plugin contract

The default export of the module is an object with `kind: "block"` and `api: 1`. The TypeScript types are `BlockPlugin` and its companions, exported by the package from `src/plugins/contract.ts`. The object has five parts.

| Part | Members | What it does |
| --- | --- | --- |
| Identity | `name` | The block name and the metadata key of its settings: lowercase letters, digits and hyphens, and not a block of the core (`duel`, `state`) |
| Schema | `schema.params`, `schema.config` | JSON Schemas (draft 2020-12) for what `parse` returns and for the settings in the metadata. `config` is optional; with it, the settings are required |
| Validator contract | `parse`, `reads`, `writes`, `check?`, `odds?` | Reads the block, says which state it reads and changes, checks it, and gives the exact odds of its exits |
| Execution | `start`, `actions`, `act`, `view` | Plays the block in the terminal, in the web version and in the simulations |
| Print rendering | `typst`, `print`, `rules?` | The block in the printed book and its rules on the rules page |
| Text | `messages` | Sentences by language: `en` is required, `it` is optional and falls back to `en` |

Without `parse`, `reads` or `writes` the plugin has no validator contract: E006. Any other missing or malformed part is E017. The validator contract is the critical part: without it the checks cannot know where a block leads, and state analysis would stop there.

**Pure functions.** The same object runs in the compiler, in the simulations, in the terminal and in the web page. Every function receives data and returns data. A plugin does not change the game state, the page or the files: it returns changes, and the core applies them.

**Exits by key.** A plugin never names section ids while the game runs. `parse` returns each exit with a key that is unique in the block (`escape`, `caught`), its target section and a short label for maps and reports. The core keeps the targets. It renumbers sections, filters demos and draws the map without the plugin, and `act` and `print` refer to exits only by key.

#### Validator contract

- `parse(lines, context)` reads the lines of the block. Each line has its `text`, its position and a `cursor()` that reads the tokens of the line with the rules of the parser: `id`, `int`, `string`, `optString`, `isWord`, `isOp`, `expectWord`, `expectOp`, `target` (an arrow and a section id), `end` and `fail`. `context` gives the section id and the settings. `parse` returns `{ params, exits }`. A cursor error is E000 at the line and column of the token; any other exception is E000 at the first line of the block. A block with no exit, or with two exits with the same key, is E000.
- `reads(params, config)` and `writes(params, config)` list the state ids that the block reads and changes. Undeclared ids are E003. W105 and W106 count them as checks and effects.
- `check(params, context)` is optional. `context` gives the settings, the kind of each declared state element and `ruled(id)`, which is true when a global rule watches the id. It returns problems: an `error` is E019, a `warning` is W118.
- `odds(params, config, numbers)` is optional. It returns the exact probability of each exit key for a reader with the given stats and counters. The report gives these odds for the lowest, average and highest starting stats, as it does for duels. Keys that `odds` does not return are not reported.

The core checks `params` against `schema.params` and the settings against `schema.config` before `check` runs. A mismatch, or missing settings when `schema.config` exists, is E019.

#### Execution

The block starts when the reader enters its section, after the effects and the global rules of the section.

- `start(params, config, state)` returns the run state of the block. It must be plain JSON: the web version saves it with the game.
- `actions(params, config, run, state)` lists what the reader can do now. Each action has an `id`, a `label` (a message), and optionally `cautious: true` for the safe action and `dice: N` when it rolls N six-sided dice. With no action, the game is stuck.
- `act(params, config, run, state, action, dice)` plays an action. `dice.roll(count, sides)` returns the faces; the core passes seeded dice to simulations and recorded dice to tests, and the reader's own results with manual dice. It returns the new `run`, a list of `changes` (`{ id, add }` for stats and counters, `{ id, set }` for items and codewords), `log` messages, and the key of an `exit` when the block is over.
- `view(params, config, run, state)` returns what the reader sees: an optional `table` (headers as messages, rows as text, the current row) and optional `lines` (messages).

The core applies the changes as effects, keeping stats and counters within their limits. Then it runs the global rules, which take precedence: a death rule ends the game even if the action also took an exit. Then it follows the exit, if any.

`state` is a read-only view with `numbers`, `maxima`, `items` and `codewords`. Messages are `{ key, vars }`; the core translates them (see Text below).

**Simulations.** The simulated players act through `actions` and `act`: random picks any action, cautious picks the first action marked `cautious` when there is one, greedy picks the first action that is not.

#### Print rendering

- `typst` holds the Typst definitions of the plugin. The compiler writes them after the template, once per book. Every name defined with `#let` starts with `NAME-`, so that plugins and templates do not clash (E017 otherwise).
- `print(params, context)` returns the Typst markup of the block. `context` gives the settings and helpers: `n(key)`, the printed number of an exit; `t(key, vars)`, a translated sentence; `label(id)`, the printed name of a state element; `text(sentence)`, a sentence as Typst markup with section numbers in bold; and `str(value)`, a Typst string literal.
- `rules(context)` is optional. It returns paragraphs for the rules page, printed once under the title `NAME.title` when the book has at least one such block.

#### Text

Plugin sentences use the placeholders of the core catalogue, such as `{n}` and `{STAMINA}`. A message key `k` of plugin `NAME` is looked up as `NAME.k`: in the book's `messages`, then in the plugin's sentences in the book's language, then in English, and then as the core key `k`. Authors override plugin sentences in `messages`, as they do for the core. The key `label:ID` gives the printed name of a state element, for example in table headers.

### The web version

`turnto build html` includes the modules of the plugins the book uses in the page, bundled with esbuild. A module that cannot be bundled for the browser (for example one that imports `node:fs`) stops the build. The page has no external resources, so every plugin adds its own size to it. With manual dice, an action with `dice: N` asks the reader for N results.

### The duel

The duel keeps its syntax and its own exit type in the IR (`duel`), so 0.1 books and tools that read the IR see no change. The core parses it and checks it (E009, E010, E011, E015); everything else goes through the built-in duel plugin. Its settings are the `duel` metadata key, and its sentences are the `duel.*` and `ui.*` keys of the core catalogue.

Stat names are not hard-coded: the metadata says which stats the duel uses.

```
duel: { attack: SKILL, health: STAMINA, damage: 2, flee_cost: 2 }
```

1. Enemies fight one at a time, in the order in which they are written.
2. In each round the reader rolls 2d6 and adds their attack score. Then the reader rolls 2d6 for the enemy and adds the enemy's attack score.
3. The higher total wins the round, and the other side loses `damage` health points. On a tie, nobody loses points.
4. The duel ends when the last enemy reaches 0 (exit `win`), or when the reader's health triggers the global death rule.
5. With `flee N`, after N rounds (counted from the start of the duel, across enemies) the reader can flee. The reader loses `flee_cost` health points and goes to the given section.

**Print:** a table of enemies with names, scores and boxes to track health, followed by the instructions from the catalogue. **Player:** a round-by-round screen, with automatic or manual dice. **Validator:** the probability of winning is computed exactly, with a Markov chain over pairs of (reader health, enemy health). The report gives the probability for each duel at the minimum, average and maximum starting stats. A book with duels must have a global death rule on the health stat (E011). The cautious simulated player flees when health falls to a third.

### A complete plugin

`examples/plugins/chase/` holds a chase plugin, a book that uses it and the `turnto.toml` that loads it. The reader and the pursuer roll each round; the lead moves toward escape or capture, and with a `hide` line the reader can slip away once the lead is 2 or more.

```
::: chase
pursuer "The hounds" 8
lead    1
escape  3 -> river
caught  -> taken
hide    -> barn
:::
```

### Experimental: whole-book backends (API 1)

A **backend** is different from a block plugin: it replaces the core for one book. It parses the source, checks it and builds the web version. It exists to try game systems that do not fit in a block.

```
turnto check book.turn --plugin ./index.mjs
turnto build html book.turn --plugin ./index.mjs
```

- The CLI treats a module as a backend when its default export is not a block plugin. A backend must be the only module: it works only with `turnto check` and `turnto build html`, and accepts only the optional `--draft` flag.
- The book declares exactly one plugin in its metadata, `plugins: [name]`. The metadata is read with the rules of the parser (blank and comment lines may come first). Without exactly one name: E018, before any code is imported.
- The module's default export implements `Backend` (exported by `src/plugins/loader.ts`): `api: 1`; `name`, lowercase letters, digits and hyphens; `blocks`, a non-empty list of distinct block names prefixed with the name (`name-...`); `schema`, a non-empty JSON Schema object; `typst`, the source of its Typst functions; and the functions `parse(source, entry, context)`, `check(book)` and `html(book)`. A module without all of them: E017. A name different from the one the book declares: E018.
- `check` returns a report with `blocked` (a number) and `warnings` (strings), and may add other fields. The CLI prints the report as JSON. A `blocked` other than 0 stops the build. `turnto build html` writes `html(book)` to `build.out` (default `build/`) as `NAME.html`.
- `schema` and `typst` are declared but not used. A backend does not combine with other plugins and has no PDF, simulation, map or layout: it owns the whole book.

**Drafts.** A backend that sets `supportsDraft: true` can build partial books. The book lists the sections that are not written yet in the metadata key `draft_targets` (ids, as a list); the key is reserved to backends. With `--draft`, `turnto check` and `turnto build html` pass the list to `parse` in `context.draftTargets` (null without `--draft`), next to the parsed YAML in `context.metadata`, and the output is `NAME.draft.html`. The backend must reject references to ids that are neither sections nor listed, and mark the temporary endpoints in the page. Without `--draft`, a book that declares `draft_targets` is rejected. Errors of drafts are E020: `--draft` without a backend, a backend without `supportsDraft`, or an invalid `draft_targets`.

## 10. Validation

The validator works at three levels. An error stops generation. A warning appears in the report but does not stop generation. An info message concerns the layout and comes after numbering.

| Code | Level | What it detects |
| --- | --- | --- |
| E000 | Error | Syntax error: a line or block that does not match the grammar |
| E001 | Error | Reference to an id that does not exist |
| E002 | Error | Duplicate id (sections, or state elements) |
| E003 | Error | Undeclared state element |
| E004 | Error | Construct that cannot be printed (for example a `counter` without a range) |
| E005 | Error | Dice table with gaps or overlaps |
| E006 | Error | Block plugin without a validator contract (`parse`, `reads`, `writes`) |
| E007 | Error | The number lock file contains an id that no longer exists |
| E008 | Error | Missing image file |
| E009 | Error | Invalid combination of exits: a roll, duel or plugin block with other choices, an `@end` or `@front` section with exits, `else` not last or not after a conditional choice |
| E010 | Error | Type error: comparison on an item or codeword, numeric id used on its own, number on an item or codeword effect, missing number on a stat or counter effect, `lost` on something that is not an item, duel stats that do not match the `duel` metadata |
| E011 | Error | Duels without a global death rule on the health stat |
| E012 | Error | Format version (`turnto:`) newer than the compiler |
| E013 | Error | Misuse of generic sections: `return` outside a generic section, a generic section leading to another, a generic section with `@start`, `@fixed` or `@front`, or as the target of `[[id]]` |
| E014 | Error | Numbering conflict: `@fixed` number out of range or used twice, or in conflict with the number lock file |
| E015 | Error | Metadata error (unknown key, missing required key, invalid value, unknown page size), or text before the first section |
| E016 | Error | No `@start` section, or more than one |
| E017 | Error | A plugin module is incomplete: a block plugin missing a part of the contract, with a reserved name or with Typst names without its prefix, or a backend that is not complete |
| E018 | Error | Plugin loading: a declared plugin with no module, a module for an undeclared plugin, a module that cannot be found, two modules for one plugin, a `[plugins]` key that does not match its module; for backends, a book that does not declare exactly one plugin or declares another one |
| E019 | Error | Invalid plugin block: parameters or settings that do not match the plugin's schemas, missing settings, or an error from the plugin's `check` |
| E020 | Error | Drafts: `--draft` without a whole-book backend, a backend that does not support drafts, an invalid `draft_targets`, or `draft_targets` in a release build |
| W101 | Warning | Section not reachable from the start (`@decoy` sections excluded) |
| W102 | Warning | Section with no exits and no `@end` |
| W103 | Warning | Impossible condition: no path reaches this point with the required state |
| W104 | Warning | Dead-end state: no ending can be reached from here (not reported for sections that already have W102) |
| W105 | Warning | Item or codeword that is set but never checked |
| W106 | Warning | Item or codeword that is checked but can never be obtained |
| W107 | Warning | Section reachable only through a `[[id]]` in the prose |
| W108 | Warning | Item lost with `lost` that becomes available again later |
| W109 | Warning | Section with only conditional choices and no `else` |
| W110 | Warning | `@generic` section that exceeds the copy threshold in print |
| W111 | Warning | Image below 300 dpi at its printed size |
| W112 | Warning | `bleed` plate with an aspect ratio different from the page with bleed: it will be cropped |
| W113 | Warning | Spot art without alternative text (except `center` ornaments with empty text) |
| W114 | Warning | Farmable resource: a loop that increases a counter on every pass, with no decrease and no codeword guard in the loop (counters with a global rule are excluded, because the rule bounds them) |
| W115 | Warning | Effect that takes a `counter` or `stat` below its minimum in a reachable state (elements with a global rule that triggers at or below the minimum are excluded) |
| W116 | Warning | Condition the printed book cannot state: a conditional effect without text, or a global rule without text whose condition is not a single comparison with a number |
| W117 | Warning | `[[id]]` reference to a section that exists only in one output, from a section that is in both |
| W118 | Warning | A warning from a block plugin's `check` |
| I201 | Info | Reference to a section with an adjacent number |
| I202 | Info | Section split across two pages |
| I203 | Info | A choice and its target are visible on the same spread |
| I204 | Info | Plate farther than `near` from its section, or `facing` not met |
| I205 | Info | Blank page left without a filler image |

**Static analysis** (all E codes, W101, W102, W105, W106, W107, W109 to W114, W118). W105 and W106 look at every `+` effect, the `choose` list and every condition in the book. W114 follows the section graph, including `return` from generic sections. It needs only the section graph and the declarations, not the state. It is fast and runs on every save.

**State exploration** (W103, W104, W108, W115; after the MVP). The validator visits pairs of (section, state) starting from `@start`. Dice become branches with a probability. To avoid a state explosion, `stat` and `counter` values become abstract intervals (for example STAMINA "0", "1 to 4", "5 or more"), defined by the thresholds that the book actually checks. Above a configurable number of states, the validator falls back to simulations and says so in the report.

**How the image checks measure.** W111 and W112 use the page size and bleed from the metadata (by default the page of the template, with 3 mm bleed) and the margin of the template (15 mm on each side for `classic`, 11 mm for `pocket`). Known page sizes: `a4`, `a5`, `a6`, `b5`, `letter`, `digest` (5.5 x 8.5 in), `6x9in`, `5x8in`, `pocket` (4.25 x 6.87 in). Spot art prints at its `width`, as a percentage of the text column or as a length; an image without `width` takes the whole column. A plate with `bleed` covers the page plus bleed, so its resolution is measured on the side that needs more pixels. A plate without `bleed` fits inside the margins. W112 fires when the aspect ratio of a bleed plate differs from the page with bleed by more than 2%.

**Simulations.** The validator plays N games through the shared evaluator, a third with each choice policy:

- **random:** picks any available choice, sometimes flees, keeps or leaves a new item at random;
- **cautious:** prefers choices that lead to fewer losses and avoids endings other than victory, flees when health falls to a third, leaves new items when the inventory is full;
- **greedy:** prefers choices that lead to more gains.

The cautious and greedy policies pick at random one time in five, so they do not loop forever. A game that takes more than 1000 section entries counts as stuck. The report gives, for each policy, the share of victories, deaths, other endings and stuck games, and the average length of the games that ended; then the most frequent endings, the most and least visited sections, and the exact odds of duels and of plugin blocks that give `odds`. In the MVP, simulations also estimate the state warnings, marked as "probable":

- **W103** when a conditional choice was never available in at least 20 visits;
- **W104** when games got stuck in a loop that no available choice leaves, or in a section with no available exit; it is reported at the section where the reader entered the loop;
- **W108** when a game obtained again an item it had lost with `lost`;
- **W115** when an effect tried to go below the minimum.

`turnto check` runs `validate.check_runs` games (default 1500), so it stays fast. `turnto sim` runs `validate.sim_runs` games (default 10000), or the number given with `--runs`. Both use `build.seed`, so the same book gives the same report.

## 11. Pipeline and stack

The parser produces an intermediate representation (IR) in JSON. Everything else works on the IR, never on the text.

```mermaid
flowchart LR
  src[".turn source"] --> parser[Parser] --> ir["IR (JSON)"] --> val[Validator]
  val -- "no errors" --> num[Numbering]
  num --> typ["Typeset in Typst"] --> pdf["PDF and sheet"]
  typ -- "measure pages, renumber" --> num
  val -- "no errors" --> rt[Web runtime] --> html[Playable HTML]
```

The validator blocks the backends if it finds errors. Only the print backend has a loop: it renumbers to reduce the sections split across pages, within an iteration limit.

| Component | Choice | Reason |
| --- | --- | --- |
| Language | TypeScript, on Node or Bun | One semantics for compiler, validator and player |
| Parser | Hand-written, line by line | The format is simple. Precise errors with line and column. |
| IR | JSON with a versioned schema | Stable contract between parser and backends, easy to test |
| Numbering | Local search with constraints and a fixed seed | Fixed sections, minimum distance between references, repeatable results |
| Print | Typst, with a `turnto` template package | Fast compilation. `typst query` reads the page of each section. |
| Digital | A single HTML file with the runtime included | Works offline and can be distributed like a PDF |
| Map | An HTML page laid out with dagre, and DOT and Mermaid | Visual review of the structure |
| Editor (after the MVP) | Language server, then an Obsidian plugin | Id completion and errors while writing |

### The layout loop

1. The numbering assigns numbers under the constraints (`@fixed`, minimum distance, jukebox shuffle).
2. Typst compiles the book. The template marks the start of each section on the line of its number, and its end, with metadata that records the page and the vertical position.
3. `typst query` returns the markers. From them, Turnto measures the height of every section and the spacing between sections.
4. The cost counts sections split across two pages (I202), ten times, and links from a section to a target that starts on the same spread as the end of the section (I203), once. Page 1 is a right-hand page; pages 2 and 3 face each other, and so on. Sections taller than the text area of a page are split wherever they go and are left out of the cost.
5. A model of the page flow, fed with the measured heights, tries swaps of the numbers of movable sections (not locked, not `@fixed`, not the start at 1, not the only victory at the last number) and keeps those that lower the modelled cost without adding references between adjacent numbers (I201).
6. Typst compiles the book with the new numbers and the cost is measured again. The new numbers are kept only if the measured cost is lower. The loop repeats from step 3, with the new measurements, up to `build.layout_iterations` times (default 4), and stops early when nothing is left to improve.

The loop runs for the full book only, and not with `shuffle: none` (the order belongs to the author), `--no-layout` or `build.layout = false`. Its numbers go to `build/book.layout.json`, with a fingerprint of the book (without source positions), the seed and the lock file, and the name of the template for the record. The fingerprint leaves the template out on purpose: the numbers of the last PDF are the numbers of the printed book, whatever template printed it. Every other build of the same book (`build html`, `--demo`, `--only`, `--exclude`) and `turnto lock` read the numbers from that file when the fingerprint matches, so all outputs share the numbers; when it does not match, they use the shuffled numbers and print a note to build the PDF first. `turnto build pdf` reports the costs before and after the loop, and I202 says how many of the split sections are taller than a page.

### Numbering

**Section count.** The total number of sections includes every generic copy, every `@decoy` section and every ending. `@front` sections have no number.

**Order of assignment.** Locked numbers come first, then `@fixed` numbers. The `@start` section takes number 1 if it has no other number and 1 is still free. If the book has exactly one `@end victory` section, it takes the last printed number, as in classic gamebooks, unless it has another number; with several victory endings, the author places them with `@fixed`. The remaining sections take the free numbers, shuffled with `build.seed`; with `jukebox`, a local search then swaps them to avoid references between adjacent numbers, and `turnto build` reports the pairs it could not separate (I201).

**Build map and lock file.** Every build writes the map from ids to numbers it used, in `build/book.numbers.json`. This file is only a record: the next build is free to renumber. A copy of a generic section appears as `generic@caller`, for example `shrine@market`. When the book is ready for its first printing, `turnto lock` copies the map to a lock file next to the entry file, with the same name and the extension `.numbers.lock` (`book.turn` gives `book.numbers.lock`). From then on, the numbering keeps the locked numbers and assigns new numbers only to new sections. This way a corrected edition keeps the numbers of the first printing, while drafts can be renumbered freely. A renamed id is updated with `turnto lock rename`. The layout loop moves only sections that are not locked, so after the first printing it has less room to work.

**Numbers shared between outputs.** The PDF and the HTML version use the same numbers. Sections with `@only html` get numbers after the highest printed number, so the printed book has no gaps. Sections with `@only pdf` are numbered as usual and are simply missing from the HTML version. In each output, a choice whose target does not exist in that output is removed. If this leaves a section with no exits and no `@end`, the build fails with E009.

**Filtered builds.** `--only` and `--exclude` make partial builds by tag. `--demo` uses the sections tagged `demo`. Every exit or rule that leaves a filtered build leads to one generated ending, with the text set in `demo.ending` (for example an invitation to buy the full book), numbered after the last section. `@front` sections are always kept. A demo build keeps the numbers of the full book, with gaps, so a reader who later buys the book finds the same numbers. The validator checks the demo build as a book of its own.

**Keeping sections together.** Every template prints every `@keep-together` section, and every section shorter than its `keep_chars` (see the template interface), as an unbreakable Typst block, and keeps the number of a section on the same page as its first lines. This avoids most split sections at the cost of some white space at the bottom of pages; the layout loop handles the longer sections.

### Commands

```
turnto check book.turn
turnto build pdf book.turn
turnto build pdf --demo book.turn
turnto build pdf --template pocket book.turn
turnto build pdf --no-layout book.turn
turnto build html book.turn
turnto map book.turn [--format html|dot|mermaid]
turnto sim book.turn --runs 10000
turnto lock
turnto lock rename old_id new_id
turnto check book.turn --plugin ./chase.mjs
turnto import old.gamebook        # after the MVP
```

If a `turnto.toml` file is in the current folder, the source file argument is optional: its `book.entry` is used. An argument on the command line always wins.

`--plugin MODULE` works with every command that reads a book and can be repeated (see [section 9](#9-combat-and-plugins)).

### The map

`turnto map` draws the graph of the book. Each section except `@front` is a node, labelled with its number, its id and its title. A generic section is one node with all its numbers. The edges are:

| Edge | From | Drawn as |
| --- | --- | --- |
| choice | `->` without a condition | solid line |
| conditional | `? cond ->`, labelled with the condition as source text | dashed line |
| else | `else ->` | dashed line, labelled `else` |
| roll | a roll branch, labelled `pass`, `fail` or the range | thick line |
| win, flee | the exits of a duel | thick line |
| block | the exits of a plugin block, labelled with the plugin's label | thick line |
| return | `-> return` in a generic section, one edge to each caller | dotted line |
| reference | a `[[id]]` in the prose | dotted line |

Node colours show the start, the three kinds of ending, generic and decoy sections, and unreachable sections (W101). Each node carries the number of warnings about it. Global rules are not edges: the target of a rule lists the rule, and the layout puts it at the bottom.

The default output is `build/book.map.html`: one file with no external resources, laid out at build time from top to bottom with the start at the top. The page pans and zooms, finds a section by number, id or title, and shows for the selected section its text, exits, entries, problems and source line. It runs `validate.check_runs` simulated games (or `--runs N`) and can colour each section by how often the games entered it. `--format dot` and `--format mermaid` write the graph to the standard output instead, with no simulation.

## 12. Contracts between components

Four contracts let the components be developed and tested separately: the configuration, the IR, the template interface and the report.

### Configuration: `turnto.toml`

```toml
[book]
entry = "book.turn"

[build]
out = "build/"
seed = 42
template = "classic"       # a built-in template, or the path to a template folder
layout = true              # run the layout loop in turnto build pdf
layout_iterations = 4

[validate]
check_runs = 1500
sim_runs = 10000
generic_copies = 5
min_dpi = 300

[player]
unavailable_choices = "hidden"   # or "disabled"
dice = "auto"                    # or "manual"
undo = "debug"                   # or "always"

[plugins]
chase = "./plugins/chase.mjs"    # a path relative to the book, or a package name
```

### IR in JSON

Every node carries its position in the source, for error messages. The JSON Schema lives in the repository and has the same version as the format.

```json
{
  "turnto": "0.1",
  "meta": { "title": "...", "lang": "en", "duel": { "...": "..." } },
  "state": [ { "id": "rope", "type": "item", "label": "the rope" } ],
  "rules": [ { "cond": { "...": "..." }, "target": "drowned" } ],
  "sections": [ {
    "id": "ford", "title": null,
    "directives": { "start": false, "end": null, "generic": false, "front": false, "tags": [] },
    "effects": [ { "op": "+", "id": "WET", "cond": null, "text": null, "pos": 0 } ],
    "body": [ { "type": "paragraph", "inlines": [] } ],
    "exit": { "type": "roll", "dice": "2d6", "test": { "...": "..." },
              "branches": [ { "when": "pass", "target": "far_bank" } ] },
    "src": { "file": "book.turn", "line": 52 }
  } ]
}
```

`exit` has one of five types: `choices` (a list of choices, with `else`), `roll`, `duel`, `plugin`, `end`. It is `null` for a section with no exits and no `@end` (W102) and for `@front` sections. A `plugin` exit carries the plugin name, the `params` returned by its `parse`, and its `exits` as `{ key, target, label }`; the settings of plugins are in `meta.pluginSettings`, by name. The IR keeps generic sections as they are written, with `return` as a target: the print backend makes the copies. Section numbers are not part of the IR; they come from the numbering step.

### Typst template interface

The compiler writes a `.typ` file that calls only these functions, with every sentence already written in the language of the book. A template is a folder with `lib.typ`, a Typst file that implements all of them, and an optional `template.json`. `turnto build pdf` copies the folder into `build/_turnto/`, with `lib.typ` as `template.typ`, and compiles with the folder of the book as the Typst root. `build.template` (or `--template`) names a built-in template (`classic`, `pocket`) or gives the path of a folder, relative to the book.

`template.json` describes the page the template is made for:

| Key | Meaning | Default |
| --- | --- | --- |
| `name` | The name in reports | the folder name |
| `description` | One line for people | none |
| `page` | Page size used when the book has no `page` metadata | `a5` |
| `margin` | Margin on every side, as a length. The image checks and the layout loop use it. | `15mm` |
| `keep_chars` | Sections whose body is shorter than this, in characters of the IR, are unbreakable blocks | `1400` |

| Function | What it prints |
| --- | --- |
| `book(title, author, lang, width, height, bleed, margin, body)` | Page size with bleed, margins, fonts, page numbers |
| `title-page(title, author)` | The title page |
| `front(title, body)` | An unnumbered `@front` section |
| `rules(title, body)` | The rules generated from the declarations: starting scores, inventory, initial choice, global rules, duel rules, first section |
| `sheet(...)` | Character sheet: stats with initial and current boxes, counters, inventory lines, codeword grid, notes |
| `sections-start()` | The break before section 1 |
| `section(n, keep, key, body)` | A numbered section; `keep` makes it an unbreakable block. The template calls `marker(key, "start")` on the line of the number, and keeps the number with the first lines of the text |
| `effect(body)` | One effect, already as a sentence |
| `choice(body)` | A choice |
| `roll(body)`, `roll-table(rows)` | A roll with a test, or a dice table |
| `duel(headers, enemies, body)` | Enemy table with boxes to track health, and the exits of the duel |

Plugin blocks are printed with the plugin's own Typst functions, written after the template; a template does not need to know them.
| `spot(path, width, position, alt)` | Spot art |
| `plate(path, caption, bleed, ...)` | Full-page plate |
| `ending(body)` | The closing line of an ending section |
| `marker(id, edge)` | Invisible start and end marker of a section, as `metadata((id, edge, page, y))` with the label `<turnto-start>` or `<turnto-end>`; `y` is the vertical position in points. Read by `typst query` for I202, I203 and the layout loop |

**After compiling**, `turnto build pdf` reads the markers with `typst query` and lists the sections that still run across two pages (I202), including a number left alone at the foot of a page, and counts the choices whose target is visible on the same spread (I203).

**Typst.** `turnto build pdf` needs Typst 0.13 or later. It runs `typst` from the path, or the program named in the `TURNTO_TYPST` environment variable.

### Report

`turnto check` prints readable text, or JSON with `--format json`: a list of objects with `code`, `level`, `message`, `file`, `line`, `col`, `section`. Exit codes: 0 no errors, 1 errors, 2 warnings with `--strict`.

## 13. Web player

The player is a single HTML file, with no external dependencies, that works offline: `turnto build html` writes it to `build/`, with the book, the section numbers, the images (embedded) and the player code. The player runs the same evaluator as the validator and the simulations, and prints every generated sentence from the same message catalogue as the PDF.

- **Navigation** between sections, with the text and the available choices.
- **Character sheet** always visible: stats, counters, inventory, codewords.
- **Dice**, automatic or manual, as set in `turnto.toml`.
- **Saving**, automatic in the browser, with export and import of the game as JSON.
- **Undo** of the last step: in debug mode only, or always.
- **Debug mode:** full state, jump to a section, edit the state, ids shown next to numbers. It opens with the Debug button, or with `#debug` at the end of the address.
- **Duel** round by round, and **plates** shown on entering their section.
- **References** `[[id]]` as clickable links. A reference opens the section in a separate view, to read it, without moving the reader.
- **Effects** applied on entering a section appear as sentences below its text.
- **Accessibility:** alternative text for images, keyboard navigation, light and dark themes.

## 14. MVP acceptance criteria

All criteria were met by Turnto 0.1.0. Times measured with the built CLI on a cloud Linux machine, with Node 22 and Typst 0.15.1.

- [x] The test book ([`tests/books/salt-road`](../tests/books/salt-road)) compiles to PDF and HTML with no errors.
- [x] The report on the test book matches [`expected.json`](../tests/books/salt-road/expected.json): every planted warning, with the correct code, and no others.
- [x] Each file in [`tests/fixtures/errors`](../tests/fixtures/errors) produces exactly the error named in its `% expect:` line.
- [x] The same source and the same seed give the same numbers and the same printed text.
- [x] With a lock file, adding sections does not change the locked numbers.
- [x] Simulations and the exact calculation give the same probability of winning a duel, within statistical tolerance (20,000 games).
- [x] The player and the validator give the same result for the same dice sequences (tests with recorded sequences).
- [x] The gamebookformat examples, rewritten by hand in Turnto ([`examples/gamebookformat`](../examples/gamebookformat)), compile.
- [x] For a 400-section book ([`tests/books/large`](../tests/books/large)), `turnto check` takes 0.5 seconds (with 1,500 simulated games), `turnto build html` 0.2 seconds and `turnto build pdf` 1.1 seconds.

## 15. Complete example

A ten-section book that uses most of the v0.1 constructs. It contains three deliberate defects, to show the validator at work. The source is also in [`examples/varno.turn`](../examples/varno.turn).

```
---
turnto: 0.1
title: The Bridge over the Varno
lang: en
shuffle: jukebox
---

::: state
stat      SKILL    "SKILL"      1d6+6
stat      STAMINA  "STAMINA"    2d6+12
counter   gold     "gold piece" "gold pieces"  0..50  start 5
item      rope     "the rope"
item      lantern  "the lantern"
codeword  WET
rule      STAMINA <= 0 -> drowned
:::

# road | The road
@start
The road runs down to the Varno. An abandoned rope lies by the wayside.

-> take_rope "If you want to take the rope"
-> broken_bridge "If you want to go on"

# take_rope
+ rope
The rope is old, but it holds.

-> broken_bridge

# broken_bridge | The broken bridge
The bridge has collapsed. The river roars below you.
A ferryman waits on the far bank.

? rope -> climb "If you have a rope"
? lantern -> cave "If you have a lantern"
? gold >= 5 -> ferry "If you want to pay the ferryman"
-> ford "If you want to wade across the river"

# climb
You tie the rope to a pier and climb down the rocks.

-> far_bank

# cave
@end other
A cave opens beneath the bridge.

# ford
+ WET
! roll 2d6 <= SKILL
  pass -> far_bank
  fail -> current

# current
- STAMINA 4
The current throws you against the rocks.

-> ford "If you want to try again"

# ferry
- gold 5
The ferryman takes the coins without a word.

-> far_bank

# far_bank | The far bank
@end victory
You are across.

# drowned
@end death
The Varno closes over you.
```

**What the validator reports**

```
$ turnto check varno.turn
W106  varno.turn:13:1  item 'lantern' is checked, but nothing in the book gives it
W105  varno.turn:14:1  codeword 'WET' can be obtained, but no condition ever checks it
W103  varno.turn:36:1 [broken_bridge]  the condition of this choice was never true in 1500 visits (probable)
SIM   500 games, random policy: victory 100.0%, death 0.0%, other 0.0%, stuck 0.0%, average length 4.7
SIM   500 games, cautious policy: victory 100.0%, death 0.0%, other 0.0%, stuck 0.0%, average length 5.0
SIM   500 games, greedy policy: victory 99.4%, death 0.6%, other 0.0%, stuck 0.0%, average length 5.3
ENDS  far_bank 1497, drowned 3
MOST  road 1500, broken_bridge 1500, far_bank 1497, take_rope 1156, ford 865
LEAST cave 0, drowned 3, current 170, ferry 269, climb 533
10 sections, 0 errors, 3 warnings
```

The lantern cannot be found anywhere, so the cave cannot be reached: the static analysis proves it (W106), and the simulations confirm that the choice never opens (W103). The codeword WET serves no purpose (W105). The book is otherwise easy: almost every game ends in victory, and the cave is never visited.

## 16. Decisions and open questions

### Decisions

- **Name:** Turnto, file extension `.turn`, command `turnto`. An abandoned repository with the same name exists on GitHub, and TurnTo Networks uses the name in e-commerce: a legal check is needed before registering a trademark.
- **Licences:** MIT for all software (compiler, runtime, templates). CC BY-SA 4.0 for the documentation. CC0 for code examples, example books and starter files, because they get copied into other people's books.
- **Language and print engine:** TypeScript and Typst.
- **Conditional text in prose:** not allowed.
- **Reader memory** ("if you have been here before"): always through an explicit codeword.
- **Unavailable choices in the player:** hidden or disabled, set in `turnto.toml`.
- **Effects and conditions:** no type keyword, one namespace for the state.
- **Combat in the MVP:** a duel in the core, built on the plugin contract. Since the block contract, the duel runs, prints and explains its rules through a built-in plugin.
- **External plugins:** code that runs without isolation, like an npm package. The book only names plugins; the modules come from the command line or `turnto.toml`, and the documentation says to load only trusted modules.
- **`[[id]]` references in the player:** clickable links.
- **Printed conditions:** a conditional effect carries a text for its condition, and so does a global rule that is not a single comparison with a number (W116 when missing).

### Open questions (after the MVP)

- **Estimated plugin contracts.** Proposal: a plugin without `odds` gets its exits estimated by the simulations, and the validator marks the warnings that depend on the plugin as "probable".
- **Plugins in the state exploration.** Proposal: when full state exploration comes, `reads`, `writes` and `odds` let it branch on a block without playing it.
- **Convergence of the layout loop.** Proposal: no split sections, except those longer than one page. The loop stops after 200 iterations, or after 20 iterations without improvement. The values will be tuned on the test book.

### Next steps

- [x] Review and freeze the v0.1 specification, grammar included
- [x] Write the test book by hand, with duels and planted defects
- [x] Rewrite the gamebookformat examples in Turnto, as a test corpus
- [x] Publish the JSON Schema of the IR ([`schema/ir-0.1.schema.json`](../schema/ir-0.1.schema.json))
- [x] Parser and IR
- [x] Static analysis
- [x] Shared evaluator (effects, conditions, dice, duel), with a terminal player (`turnto play`) for playtesting
- [x] Numbering, lock file and HTML player
- [x] `classic` Typst template and PDF output
- [x] Exact duel calculation
- [x] Simulations
- [x] Check the acceptance criteria

## Appendix: grammar

The grammar is in EBNF. Files are UTF-8, with LF or CRLF line endings. Keywords and ids are case-sensitive.

```ebnf
file        = [ front ] [ state ] { section | include } ;
front       = "---" NL { yaml-line } "---" NL ;              (* YAML *)
state       = ":::" "state" NL { [ decl ] NL } ":::" NL ;
include     = "@include" PATH NL ;

decl        = stat | counter | item | codeword | inventory | choose | rule ;
stat        = "stat" ID STRING ( DICE | INT ) [ "min" INT ] [ "max" ( INT | "none" ) ] ;
counter     = "counter" ID STRING STRING INT ".." INT [ "start" INT ] ;
item        = "item" ID STRING ;
codeword    = "codeword" ID ;
inventory   = "inventory" "max" INT ;
choose      = "choose" INT "of" "[" ID { "," ID } "]" ;
rule        = "rule" cond "->" ID [ STRING ] ;

section     = header NL { directive NL } { line } ;
header      = "#" SP ID [ "|" TEXT ] ;
directive   = "@" NAME { ARG } ;
line        = instruction NL | roll | block | comment NL | prose NL | NL ;

instruction = [ "?" cond ] ( choice | effect ) | else ;
choice      = "->" ( ID | "return" ) [ STRING ] ;
else        = "else" "->" ID [ STRING ] ;
effect      = ( "+" | "-" ) ID [ INT ] [ "lost" ] [ STRING ] ;    (* the text only after "?" *)

roll        = "!" "roll" DICE [ cmp operand ] NL branch { branch } ;
branch      = INDENT ( "pass" | "fail" | INT [ "-" INT ] ) "->" ID NL ;

block       = ":::" NAME NL { TEXT NL } ":::" NL ;          (* duel, or a declared block plugin *)
duel-line   = "enemy" STRING ID INT ID INT
            | "win" "->" ID
            | "flee" INT "->" ID ;

cond        = and { "or" and } ;
and         = unary { "and" unary } ;
unary       = "not" unary | "(" cond ")" | atom ;
atom        = ID [ cmp operand ] ;
cmp         = "<" | "<=" | "=" | ">=" | ">" ;
operand     = INT | ID ;

image       = "![" TEXT "](" PATH ")" [ "{" "spot" ALIGN { ATTR } "}" ] ;
ref         = "[[" ID "]]" ;

DICE        = INT "d" INT [ ( "+" | "-" ) INT ] ;
ID          = LETTER { LETTER | DIGIT | "_" } ;
STRING      = '"' { CHAR | '\"' } '"' ;
comment     = "%" TEXT ;

(* Terminals *)
INT         = DIGIT { DIGIT } ;
LETTER      = "A".."Z" | "a".."z" ;
NAME        = LETTER { LETTER | DIGIT | "-" } ;           (* directive and block names *)
ARG         = WORD | STRING ;                             (* directive arguments *)
WORD        = non-space character { non-space character } ;
PATH        = WORD ;                                       (* relative to the source file *)
ALIGN       = "left" | "right" | "center" ;
ATTR        = NAME "=" WORD ;                              (* for example width=35% *)
TEXT        = any characters up to the end of the line ;
SP          = one or more spaces ;
INDENT      = two or more spaces, or a tab ;
NL          = line ending ;
```

### Lexical rules

- A line is classified by its first non-space character. `#` followed by a space opens a section. `@` is a directive, allowed only immediately after the header (or `@include` between sections). `->`, `?`, `+`, `-`, `!` and `else` open an instruction. `:::` opens a block. `%` is a comment. Every other line is prose.
- An indented line immediately below `!` is a branch of the roll. `pass` and `fail` branches require a test; range branches require no test.
- A backslash at the start of a line (`\`) forces prose. Use it for a sentence that starts with a reserved character.
- `%` is a comment only at the start of a line. Inside prose it is an ordinary character ("35%").
- A line that starts with `+` or `-` is an effect only if it matches `effect` exactly. Otherwise it is prose (see "Effects and prose" in [section 5](#5-instructions)). Bulleted lists in prose use `*`.
- Comment lines are allowed anywhere, including before the metadata, inside the state block and inside blocks.
- Sections and state elements have separate namespaces. All state elements share one namespace.
- Type checking (E010) runs after parsing: an `atom` without a comparison must be an `item` or a `codeword`; an `atom` with a comparison must be a `stat` or a `counter`.
