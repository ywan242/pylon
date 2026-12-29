# Designs

Screens and layouts that agents draw and people look at. An agent writes each artboard as a
whole HTML page. A person points at a part of it (or drags over an area) and asks for a change;
each change runs on its own (several at once) and shows as a card in the task that drew the
design. People don't edit artboards here.

## On disk

`<workspace>/Designs/<design>/`

- `design.json`: title, artboards (`id`, `title`, `w`, `h`), version, who changed it last, the task that made it.
- `boards/<id>.html`: one page per artboard.
- `changes.json`: the changes. Each has a number, its artboard, an anchor (an element's CSS path,
  label and box; a marked area; or the whole artboard), who asked, and a thread of messages from
  people and the agent. An agent's message lists the artboard versions it wrote (`edits`), for
  Undo. `state` is `queued`, `working`, `needs` (the agent asked something), `done`, `stopped`,
  `failed` or `resolved` (older changes; nothing resolves them now). `host` is the Pylon that runs
  it (whoever asked last) and `task` its task there. `thumb` is a small picture of the part asked
  about, taken as it was asked.
- `history/<id>.v<n>.html`: each artboard as it was before version n changed it.
- `pictures/<name>`: the pictures its artboards show (see Pictures).

## Pictures

Photos, illustrations and product shots are real pictures, made with `pyl designs picture` (the
user's own OpenAI or Nano Banana sign-in, as `pyl image`). Each goes in the design's `pictures/`,
made smaller for a page (at most 1800 px, a JPEG unless it's see-through, under 700 KB), and an
artboard names it: `<img src="pictures/hero.jpg">` or `url(pictures/hero.jpg)`. Artboards still
load nothing: wherever one is shown, pictured, exported or drafted, Pylon puts each picture in as
a `data:` URL. An artboard that names a picture the design doesn't have isn't saved.

A picture is never replaced. `pyl designs picture <design> --edit pictures/hero.jpg "warmer"`
makes `hero-2.jpg` with only that changed and writes each artboard that showed `hero.jpg` again
to show it: a new version, so Undo brings the old picture back. A change asked on a picture runs
this way rather than redrawing the artboard. No image maker ready: the agent leaves a plain block.

## How a change runs

- What's asked on a design is a comment: a message to the agent that made it (docs/COMMENTS.md).
- Changes asked before there were comments had a task each, hidden under the design's. They still
  show as cards in its conversation, with Undo (each artboard as it was before that run). A reply
  goes to the agent that made the design, as a message with the thread.

## For agents

`pyl designs` (see `pyl designs --help`): `new`, `write` (adds or replaces an artboard), `read`
(an artboard's HTML only, so `read > page.html`, edit, `write --file page.html` round-trips),
`shot` (a PNG of each artboard), `changes [<n>]` (from before there were comments), `open`, `remove`,
`delete`, `picture` and `pictures`. Artboards are complete pages with no scripts and nothing from
the network: system fonts, inline SVG, and pictures from the design's `pictures/`.

## The pages

- `browser://designs`: every design as a card with its first artboard, and how many older changes are
  working or need you.
- `browser://design/?d=<design>`: the artboards on a canvas, with Comment (C) in the header
  (docs/COMMENTS.md). The canvas pans and zooms like a design tool: scroll or drag to pan
  (space-drag while pointing), ⌘-scroll or pinch to zoom at the pointer, ⌘+ / ⌘− / ⌘0, Shift+1 to fit.
- Changes asked before there were comments stay as cards in the conversation they were asked in,
  with their replies and Undo.

## Safety

An artboard is untrusted: an agent or someone it's shared with wrote it. It's served at
`browser://design/board` with a CSP that allows no scripts and no network, and shown in a frame
with `sandbox="allow-same-origin"` (no `allow-scripts`), so the page can read it to place pins.
Screenshots render in their own session, with scripts off and every request but `data:` and
`blob:` cancelled.

## Sharing

A design shares like a note or a sheet (SHARING.md): its list of artboards, each artboard's
page, each picture an artboard shows, and each change are values of their own, so two people
asking for changes don't overwrite each other. Pictures go first, and big values go in messages of
their own, under the relay's 1 MB. A change runs in the Pylon of whoever asked last; everyone sees its status.
