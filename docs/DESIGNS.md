# Designs

Screens and layouts that agents draw and people look at. An agent writes each artboard as a
whole HTML page; a person points at a part of it, says what to change, and sends the notes back.
People don't edit artboards here.

## On disk

`<workspace>/Designs/<design>/`

- `design.json`: title, artboards (`id`, `title`, `w`, `h`, `ok`), version, who changed it last, the task that made it.
- `boards/<id>.html`: one page per artboard.
- `notes.json`: the notes. Each has a number, its artboard, an anchor (an element's CSS path, label
  and box; a marked area; or the whole artboard), the text, and a state: `open`, `sent` or `done`,
  with the agent's reply.
- `history/<id>.v<n>.html`: earlier versions of each artboard.

## For agents

`pyl designs` (see `pyl designs --help`): `new`, `write` (adds or replaces an artboard), `read`,
`shot` (a PNG of each artboard), `notes`, `done <n> --reply`, `open`, `remove`, `delete`.
Artboards are complete pages with no scripts and nothing from the network: system fonts,
inline SVG, `data:` images.

## The pages

- `browser://designs`: every design as a card with its first artboard.
- `browser://design/?d=<design>`: the artboards side by side. Comment (C) points at an element,
  Mark an area (M) drags a box, Looks good marks an artboard done. Send gives the open notes to
  the task that made the design, or starts one. The canvas pans and zooms like a design tool:
  scroll or drag to pan (space-drag while leaving notes), ⌘-scroll or pinch to zoom at the
  pointer, ⌘+ / ⌘− / ⌘0, Shift+1 to fit.

## Safety

An artboard is untrusted: an agent or someone it's shared with wrote it. It's served at
`browser://design/board` with a CSP that allows no scripts and no network, and shown in a frame
with `sandbox="allow-same-origin"` (no `allow-scripts`), so the page can read it to place notes.
Screenshots render in their own session, with scripts off and every request but `data:` and
`blob:` cancelled.

## Sharing

A design shares like a note or a sheet (SHARING.md): its list of artboards, each artboard's
page, and each note are values of their own, so two people adding notes don't overwrite each other.
