# One Mac's Pylon, used from another

One Mac has everything (the home: agents, files, sign-ins). Another Mac opens that same Pylon in its
own window. Nothing is copied. One device uses it at a time; the home's window is covered meanwhile.

- `src/link.js`: pairing with an 8-character code, and the sealed channel over the relay's passing
  notes. The relay sees sizes and times, never the contents. Each connection makes new keys.
  Or with a link (`<relay>/c/<id>#<secret>.<until>.<name>`): it works for a day, once, and connects who
  opens it without a yes on the home. What's after the # never reaches the relay. The link is kept in
  devices.json, so it waits over new starts; only Connect in the other Pylon uses it up.
- `src/home.js`: the home's side. Each of Pylon's own views (its layer, its pages, not websites) has a
  copy on the other Mac, at the same place. What a page there asks is done here as if this Mac's copy
  had asked; what Pylon says to a page goes there. This Mac's copy of it sleeps (its requests are
  never answered) and loads again when this Mac is used again. Menus, file windows, the clipboard and
  notifications show there.
- `src/there.js`: the other Mac's side: the window, its views, and what's shown when the connection is
  lost, can't be reached, or was taken.
- `src/devices.js`: what's kept (devices.json, sealed with the vault's protection), pairing for the
  window, which Pylon is shown, Keep this Mac awake.
- `ui/pages/away.*`: the full-window states, and the page in a website's place.

Worth knowing when you change something:
- A new way for main to talk to a page: use `wc.send`, `sendPages`, `send`; they find the copy in use.
  The window's size is `winSize()`, whether the user is looking is `inFront()`: not `win`'s own.
- A new native menu, file window, clipboard or Finder call works through home.js's `patch()`. A
  notification is made with `devices.home.note`.
- Not over the connection yet: websites (a page says where they are), windows of their own, Touch ID
  (it's asked on the home; a card there says so).
- To test: one test copy can connect to itself. Run `relay/server.js`, set it as the relay in
  Settings, show a code, and `api.invoke('device-join', code)` in the same window. A link: open it in a
  tab; the window says it's for another Mac, so `DV.fault = ''; dvDraw()` there, then Connect.
