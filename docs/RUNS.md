# Agents that work on while Pylon restarts

An update, a crash or the watchdog (`src/still.js`) closes Pylon. The agents at work don't notice: they go on, and
Pylon picks them up where they are when it's back. The user's own Quit still ends them.

On a server the watchdog only ends Pylon, and its service starts it again. An error nobody caught ends nothing there: it's a
line in the log (`src/unseen.js`), never a box that waits for an Ok.

## The holder (`src/holder.js`)

Each turn's program (Claude Code, Codex, Antigravity) runs under a small process of its own, started detached, so it
outlives Pylon. It keeps the program's input open and writes what it prints to a file. Pylon and the holder talk through
files in `<Pylon's data>/runs/<run>/`; the top of `holder.js` lists them. There is no socket and no port.

- The program's command and environment go to the holder on its stdin, never to disk. `meta.json` has the task's key for
  `pyl`, in Pylon's data folder, which no agent can read.
- The program writes to pipes, not to the file: Codex's sandbox closes Pylon's folder, and node ends at once when its
  output is a file it may not look at.
- On a server the program and all it runs are in a group with a limit on memory, and are stopped before Pylon when that runs
  out (`src/memory-order.js`, SERVER-SETUP.md). The holder isn't in it. An agent sees a command of its end with code 137.
- `task.run` says which run a task has. The folder goes when the turn is over.

A holder ends its program by itself when its folder is gone, when no Pylon has been there for 24 hours, or when a Pylon
answers that doesn't take it up within 5 seconds (one from before holders, after an undo).

When the computer restarts, holder and program are told to end (SIGTERM). The holder writes that down, and Pylon takes such an
agent for cut off, not for an AI that crashed: it goes on by itself, as after a power cut. `scripts/check-cut.js` goes through it.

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

What a command says is done is on disk before it says so (`onDisk`, src/commands-main.js): when it changed the tasks, they're
written at once rather than within a second. When that fails, its answer says so.

## Messages

A message is on disk before its sender hears "Sent" (`saveNow`). Handed to an agent in the middle of a turn, it stays in the
queue until `pyl` says it's out and the agent goes on (`task.handed`). `pyl` waits for Pylon with that word, and the agent
with it, so a message comes once.

## What still stops

A crew's members, a call, tiles and apps' functions. The update's card waits for the first two and says how many stop.

## Trying it

`PYLON_HOLD_ALONE` and `PYLON_HOLD_OTHER` (milliseconds) shorten the holder's two waits, `PYL_AWAY` the one of `pyl`.

## The folder Claude Code starts in

Any agent may write in another's folder, and what runs from there would run outside the sandbox of its commands: a hook,
a key helper or a variable in `.claude/settings.json`, a hook in a skill. So every Claude Code starts with the user's own
settings only (`--setting-sources user`: `THEIRS`, src/claude.js). Pylon's hooks and sandbox come with `--settings` and hold.

- The words of the folder Pylon hands over itself (`src/folder-words.js`): `CLAUDE.md`, `CLAUDE.local.md` and
  `.claude/rules` there and in the folders above, with its instructions; a subfolder's, and rules for certain files, with the
  step that reads such a file (the hook of `pyl tasks inbox`; a message goes first, and what doesn't fit comes with the next). Over 40,000 bytes a file is named, to be read.
- Skills, commands and subagents kept there are named as files once the agent has Claude Code's own tools (`pyl tools
  workflow`). Their words work; hooks in them don't.
- Claude Code's own subagents don't get any of it by themselves: the agent tells them.
- A link to another folder, or an import from outside the one it starts in, isn't followed.
- An agent that changes Pylon gets only what its copy of the source says.
- What no longer counts for Pylon's agents: hooks, settings and allowed commands a user keeps in a project's own `.claude`.
  Those in `~/.claude` do.
- Codex and Antigravity run whole in Pylon's sandbox, so what a folder has them start is in it too. Codex also takes nothing
  that runs from a folder nobody trusted.

## What starts by itself from the home folder, on a Mac

What the shell, git, macOS, Claude Code, Codex and Antigravity run or obey in the home folder (`~/.zshrc`, `~/.gitconfig`,
`~/Library/LaunchAgents`, `~/.claude`, `~/.codex`…) is only to be read for agents and all they start: written there, it runs
outside every sandbox. `src/home-closed.js` has the one list, a server's too (docs/SERVER.md), `src/home-mac.js` how a Mac takes it.

- None of them is made or moved: a Mac's sandbox goes by path, so one that isn't there is closed too. So is the making of a folder
  above it that isn't there (`~/.claude`): it could be made elsewhere, with such a file in it, and get that name.
- A few such folders Pylon makes itself, empty, before an agent starts (`ready`): `~/.config`, where gh and many more keep their
  settings; `~/.codex` for Codex; `~/.gemini`, its `config`, its `antigravity-cli` and the `bin` in that for Antigravity. Those two don't start
  without. Claude Code makes `~/.claude`, outside. Only where there's nothing at all, and in the account's own home folder only
  by the person's Pylon, never by a copy or a script.
- Of `~/.gemini` only what Antigravity obeys is closed (hooks, MCP servers, plugins, skills, those it comes with
  too, rules, instructions, settings), as its
  program runs in the box whole: its sign-in, conversations and log are its own to write. What it would save to a
  closed file itself (an MCP server or plugin added by an agent's command) fails; in the person's terminal it works.
- `antigravity-cli/bin` is first on the PATH of all agy's commands, the person's own too. agy writes `agentapi` there before each
  command, with its own path in it, and no command runs when it can't. So in agy's box that one name is open, to a plain file only;
  Claude's and Codex's agents have the folder closed whole.
- `config/projects` has what the person lets agy do without asking, `cache/default_project_id.txt` which of them counts. A turn only
  reads them, but ends when its project isn't there and can't be made: `agy models` makes it, so Pylon runs that first, outside
  (`src/agy-project.js`). When that doesn't help, both stay open for that turn.
- Open in agy's own box, as a turn may have to write there (only read, not seen): `persistent_terminals`, `plugin_cli_shims`.
- A file that's a link is closed where it leads, and the links on the way stay as they are. What `.zshrc` takes in from
  the home folder (`named`, `loops`) is closed as well; what can't be told from its text isn't, nor the whole folder where agents write all day: of `for f in ~/projects/*/env.sh` and `~/.config/*/x.sh` only the files there now (at most 200, one level for each `*`). Of `for f in ~/.{path,extra}` each name is closed, there or not.
- Claude Code's `~/.claude/shell-snapshots` and `session-env` are closed too: it runs what's there before its commands, and writes it itself, outside.
- Codex and Antigravity have it round them whole (`src/seatbelt.js`), Claude Code round its commands (`forClaude`), with rules
  for its own Write and Edit (`denyClaude`). What Pylon writes for an agent is refused by the same list (pylon.js's `mayTouch`).
- The person's terminal, the Run button and Pylon's own installs have no box. A refused agent is told to hand over the command.
- Codex's own program can't put in the skills it comes with from an agent's turn: it says so and goes on. When Pylon asks it
  something itself, outside the box, it does.
- Open on a Mac, closed on a server: the folders on the PATH (`~/.local/bin`, `~/bin`, `/opt/homebrew`), `~/.local/lib`, the
  AIs' own programs, `.npmrc`, `.curlrc`. Open on both: a project's own `.git/hooks` and `.git/config`.
- Not a file, so not closed by this: `crontab`, `launchctl submit`.
