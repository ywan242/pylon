# Agents that work on while Pylon restarts

An update, a crash or the watchdog (`src/still.js`) closes Pylon. The agents at work don't notice: they go on, and
Pylon picks them up where they are when it's back. The user's own Quit still ends them.

## The holder (`src/holder.js`)

Each turn's program (Claude Code, Codex, Antigravity) runs under a small process of its own, started detached, so it
outlives Pylon. It keeps the program's input open and writes what it prints to a file. Pylon and the holder talk through
files in `<Pylon's data>/runs/<run>/`; the top of `holder.js` lists them. There is no socket and no port.

- The program's command and environment go to the holder on its stdin, never to disk. `meta.json` has the task's key for
  `pyl`, in Pylon's data folder, which no agent can read.
- The program writes to pipes, not to the file: Codex's sandbox closes Pylon's folder, and node ends at once when its
  output is a file it may not look at.
- `task.run` says which run a task has. The folder goes when the turn is over.

A holder ends its program by itself when its folder is gone, when no Pylon has been there for 24 hours, or when a Pylon
answers that doesn't take it up within 5 seconds (one from before holders, after an undo).

## Coming back (`takeUp` in `src/run-main.js`)

The whole `out.log` is read again through the same runner (`src/runner.js`, `again` and `lines`). Up to `task.runAt`, how
far Pylon had got when it last saved, a line only rebuilds what the runner knew (`past`). After that it counts as new.
Steps carry `k` (which line they came from), so one that was saved a moment before the rest isn't added twice.

`task.runAt` is in `tasks.json` with the plan, the answer and the queue, so they always fit together. The steps' files are
written first and may be a little ahead: that's what `k` is for.

## Commands of `pyl` (`src/did.js`, `bin/pyl.js`)

`pyl` numbers each command, waits up to 2 minutes for Pylon, and asks again with the same number. Pylon writes down what
it began and what it answered (`did.log`):

| It was | Asked again |
|---|---|
| answered | the same answer, nothing is done |
| only looking (`LOOKS` in `did.js`), or waiting for the user | done again; a question's card is there again |
| acting, and cut off | exit 69, "may or may not have been done": the agent looks first |

A new command that changes something needs nothing. One that only looks goes in `LOOKS`, or it isn't run again.

For an update Pylon takes no new command, and lets those at work finish first (14 seconds at most).

`pyl run`: the script's calls go to a small server inside `pyl`, which passes them on over Pylon's socket and waits the
same way. A call that only reads is made again. One that
changes something has a number, written down before it's made: asked for again after a restart, it's made if it wasn't begun,
else the script gets a 409. The run's key is in `did.log`.

## Messages

A message is on disk before its sender hears "Sent" (`saveNow`). Handed to an agent in the middle of a turn, it stays in the
queue until `pyl` says it's out and the agent goes on (`task.handed`). `pyl` waits for Pylon with that word, and the agent
with it, so a message comes once.

## What still stops

A crew's members, a call, tiles and apps' functions. The update's card waits for the first two and says how many stop.

## Trying it

`PYLON_HOLD_ALONE` and `PYLON_HOLD_OTHER` (milliseconds) shorten the holder's two waits, `PYL_AWAY` the one of `pyl`.
