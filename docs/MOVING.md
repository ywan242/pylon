# Moving in: agents and projects to another Pylon, and back

`pyl move` takes chosen agents and projects from this Pylon to another of the user's (one on a server, say) over the
sealed link between paired devices (docs/DEVICES.md), and brings them back. They work in one place at a time. The one
that's connected with the other (the Mac) drives both ways; the other answers.

- `src/moving.js`: the record of each move, on both sides, and its steps (`Side`, `Trips`). Kept in `<data>/moving`.
- `src/moving-files.js`: what's in a folder, what stays behind, and how files are put in place and taken out again.
- `src/moving-git.js`: a project's versions, and names of key files in earlier ones.
- `src/moving-main.js`: what belongs to an agent or a project, how it's put in its place here, and `pyl move`.
- `src/moving-ws.js`: whole workspaces, kept and seen to until all of it is there (`Wants`).
- Checks: `scripts/check-moving-ws.js`, `scripts/check-moving.js` (two sides, killed midway again and again), `scripts/check-moving-git.js`.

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
  In earlier versions (git) those can't be left out: it stops and names them, until `--keys-seen`. What went to that
  Pylon once isn't asked about again, unless there's another key in it.
- Not in it yet: the workspace's notes, sheets and designs, a project's published pages, agents' copies and Set aside.

## Back, and again

For each file both sides keep what it was when they last had the same. So: changed there only, it comes; changed here
only, it stays; changed in both, both are kept, the one that came with “(from <Pylon>)” in its name. Histories that both
went on are brought together in one more version. Nothing is deleted without a copy kept with the move (`was`).

Only what's new goes: a file that's still here unchanged is taken from here (`mine`), and of a project's versions those
after the last ones both had (`heads`). Isn't that there any more, the other side says so and all of it goes.

## Whole workspaces, from a page

The user ticks workspaces and presses one button; then nothing is asked. An agent that presses it gets the user's card
(src/operate.js). Each part that belongs together (a project with its agents and their teams) is a trip of its own, one at
a time. One at work is waited for while the rest goes. What failed three times is said, and holds nothing up.

- `move-able` → `[{ ws, name, agents, projects, busy, stays }]`. stays: why it's better left here, or ''.
- `move-ws` `{ home, ws: [ids], dir: 'to' | 'back', keysSeen }`: starts it, or has what didn't go tried again. → as `moves`.
- `moves` `home` → `[{ ws, name, dir, done, total, now, waits, state, err, step, missing, left, hooks }]`. done and total: agents.
  now: on their way. waits: still at work. missing: what isn't signed in there (`{ name, kind, host }`). left: files that
  may hold keys, left behind. hooks: paused there.
- `move-there` `home` → how many agents are at work there, or a guess when it doesn't answer. `move-left` `home` → `{ agents, projects }` that are only there; no answer: it fails. `move-stop` `{ home, names }`: named, also one that's over without all of it gone stays here, and has no error any more.
- A page hears `moves` (with the home's id) when something moved on.

## Worth knowing

- The relay lets an address send 256 MB a minute, then refuses everything of it for the rest of that minute, the link's
  own connection too. Files that go by it are paced below that (`RELAYED`). Straight between the two, they aren't.
- A new thing that belongs to an agent or project: add it in `gather`, and put it in place in `begin` (moving-main.js).
- `VERSION` (moving.js) goes up when one side couldn't understand the other any more. `hello` compares them before
  anybody is put at rest.
