# main.js and its pieces

main.js starts Pylon and gives each piece what it needs; it does nothing itself. Something new goes in the piece whose
sentence fits (the table). No piece fits: a new file with `take`, a line in main.js, and its place in `ORDER` in
scripts/check-pieces.js. A piece that nears 800 lines becomes two where there's a natural line. Two are longer because there is
none: run-main.js follows a turn from start to end, pages-commands.js is one switch. (src/pieces.js is something else: agents
made for one piece of work.)

- **A piece says at its top what it needs** ("Handed in", with the owner beside it), and `take` receives it. main.js gives
  (`give`): what the pieces export and its own functions once, at its end, before `start`; a store (`settings`, `conns`,
  `pylon`…) in `start`, right after it's made. `take` keeps what it has, so it can be called as often as needed.
- **Only main.js loads a piece.** The one exception is ground.js, for what a piece uses while it loads (`ROOT`, `file`,
  `TEST_COPY`…): nothing handed in is there yet at that moment. Ordinary modules (keep.js, kinds.js…) are loaded as anywhere.
- **The pieces load after `app.setPath('userData', …)`** in main.js, never before: some look in the data folder at once, and
  a test copy would find the user's own.
- **A value that changes goes by a function of its owner** (`isQuitting()`, `setQuitting(true)`): a name handed in keeps what it
  was then, without an error. Maps and Sets that are only filled are handed in as they are.
- `npm run check` looks after all of this (scripts/check-pieces.js), save how long a piece is. Whoever moves code out lowers its two numbers.

| Piece | What it does |
|---|---|
| ground.js | what everything stands on: paths, reading and writing small files, tab kinds, whose workspace, `pushState`, `sendPages` |
| window-main.js | the window: opened, closed, quitting, the menu, colours, saving which tabs were open |
| tabs-main.js | tabs: where one belongs, shown, closed, who has the keyboard |
| layout-main.js | where everything lies: side panel, page beside a conversation, floating box, stacking |
| sites-main.js | websites: icons, is it signed in, an agent's tab, typing in and sending |
| workspaces-main.js | workspaces, their folders and stores, what an agent may reach |
| made-main.js | what agents make: its cards, opening one of anything, Home and Welcome |
| shelf-main.js | the side panel's file lists and the Files page |
| pins-main.js | pins in the left panel: listed, opened, pinned, and what agents are told of them (pins.js keeps them) |
| taskview-main.js | what a conversation's page is told: steps, its pages, list of agents |
| state-main.js | what the window draws: the state, what's in use |
| share-main.js | sharing, links that are opened, someone else's things |
| asks-main.js | questions and approvals: asked, answered, left open, looked back at |
| notify-main.js | notifications, the Dock's number, the phone's pings |
| saveforms-main.js | "Save this password?" after a sign-in |
| ai-main.js | the AIs: signed in, models, trouble and going on after it |
| farsign-main.js | on a server: the phone's card to sign in to an AI, and its row under Needs you (docs/SERVER-SIGNIN.md) |
| aiusage-main.js | how much of each AI's plan is used, and when it resets (ai-usage.js asks them) |
| mail-main.js | mail for sign-ins: codes, links, a new account |
| signin-main.js | the card to sign in to a website |
| paykey-main.js | cards for a payment and for a key |
| passkeys-main.js | passkeys and what a site asks permission for |
| terminal-main.js | terminals: a server's, and an agent's own with its commands |
| instructions-main.js | what an agent is told: instructions, memory and its tidying |
| projects-main.js | projects, their code and versions, products, teams |
| projectjobs-main.js | a project's jobs, kept from the messages between its agents |
| agents-main.js | agents made, moved, renamed, archived |
| guests-main.js | guests, and agents of others |
| moving-main.js | agents and projects that go to another Pylon, and back (docs/MOVING.md) |
| devices-main.js | other Macs and phones, and what they may ask |
| run-main.js | a turn: its program, started, followed, ended |
| hooks-main.js | hooks and watches, as messages |
| improve-main.js | pyl pylon: Pylon's own source, test copies, updates |
| attach-main.js | files put in a message |
| messages-main.js | messages: the queue, the inbox, between agents, answers |
| phone-main.js | what the phone sees |
| talk-main.js | can they talk to Pylon: is ChatGPT there for it |
| voice-main.js | the voice call and what it can do |
| screen-main.js | pyl screen: what the user has open |
| cli-main.js | the pyl command installed, and what's missing |
| browse-main.js | pyl browse, and web and AI for apps |
| things-main.js | Files, Sheets, Calendar, Dashboards, Videos, a design's picture |
| oldchanges-main.js | changes on designs from before comments |
| comments-main.js | comments: placed, sent, shown, undone |
| export-main.js | a note, sheet or design saved as a file |
| connections-main.js | connections: added, set up, checked, removed |
| pages-commands.js | what Pylon's pages ask, one big switch |
| commands-main.js | what the window and `pyl` ask |
| test-main.js | the commands of a test copy |
| serve-main.js | browser:// pages, and the look an agent can change |
| media-main.js | pyl image, sound, crew, tools |
| operate-main.js | an agent using Pylon's own pages |
