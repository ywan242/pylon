# The Pylon account and its cloud

Three services beside Pylon: Identity (whose account it is, and its Pylons), Payment (its card, bills and limits) and Cloud (websites,
servers, storage, databases rented for it, each for a monthly fee). Their addresses are the setting `services` (`services.identity`, `.payment`, `.cloud`; https, or
this Mac), empty in the code: an agent on Pylon's project sets one with `pyl pylon service identity <address>`, and the user says yes to it.

- No Identity: nothing of this shows, and the pages get `on: false`.
- Identity alone: the account shows, signs in, renews and signs out. No pass is asked for a service that isn't set.
- All three: `pyl cloud` too, with its help, its cards and its line for agents.

| File | What's in it |
|---|---|
| src/account.js | the key, signing in and out, passes, signed calls |
| src/cloud.js | what's asked of Payment and Cloud: order numbers, asking again, who pays, uploads |
| src/cloud-open.js | tickets, and what they open: storage, a database |
| src/cloud-server.js | and a server: its commands, sealed to it |
| src/cloud-seal.js | sealing, and checking what's signed |
| src/cloud-cmd.js | `pyl cloud`: its help and its commands |
| src/cloud-backup-cmd.js | and its backups: making one, putting one back, beginning a new thing with one |
| src/cloud-words.js | how fees, tiers, bills and events are said: nothing is asked of anyone there |
| src/cloud-asks.js | what the user is needed for: signing in, a card, a higher limit, a move to another tier |
| src/cloud-events.js | what happens to a thing, told to the agent that ordered it |
| src/cloud-pylon.js | the user's own Pylon in the cloud (docs/CLOUD-PYLON.md) |
| src/cloud-mine.js | everything the account has there, for "Cloud" in Settings; its words are in ui/pages/cloud-say.js, its page is ui/pages/cloud-mine.js |
| src/cloud-project.js | a project of theirs online (docs/CLOUD-PROJECT.md) |
| src/begun.js | whom an agent's commands were begun for |
| src/account-card.js | the card in an agent's conversation while a command waits for the user |
| src/account-main.js | all of it put together, with Electron's parts; what the pages ask |

## Secrets

- This Pylon's key and the renewal token are in account.sealed, sealed as the vault is (key-place.js). A file that can't be opened is never
  written over: the next sign-in puts it aside (account.sealed.shut-…) and begins a new one. The key outlives a sign-out, so signing in again adds no second Pylon.
- Passes (5 minutes, one service each) and tickets (an hour at most) are only in memory. Every request is signed with the key (DPoP),
  so a copied one opens nothing elsewhere. The first one, at signing in, is for Identity itself. The renewal token goes only to the address that gave it.
- The seller's calls (`/seller…` at each service, only to look) take a pass of another kind (`scope=seller`), kept apart from the ordinary one. Only an app
  made in this Pylon gets answers from them (`ctx.seller`, docs/APPS.md): no agent's command does by itself, and no app sees the pass.
  Once somebody else has had an agent at work here, such an app needs the user's yes, and another when its files changed (src/app-seller.js).
- An agent gets none of them, nor the address of a page that's only for a person: it says that the page is open in the browser.

## Signing in

On Identity's page in the user's own browser (it answers at 127.0.0.1, at a port open only meanwhile; that page says “You’re signed in” only once Pylon is, else why not), or with an address typed in Pylon
and the code mailed to it. That mail has a link too: its page opens `pylon://signed-in?word=…`, and the Pylon that asked hands the word in
instead of the code; another one says it isn't for it.
A code has 6 digits, or 12 after ten wrong ones for its address in a day; nobody tells Pylon which. So 12 digits, or 6 pasted, go at once, and 6 typed
after a pause of 1.5 s or with Enter.

For a page: `account-state`, and the event `account` says look again. It gives
`{ on, browser, signedIn, who: { name, address, way }, step, fault, word, address, say, triesLeft, resendAt, knownBy, link, just }`.

- `on`: false: show nothing. `browser`: false on another Mac's screen: only the address and its code work there.
- `step`: `''`; `browser` (waiting for them there; `google`: on Google's page, else on Identity's, with every way); `checking`; `code` (to type; `address` is where it went); `new` (the address is theirs, and
  `account-new` goes on without a new code. `knownBy` has `google`: an account that opens with Google has that address, so they say which they want: that one
  (`account-google`, which adds the address, so that its code opens that account too) or a new one. `knownBy` empty, with `word: 'offline'`: no answer came, and the same again goes on).
- `say`: the service's own sentence for this step (a wrong code; "If … may sign in, we sent it a code": Identity says the same to everyone, so Pylon can't tell who may). `fault`: how the last try ended, in words. `resendAt`: from when a new code can be asked for (ms).
- `word`: the fixed word of the last refusal (`wrong_code`, `wrong_link`, `too_soon`, `too_many`, `bad_address`, `offline`, `not_open` (not open to everyone yet), `refused`, `late`, `over`…), else `''`.
  `code_over` at step `code`: the old code no longer worked and a new one went out by itself. `link_only`: after ten wrong codes
  in a day only the email's link works.
- `just`: on the day they signed in here, until Pylon reopens: `new` (an account was made: Pylon asked for it, or Identity's answer at /token has `account_made: true`),
  `added` (Google's account opened, and the address proven just before was added to it), `again`; else `''`.
- `link`: the email's link was opened and no answer came: `account-code` without a value tries it again.
- After a failed `account-ask` `address` stays, with step `''`. `who.way`: `google` or `email`; `''` until `account-more` has learned it.
- `account-more`: `{ ways: [{ kind: 'google' | 'email', address }], macs: [{ id, name, last, this }] }` (`last`: ms or `''`), or `{ fault }`.
  `account-remove {value: id}` gives the same afterwards; this Mac's own id signs out here.
- Agents get name and address from the account (`pyl email`), and from "Continue with Google" when there's none. An inbox's sign-in begins with the account's address only when they signed in to it with Google.
- To do, each giving the view after it: `account-google`, `account-ask {value: address}`, `account-again`, `account-code {value}`,
  `account-new`, `account-cancel`, `account-out`. Another way in is added, and the account closed, on Identity's own page (`/account`); nothing in Settings leads there: few need it, and the user didn't know what the row was for.
- The right code or link signs them in, always: an address without an account gets one in the same go, still at `checking`. Only an address that an account
  has from Google asks first (`new`, above), so nobody gets a second account by mistake. Another address is added to an account on Identity's page, once signed in.
- `account-out` has `listed: true` when Identity didn't answer: signed out here, but still on the account's list. It's waited for 6 seconds.

## What needs the user

- Signing in, a card on the account and a higher limit put a card in the agent's conversation, one for each: it stands at Needs you and the command waits.
  The card's button opens the page anew, a fresh one each time. When this Mac was touched in the last 5 minutes the page opens at once too.
- Done in any way (on the page, in Settings, on another Mac), the card goes and the command carries on: the order is sent again.
- The command gone meanwhile (a time limit): the card stays, nothing is ordered behind it, and once it's done the agent hears to run it again.
- "Not now" ends a sign-in that the card began, never one the user began in Settings.
- "Not now": code 2. No answer in time: code 6. A command outside a conversation has no card: the page only opens.

## Monthly fees

- Each thing has a tier, with a fee a month (some are free). Use moves it up by itself when its kind does that; a server changes only when it's ordered. No balance, no adding money. The word is "tier", never "plan".
- The bank may want the user to confirm a new thing's payment (`confirm`): a card that opens the page. It's there but unpaid until then, runs by itself once it's done, and is removed after an hour.
- What an order costs is Cloud's and Payment's to work out: Pylon says what they answered (`paidNow`, `bills`) and adds nothing up.

## In Settings

"Cloud", under You: each thing with its health and fee, the next bill, the card, earlier bills and the limit. Nothing of it shows without all three services and a sign-in.

- `account-cloud` gives what's known (an agent may look), `account-cloud-do` does what the page's buttons say (no agent: the card and the limit are a person's). The event `cloud-mine`: look again. Both are refused in a guest's turn, by their name.
- Cloud is asked at the start, on its events, once an hour, and when a page asks and the last look is over 10 seconds old. Payment only once something was bought (cloud-mine.json says by whom): its first call makes an account there, which sets the day of the bills.
- Nothing is added up here: the sums are Payment's. Only what a thing needs of the limit is (`over`), by Payment's own rules: a Pylon whose limit no person set shares one with the others, and its own lowered one counts beside it.
- A lower limit holds at once. A higher one, and the card, are Payment's pages in the browser; until that's done it's looked at every 4 seconds, for the half hour such a page is good.
- No answer: what was known stays, with its time.
- The dot on the gear: a bill that isn't paid, or a payment the bank wants confirmed.
- Which page a thing opens is said in account-main.js (`opens`, `back`, `order`). A thing without one has no arrow.
- `scripts/check-cloud-mine.js` plays Cloud and Payment for each moment.

## Events

- Cloud is asked for news only while signed in, and only when an agent of this Pylon ordered something or the account has a Pylon in the cloud: one call that waits there until there's some (25 s).
- cloud-events.json has, for each account, the last event heard, which conversation ordered what, and the moves still waiting for the user. So each is told once, to one agent, and a card is back after Pylon reopens.
- The one to hear it is the agent that ordered. Archived: the agent above it or the one that made it, else Assistant, else another agent (`hears` in hooks-main.js), told whose it was. A card standing in a conversation that's archived goes to that one within a minute. With no agent at all it's kept (`left`) until there is one.
- An order's first news can come before the order's own answer: kept (`early`) until it's known whose it is.
- An agent at rest is woken with it, in the user's name even when its last turn was a guest's (`forWho: null`). In a guest's turn it waits for a turn of the user's.
- A move to a higher tier that can't happen (no card, limit reached, bill not paid) is a card too. It goes once Cloud says that the thing moved or no longer needs it, at Not now, and at signing out.
- Away for so long that Cloud no longer has the events: a stopped move is told from how things are now, the rest isn't. The new number is saved only after that look worked.

## Guests

The account is the user's money and data. In a guest's turn (`turnOf`; also a job handed on for them, and a hook made in such a turn: `whose`)
every `pyl cloud` is refused, looking too (code 77), and so is what the pages ask about the account (`pyl web pylon`).
A script that a guest's turn left running stays the guest's, whoever writes next: the key pyl sends is one for each person (begun.js).
An agent's program that began for a guest and goes on in the user's turn is refused too: which of its commands are whose can't be told.

## Asking for things

- Every change has an order number. A new thing's is kept in cloud-orders.json until its answer is there: the same order after a lost answer sends the same number, so nothing is rented twice. Other changes get a new number with each command: an old one would get its old answer and change nothing.
- Done, but no answer to how it is now: the agent hears that it was done (code 0), and to look later.
- The first order makes Cloud ask who pays: Payment signs a note, by itself, and only Payment at the address in the setting.
- A ticket is to read first. Only when the thing says it takes one to write (it has done nothing then) Pylon gets that.
- What goes to a server is sealed to a key it signed, and its answer to a secret that went with the question: Cloud, which passes both on, reads neither. A server signs its answers, for this very question; any other answer is thrown away.
- It makes a new key to seal to each day. Sealed to one that's gone it did nothing and says so with the new one (`seal_changed`): once more, to that.
- Its own key never changes. cloud-servers.json keeps its number (the first one seen counts); another one for the same server: nothing is sent, the user gets a notice and the agent is told to say so.
- A backup or a restore is over when Cloud's event says so. Its command's answer has it, so the agent isn't told it as news too; only when it went wrong with no command waiting.
- What can't be taken back waits for the user's click (cloud-asks.js, sure): deleting a backup of a Pylon, of what was there before a restore, or the last of what was removed. A restore doesn't: Cloud keeps what was there before each one until its own date.
- A card about a thing that's gone ends without a word (about): nobody confirmed or settled anything.
- No answer with a ticket from before: a new one is asked for. Cloud may say that it's paused, or where it is now. At the same address nothing is sent twice, as it may have got there.
- A website's files are packed without names that begin with a dot (.env, .git), node_modules and links.
- A test copy never opens the browser: `require('./account-main').opened` has the addresses.
