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

Specification draft, no code yet. The MVP is being specified.

- [Specification v0.1](docs/spec.md)
- [Example book](examples/varno.turn)

## Licences

- Software (compiler, runtime, templates): [MIT](LICENSE)
- Documentation: [CC BY-SA 4.0](docs/LICENSE.md)
- Examples and starter files: [CC0 1.0](examples/LICENSE.md)
