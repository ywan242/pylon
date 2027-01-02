# One phone, several Pylons

A phone is connected with a Mac (docs/PHONE.md). When the user has a Pylon in the cloud too (docs/CLOUD-PYLON.md), the phone gets that one by
itself from the Mac and can switch between them from the name at the top. Each connection is its own: with the Mac asleep or off, the phone
goes on with the cloud. A phone with one Pylon is as it always was.

| File | What's in it |
|---|---|
| src/phone-pylons.js | both Pylons' sides: what the Mac tells its phones, asks of the cloud, and how the cloud lets a phone in |
| phone/pylons.js | the phone's: which it has, which is shown, a short connection to one that isn't |
| scripts/check-phone-pylons.js | all of it with a relay, two Pylons and a phone played in it (`npm run check`) |

## How a phone gets the second one

1. The phone asks its Mac `pylons`. The Mac names its Pylons in the cloud that are connected with it: number, name, and which thing it is at Pylon's cloud (`cloud`).
2. For one it doesn't have, the phone asks `pylon-join { id }`. The Mac asks that Pylon, over their own sealed connection, `phone-let { of, name, push, are, mac }`.
   `of` is the phone's number on the Mac, `are` all the phones it has now, `mac` who it is there, over connecting anew.
3. That Pylon makes a link as a QR code's (src/link.js, `LinkOffer`): 32 random bytes, good once, for two minutes, and whoever uses it is a phone, whatever it
   says it is. The link goes back through the Mac to the phone, sealed both times.
4. The phone joins with it, directly with that Pylon. Nobody is asked: the user let this phone use the Mac, and the Mac may use all of that Pylon.

It happens when the phone is connected with the Mac and in front. Nothing is pushed to a phone that doesn't ask.

## Keys

- The phone and the cloud Pylon make their own pair at the join, and the connection's key comes from that exchange and the link's secret. The Mac passes the
  secret on, but not that key: what it carried doesn't open what the two say later. (A Mac that was taken over could stand in the middle at the join. It can
  already do anything in that Pylon.)
- On the phone each key is in the page's own storage, as the first always was. `pylon` is still the Mac's alone; the others are in `pylon-more`.
- The Mac's key for notifications (`push`, src/push.js) goes along to the cloud Pylon. A phone's page can have one subscription, and that belongs to one
  key: with two keys only one Pylon could reach it. The key signs notifications and opens nothing. It's kept with that phone's entry there.
- A phone has no key to the backups, and none of the account's. What it does there it asks of the Mac.

## What the relay sees

- One more place where two devices meet, and the sizes and times of what passes. Not that the two places belong to one phone by anything that's
  said, but the same address asks for both, so it can guess.
- During a join, a place that lives for two minutes. Never a link, a name, a key or which Pylon is in the cloud.
- The phone's page may only talk to the relay it came from. A Pylon that uses another relay isn't offered.

## Disconnecting

| Where | What goes |
|---|---|
| On the phone, "Disconnect this phone" | every Pylon. Those that answer are told. For one that doesn't, a sealed word waits in its place on the relay (src/mailbox.js) and it's done when that Pylon is back. If neither can be said, nothing is disconnected and the phone says so. |
| On the Mac, Settings, Devices | the Mac, and the phone's entries in the cloud that came from it: a lost phone is out everywhere with one click |
| On the cloud Pylon, Settings, Devices | that one only. It remembers that it refused this phone, so the Mac can't bring it back by itself. A new QR code does. |

- The Mac tells the cloud Pylon which of its phones there are (`phones-are`), not which one left. It's said at each disconnect, whenever it finds that Pylon again,
  and once an hour. So one that was off or paused, or came back from an old backup, puts it right by itself. A Mac whose list can't be opened says nothing.
- Each word about its phones is numbered, and each one, also a `phone-let`, says all there are. So the newest is always the whole truth, and an older one that
  comes after it is no news. That Pylon answers `older` then, and the Mac says it once more.
- The Mac disconnected from the cloud Pylon and connected with it anew is another entry there, and the cloud Pylon has another number on the Mac. By `mac` (32 random
  letters of the Mac's own) the phones it brought are its own again, and by `cloud` the phone sees that it has this one already.
- A Mac copied to another (or brought back from a backup of itself) has the same `mac`. The entry it had before gives its phones up only when nothing was heard from it
  since the new one was added: two that both go on each keep their own.
- Removed in the cloud while a phone is disconnected, and brought back: the Mac says its phones as soon as it's connected again.
- The Mac itself disconnected from the cloud Pylon: its phones stay there, as with a phone that scanned a code. They're in the list. For a lost Mac, Settings,
  Devices of the cloud Pylon names the phones it brought and can disconnect them with it.
- A phone the cloud Pylon hasn't heard is out yet is named under that Pylon in the Mac's Settings, Devices, until it has. The word also waits in that Pylon's
  place on the relay, so it's read before any phone is let in, with the Mac off too.
- A cloud Pylon from before this can't read such a word. The phone leaves one only where that Pylon said it can (`offs` in `look`).
- Whatever goes, goes on the phone with what was kept of it. A Pylon that's removed in the cloud leaves the phone's list and comes back with it.

## When a Pylon no longer knows the phone

Brought back from a backup made before the phone joined, it has no entry for it, and nobody answers there. The phone asks `pylon-join` again with the place it has (`room`).
That Pylon says `known`, or gives a new link, and the new entry takes the old one's place.

## Notifications

Both Pylons send to the same subscription. Each says which it is (`py`, the first letters of the connection's place), sealed as the rest is. A tap opens that Pylon, then
the conversation; one without `py`, from before this, is the Mac's. With no Mac on the phone any more, it says `own` in `look` and that Pylon's own key signs. What's read in one clears only its own notifications, and the number on the icon is both added up.

## Kept for reading offline

Each Pylon has its own databases on the phone: the list and conversations (`kept.js`), messages that wait, and drafts. What was written for one only ever goes to that one,
also when the other is shown by then. Never keys to anything else, sign-ins, cards, or what was typed on one.

## Old and new

| Phone's page | Mac | Cloud Pylon | |
|---|---|---|---|
| old | new | any | never asks: one Pylon, as today |
| new | old | any | `pylons` is unknown there: one Pylon, as today |
| new | new | old | `phone-let` is unknown there: not offered until it's updated |
| old again, after new | new | new | reads only `pylon`, so it shows the Mac; the cloud's waits untouched |

## The cloud's own pages

Ordering, the page of a Pylon in the cloud, the bills and bringing one back (the design's 1.9, 1.13 and 3.4) are asked of the **Mac**, also with the cloud Pylon on screen: it has
the account and the keys. Mac off: "Opens when … is on".

- The Mac makes each page as rows and words (`src/phone-cloud.js`), from what its own screens show (`ui/pages/cloud-words.js`), so both say the same. The phone only draws
  them (`phone/cloud.js`). Words about "this Mac" name it.
- `cloud {at, id}` opens a page (or none) and gives the sheet's rows too; `cloud-do` is a press. What changes comes by itself, as the event `cloud`, only to a phone that has asked and
  only when it's different.
- A press is one of a list (`mayPage`, `mayMine`), rebuilt from its known parts. Not on it: removing without any backup, a typed paper key, opening an address.
- A card, the bank, the limit's yes and signing in to the account open in the Mac's browser; the phone says so. An AI's sign-in begun on the phone opens on the phone
  (`far`): the Mac doesn't open it too, and gives its page and code to no phone when it was begun on the Mac.
- The paper key is only in the answer to its own button. The phone shows it while it's looked at, and keeps it nowhere.
- Nothing of these pages is kept on the phone. Without the three services, or signed out, none of it shows and an open page closes.

## Who may ask

- `pylons` and `pylon-join`: a phone connected with this Mac. Not a guest, and not another Mac.
- `phone-let` and `phones-are`: another Mac of the user's that may use this whole Pylon, and only on a Pylon that runs in the cloud. A Mac can only change entries it
  made itself (`by`).
- At most five joins a minute and ten phones for each Mac.
