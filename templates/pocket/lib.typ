// Turnto "pocket" print template, for Typst 0.13 or later.
// A small paperback in the manner of the classic gamebooks: 9 pt type, and the
// numbers of the sections on each page at the top outer corner, so that the
// reader finds a section by flipping through the book.
// Functions follow the template interface of the specification (section 12).

// The number of every section, for the running head.
#let number-label = <turnto-number>

// The running head: the first and last section that start on this page, or the
// section that continues from the page before. Nothing before the first section.
#let running-head() = context {
  let p = here().page()
  let all = query(number-label)
  if all.len() == 0 or all.first().location().page() > p { return }
  let on = all.filter(m => m.location().page() == p).map(m => m.value)
  let label = if on.len() == 0 {
    let before = all.filter(m => m.location().page() < p)
    if before.len() == 0 { return }
    str(before.last().value)
  } else if on.len() == 1 or on.first() == on.last() {
    str(on.first())
  } else {
    str(on.first()) + "–" + str(on.last())
  }
  let side = if calc.odd(p) { right } else { left }
  align(side, text(size: 8pt, weight: "bold", number-width: "tabular", label))
}

#let book(title: "", author: "", lang: "en", width: 108mm, height: 174.5mm, bleed: 3mm, margin: 11mm, body) = {
  set document(title: title, author: if author == "" { () } else { author })
  set page(
    width: width + 2 * bleed,
    height: height + 2 * bleed,
    margin: margin + bleed,
    header-ascent: 35%,
    header: running-head(),
    footer: none,
  )
  set text(lang: lang, size: 9pt, font: ("Libertinus Serif",), hyphenate: true)
  set par(justify: true, leading: 0.55em, spacing: 0.8em, first-line-indent: 0pt)
  body
}

#let title-page(title, author) = {
  page(header: none)[
    #v(1fr)
    #align(center)[
      #text(size: 19pt, weight: "bold", title)
      #if author != "" [ #v(1em) #text(size: 10pt, author) ]
    ]
    #v(2fr)
  ]
}

#let part-title(title) = {
  v(0.3em)
  align(center, text(size: 11pt, weight: "bold", smallcaps(title)))
  v(0.5em)
}

#let front(title, body) = {
  if title != none { part-title(title) }
  body
  v(0.8em)
}

#let rules(title, body) = {
  part-title(title)
  body
}

#let checkbox = box(width: 0.7em, height: 0.7em, stroke: 0.45pt, baseline: 0.1em)

#let sheet(title: "", initial: "", current: "", stats: (), counters: (), inventory-title: "", inventory: 10, codewords-title: "", codewords: (), notes-title: "") = {
  pagebreak(weak: true)
  part-title(title)
  set text(size: 8.5pt)
  if stats.len() > 0 {
    table(
      columns: (1fr, 1.7cm, 1.7cm),
      stroke: 0.45pt,
      inset: 5pt,
      [], text(weight: "bold", initial), text(weight: "bold", current),
      ..stats.map(s => (text(weight: "bold", s), [], [])).flatten(),
    )
  }
  if counters.len() > 0 {
    v(0.4em)
    table(columns: (1fr, 3.4cm), stroke: 0.45pt, inset: 5pt, ..counters.map(c => (text(weight: "bold", c), [])).flatten())
  }
  v(0.4em)
  text(weight: "bold", inventory-title)
  // Two columns of lines, to keep the sheet on one small page.
  let rows = calc.ceil(inventory / 2)
  grid(
    columns: (1fr, 1fr),
    column-gutter: 0.8em,
    ..range(2).map(c => table(
      columns: (1.3em, 1fr),
      stroke: (x, y) => (bottom: 0.45pt),
      inset: 4pt,
      ..range(c * rows, calc.min(inventory, (c + 1) * rows)).map(i => (str(i + 1), [])).flatten(),
    )),
  )
  if codewords.len() > 0 {
    v(0.4em)
    text(weight: "bold", codewords-title)
    v(0.15em)
    grid(columns: (1fr, 1fr), row-gutter: 0.5em, ..codewords.map(w => [#checkbox #h(0.25em) #w]))
  }
  v(0.5em)
  text(weight: "bold", notes-title)
  block(width: 100%, height: 1fr, stroke: 0.45pt)
  pagebreak()
}

#let sections-start() = {
  pagebreak(weak: true)
}

// Invisible start and end markers of a section, with their page and vertical position:
// `typst query` reads them (I202, I203, layout loop).
#let marker(id, edge) = context [#metadata((id: id, edge: edge, page: here().page(), y: here().position().y / 1pt))#label("turnto-" + edge)]

// `key` is the unit key of the section: the start marker sits on the line of the number.
#let section(n, keep: false, key: none, body) = {
  let content = {
    v(1.2em, weak: true)
    if key != none { marker(key, "start") }
    // Sticky: the number never stays alone at the foot of a page.
    block(sticky: true, width: 100%, align(center, text(size: 11pt, weight: "bold", [#metadata(n)#number-label#str(n)])))
    v(0.2em)
    body
  }
  block(width: 100%, breakable: not keep, content)
}

#let effect(body) = par(text(style: "italic", body))

#let choice(body) = pad(left: 0.8em, par(body))

#let roll(body) = par(body)

#let roll-table(rows) = pad(left: 0.8em, table(columns: 2, stroke: none, inset: (x: 3pt, y: 1.5pt), ..rows))

#let ending(body) = {
  v(0.3em)
  align(center, text(weight: "bold", body))
}

#let duel(headers: (), enemies: (), body) = {
  v(0.2em)
  set text(size: 8.5pt)
  table(
    columns: (1fr, auto, auto),
    stroke: 0.45pt,
    inset: 4pt,
    ..headers.map(h => text(weight: "bold", h)),
    ..enemies.map(e => (
      e.at(0),
      str(e.at(1)),
      [#str(e.at(2)) #h(0.3em) #box(range(e.at(2)).map(_ => checkbox).join(h(0.8pt)))],
    )).flatten(),
  )
  set text(size: 9pt)
  body
}

#let spot(path, width: 100%, position: center, alt: none) = {
  align(position, image(path, width: width, alt: alt))
}

// A full-page plate. It floats to the next page that has room for it.
// With bleed, the image covers the whole page, past the trim edge.
#let plate(path, caption: none, bleed: false, area: 150mm, page-w: 114mm, page-h: 180mm, offset: 14mm) = {
  place(top + center, float: true, clearance: 0pt, block(width: 100%, height: area, {
    if bleed {
      place(top + left, dx: -offset, dy: -offset, image(path, width: page-w, height: page-h, fit: "cover"))
      if caption != none { place(bottom + center, dy: offset / 2, text(size: 7pt, style: "italic", caption)) }
    } else {
      align(center + horizon, {
        image(path, width: 100%, height: area - 2em, fit: "contain")
        if caption != none { text(size: 7pt, style: "italic", caption) }
      })
    }
  }))
}
