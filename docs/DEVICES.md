# One Mac's Pylon, used from another

One Mac has everything (the home: agents, files, sign-ins). Another Mac opens that same Pylon in its
own window. Nothing is copied. Several devices use it at the same time, the home's own window too:
each has its own screen (its tabs, its workspace, its side panel), and what's behind the screens is
shared (conversations, agents, approvals, connections, files).

- `src/link.js`: pairing with an 8-character code, and the sealed channel over the relay's passing
  notes. The relay sees sizes and times, never the contents. Each connection makes new keys.
  Or with a link (`<relay>/c/<id>#<secret>.<until>.<name>`): it works for a day, once, and connects who
  opens it without a yes on the home. What's after the # never reaches the relay. The link is kept in
  devices.json, so it waits over new starts; only Connect in the other Pylon uses it up.
- `src/screens.js`: the screens. main.js and its pieces are written for one: `tabs`, `pane`, `ui`, `designs` and the
  rest mean those of the screen that asked, over every await (AsyncLocalStorage). What no screen asked
  for (an agent's command, a timer) runs in none, and means the home's own.
- `src/home.js`: the home's side. A device's screen is kept in a window here that's never shown, its
  tabs numbered `d<device>-…`. Each view in it has a copy on the device, at the same place. What a page
  there asks is done here in that screen; what Pylon says to the page goes there. The view kept here
  sleeps: its requests are never answered, and it answers no `eval`. Menus, file windows and the
  clipboard are the device's that asked.
- `src/there.js`: the other Mac's side: the window, its views, and what's shown when the connection is
  lost or can't be reached. What was typed and not sent is given back after either side started again.
- `src/devices.js`: what's kept (devices.json, sealed with the vault's protection), pairing for the
  window, which Pylon is shown, Keep this Mac awake.
- `src/waits.js`: what's written here to an agent of that Mac while it's off. See “Away and back” below.
- `src/site-far.js`: a website of the home's, shown and used on a device, whose side is `ui/pages/site.*`. See below.
- `src/needs-there.js`: how many things wait for the user on a Pylon that isn't shown (`homes[].needs`, event `needs`). See below.
- `ui/pages/away.*`: the full-window states, only as it opens or is used from a third Mac (and the page in a website's place, when the home is older than that).

Worth knowing when you change something:
- A new way for main to talk to a page: use `wc.send`, `sendPages`, `send`; they find the copy in use.
  The window's size is `winSize()`, whether the user is looking is `inFront()`: not `win`'s own.
- `sendPages` reaches every open screen, `pagesHere` only the one that asked. Something that changed
  for everyone: `SCR.each(fn)`. An app's open pages: `src/app-pages.js`, on every screen that shows its workspace. Work that goes on after what asked for it (an agent's run): `outside(fn)`,
  or it stays in that screen.
- An app's page says its app and not its workspace, and what the copy here loads is asked from outside any screen. So on a
  device's screen, and an agent's, it's in a store of its own that says the workspace (`storeOf` in `src/apps-main.js`);
  what's opened from it that's no app's page is not. A website's link in it opens in a tab of its own there, whatever the link says (`nav` in `src/home.js`).
  On the device itself, what such a page keeps is apart by workspace as here: the scene says it (`s`), `storeFor` in there.js. Its
  microphone or camera is that Mac's, and asked for in a card there (`may-use`).
- A card that asks shows on every screen with its task. The first answer counts; the others say who
  answered (`answered`). Send the card's id with an answer (`q`), so a late click does nothing.
- A website's tab is always the home's (`ensureWebTab`, `SCR.here.tabs`), also when a device's click is what asks:
  `tabs.get(id)` finds nothing there. A device's own tab of one stands for it (`farSite(tab)`).
- No view takes the keyboard there by loading (`focusOnNavigation: false`): it goes where the home says (`giveKeys`, `keysHere`, `toKeys`
  → `hand` in there.js), to a view not made yet once it is. A website's is its picture's.
  Only the device knows where the keyboard is (`at`): with `from`, it's given only if it was in that view. With `back` (a dialog closed), to
  the page it was in before Pylon's own layer took it. A home older than
  this names the page under a website that's a tab: a click first, as it's opened or come back to, in a window it opens, and
  when that closes.
- A new native menu, file window, clipboard or Finder call works through home.js's `patch()`. A
  notification is made with `tellAway`: it goes to the device used last, if that's after this Mac was; with nobody
  at this Mac, to all of them; else here.
- Not over the connection yet: windows of their own, Touch ID
  (it's asked on the home; a card there says so).
- To test: one test copy can connect to itself. Run `relay/server.js`, set it as the relay in
  Settings, show a code, and `api.invoke('device-join', code)` in the same window. A link: open it in a
  tab; the window says it's for another Mac, so `DV.fault = ''; dvDraw()` there, then Connect.

## Straight, or over the relay
Every connection begins over the relay, and the relay always stays the way back. While there's much to carry, the two also try
to reach each other directly (WebRTC: Electron's own and the phone browser's, no package). For the user's Macs, guests and the phone.

- `src/ways.js`: which way a note goes. Both carry the same sealed, numbered notes of `src/link.js`: one that didn't arrive goes
  the other way, one that came twice counts once. So nobody sees a switch, also when the direct way dies in the middle.
- `src/direct.js`, `ui/direct*.js`: the connection itself, in a page out of sight (about 90 MB), there only while it's worth it. The
  phone has it in its own page.
- Offers go sealed through the relay. The relay's machine also answers STUN (UDP 3478 and 3479, `relay/server.js`), which says
  what a device's address is from outside. No TURN.
- Eight are begun at once and the first that opens is kept (`Direct` in `ui/direct-peer.js`): some routers give a socket the same
  port towards some devices and a new one towards others (seen on a real one: half and half, by the socket's port and the
  device's address together), and nothing shows before a try which it will be. The relay answers on two ports as one may see the
  kept port and the other not. With an older Pylon on the other side it's one at a time, so about every second try comes.
- Only addresses from outside are ever tried, never one of the local network: trying one makes macOS ask the user whether Pylon
  may look for devices there. For the same reason two with one public address (the same Wi-Fi) stay on the relay.
- Pylon's log says each try (`pyl pylon log --grep direct`): with which device, who offered, and why it didn't come or ended
  (`WHY` in `src/comings.js`). Never an address. Two Macs that each open the other have two connections, so two rows of tries.
- A Pylon or phone page from before this says nothing of it, and all stays on the relay. Shared sheets, notes and designs are
  logs on the relay, always.

## Away and back
The Mac asked may be off, asleep or without a network, and may come back any time (`src/comings.js`: seen soon, both ways). A gap of
a few seconds shows nothing. What was last seen stays to read.

- A message or an answer written meanwhile waits. It's kept by the one who wrote it, and after four seconds also sealed in a
  place on the relay (`src/mailbox.js`), so it's done when that Mac is back, also with the writer's Pylon closed by then. Nothing
  else waits: a stop, a yes or a command is for now, and would be wrong later.
- Each has a number (`mid`), and the Mac does a number once, whichever way it came first. The step it becomes carries it, so the
  waiting row goes when its message shows. In the order written: a taken-back one is gone, read before any is done.
- Taken back or read, only one of them: that Mac writes in the log how far it has read before it does any (`read`), and whoever
  takes one back reads the log after writing `undo`. The one that stands first there holds, for both. So one done while nobody
  was here to hear it isn't given back: its row says that Mac has it already (`box: 'there'`), until both are on.
- A call that ended with its connection (`e.lost`, `src/link.js`) is no refusal: it goes again by the same number. The connection
  may be up again already then, without ever having said it was lost.
- For seven days, 100 messages and 20 MB for each device: what one relay can hold for everybody, and what somebody back from a
  holiday still wants done. What doesn't fit stays with the writer, and goes when both are on.
- Only the Mac it's for can empty that place. Disconnecting a device, or taking a guest off, ends it, and says so there: the device
  reads that later and clears itself. A guest's message is checked when it's done, not when it was written.
- One writer for all three (`Waiting`): `src/waits.js` for another Mac of the user's, `src/visit.js` for a guest, `phone/waits.js` for the phone.

### When a Mac is offline, on screen

Nothing lies over the window: the last screen stays, readable, and nothing in it moves (the design “When a Mac is offline”). The words
are `ui/pages/offline.js`'s, for the Mac and the phone alike. A Pylon in the cloud is “down”, never “offline”, unless this Mac has no internet itself.

- `src/there.js` says it to its pages (`off`: the Mac's name, since when, what waits), 15 s after the connection went (`GAP_MS`); a shorter
  gap says nothing. That it opens and nobody answers (15 s) brings this Mac's own Pylon back, with a word.
- The page (`offTask` in `ui/pages/task.js`) shows nothing at work then, and what's written as rows that wait, with “Take back”. A question
  whose answer waits isn't asked again (`waitAsks`). A yes and a command say when they can be given.
- Another agent can be opened if its page is still kept here; that Mac follows once it's back. Its Pylon started again there: the old pages
  lie over the new ones till those have drawn (`stays`, `newer`).

## Something needs the user on a Pylon that isn't shown

The menu says “needs you” behind its name, and the row at the foot of the left panel has a dot (`src/devices-menu.js`, `elsewhere`).
Only the number of what's in Needs you there (`src/needs-there.js`), never a word of it, for another Mac and a Pylon in the cloud alike.
- No connection is kept for it, and no screen: a sealed note is passed at the two's place on the relay each time the number changes.
  A connection beside it isn't disturbed. The notes are all of one length, so the relay can't tell a number from none.
- It's asked for every five minutes, and at once when that Pylon opens again. No answer twice in a row (it's off, or too old for
  this): 0, as it can't be told.
- While a Pylon is shown here its window's own count (`badge`) is used, and nobody asks beside it.

## A website, used from a device

The page stays on the home, and runs there. While a device has it on screen, and only then:
- Chromium hands over each new picture of it (`beginFrameSubscription`), what changed since the last goes to the device
  as a JPEG, and what's done there goes into the page as real input (`sendInputEvent`). While much of it moves, half as
  sharp. A device that hasn't drawn the last pictures yet gets no more, so what it shows is never old.
- Both go as `link.loose()`: said again after a lost connection, a click would land on a page that has moved on.
- The page's view moves into a window on the home that nobody sees (opacity 0), as large as the device has room for: a
  page draws only in a window that's shown, and Pylon's may be hidden. Shown on the home as well, it stays there.
- What it would open on the home's screen (a select's list, its questions, a file window, the menu of a right click)
  opens on the device (`t.far`, `where`). Pop-ups come as a tab there, or in the panel (`siteOpened`).
- Nothing typed is kept or logged, a password can't be copied out, and an agent sees no more of the page than when the
  user signs in on the home. No debugger is needed, so a tab Pylon leaves alone (manual) works too.
- Not there: files and selects inside another site's frame in a tab left alone, a list of suggestions under a box
  (`datalist`), calendars for dates (they are typed), a picture pasted into a page.

## Finding out why things go wrong on another Mac

`pyl remote` (an agent of a workspace that changes Pylon) looks into a Pylon this Mac can open: first what's
there (`pyl remote "<Mac>" list`: agents and tasks), then one of them (`show`, `--steps`, `step`), what failed,
its log. `src/remote.js` answers on that Mac, reading only, over the sealed link (`remote`), whether or not its
window is open here. New things to look at go in there: no new handler. (`panel`: the left panel as it's drawn, test-main.js; the window's own errors are in the log.  An empty side panel: its page never arrived (`loads`, window-main.js, loads it again and logs it).) Unlike the report below, it gives what
people and agents wrote there, as that Pylon's window does; keys, passwords and addresses beyond the host are taken
out (`clean`, `redact`). Each look is in that Pylon's log, and it says so on its screen, once an hour. 0.1.20 or later.

`pyl pylon report "<Mac>"` (an agent of a workspace that changes Pylon) asks a Pylon this Mac can open what's
the matter there: `src/report.js` gathers it on that Mac (its version, macOS, the agents' programs and whether
they're signed in, missing tools, what failed in its tasks, crash reports, its log) and it comes over the sealed
link, `report`, whether or not its window is open here. That Pylon shows who read it. Of a command that
failed there's only its shape and the lines that say what went wrong (`shape`, `wrong`); keys, passwords and
addresses beyond the host are taken out (`clean`). A name in an error's own words can still be there. Pylon must be open there, 0.1.19 or
later. The log is `pylon.log` in Pylon's data, over restarts, 2 MB at most.
