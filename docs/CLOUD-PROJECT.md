# A project online, from Pylon

What a project in Pylon makes (pages, programs, a database, storage) goes online at Cloud (docs/ACCOUNT.md) with one command, and each new
version of it with the same one. `cloud.json` in its folder says what it consists of. How that's written is Cloud's to say
(`pyl cloud guide project`); what's the same wherever it runs, and how to make database steps, comes after it from cloud-project-cmd.js.
Nothing of it shows, on screen or in the help, while the three services aren't set or Cloud has no such offer.

| File | What's in it |
|---|---|
| src/cloud-project.js | cloud.json, what's remembered of each, its secrets from the vault, what happens to it |
| src/cloud-project-files.js | which files go, and a key in one of them |
| src/cloud-project-cmd.js | `online`, `versions`, `back`, `secret`, `domain`, the card, and what its agent hears |
| src/cloud-project-view.js | how it stands, in words and figures, for its page: pure, nothing is asked of anyone |
| src/cloud-project-page.js | the page's calls: `view(project)` and `act({ id, do, name, … })` |
| ui/pages/project-online.js | its part of the project's page |
| scripts/check-cloud-project.js | all of it with a Cloud played in it (`npm run check`) |
| scripts/trial-cloud-project.js | the same against the three services as they are, with pretend money: by hand, with the folder of Cloud's code. `TRIAL_PORT=4791` when another trial runs |

## Putting it online

- `pyl cloud online <folder>`: packs, asks Cloud what it does and costs (`project/check`), asks the user if it has to, uploads what's new,
  orders, hands over the secrets, and waits until it's online or isn't to be. `--check` stops before anything changes.
- The user is asked once, on one card: for a fee that's new or higher, and for what's theirs in the vault. The yes holds a day, so the same command
  goes on after a card that took long. An update for the same fee asks nothing.
- Cut off anywhere, the same command goes on: what was sent is known by its print (`sent`), so it's only waited for.
- No `cloud.json`: one is written from what's there (`guess`), and nothing goes online yet. Folders are found in capitals too. With what looks like a program's code
  among the pages (`codeIn`), none is written: the command says what it found, and the agent writes it. What it names as a program is on no page.
- The same look (`folders`) is taken at what an agent wrote itself, before any card and before anything is sent: code among a website's pages that no part names stops it.
  What's meant to be read by everyone is written down on the website: `"also_pages": ["lib/"]`. It's for Pylon alone, Cloud never gets it, and it lets no key, database or other part's folder through.
- A removed one comes back with the same command: first as it was, with its data, then what's new. Of a copy Cloud doesn't say which
  programs it had, so its tier is named in the order: else Cloud would take a higher one at a fee nobody saw.
- `order project --from` begins another one as one is. It goes the same way: the card, the secrets, the wait.
  A name that's in use stops it before any card: it never takes the place of one.
- A name is one project's (`claim`). Another project's here is never replaced, brought back or given a secret by that name: the command stops and says whose it is.
  Only a conversation on that project changes it, so one on no project doesn't either. One this Pylon doesn't know as this project's (put online
  from another Mac, in a conversation on no project, or by a project that's gone) needs `--update` and the user's yes on a card, once:
  what Cloud holds of it, its data and its secrets, is from then on this one's.
- Sent files: nothing that begins with a dot, no node_modules, no files for keys, nothing git ignores (a build folder ignored as a whole goes: only the
  rule that ignores it as a whole is set aside, every other still counts in it). Git's rules count wherever they're written: each .gitignore, a repository inside, .git/info/exclude, the user's own for all of theirs.
  Nor a database's file or a copy of one, on a page (`NO_PAGE` in cloud-cmd.js, also for a website ordered by itself).
  A website goes without the folders of the other parts; in the same folder as one of them, it's refused.
  What didn't go is said, and what of it only git keeps back: a rule for libraries (`lib/`) may hold for a build folder too.
  A value of the vault in a file stops it, with the file's name. Only values the agent may know of are looked for, so it can't try out the user's others.
  The same search (`keys`) is for a website ordered by itself with `--files`.

## Secrets

- `pyl cloud secret <name> <KEY> --vault "<entry>"` names an entry. The value is read when it's sealed, to each program's machine
  (cloud-seal.js; its key must be the one seen first, as with a server), and is in no answer, log or file. Cloud sees names only.
- One of the user's needs their yes for that project, one Pylon made doesn't. The yes is for the entry the card showed: named another since, even
  while the card stands, it asks again. Made anew elsewhere by the same name (another id at Cloud), it has no yes (`met`).
- What a yes means, as the card says: its program gets the value, and the agents that work on that program can read it there. Pylon only keeps it out of
  what it says and writes itself.
- Sealing keeps a value from who only carries it, and from Cloud's lists and logs. It can't keep it from Cloud itself: Cloud runs the machines and says which
  key is whose.
- A machine that has only begun can't be told yet: it goes as soon as it can, also when the command is gone by then.

## What's remembered

cloud-projects.json, for each account and name: which project in Pylon, which conversation put it online, which entry each secret comes from and
whether that's allowed, the yes, what was sent, what's online since when, and what was last said. No value of a secret.

## What its agent hears

`version_failed`, `secrets_needed`, `domain`, `down`; and `version` only when nobody waited for it. Not what its user did on the page (going back),
and not what a command's answer has said: versions are told apart by their number, as their news may come late.
Once each, a line in the conversation that put it online: it's online, and its own domain leads to it.

## Its page

`account-online {id}` → null (nothing of it shows) or `{ put, list }`; `put`: the button “Put online”. Each in the list:

- `address`, `url` (only while somebody who goes there finds it), `also`, `state: { look, word }` (`ok`, `warn`, `bad`, `need`, `off`, `going`), `note`, `trouble`, `unseen` (Cloud doesn't answer)
- `changes`: what was done in Pylon since. The save its agent makes right after putting it online isn't one.
- `parts`: a bar only where Cloud gives a figure for it. `versions`, `domains` (with the lines to put in), `tier`, `until`, `copyDays`
- `can`: `pause`, `on`, `back`, `remove`, `put`

`account-online-do {id, do, name}`: `put` (says “Put this online.” to the agent that did, or the project's first one; with none a new
agent is offered), `pause`, `go-on`, `back {version, tier}`, `remove` (a copy is kept). → its answer, or `{ fault: { word, say, needs } }`. Guests can't ask for
either, and no agent can press the second (NEVER in operate.js). `project-online-open {id}`: Cloud's id → that project's page (Settings uses it).

To see it in a test copy: `test-pyl {task, argv}` runs a command as that agent, `test-pay` puts in the trial's pretend card.
