# The user's own Pylon in the cloud, from the Pylon that orders it

They order a machine with a Pylon on it from Cloud (docs/ACCOUNT.md). Once it's ready this Pylon connects with it by itself, as with
another Mac of theirs (docs/DEVICES.md): they ordered it, so nothing is asked. Only the user's devices can open its backups.
Its screens are at the end.

| File | What's in it |
|---|---|
| src/cloud-pylon.js | ordering one, connecting, how it is, bringing it back; `view()` and `act()` for a screen |
| src/cloud-pylon-cmd.js | what `pyl cloud` says and does for one, and what the agent that ordered it hears |
| src/cloud-entry.js | when its entry shows among the devices, and when it's kept unseen |
| src/cloud-keys.js | the sealed file, and this device's keys to the backups |
| src/cloud-seal.js | seals (JWE) to and from the machine, whether a seal is that machine's, keys of 28 letters |
| src/on-server-keys.js | on the rented machine: takes the devices' keys and hands them to root |
| src/cloud-page.js | what its screens show and what a press sets going: an order with what it needs first, the AIs there, moving, removing |
| ui/pages/cloud.html, cloud.js, cloud-words.js | its page, `browser://cloud/`; cloud-words.js is only words and which row comes when, for the phone too |
| src/devices-menu.js | what the menu of devices says of it |
| src/home-ai.js | on the machine: the AIs there, for its owner's Macs (docs/SERVER-SIGNIN.md) |
| scripts/check-cloud-page.js | the page, the menu and what goes on by itself |
| scripts/check-cloud-pylon.js | all of it with a Cloud and machines played in it (`npm run check`) |
| scripts/check-cloud-pylon-cmd.js | its commands, the same way |

## Connecting

- Before an order goes out a key pair is made for that one machine; the public half goes along (`choices.to`). The same order after a
  lost answer has the same key, or Cloud would take it for another.
- The machine seals its first link to that key, so Cloud passes on what it can't read. It's good once, for a day.
- Cloud's event `ready` only says to look. At each start everything is looked at too, so Pylon may be closed meanwhile.
- Connected: the private half is thrown away. Lost before that: a new half, and the machine is asked for a new link (at most every ten
  minutes). Cloud refuses it once a device is connected (`has_device`), and gives a link only to the Pylon that ordered.
- The user's window stays where it is: a toast says it's ready.
- From then on it's one more device, like another Mac (docs/DEVICES.md: the menu, offline, notices), under the name it was ordered with.
  `homes` in the devices' view marks it with `cloud: true`. Its agents are seen only there, never among this Mac's.
- `needs` in its row and in `homes`: how many things wait for the user there (docs/DEVICES.md). `paperAt`: when they said they wrote its
  paper key down (`paper-kept`).
- Removed at Cloud, its entry leaves by itself, and is kept unseen (`away`, devices.js) while its backup is. Brought back, the same entry
  shows again once the key has opened the backup. Paused, or on a new machine, it stays. Not in Cloud's list any more: unseen at once, and
  dropped a week later. Its key stays, as it can't be had back, but is never tried on a guess again.
- This Mac connected anew while that Pylon still has its entry from before (it was off when the Mac left, or came back from an old
  backup): the sealed joining says at which places on the relay the two met before (`left`, devices.js; the last 20). Only the two knew
  those, so exactly that entry goes, with its name free again, and its phones and its keys to the backups are the new one's (`before`).
  A copy of this Mac keeps its own. It has the same connection, though, so it says the same place: each is told with how long ago it was
  given up, and an entry heard from after that stays (`heardOf`, phone-pylons.js). Not known: an original that slept all that while, or
  a Pylon started again since; that original is then to be connected again. Told only to the user's own Pylons in the cloud, never to one connected with by a link or code.

## Keys to the backups

- Each device makes its own and gives it over its own connection (`backup-key`, home.js), never through Cloud. It's asked for and
  offered when a connection is there, and again every half hour until the backups open with it.
- One more can be written on paper: made when it's first asked for, and shown again on the device that made it.
- On the machine: `<data>/server/keys/<who>` (`mac-<device>`, `paper-<device>`) holds one key, or nothing to take it away. Root takes it
  into the backups, deletes the file and notes it in `/opt/pylon/keys.json`. `/opt/pylon/cloud.json` has the machine's number.
- A device that's disconnected loses its key there; the one on paper stays, as it's for when every device is lost.
- A machine has the keys given to that machine. Brought back or on another machine, it's given them again: each connection asks which one
  it is, and Cloud's word that nobody can open its backups makes this Mac ask too.
- A phone has none yet.

## Secrets

- cloud-pylons.sealed, sealed as the vault is: the private halves and the keys. A file that can't be opened is never written over: the
  next order or key puts it aside (`.shut-…`). A key never goes by itself.
- None of it is in a log, in `view()`, in an agent's answer, or in what Cloud gets. Only `paper` gives a key, to the page that asks.
- Guests can't ask for any of it (names that begin with `account-`), and no agent can press it (NEVER in operate.js).

## Bringing one back

A new machine made from a backup waits with `needs_key`. It shows a seal to lock the key with, signed by its own key and only good
for a while. Pylon checks that, and gives the key only on the user's click: that the machine is theirs is Cloud's word alone.

- `pyl cloud bring-back <name>`: an agent may ask; the card's button does it.
- Which key it is may not be known (ordered from another Mac): then `key` answers `which`, with the names, also when there's only one, and the
  agent's card names it. Only once a key has opened the backup is this Mac known there, and the entry its own.
- Every device lost: the key on paper is typed (`key` with `paper`), and the machine makes one link for this new device, once the key has
  opened the backup.
- It knows its devices as they were when that backup was made: one disconnected after is let in again. So its Settings › Devices
  says which backup it is from, until the user clicks OK. It reads that from `put-back` (src/on-server.js), which the machine writes.

## For an agent

In `pyl cloud`, hooked into cloud-cmd.js and cloud-events.js:

- `order pylon --name <name>` ends when it's ready or waits for a key, not when it runs: it runs, and is paid, once the user's Mac is
  connected. `show` says how the setting up goes, whether this Mac is connected, its version, disk, memory and last backup; nothing sealed.
- `restart <name> [--machine]` and `update <name>` wait for the machine's word on it, two minutes at most.
- `remove <name>` makes a last backup first. That fails, or no device has a key to it (`no_key`): nothing is removed.
  `--copy last` (the last good one) and `--copy none` only go through on the user's own click on a card.
- The one that ordered it hears `ready`, `needs_key`, `remove_failed`, `start_failed`, and `machine` when it was restarted by itself or a key
  didn't open it. What its command is waiting for is in that command's answer, and isn't told again.

## The screens

Drawn in the design "Pylon Cloud", 1.1 to 1.14. All of it is this Mac's own, also while another Pylon is shown. Nothing of it shows
unless the three services are set and Cloud has an offer (or there is one already). Names, prices and sizes come from Cloud.

- The row at the foot of the left panel and its menu: one more device. Being set up, paused or waiting for its key it opens its page;
  otherwise it's shown in the window. The dot: something on a Pylon that isn't shown waits for the user. While another Pylon is shown its
  panel hears both by the event `place` (there.js), since that Pylon can't know them.
- `browser://cloud/` is where one is ordered, `browser://cloud/?id=<number>` that one's page. From another page: `cloud-pylon-order`,
  `cloud-pylon-open {id}`, `cloud-pylon-back {id}`.
- `cloud-pylon-state` gives what's below and more (`view()` in cloud-page.js); `cloud-pylon-do {do, id, …}` takes what's below by `id`, and:
  `look`, `order` (with `move`: the workspaces), `open-again`, `cancel`, `ai {ai, what}`, `move {ws, dir, keysSeen}`, `keep-here {ws}`, `remove`, `stay`. No agent can press it.
- One press orders. What's in the way (signing in, a card, a bill, a limit) opens in the browser, and the same order goes on after it for
  half an hour: same offer, size and price. At another price, or with another account signed in, it ends and asks for a new press.
  An order whose answer was lost (`lost`) opens its page once it's in the list; the next press never orders a second one.
- The ticked workspaces move by themselves each once the AIs its agents run on are signed in there (`needs`). One that isn't signed in on this Mac either isn't
  waited for; none left, or only another one: either of the two will do (docs/MOVING.md, "Whole workspaces").
  One with files that may hold keys waits, the others go on: the user moves it all, or keeps it here (`keep-here`). Until then it needs them.
- Removing brings everything back first, by what the machine says it has: every workspace with agents, projects, notes, files or the like in it, also one made
  there. Something didn't come back: it isn't removed. What is only there after that, files left there as they may hold keys, what no move takes along (`lost`), or a machine that doesn't say what it has (`move-left`; `move-there` may be a guess, for showing only): the user is asked.
  After a question, or a silence, everything is fetched once more before it goes, also after their yes: that's kept (`agreed`), so the same isn't asked again, only what's new.
  Something still on its way there is stopped first; a machine that went silent meanwhile is asked about too. Removed anyway, nothing waits for it any more (`move-forget`).
- The paper key is in the page only while it's looked at; it goes when the page leaves the screen. The voice never gets this page's words (`ownKeys`, screen-main.js).
- On the phone: docs/PHONE-PYLONS.md, "The cloud's own pages".
- A test copy never opens the browser: `test-opened` gives the addresses. `test-cloud {page, side}` shows made-up states. Ask both from a page.

## For a screen

`account-pylons` gives `{ on, down, at, list }`; the event `account` says look again. `down`: why Cloud can't be asked; the list is then of `at`. Each:

- `state`: `setting_up` (`step`: `system`, `pylon`, `starting`, `connecting`), `needs_key` (`keys`: how many of this device's may open it; 0: the paper),
  `restoring`, `running`, `pausing`, `paused` (`pausedFor`), `starting`, `changing`, `backing_up`, `removing`, `copy` (removed; its backup is kept until `keptUntil`; before that `keepDays` says for how long it would be, 0: none would).
- `health`: `ok`, `care`, `down`, with Cloud's words in `why` and `help`, since `healthSince`. `version`, `update` (the one that's ready), `updateFailed`, `disk`, `memory` (0 to 1).
- `backup`: `{ last, bytes, failed, onlyYou }`. `onlyYou` is true once a device of theirs has a key: say "only you can open them" only then.
- `home`: the connection here, `''` when this Mac has none. `orderedHere`. `tier`, `month` (micros), `confirm` (what the bank wants).
- `fault`: why it isn't connected yet: `bad_link`, `used`, `has_device` (a device connected once, so it lets no other in this way: from that device, or remove it and order again), or a word of link.js. `said`: `{ do, result, why, at }` of the last thing asked (`key`: `wrong_key`).

`account-pylons-do {do, name, …}` gives its answer, or `{ fault: { word, say, needs } }`:

| do | |
|---|---|
| `offers`, `copies` | what can be ordered; the backups that are kept |
| `order` | `offer`, `rate`, `tier`; from a backup also `from` (a name or a backup) and `was` (that one's id) |
| `card`, `limit {to}` | Payment's page in the browser, when an order's fault is `no_card` or `limit_reached`; then `order` again |
| `connect` | a new link, when it isn't connected |
| `key {paper}` or `{key}` | brings it back with the key on paper, or this device's (`key`: which, after the fault `which`) |
| `paper` | `{ paper, works }`; `works`: it opens the backups already |
| `open` | puts it in the window |
| `restart {what: 'pylon' or 'machine'}`, `update`, `back-up`, `pause`, `go-on` | |
| `remove {keep}` | `true`: its backup is kept a while, `'last'`: the last good one, `false`: nothing is |
