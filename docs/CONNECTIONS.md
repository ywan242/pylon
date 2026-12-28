# Setting up a connection

Adding one starts a connection task that sets it up (`setUp`, src/main.js). A task that needs a connection
doesn't set it up itself: `pyl connect <address or connection> --for "…"` starts a connection task, and the
result comes back to it as a message, so it goes on. `pyl add` only saves one. The two have instructions of
their own: `SETUP_SYSTEM` for a connection task (signing in, keys, APIs, pages that get in the way), and
`TASK_SYSTEM` for every other (one line about `pyl connect`). Keep `SETUP_SYSTEM` short and true of any
service: what holds for one goes in its memo, how a command works in `pyl help`. The connection keeps who is at it and how
far it is (`c.setup`, src/settingup.js), and its page, the Connections list and the left panel show that.

- A connection task signs in and makes a key with full access, nothing more: what's done there (creating,
  deploying, checking a page) stays with the task that asked, and the connection task hands it back.
- Asked again for the same connection, it's told only what's needed now, not the earlier requests.
- Whoever sets it up reports with `pyl setup <conn> now | done --works … --untested … | problem "<why>" --short "<two or three words>"`
  (the short words stand on the Connections page).
- A row of one line under Connections in the left panel while it goes on, its last word what it waits for:
  Setting up, Sign in, Answer, Open, Retry (it stopped; a click goes on with it), Ready. Ready goes by itself after
  ten seconds in view. × puts one that waits away, until it asks again or stops again. On the
  Connections page these stand first, under Being set up; one that stopped goes back among the rest, with
  Retry, once it's opened or put away.
- A service whose API works isn't under Needs you because its website is signed out: its row says Ready, and
  "Website signed out" small beside it.
- A setup that ends ready, with nothing failed, signed out or left over, archives its conversation.
  "Ask for more" on the page (or a reply in it) brings it back and goes on with it.
- A turn that ends without a report leaves it "not finished", with Carry on.

## Signing in and signing up: always in Chrome

The user signs in, or makes the account, in Chrome (`signInCard`, src/main.js; src/chrome.js), and Pylon brings
that site's sign-in over. Not in Pylon's own browser first: some sites refuse it, and trying one way and then the
other is what confused people. A connection task never fills in a sign-up. A password the vault has can be filled in
from the card. The page in Pylon is used only without such a browser, from another Mac, for a one-time code, or when
Chrome's sign-in didn't take ("Sign in here instead").

Nobody has to say they're in. In a Chrome window of Pylon's own (macOS 27 on), Pylon reads which page that window
is at (`trail`, src/chrome.js): its title and address, never what's on it (Chrome gives that only when told it is
automated, and then says so to every site, and Google refuses). The agent that waits judges: at each new page its command ends
with that page (`lookTold`, src/pylon.js), and it runs `pyl web <conn> signed-in`, or the same command again to wait on.
It's never told a code, a mail address or a one-time link
(`told`, src/chrome.js), nor of another site's page (their mail); its yes counts only while they're still at the page it was
told of. With no agent waiting (or only a script), only a page known to be behind the sign-in counts (the page asked for, where the site landed
before: `landed`). In, it closes the window, brings the sign-in over and looks. At any other page the window stays: it may
be a step in between, and a code page closed can be lost. There it waits until Chrome writes the sign-in down, up to
half a minute, or for "I'm signed in". Not in after all, once: the window opens again as it was. In the
user's own Chrome (older macOS) their pages are never read: it takes up to that half minute. It opens there in a
window with only that page, and not at all when they were signed in there already.

A message from the user never ends a sign-in: they often write while they're at it ("I'm in, why don't you see
it?"). For an agent that can't read while its command waits (Codex, Antigravity), the command ends, the card and the
wait stay, and it's told to run the command again (`letGo`, src/pylon.js); in without that, it's told (`signedInLate`).

## Speed: an agent's turns cost more than the page

An agent takes about 3 s for each turn; a click takes a fraction of one. So `pyl web` saves turns:
- `pyl web <conn> do '<step>' '<step>' …` runs several steps in one command. Each goes the same way as a command of its own (approvals too); it stops at the first that fails.
- click, type, select and key say what changed on the page, so it needn't be read after.
- An act is over when the page is: no load, no request it started, no change for a moment (`settle` in src/tools.js), never a fixed sleep.
- An act is for one control on one page. What it was when asked about (its page, its own words, its row's words: `sigOf` in src/page-lib.js) is compared at the press itself: the page stops a press that lands on anything else (`arm`, used by `press` in src/tools.js). Clocks, counts down and numbers that keep changing by themselves don't count as a change, nor what the pointer adds to a row. The same for what Enter would press (`presses`).
- While the user drives the tab (Manual), nothing of it is read, also not for what changed.

The same for trying Pylon itself: `pyl pylon test do`, `test wait`, `test text` (src/improve.js).
