# Tests

This folder holds the test material for the Turnto MVP. It is dedicated to the public domain under [CC0 1.0](../examples/LICENSE.md), like the examples.

## Test book: `books/salt-road`

*The Salt Road* is a small gamebook (35 numbered sections, one front section) that uses every construct of the v0.1 specification: stats, counters, items, codewords, `choose`, global rules, conditions, `else`, effects with conditions, `lost`, rolls with `<=`, `>=` and tables, two duels (one with `flee`), a generic section with `return`, `@decoy`, `@fixed`, `@only html`, `@tag demo`, `@keep-together`, `[[id]]` references, spot art and a full-page plate.

It also contains planted defects. Each one is marked in the source with a `% DEFECT` comment, and [`expected.json`](books/salt-road/expected.json) lists the warnings that `turnto check` must report. The book has no errors, so it must compile to PDF and HTML.

The images in `art/` are generated placeholders. Their size and aspect ratio are part of the test (W111, W112, W113).

## Error fixtures: `fixtures/errors`

An error stops compilation, so errors cannot be planted in the test book. Each file in `fixtures/errors` is a minimal book that produces exactly one error code, named in its first line:

```
% expect: E001
```

`E007-stale-lock` is a folder, because the error needs a lock file next to the book. E006 (plugin without a contract) has no fixture, because external plugins come after the MVP.

## Large book: `books/large`

*The Long Road* is a generated book of exactly 400 numbered sections, for the performance criteria of the MVP. `generate.ts` writes `large.turn` deterministically:

```
npx tsx tests/books/large/generate.ts
```

The book has eight chapters closed by gate sections, which give the items and codewords that later sections check, so every condition can come true. It has duels, rolls, a generic camp section, six early endings, a death and a victory. It must check with no errors and no warnings.
