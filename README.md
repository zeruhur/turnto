# Turnto

Turnto is a markup language and a compiler for gamebooks. You write the book once, with named sections, declared game state and plain prose. Turnto then:

- validates the section graph and the game state, and reports unreachable sections, impossible conditions and dead ends;
- numbers and shuffles the sections, and keeps the numbers stable across editions;
- typesets a printable PDF through [Typst](https://typst.app), with the character sheet and the codeword grid;
- builds a single-file HTML version that can be played in a browser.

```
# broken_bridge | The broken bridge
The bridge has collapsed. The river roars below you.

? rope -> climb "If you have a rope"
? gold >= 5 -> ferry "If you pay the ferryman"
else -> ford "Otherwise"
```

## Status

Work in progress towards the MVP. Every part of the MVP is in place: parser and IR, static analysis, shared evaluator, simulations, numbering, web player and PDF output. What is left is the final check against the acceptance criteria.

- [Specification v0.1](docs/spec.md)
- [IR JSON Schema](schema/ir-0.1.schema.json)
- [Example book](examples/varno.turn)
- [Test book and error fixtures](tests/README.md)

## Development

Requires Node.js 20 or later, and [Typst](https://typst.app) 0.13 or later for the PDF output.

```
npm install
npm test                                   # unit tests, test book, error fixtures
npm run turnto -- check examples/varno.turn
npm run turnto -- parse examples/varno.turn  # print the IR as JSON
npm run turnto -- play tests/books/salt-road # play a book in the terminal
npm run turnto -- sim tests/books/salt-road  # simulate 10,000 games
npm run turnto -- build html tests/books/salt-road  # playable HTML in build/
npm run turnto -- build pdf tests/books/salt-road   # printable PDF in build/ (needs Typst)
```

## Licences

- Software (compiler, runtime, templates): [MIT](LICENSE)
- Documentation: [CC BY-SA 4.0](docs/LICENSE.md)
- Examples and starter files: [CC0 1.0](examples/LICENSE.md)
