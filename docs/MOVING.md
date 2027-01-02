# Moving in: agents and projects to another Pylon, and back

`pyl move` takes chosen agents and projects from this Pylon to another of the user's (one on a server, say) over the
sealed link between paired devices (docs/DEVICES.md), and brings them back. They work in one place at a time. The one
that's connected with the other (the Mac) drives both ways; the other answers.

- `src/moving.js`: the record of each move, on both sides, and its steps (`Side`, `Trips`). Kept in `<data>/moving`.
- `src/moving-files.js`: what's in a folder, what stays behind, and how files are put in place and taken out again.
- `src/moving-git.js`: a project's versions, and names of key files in earlier ones.
- `src/moving-keys.js`: which files may hold a key, by name and by how they begin.
- `src/moving-main.js`: what belongs to an agent or a project, how it's put in its place here, and `pyl move`.
- `src/moving-things.js`: what a whole workspace takes along: notes, sheets, designs, videos, dashboards, files, apps, calendar, and its other folders.
- `src/moving-comments.js`: its comments, one at a time.
- `src/moving-ws.js`: whole workspaces, kept and seen to until all of it is there (`Wants`).
- Checks: `scripts/check-moving-ws.js`, `scripts/check-moving-things.js` (with Pylon's own apps on both sides), `scripts/check-moving.js` (two sides, killed midway again and again), `scripts/check-moving-git.js`, `scripts/check-moving-keys.js`.

## One place at work

The giving side puts the agents at rest (`task.away`) before it looks at them, and they stay so until the other side has
said for certain what came of it: `placed` (they work there) or `dropped` (they never will, from this move). It changes
hands at one moment: the taking side writing down `placed`. Cut off anywhere, or either side started anew, both ask each
other what they had and go on. At rest, an agent takes no message, its hooks don't fire, and it says where it went.

`task.hand` goes up each time one changes hands. Is the other Pylon gone for good, `pyl move wake` has the agent work
here again, without what it did there; the one there rests as soon as the two Pylons speak (`hello`, `settleHands`).
Until then both could work: it's for a Pylon that won't come back, and the user is asked.

## What goes, and what doesn't

- An agent takes its team, and its project. A project takes its agents. An agent's conversation goes with the AI's own
  record of it, put where that program looks for the new folder; the agent is told where it is now (`cameFrom`).
- Hooks arrive paused, both ways.
- Connections: names, what they're for and memos. Never a sign-in, password or key: what's missing is listed after.
- Left behind and named: what's fetched or built again (node_modules, build output) and files that may hold keys.
  Looked for by the name, and in a project, an agent's folder and other folders also by the first 64 KB (`src/moving-keys.js`): a
  private key, what services' keys look like, an address with a password, and in files of settings a name like `password` with a
  value of its own. Not seen: one further on in a file, a password in code under a name of its own, a database's dump, Google's
  `AIza…` in code. What was said with an agent and its memory go as they are, whatever is in them.
  In earlier versions (git), looked at in the same way (up to 2 MB each), those can't be left out: it stops and names them, until `--keys-seen`. What went to that
  Pylon once isn't asked about again, unless there's another key in it. A file that's in those versions just as it is then goes
  too (`withHistory`): left out, that Pylon would save it as deleted.
- Not in it: agents' copies of a project and its Set aside.

## What a whole workspace holds

Its Notes, Sheets, Designs, Videos, Dashboards, Files and Apps are plain files in its folder: they go as a project's do. Nothing
of it rests here: it's in both places from then on, each with its own changes, until it's moved again.

- A design, a video, a dashboard and an app are one thing each (`unit`): changed in both places, all of the other one stands
  beside it, never half of each. An app beside another isn't in the list of apps: its folder is there, and named.
- The calendar is one file, so it goes entry by entry (`calendar`, `calendarIn`), compared like files.
- Told beside the files (`about`, `tell`): who wrote a note or a sheet, which agent made what, what a folder in Files is for.
  Files' index is made again there. Hooks aren't told of notes that came. Dates stay.
- There already by the same name, and another thing: kept, ours beside it. The side that gave is told (`split`), so on the way
  back theirs doesn't come over ours either: each keeps its own under the name, and the other's beside it, once.
- Two names that differ only in capitals are one on a Mac: there the second stands beside the first, and both keep their names on Linux.
- Left and named as keys: also what Files holds to have a key in it.
- Stays, said in words (`stays`): links to what's shared with others (they're this Pylon's), comments, pins, the user's yes to a
  dashboard's tiles, which connection an app uses, one-off jobs, Downloads, a comment an agent is still at work on (it follows
  once that's over), Undo of what a comment changed in an app, archived agents that changed this Pylon itself or have a message
  waiting, what was set aside in a project, and changes of agents that left and were never joined.
- Whatever else is in its folder goes too (`others`): other folders, loose files, and in Agents and Projects the folders no agent
  and no project has. Whatever its size, virtual machines' disks too: nothing says they could be made again. Only what's fetched or
  built again stays, and is named; so does a file that may hold a key, looked for by its name and its first 64 KB (`holdsKey`, `keyInside`),
  but not inside .git. Without room there for all of it, it says how much is needed.
- Comments (`said:`): one sent, one not sent yet and a picture are an item each, compared like files. What they're on can stand
  under another name there: `names` keeps which, for each Pylon, so a comment stays with its own design. Nothing that was sent is
  taken out; seen or put back on one side, it is on both. A draft changed in both is there twice.
- Archived agents and projects (`offUnits`) go last, by teams, and arrive archived, their hooks paused. Here they're `away` with
  `off`, and can't be restored until they're back: an agent is in one place only. `pyl move` itself doesn't take them.
- An entry's reminder comes from each Pylon that runs, as the entry is in both.

## Back, and again

For each file both sides keep what it was when they last had the same. So: changed there only, it comes; changed here
only, it stays; changed in both, both are kept, the one that came with “(from <Pylon>)” in its name. Histories that both
went on are brought together in one more version. Nothing is deleted without a copy kept with the move (`was`).

Only what's new goes: a file that's still here unchanged is taken from here (`mine`), and of a project's versions those
after the last ones both had (`heads`). Isn't that there any more, the other side says so and all of it goes.

## Whole workspaces, from a page

The user ticks workspaces and presses one button; then nothing is asked. An agent that presses it gets the user's card
(src/operate.js). First goes what the workspace holds, so its agents find it there: without it none of them goes. At the end it's
looked at once more, for what was written meanwhile. Each part that belongs together (a project with its agents and their teams) is a trip of its own, one at
a time. One at work is waited for while the rest goes. What failed three times is said, and holds nothing up.

- `move-able` → `[{ ws, name, ais, agents, projects, archived, busy, stays }]`. ais: what its agents run on. archived: how many archived agents go too. stays: why it's better left here, or ''.
- `move-ws` `{ home, ws: [ids], dir: 'to' | 'back', keysSeen, names }`: starts it, or has what didn't go tried again. → as `moves`. names: for the way back, also
  workspaces that are only there (`ws` is '' in `moves` then): each is made here as its things come.
- `moves` `home` → `[{ ws, name, dir, began, done, total, archived, now, things, waits, state, err, step, missing, left, unread, hooks, stays, beside }]`. done and total: agents, without the archived ones: archived says how many of those went.
  now: on their way. things: what the workspace holds is on its way (now is empty then). stays: what stays where it was, in
  words, and of that only what a person would miss (`missed`, moving-things.js; `pyl move` says all of it). beside: what was changed in both places, so it's there twice, by its new name. waits: still at work. missing: what isn't signed in there (`{ name, kind, host }`). left: files that
  may hold keys, left behind. unread: files that couldn't be read. hooks: paused there.
- `move-there` `home` → how many agents are at work there, or a guess when it doesn't answer. `move-left` `home` → `{ agents, projects }` that are only there, and `back`: the workspaces there with anything in them, by name, and `lost`: what no move takes along, `[{ ws, what }]` in words (Downloads, what a link in it, or in an agent’s or a project’s own folder, leads to elsewhere on that machine, a comment an agent is still at, one-off jobs (also archived ones), archived agents and projects that are still only there, Set aside, changes never joined, a whole workspace that's archived; not links to what's shared, pins or a yes to a tile: those are set again in a moment); no answer: it fails.
- `move-forget` `home`: that Pylon was removed. What was on its way there or back is given up, and the agents that rested for it work here again. (The page of a Pylon in the cloud asks it, no other.)
- `move-stop` `{ home, names }`: named, also one that's over without all of it gone stays here, and has no error any more.
- A page hears `moves` (with the home's id) when something moved on.

## Worth knowing

- The relay lets an address send 256 MB a minute, then refuses everything of it for the rest of that minute, the link's
  own connection too. Files that go by it are paced below that (`RELAYED`). Straight between the two, they aren't.
- A new thing that belongs to an agent or project: add it in `gather`, and put it in place in `begin` (moving-main.js).
- `VERSION` (moving.js) goes up when one side couldn't understand the other any more. `hello` compares them before
  anybody is put at rest.
