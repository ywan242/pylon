# The panel beside a task

Every page shown beside a task sits in the same frame. The frame belongs to the task page and is the
same for every kind of page. A page only owns what is under it.

```
┌──────────────────────────────────────────────────────────────┐
│ [tab] [tab] [tab]                                    [panel] │  tabs row, 44px: one tab per page
├──────────────────────────────────────────────────────────────┤
│ [‹] where you are · detail           [page's buttons]   [↗]  │  bar, 40px: always there
├──────────────────────────────────────────────────────────────┤
│                                                              │
│                    the page's own view                       │  anything the app likes
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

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
