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
through its task's `project`; the agents under it are on it with it (projectOf in src/projects-main.js).

## The project Pylon

The one whose agents change Pylon itself (`pylonProject` in Pylon's settings, which no agent writes; Pylon's own mark in
the left panel). Its agents have copies of Pylon's source (src/improve.js) instead of Code, read every workspace and use
every connection. Its page has no Products; its Changes are the updates that went in, each with “Undo and reopen Pylon”.
A wish for Pylon (`pyl agents message pylon`) goes to the first agent on it. With none yet, Assistant's first such message
makes the project and its agent, Builder. An agent put on it by the file agents.json waits for the user's yes, for it
and those then under it; the user's own click in the left panel is one. So does one an agent brings back from the archive, and
a new name or “about” in the file: all of one edit on one card, in the conversation of the agent that made it. What its agents go by (their own folders, the project's) no other agent, script or program
writes, and the workspace's Memory.md, which every agent there writes, isn't in their instructions. A downloaded Pylon has no source, so none of this.

## Who can read it

The agents on it. Any other agent, in the same workspace too, is refused, as with another workspace's
folder: everything in `Projects/` but its own is closed to it, also a project renamed in the Finder, and
nobody may rename a folder above a closed one (src/seatbelt.js). The same goes for conversations: `pyl
agents show`, `find` and `brief` read those of agents it may write to, and a project's only for those on it.
Assistant reads every project, as it reads every workspace: it works for the user everywhere. So does an
agent on the project Pylon.

Pylon's own git and copies run shut in (wrapHelper in src/seatbelt.js): they read nothing closed and write
only in the project and its versions, so a link swapped in while they work leads nowhere.

Agents reach their peers, their lead and those under them (near in src/pylon.js).

## Files: one way to all of them

`pyl files` shows the project's `Resources/` first, then the workspace's `Shared/`; when both have an
answer, the project's holds. Agents are told each turn what's new in either, what others changed in
Code, and who is at work now. Drafts stay in the agent's own folder. Secrets are never files.

## Pins (src/pins.js, src/pins-main.js, ui/pins.js)

What the user keeps at hand in the left panel: a note, sheet, design, video, dashboard, file, folder, or the whole calendar. Each is
a row in one place, a project or its workspace, above the agents there.

- Pinned from the thing's own menu (Pin to …), by a row of Files dragged into the panel, or moved there by dragging its row. The
  project offered is that of the conversation it's open beside, else of the agent that made it. It stays in its own workspace.
- A click opens it beside the conversation in front if that's in the same workspace, else as a page of its own.
- Only the user pins. An agent can suggest one (`pyl files suggest`).
- `pins.json` has them by workspace, in their order, as before there were places; `pin-places.json` says which are in a project. So a
  Pylon from before reads its own file and loses nothing. Renamed or moved in Pylon, a thing keeps its pin; deleted, its row goes, and is
  back when the thing is. A project in the archive keeps its own.
- Agents are told the names of what's pinned in their project and workspace and how to read one, never what's in them. Only
  when that changed, with their next message (`pinsSystem`). Another order isn't a change.
- A guest sees none: a project's files don't show there either.

## Tools

The agents think of the tools before a big or new kind of job, choose and install them themselves (TASK_SYSTEM and
projectSystem in src/instructions-main.js). The user is asked only about money, an account, or a result they may not freely use.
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
at work whose project changes moves once its turn is over (`moveTo` on its task, `movesDue` in src/projects-main.js), after its work
went into Code.

Agents make new ones without a card (only in another workspace is the user asked), and archive those they made under
themselves (`madeBy` on the task, src/agents-main.js): the work goes as fast as the parts that go at once.

Who gets a job: the one whose subject it is, by what it's for; being free is no reason. That one is at work and it can't
wait: a helper for just that part. Nobody's subject: a new agent with a clear subject that goes on. A follow-up: who made it.

An agent under its maker is for a topic, or for one piece of work (`--temporary`, `piece` on its task). One for a piece goes
off the list by itself (src/pieces.js, looked at once a minute): its lead has read its result and that turn is over, it
asked for nothing more, nothing of it runs, waits or asks, and an hour has passed; a day when the user wrote to it. Its lead
hears it with its next turn, and a message from its lead brings it back; by its id, when an agent in
the list that the lead may write to has its name since. What the user or a guest writes to it brings it back
too, for a day at least. The user bringing it back (Settings › Archived agents) keeps it in the list. One for a topic never goes by itself, nor one from before this mark.

### Questions (src/messages-main.js, `askWhom` and `askLead`; `whom` in src/jobs.js)

An agent's question goes to whoever gave it the job. A turn the user began, or wrote in: the user's card. One that came from
another agent: a message to that one, with the answers to choose from, pictures and files; the asker goes on or ends its turn, and its
job stays open. It's the user's card too when that agent is archived, stopped or failed, or the question came by it already (`via`), and for Assistant, an agent
that sets up a connection and a turn that no one's job is behind. A question left in an agent's words (run-main.js) goes the same way.

Whatever the asked one writes to the asker is its answer. It asks further up, or the user, with its own `pyl ask`. It ends its turn without a word:
it's reminded once (`owes`, looked at by `heldEnds`), and after that the asker hears that no answer comes and decides itself (`asked`).
Stopped, failed or archived with it: the asker hears that at once, and may ask again, now with a card. The asker itself stopped or failed:
its questions go with it (`askEnds`). A guest's job stays theirs all the way (`who` on both).

A question taken back (`pyl ask --cancel`) takes along what the one asked had made of it: its card for the user, or its question to another agent, if its turn was on that alone and it asked just that one thing. The one asked hears which went, and asks again if it was about something else. A lead can answer or take back a card its team has at the user (`pyl ask --of "<agent>" --answer | --cancel`): questions only,
and only of the person whose turn the lead is on. The card then says that the lead answered. It isn't told that a card is there.

### Messages that only inform (src/news.js)

A turn sends the whole conversation, so a message that only informs ("V42 is live", "Noted") doesn't begin one: it waits on
the receiver (`news` on its task), shown in its conversation as not read yet, with Send now. Its next turn, whatever begins it,
starts with all that waits, in full, as one block (`NEWS.out`, in runTaskNow). An agent at work reads it with its next step, as any message.

Pylon decides, not the sender: a mark an agent must set costs words in every prompt and is wrong when it's forgotten.
`look` sorts out most from what Pylon knows. At once: work, an answer or result the receiver waits for (from who has a job of it, or was
asked something), whatever a member writes to its lead, a question, an agent's `pyl ask`, anything with something attached, anything to or from
Assistant, a one-off job or another workspace. Only "Thanks", with nothing else, waits unasked. What's left is read by the small model with the last
messages between the two (`RULES`): Codex's own for a sender on Codex, else Claude's (src/small.js). In doubt,
on an error, after 20 seconds or when Pylon restarted meanwhile, it goes. A person's message is never looked at.

- A step made of one (`news: true`) began no turn: jobs, pieces and "ended its turn without writing back" pass over it.
- Read, it's told as only informing, but what one asks is to be done all the same.
- Archived while the small model read it: it goes once the agent is back (`away`).
- Only a turn of the same person's takes it along (`who`), a first turn and `/compact` don't.
- An agent that only waits for its own command in the background isn't told of it before that ends.

### Jobs (src/project-jobs.js, src/projectjobs-main.js, src/job-branches.js)

What the project's agents are doing and did, on its page and in `pyl agents jobs`. Nobody keeps the list: a message between
two agents on the project carries a job (`job: { id, project, name, n }` on its step in both conversations, n: which of the
job's messages), and the rest is read from the messages and from who works.

- Which job: the one named (`--job`; compared without case, quotes and end marks). Else the one the sender is on: that of the
  message its turn answers; one it owes the receiver an answer on; or, to an agent under it, the one it gave that agent before.
  Else work for an agent under it begins one, named by the first sentence that asks for something. Thanks and word of how
  something went begin none. One Pylon named, whose receiver was asked for nothing after all (`tellEnded`), goes again.
- One that owes answers on several and names none: the one its first line clearly fits best, by words only that job has (`fits`).
  When that's not clear, the first it hasn't answered, and the sender reads which others wait and how to name one.
- One piece of work is one row. A name that goes on where an open job's ends ("X", "X: the look"), or is the check of it, is that
  job (`same`); when each has words of its own ("… on the phone", "… on the Mac") the sender only reads that the other is open.
  Whoever is on a job someone gave it stays on it whatever name it gives, unless no word of that is the job's (`apart`), or
  the user said something to it since: then it's a job of its own. What a
  lead gives out without a name in one turn with one named job goes under that one, in either order, with the same exception; the
  sender then reads the command that makes them one. A message keeps the name it
  was given under (`as`), which finds the job too. `--new` beside `--job`: a job of its own all the same.
- Told by name (`jobsNote`): an agent that has others to write to reads the open jobs with its turn, its own and its team's first,
  ten at most, and those done in the last hour. Only when there's one it hasn't been told (`jobsTold`), and all again after its
  conversation was shortened. In a guest's turn, only jobs whose agents they all have.
- A name is a title, 3 to 6 words. One Pylon makes is cut to about 40 characters and compared by all its words (`full`), as two
  requests may begin alike. A long one is taken as it is, and the sender reads how to shorten it: `pyl agents jobs "<name>"
  --name "<shorter>"`; the names before (`old`) still find the job.
- `pyl agents jobs "<b>" --into "<a>"`: messages, people, what's asked and the time go to a, b's row goes. When both ran at once
  isn't kept, so the time is the sum, but never more than what passed. `pyl agents jobs "<name>" --new` takes what was given under
  that name out again; the time stays.
- Of two, the first that wrote about it asks, the other answers. Done: said so, or everyone asked has answered, the answer is
  read and nobody works on it. A new message to do something opens it again.
- Time: while at least one agent's turn is on it. Not while its card waits for the user, nor while Pylon is closed.
- Its branches, on the project Pylon itself, whose agents work in git (elsewhere copies have no git, and nothing there waits to be
  merged): a job gets a name for them once, from its own ("AI limits" → `ai-limits`, `-2` when that's taken), and keeps it when it's
  renamed. Who is first asked to do something for it reads its own, `ai-limits/engine`, under the message; the sender reads its
  one too. Never both `ai-limits` and `ai-limits/engine`: git can't. Pylon only reads them, and makes, renames or deletes none.
- A branch is new (all of it is in main and nothing was done on it, by its log: it counts for nothing), building (main lacks
  something of it, whoever made that), merged (in main, here or on origin) or gone (deleted, or merged as other commits). Made after
  the work, its log says nothing of it: then it's its maker's when no other agent's branch has it. All merged, nobody at work on it and nothing asked since: the job is done, once
  for each time. One not merged keeps it open though all have answered. One that's gone does neither. `--done` always works.
- In review: every branch not merged is at rest, its agent asked for nothing more, and what's still asked for is with an agent
  that has no branch in it. It's then with that one (`whos`).
- Read in the background, when who works changed, a message was sent or the page opens, at most every two seconds; what git said
  the same as before isn't looked at again, unless git failed. One that ended is read once more after its end, and opens again
  when a branch isn't in main. Jobs from before have no branch name and stay as they were.
- Looked at when who works, waits or has mail changed, not with each step. Only messages from this on have one.
- Kept in project-jobs.json by the project's id. A guest sees a job's name on a message only with every agent on it shared.

What agents are told (`projectSystem`) is only what they can't know: places, commands, what Pylon does. How to work is left
to them, as they get better by themselves, and to the setup: copies, joining, a lead, one that checks what it didn't make.

It needs git 2.38 or newer, Pylon's own or the Mac's; without, all work in Code as one.

## On screen

- Left panel: a box icon and a name, its agents under it. Files dropped on it are added to it.
- Dragging there (ui/drag.js): onto a row, an agent goes on that project or under that agent, and an agent or a shared project
  into that workspace; between two rows, an agent, a project or a workspace takes that place (`order-put`: where and place in one call).
  One function (`find`) says which. The order is src/order.js's (order.json, this Mac's only, so a shared project has its place in
  each one's own list); what was never moved comes as it always did, and the phone and the project's page follow the same order.
- The page (ui/pages/project.html): Products, Jobs, Resources, Agents (names only), Sharing, Changes.
- Jobs (ui/pages/project-jobs.js, the phone's phone/jobs.js, both on ui/pages/jobs.js): the name, who has it now, how it stands
  (Needs you, else the paused mark, else the working mark and In review; no word when nobody is at it), how long. Two who have it
  are both named, of three or more the first and "+2". In review: once all of its code that isn't in yet is being looked at (`build`). The time counts on the page by itself, only while it's on
  screen. Opened, a line for each branch (whose it is, which opens that agent; Building, In review or Done), then its
  messages; one goes to its place in the conversation (`open-task` with `step`, goPlace in task.js; on the phone `look` with
  `to`). A message says its job in its head, and that opens this page with it (`project-job-open`).
- Drag an agent onto a person there, or onto Invite, to share it.
- Archiving takes its agents with it; Settings › Archived agents brings both back.

## Not yet

- Finding files by what they mean.

An agent checks what it listed with `pyl products play "<product>" "<steps>"`: opened as the button does, in a
hidden window with a store of its own and no bridge to Pylon, that never leaves the product's address
(`productPlay` in src/projects-main.js, `playPage` in src/apps-main.js).

## Sharing (src/shared.js, src/guests.js, src/visit.js, src/theirs.js)

The user shares agents, as one shares a document: Sharing on the project's page has a row per person with the agents they have,
and Invite makes a link for one more. Nothing else is chosen. An agent comes as it is, with all it may use (its Access), and those
under it come along. Kept on the project (`share`: the guests, each with their agents) and asked each time (`guestOn`), so what's
taken away stops at once; the conversation stays.

**One conversation.** A guest writes in the agent's own conversation, and sees all of it, as the user sees what they write. Who
doesn't want to share what was said makes a new agent and shares that. In the pieces of main.js:

- `who` on a message (a step, a queued one): the guest it's from; none is the user's. `forWho` on one between agents: whom the
  sender worked for, so a job handed on is still theirs.
- `task.turnOf`: whose message the turn going on began with. A message waits for the end of someone else's turn, and never goes
  into it (`oneAtATime`, `inTurn`). Stop is for whoever's turn it is, and always for the user. A turn that
  only waits for a background command may go on for another (`alsoOf`: whose commands still run in it): then only the user may stop it.
- `who` on a question (`pyl ask`): it goes to the one whose turn it is. Others read "Waiting for Ben" (`waitsFor`), only while Ben has something to answer. When
  the owner's AI can't go on (its limit, signed out…), a guest reads why: the kind, the AI's name and until when come over, the
  words are made there (src/their-ai.js). What only the
  user can give (a sign-in, a key, a payment, an approval) is always the user's card.
- A change to the project's Code is named "Design for Ben".

A guest is trusted as someone with the user's agent in hand: it does for them what it does for the user.

**The invitation** is a link for one person, good once, for a day (`guests.invite`, `makeInvite` in src/link.js; the relay shows a
page at `/g/`). Opened in the guest's Pylon it asks there, then the two talk over the sealed link devices use. A guest is no device:
they reach only the calls in src/guests.js, each for an agent that's shared with them now.

**On the guest's Mac** the agents stand in the left panel under the project's name with whose it is ("Lily", or "Lily, offline"), also
a single one of the project's own name (`projectRow` in ui/app.js, `theirs` in phone/app.js). Their
conversations are of kind `there` (`task.there`; state-main.js, `thereOn` and what follows it): kept here, so they can be read while the
owner's Mac is off, and carried out there, so nothing of them runs here. Such a conversation is always at rest here
(`status: 'done'`); how it stands is `stOf(t)`. A message written meanwhile waits (`out`), on the relay too, and is done when the owner's Mac is on
again, also with the guest's Pylon closed by then (docs/DEVICES.md, “Away and back”); until then it can be taken back. Whatever takes any conversation by its id has to say what it does with one of these: most
refuse, or pass it on.

Joined, it stands in the workspace "Shared" (src/visit-place.js), made with the first one and known by its id (`sharedWs` in the
settings), so it may be renamed; gone or archived, the next one makes another. The user moves the whole project to any workspace, by
dragging it onto the workspace's name or in its ⋯ menu (`project-move`): its conversations and their folders go along, its owner
isn't told. One of its agents alone stays on it.

**What a guest can open** (src/theirs.js, ui/pages/theirs.js). The designs, notes, sheets and dashboards that are part of the
conversation: on a card in it, linked in the agent's words, or made or opened by its commands (`Parts`; one it only read is not).
The owner's Mac decides, each time: a `look` for anything else gets `not`, never the thing. It says in the event `things` which
there are and when each was changed, by a key that tells nothing of where it is; the contents come only once the guest opens one
(`browser://theirs/`), then again when it changes. The copies are in `.there` in the conversation's folder, within what a guest's
Pylon keeps for one person's agents (`FILES` in src/visit.js), and go when the sharing ends. Files, apps, the calendar and
servers aren't among them; a website is only named when it's one of the conversation's own workspace and the command worked.

The page is to look at: artboards shut in as in Designs, a note as text, a sheet's values, a dashboard's last numbers (no scripts
or sources). A sheet is read in a process of its own, with a limit on time and memory (src/theirs-sheet.js): a small file can unpack
to more than the Mac holds. A design exported as a web page is as shut in as it is here. Comments on it go as a message of the guest's (`on` in `say`; the owner's Mac writes the words the agent gets).
What can't be opened has one line instead (`line`): a site with the owner's sign-in, one that isn't part of the conversation,
was deleted or archived, one not here yet while the owner's Mac is off, or no longer shared. A site nobody signed in to opens in
the guest's own Pylon. The phone shows a guest the same copies and lines (`phoneThere`).

What comes over the link is someone else's, both ways: only what's named in `stepIn` and `talk` is taken from it, each field
of its type, and only so much. Its files are marked as downloads are, and a command its agent suggests has no Run.

To try both sides in one test copy: a relay of your own (`PORT=… RELAY_DIR=… node relay/server.js`, `settings.shareRelay`), and
join with `visits.join`, as Pylon doesn't let its own user in as a guest. For what crosses the link, use two: a second one started
with a `PYLON_DATA_DIR` of its own.
