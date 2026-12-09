# References: find good examples for an ask

A proposed design, December 2026. Not built yet. Mockup: https://claude.ai/artifact/U3wNZpBSVYCGu3cc2YEpc1

References is a search for design examples. A person (or an agent) describes what they're
making. Agents work out which kinds of examples it needs, look in good sources for each kind,
screen every piece against the ask, and lay the best ones out on a board. The person keeps or
drops them, and **Design from these** hands the kept ones to Designs, where an agent designs
from them.

It replaces the Library in docs/WEB-DESIGN.md as the main way to start a design: a library
only holds what we write, while the best examples are already out there. Live pages and
`frames` from that plan stay; Designs needs them to design what's found.

## Why

- **Good results start from good references.** Agents that start from a blank page make
  generic pages; the skills that do well (MotionSites' among them) start from a strong
  finished example.
- **Finding them is the slow part for a person.** It means a dozen tabs across galleries,
  each with its own search, then judging which fit.
- **Pylon is a browser with agents in it.** Agents can open real sites, scroll, watch what
  moves, take pictures and judge them. They can use sources the person is signed in to.
- **It isn't only for web pages.** App screens, dashboards, slides, a logo or a loader all
  start the same way. Designs, App Builder and Dashboards can all start a search.

## How a search runs

1. **Ask.** A line or two: what it is, for whom, the mood. It can come from the References
   page, from Designs ("Find references"), or from an agent (`pyl refs search`).
2. **Plan.** An agent reads the ask and writes the plan: the kinds it needs (whole pages,
   scroll motion, type, color, photos…), a query for each, and the sources to use, picked
   from the Sources list by kind. The person sees the plan and can untick a kind, add a
   source, or change it in words. Search starts it.
3. **Collect.** One hidden task per source, side by side, under the search's task (the same
   mechanism as Ask for a change). Each opens the source's search for its query, reads the
   results, and opens the best few: a picture of each, a filmstrip if it moves (`frames`),
   its address, its title, and what the source says about it (author, date, license).
   Each stays within the source's limits (below).
4. **Screen.** Each piece is scored against criteria taken from the ask:
   - **Fit:** does it match what was asked (kind, mood, subject)?
   - **Quality:** is it well made: type, spacing, polish?
   - **Fresh:** how recent; old trends score lower unless asked for.
   - **Use:** reference only, or free to use (and under which license)?
   Pieces are compared side by side within a kind, which models judge better than one at a
   time. Near-duplicates are merged; each kept piece gets one line on why it fits and one on
   what to take from it.
5. **Board.** The best 3–6 per kind, grouped, with their fit and why. Results arrive as they
   come; the person can start looking at once. **Keep** and **Drop** on each; **More like
   this** on one runs another round toward it. Drops teach the next round too.
6. **Design from these.** The kept pieces, with their pictures, frames and "what to take",
   go to Designs: a new design or the one the search came from. The design agent reads them
   as references and makes its own, copying nothing.

## Sources

The list of sources is a file the person and agents can change: `data/sources.json`.
Pylon ships a starter list (below). The Sources page shows it by kind, with a switch for each
and **Add source**; agents use `pyl refs sources`.

A source:

```json
{
  "id": "awwwards",
  "name": "Awwwards",
  "url": "https://www.awwwards.com",
  "kinds": ["pages", "motion"],
  "search": "https://www.awwwards.com/websites/?text={q}",
  "via": "browse",
  "signIn": false,
  "use": "reference",
  "license": "",
  "limit": 12,
  "on": true,
  "notes": "Juried; Site of the Day is the strongest. Each result opens to the live site.",
  "added": { "by": "Pylon", "at": "2026-12-09" }
}
```

| Field | |
| --- | --- |
| `kinds` | what it's good for, from the kinds below |
| `search` | its search address, `{q}` for the query; empty if it has none (the agent browses its categories) |
| `via` | `browse` (Pylon's own browser, public pages), `web:<connection>` (the person's signed-in connection), `api:<connection>` or `mcp:<server>` (the source's own, with the person's key or plan), or `person` (person only, below) |
| `signIn` | needs an account to be useful; the source is used only once its connection exists |
| `use` | `reference` (look, don't copy), `free` (may be used in the design, under `license`), or `mixed` (says per piece) |
| `limit` | most pages an agent opens there per search |
| `on` | used in plans, or not |
| `notes` | what it's good at and how to read it, for the planning agent |
| `terms` | what its terms say about automated access, checked when it's added: `ok`, `api-only` or `no`. With `no`, `via` is `person`: the board links its search for the person to open, and no agent visits it |

Kinds: `pages` (whole sites and landing pages), `screens` (app and web UI, flows),
`sections` (heroes, pricing, footers), `components` (buttons, cards, inputs), `motion`
(animation and interaction), `moodboard` (visual inspiration), `type`, `color`, `photos`
(stock photos and video usable in a design), `icons` (icons and illustrations), `3d`
(models, scenes, textures), `brand` (logos and identity), `systems` (design systems).

Adding one: paste an address on the Sources page, or `pyl refs sources add <url>`. An agent
fills in the rest: it finds the search address by trying one, reads the terms (setting `terms` and `via`) and license,
picks the kinds, and writes a line of notes. One an agent adds on its own shows as **New**
until the person keeps it, and isn't used in plans before that. Removing one is a switch, or
Remove.

### The starter list

Researched December 2026; search addresses marked ✓ were tried, the rest are checked when the
source is first used. **Ref** = reference only; **Free** = may be used, under its license.
**Via** says how agents reach it: `browse` (Pylon's browser), `api`/`mcp` (the source's own,
with the person's key or account), or **person only** (its terms forbid automated access, so
the board links its search for the person to open).

| Source | Kinds | Via | Use |
| --- | --- | --- | --- |
| **Pinterest** (pinterest.com) | moodboard, everything | person only; `api` once Pinterest approves an app (its terms ban scraping; robots.txt disallows all) | Ref |
| **MotionSites** (motionsites.ai) | pages, sections, motion | browse; more with an account | Ref |
| **Showreel** (showreel.design) | motion: launch videos, logo animation | browse | Ref |
| **React Bits** (reactbits.dev) | components, motion | browse | Ref |
| **Uiverse** (uiverse.io) | components: buttons, loaders, cards | browse | Ref (MIT, but we write our own) |
| **GSAP showcase and demos** (gsap.com/showcase) | motion: scroll, interaction | browse | Ref |
| **Design Bookmark** (designbookmark.com) | components, motion, tools | browse | Ref |
| Awwwards (awwwards.com) | pages, motion | browse: `/websites/?text={q}` ✓ | Ref |
| Recent, formerly Godly (recent.design) | pages, motion, brand | browse | Ref |
| SiteInspire (siteinspire.com) | pages | browse | Ref |
| Land-book (land-book.com) | pages, sections | browse | Ref |
| Lapa Ninja (lapa.ninja) | pages, sections | browse | Ref |
| One Page Love (onepagelove.com) | pages | browse: `/?s={q}` | Ref |
| Mobbin (mobbin.com) | screens, flows, sections | `mcp` with the person's plan (its terms ban bots) | Ref |
| Refero (refero.design) | screens, styles | `mcp` with the person's plan | Ref |
| Page Flows (pageflows.com) | flows | browse, signed in | Ref |
| Magic UI (magicui.design) | components, motion | browse | Ref |
| shadcn blocks (ui.shadcn.com/blocks) | sections, components | browse | Ref |
| Relume (relume.io) | sections, site maps | browse | Ref |
| 21st.dev | components | browse | Ref |
| Codrops (tympanus.net/codrops) | motion | browse: `/?s={q}` | Ref |
| CodePen (codepen.io) | motion, components | browse: `/search/pens?q={q}` | Ref |
| Motion examples (motion.dev/examples) | motion | browse | Ref |
| LottieFiles (lottiefiles.com) | motion | `api` | Free (Lottie Simple License, per file) |
| Rive community (rive.app/community) | motion | browse | per file |
| Dribbble (dribbble.com) | moodboard, motion | person only (its terms ban scraping) | Ref |
| Behance (behance.net) | moodboard, brand | person only (robots.txt blocks AI agents) | Ref |
| Savee (savee.com) | moodboard | signed in; terms to check | Ref |
| Cosmos (cosmos.so) | moodboard | signed in; terms to check | Ref |
| Are.na (are.na) | moodboard | `api` | Ref |
| Typewolf (typewolf.com) | type | browse | Ref |
| Fonts In Use (fontsinuse.com) | type | browse | Ref |
| Google Fonts (fonts.google.com) | type | `api` | Free (mostly SIL OFL) |
| Fontshare (fontshare.com) | type | `api` | Free (ITF Free Font License) |
| Coolors (coolors.co) | color | browse | Free |
| Realtime Colors (realtimecolors.com) | color | browse | Free |
| Happy Hues (happyhues.co) | color | browse | Free |
| Unsplash (unsplash.com) | photos | `api` | Free (Unsplash License) |
| Pexels (pexels.com) | photos, video | `api` | Free (Pexels License) |
| Coverr (coverr.co), Mixkit (mixkit.co) | video | browse | Free (their licenses) |
| Lucide, Phosphor, Heroicons | icons | browse | Free (ISC, MIT, MIT) |
| Iconify (iconify.design) | icons, many sets | `api` | per set |
| unDraw, Open Peeps | illustrations | browse | Free (unDraw license, CC0) |
| Poly Haven (polyhaven.com) | 3d, textures | `api` | Free (CC0) |
| Sketchfab (sketchfab.com) | 3d | `api`, signed in to download | per model |
| Spline community (spline.design/community) | 3d | browse | per file |
| Brand New (underconsideration.com/brandnew) | brand | browse | Ref |
| BP&O (bpando.org) | brand | browse: `/?s={q}` | Ref |
| Logobook (logobook.com) | brand | browse | Ref |
| Design Systems Surf (designsystems.surf) | systems | browse | Ref |
| Storybook showcase (storybook.js.org/showcase) | systems | browse | Ref |

Bold: the top picks named when this was planned. Three of them need care: Pinterest's terms
forbid automated access, so it's person-only until an official API app is approved; React
Bits and Uiverse are references, as everywhere in our plans: we write our own.

Products that already do part of this, to learn from: Mobbin's plain-language search and
its MCP; Refero's semantic search and "Styles" with an MCP for coding agents; Savee and
Cosmos, which search by image and color. None plans a search across many sources and screens
the results for one ask; that is what References adds.

## Rights and good manners

- **Pictures of other people's work are references.** They stay inside the search, for the
  person and the agent that designs from them. A shared search shares links and lines, not
  the pictures; each person's Pylon takes its own.
- **Only `free` sources go into a design,** and the license travels with the piece (Unsplash,
  Pexels, open-license fonts and icons). The design agent says which ones it used.
- **Visit like a person:** a few pages per source per search (`limit`), cached for a day, no
  bulk collecting, and sources whose terms forbid automated access are person-only, or reached only through their own API or MCP. An agent working in the person's browser still counts as automated under those terms.
- **No sign-ins are shared.** A signed-in source uses the person's own connection, and only
  in their Pylon.

## The app

References is a Pylon app (APPS.md): `cmd` `refs`.

```
data/sources.json            the sources (above)
data/searches/<id>/search.json  the ask, the plan, its state, the task, kept and dropped
data/searches/<id>/results/<n>.json  one piece: source, address, title, kind, scores, why,
                             what to take, use and license, kept or dropped
data/searches/<id>/shots/    its pictures and frames
```

| `pyl refs …` | |
| --- | --- |
| `search "<ask>" [--for <design>]` | plans and runs a search; prints its id |
| `plan <id>` / `plan <id> "<change>"` | the plan, or change it |
| `results <id> [--kind] [--kept]` | the board as text: each piece with its scores and why |
| `keep <id> <n>` / `drop <id> <n>` / `more <id> <n>` | as on the board |
| `sources [--kind]` | the sources |
| `sources add <url> [--kinds …]` / `sources remove <id>` / `sources on|off <id>` | change the list |
| `use <id> --design <design>` | Design from these |

The design agent in Designs reads a search with `pyl refs results <id> --kept` and the
pictures in its folder.

## Screens (see the mockup)

1. **Ask, and the plan:** the ask on top; under it, what it needs: each kind with its query
   and sources, a tick to leave it out; Search. Earlier searches below.
2. **The board:** grouped by kind, each piece with its picture, fit, why, source, Keep or
   Drop; how far it's got; Design from these.
3. **One result:** the picture and its frames; fit, quality, fresh and whether it moves,
   each with a reason; what to take from it; whether it may be used; Keep, More like this,
   Open the site.
4. **Sources:** the list by kind, with access, use and a switch; Add source.

## First version

- Kinds: pages, sections, motion, type, color, photos.
- The starter sources for those kinds, `browse` only; signed-in sources once their
  connection exists.
- Plan, collect, screen and the board; Keep, Drop, More like this; Design from these into
  Designs.
- The Sources page and `pyl refs sources`.

Later: the other kinds, starting from App Builder and Dashboards, sharing a search, and
a person's taste learned across searches.

## Open questions

- **Speed and cost.** A search opens dozens of pages and screens each piece with a model.
  First results should show within a minute and the board fill in over a few. Is a limit
  per search (pages, minutes) needed in Settings?
- **Taste.** Screening by a model is fair, not great. Curated sources, criteria from the
  ask, side-by-side judging and the person's keeps and drops make up for it; is that enough,
  or should a search learn from past searches?
