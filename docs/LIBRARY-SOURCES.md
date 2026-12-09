# Library: where web search looks

Research and a proposed design, December 2026. Not built yet. Library mockup:
https://claude.ai/artifact/7hCLqFUtgTiUeVx7N5kL1R

The Library app (a visual Files app with mood boards that sort themselves) can also search
the web live: results come in as thumbnails, you pin the good ones, and saving one captures it
and files it like a drop. How good those results are depends almost entirely on where Pylon
looks. Two test runs showed it:

- A general web search found good leads, but half came from one site and many had the right
  words and the wrong look.
- The same searches on chosen galleries (Typographic Posters, SiteInspire's category pages)
  came back much better. Galleries' own search boxes (Awwwards, Dribbble) were the worst.

So Pylon searches **a chosen list of sources for each kind of item** first, and the general
web only as a fallback. Each source has its own way in. Pylon still looks at every result
(a screenshot judged against the question), because colour and mood can't be searched for on
most of these sites.

Sites were checked on 8 December 2026. "Unverified" means we couldn't load it ourselves.

## Ways in, best first

1. **MCP server.** Several galleries now run one for agents. Structured results, filters, no
   scraping. Some are free, most need the person's own account.
2. **API** with the person's key (Are.na, Unsplash, Pexels, Vimeo).
3. **RSS or JSON feed.** Good for "what's new" and for keeping a local index of a source.
4. **Browse a filter page.** Most galleries have clean URLs per category, style, colour or
   font (`/websites/category/editorial`). Pylon picks the page from the question and reads it.
5. **Site-limited web search.** Works well where the item pages describe themselves
   (Typographic Posters).
6. **The person's signed-in connection** in Pylon's browser, for sites that need an account.

Pages are read in Pylon's own browser, not plain HTTP: several sites refuse curl but load
normally in a browser. A site that shows a human check is left out for that search, not worked
around.

## The sources

### Websites and landing pages

| Source | Why | Way in | Filters | Previews |
| --- | --- | --- | --- | --- |
| One Page Love | Hand-picked, updated daily | **Free MCP**, no sign-in (`api.onepagelove.com/mcp`, beta, rate-limited); RSS `/feed` | Genre, section, style, colour, platform, typeface | Images, some video |
| SiteInspire | Best for editorial and studio sites | RSS `/websites/feed`; `/websites/category/{slug}` | Style, type, subject (no colour) | Images |
| Awwwards Sites of the Day | Juried, production grade | `/websites/{category\|tag\|tech}/`; colour: `?award=sites_of_the_day&palette=%23HEX`; SOTD RSS. Never its search box | Category, tag, tech, colour | Images |
| Minimal Gallery | Calm, minimal, portfolio | RSS `/feed/`; `/tag/{x}/`, `/platform/{x}/` | Type, platform | Images |
| Httpster | Strong typographic picks | `/style/{x}/`, `/type/{x}/` | Style, type | Images |
| Curated.design | ~3,000 sites and sections | MCP (free account searches; style filters are Pro) | Industry, style, mood, layout | Images, some video |
| recent.design (was Godly) | Hand-picked mixed feed: sites, motion, launch videos | Plain pages, `/websites` | Kind only | **Video** |

Also: Made in Webflow and Framer's gallery (big, noisy, good category pages), Dark Mode Design.
Left out: Land-book and Lapa Ninja (human check on every page, feeds too).

### Sections and web UI patterns

| Source | Why | Way in | Filters | Previews |
| --- | --- | --- | --- | --- |
| Mobbin | Best structured | MCP `search_sections` (person's paid account) | Section type | Images |
| One Page Love sections | Free | Same MCP; `/section/{x}` | Section type + the above | Images |
| Landingfolio | 4,600+ components | `/components/{type}`; `?color={hex}` (Pro) | Type, industry | Images |
| Awwwards Elements | The only one with the motion | `/elements/{type}/`, `/elements/%23HEX/` | ~45 types, colour | **Video** |
| SaaS Landing Page | SaaS pages by page type | RSS `/feed/`; `/tag/`, `/font/` | Page type, font, stack | Images |

Niche add-ons: Navbar Gallery, Footer.design, CallToInspiration (login, pricing, empty states).

### App screens and flows

| Source | Why | Way in |
| --- | --- | --- |
| Mobbin | Widest: iOS, Android, web, screens and flows | MCP (paid account) |
| Refero | 125k screens, 8k flows, styles | MCP (paid) |
| Nicelydone | Deepest for SaaS web apps | MCP (account; paid unverified) |
| Page Flows | Flows as video | Paid, no API: signed-in connection only |

Screenlane and UI Movement are gone (both redirect to Page Flows).

### Web motion and interaction

| Source | Why | Way in | Previews | Code |
| --- | --- | --- | --- | --- |
| Codrops Creative Hub | Best signal, source on almost every demo | RSS `/codrops/feed/`; `/hub/tag/{slug}` | **Video** | GitHub |
| Awwwards Elements | Short clips in exactly our categories (scroll, transition, cursor, loading) | `/elements/{category}/` | **MP4** | No |
| recent.design | Hundreds of clips in plain pages | `/i/{id}-{slug}` | **MP4** | No |
| motion.dev examples | 555 examples in 28 categories | `?category=`, `?platform=` | Poster + live demo | Yes (some paid) |
| 60fps.design | Best for app micro-interactions (mobile) | `/shots/filter/{tag}` | **MP4** | No |

**Sources that come with the prompt or code** (checked 9 Dec 2026). For motion these beat any
gallery: a result carries what made it, so an agent can build in that style instead of guessing
from a clip.

| Source | What it is | Way in | Each item has |
| --- | --- | --- | --- |
| MotionSites (motionsites.ai) | 1,000+ animated site designs, hero sections, sections, pricing, 3D and interactive; by industry | **MCP** `studio.motionsites.ai/api/mcp` (sign in; free to connect, every design on paid plans); browse `/design/{slug}` | Live preview, the prompt, code (paid), background videos |
| Prompt Motion (prompt-motion.com) | Motion videos made with Claude, each with the prompt or skill behind it | Browse by topic (Product UI, Kinetic type, Charts, Diagrams, Particles…), item `/{handle}-{id}`; a Claude "Pro" library is on a waitlist | Video, the prompt, model and effort, link to the maker's post |
| Prompt Motion (promptmotion.io) | Curated code-driven animations, many its own studies | Browse by topic (Typography, Charts & data, Explainers, UI motion, Abstract) | Video, prompt, **open HTML and MP4** |
| Design Bookmark, Motion (designbookmark.com/motion) | ~70 animated UI components running live (buttons, inputs, cards, text, AI) | Browse by kind; some Pro | Live demo, "copy for Claude / Codex" |
| Design Bookmark, Inspirations (designbookmark.com/inspirations) | Hand-picked work from makers on X: web, interface, motion, branding, illustration, posters | Browse by kind | Picture or clip, the maker credited, link to the post |

Design Bookmark's home page is a directory of 2,900 design tools, not inspiration; only the two
pages above are sources.

CodePen and Dribbble have the content but no way in: both put a human check on every page,
CodePen's API has no search or picks, Dribbble's API only covers your own shots. Muzli has an
MCP and a daily feed of picks from both; worth testing as the way to reach them.

### Motion design, animation, titles

| Source | Why | Way in | Previews |
| --- | --- | --- | --- |
| Vimeo Staff Picks | Fresh daily, hand-picked | RSS with thumbnails and player; oEmbed, no key | Video |
| Motionographer | Best editorial signal | RSS `/feed/`; `/tag/{slug}/` | GIF / stills, Vimeo inside |
| LottieFiles | Animations that play and can be reused | **Official MCP** (account) | Live |
| Rive Marketplace | Interactive vector animation | `/marketplace/featured/` | Live (unverified) |
| Behance featured | Wide reach | Featured RSS only; gallery pages refuse bots | Covers |

Art of the Title stopped in September 2025 and its feed now serves spam: archive only, never
its feed. Stash's videos need a subscription.

### 3D, WebGL, shaders

| Source | Why | Way in |
| --- | --- | --- |
| Codrops Hub (`three-js`, `webgpu`, `glsl` tags) | Polished, recent, with source | As above |
| three.js forum Showcase | Daily posts, open | Discourse `.json` / `.rss` |
| Awwwards `/websites/webgl/`, `/websites/three-js/` | Production grade | Browse |
| threejs.org grid and examples | Trusted, static | Browse |
| Shadertoy | Deepest for shaders | Person's key; human check on the API: may only work in the browser |

### Posters, print, editorial

| Source | Why | Way in | Item details |
| --- | --- | --- | --- |
| Typographic Posters | Moderated, contemporary, high signal | Site-limited web search (no search URL) | Designer, size, technique, year |
| Fonts In Use (formats) | Posters, covers, magazines, packaging | `/in/2/formats/{id}/{slug}`; RSS `main.rss`, `staff-picks.rss` | Typefaces, year, designers |
| magCulture | Independent magazines, covers, spreads | Atom `/blogs/journal.atom` | Title, issue |
| Letterform Archive Online | Historical | Unverified whether an account is needed | Rich |

Poster Poster didn't respond and looks gone. The Zürich museum's poster collection is behind a
human check.

### Branding and identity

| Source | Why | Way in |
| --- | --- | --- |
| Brand New | Daily, deepest archive, before/after | Industry and tag pages (no feed) |
| BP&O | Identity and packaging | RSS `/feed/`; `/logos/{slug}` |
| Identity Designed | Case studies by studio and sector | RSS `/feed/`; `/sector/{slug}/` |
| Mindsparkle Mag | Branding, packaging, web | RSS `/feed`; `/categories/{slug}` |
| The Brand Identity | Projects and typefaces | `/project/{slug}`, `/typeface/{slug}` |

### Typography

| Source | Why | Way in |
| --- | --- | --- |
| Fonts In Use | Best typeface → examples index | `/typefaces/{id}/{slug}`; RSS |
| Typewolf | Pairings and type on sites | Font pages `/{font}`; Site of the Day stopped Dec 2025 |
| The Brand Identity (typefaces) | New releases | `/typeface/{slug}` |

Type Specimens stopped in 2021.

### Illustration

| Source | Why | Way in |
| --- | --- | --- |
| It's Nice That | Daily, very high signal | `/illustration`, `/graphic-design` (no feed; search is members-only) |
| Booooooom | Art, illustration, photo | RSS `/feed/`; `/blog/art/` |
| Illustration Age | News and features | RSS `/feed/` |

### Photography and art direction

| Source | Why | Way in | Item details |
| --- | --- | --- | --- |
| Cosmos | Best art-directed mood imagery, can hide AI images | Search pages load without sign-in (`/search/elements/{q}`); no API | Little |
| Film-grab | Film stills | RSS; browse by director, DoP, aspect ratio, year | Director, DoP, camera, lenses |
| Unsplash | Stock, colour search | API (`color`, `orientation`) | Photographer, colour |
| Pexels | Stock photo and video, colour search | API (`color` hex) | Photographer, colour |

ShotDeck is paid and refuses bots.

### Your own boards

| Where | Way in |
| --- | --- |
| Are.na | Official API; v3 with a personal token (send Pylon's own User-Agent; anonymous clients are blocked). Best fit |
| Savee | **Official MCP** to your saves plus 6M references (Pro) |
| Cosmos | No API; a public cluster's page can be read |
| Pinterest | API needs app approval, and apps registered after Sep 2026 are refused other people's boards. Board RSS still answers but may be stale. Fallback: your signed-in Pinterest in Pylon's browser |
| Eagle | A local Mac app: its library is a folder on disk, read directly |

## How sources work in Pylon

### A source is a small recipe

```json
{
  "id": "siteinspire",
  "name": "SiteInspire",
  "kinds": ["website"],
  "way": "browse",
  "home": "https://www.siteinspire.com",
  "browse": {
    "category": "/websites/category/{slug}",
    "categories": ["editorial", "portfolio", "e-commerce", "…"]
  },
  "feed": "/websites/feed",
  "previews": "image",
  "filters": ["style", "type", "subject"],
  "needs": null,
  "skip": ["Sponsored", "Mobbin"],
  "checked": "2026-12-08"
}
```

`way` is `mcp`, `api`, `feed`, `browse`, `websearch` or `connection`. An MCP or API source
names the Pylon connection it uses (`"connection": "mobbin"`), so its key or sign-in lives
where every other connection's does. `needs` says what the person must bring (an account, a
paid plan, a key). `skip` lists the marks of ads and sponsored items on that site.

### Pylon's own list

- Kept with the Library samples in the `pylon-apps` repo, `library/sources/<id>.json`, and
  published in the same signed index (WEB-DESIGN.md, Where samples live). We add, fix or retire
  a source with a commit; nothing in Pylon changes.
- Each one is checked weekly by the build: does the page or feed answer, is there anything new
  in the last 90 days, does a test question still return results. A source that fails twice is
  marked resting and drops out of searches until fixed.
- Sources that need an account show in the Sources panel greyed, with what they need
  ("Connect your Mobbin account"). Free ones are on from the start.

### Adding your own

The Sources panel in the Library lists every source by kind, each with a switch, how many of
its results you've saved, and when it last answered. Four ways to add one:

1. **Paste a link.** A gallery, a blog, a studio's work page, an Are.na channel. An agent opens
   it in Pylon's browser and works out the way in: a feed, an MCP or API it advertises, the
   filter pages and their URL pattern, what an item page holds, how ads are marked. It writes
   the recipe, runs two test questions, and shows you six results from each. You press **Add**
   (or tell it what's wrong). The recipe is kept in the Library's data, and you can open it.
2. **Connect an account.** For a source with an MCP or API (Mobbin, Refero, Savee, LottieFiles,
   Are.na, Unsplash): this is an ordinary Pylon connection, and the Library offers it from the
   source's greyed row. Your boards on Are.na, Savee or Pinterest become a source too: searches
   include them, marked as yours.
3. **From something you saved.** When you save an item from a site that isn't a source yet and
   it looks like a gallery or a studio, the item offers **Add <site> as a source**.
4. **A folder.** An Eagle library or any folder of images on disk, read in place.

Your own sources stay on your Mac. Sharing one with someone is sharing its recipe; their
sign-ins are their own.

### Items that carry how they were made

A saved item can hold more than a picture: the prompt that made it, its code or a link to it,
and the model it was made with, when the source gives them (MotionSites, Prompt Motion, Design
Bookmark's Motion, Codrops). The item page shows them under **How it's made**, and **Use in a
design** hands them to the agent with the frames, so it starts from a working recipe rather than
a still. Pylon also looks at the element itself on save (a video, a WebGL canvas, CSS or Lottie)
and says so. Our own samples' notes take the same shape: what to ask for, timing and easing,
layers, and what to keep.

### Which sources a search uses

- The question picks the kinds ("poster", "moves on scroll", "pricing page") and Pylon asks
  every source of those kinds, in parallel, at most a few results each, so no one site fills
  the page.
- For a `browse` source, the agent picks the filter page from the question (SiteInspire's
  editorial category for "editorial studio", Awwwards' colour filter for "rust and cream").
- Each result's screenshot is scored against the question, and results are sorted by that
  score times the source's weight.
- **Weights learn.** A source starts at 1. Saving its results raises it, "less like this" and
  never saving lower it. You can pin one high or turn it off.
- The general web is asked only when the chosen sources return too few good results, and its
  results are marked as such.
- An agent using `pyl library search --web` goes through the same sources. It sees which source
  each result came from.

## Open questions

- Keep a local index of the feed-based sources (refreshed daily) so searching them is instant
  and works offline, or ask them live each time? Live is simpler; an index is faster and lets
  Pylon search by colour itself.
- Free MCP sources (One Page Love) are rate-limited betas. If they become paid, they move to
  "needs an account".
- Which paid sources to suggest by default: Mobbin and Savee cover the most, for $9–$15 a month.
