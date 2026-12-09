# Web pages in Designs

Research and a proposed design, December 2026. Not built yet. The Library here is now later work: docs/INSPIRATION.md (Inspiration, a search for design examples) is the main way to start a design. Live pages and `frames` still stand. Mockup: https://claude.ai/artifact/Ri8aZy8XK3qNizUtpYgVhs

Designs becomes the place to design web pages that move: hover effects, scroll reveals, text
effects, loaders, transitions and micro-interactions, on whole pages that agents draw.
Three things are added to Designs:

- **Live pages:** an artboard can run its own scripts, sandboxed and offline, so it plays the
  way the site will.
- **The Library:** a panel of samples written by us and loaded from the web: whole pages,
  sections, and effects that play. Pick one and click where it goes (or start a design from a
  page), and an agent makes it the person's own.
- **Look and fix:** every change an agent makes is checked in frames, at desktop and phone
  width, with reduced motion, before it says it's done.

Turning a design into a site comes later.

An earlier version of this plan was a separate Motion app. It was folded into Designs because
people want a good page, not a loose effect, and Designs already has the canvas, Ask for a
change, and the hidden-task changes with a ring on the part.

## What's out there

### Libraries and galleries: inspiration only

We copy nothing from these into the library, whatever the license. Each is a place to see what
people make and how it feels. Every effect in the Library is written by us, from scratch. Their
licenses still matter for one thing: what an agent may use when it's working in a person's own
project that already depends on one of them.

| Source | What it is | License | In a person's own project |
| --- | --- | --- | --- |
| Anime.js v4 | vanilla JS engine (timeline, scroll, SVG, text split) | MIT | fine if the project uses it |
| Motion core (motion.dev) | JS/React/Vue engine; `animate`, `scroll`, `inView` | MIT | fine if the project uses it |
| Motion+ examples and APIs | 580+ examples; some APIs (FX) under the Motion+ Licence | paid; a product reselling it needs a Builder's Licence | only if the person has their own license |
| AutoAnimate | one-call list animations | MIT | fine if the project uses it |
| Magic UI | React + Tailwind + Motion components | MIT | fine if the project uses it |
| Uiverse (galaxy repo) | ~3,000 HTML/CSS elements | MIT (repo) | fine if the project uses it |
| Animista | generated CSS keyframes | FreeBSD, keep notice | fine if the project uses it |
| Codrops demos | articles with downloadable demos | MIT unless stated; articles not | per demo |
| CodePen | public pens | MIT by default, unless the pen says otherwise | per pen |
| MDN | View Transitions, scroll-driven animation samples | samples CC0 | fine |
| GSAP (incl. ScrollTrigger, SplitText) | engine, now free | GreenSock Standard License: not open source; no use in tools that compete with Webflow's visual animation builder | fine if the project uses it; Pylon itself ships none |
| Animate.css v4 | ~80 CSS keyframe classes | Hippocratic License 2.1 | fine if the project uses it |
| Lottie files | free animations on LottieFiles | Lottie Simple License: no compiling them into a similar service | a file the person brings |
| React Bits | React effects | MIT + Commons Clause: no redistributing, even ported | only if the person has their own license |
| Aceternity UI | React effects | own license: no redistributing source | only if the person has their own license |
| Hover.css | CSS hover classes | MIT only for non-commercial; OEM license for tools like ours | only if the person has their own license |

Sources: gsap.com/standard-license, motion.dev/plus, github.com/animate-css/animate.css (LICENSE),
github.com/magicuidesign/magicui, ui.aceternity.com/licence, github.com/DavidHDev/react-bits
(LICENSE.md), blog.codepen.io/documentation/licensing, tympanus.net/codrops/licensing,
lottiefiles.com/page/license, github.com/uiverse-io/galaxy, animista.net/faq,
github.com/IanLunn/Hover (license.txt), MDN's attribution page.

**So:** every effect is **our own implementation** of a common pattern, written in plain CSS
with as little JS as we can manage. The patterns aren't anyone's: a lift on hover, an underline
sweep, a fade-up reveal. We look at how others do them, then write ours without their code open.
An effect's `inspired` field may name what we looked at; there's no third-party code to credit.

The platform now does most of this without libraries. CSS scroll-driven animations
(`animation-timeline: view()`) are Baseline as of October 2026. Same-document View Transitions
are Baseline, but cross-document ones aren't yet. `@starting-style`, WAAPI and
`prefers-reduced-motion` work everywhere Pylon runs.

### How the best catalogs show effects

- Categories and search: Text, Backgrounds, Buttons, Loaders, Scroll, Micro (Magic UI,
  React Bits, Aceternity).
- Each item has Preview and Code with Copy, and a Replay button for entrances (Animista,
  Animate.css).
- A props panel that changes the preview (React Bits, Animista). Here those become the knobs an
  agent can change, not sliders.
- License badges, like Free and Pro.

### Agent skills for animation

Published skills, all MIT: Emil Kowalski's `animate` and `review-animations`
(github.com/emilkowalski/skills); Motion's AI Kit, with a `/motion` skill and an MCP at
mcp.motion.dev; GreenSock's `gsap-skills`; LottieFiles' `motion-design-skill`. Anthropic's
`frontend-design` (Apache-2.0) has a paragraph on motion. They agree on:

- **Should it move at all?** Things used 100+ times a day, or from the keyboard: no.
  Things used often: subtle. Rare moments: that's where delight goes. Each animation needs
  a reason: feedback, where something went, a state change, softening a jump.
- **The cheapest tool that works:** a CSS transition, then `@starting-style`, then a CSS
  animation, then WAAPI, then a library.
- **Only `transform` and `opacity`** (and `clip-path`, `filter`). Never `transition: all`.
  Use `will-change` only while something is moving.
- **Timing:** a press takes 100–160ms, a tooltip 125–200ms, a menu 150–250ms and a modal
  200–500ms; UI mostly stays under 300ms. Use ease-out to enter, ease-in-out to move,
  `cubic-bezier(0.23,1,0.32,1)` for a strong curve, and 30–80ms between staggered items.
- **Always shipped with it:** under `prefers-reduced-motion` it fades or does nothing
  (WCAG 2.3.3); hover effects sit behind `@media (hover:hover) and (pointer:fine)`; loops
  stop after 5s or can be paused (WCAG 2.2.2).
- **When applying to someone's code:** use their own duration and easing tokens, scope
  selectors to the part, and add no credits or comments to their code.

No skill handles "take this effect from a catalog and graft it onto existing markup", and none
can see the result: an agent can't watch an animation. The Library and `frames` fill both gaps.

### MotionSites' skill (github.com/Motionsites-AI/claude-skill)

A free Claude plugin, about 3,000 stars, for building whole cinematic landing pages, not single
effects. Its instructions, references and screenshot script are MIT. Its 16 example designs
and its media (hosted hero videos) are © MotionSites and may not be redistributed. As with
every source here, we take ideas, not text or code. What it does well:

- **Start from a strong reference, then make it yours.** The agent picks one finished design
  that fits the brief's mood, keeps its structure and its one memorable idea, and replaces
  copy, colors and media.
- **Recipes with real numbers.** 58 techniques in 7 files (video, surfaces and buttons, type
  and text, depth and pointer, scroll, 3D, layout). Each says what it is and when to use it,
  gives exact values (durations, easing curves, blur radii), and has a vanilla version, a React
  variant, notes for reduced motion and phones, and a cost: light, medium or heavy.
- **One signature per page.** One memorable technique, two to four quiet ones (an entrance, a
  material, a reveal), at most one heavy one, never five effects in one screen. It names a few
  sets that work together, such as a video hero or an editorial portfolio.
- **Pick by eye.** Media sits on numbered contact sheets, so the agent looks at pictures
  instead of guessing from names.
- **Look once, fix what matters.** A script takes desktop, mobile and an early frame (to catch
  a blank flash), and reports console errors, broken media, overflow and missing fonts. A
  rubric scores ten things from 1 to 10; the agent fixes every blocking problem and the two
  weakest scores, then looks once more.
- **A paid MCP** for the full library, with the free sample in the skill.

What we take from it, each built our own way (see Design below): a cost and a mood on each
effect, a contact sheet, a report with frames, the one-signature rule in the guide, and whole
pages to start from, written by us. What we don't take: their designs, their video shelf, or a prompt
mode for other builders.

## Why App Builder wasn't enough

App Builder makes an app from a description, and agents starting from a blank page make generic
pages. Good results come from three things the research keeps finding: strong pieces to start
from, rules with real numbers, and looking at the result before calling it done. This plan gives
Designs all three.

## Design

### Live pages

Today an artboard runs no scripts (DESIGNS.md, Safety). CSS animations already play there, but
anything that needs JS doesn't: a magnetic button, a count-up, a scrubbed scroll.

- **A live artboard** is marked `live` in `design.json`. It's served from an origin of its own
  (`browser://design-live`, one per design) with a CSP that allows its own inline scripts and
  nothing from the network, in a frame with `sandbox="allow-scripts"` and no
  `allow-same-origin`. It can't reach Pylon, the design's other pages or the network.
- **Pins and rings** on a live artboard are placed by Pylon reading the frame from its own
  isolated world (as page tools and the guide do), not by the canvas reading the frame.
- **Screenshots** of a live artboard run its scripts in the screenshot session, with every
  request but `data:` and `blob:` still cancelled.
- **Agents** write live artboards with `pyl designs write … --live`. A plain artboard stays the
  default: still pictures and layouts don't need scripts.
- **Play** on the canvas: live artboards play while they're on screen and stop when they're
  not. A Reduced motion switch in the top bar plays every artboard as a person with that
  setting would see it.

### The Library

A panel on the design's page, beside the canvas: **Library**, next to Changes. It holds three
kinds of samples, all written by us, all live:

| Kind | What one is | Categories | Use it |
| --- | --- | --- | --- |
| **Pages** | a whole page with one signature idea, made of sections and effects | Launch, Pricing, Portfolio, Waitlist, Docs, Event, Shop | **Start a design from it** (an agent makes it yours from a line of brief) or **Add as an artboard** |
| **Sections** | one band of a page | Nav, Hero, Features, Pricing, Quotes, Call to action, FAQ, Footer | click where it goes: between two sections, or over one to replace it |
| **Effects** | motion on a part | Hover, Scroll, Text, Loaders, Transitions, Micro | click the part it goes on |

- **The grid:** search across all three, a switch for the kind, and its categories. Effects
  play (hover ones while the pointer is on them); pages and sections show as small live
  pages, and play their own effects when hovered.
- **One sample,** opened in the panel: a bigger preview, its signature idea, what the agent
  can change, where it's been used in this workspace, and what it's made of (a page lists its
  sections and effects, each one a link). Effects add Replay, ¼ speed and Reduced motion.
  Buttons: **Use it** and **Ask for a variant**.
- **Use it** turns on Ask for a change with the sample attached as a chip. From there it's an
  ordinary change (DESIGNS.md, How a change runs): a hidden task under the design's task, one
  line there with Reply, and a ring on the part (or the new artboard) while it runs.
  **Start a design from it** makes a new design and its task, and asks for one line: what
  it's for.
- **Made yours, not pasted:** the agent keeps the sample's structure, spacing and signature,
  and replaces its words, colors, type and pictures with the person's. A section dropped into
  a design takes that design's colors and type. No sample text is ever left in.
- **Pictures:** samples carry no photos or videos of anyone's. They use drawn shapes and
  marked picture slots; the agent fills them with the person's pictures, or generated ones
  where Pylon has a tool for it, or leaves the drawn shapes.
- **Several at once:** an ask can carry more than one sample ("this hero, and words rise on
  its headline"), or none, and the agent picks from the Library.
- **New sample:** describe it, or give a page and say which part. An agent studies it and
  writes our own version, without copying the site's code. Ask for a variant starts from a
  sample. Both are the person's own, marked Yours.

### Where samples live

**The library is hosted next to the app catalog,** in the same GitHub repo (`pylon-apps`) and
published the same way (APPS.md, The catalog):

```
pylon-apps/
  apps/…                        the app catalog, as now
  library/<kind>/<id>/          one sample (below); kind is pages, sections or effects
  dist/library/index.json       every sample: id, kind, name, category, one line, tech, cost, mood, uses, version, size, sha256
  dist/library/index.json.sig   signed with the catalog's key
  dist/library/<kind>/<id>.json one sample's files, as a bundle
```

- **Publishing:** `node bin/pylon-catalog.js library <repo> --key …` runs the checks (below),
  writes each bundle and a poster, and signs a new index; push `dist/`. Adding a sample is a
  commit to that repo; nothing in Pylon changes.
- **Loading:** Pylon fetches the index when a Library opens (at most hourly) and checks its
  signature with the key it already ships with. The grid draws from the index and the posters.
  A sample's bundle is fetched when it's previewed live, opened or used, checked against its
  hash, and cached. Offline, cached samples still work.
- **Why Pylon fetches:** samples carry HTML, CSS and JS that run in previews and end up in
  people's pages, so only signed samples get in.
- **The person's own samples** (New sample, variants) are files in the workspace:
  `<workspace>/Designs/.library/<kind>/<id>/`, in the same shape, shared like a design.
- **Scale:** about 300 bytes a sample in the index, so 1,000 samples is about 300 KB, searched
  locally. It can be split by kind later without changing the bundles.
- **Hosting:** `raw.githubusercontent.com`, like the app catalog. Moving to GitHub Pages or a
  CDN only changes the address; the signatures stay.

A sample:

```
library/<kind>/<id>/
  sample.json   name, kind, category, one line, when to use it, signature (pages, sections),
                tech (css | js), cost (light | medium | heavy), mood words (calm, playful,
                technical…), knobs (name, default, what it does), uses (the sections and
                effects a page or section is made of, by id), inspired (optional)
  index.html    the sample: a complete page (a section or a page), or a small demo (an
                effect), nothing from the network
  effect.css    effects: the effect, scoped to one class (.glow), with its reduced-motion rule
  effect.js     effects that need JS: no libraries, cleans up after itself
  notes.md      how to use it: what to keep, what to make the person's own, what to watch for
  poster.webp   a still for the grid (made by the build)
```

The checks, in the build and for the person's own: nothing from the network and no library;
every effect has a reduced-motion rule and gated hover and animates only compositor properties
(or says why not); loops stop or can be paused; pages and sections pass the frames report at
desktop and phone width, use marked picture slots rather than real people or brands, and every
id in `uses` exists.

### Look and fix

`pyl designs frames <design> [<artboard>] [--at 0,150,300]` renders the artboard with every
animation paused at those times (`document.getAnimations()`, `currentTime`), as a filmstrip, so
an agent can see motion. With it comes a short report:

- desktop and phone width;
- the first frame, to catch a blank flash;
- console errors and overflow (live pages);
- the same frames with reduced motion, to show it's calmer or still.

The run that makes a change looks once and fixes what's blocking before it replies. Its reply
carries the filmstrip, so the person sees what moved without playing it. The task's line for
the change shows the filmstrip too.

### For agents

Added to `pyl designs` (see `pyl designs --help`):

| | |
| --- | --- |
| `library [--kind] [--cat] [--mood] [--find]` | the Library, a line each, the person's own included |
| `library --sheet …` | a contact sheet: numbered posters of the samples that match, to pick by eye |
| `sample <id>` | its files and notes, fetched if they aren't cached |
| `motion` | the guide: the rules in the research above, as a skill for any animation work |
| `frames …` | the filmstrip and report (Look and fix) |
| `write … --live` | writes a live artboard |

A change with a sample attached tells its run which sample, and to:

1. read the sample (`pyl designs sample`) and, for motion, the guide (`pyl designs motion`);
2. read the artboard, and use its own colors, type and timing;
3. for a page or section: keep its structure, spacing and signature; write the person's words,
   fill picture slots, and bring in the effects it uses;
4. for an effect: pick the cheapest form that fits, CSS on a plain artboard (scroll reveals
   with `animation-timeline: view()`, text split into spans in the markup), the effect's JS on
   a live one; scope it to the part and keep its reduced-motion and hover rules;
5. add no credits or comments, and leave no sample text;
6. look with `frames`, fix what's blocking, and reply with one line and the filmstrip.

The guide's page rule: one memorable effect per screen, two to four quiet ones, at most one
heavy one. Pages in the Library follow it, so starting from one starts right.

### Later

- **To a site:** Build it turns a design into code in a project folder, in the project's own
  framework, carrying the sections and effects it used.
- **Elsewhere:** Use it on an app's page and on a page in a tab, with the same chip.
- Sharing a sample, and sets of effects that go together.

### First version

1. Live pages in Designs.
2. The Library panel and its hosting, with our own samples: about 30 effects, 24 sections
   (three per category) and 6 pages built from them, all CSS-first; Use it and Start a design
   from it; the `library`, `sample` and `motion` commands.
3. `frames` and its report, used by every change's run.

Each step is useful on its own and can ship alone. The library grows by commits after that.

### Open questions

- **Live pages and sharing.** A shared design's live artboard runs scripts someone else wrote.
  It's sandboxed and offline, but should a person see a note the first time?
- **GSAP and other libraries.** An agent may use a library a person's project already has
  when it builds the site. Live artboards load none.
- **Fonts.** Samples use system fonts so they need nothing from the network. Should Pylon
  bundle a few open-license fonts for pages that want more character?
