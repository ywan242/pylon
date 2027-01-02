# The panel beside a task

Every page shown beside a task sits in the same frame. The frame belongs to the task page and is the
same for every kind of page. A page only owns what is under it.

```
┌──────────────────────────────────────────────────────────────┐
│ [tab] [tab] [tab]                                    [panel] │  tabs row, 52px: one tab per page
├──────────────────────────────────────────────────────────────┤
│ [‹] where you are · detail           [page's buttons]   [↗]  │  bar, 40px: always there
├──────────────────────────────────────────────────────────────┤
│                                                              │
│                    the page's own view                       │  anything the app likes
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

## When it's open, and which tabs

Drawn in the design “The panel beside a conversation”. taskPages (src/taskview-main.js), paneHands and beside (src/layout-main.js) decide; the
page (ui/pages/task.js, paneFit to handsDown) draws.

- It opens for the user's click (a card, a chip, Memory, the button), and for a page they have something to do on
  now (a sign-in, marked steps, a payment, driving a page): `hands`. After that it shuts, if it was shut. Shut by
  the user while the page waits, it doesn't open for that again. × on that page only shuts the panel. A page its agent handed over (`pyl web … manual`,
  `handed` on its tab) needs them until it's handed back, also once the agent's turn is over.
- It never opens because an agent used or made something. That puts a blue dot on the button (`fresh`), which then
  opens it. An orange dot: a page needs them and the panel is shut. But when the user told the agent to open it
  (`pyl <app> open … --asked`: a design, note, sheet, dashboard, video, app, calendar or file, src/kinds.js), it comes in front as if they had clicked (`asked`, beside).
  Are they in another conversation, that one stays on screen, and it's in front when they come back.
- Open or shut is kept with the conversation (`task.panel`), also after a restart.
- Tabs: what the user opened, and what the agent worked with since their last message; for a day after either. The
  one on screen stays. No more than fit at 120px: the ones used longest ago stand under Earlier.
- Earlier: all else the conversation used, and tabs that were closed. A list in the panel (a website lies over the
  page, so a menu would be behind it). What the user opened (`task.panel.mine`) stays known there, also when no command names it. No page is opened for it until it's clicked.
- Under 720px it covers the conversation, and never opens by itself.
- The keyboard: no page takes it by loading, here or as a tab (`KEYS_STAY`, src/tabs.js). What the user does gives it: a tab
  they show (`giveKeys`), Back, Reload, an address, a window their click opened and its page when that closes
  (`keysHere`). Something new that sends a page somewhere for the user calls `keysHere(t)`; for an agent, nothing.
  What comes by itself (a window that opened or closed, a sign-in that's done) goes through `along(page, fn)`: the keyboard
  only goes along if it was in that page. In doubt nobody gets it: a click is better than half a password elsewhere.

## The bar

It has three parts, always in this order:

1. **Where you are.** This is an optional back button, then one of:
   - a website's address,
   - a folder path with clickable crumbs, or
   - the page's name in bold.

   A faint detail follows it, such as a size, a page count or "Signed in". It shrinks first when space is short.
2. **What the page offers.** These are a few buttons the page names:
   - plain words ("Export"), or an icon from a fixed set,
   - optionally grouped into a segment (‹ Today ›, Week · Month · Year),
   - at most one primary (filled) button ("Add files", "New").

   A button can open a menu, which shows as a native menu over the page.
3. **↗** opens the page as a tab of its own. It is always last.

A website's bar is its back and reload buttons, its address, and ↗. The task's own file list is
named in the bar too ("This task's files").

## Pages

While a page is in the panel it has no header of its own. Instead, `common.js` gives every page:

- `Frame.set({ back, title, crumbs, meta, actions })`: what the bar shows. Call it whenever that changes.
  - Each action is `{ id, label | icon, title, key, primary, on, disabled, group, menu: [{ id, label } | { sep: true }] }`.
  - `icon` is one of: back, fwd, plus, search, history, more, reload, finder, today, pin, comment. With a label too, both show; `key` is a shortcut shown after them.
- `Frame.on(fn)`: `fn(id)` runs when something in the bar is pressed. The id is the action's, the menu item's or the crumb's, or `'back'`.
- `body.framed`: set while the page is in the panel. The page's CSS uses it to hide its own header.

Outside the panel, as its own tab, a page keeps its own header as before.

Anything else belongs in the page's view, and the page can do what it likes there. That includes
an editor's formatting row, a sheet's toolbar, a PDF's page and zoom bar, and Files' search row.

## Access

An agent's header › Access (ui/pages/access.js; rules in src/access.js; drawn in the design “Access and sharing an
agent”): the connections, folders and agents it may use, a switch each. Everything is on to begin with; only what
differs is kept, on the agent (`task.access`), and it holds for its tasks and crew too.

- A connection or agent turned off: pyl refuses it and says who turned it off (`notHere`, `near`; src/pylon.js), and its
  hooks don't run on it. An agent that wrote to this one lately may still be answered.
- A folder off or “Can view”: closed in the sandbox of the agent's commands, and for its file tools and pyl. The rules
  are set when a turn begins, so a folder changes from the next one on. An open folder inside a closed one stays open.
- This Mac: the user's visible folders at home, iCloud Drive and external disks. Not what every command needs (Library,
  hidden folders), nor the agent's own folder, nor Pylon's program, which pyl runs from.
- `pyl access off | on "<name>"`: an agent turns its own off when the user says so. On asks the user on a card: words
  on a page or in a mail could tell an agent to do it.
- Pylon keeps to it as well, where it runs or reads something for an agent: a dashboard tile's script and a watch's
  run in the same sandbox (`scriptBox`, src/workspaces-main.js), a program on a project's page goes by what's off for the agents on it, and a
  link in the agent's workspace doesn't lead Pylon into a closed folder (src/guard.js), also not one swapped in
  while Pylon opens the file: what's checked is what's used (src/held.js). A pipe or a device is refused.
- An agent made by another starts with its maker's access.
- What isn't covered: with an open folder inside a closed one, the closed one is closed by what's in it as the turn
  begins. A new file right in it can still be made, and read, until the next turn.
