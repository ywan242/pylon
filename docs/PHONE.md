# Pylon on the phone

A phone uses a Mac's Pylon from a web app on its home screen. The Mac does everything; the phone shows
conversations and cards, and sends what the person writes and answers. Drawn in the design “Pylon on the phone”.

| Where | What |
| --- | --- |
| `phone/app.js` | The app: first time, Home, a conversation, its cards (several over one box: `ui/pages/deck.js`, how they move: `ui/pages/cardmove.js`; the row at work: `ui/pages/rowmove.js`; a message sent while it writes: `ui/pages/sentmove.js`; a suggested command: `ui/pages/runcard.js`; messages between agents and what's attached: `ui/pages/family.js`; as on the Mac), the message box |
| `phone/saying.js` | An answer as it's being written: a paragraph at a time, and following at the end (`glider` in `ui/pages/words.js`) |
| `phone/fold.js` | A turn's work in one line, opened and folded, and its newest words in their one place (`ui/pages/place.js`, the Mac's too); what's opened near the end comes into view (`ui/pages/openview.js`, the Mac's too) |
| `phone/pylons.js`, `phone/cloud.js` | Which of the user's Pylons is on screen, and the pages of Pylon Cloud (docs/PHONE-PYLONS.md) |
| `phone/waits.js` | What's written while the Mac is off, put on the relay (docs/DEVICES.md, “Away and back”) |
| `phone/kept.js` | The list and the last conversations, kept to read while the Mac is off |
| `phone/node.js`, `shim-*.js`, `globals.js` | What `src/link.js` needs of Node, for a browser |
| `relay/phone/` | What the relay serves at `/phone/`: `index.html`, `app.css`, and what `scripts/build-phone.js` puts there: `app.js`, **built** from `phone/app.js`, and `family.css`, a copy of `ui/pages/family.css`. Never edit those two |
| `src/phone.js` | The Mac's side: all a phone may ask, and what it's sent |
| `forPhones` in `src/phone-main.js` | What that stands on: tasks, cards, replies, pictures |
| `phoneStart` in `src/devices.js` | The QR code and the code under it |
| `ui/pages/md.js`, `steps.js` | Words and steps as HTML and in plain words, the same on both |

## What it may do
`look` (the list, or one conversation), `fold` (what one line of it stands for), `away`, `past`, `say`, `file`, `answer`, `decline`, `stop`, `now`, `pic`, `view`, `bytes`, `page`, `run`, `doing`, `limits`, `push`, `off`:
nothing else. It has no screen here as another Mac has (docs/DEVICES.md), so there is no page or path
it can reach, and no command but those an agent suggested (below). A conversation must be one the side panel lists; a picture is asked for by its place in one.
Keys, passwords and payment cards are only said: the Mac asks for them, and the phone can say Not now.
A password, key or code typed on a question isn't shown once it's answered: `safe` on the message says what is, "Answered" (`src/typed-secret.js`, the Mac's too).
“Always allow” is only on the Mac.

## What it's sent
How much of each AI's plan is used (`limits`: for each AI its two windows, `ui/pages/limits.js`, the Mac's Settings too) comes with `look` and as an event
when it changed; opening the Mac's name asks for it anew. Nothing else of the account: no plan, no credits. A guest isn't sent it (`src/guests.js`).

After `look`, an event `home` or `talk` whenever that changed. Of a conversation, only from the first item
that did (`keep`: how many it has already). `clock` is the Mac's, as a phone's may differ.

A turn is one item (`fold`: its line, "Working" with `on`, or "Worked 4 minutes, with Design") and its answer, or at work its newest words
(`now`; `keeps`: the next ones don't take their place, `did`: something was done after them) (`foldedOf` in `src/phone.js`; the words are
`ui/pages/turns.js`, the Mac's too). What it stands for comes when it's opened (`fold`), as steps: `{ x: what it said, in: what it did then }`,
and again when `v` says there's more in it.

The history of Needs you (`src/needs-past.js`) comes when it's asked for: `past` `{ before, n }`, as `needs-past` does for the
Mac's page. The list's own `past` is the last card that ended: another one, and there's more to ask for.

While an answer is written, `say` brings its words, about four times a second: `k` the item it will be, `text` what's new
and `from` how many letters came before (`src/words-out.js`; a guest gets the same, `src/guests.js`). What's lost on the way
is never missing for long: the answer comes as an item. Which of it shows, a whole paragraph at a time, is `ui/pages/words.js`, the same as on the Mac.
A Mac with an older Pylon sends no `say`, and an answer stands there at once.

A message has a number of its own (`mid`). One cut off half way is sent again with it, and taken once.

## Looking at what an agent shows
`src/phone-view.js`, view only. Asked for by where it is in the conversation (its step and number), never by a
path. A design comes an artboard at a time and a PDF a page at a time, as pictures drawn on the Mac. An artboard that
moves (`playing`) also comes as its page, which plays over the picture in `relay/phone/board.html`: no scripts, no
network, no way back to the app. A note comes as
HTML made of its Markdown alone, its pictures and files each asked for by its line there (`in`, docs/NOTES.md); a sheet as the text its cells show, 400 rows at a time. Any other file comes
in pieces (`bytes`) and the phone opens it itself. A link to an artboard works if it's in that message's words.

A sound plays in the conversation (`ui/pages/sounds.js`, the Mac's too): `sound` gives its length and shape (60
loudness values, worked out once by `src/sound-shape.js`), then, at the first tap, a small AAC copy in pieces. iOS
lets a page make sound only from a tap, so the tap plays a silent moment and the sound follows on the same element.
A phone whose Mac doesn't know `sound` yet gets files without `aud`, and shows them as files.

## What's running
The row under a conversation at work says what goes on (`nowOf` in `ui/pages/steps.js`, the Mac's too): a command, helpers
(subagents), thinking or writing, or, when the turn is over, the commands the agent left in the background (`left` in
`src/claude.js`; Claude Code tells which), with a ring for a dot. Tapped, `doing` gives everything that runs, the last three
lines each printed, and the last three steps; with `one` (a key of that list) all of it, and the command. It's asked again
every two seconds while it's open. Only commands left in the background have output while they run: `leftOut` in `src/run-main.js`
reads Claude Code's own file of it, never through a link. A Mac with an older Pylon sends no `look`, and the row can't be tapped.

## Running a command an agent suggested
A ```sh block in an agent's words is a card with Run, here as on the Mac (`shells` in `ui/pages/steps.js`: which blocks,
and what they run). The phone never says the words of a command: it says which card (`at`: the step, `n`: the block) and
what was on it (`h`, `markOf` in `src/phone.js`: the command and how it stands). If that's another by now, nothing is run
and the new card comes; so one tap runs it once. All of the command is shown. One with characters that don't show, or that a
terminal takes for keys, gets no card.

It runs in the conversation's own terminal (`runInTaskTerm` in `src/terminal-main.js`), goes on when the phone is gone, and its
result goes to the agent as on the Mac. `runs`, beside the conversation, says how each card stands, with its last five
lines, about once a second; `does: 'out'` gets all of it (the last 60,000 characters; kept for the last six commands).
Stop is Ctrl+C; after five seconds it may be forced (`runStop`).

What is typed at a question for a password, token or code is left out of all of this, also when the terminal shows it.
Before a command goes in, the shell itself must be in front there, at its prompt (`atPrompt`); half-typed words are dropped.

Whether it waits for the person is worked out while it's silent (`asks` in `src/suggested.js`), from its last line and its
terminal's settings: typing doesn't show = a password, only on the Mac; [y/N] or (yes/no) at the end = No and Yes, sent only
while it asks just that; anything else = “Answer on” the Mac. The agent's row moves to Needs you, and a notification says so.

## The website an agent is on
`src/phone-page.js`. Pictures of the page its agent used last in this turn, one whenever the phone asks; none
while Pylon fills in a password there, or while it's open by hand on the Mac. The phone can use it only while a
guide waits for the user (`pyl web <conn> guide`): taps, scrolling, words in a field, a choice from a list.
Secrets, and fields in another site's frame, are refused, checked again before anything is typed (a sign-in's password: below);
so are files, which the Mac's own window would ask for. Done under the page ends it as Done on its card does, Not now as Not now.

While a sign-in waits and its page asks for a one-time code, the card on the phone asks for it (`code`): the iPhone
offers the one that just came in Messages. It goes straight into the page's box; the agent never gets it, and it's
kept nowhere.

### Signing in to a website
The sign-in's card opens its page, live: `phone/live.js` on the phone, `src/site-far.js` at the home, as for another Mac.
The page is as wide as the phone, unless someone is at the Mac with that page on screen (`shown`). In, it says so and
closes by itself (`in`, `siteOver`), and the agent goes on.
- "Sign in" fills in what the vault has and presses the site's button, "Continue with Google" presses that one
  (`mine.signIn`, `mine.google` in src/signin-main.js): nothing moves on the Mac's screen. Still asked for the password after 8 s,
  the phone says so; "I'm signed in" is there when Pylon can't tell.
- A password may be typed, in the phone's own box. It goes over the sealed link into the page's box, only while that sign-in
  waits and only into a box that hides it (`pw`, `asPw` in src/phone-page.js; both sides must say it's a password). Kept
  nowhere: not on the phone, in no log, not in the page's noted requests (`private`), and no agent reads the page meanwhile.
  Refused: a new password, a key, a card or its code, a guide's page. A guest's phone has none of this.
- What's typed goes into the box that was tapped and no other (`HOLD`, `HELD`): with that one gone, or another page there,
  the phone's box shuts.
- A password shown on the page (its "Show" button, also one held down, a plain box put in its place, one in a frame or a
  shadow root): no pictures of it go to the phone until it's hidden (`WATCH`, `shows`). Not told: a closed shadow root, and
  words a page draws outside a box. A frame that hangs counts, after 5 s, as it last answered.
- What the page asks meanwhile (alert, confirm) is asked on the phone, never on the Mac's screen; on the Mac once the phone has
  left the page. An alert while "Sign in" is at work: the phone says it, and it goes on.

A page that asks for a code isn't signed in yet, whatever its address (`asksCode`): the sign-in goes on waiting.

## Talking to Pylon

`phone/voice.js` is the phone's side of a call (docs/VOICE.md): the sound goes straight between the phone and ChatGPT,
the Mac makes the call and does what's asked (`phoneVoice`, `PHONE_ACTS` in src/voice-main.js). On Home it's Pylon they talk to;
from a conversation, that agent. One call at a time, the newest; it ends when Pylon leaves the phone's screen or nobody
speaks for two minutes. Started in the tap itself: an iPhone lets sound begin only then. The screen is kept on
meanwhile (wake lock: iOS 18.4 or later from the home screen). Once the sound is through, the phone
plays a short sound (two rising notes, made in `phone/voice.js`) when it listens, once the phone's sound runs evenly (an
iPhone sets its speaker up anew as the call's sound comes on, and chops what plays then); `pyl pylon log --grep voice` has how
long that took. The voice never approves or signs in. The card of a call says whom it's with; another agent's question or approval shows under it.
ChatGPT not connected on the Mac: no Talk on the phone, until it is (`voice.V.can`; docs/VOICE.md, Before a call). It's connected on the Mac.

## Notifications
`src/push.js` sends them from this Mac straight to the phone maker's push service, sealed for that phone (RFC
8291) and signed with this Pylon's own key (kept with the devices). `relay/phone/sw.js` shows them. The title says
who and what they want, the text what it's about: the first words of an answer, a question with its choices
(`src/notice.js`). Any word for a password, a code or a key, in some twenty languages, or anything that looks like one or
like a command, and none of it is shown; one in plain words ("The new one is tulip") can still get by. Why it couldn't
finish is said in Pylon's own words only. Several at
the same moment go as one, which opens the list. One goes when nobody has touched a Mac for a minute and no
phone is in use: a task that needs the user, or one they asked for that finished (`pingNow` in `src/notify-main.js`).

## Connecting
The QR code is `<relay>/phone/#<room>.<secret>.<until>.<name>`: a link as Macs use (docs/SHARING.md), for ten
minutes and once. An iPhone keeps nothing from Safari for an icon on the home screen but the icon's address,
so Safari's page only says how to add it, with that address in a manifest made on the phone. The app opened
from the icon connects. If that got lost, the code under the QR code does it, with a yes on the Mac.

What's after the # never reaches the relay, and what's said is sealed between the two. But the app itself
comes from the relay: whoever could change its files there could change what the phone runs.

## Coming back
An iPhone stops the page in its sleep, and may wake it before the network works, over connections that died without a
word, or without saying that it's back. So `wake` in `phone/app.js` runs when the page shows, when the network is said to be
back, and when its own clock stood still; it cuts off what's open, tries at once and often again (`Room.soon` in
`src/link.js`), and a request to the relay that gets no answer in 4 seconds is given up, the next after twice as long. When only the network changed and it's still connected, it asks first, so calls under way aren't lost. What it says of the
network is as it is at that moment. If the relay still isn't reached after 20 seconds though it answers a plain request, the page
loads itself again: not while something would be lost (`inUse`), and at most every five minutes.

## While the Mac is off
The list and the 30 conversations opened last stay on the phone (`phone/kept.js`), 60 items of each, text only: a browser gives a
page little room, and it's the latest that's read on the way. No cards, no sign-ins, nothing typed on a card. `S.stale` says that
what's shown is this; the Mac's own takes its place when it comes. Gone with Disconnect, on either side: done on the Mac while the
phone was off, the phone hears it when it's opened (`mail.over`). One that left the list goes with the next list.

Messages and answers wait (`S.out`, a row with `box`, `why`, `no`; taken back with `data-takeback`). A yes or a command doesn't.

## Its own updates
An iPhone keeps a web app open for days. The relay says which app it has (`/phone/version`, made from the files there,
and written into `index.html`). When the person comes back to Pylon and it's another one, the page loads itself again,
into the same conversation, once for each new one. Not while something would be lost or cut off (`inUse` in
`phone/app.js`): writing, talking, sending, a file added, a card half answered, something open over the conversation.
One that has waited ten minutes shows as an Update button on the list of agents, and only there.

## A project
The list has a workspace's projects first, each with its agents under it. Tapped, its page: Versions, Jobs (one
opened is a sheet with its messages), Resources, Agents (`project` in src/phone.js; docs/PROJECTS.md). A file comes over a piece at a time, then opens on the phone.

## What's pinned
Its rows stand where they do in the left panel, above the agents of their workspace or project (`pins` in `homeOf`). Tapped, one opens
over the list, as what an agent shows does; the calendar shows today. It's asked for by its pin (`pin` with `view`, `bytes`, `sound`), and
only what's pinned at that moment is given (`pinSeen` in src/phone-main.js). A folder can't be opened here yet, so it isn't listed.

## Changing it
Build (`node scripts/build-phone.js <folder with the modules>`), commit `relay/phone/app.js` with it, and put
`relay/phone` on the relay (docs/SHARING.md). A phone may run a newer or older app than the Mac's Pylon: add
to what's said, don't change it.
