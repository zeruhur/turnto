# Changelog

All notable changes to Turnto are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the tool follows [Semantic Versioning](https://semver.org/). See [Versioning](docs/manual.md#versioning) for how the tool version and the format version relate.

## [Unreleased]

## [0.3.0] - 2026-12-16

Block plugins, with the duel as the first one, and experimental whole-book backends. The format is still 0.1: every 0.1 book builds unchanged.

### Added

- **Block plugins** (API 1): a JavaScript module can add a block, `::: NAME ... :::`, that ends a section like a duel. The book declares the plugins it uses in `plugins: [...]`, with their settings under the plugin's name; the modules come only from `--plugin` (repeatable, on every command) or from the new `[plugins]` table of `turnto.toml`, never from the book. The parser, the checks, the simulations, `turnto play`, the web version, the PDF and the map all use them. The contract (schema, validator contract, execution, print rendering, sentences) is in section 9 of the specification, and the package exports its types. `examples/plugins/chase/` is a complete plugin with a book.
- The duel is the first block plugin: it plays, prints and explains its rules through the same contract. Its syntax, its IR, its sentences and its odds do not change.
- The IR has a `plugin` exit type and `meta.pluginSettings`, also in the JSON Schema. `Game` has `blockActions()`, `blockView()` and `blockAct()`; the game state keeps the run of the current block in `block`.
- Error codes E019 (a plugin block or its settings do not match the plugin's schemas, or the plugin's checks fail) and W118 (a warning from the plugin's checks). E006, E017 and E018 now cover block plugins.
- **Experimental plugin backends** (API 1): `turnto check --plugin MODULE` and `turnto build html --plugin MODULE` run a trusted module that parses, checks and builds a book instead of the core, when the module is not a block plugin. The book declares the plugin in `plugins: [name]`; the module must export a complete backend with that name. See section 9 of the specification.
- **Drafts** for backends: with `--draft`, a backend that supports it builds a book whose `draft_targets` lists sections not written yet, as `NAME.draft.html`. Error code E020.
- Error codes E017 (the module is not a complete backend) and E018 (the book declares no plugin, several, or another one).

### Changed

- `GameState.duel` is gone: the run of a duel is in `GameState.block`, like any block. The `duel-round`, `duel-won` and `flee` game events became `block` events with the duel's messages. `duelRound()`, `flee()`, `canFlee` and the `duel` pending state still work.
- Errors from a plugin block's syntax name the plugin and point at the line that caused them.

### Fixed

- Section numbers in the PDF were left-aligned and too close to the text, since 0.2.0: the block that keeps a number with its text now takes the whole width, as before.
- A book with comment lines before its metadata could not load a plugin backend: the metadata is now read with the rules of the parser.
- `--plugin` can stand anywhere on the command line, takes the book from `turnto.toml`, and writes to `build.out`.

## [0.2.1] - 2026-12-07

### Changed

- The npm package is **`@zeruhur/turnto`**: npm refused the name `turnto` as too similar to an existing package. Install with `npm install -g @zeruhur/turnto`; the command is still `turnto`. The release workflow reads the package name from `package.json`.

## [0.2.0] - 2026-12-07

The map of the book, the layout loop and the pocket template, publication on npm, and Turnto in Italian. The format is still 0.1: every 0.1 book builds unchanged.

### Added

- **`turnto map`**: the map of a book in one HTML file, with pan and zoom, search, the details of each section, its problems, and the visits of the simulated games. `--format dot` and `--format mermaid` write the graph as text.
- **Layout loop** in `turnto build pdf`: it measures every section in the compiled book and renumbers the free sections so that fewer of them split across two pages (I202) and fewer choices show their target on the same spread (I203). It keeps the start, the victory, `@fixed` and locked numbers, and never adds references between adjacent numbers. Its numbers are shared with the web version, demos and `turnto lock` through `build/NAME.layout.json`. `--no-layout` and `build.layout = false` turn it off; `build.layout_iterations` sets its limit.
- **`pocket` template**: a 4.25 x 6.87 in paperback with 9 pt type and the range of sections at the top of each page.
- **Custom templates**: `build.template` can be the path of a folder with `lib.typ` and `template.json`. `--template` chooses the template for one build.
- Page sizes `5x8in` and `pocket`.
- **npm**: Turnto installs with `npm install -g turnto`. The release workflow publishes every release on npm, with provenance, when the repository has an `NPM_TOKEN` secret, and can be run by hand to publish a version that is not there yet.
- **Italian**: the manual in Italian (`docs/it/manual.md`), the website in Italian under `it/` with a language switch on every page, and *Il ponte sul Varno* (`examples/varno-it.turn`), the Italian version of the Varno example.

### Changed

- A section number is never left alone at the foot of a page. I202 now counts that case as a split section.
- The template interface: `section` takes the unit key and places the start marker on the line of the number; `marker` records the vertical position; a template can declare its page and margin in `template.json`. The image checks use the margin of the template.

### Fixed

- Italian books printed "vai al 8" and "minore o uguale a il tuo punteggio". The Italian catalogue now elides before numbers read with a vowel ("vai all'8", "vai all'11", "vai all'80") and joins prepositions with articles ("al tuo punteggio").

## [0.1.1] - 2026-12-06

### Changed

- A release now starts when a version bump reaches `main`: the release workflow creates the tag and publishes the release. A tag pushed by hand still works.

### Fixed

- The npm package now contains the `templates` folder. Without it, `turnto build pdf` failed after `npm install -g`.

## [0.1.0] - 2026-12-05

The MVP: one Turnto source gives a printable PDF and a playable HTML file, with validation and simulations. Format version 0.1.

### Added

- **Markup** (format 0.1): metadata, typed state (stats, counters, items, codewords, inventory limit, initial choice, global rules), sections with directives (`@start`, `@end`, `@fixed`, `@generic`, `@front`, `@decoy`, `@only`, `@tag`, `@keep-together`, `@plate`), choices, conditions, `else`, effects with optional condition text, `lost`, rolls with tests and dice tables, duels with flee, spot art, `[[id]]` references, `@include`.
- **Parser and IR**, with a JSON Schema of the IR (`schema/ir-0.1.schema.json`).
- **Static analysis**: 17 errors (E000 to E016) and 13 certain warnings, including unreachable sections, impossible references, type errors, generic section misuse, number conflicts, image resolution and cropping, items set but never checked or checked but never given, farmable counters, conditions the printed book cannot state, references across outputs.
- **Shared evaluator** with seeded and recorded dice, used by the player, the simulations and the terminal player.
- **Simulations** with three policies, statistics per policy, exact duel odds (Markov chain), and probable warnings: impossible conditions, dead-end traps, lost items obtained again, unchecked costs.
- **Numbering**: lock file, `@fixed`, start at 1, the only victory ending at the last number, seeded jukebox shuffle, one printed copy of a generic section per caller, web-only sections after the printed ones.
- **Web player** (`turnto build html`): one offline HTML file with autosave, export and import, undo, debug mode, manual or automatic dice, duels, full inventory, light and dark themes.
- **PDF output** (`turnto build pdf`) with Typst and the `classic` template: rules generated from the declarations, character sheet, codeword grid, duels with health boxes, plates, split section report.
- **Filtered builds**: `--demo`, `--only`, `--exclude`, keeping the numbers of the full book.
- **Message catalogue** in English and Italian, shared by the PDF and the player.
- **Commands**: `check`, `sim`, `play`, `parse`, `build html`, `build pdf`, `lock`, `lock rename`, `--version`.
- **Test material**: *The Salt Road* (36 sections, 15 planted warnings), *The Long Road* (400 sections, generated), the gamebookformat examples rewritten in Turnto, one fixture per error code.

[0.3.0]: https://github.com/zeruhur/turnto/releases/tag/v0.3.0
[0.2.1]: https://github.com/zeruhur/turnto/releases/tag/v0.2.1
[0.2.0]: https://github.com/zeruhur/turnto/releases/tag/v0.2.0
[0.1.1]: https://github.com/zeruhur/turnto/releases/tag/v0.1.1
[0.1.0]: https://github.com/zeruhur/turnto/releases/tag/v0.1.0
