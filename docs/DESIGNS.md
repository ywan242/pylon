# Designs

Screens and layouts that agents draw and people look at. An agent writes each artboard as a
whole HTML page. A person points at a part of it (or drags over an area) and asks for a change;
each change runs as its own task and is a thread with the agent working on it. People don't
edit artboards here.

## On disk

`<workspace>/Designs/<design>/`

- `design.json`: title, artboards (`id`, `title`, `w`, `h`), version, who changed it last, the task that made it.
- `boards/<id>.html`: one page per artboard.
- `changes.json`: the changes. Each has a number, its artboard, an anchor (an element's CSS path,
  label and box; a marked area; or the whole artboard), who asked, and a thread of messages from
  people and the agent. An agent's message lists the artboard versions it wrote (`edits`), for
  Undo. `state` is `queued`, `working`, `needs` (the agent asked something), `done`, `stopped`,
  `failed` or `resolved`. `host` is the Pylon that runs it (whoever asked last) and `task` its
  task there.
- `history/<id>.v<n>.html`: each artboard as it was before version n changed it.

## How a change runs

- Asking starts a task for that change. Replying sends the reply to the same task, or starts a
  new one with the thread so far if that task is gone or belongs to another Pylon.
- Changes on one artboard take turns, so two agents never rewrite the same page at once.
  Changes on different artboards run side by side.
- The change's status follows its task. When the task ends, the agent's last words become its
  reply, unless it replied itself with `pyl designs reply`. `--ask` leaves it waiting on the person.
- Undo on an agent's reply puts back each artboard it wrote as it was before that run.
- Resolve closes a change. Replying to a resolved or finished change reopens it.

## For agents

`pyl designs` (see `pyl designs --help`): `new`, `write` (adds or replaces an artboard), `read`
(an artboard's HTML only, so `read > page.html`, edit, `write --file page.html` round-trips),
`shot` (a PNG of each artboard), `changes [<n>]`, `reply <n> "<text>" [--ask]`, `open`, `remove`,
`delete`. Artboards are complete pages with no scripts and nothing from the network: system
fonts, inline SVG, `data:` images.

## The pages

- `browser://designs`: every design as a card with its first artboard, and how many changes are
  working or need you.
- `browser://design/?d=<design>`: the artboards on a canvas. Ask for a change (C): click a part
  or drag over an area. The Changes panel floats over the canvas and lists every change with its
  status; closed, a small summary takes its place. A pin opens its change's thread beside it, with
  Reply, Resolve, Stop and Undo. The canvas pans and zooms like a design tool: scroll or drag to
  pan (space-drag while asking), ⌘-scroll or pinch to zoom at the pointer, ⌘+ / ⌘− / ⌘0,
  Shift+1 to fit.

## Safety

An artboard is untrusted: an agent or someone it's shared with wrote it. It's served at
`browser://design/board` with a CSP that allows no scripts and no network, and shown in a frame
with `sandbox="allow-same-origin"` (no `allow-scripts`), so the page can read it to place pins.
Screenshots render in their own session, with scripts off and every request but `data:` and
`blob:` cancelled.

## Sharing

A design shares like a note or a sheet (SHARING.md): its list of artboards, each artboard's
page, and each change are values of their own, so two people asking for changes don't overwrite
each other. A change runs in the Pylon of whoever asked last; everyone sees its status.
