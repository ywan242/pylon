# Projects

A project is a place, not someone: what it makes, its Resources, the agents working on it and its changes. It has
no conversation and nothing answers in its name. The user talks to agents, as everywhere.

## Where it is

`~/Pylon/<workspace>/Projects/<Name>/`
- `Resources/`: what the user and the agents keep for it: briefs, logos, texts, prices.
- `Code/`: what they're building. Pylon saves the change when an agent's turn changed it.
- `Versions/`: the copies behind what the user opens (Products, below), made by Pylon.
- `Copies/`: a copy of Code for each agent, when there are two or more (below).
- `Tools/`: what the work is done with, made by the agents when they need it. Each tool has a folder of its own;
  `Tools.md` has a part for each ("## Anny: bodies for people", how to run it, licenses, traps). Not saved with the changes.

`projects.json` in Pylon's data folder lists them ({ id, ws, name, dir, created, archived }), its products too, and the
changes' own data is there as well, out of the agents' reach (src/projects.js). An agent is on a project
through its task's `project`; the agents under it are on it with it (projectOf in src/main.js).

## The project Pylon

The one whose agents change Pylon itself (`pylonProject` in Pylon's settings, which no agent writes; Pylon's own mark in
the left panel). Its agents have copies of Pylon's source (src/improve.js) instead of Code, read every workspace and use
every connection. Its page has no Products; its Changes are the updates that went in, each with “Undo and reopen Pylon”.
A wish for Pylon (`pyl agents message pylon`) goes to the first agent on it. With none yet, Assistant's first such message
makes the project and its agent, Builder. An agent put on it by the file agents.json waits for the user's yes, for it
and those then under it; the user's own click in the left panel is one. So does one an agent brings back from the archive, and
a new name or “about” in the file. What its agents go by (their own folders, the project's) no other agent, script or program
writes, and the workspace's Memory.md, which every agent there writes, isn't in their instructions. A downloaded Pylon has no source, so none of this.

## Who can read it

The agents on it. Any other agent, in the same workspace too, is refused, as with another workspace's
folder: everything in `Projects/` but its own is closed to it, also a project renamed in the Finder, and
nobody may rename a folder above a closed one (src/seatbelt.js). The same goes for conversations: `pyl
tasks show` and `brief` read those of agents it may write to, and a project's only for those on it.
Assistant reads every project, as it reads every workspace: it works for the user everywhere. So does an
agent on the project Pylon.

Pylon's own git and copies run shut in (wrapHelper in src/seatbelt.js): they read nothing closed and write
only in the project and its versions, so a link swapped in while they work leads nowhere.

Agents reach their peers, their lead and those under them (near in src/pylon.js).

## Files: one way to all of them

`pyl files` shows the project's `Resources/` first, then the workspace's `Shared/`; when both have an
answer, the project's holds. Agents are told each turn what's new in either, what others changed in
Code, and who is at work now. Drafts stay in the agent's own folder. Secrets are never files.

## Tools

The agents think of the tools before a big or new kind of job, choose and install them themselves (TASK_SYSTEM and
projectSystem in src/main.js). The user is asked only about money, an account, or a result they may not freely use.
Agents on the project are told the headings in Tools.md. `pyl tools` also shows other projects of the same workspace what
worked there, and `pyl tools show <name>` that part: the one thing a project's agents see of another project.
`pyl tools install` runs outside an agent's limits, so without a card it takes only Pylon's own list and Homebrew's
formulas (`free` in src/setup.js). Any other command is shown on the card, and only that one is run.

## Products

What the project makes, for the user to open from its page: a website, an app, a game, a tool. The agents
keep the list (`pyl products`, src/products.js); the user only opens. Each product has a version or more,
one of them main: the one its button opens. A version opens in one of three ways:

- `url`: online. The only kind a phone opens too.
- `page`: files Pylon shows itself, at `made://<version id>/`. The id can't be guessed, so a page reaches no
  other's files; hidden files and links out of the folder aren't given.
- `run`: a command, run when the user presses the button, in the sandbox an agent on the project has
  (src/seatbelt.js), and with `noOpen`: macOS opens nothing for it, as that would run outside. With `--web`
  it serves pages at `$PORT`, the same one each time; it's tried when it's added, and stopped when no tab
  shows it any more. Without, it's a program with a window: Stop while it runs. All stop when Pylon quits.

A version keeps a copy of its files in `Versions/`, so it opens as it was while the agents go on; `--live`
is Code as it is now. A renewed version's old copy is removed; one taken off the page goes to `Set aside/`.
One that doesn't start says so, with a button that sends its agent what went wrong.

On the page: one product shows its versions, under “Versions”; two or more, a row each, under “Products”.

Not yet: programs without a window (a command-line tool).

## Changes

In the code they're still called versions (src/projects.js). `pyl changes`, and the project's page. Each says who made it and what for (the first words of the
answer). Going back saves what's there first and adds a change. It waits only for one that works in Code itself. Git does it (src/git.js: the Mac's, or the one in Pylon).

Left out: what may hold a key (.env and the like), what .gitignore names, files over 50 MB,
those that can't be read. Where going back would write over or remove one, it's moved to the project's
`Set aside/<when>/` first, so nothing is lost.

When a save fails, the project's page says why, and the next turn tries again. When the project's folder
isn't where it was (renamed or moved), nothing is made or saved in its place, and the page says so.

## Several agents at once

With one agent on the project, it works in Code itself. With two or more, each works in a copy of its own,
`Copies/<agent>/`, all at the same time (an agent that has one keeps it). The copy is cloned by the disk (`cp -c`):
made at once, taking room only for what changes, with what's installed in it. Not `Code/.git`.

- As a turn begins (`begin`), what others saved comes into its copy; it's told which files.
- `pyl changes save "<what>"`, and the end of a turn that finished, join its work into Code as one change (`join`).
  A turn that was stopped or failed leaves it in the copy (`hold`), said on the project's page.
- Joining is git's three-way merge (`merge-tree`) of its copy, Code, and Code as the copy last had it
  (`refs/copies/<task>`); each copy has a list of its own (`versions/<id>.git/copies/<task>.index`). Code is never half joined.
- The same lines changed by two: nothing goes into Code. The later one's copy has both, marked, and it puts them
  together; at the end of a turn Pylon asks it to, twice at most, then the project's page says so.
- What no change keeps (below) isn't joined: it stays in the copy.

A project's agents are one team: the first made for it leads, and those made after with --project go under it.
Who leads whom, and which project an agent is on: `Agents/agents.json` in the workspace's folder (src/team.js), edited by
agents, or the left panel, by dragging. Pylon applies an edit at once, puts back what can't be, and tells who made it. One
at work whose project changes moves once its turn is over (`moveTo` on its task, `movesDue` in src/main.js), after its work
went into Code.

Agents make new ones without a card (only in another workspace is the user asked), and archive those they made under
themselves (`madeBy` in src/main.js): the work goes as fast as the parts that go at once.

What agents are told (`projectSystem`) is only what they can't know: places, commands, what Pylon does. How to work is left
to them, as they get better by themselves, and to the setup: copies, joining, a lead, one that checks what it didn't make.

It needs git 2.38 or newer, Pylon's own or the Mac's; without, all work in Code as one.

## On screen

- Left panel: a box icon and a name, its agents under it. Drag an agent onto it to put it on the
  project, files onto it to add them.
- The page (ui/pages/project.html): Products, Resources, Agents, Changes.
- Archiving takes its agents with it; Settings › Archived brings both back.

## Not yet

- Finding files by what they mean.

An agent checks what it listed with `pyl products play "<product>" "<steps>"`: opened as the button does, in a
hidden window with a store of its own and no bridge to Pylon, that never leaves the product's address
(`productPlay` in src/main.js, `playPage` in src/apps-main.js).

## A guest's conversation (src/guest.js)

Someone the user invites to a project talks to its agents in conversations of their own (`task.guest`: who, which project,
which agent). What they write is carried out on the user's Mac, so its box starts from closed: open are the conversation's
own folder, its copy of Code, Resources, Tools (to read) and the programs commands need. The same for commands (the
sandbox), the file tools (`--restricted`) and pyl (`mayPyl`). Always Claude Code: the other AIs' sign-ins lie in files their
commands could read. `test-guest` starts one without a link, in the test copy.

What's shared is kept on the project (`share`, src/shared.js) and set on its Share page (`shareView`, `shareSet`): agents,
on by themselves, a team by its lead's switch; connections, on from the start those its agents have worked with (`shareNew`), the others off; the guests. It's asked at every turn and
every command (`guestShut`), and what isn't shared any more stops at once. Sharing makes `Resources/Project memory.md`: with
a guest an agent has only that memory.

**Connections** that are on work for a guest through `pyl list`, `memo` (read), `web`, `api` and `ssh`, never with a key in hand
(`{{key …}}` is refused). A website is only its own address (`onSite`): every website connection shares one set of sign-ins, so a
page of another site would be the owner's own there. One that's off is told as one that doesn't exist. Approvals, sign-ins and
missing keys are cards for the owner, in the guest's conversation on their Mac. Not open: `pyl run` (its local address is closed
in the guest's box), downloads, and what writes to the vault or takes the owner's screen.

What a guest's agent started ends with its turn, also a program in a session of its own (`reap`: each conversation's sandbox may
read one file no other may, and macOS says which processes can).

Known: the agent is given the address of the account it runs on, so what's sent to a guest has to be looked through for it.
A server can't be started in the box, and a git repository can't be made in its own folder.

## Two Pylons (src/guests.js, src/visit.js)

**The invitation** is a link for one person, good once (`guests.invite`, `makeInvite` in src/link.js; the relay shows a page at
`/g/`). Opened in the guest's Pylon it asks there ("Add X from Alex?"), then the two talk over the sealed link devices use, but a guest
is no device: they reach only the calls in src/guests.js. Each looks anew whether they're still a guest and the agent is still
shared. All that's sent goes through `clean()`: not the owner's account, names, or where things are on the Mac.

**On the owner's Mac** the guest's conversations are `task.guest`, seen from the project's Share page. A guest's question and
`pyl ask` go to the guest; what needs the owner (an approval, a sign-in) is the owner's card.

**On the guest's Mac** the project is a row in the left panel with whose it is, or "Offline", and its agents' conversations are of
kind `there` (`task.there`; main.js, `thereOn` and what follows it): kept here, so they can be read while the owner's Mac is off,
and carried out there, so nothing of them runs here. Such a conversation is always at rest here (`status: 'done'`); how it
stands is `stOf(t)`. A message written meanwhile waits (`out`) and goes when the owner's Mac is on again; until then it can be taken back.
Whatever takes any conversation by its id has to say what it does with one of these: most refuse, or pass it on.

What comes over the link is someone else's, both ways: only what's named in `stepIn`, `talk` and `viewOf` is taken from it, each field
of its type, and only so much. Its files are marked as downloads are, and a command its agent suggests has no Run.

A guest is trusted as someone with write access to a repository is: what their agents put in Code and Resources, the owner's own
agents on the project read, and may run, with all they may do. Their changes are named (“Maker for Ben”), and each can be gone back from.

To try both sides in one test copy: a relay of your own (`PORT=… RELAY_DIR=… node relay/server.js`, `settings.shareRelay`), and
join with `visits.join`, as Pylon doesn't let its own user in as a guest.
