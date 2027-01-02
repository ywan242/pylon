# Pylon without its window

Closing the window hides it, and Pylon goes on: its agents, the phone, other Macs, guests, hooks. There's no second
program. Only on a Mac: on a server, closing Pylon quits it, and its service starts it again (docs/SERVER.md).

- `src/shut.js`: whether the window is closed (`SHUT.is`), kept in `window.json` in Pylon's data; opening at login.
- `src/menubar.js`: the icon in the menu bar and its menu.
- `src/ask-quit.js`: what ⌘Q says first when agents work or a guest is connected.
- `src/window-main.js`: `shutWindow`, `openAgain`, `openUp`, `askQuit`; `quiet` in `src/asks-main.js`.

## Closed

`shutWindow()` hides it and does what quitting did for the user: what's typed is saved, a call ends, a video that plays
stops, another Mac's Pylon shown in it is let go (and shown again when the window opens). Ask `SHUT.is`, not
`win.isVisible()`: that one is true now and then while it's closed, see below.

A website's own alert or question waits until the window is open (`SHUT.opened()`): on a hidden window nobody could
answer it. In a window of its own (Open in new window), which stays, it shows there.

What opens it: the Dock, a second start, Open Pylon and "2 need you" in the menu bar, a notification, a link, and what
Pylon's menus do. Code that shows the window goes through `bringUp()` or `openAgain()`, never `win.show()` alone: that
leaves it see-through if an agent was just at work in it.

## Pages while it's closed

A page opened or moved on since the window was hidden isn't drawn. `capturePage()` and the debugger's picture then never
answer, and every later command on that page waits behind them (macOS 27, Electron 44). So before a picture or a click:
`await SHUT.draws(SCR.here.win)`. The window is then there for 6 s after the last use, see-through, taking no click and no
key, and not in Mission Control. `onStage`, `behind`, `drawnHere` and `screenShot` do it already. With the window open it
does nothing. Windows that were never shown (`pyl browse`, `out-of-sight.js`) draw by themselves.

macOS slows down a program without a window on screen (App Nap). Pylon turns that off for itself: `NSAppSleepDisabled`
in its own preferences.

## Starting without it

At login (`wasOpenedAtLogin`), and when Pylon opens again by itself after an update or a standstill (src/still.js) with
its window closed. `window.json` says `back` then, and counts for ten minutes, or until that start has gone on for a
minute: one that ends at once is followed by another without its window too. Opened by the user, it always shows.

Opening at login is macOS's own list (`setLoginItemSettings`). Pylon adds itself once, after Welcome (`loginAsked`).
From then on Settings, This Mac shows what macOS has: turned off in System Settings, it stays off. Turned off there, only
there it can be turned on again, so the switch opens that page.

## Updates

An update that's ready goes in by itself when `quiet()`: the window closed for 5 minutes, no agent at work, no call, no
device, phone or guest that did something in the last 5 minutes, no terminal or project page running, no download, no
video being made, no page in a window of its own, nothing unsaved, no half-written form on a website or in Pylon's own
boxes (a comment, a question's own words). Looked at each minute, in an installed Pylon only. Otherwise as before: the
user's Restart. An agent that waits for the user doesn't hold it up when its question outlives a restart. Something new
that a restart would lose belongs in `quiet()`, or is kept over a restart.

A message half written to an agent is kept, with its files (`src/drafts.js`, `drafts.json`), over any restart. It's one
for all the boxes of that conversation, the small one over an expanded panel too: `draft` tells the others it changed
(`otherDraft` in task.js).

By itself it goes to each version once (`update-tried.json`): one that didn't go in waits for the user's Restart or for
Pylon to quit. The swap (`swapScript` in `src/updater.js`) keeps the old Pylon whole until the new one lies next to it,
puts it back if the last step fails, and opens Pylon either way.

## Quitting

⌘Q and Quit Pylon in the menu bar go through `askQuit()`. Any other way never asks: an update, log out, restart, shut
down, and Quit in the Dock, which can't be told apart from a log out for sure. When the Mac shuts down, what's still to be
saved gets 3 s in place of 15. The question is a program of its own (macOS's osascript): Electron's `showMessageBox` with
no window to hang on stops all of Pylon until it's answered. Keep running closes the window.

Agents that were at work go on by themselves at the next start, however long after (`resumeInterrupted`).

## Trying it

In a test copy: `api.invoke('test-shut', {do})` with `close`, `dock`, `press` (`label`: in the menu bar's menu), `quit`
(`answer`: 'quit' or 'keep'), `login` (`status`: what macOS says), `off` (the Mac shuts down), `ai` (`path`: a program in
place of Claude Code). Each answers how it stands. The icon, the question and the login list are the user's Mac's, so a
test copy only pretends them. To start one without its window: `{"since": <ms>, "back": <now>}` in `window.json`.

### Replaying a Claude conversation in tests

For tests of message display, ordering and resuming, use a quiet test copy and run
`pyl pylon test eval index "api.invoke('test-shut',{do:'replay'})"`.
Check for `{"replay":true}` before sending anything. This replaces Claude for the entire test
process until `pyl pylon test restart`. Other providers still use real models.

Choose Claude for a new conversation. Send `Reply only with BLUE`, then `Reply only with GREEN`,
then `Reply only with RED` on separate turns. Expect one answer per turn in the same session.
The fixture keeps the init, answer and completion from a Haiku 5.5 trial. It omits usage,
thinking, rate limits and streaming. Unmatched prompts fail. Use real models for tests of
reasoning, tool selection, cost or model behavior. Run `node scripts/check-replay.js` to
check the fixture through Pylon's Claude runner without opening a test copy.
