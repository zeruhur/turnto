// Turnto "classic" print template, for Typst 0.13 or later.
// The compiler writes every sentence; this file only decides how the book looks.
// Functions follow the template interface of the specification (section 12).

#let book(title: "", author: "", lang: "en", width: 148mm, height: 210mm, bleed: 3mm, margin: 15mm, body) = {
  set document(title: title, author: if author == "" { () } else { author })
  set page(
    width: width + 2 * bleed,
    height: height + 2 * bleed,
    margin: margin + bleed,
    footer: context {
      let n = counter(page).get().first()
      if n > 1 { align(center, text(size: 8pt, str(n))) }
    },
  )
  set text(lang: lang, size: 10pt, font: ("Libertinus Serif",), hyphenate: true)
  set par(justify: true, leading: 0.62em, spacing: 0.95em)
  body
}

#let title-page(title, author) = {
  page(footer: none)[
    #v(1fr)
    #align(center)[
      #text(size: 26pt, weight: "bold", title)
      #if author != "" [ #v(1.2em) #text(size: 12pt, author) ]
    ]
    #v(2fr)
  ]
}

#let part-title(title) = {
  v(0.5em)
  align(center, text(size: 14pt, weight: "bold", smallcaps(title)))
  v(0.8em)
}

#let front(title, body) = {
  if title != none { part-title(title) }
  body
  v(1em)
}

#let rules(title, body) = {
  part-title(title)
  body
}

#let checkbox = box(width: 0.75em, height: 0.75em, stroke: 0.5pt, baseline: 0.1em)

#let sheet(title: "", initial: "", current: "", stats: (), counters: (), inventory-title: "", inventory: 10, codewords-title: "", codewords: (), notes-title: "") = {
  pagebreak(weak: true)
  part-title(title)
  if stats.len() > 0 {
    table(
      columns: (1fr, 2.4cm, 2.4cm),
      stroke: 0.5pt,
      inset: 7pt,
      [], text(weight: "bold", initial), text(weight: "bold", current),
      ..stats.map(s => (text(weight: "bold", s), [], [])).flatten(),
    )
  }
  if counters.len() > 0 {
    v(0.6em)
    table(columns: (1fr, 4.8cm), stroke: 0.5pt, inset: 7pt, ..counters.map(c => (text(weight: "bold", c), [])).flatten())
  }
  v(0.6em)
  text(weight: "bold", inventory-title)
  table(columns: (1.5em, 1fr), stroke: (x, y) => (bottom: 0.5pt), inset: 6pt, ..range(inventory).map(i => (str(i + 1), [])).flatten())
  if codewords.len() > 0 {
    v(0.6em)
    text(weight: "bold", codewords-title)
    v(0.2em)
    grid(columns: (1fr, 1fr, 1fr), row-gutter: 0.6em, ..codewords.map(w => [#checkbox #h(0.3em) #w]))
  }
  v(0.8em)
  text(weight: "bold", notes-title)
  block(width: 100%, height: 1fr, stroke: 0.5pt)
  pagebreak()
}

#let sections-start() = {
  pagebreak(weak: true)
}

// Invisible start and end markers of a section, with their page: `typst query` reads them (I202, I203, layout loop).
// The vertical position (in points from the top of the page) lets the layout loop measure each section.
#let marker(id, edge) = context [#metadata((id: id, edge: edge, page: here().page(), y: here().position().y / 1pt))#label("turnto-" + edge)]

// `key` is the unit key of the section: the start marker sits on the line of the number.
#let section(n, keep: false, key: none, body) = {
  let content = {
    v(1.6em, weak: true)
    if key != none { marker(key, "start") }
    // Sticky: the number never stays alone at the foot of a page.
    block(sticky: true, width: 100%, align(center, text(size: 13pt, weight: "bold", str(n))))
    v(0.3em)
    body
  }
  block(width: 100%, breakable: not keep, content)
}

#let effect(body) = par(text(style: "italic", body))

#let choice(body) = pad(left: 1em, par(body))

#let roll(body) = par(body)

#let roll-table(rows) = pad(left: 1em, table(columns: 2, stroke: none, inset: (x: 4pt, y: 2pt), ..rows))

#let ending(body) = {
  v(0.4em)
  align(center, text(weight: "bold", body))
}

#let duel(headers: (), enemies: (), body) = {
  v(0.3em)
  table(
    columns: (1fr, auto, auto),
    stroke: 0.5pt,
    inset: 5pt,
    ..headers.map(h => text(weight: "bold", h)),
    ..enemies.map(e => (
      e.at(0),
      str(e.at(1)),
      [#str(e.at(2)) #h(0.4em) #box(range(e.at(2)).map(_ => checkbox).join(h(1pt)))],
    )).flatten(),
  )
  body
}

#let spot(path, width: 100%, position: center, alt: none) = {
  align(position, image(path, width: width, alt: alt))
}

// A full-page plate. It floats to the next page that has room for it.
// With bleed, the image covers the whole page, past the trim edge.
#let plate(path, caption: none, bleed: false, area: 180mm, page-w: 154mm, page-h: 216mm, offset: 18mm) = {
  place(top + center, float: true, clearance: 0pt, block(width: 100%, height: area, {
    if bleed {
      place(top + left, dx: -offset, dy: -offset, image(path, width: page-w, height: page-h, fit: "cover"))
      if caption != none { place(bottom + center, dy: offset / 2, text(size: 8pt, style: "italic", caption)) }
    } else {
      align(center + horizon, {
        image(path, width: 100%, height: area - 2em, fit: "contain")
        if caption != none { text(size: 8pt, style: "italic", caption) }
      })
    }
  }))
}
