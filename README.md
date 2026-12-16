# Turnto

Turnto is a markup language and a compiler for gamebooks. You write the book once, with named sections, a declared game state and plain prose. Turnto then:

- **checks** the book: unreachable sections, choices that can never open, dead ends, items nobody checks, unpayable costs, images too small to print;
- **draws** the map of the book: every section and choice, the problems, and how often the simulated games pass there;
- **simulates** thousands of games, and gives the odds of winning, the length of a game and the exact odds of every fight;
- **numbers and shuffles** the sections, with the start at 1 and the victory at the end, renumbers them so that they do not split across pages, and keeps the numbers stable across editions;
- **typesets** a printable PDF through [Typst](https://typst.app), with the rules, the character sheet and the codeword grid, in A5 (`classic`) or as a pocket paperback (`pocket`), or with your own template;
- **builds** a single-file web version that anyone can play offline, in a browser.

```
# broken_bridge | The broken bridge
The bridge has collapsed. The river roars below you.

? rope -> climb "If you have a rope"
? gold >= 5 -> ferry "If you pay the ferryman"
else -> ford "Otherwise"
```

In the printed book: "If you have a rope, turn to **212**."

## Install

You need [Node.js](https://nodejs.org) 20 or later, and [Typst](https://typst.app) 0.13 or later for the PDF.

```
npm install -g @zeruhur/turnto
turnto --version
```

To update, run the same command again. To try the latest changes before a release, install from GitHub: `npm install -g github:zeruhur/turnto`.

## Use

```
turnto check book.turn        # errors, warnings and statistics
turnto play book.turn         # play in the terminal
turnto sim book.turn          # simulate 10,000 games
turnto map book.turn          # build/book.map.html: the map of the sections
turnto build html book.turn   # build/book.html: the web version
turnto build pdf book.turn    # build/book.pdf: the printed book
turnto lock book.turn         # freeze the section numbers before printing
```

## Documentation

The website, **[zeruhur.github.io/turnto](https://zeruhur.github.io/turnto/)**, has the manual, the specification and the example books, which you can play in the browser, download as PDF or explore on their map. It is also [in Italian](https://zeruhur.github.io/turnto/it/).

- **[Manual](docs/manual.md)**: how to write, check, play and publish a book. Also [in Italian](docs/it/manual.md).
- **[Specification](docs/spec.md)**: the complete reference of the format, the validation codes and the outputs.
- **[Example book](examples/varno.turn)**, and the [gamebookformat examples](examples/gamebookformat) rewritten in Turnto.
- **[CHANGELOG](CHANGELOG.md)**.

## Status

Version **0.3.0**, implementing format 0.1. The MVP (0.1.0) met every acceptance criterion: see [section 14 of the specification](docs/spec.md#14-mvp-acceptance-criteria). 0.2 added the map of the book, the layout loop, the `pocket` template and custom templates, publication on npm, and the manual and website in Italian. 0.3.0 adds block plugins, for chases, card draws or combat systems of your own: see [section 9 of the specification](docs/spec.md#9-combat-and-plugins). The [CHANGELOG](CHANGELOG.md) lists every change. Plans: an editor integration and more templates.

## Development

```
git clone https://github.com/zeruhur/turnto
cd turnto
npm install
npm test                                         # 146 tests; the PDF tests need Typst
npm run turnto -- check tests/books/salt-road
npm run turnto -- build html tests/books/salt-road
npm run turnto -- build pdf tests/books/salt-road
```

The website is built with `npm run site` into `_site/`, from the documents and the example books; the `site` workflow publishes it on the `gh-pages` branch at every push to `main`.

The tests use *The Salt Road* (36 sections with 15 planted problems, in [`tests/books/salt-road`](tests/books/salt-road)), *The Long Road* (400 generated sections, in [`tests/books/large`](tests/books/large)), the gamebookformat examples and one file per error code. See [tests/README.md](tests/README.md).

Releases follow [Semantic Versioning](https://semver.org/): see [Versioning](docs/manual.md#versioning).

## Licences

- Software (compiler, player, templates): [MIT](LICENSE)
- Documentation: [CC BY-SA 4.0](docs/LICENSE.md)
- Examples, test books and starter files: [CC0 1.0](examples/LICENSE.md)

## Credits

Turnto takes several ideas from [gamebookformat](https://github.com/lifelike/gamebookformat) by Pelle Nilsson (CC0): the section number map, generic sections copied for each caller, the "otherwise" choice, demo builds and decoy sections. Its examples, rewritten in Turnto, are part of the test corpus.
