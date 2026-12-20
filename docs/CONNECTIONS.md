# Setting up a connection

Adding one starts a task that sets it up (`setUp`, src/main.js); an agent that adds one itself
(`pyl add`) sets it up in its own conversation. Either way the connection keeps who is at it and how
far it is (`c.setup`, src/settingup.js), and its page, the Connections list and the left panel show that.

- Whoever sets it up reports with `pyl setup <conn> now | done --works … --untested … | problem`.
- A row under Connections in the left panel while it goes on; with a blue dot once it's ready, until
  its page or conversation is opened. A click opens the conversation.
- A setup that ends ready, with nothing failed, signed out or left over, archives its conversation.
  "Ask for more" on the page (or a reply in it) brings it back and goes on with it.
- A turn that ends without a report leaves it "not finished", with Carry on. An agent that only saved
  a connection, and never reported, isn't setting it up any more.

## Speed: an agent's turns cost more than the page

An agent takes about 3 s for each turn; a click takes a fraction of one. So `pyl web` saves turns:
- `pyl web <conn> do '<step>' '<step>' …` runs several steps in one command. Each goes the same way as a command of its own (approvals too); it stops at the first that fails.
- click, type, select and key say what changed on the page, so it needn't be read after.
- An act is over when the page is: no load, no request it started, no change for a moment (`settle` in src/tools.js), never a fixed sleep.
- An act is for one control on one page. What it was when asked about (its page, its own words, its row's words: `sigOf` in src/page-lib.js) is compared at the press itself: the page stops a press that lands on anything else (`arm`, used by `press` in src/tools.js). Clocks, counts down and numbers that keep changing by themselves don't count as a change, nor what the pointer adds to a row. The same for what Enter would press (`presses`).
- While the user drives the tab (Manual), nothing of it is read, also not for what changed.

The same for trying Pylon itself: `pyl pylon test do`, `test wait`, `test text` (src/improve.js).
