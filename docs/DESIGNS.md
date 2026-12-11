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

- Asking starts a task for that change. It's hidden (`hidden`, `under`: the design's task) and
  shows only as the change's card in the design's task, which shows as working while it runs.
  With no design task here (gone, or another workspace), the change's own task is shown instead.
  A change's run writing the design doesn't make it the design's task, and the design stays
  beside the design's task.
- The run is told how to read the whole design (`pyl designs read` / `shot` with no artboard) and
  the design task's conversation (`pyl tasks show <id>`).
- Replying sends the reply to the same task, or starts a new one with the thread so far if that
  task is gone or belongs to another Pylon.
- Changes on one artboard take turns, so two agents never rewrite the same page at once.
  Changes on different artboards run side by side.
- The change's status follows its task. When the task ends, the agent's last words become its
  reply, unless it replied itself with `pyl designs reply`. `--ask` leaves it waiting on the person.
- Undo on an agent's reply puts back each artboard it wrote as it was before that run.
- Replying to a finished change runs it again. Nothing is resolved: a change that looks right is
  left alone.

## For agents

`pyl designs` (see `pyl designs --help`): `new`, `write` (adds or replaces an artboard), `read`
(an artboard's HTML only, so `read > page.html`, edit, `write --file page.html` round-trips),
`shot` (a PNG of each artboard), `changes [<n>]`, `reply <n> "<text>" [--ask]`, `open`, `remove`,
`delete`, `picture` and `pictures`. Artboards are complete pages with no scripts and nothing from
the network: system fonts, inline SVG, and pictures from the design's `pictures/`.

## The pages

- `browser://designs`: every design as a card with its first artboard, and how many changes are
  working or need you.
- `browser://design/?d=<design>`: the artboards on a canvas. Ask for a change (C): click a part
  or drag over an area. The Changes panel floats over the canvas and lists every change with its
  status; closed, a small summary takes its place. After asking, only the part's pin stays; while
  it's being changed a ring turns around the part. A finished change leaves no mark. Beside the
  design's task, a pin (or a row in the panel) brings its card in the task into view; on its own,
  a pin opens the change's thread beside it, with Reply, Stop and Undo.
- In the design's task, each change is one line where it was asked: the part's picture, its
  number, what was asked and how it's going (with Stop while it runs). Clicking it opens the agent's
  replies and yours, with Undo and Reply; it opens by itself when the agent asks something, when
  you reply to it, or when its pin is clicked. Reply makes the task's box
  reply to that change (even while the task works). Hovering a card, or replying to it, outlines
  its part on the design. The canvas pans and zooms like a design tool: scroll or drag to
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
page, each picture an artboard shows, and each change are values of their own, so two people
asking for changes don't overwrite each other. Pictures go first, and big values go in messages of
their own, under the relay's 1 MB. A change runs in the Pylon of whoever asked last; everyone sees its status.
