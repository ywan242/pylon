# Design system

One look for Pylon and every app in it: the shell (sidebar, tabs, menus, task lines), Pylon's own
pages (Set up, a task, a connection, Settings), the built-in apps (Calendar, Sheets, Files, Notes,
Designs, Dashboards, Inspiration) and apps people build.

It is ours. We read other systems to learn what works (Apple's HIG, Radix Colors, Vercel Geist,
GitHub Primer, Atlassian, Material 3 motion, Linear, Raycast) and copied none of their values or
code.

Mockup: the design canvas "Pylon design system" (token sheet, components, before and after),
https://claude.ai/artifact/3uK6TrAeLTs9cuceaE1bfz

## Principles

1. **Light first.** Design and check every screen in light. Dark is a second set of the same tokens,
   never a separate design.
2. **Quiet by default.** White page, gray sidebar, near-black text, one blue accent. Color means
   something: blue is where you are or what you can act on, ember is an agent at work or waiting on
   you, red is danger. Nothing else gets a color.
3. **No decoration that means nothing.** No glows, gradients, floating pictures, dashed boxes or
   badges that say what is already obvious ("APP").
4. **Same thing, same look.** A button, a menu, a search field, a page header or an empty state
   looks and moves the same in the shell, in Settings and in every app.
5. **Dense but calm.** 13px text, 28px controls, 4px grid. Space separates groups; lines are a last
   resort.
6. **Motion is nimble and light.** Short, at one even speed, and only for things that appear or
   change place. Nothing moves when the system asks for reduced motion.
7. **Plain words.** Short labels, sentence case, the verb on the button.

## Where we are (audit, December 2026)

Each part of Pylon grew its own small style. Counted across `ui/style.css`, `ui/note.css`,
`ui/pages/*.css` and the app template:

| What | Today | Examples |
| --- | --- | --- |
| Colors | 118 distinct hex values; three palettes with different names for the same thing (`--side-dim`, `--dim`; `--field`, `--bg`; `--card` is `#FAFAF8` in the shell and `var(--bg)` in pages) | `ui/style.css:3-27`, `ui/pages/page.css:2-25`, `ui/note.css:4-19` |
| Reds | four reds for "danger": `#C2410C`, `#C2412D`, `#C8371F`, `#B65A4A` | `ui/style.css:11`, `:82`, `:140`, `:174` |
| Blues | five blues, one per app: `#2F7CF6` (selection), `#3B6FD8` (Files), `#2563EB` (Dashboards), `#6EA0FF`, `#4F5BD5` (Inspiration mockup) | `ui/style.css:11`, `ui/pages/files.css:9`, `ui/pages/dash.css:3` |
| Faint text | `#8A8C92` on white is 3.4:1, under the 4.5:1 that small text needs | `ui/style.css:9`, `ui/pages/page.css:19` |
| Type sizes | 30 sizes, from 8px to 22px, half of them fixed px that ignore the Text size setting | `font-size: 12.5px` ×28, `11.5px` ×7, `calc(var(--fs) - 1.5px)` ×20 |
| Weights | 400, 500, 600, 650 and 700 | |
| Radii | 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18px | buttons 6px (`page.css:53`), toolbar buttons 8px (`calendar.css:9`) and 9px (`files.css:34`) |
| Control heights | 20, 22, 24, 26, 28, 30, 32, 34, 36px | `.btn` 28px in pages, 30px in the shell (`style.css:261`), `.btn.small` 26px in pages, 24px in a sheet (`sheet.css:6`) |
| Buttons | two `.btn` definitions that differ (shell: gray fill; pages: white with a ring); primary buttons hand-made per app (`calendar.css:15 .newb`, `style.css:232 .addr-conn.connect`, `style.css:288 .hand-back`) | |
| Segmented controls | `.seg` (26px, 3px track) in pages, `.segbar` (22px, 2px track) copied into Notes and Designs | `page.css:66`, `notes.css:6`, `designs.css:8` |
| Search fields | white with a line (Notes, Designs), gray fill and 2× wider (Files), and the shell's address bar | `notes.css:21`, `designs.css:22`, `files.css` |
| Menus | four: `.rowmenu` (9px radius), `.wsmenu`, `.pmenu` (8px, 12.5px text), Notes' own `.menu` (9px, 30px rows) | `style.css:134`, `style.css:72`, `page.css:115`, `notes.css:51` |
| Dialogs | the shell's `.add` (12px, 30/80 shadow), the note card's modal (`note.css:30`), Calendar's `.sheet` (`calendar.css:130`) | |
| Toasts | three: the shell's dark bar (`style.css:165`), the pages' dark pill (`page.css:95`, again in `settings.css:72`), the note card's toast (`note.css:117`) | |
| Shadows | 31 different `box-shadow` recipes for raised things | |
| Page headers | every app different: Notes, Designs and Dashboards show an icon, an "APP" badge, "On this Mac" and the folder path; Sheets and Files a bare title; Calendar the dates; "Triggers" is an uppercase label in Notes and a 21px heading in Designs | screenshots in the mockup |
| Empty states | seven: dashed boxes (`notes.css:35`, `designs.css:40`, `dash.css:33`, `builder.css:37`), centered blocks with a colored tile (`sheets.css:25`), centered text (`files.css:76`, `dash.css:124`), a left-aligned block (`builder.css:55`) | |
| Focus | ten different focus styles: ember outline in the shell (`style.css:36`), gray outline in pages (`page.css:38`), ember ring on fields (`style.css:81`), green inset in a sheet, blue inset in Dashboards, none on some fields | |
| Motion | 13 durations (0.1s to 0.6s), five easings, 22 keyframes, four copies of the same spinner (`spin`, `dspin`, `aspin`, `bspin`, `askspin`); reduced motion is handled in the shell and pages but not in apps | |
| Z-index | 17 values from 1 to 50 with no plan | |
| Icons | stroke widths 1.3, 1.35, 1.4, 1.5, 1.6, 1.7, 1.8, 2, 2.2 on 16, 12, 10 and 24px grids | |
| Dark mode | two switches: the shell reads `body.dark` (set from settings), pages and apps read `prefers-color-scheme`; the pages' file is written dark first with light as the override | `style.css:17`, `page.css:2-25` |
| Apps | an app gets only page.css's variables (`src/apps-main.js:189`), so the template makes its own buttons and fields (`templates/app/page/app.css`), with a different font order | |

## Tokens

All tokens are CSS custom properties in one file (see How apps use it). Names are plain: what the
thing is for, not what color it is.

### Color, light

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#FFFFFF` | the page |
| `--bg-soft` | `#F6F6F4` | the sidebar, a table's header row, a segmented control's track, wells |
| `--bg-raised` | `#FFFFFF` | menus, popovers, dialogs (set apart by their shadow) |
| `--text` | `#16171A` | text and icons |
| `--text-dim` | `#5D6067` | secondary text (6.3:1 on white) |
| `--text-faint` | `#6C6F76` | captions, counts, placeholders (5.0:1 on white, 4.6:1 on `--bg-soft`) |
| `--text-off` | `#A6A8AD` | disabled text only |
| `--line` | `#EDEDEA` | separators, table rules |
| `--line-strong` | `#DEDED9` | borders of fields, outlined buttons, cards |
| `--hover` | `rgba(22,23,26,0.045)` | a row or quiet button under the pointer |
| `--pressed` | `rgba(22,23,26,0.08)` | while pressed; an open menu's button |
| `--selected` | `#E5E5E0` | the chosen row in a list or the sidebar |
| `--solid` | `#16171A` | primary buttons, send and stop, switches on |
| `--on-solid` | `#FFFFFF` | text on `--solid` |
| `--accent` | `#4F5BD5` | focus ring, selected cells and items, checkboxes, the current day |
| `--accent-soft` | `rgba(79,91,213,0.10)` | a selection's fill, a field's focus halo |
| `--accent-text` | `#3F4AB8` | accent-colored text on white (7.3:1) |
| `--link` | `#1F66E5` | a link in written words, with a thin underline (5.1:1) |
| `--agent` | `#E8572B` | an agent running (the caret), something waiting on you (the dot); marks only, never text (3.6:1) |
| `--agent-soft` | `rgba(232,87,43,0.12)` | behind the agent's live pill |
| `--ok` | `#2F7D4A` | done, connected |
| `--warn` | `#A85F00` | needs attention, not broken |
| `--bad` | `#C8371F` | errors, delete, failed |
| `--bad-soft` | `rgba(200,55,31,0.08)` | behind an error message |
| `--scrim` | `rgba(16,17,20,0.24)` | behind a dialog |

**Data colors** are a separate set, for things people color themselves (calendars, chart series,
an app's icon tile, a workspace's dot). They never mean state:
`--c-gray #6B6E75`, `--c-red #D1453B`, `--c-orange #D9692B`, `--c-yellow #C69214`,
`--c-green #3A8C5C`, `--c-teal #2E8A94`, `--c-blue #3F6FD9`, `--c-indigo #5B5FD6`,
`--c-purple #8457C7`, `--c-pink #C2477F`. Each has a `-soft` partner at 12% for fills (a
calendar entry's block).

App colors live only in the app's icon. Inside a page every app uses the shared tokens, so
Sheets' grid selection, Files' drop zone and Dashboards' new tile all use `--accent`.

### Color, dark

The same names, a second set of values under `prefers-color-scheme: dark`:

`--bg #131316`, `--bg-soft #18181B`, `--bg-raised #1E1F23`, `--text #F2F2F0`,
`--text-dim #A3A3AD`, `--text-faint #8A8A94`, `--text-off #5C5C66`,
`--line rgba(255,255,255,0.08)`, `--line-strong rgba(255,255,255,0.14)`,
`--hover rgba(255,255,255,0.05)`, `--pressed rgba(255,255,255,0.09)`,
`--selected rgba(255,255,255,0.09)`, `--solid #F2F2F0`, `--on-solid #111214`,
`--accent #8D96F2`, `--accent-soft rgba(141,150,242,0.16)`, `--accent-text #A9B0F6`, `--link #7DB0FF`,
`--agent #FF6B3D`, `--ok #6CCB84`, `--warn #E0A447`, `--bad #FF8A75`,
`--scrim rgba(0,0,0,0.5)`. Shadows get darker and the 1px ring lighter (below).

**Something for you to act on** has its own colors. In light it's white with a thin gray edge and a
shadow (never a colored edge); in dark it's a step brighter than the conversation. `--ask` (light
`#FFFFFF`, dark `#2A2B31`), `--ask-text`, `--ask-dim` (who asks, as a muted prefix), `--ask-soft` (a
lit answer row, secondary buttons), `--ask-hover`, `--ask-well` (a command, a field), `--ask-ring`
(the faint edge, dark only). They're for the action card only (Components).

**What floats and goes by itself** (toasts, tooltips, how it went): `--float` with `--on-float`,
`--float-link`, `--float-soft`, `--float-ok`, `--float-bad`. White in light, held by its edge and
shadow. `--solid` is for what you press, never for a surface in light mode. Also light in light mode
and dark in dark: the terminal (`--term`, a gray a step
darker than the sidebar, so it doesn't blend with the app), the agent's live pill (`--live`), a picture's backdrop
(`--pic`), the tile of a terminal or a crew member (`--plate`), the voice bar.

### Type

Inter, then the system font. Mono: `ui-monospace, "SF Mono", Menlo, monospace`.
Sizes follow Settings › Text size (`--fs`: 12, 13 or 14.5px); every size is a step from it, never a
fixed px value.

| Token | Default | Line height | Weight | Use |
| --- | --- | --- | --- | --- |
| `--t-xs` | 11px | 14px | 450 | badges, keyboard keys, tiny counts |
| `--t-sm` | 12px | 16px | 400 | captions, hints, table headers, menu shortcuts |
| `--t-base` | 13px | 20px | 400 / 450 | everything else: body, labels, buttons, rows |
| `--t-md` | 14px | 22px | 500 | section titles ("Triggers"), dialog titles, empty-state titles |
| `--t-lg` | 16px | 24px | 500 | the page title, one per page |
| `--t-xl` | 22px | 30px | 500 | rare: a big number on a dashboard tile |

Weights: 400 for text, `--w-label` (450) for labels, names, buttons and the chosen row, `--w-title`
(500) for titles. 600 only for bold inside an answer and the letters in a mark.
No uppercase labels with letter spacing; section labels are sentence case. Numbers in tables use
`font-variant-numeric: tabular-nums`.

### Space

A 4px grid: `--s-1 4px`, `--s-2 8px`, `--s-3 12px`, `--s-4 16px`, `--s-5 20px`, `--s-6 24px`,
`--s-8 32px`, `--s-10 40px`, `--s-12 48px`. Two half steps for tight spots: `2px` and `6px`.

- Inside a control: 8 to 12px across.
- Between controls in a row: 8px. Between a label and its field: 6px.
- Between groups on a page: 24px. Between sections: 32px.
- The page frame, the same on every page, so the title never jumps from one to the next:
  `--page-max 1120px` (the content's widest; none for a grid, a calendar or a dashboard),
  `--page-side 32px` (each side; 16px when the page is under 720px) and `--page-read 720px` (words
  to read, forms and settings, and an agent's conversation with its message box). Always centered,
  the sides always equal.
- How: `.ui-page` on the page's `<html>` gives `--page-pad`, the side padding its header and its
  content both use (`.wide`: no maximum). `.ui-scroll` on what scrolls keeps the scroll bar's 10px on
  both sides and counts it in `--page-pad`. Padding on the scrolled element itself is
  `calc(var(--page-pad) - var(--page-bar))`. No page sets a width or sides of its own.

### Size

Controls: `--h-sm 24px`, `--h-md 28px` (default), `--h-lg 32px`. Rows in lists and menus: 28px;
table rows: 36px, or 44px with a second line. Icons: 16px (12px inside small controls, 20px in empty
states).

### Radius

`--r-sm 4px` (badges, checkboxes, keys), `--r-md 6px` (buttons, fields, rows, menu items, tabs),
`--r-lg 8px` (cards, menus, popovers, tables), `--r-xl 12px` (dialogs, the task box, big panels),
`--r-full 999px` (pills, avatars, switches). A thing inside another gets a smaller radius than its
container.

### Elevation

Four levels. Each above flat is a 1px ring plus a soft shadow, so edges stay crisp on white.

| Token | Use | Light |
| --- | --- | --- |
| `--e-0` | flat: cards | `0 0 0 1px var(--line)` |
| `--e-1` | lifted on hover: a card you can open, a dragged item | `0 0 0 1px var(--line-strong), 0 1px 2px rgba(16,17,20,0.06)` |
| `--e-2` | floating: menus, popovers, tooltips, the Share card | `0 0 0 1px var(--line-strong), 0 2px 4px rgba(16,17,20,0.05), 0 8px 24px -4px rgba(16,17,20,0.12)` |
| `--e-3` | over everything: dialogs, toasts | `0 0 0 1px var(--line-strong), 0 4px 8px rgba(16,17,20,0.06), 0 24px 56px -12px rgba(16,17,20,0.24)` |

Dark uses the same shapes with `rgba(0,0,0,0.5)` shadows and a `rgba(255,255,255,0.1)` ring.

### Motion

| Token | Value | Use |
| --- | --- | --- |
| `--d-fade` | 100ms | what appears; a toast that goes by itself; a switch, a turning arrow |
| `--d-move` | 160ms | what changes place, at most: 720px a second |
| `--ease` | `linear` | all of it: one even speed |

`--d-fast`, `--d-base` (both `--d-fade`), `--d-slow` (`--d-move`), `--ease-out`, `--ease-in` and `--ease-move` (all `--ease`)
are other names of these, for apps people made with them (components.css). Pylon's own code uses the three.

Loops: the crystal turns in 1.8s, a spinner in 800ms, the agent caret blinks once a second (`steps(1)`). Two say who is
at work, and where: the face of someone at work grows fainter and back in 1.4s (`.face.busy`), and a line runs round what an
agent changes, a dashboard's tile or an app's page, in 1.6s (`rect.run`). Those are the only loops.

### Layers

`--z-raised 1` (a sticky table header), `--z-sticky 10` (page headers, toolbars), `--z-menu 30`,
`--z-popover 40` (Share card, pickers), `--z-modal 50`, `--z-toast 60`, `--z-tooltip 70`.

## Components

Each is a `ui-` class in the shared file, so it can't collide with an app's own class names. Every
interactive component has the same five states: rest, hover (`--hover` or a darker fill), pressed
(`--pressed`), focus (the ring below) and disabled (40% opacity, no hover).

**Focus ring.** One for everything that takes the keyboard: `outline: 2px solid var(--accent);
outline-offset: 2px`, shown on `:focus-visible` only. Fields show it as their border turning
`--accent` plus a 3px `--accent-soft` halo. Cells and rows inside a grid use an inset 2px ring.

**Button** `ui-button`
- Kinds: `primary` (`--solid` fill, `--on-solid` text; one per view), default (white, a
  `--line-strong` ring), `quiet` (no fill until hover; toolbars), `danger` (default look, `--bad`
  text; filled `--bad` only in a confirm dialog).
- Sizes: `sm` 24px, md 28px, `lg` 32px. Padding 10px (sm 8px). Radius `--r-md`. Text `--t-base`
  450. An icon sits 6px before the label.
- `ui-icon-button`: square, same heights, quiet by default, an `aria-label` always.
- A keyboard hint inside a button: `ui-kbd`, 60% opacity.

**Field** `ui-field` (input, select, textarea)
- 28px (32px in dialogs), `--r-md`, `--bg` fill, `--line-strong` border, placeholder `--text-faint`.
- Focus: `--accent` border and halo. Error: `--bad` border, the message under it in `--t-sm --bad`.
- `ui-search`: a field with a 16px search icon inside on the left, up to 240px wide, the same in
  every app.
- A label sits above its field (`--t-sm` 450 `--text-dim`), or to the left in Settings rows.

**Segmented control** `ui-seg`: a `--bg-soft` track, 2px inset, `--r-md`; the chosen item is a
white thumb with `--e-1`. 24px (sm) or 28px. For 2 to 4 short choices, like Week, Month, Year.

**Switch** `ui-switch`: 32×18px, off `--line-strong`, on `--solid`; the knob slides at `--d-fade`.
**Checkbox** and **radio**: 14px, `--r-sm`, checked `--accent`.

**Menu** `ui-menu`: `--bg-raised`, `--e-2`, `--r-lg`, 4px padding, 180 to 280px wide. Items 28px,
`--r-md`, a 16px icon at the left, a shortcut or detail in `--text-faint` at the right, a chevron for
a submenu. Separators: 1px `--line` with 4px around. A group title: `--t-sm` `--text-faint`. Danger
items in `--bad`. Fades in where it stands (`--d-fade`), gone at once when closed. One menu for the
sidebar's rows, the workspace switcher, a page's ⋯ and right-clicks.

**Popover** `ui-popover`: the menu's surface with 12 to 16px padding, for small forms (Share,
pickers, a confirm under its button). A confirm says what will happen and has the danger button on
the right.

**What an agent did** (`fold.js`, `turns.js`, `place.js`; on the phone `phone/fold.js`; drawn in "A conversation at work", 1). One place, no icons.
From a turn's first second one line stands over its work (`.wl.sum`: `--t-sm`, `--text-faint`, 24px high; the phone 28, with 44 to tap):
"Working", "Working, with Design" once another agent is in it. Once it's over: "Worked 4 minutes, with Design and Screens", "Stopped after
2 minutes"; no work, no line. No clock on it while it works, and what runs right now is only in the row over the box.
Under it only the newest words, whole, answer size, `--text-dim`; the next ones take their place. Words that say as much as an answer (over
280 letters, or a second paragraph) are black and stay until the turn ends. When it ends on a short word ("Saved."), the last of those
stays over it, black, as it stood. The answer comes where the words were, black.
A click on the line, also at work, opens one list: a step is what the agent said, 13/20 `--text-dim` (the phone 15/22), 6px between (8). A
message from an agent is a step too: "Engine: " and its first line, without a commit's hash; a click shows all of it. A click on a step
shows what it did then, indented 16px, `--text-faint`, no counts, what failed in `--bad`. Something done without a word is a step by its own
name. New steps join an open list. Opened where the row and the box would cover it (`openview.js`), the conversation goes up with it until the
list shows, once the turn is over also the answer's first line, 20px over the row, but never so far that the line leaves the top; the same
for a step opened in it. At work the list's end stays in view as steps come. Closed, it goes back. Who scrolled meanwhile stays where they are. Pointed at, the line says when that was and by which agent; on the phone it ends with that once opened ("· 2 h ago").
Never in it: what the user said, cards, files and pictures for them, words with a command to run, a change to Pylon, a sign-up, and why
a turn failed. It's never a question: those are action cards.
(`.sgroup`, `.sbox`: what runs now, opened over the box, and a subagent's steps.)

**A job handed over** (`.fm-row.job`, Assistant's page), a row without a frame. Who has it, its workspace in `--text-faint`, the
job in a few words, and how it's going at the right: Queued, Working with the time (from a minute on),
Needs you, No answer yet (its turn is over, it has not written back), Done, Stopped, Failed (`--bad`).
The same row stays where it was said and only its state changes; Needs you, No answer yet and Failed
have Open, a plain word. The job's words are cut first, the state never. A click unfolds what was sent.
An agent that works in more than one workspace says which at the end of its row of steps, after a
hairline ("Acme shop", "2 workspaces"), and on the cards of what it made.

**A first screen** (`.aintro`): what it's for in one title and one sentence, then up to three things to
try, as rows that put their words in the box (nothing is sent until the person does).

**Action card** `ask`: the one form for anything that asks the person to decide or do something:
an agent's question, an approval, a key or a card to give, a sign-in to finish. (A command to run in the person's own terminal: below.)
A new kind of ask uses this card; it never gets a card, banner or box of its own.
Drawn in "Cards in a conversation, one family"; its parts are in `ui/pages/family.js` and `family.css`, the Mac's and the phone's.
- *Look:* `--ask` with `--ask-text`, `--r-xl`, `--e-2` plus the `--ask-ring`. In light, the shadow makes it stand out, and
  nothing else in a conversation has one. In dark, it's one step brighter than what's around it. No fill inside it.
- *Words:* who asks as a muted `--ask-dim` prefix, then one sentence ("Claude Code · Run this on
  pylon-server?"). No title, no badge, no header row. Detail only when it's the thing acted on: gray, or a command in mono.
- *Answers* (`askRows`, needs.js): rows without a frame, a hairline between them, what each means under it, its number at the
  end (keys 1–9 pick); the lit row is where the keys are. Several to pick: a box in each. Own words: the row under them, with
  Done (the phone: Send) beside it when there are several to pick.
- *What it does* (`doWord`, `cardEnd`): plain words, never a filled button, at the right of the last line, or under it when they
  don't fit. The likeliest is last, in `--act`, a dangerous one in `--bad`, "Not now" gray and first. A verb on each ("Run it"),
  never OK or Cancel. `--act` is the one place the color of an action word is set. Under the pointer a soft fill that reaches
  outside the word, so the word stays in line with the card's edge; on the phone none, and each is 44px to tap.
- *Dismiss:* a card that can be skipped has a 24px X in its top right (Esc does the same).
- *Width:* 440px, a question with long answers up to 560, with pictures as wide as they need; on the left like the agent's words; never stretched to the reply box or the page.
- *Where:* in a task, a blocking ask sits above the reply box; a command to run
  isn't one: it sits in the agent's answer, where it was said. Outside a task: bottom center of the page,
  nothing dimmed.
- *Something to do on a page* (`.ask.turn`, drawn in "Your turn on a page"; signing in, a check, a detail only they have): its first
  line says what to do, in the page's own words. Under it, plain: the site ("Open Paperhouse ›"), the other ways, "Not now", and
  last the likeliest one. A click anywhere on the card opens the page beside the conversation; with the page there, the row
  names the site only, and Done comes. Nothing is ever put over a page, and no page of Pylon's has tips.
- *Several at once* (`ui/pages/deck.js`, the Mac and the phone; drawn in "Several open cards"): one place over the message
  box holds this agent's cards, the oldest first, then those of the agents it speaks of (`cardsOver` in `src/asks-main.js`).
  One is open. The edge of the next (`.nx`, `--ask-next`) stands above it, as wide, and says how many more there are.
  A tap on it opens that one, and the open one goes to the end; a new one goes to the end too, so the open one
  never changes by itself. What's typed or ticked stays with its card; answered elsewhere
  meanwhile, the words go to the message box ("For Art: …" when they were another agent's).
- *Folded* (`.fd`): one row, by its arrow, by a swipe down on the phone, or by 40px of reading back by hand (never while
  something is typed on it). What's read stays where it is. It stays folded until it's tapped, or the person comes from Needs
  you or a notification; a new card only raises the count. Once all are settled the next one comes open. The message box
  answers this agent's own question when that is the first card, open or folded; one that answers itself counts on, seen or not.
- *Long:* at most half the window high; its words and answers scroll inside, away under the words that act. A long question shows the
  sentence that asks first, the rest gray in two lines with "More"; one that doesn't end in a question, three lines. What an
  approval is about is never cut.
- *Keys:* numbers, arrows, Return and Esc go to the open card only, to none while it's folded. No tap or key counts
  for half a second after a card gave its place to another, or was opened again.
- *After:* once acted on, a blocking one goes, and the answer shows as the person's message, another agent's as a row (`didRow`,
  `.fm-did`): a sign (a tick, a cross, or turning while it goes on), what it was, what came of it in gray. What a subagent did,
  a plan, an account made and comments settled are the same row. A command becomes a row (below).

**A command to run** (`.runcard`, `ui/pages/runcard.js`, the Mac and the phone; drawn in "The command card, one line"): not a card
like those above, but a light one in the answer, where it was said. `--bg` with a `--line-strong` edge, 36px high (the phone 48),
the command in mono, on one line: it breaks only where it has line breaks of its own, is cut at the card's edge and scrolls
sideways (on the Mac without a bar; that swipe never goes back a page). Copy as a sign and **Run** as a plain word in `--act`, no
fill, stand still: beside a short command, else on the line under it. A script of more than five lines shows four and "6 more
lines". A plain `cd <path> &&` at its beginning comes off the line and stands small as "in t8cdd077f/source", its last two names
(`runAt`); a tap puts it back as written, "Less" takes it off. A path with anything in it the shell works out (`$`, a backtick, a
star) stays as written. Copy and Run always take the command exactly as written. From the moment it runs it's one row without a
frame, 28px (the phone 44): how it goes as a sign, the command in one line, when, and Run again as a sign. While it runs: the
time, and Show (the phone: Stop); when it asks something, "Waiting for you". Clicked, the row's command scrolls too, with its
folder, when, and Copy under it, on the phone also the end of what it printed. It tells only of runs started from it: suggested
again in the same words, the new one is a card with Run, and the older one keeps its result (`runFor`, ui/pages/steps.js).
- *Moving:* the card's frame is gone at once and the row fades in, 100ms; what's under it (over it, at the end of the conversation)
  comes along, 160ms at most. Nothing moves with less motion.

**Dialog** `ui-dialog`: centered, 440px (or 560px), `--bg-raised`, `--e-3`, `--r-xl`, 24px padding;
title `--t-md`; buttons at the bottom right, primary last. Over a `--scrim`. Fades in
where it stands (`--d-fade`), gone at once when closed. Escape closes it; focus stays inside.

**Toast** `ui-toast`: `--float` with `--on-float` text, `--r-lg`, `--e-3`, bottom center, 36px high;
one line and at most one action (Undo) in `--float-link`. Stays 4s, longer while hovered.

**Tooltip** `ui-tooltip`: `--float`, `--e-2` in light, `--t-sm`, `--r-sm`, after 500ms of hover, for icon-only
buttons and cut-off names.

**Badge** `ui-badge`: `--t-xs` 450, 18px, `--r-sm`, `--bg-soft` fill and `--text-dim` text; tinted
kinds `ok`, `warn`, `bad`, `accent`. For counts and short states ("Draft", "Shared"), never for
labels the page already shows.

**Status dot** `ui-dot`: 6px. `ok` connected, `agent` waiting on you, `bad` failed, hollow for off.
The **agent caret** (a 3×11px `--agent` bar, blinking) means an agent is working; it is the only
blinking thing in Pylon. A **paused** agent (its AI's limit is used up, or it can't go on for another
reason: status `waits`) has two still bars in its place, `.ui-pause`, 5×8px, `--text-faint` at 75%; its hint says
“Paused until 4:39 PM”. Which mark comes first: needs you, working, paused, then new or failed.

**Tabs** `ui-tabs`: pills 28px, `--r-md`; the current one `--bg-soft` with `--line` ring and 450
weight. Same in the shell's strip and inside apps (a sheet's tabs, Settings' sections).

**List row** `ui-row`: 28px, `--r-md`, 8px across, 16px icon, name, then a count or a status at the
right; hover `--hover`, chosen `--selected` and 450. The sidebar, Settings' sections and any picker
use it. Its ⋯ shows on hover in place of the status.

**Table** `ui-table`: header row `--t-sm` `--text-faint` 450 on `--bg`, rows 36px (44px with a
second line), `--line` between rows, `--hover` under the pointer, the chosen row `--accent-soft`.
Inside a card when it sits among other content; edge to edge when it is the page.

**Rows** `ui-rows`: a list or table in an outline, `--r-lg`, `--line` between rows. The outline is a
1px `--line` border, not `--e-0`: that ring is drawn outside the box, so a sticky page header right
above covers its top line. Use `ui-rows` for any list or table that can sit under the header.

**Card** `ui-card`: `--bg`, `--e-0`, `--r-lg`, 16px padding. A card you can open lifts to `--e-1`
on hover, at once. Settings groups are cards of rows split by `--line`.

**Page header** `ui-page-head`: one pattern for every app and Pylon page. 64px in the page
frame (`.ui-page`), 56px in an editor's toolbar and in an app people build; the title
(`--t-lg`), an optional count in `--text-faint`, then on the right the search, quiet buttons, a ⋯
for the rest, and at most one primary button. No app icon, "APP" badge, "On this Mac" or folder path
in the header; "Show in Finder" lives in the ⋯ menu. Views (All, Mine, By agents) sit under it as a
`ui-seg`.

**Mark** `ui-mark`: the first letter of an agent, a workspace or a person in an 18px gray tile (`sm`
16px, in menus; `lg` 28px, on a page's header). Always gray: color is for what needs you.

**Face** `ui-face`: someone else who writes here (a guest, or whose agent it is): their first letter in an 18px
round, in a color that stays theirs (`data-n`: 0 the owner, 1 to 5 the guests in turn). Over their messages and in Sharing.

**Form** `ui-form`: fields one under the other, 16px apart, each a `ui-label` over its `ui-field`;
`.two` puts a pair side by side; `ui-note` is a line under a field, `ui-error` what's wrong with it
(the field takes `.error`). In a dialog it's 480px wide (`ui-dialog form`), ends in `ui-actions`
(Cancel, then the one primary, off until it can be done), Return does it and Escape closes it. A
click beside it closes it only while nothing is written. New agent is the model. New workspace adds
a list to check (`.clist`: 32px rows in a field's border, a search on top over 8 of them); it
scrolls, so the buttons always show.

**One line at the top**: what's in a 52px bar has its middle at 26, as the window's buttons have (`src/lights.js`): 1px of padding on
top beside the line under it. The left panel's switch begins at 92, shown or hidden; with it hidden, a bar's content begins at 132.
Pointing at a tab or a row changes no width: its × comes over the end of the name, on the tab's own ground (`.pclose`).

**An agent's header** (`.thead.on`, task page): 52px, as high as the window's buttons' row, with a line under it, so it runs on into the
panel's tabs beside it: its letter (20px), its name (`--t-base`, `--w-title`), what it's for in
`--text-faint` on the same line, cut short with …, then on the right its ⋯ (Memory, Show files) and
the panel's switch. A task has only its title. The conversation never repeats them.

**Section** `ui-section`: a `--t-md` title, an optional count and action on its right, 12px above
its content, 32px from the section before.

**Empty state** `ui-empty`: centered in the space it fills, up to 360px wide: a 20px icon in
`--text-faint`, the title (`--t-md`, what's missing, "No notes yet"), one line in `--text-dim`
(what to do), and one button. No dashed box, no colored tile. Inside a section (no triggers yet) it
is a single `--text-faint` line instead. While a page is empty, its header drops the primary button and the empty state carries it.

**Progress** `ui-spinner` (16px ring, 1.5px stroke, one per view) and `ui-progress` (a 4px bar,
`--accent`). Skeletons only for content that takes over 300ms, as plain `--bg-soft` blocks.

**Keyboard key** `ui-kbd`: `--t-xs`, `--r-sm`, a `--line-strong` ring.

### The page bar

Every app page has one bar (`pageBar` in common.js, `.pgbar`, 52px, a line under it): back (inside an
item), the app's small icon in its own color (`app-<id>.svg`), the name, one quiet line ("Assistant ·
2 min ago", `byAt`; times are `whenAt`), then Comment (C) and "…". A note's name is in it only once its
heading has scrolled away. Beside a conversation the panel's bar names the page instead. The "…"
holds only what takes a thing out of Pylon or looks after it: Share, Export, Show in Finder, Archive.
No New, Add, Edit, Delete, Sort, Filter, toolbars or forms: people ask an agent. They may still type
in a note or a sheet's cells. Search (`pbSearch`, in the bar) only where a list gets long (Notes past
20) and in Files. Lists are rows in a 640px column (`.icol`, `.irows`, `appRow`: the name, a gray line
with what's in it, the time on the right), grouped under small heads (`.ihead`). A row has an icon only
where kinds are mixed. Nothing yet: `emptyState` (a gray icon, a title, one line), and the bar has no
Comment and no "…". At most one black button on a page. The Apps page
has no bar: the left panel already says where you are.

### A sound in a conversation

`.auds` is the box, `.aud` a row: play, name, shape, time, its file (`ui/pages/sounds.js` makes and plays them, on the
Mac and the phone). Playing, the button and the part heard are in the accent. One plays at a time, none by itself; it
stops when the user leaves the conversation or talks to Pylon. Under 480px wide the shape goes under the name.
One that can’t be played says so in place of its shape, on the Mac before anyone plays it (`look` in sounds.js).
Order under an answer: pictures, sounds, other files.

### Messages between agents

`ui/pages/family.js` and `family.css`, the Mac and the phone; drawn in "Cards in a conversation, one family". Their classes all
start with `fm-`; the sizes that differ on the phone are variables (`--fm-…`) in `relay/phone/app.css`.
In a conversation only the user's own words are gray, on the right. In the head of a message between agents, after whose it is, the
job it's part of (`.fm-job`, gray, one line; a long one gives way, not the name).
What another agent wrote has no frame (`.fm-msg`): its
gray letter tile, name and time, and under the name its words. Several are one under the other.
- Up to four lines (one of several: two): shown whole. Longer: its first line, then the rest in gray, two lines in all, and an
  arrow at the right. A click on the words or the arrow opens it; open, its name stays at the top while you read, and
  folding brings that back into view.
- What this agent sent is a row (`.fm-row`). Waiting for a step to end: the same look, with Send now. Never faded.
- *What's attached* looks the same everywhere (`attOne`, `attRow`): a picture is a small picture, anything else its icon and
  name in a thin outline, 40px high (the phone 44). In one row, as many as fit, then "+2" (`attFits` counts them, on every
  change of width; a long name is cut before one goes into "+2"). Open: the pictures large first, then the rest.
  "archived" or "can't be found" stands after the name; "changed since" only in the tooltip.
- What it made is such a row without a message; "+2" shows them all, and it stays so.

## Icons

- Our own set, drawn on a 16px grid, round caps and joins, `currentColor`, no
  fills except small dots. One line thickness on screen, `--icon` (1.1px; 1.4px on a
  dark button), whatever the icon's size: the shared styles set it, not the drawing.
- Sizes: 16px in rows, buttons and menus; 12px in small controls; 20px in empty states. App icons
  are the only filled, colored icons.
- Pages draw them inline as SVG. An icon-only button always has an
  `aria-label`, and a tooltip with the same words.
- Color: `--text-dim` at rest, `--text` on hover and when chosen. Never the accent unless the icon
  is the selected state itself. A kind of thing has its own (below).

**Kinds.** Each kind of thing has one drawing (`ui.kind(k)`, KINDS in `ui/system/ui.js`) and one color (`.ui-k-…` in
`components.css`), in the left panel and in Files: note orange, sheet green, design pink, video yellow, dashboard teal, calendar blue;
file, folder and picture the accent. Its fill is 14% of that, with no tile; in dark the color is mixed with a third white. That sets
things apart from agents (a letter) and projects (a gray box). The phone has the same (`.k-…` in `relay/phone/app.css`).

**App icons.** Their glyphs are in `ui/system/icons.json`; `src/app-icons.js` makes each app's
icon (a large and a small drawing). Each built-in app has its own glyph, never a letter: Calendar (a page with rings and
today marked), Files (a folder), Sheets (a grid with a header row), Notes (a page with a folded
corner), Designs (a frame with crop marks), Dashboards (a panel with a rising line), Videos (a
frame with a play mark), Apps (a cube), Inspiration (a picture in front of another), Cards (a card).
- Solid and flat: a white glyph on the app's data color, with no gradient or gloss.
- On a 24px grid with a light line and round ends: the line is about 5% of the glyph (1.2 units at
  48px and up, 1.3 at 28 to 40px). At most one filled detail (today, the sun, the latest point).
- At 16 to 20px the line is heavier (2.2 units), and Sheets, Notes and Designs use simpler drawings,
  so the sidebar stays sharp.
- The glyph fills 62% of the tile (78% at 16 to 20px). The tile's corner is 24% of its size, with a
  0.5px darker edge.
- Sizes: 16px in the sidebar and tabs, 40px on Apps, 64px and up on the app's own page and in the
  Dock.
- Weight checked against open icon sets for reference only: Lucide's 2px line looks heavy on a
  colored tile, and Phosphor's Light weight reads cleanest. Our drawings are our own.
- Letters stay only for connections without a site icon, and for apps people make that bring no
  `icon.svg`.

## Motion rules

Drawn in the design "Nimble and light"; every animation should feel nimble and light.

1. What appears fades in where it stands: `--d-fade`.
2. What changes place moves: 720px a second, never longer than `--d-move` (what has further to go goes faster).
   So does a conversation, and what the user moves in it (a card, a line opened).
3. Everything at an even speed (`--ease`): no slow end, no bounce, no scale.
4. What the person closes is gone at once. What goes by itself (a toast) fades: `--d-fade`.
5. One thing, one movement: all of it begins together, no delays, no word after word.
6. Nothing big slides: a panel, a page or a sheet is simply there, in one fade. The left panel and an app's own side
   come and go at once, without one.
7. Hover, press and focus change color at once: no transition, never size or position.
8. Nothing waits for a movement: clicks and keys work from the first moment, and a second one midway goes on from where
   it is.
9. Never animate numbers, or whole lists when data updates. A changed cell or row may flash `--accent-soft` once (600ms).
10. Loops only say that something is at work: the five in Tokens, Motion.
11. **Less motion** (`prefers-reduced-motion: reduce`): nothing moves, the fades stay. The caret and the crystal rest; a
    spinner turns in 1.6s, so you still see that something is going on. The shared file stops what
    has a transition, the caret and the spinner; a page with a movement or loop of its own says there what becomes of it.
    What an app made by a person animates itself is at its end at once.
12. Scrolling to a place goes there at once.

### Dragging

Where it will land shows as a slot between rows, or as the row lit in the accent color; nothing else marks it. Rows make room and the
copy flies into its place at 720px a second, 160ms at most. Where it can't go nothing lights, and it goes back. A click that
slips a few pixels is still a click. The left panel's (ui/drag.js) is the one to follow.

### A conversation

`ui/pages/moving.js` (and `saying.js`, for an answer being written; on the phone `phone/saying.js`; what both share is in
`words.js`). Everything is laid out at once
where it ends up; a transform brings it there. All of it keeps the rules above: what comes fades in where it stands, 100ms; what makes
room for it, or takes the room that's free, goes at one even speed, 720px a second and 160ms at most; both begin together.

- **Following at the end** (`glider` in `words.js`, one for the Mac and the phone): what the agent adds, and a message sent, bring the
  conversation up at one even speed, 720px a second, and it simply stops: no slow end, no surge. By time, so it's 12px a frame at 60 a
  second and 6 at 120, on whole pixels. What has further to go goes faster, just as evenly, to be there in 160ms (higher than the view: its last view's height);
  what comes in meanwhile may make it faster, never slower, until it rests. It never starts with a jump. Never down. What the user does with a card or a line, and a turn that folds, moves by the same rule,
  in step with the card's edge; both can go on at once. While a turn goes on the conversation stays a layer of its own.
  Scrolled up, nothing in view moves; a hand on the wheel ends a move. On the phone a finger that moves it up ends the following at once; within 8px of the end, let go,
  it follows again.
- **Your message**: fades in, 100ms, and comes up with the conversation at its even speed; the box's top edge comes down in the same move.
- **The row under a message** (`msgrow.js`, the Mac and the phone): Copy and the time, in the caption size and the faint color, only while the
  message is pointed at (the phone: a tap, another takes it away), never standing there by itself. What's final has it: an answer once its turn is over,
  the user's own message, one that waits, another agent's. What an agent says on the way has none, neither at work nor in an opened list. The room for it is always there: under every message 40px, 6 and
  the row's 20 and 14, also over the message box, so nothing moves. The icon's edge is on its words', the user's own at the right end. "5 min ago" is gone while the last
  message shows its row. Copy takes that message as written, and with its looks where the app it's pasted into takes those.
- **A picture sent with words**: 8px over them; the two are one message.
- **The conversation's width**: 720px at most, in the middle, with at least 9% of its own width left and right (`--talk-side`), also beside the
  panel. The message box, the running row, cards and fold lines are on those edges; an agent's words are 680px at most, its tables, code
  and pictures 720. The phone has 20px a side.
- **Conversation compacted** (`.cpl`; the step `{ kind: 'compacted', at }`): between two jobs a faint line with its time and a rule to
  the right end; in the middle of one a step in what its line opens; of several in a row the last. While it runs the row at work says so.
- **The row at work** (`rowmove.js`, the Mac and the phone; drawn in "The running row, moving"): one line over the message box,
  outside what scrolls, so its distance to the box never changes; the conversation keeps room for it at its end (`.rowroom`).
  On the phone it's in one line with Talk, both 44px high, as wide as Talk leaves free (10px between), and the room is there for as long as the
  conversation is: words that start or a turn that ends move nothing.
  At most 360px wide (the phone 320), whole words, then "…". It fades in, and out once the turn
  ends, 100ms; while an answer is written it stays, and says so. Another message: the old words go up 6px and out while the new ones come
  from 6px below, 100ms, together; those both start with stay. The width follows in the same time. Its mark is Pylon's crystal, light going round its four faces, 1.8s a round (drawn in "A new mark for working"; only here, everywhere else at work
  keeps its dot); when it only waits, and with less motion, it rests with all faces lit. Each message stays 800ms at
  least, then the newest shows. After the words, always, how long the step has gone on, from 0:00 (`since`); it goes on while the words stay the same. Its list opens in the conversation, right above it (on the phone, over the page).
- **An answer being written** (`words.js`): a paragraph, heading, list item, table or code block shows once it's all there, in one fade
  of 100ms, and the conversation comes up once for it, evenly. A heading comes with what follows it; what's ready at once comes together; the
  next piece waits 160ms. The last one comes as soon as the answer is there. Cut off (Stop, an error), what was
  written so far shows, half a paragraph too. The words More opens on a card fade in all together.
- **Your message, sent while it writes** (`sentmove.js`, the Mac and the phone): it comes in once and stays where it is; the words over
  it come up from behind it. What's at the end never goes back down in one step: a line that goes ("Queued") leaves its room
  until what comes next takes it. The box gets smaller in the same move: a message sent is one steady move, not two. Put elsewhere in
  the conversation (taken up), it goes there at the same speed.
- **The newest words, in one place** (`place.js`, the Mac and the phone; drawn in "1. In one place, moving"): the old ones go up and out as the
  new come from below, 6px, 100ms, together. Each stays 800ms at least, then the newest. "Working" to "Worked": the same. The line and what's over it stay put, also as the answer comes. Less motion: they just change.
- **A turn opened at work folds into its line** (`foldmove.js`, the Mac and the phone): 160ms at most, once its answer is
  all there. The answer stays put; what's over it comes down as the steps fade and close and the line fades in. Scrolled up, or with
  something open or selected in it, it waits until you're back at the end. An old conversation opens folded, with no movement.
- **Anything else new** (a message, a file): fades in, 100ms, while what's there makes way.
- **A card** over the box, and its row when folded (`cardmove.js`, the Mac and the phone; drawn in "Cards, moving"): one sheet.
  Its bottom stays put and only its top edge travels, at the conversation's speed and in step with it, so the last row
  keeps its distance. The new card is laid out at once, where it ends up, and takes clicks there; its paper is drawn behind it
  in pieces that slide, and afterwards it's the plain card again. Words cross-fade, 100ms. One answered is gone at
  once, with no wait, and what's left comes down; it comes back if the answer didn't get through,
  and for 2s with "Answered on …" if another device's answer got there first. What was answered fades into the
  conversation. A click midway turns it from where it is. On the phone a swipe down takes the edge with
  the finger.
- **The panel**: fades in where it stands, 100ms; the conversation is at its new width at once, what's read stays where
  it was. Shut, it's gone at once.
- **Drawn again, or another conversation opened**: simply there.
- **An app's page that loads again**, as its files or data changed (`src/old-page.js`): a picture of the old one stays
  over it until the new one is loaded, has something in it and rests for 80ms, then fades out, 100ms. It waits 3s
  at most, and a click or a key ends it.

## Copy

- Sentence case everywhere: "New note", "Show in Finder", not "New Note".
- The verb on the button: "Add files", "Delete", not "OK". A confirm names the thing: "Delete
  “Budget 2027”?".
- Short: page titles are one word or two, hints one line. Drop any line that repeats what the
  screen shows.
- Empty states: what's missing, then what to do. "No dashboards yet" / "Make one, then ask an
  agent for tiles."
- Errors: what happened and what to try, never a code alone.
- No "please", no exclamation marks, no internal words (app, function, workspace path) where a
  plain one fits.

## How apps use it

One stylesheet, `system.css`, made by `src/design.js` from `ui/system/tokens.json` (with the
workspace's `Design/tokens.json` on top) and `ui/system/components.css` (the base: font, focus
ring, selection, scroll bars, reduced motion; and the `ui-` components). `ui/system/ui.js` has their
behavior: `ui.menu`, `ui.popover`, `ui.dialog`, `ui.confirm`, `ui.toast`, and tooltips.

- **The shell** (`ui/index.html`) and the note card (`ui/note.html`) get it put in by Pylon
  (`insertCSS`), and again whenever it changes.
- **Pylon's pages** and the **built-in apps** (`ui/pages/*.html`) link `system.css` before
  `page.css`, and load `ui.js` before `common.js`.
- **Apps people build** get it as `/_pylon/page.css`, which Pylon already injects before the app's
  own styles (`src/apps-main.js`). It is all of `system.css`, and `/_pylon/ui.js` is `ui.js`. The `ui-` prefix keeps its classes off an app's own names, so an app can use
  `<button class="ui-button primary">` or ignore them. `templates/app` uses them, and
  `pyl apps check` warns about hard-coded colors.
- **Dark mode** comes from one place: `prefers-color-scheme`, which Electron sets in every view from
  Settings › Theme (`nativeTheme.themeSource`). `body.dark` goes away.
- **Old names** (`--dim`, `--faint`, `--side-*`, `--line2`, `--panel`, `--deep`…) stay as aliases
  of the new tokens until every file has moved, then go.

## One source, changed in one place

The system is data that Pylon reads while it runs, not CSS spread across files.

- **Pylon's defaults** live in `ui/system/tokens.json` (every color, size, radius, shadow and
  motion value, light and dark) and `ui/system/icons.json` (the app glyphs).
- **Your changes** live in `Design/tokens.json` in the workspace (`~/Pylon/<workspace>/Design/`),
  holding only the values you changed. Pylon updates never touch it.
- Pylon merges the two into `system.css` and serves that one file to the shell, its own pages,
  the built-in apps and apps people make. When the file changes, every open view restyles at once.
- Components use only tokens, never a raw color or size, so one value reaches all of them.
- `Design/history.json` keeps every applied change with the values before it, so any change can be
  undone. `Design/proposal.json` holds a change waiting for you (one at a time).

### The Design page

Opened from Settings › Appearance (`browser://look`). It's built from the real files, so it always
matches the app. A value can also be changed by hand in its list; it's checked the same way.

- **Ask in words**, such as "make the grays a little warmer". An agent writes the change to
  `Design/tokens.json` as a proposal.
- **The proposal** lists each value as old → new, with a live preview of a sample app in light and
  dark. Discard or Apply everywhere.
- **Checks before Apply:** the values must fit the schema, and text must keep 4.5:1 contrast. A
  change that fails says which value and why.
- **History** lists applied changes. Undo one, or go back to the default.
- **Share look** shares it like an app, so a team can use the same one.
- For agents: `pyl look show`, `pyl look try "<what>" <token> <value> …` (a change for you to
  preview and apply), `pyl look set` (when you asked for exactly that), `pyl look undo`,
  `pyl look history`, `pyl look reset`. (`pyl design` is already short for `pyl designs`.)

### New apps

- Every app gets `/_pylon/page.css` (the merged system) and `/_pylon/ui.js` (menus, dialogs,
  toasts, focus and motion), so a new app follows your look with no work.
- `pyl apps new` starts from a template that already uses the `ui-` components, the page header
  and the empty state.
- An agent that makes an app reads `pyl apps guide design`, a short version of this document.
- `pyl apps check` flags hard-coded colors, font sizes and radii and names the token to use.
  `pyl apps shot` captures the app in light and dark.
- An app takes a glyph from the shared set or brings its own `icon.svg`, checked against the icon
  rules.

## Moving to it

1. Add `ui/system/tokens.json`, the merge with `Design/tokens.json` into `system.css`, and its
   serving; add base and components; alias the old variables to it.
2. The shell: sidebar rows, tabs, menus, toasts, the add-connection dialog.
3. Pylon’s pages: Set up, a task, a connection, Settings.
4. The apps, one at a time: page header, search, buttons, menus, empty states, then their own
   parts (Calendar's grid, Sheets' cells, Files' list, Notes' editor, Designs' board, Dashboards'
   tiles, Inspiration).
5. Serve all of it to apps as `/_pylon/page.css` and `/_pylon/ui.js`; move the app template onto
   it; add `pyl apps check`, `pyl apps guide design` and `pyl design`.
6. The Design page.
7. Remove the aliases and the old per-app copies (`.segbar`, the four spinners, `.newb`, the extra
   toasts and menus).

Each step is checked in a test copy (`PYLON_DATA_DIR`), light and dark, at the three text sizes.

## What waits for the user

One place has all of it: **Needs you** (`browser://home/?view=needs`), a row over Apps in the left panel, always there, with a
dot and a number while something waits. Under what waits now, the page has what came of all before (`src/needs-past.js`), by day, a
row of 36px each; a click opens its conversation at that place (`pastOpen` in `src/asks-main.js`, `goPlace` in `task.js`). `needsList` in `src/asks-main.js` is the list (every agent, every workspace, every kind of
card), `src/needs.js` makes the cards, `ui/pages/needs.js` draws and answers them. When an agent's words name
another one that waits (`cardsNamed`, kept in the step as `needs`), its card is over the message box there too, with the
agent's own (Action card, *Several at once*); answered, a line under those words says so. Never send the user to look for a card: name the agent, and it's there. Pylon tells
no other agent that one waits, not its lead either. A no, words instead, or no answer yet is no failure: the step that
asked isn't red (`theirs` and `endedOn` in `src/needs.js`, by what pyl itself answered).

A card shows what it's about. A question whose answers can be seen has a picture for each (`--option "<answer>|<note>|<picture>"`,
all of them or none): three side by side, two or four in rows of two, cropped 16:9, whole when opened. The picture
opens large (Esc closes only that), the name under it answers. The one thing a question is about (`--attach`), or the
files an upload sends, looks as in a message, between the words and what it does. Pylon keeps its own copy
(`THINGS.keep`), so the card shows what was asked; an approval's is put there by Pylon, never by the agent.
`askPics`, `askAbout` in `ui/pages/needs.js` draw both, on every page; `opsHtml`, `aboutHtml` on the phone.

A question goes to whoever gave the job: in a turn that came from another agent, `pyl ask` is a message to that agent, not a
card (docs/PROJECTS.md, *Questions*). The user has cards from the agents they gave work themselves; approvals, sign-ins, keys
and payments always come to them.

A question (`pyl ask`) and an approval outlive their command, their turn and a restart (`open` on the task). They never
change the agent's status: an agent with one open is done, or at work on something else. The answer goes to it as a
message, and a late yes lets that very thing through once (`okd`). A key and a payment stay too, until Pylon restarts.
