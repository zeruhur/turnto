# gamebookformat examples, in Turnto

These books rewrite in Turnto the examples of [gamebookformat](https://github.com/lifelike/gamebookformat) by Pelle Nilsson, which are dedicated to the public domain (CC0). Like the originals, they are CC0. `testimage.png` comes from the same repository.

They serve as a test corpus: every book must check without errors and build to HTML and PDF, and `expected.json` lists the warnings that `turnto check` must report. Most warnings are real defects of the original examples, which the Turnto validator finds. They are kept on purpose.

| Book | What it shows | Expected warnings |
| --- | --- | --- |
| `bgg.turn` | Front sections, a fixed start, plain choices, an image | None |
| `codewords.turn` | Codewords, conditional choices, automatic moves, `else` | W106: nothing gives FUN, so the cheater choices never open (W103). W109 and W103 in the two automatic tests: every reader has WARRIOR by then, so the "without WARRIOR" branches never open. |
| `counters.turn` | Counters with ranges, comparisons, a global rule for death | W114: the reader can collect gold forever. W115: dropping 5 gold with less than 5. |
| `format.turn` | Characters that the outputs must quote, an image, `@only` sections | None |
| `items.turn` | An inventory, optional pickups, items checked, dropped and lost for good | W105: the shield, the valuable thing and the book are never checked. W109 in the automatic test. |
| `references.turn` | References from a front section, a random destination | None |
| `trade.turn` | Buying with a counter, paying to pass, trading items, web and print variants | W103: the chain mail costs 150 gold but the reader has 100, and the troll can never get the ring (75 for the ring plus 50 to pass is more than 100). W105: the crown and the sword are never checked. |
| `unreachable.turn` | An unreachable section, decoy sections | W101 for `nothere`; the decoys are not reported. |
| `withdemo.turn` | Demo builds | None. Build the demo with `turnto build html withdemo.turn --demo --exclude notthisone`. |

## What has no equivalent in Turnto

- **Footnotes** (`format`) and **named references** such as `[[good][You win]]`: a Turnto reference prints the section number.
- **`init` and `set` on counters** (`counters`): a Turnto counter starts once, at its `start` value, and changes only through effects.
- **Empty numbers up to a maximum** (`max = 400` in `references`).
- **`dummy` sections**, left out of the output (`unreachable`, `format`): delete them, or comment them out.
- **`found` items**: they become a choice that leads to a short section where the reader takes the item.
- **Format-specific sections with the same name**: in Turnto they are two sections with different ids, one `@only html` and one `@only pdf`, and the choices that lead to the other output's section are removed.
