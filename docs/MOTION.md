# Motion: a library of web animations that agents apply

Research and a proposed design, December 2026. Not built yet. Mockup: https://claude.ai/artifact/Ri8aZy8XK3qNizUtpYgVhs

Motion is for small animated parts of web pages: hover effects, scroll reveals, text effects,
loaders, transitions between views and micro-interactions. It isn't for intro videos.
A person browses effects that play live, picks one, and points at the part of a design, app
or page where it should go. An agent applies the effect there, adapting it as asked.

## What's out there

### Libraries and galleries: inspiration only

We copy nothing from these into the library, whatever the license. Each is a place to see what
people make and how it feels. Every effect in Motion is written by us, from scratch. Their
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
| GSAP (incl. ScrollTrigger, SplitText) | engine, now free | GreenSock Standard License: not open source; no use in tools that compete with Webflow's visual animation builder | fine if the project uses it; Motion itself ships none |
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
can see the result: an agent can't watch an animation. Motion fills both gaps.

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

What we take from it, each built our own way (see Design): a cost and a mood on each effect,
sets, a contact sheet, a QA report with frames, and the one-signature rule in the guide. What
we don't: whole-page templates and a video shelf. Motion is about the parts of a page.

## Why App Builder wasn't enough

App Builder makes an app from a description, and the result is generic. Here the hard part is
the content: effects that are good, checked and safe to reuse, plus an agent that knows how to fit
one into someone else's page and can see what it did. That makes Motion a library, a guide and
a way to check, not just a page.

## Design

Motion is a Pylon app (APPS.md): `Apps/motion/`, with `cmd` set to `motion`. The app is
bundled with Pylon. Its library isn't: effects load from the web, so new ones arrive without a
new Pylon.

### Where effects live

**The library is hosted next to the app catalog,** in the same GitHub repo (`pylon-apps`) and
published the same way (APPS.md, The catalog):

```
pylon-apps/
  apps/…                      the app catalog, as now
  effects/<id>/               one effect: effect.json, effect.css, effect.js?, demo.html, notes.md, poster.webp
  dist/effects/index.json     every effect: id, name, category, one line, tech, works in, version, size, sha256
  dist/effects/index.json.sig signed with the catalog's key
  dist/effects/<id>.json      one effect's files, as a bundle
```

- **Publishing:** `node bin/pylon-catalog.js effects <repo> --key …` runs the effect checks
  (below), writes each bundle, and signs a new index; push `dist/`. Adding an effect is a
  commit to the repo, nothing in Pylon changes.
- **Loading:** Pylon fetches the index when Motion opens (at most hourly) and checks its
  signature with the key it already ships with. The grid draws from the index and each effect's
  `poster.webp`. An effect's bundle is fetched when it is opened, previewed live or used, then
  checked against its hash and kept in a cache. Offline, the cached effects and posters still
  work, and the rest show as not loaded.
- **Why Pylon fetches, not the page:** effects carry CSS and JS that run in previews and get
  written into people's pages, so only signed effects get in. The app's page still can't reach
  the network: it asks Pylon for the index and bundles through `pylon.call`, as it does for
  everything else.
- **Two kinds of effect:** library effects are read-only, in Pylon's cache outside the
  workspace. The person's own effects (New effect, Ask for a variant) are files in the app's
  `data/effects/`, shown with the library and marked Yours. A variant of a library effect is a
  copy in `data/` that names the effect it came from.
- **Scale:** the index stays small (a line per effect, about 300 bytes; 1,000 effects is about
  300 KB), so search and filters run on it locally. If it outgrows that, it can be split by
  category without changing the bundles.
- **Hosting:** `raw.githubusercontent.com`, like the app catalog. Moving to GitHub Pages or a
  CDN later only changes the address in `catalog-config.json`; the signatures don't change.

### Its files

Each effect, from the library or the person's own:

```
effects/<id>/
  effect.json   name, category, one line, when to use it, tech (css | js), cost (light |
                medium | heavy), mood words (calm, playful, technical…), works in (designs,
                apps, pages), knobs (name, default, what it does), inspired (optional)
  effect.css    the effect, scoped to one class (.glow), with its reduced-motion rule
  effect.js     only if it needs JS: no libraries, cleans up after itself
  demo.html     the preview: a small page using the effect, nothing from the network
  notes.md      how to apply it, what to watch for, how to adapt the knobs
  poster.webp   a still for the grid, before it plays (library effects; made by the build)

The app's own data/:
data/effects/<id>/  the person's own effects, in the same shape
data/uses.json  where each effect went: design / app / page, the part, the change's number
```

The same checks run in the library's build and in `checkData` for the person's own: an effect
has a reduced-motion rule and gated hover, it animates only compositor properties (or says why
not), and it loads nothing from the network and no library.

### Functions (`pyl motion …`)

| | |
| --- | --- |
| `list [--cat] [--find]` | the effects, a line each, library and the person's own |
| `show <id>` | its files and notes, fetched if they aren't cached: what an agent reads before applying it |
| `guide` | the rules above, as the agent's skill for any animation work |
| `frames <target> [--at 0,150,300]` | a filmstrip: the page or artboard with every animation paused at those times (`document.getAnimations()`, `currentTime`), so an agent can see motion. Also a QA report: desktop and phone width, the first frame (no blank flash), console errors, overflow, and whether reduced motion turns it off |
| `sheet [--cat] [--mood]` | a contact sheet: numbered posters of the effects that match, so an agent picks by eye |
| `sets` | effects that work together on one page: one signature and its quiet partners |
| `used <id> --where … --n …` | records where it went |

`frames` is the one new power. It runs in Pylon's screenshot session, like `pyl apps shot`
and `pyl designs shot`. It's useful outside Motion too: any agent that adds an animation can
check it.

### Screens (see the mockup)

1. **Library:** a grid of effects that play live: loops for loaders and text, a loop of the
   hover state for hover effects, and in the app they play on hover. It has categories,
   search, and a "Works in designs" filter. New effect is in the top right.
2. **An effect:** a big preview with Replay, ¼ speed, Light/Dark and Reduced motion. Beside
   it: what it's for, what the agent can change, where it's been used, and the CSS with Copy.
   **Use it** and **Ask for a variant**.
3. **Use it:** a short menu (recent designs, apps, a page in a tab, a folder). Picking one
   opens it in Ask for a change with the effect attached. The person clicks the part and can
   add how to adapt it ("a bit slower"). It's the ask box Designs and apps already have, with
   one chip added.
4. **In the task:** the change runs like any Ask for a change (APPS.md, Asking an agent):
   a hidden task under the design's task, one line with Reply, and a ring on the part. The
   agent's reply carries a filmstrip from `pyl motion frames`, so the person sees what it did
   without playing it.
5. **New effect:** describe it, or give a page and say which motion. The agent studies it
   there and writes its own version; it doesn't copy the site's code. Ask for a variant works
   the same way, starting from an effect. Both show as a ring on the new card while the agent
   works.

### How an agent applies an effect

1. `pyl motion show <id>` and `pyl motion guide`.
2. Read the target: `pyl designs read`, the app's page, or the project's files. Look for its
   framework and its own motion tokens.
3. Pick the cheapest form that fits. In a design artboard (no scripts) only CSS works:
   scroll reveals use `animation-timeline: view()`, and text is split into spans in the
   markup. In an app or a project it may add `effect.js`, or use a library the project
   already has.
4. Scope the effect to the part and keep its reduced-motion and hover rules. Add no credits
   or comments.
5. `pyl motion frames` on the result. Reply with one line and the filmstrip.
6. `pyl motion used`.

### First version

- About 30 of our own effects across the six categories, all CSS-first, published to the
  library in `pylon-apps`.
- The library, an effect, Use it on designs and app pages, and the `guide`, `show`, `list`,
  `sheet` and `frames` commands.
- The guide includes the one-signature rule: one memorable effect per screen, two to four quiet
  ones, at most one heavy one.

Later: pages in tabs and project folders as targets, New effect from a page, variants, sets,
and sharing an effect.

### Open questions

- **Previews that need JS.** An app page runs only scripts from `page/`. An effect's
  `effect.js` lives in `data/`. Previews need a frame that may run it: sandboxed, no
  same-origin, no network. Otherwise JS effects show a recorded loop instead.
- **Where Use it lives.** It's a chip in the existing ask box, so Designs and App Builder
  need a small hook to take an attached effect.
- **GSAP.** An agent may write GSAP into a user's project when the project already uses it.
  Motion itself ships none.
