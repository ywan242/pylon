# Setting up a connection

Adding one starts a connection task that sets it up (`setUp`, src/connections-main.js). A task that needs a connection
doesn't set it up itself: `pyl connect <address or connection> --for "…" --why "<to …>"` starts one, and the
result comes back to it as a message, so it goes on. `pyl add` only saves one. The two have instructions of
their own: `SETUP_SYSTEM` for a connection task (signing in, keys, APIs, pages that get in the way), and
`TASK_SYSTEM` for every other (one line about `pyl connect`). Keep `SETUP_SYSTEM` short and true of any
service: what holds for one goes in its memo, how a command works in `pyl help`. The connection keeps who is at it and how
far it is (`c.setup`, src/settingup.js), and its page, the Connections list and the left panel show that.

- A website's sign-in page is there a few seconds after "+", before the agent has started (`signInAtOnce`,
  src/connections-main.js; `signInFirst`, src/pylon.js), also from a front page, by its "Log in" link. The conversation comes up
  with the page beside it if the user is still on the new connection's page; the agent's first command joins the wait. Not for one
  an agent asked for: it may need no sign-in, or a new account, so the agent that sets it up reads the page first.
- An API added without its key: its key is made on the service's website, so that one's sign-in page comes at once
  too (`keySiteAtOnce`, src/connections-main.js; src/key-site.js): the website connection there is, or a new one, when the front page
  at the API's own domain has a "Log in" link. The agent does it instead when a key in the vault may fit, the site has
  several accounts, or the address doesn't say whose it is (then it asks the user for the website's address).
- A connection task signs in and makes a key with full access, nothing more: what's done there (creating,
  deploying, checking a page) stays with the task that asked, and the connection task hands it back.
- `--for` reaches it whole. `--name` is what the user sees: the conversation's title, its row (one for all the addresses
  that job adds) and its cards. Without one, the start of `--for`, then a small model's name for it; never the address.
- An AWS key goes to another AWS service without a card (`signsOnly`, src/vault-keep.js): only signatures leave this Mac.
- Asked again for the same connection, it's told only what's needed now, not the earlier requests.
- Whoever sets it up reports with `pyl setup <conn> now | done --works … --untested … | problem "<why>" --short "<two or three words>"`
  (the short words stand on the Connections page).
- A row of one line under Connections in the left panel while it goes on, its last word what it waits for:
  Setting up, Sign in, Answer, Open, Retry (it stopped; a click goes on with it), Ready. Ready goes by itself after
  ten seconds in view. × puts one that waits away, until it asks again or stops again. On the
  Connections page these stand first, under Being set up; one that stopped goes back among the rest, with
  Retry, once it's opened or put away.
- A service whose API works isn't under Needs you because its website is signed out: its row says Ready, and
  "Website signed out" small beside it.
- A setup that ends ready, with nothing failed, signed out or left over, archives its conversation.
  "Ask for more" on the page (or a reply in it) brings it back and goes on with it.
- A turn that ends without a report leaves it "not finished", with Carry on.
- What it needs from the user shows where it was asked for, too (src/setup-asks.js): a card in that conversation, its page
  beside it, and one row there saying how far it is (a step `{ kind: 'setup', task, name, at }`, kept; `setups` in the view says
  how each stands). Answered in either place, it's gone from both. Each of its cards says whose it is: "For Builder, to move the
  shop", from `--why`. An agent that asks for a connection another one has asked for joins it: its conversation shows the same,
  it's told at the end too, and the line goes on naming the first. One the user began with "+" keeps its cards to itself.
- The key of a connection goes to the same service's next address without a card only when the one asking may use that
  connection itself (`mayTake`, src/pylon.js), in a job of the user's: not for a guest, nor an agent it's turned off for.

## Signing in and signing up: on the page in Pylon

The user signs in, or makes the account, on the site's own page beside the conversation (`waitForSignIn`,
src/pylon.js; the card: `signInCard`, src/signin-main.js). The panel opens at it, and the agent's command goes on by itself
once they're in. A setup makes the account itself when its job
says there is none yet or asks for a new one (SETUP_SYSTEM; `pyl email signup --as` for an address the job named); when nothing says so, they
sign in or sign up on that page. An agent takes its own card back with `needs-sign-in --stop` (`takeBack`, src/pylon.js). The card says what to do on that page, and a click on it opens the page;
with a password in the vault, its Sign in fills it in and sends it (`fillAndSend`, src/sites-main.js).
Sign-ins are shared by all pages, so after signing in to Google once, a site's "Continue with Google" is a click.

- Google takes Pylon because it's told what Pylon is: requests to its sign-in say Electron, those to other sites
  plain Chrome (src/says-who.js). Nothing pretends to be something else to Google; when it was plain Chrome, it refused.
- No address says "sign-in page", "signed out" or "signed in" (src/signed-out.js): /auth is a part of an app at one site and a
  sign-in at the next. An agent gets the page as it is, reads it, and judges. Only when it can't go on without the user does it
  say so: `pyl web <conn> needs-sign-in` puts up the card and waits. What's evidence comes with the page's answer in a line (it
  asks for a password, or on a page just opened who it is (`asksName`), or its calls were answered 401 or 403), and never stops it.
- In, the same way: at each new page that stays a moment, the agent that waits is asked (`makeJudge`), by the page's title and address
  without what's theirs (`told`, src/chrome.js), never what's on it. Its command ends with that page (`lookTold`), and it runs
  `pyl web <conn> signed-in`, or the same command again to wait on. Not asked: the page they began at, one with a box for a
  password or a code, or while a window it opened is there (`stepOf`). Its yes counts only while they're still at the page it was told of.
- After some ten seconds with no such box the card has "I'm signed in" too; the user is believed unless a box is there.
- With no agent to judge (a script, a watch), only evidence counts: a call that was refused is answered again, or the page that
  asked for a password opens at its own address without (`inAgain`; one not seen asking for it, or where they stand themselves, must have
  a way to sign out too; an error page says nothing). No box alone is no sign: "Check your phone" has none. Looked at once at each page they come to, never while they're at a
  box: a look can have the site send another code. Else "I'm signed in" ends it. A connection just added waits for its agent. Can't tell isn't signed out: it goes on, and the next agent that looks at the page says.
- A page out of sight (src/out-of-sight.js) opens no sign-in page, window or dialog, and saves no file.
- The page is the user's meanwhile, with any window it opened (`private`, src/tabs.js): every tool of an agent's is
  refused there (src/tools.js), and its requests are noted without what was sent, their answers never shown.
- A site known to refuse a browser an agent drives (`manual`): the same, with nothing of Pylon's in the page.
- "Needs you to sign in" comes by itself once a page has asked for a password for 1.5 s (`learnHome`), and goes when one shows them in.
- Passkeys: those in Pylon's vault work. For one kept elsewhere (iCloud, a phone, Chrome) the sign-in's card says so, never a box over the page.
  The debugger gives each page its help for them; a tab's or a window's very first page asks for it (page-preload.js, popup-preload.js).

The user's email is signed in to the same way, on the card an agent raises when it first needs the mail (`emailCard`,
src/mail-main.js; `pyl email confirm`, `pyl email mail`): Google's page opens beside that conversation, begins with the
address from “You” (below), and closes once they're in (`onPaper`, src/email.js). Another account than that one counts only when
the user signed in to it there. Stopped, closed or refused, the Google sign-ins that were there before come back.

Google connections of the user's own in the shared store share the email's sign-in. With one there, “You” says
"Stop using it" in place of "Sign out": Google stays signed in for them, and they're named under it (`others`). Once
the last one is removed and no email is chosen, Pylon signs Google out (`left`), as nothing would show that sign-in.
Other sites stay signed in; their next "Continue with Google" asks for Google again.

An address the agents manage (billing@shop.com) needs no one: the connection its mail arrives with says so in its connection.json
(`"mail": ["shop.com"]`) and has a function `mail` that lists and reads it. `pyl email confirm` runs that itself, only reading
(src/mail-box.js), and takes from it only what it would from the user's mail: the service's own new message since the sign-up
began, to that address, its code or link never shown. A list marks mail whose sender can't be trusted `"forged": true`. None named: the user's own address.
A sign-up under way is kept in the setting `signUps`, so it goes on when Pylon reopens: when it began, its address, its password's
place in the vault (`new-password` types the same one on the page to sign in after). An address that has an account already, by
the page or the service's email: nobody signs up twice; it's put to the user with `needs-sign-in`.

The mail of every address signed out of that way (`emailShut`) stays closed to agents, through any connection, also while
another email is in use: until that address is chosen again or Pylon signs Google out. The user's own Gmail connection
that was for the same address stays open (`emailOwn`). Whose mail a Gmail address is goes by number (/u/1), so Pylon
looks up who is signed in (`look`), and again when the sign-in changes; one it can't tell stays closed, and says so.
When the numbers change, the user's own Gmail opens by its address instead (`place`). A Gmail the user adds with "+"
themselves opens the account Google shows first, also one signed out of: they added it.
"Sign out of every website" ends a sign-in under way first, so nothing set aside for it comes back (`everyOut`).

### Your Google name

"Continue with Google" in “You” (src/google-id.js) tells Pylon the user's Google name and email address, and nothing more: scopes
`openid email profile`, in their own browser, with PKCE, state and nonce. No token is kept. Agents sign up for services with
both; the mail, Gmail, Calendar and websites have sign-ins of their own. The page gets one state for this and the mail's
sign-in (`googleView`, src/mail-main.js), and its "Sign out" ends both.

- The client in Google's console is of the kind iOS, Google's own for Mac apps: it has no secret. Its ID is `googleClient` in
  package.json. Google answers with a link of the client's own scheme, which the app's Info.plist has to name: scripts/make-app.sh
  puts it there, so a new ID needs the app made anew. Without it `ready` is false, and only the card signs in.
- A browser page that's closed tells nobody: it waits ten minutes, or until Cancel. A link without this sign-in's state changes nothing.
- "Your name" is filled only when it's empty, and emptied at sign-out while it's still the one Google gave.
- With the mail of another account signed in, sign-ups go by that one's address, as its codes can be read.
- A test copy's pretend Google: test-google-id.json in its data, `{ client, auth, token }`.

### Several accounts of one site

The first connection of a site is in the cookie store all pages share. One more at the same address is another account:
a store of its own (`partition`, src/connections.js), so signing in, out or removing one leaves the other as it is.
"Continue with Google" there asks for Google too: that store knows no Google account yet. What else goes with one
account only is in src/accounts.js: the saved password a card offers (the one that connection was signed in with last,
never the other's), and with "Use Chrome" always a window of its own, as the user's Chrome may be in the other account.
A page in the shared store is never taken for a connection that has its own.

Google's apps are many addresses with one sign-in, so a store there is an account, with several connections in it. With
two or more accounts connected, "+" has a line "Google account" (`choices`, src/accounts.js), and `pyl add web` and
`pyl connect` take `--account`: the connections' names, or another account, which signs in afresh. Without a choice it's
the one used most in this workspace, else the first; an agent gets only accounts it gets into by a connection it may use, and never the
store of the user's email for their mail. An account that has that app already isn't offered. Removing a connection
closes its own pages; the store is emptied with the last one in it (`removeConn`), and its name isn't used again before.

### A server

Pylon signs in to a server the moment it's added (`serverFirst`, `serverIn`, src/pylon.js; `sshConnect`, src/terminal-main.js): with its key
or its password from the vault nobody does anything. When ssh asks for something (a passphrase, a password, a code) its terminal comes
beside the conversation, with the keyboard in it, and the card. When ssh gives up before asking (no key it accepts, not there, a host key
that changed: `whyNot`, src/ssh-keys.js) there's nothing to type, so there's no card: the agent's command ends with exit 5 and why.
A key or a password given on the connection's page then, that works: setting it up goes on by itself (`serverGoesOn`).
Given while its terminal still asks, the sign-in begins again with it.

The conversation that comes forward by itself after "+" (a website's too) waits while they're filling something in on the connection's
page (`comeForward`, src/connections-main.js; `atIt`, ui/pages/connection.js): the rest of what they type would land in the message box.

### Chrome, the other way

A button on the card: for what only Chrome has (a saved password, a passkey). It's the first one when Google turns
Pylon away, which the wait sees by itself (`refusedBy`, src/signing.js). `signInWith: 'chrome'` in the settings starts
there. Not from another Mac. "Sign in here instead" goes back. Pylon brings that site's sign-in over (src/chrome.js).

Nobody has to say they're in there either. In a Chrome window of Pylon's own (macOS 27 on), Pylon reads which page that window
is at (`trail`, src/chrome.js): its title and address, never what's on it (Chrome gives that only when told it is
automated, and then says so to every site, and Google refuses). The agent that waits judges, as on a page in Pylon, but isn't
told of another site's page (their mail). With no agent waiting, it takes until Chrome has written the sign-in down. In, it closes the window, brings the sign-in over and looks. At any other page the window stays: it may
be a step in between, and a code page closed can be lost. There it waits until Chrome writes the sign-in down, up to
half a minute, or for "I'm signed in". Not in after all, once: the window opens again as it was. In the
user's own Chrome (older macOS) their pages are never read: it takes up to that half minute. It opens there in a
window with only that page, and not at all when they were signed in there already.

A message from the user never ends a sign-in: they often write while they're at it ("I'm in, why don't you see
it?"). For an agent that can't read while its command waits (Codex, Antigravity), the command ends, the card and the
wait stay, and it's told to run the command again (`letGo`, src/pylon.js); in without that, it's told (`signedInLate`).

## A key Pylon makes itself

What two services must share, or a sign-up wants, nobody has to make up: `pyl vault new <NAME>` makes it (src/made-keys.js), and
`{{key NAME}}` puts it in a field, a call, a script's call or a server's command. The agent knows its name, what it's for, its
make-up and where it was put (`made` on the vault's item), never the value. No card, because nothing of the user's goes anywhere;
that holds only for these keys, in the workspace they were made in.

- Not in an address: those are written down on the way. Nor is a call with one in it sent on to another place.
- Whatever comes back to an agent goes through `MK.hide` (text) or `MK.hideBuf` (bytes): a new way for a page's, a call's or a
  server's words to reach an agent needs it too. A page that shows a key isn't pictured (`MK.onPage`). Nor is one that draws its words on a canvas
  (a Google sheet), at a service a key was put in: what it says can't be read here. An address with a key in it is kept without it
  (`settings.bare`). This keeps a key from being shown by accident; an agent set on it could have a server say it backwards.
- `pyl web … guide` that asks a person to make one up isn't shown the first time: its answer points here (`asksOne`). During a
  guide the page's calls are noted without what they send, and what was typed in a box that shows dots stays hidden for ten minutes, or until the next page is there (`hideTyped`). A call that carries it has it hidden
  as it's noted (tabs.js), so it stays so.
- In a server's command it goes in as what the shell there reads, never as an argument (`ps`). A key with symbols where a shell would
  read it twice (`bash -c '…'`, `"$(…)"`) is refused. A file a shell reads later (.env, a script) can't be told from another: a key without
  symbols there.
- `new-password` keeps to the rules the form states (`rulesOf`, `takes`).

## A sign-in that runs out while an agent works

- An agent's page or `fetch` that's turned away: the answer says so, and the agent judges, as above.
- A script's call (`sessionGone`, src/pylon.js; src/ended.js): a refusal alone says little (a 403 is also a right that's missing, a 401
  a call with a token or a ticket of its own). It's over when the home page is refused or asks for a password, or, as calls that worked before are
  refused too (or none is known), when one of the site's pages, loaded out of sight, asks for a password (`asksSignIn`, src/sites-main.js). Then the card comes.
  Refused all over with no such page: the script hears that, and its agent looks. Until then the tab stays as it is, with what's
  typed there. An address with a question mark isn't opened again (`/add?item=1`); the home page always is looked at.
- Once they're in, a refused call is made again and a script goes on where it was. One that may have been done isn't made again, and the agent is told: a change that failed, or was answered with the
  sign-in page ("sign out everywhere"). Only a 401, or a 403 that says so, was surely not done.
- Back as another account (src/signed-as.js: the name typed in the form differs from the one before): nothing is made again,
  every command given before that stops, a script's calls are refused from then on, and the agent is told. Told only by two
  e-mail addresses or two user names; two kinds, or phone numbers, can't tell, and then it goes on. Only a form one signs in
  with counts, while a sign-in is waited for or on a sign-in page, and never a box that is or was for a password. The mark is
  in memory only: after a restart the saved sign-in it was last in with tells (`login`), else nothing does until they sign in again.
- Turned off for that agent, taken out of the workspace or removed while something waits (a sign-in, a key, a yes, its turn at
  the tab): asked again after every wait, right before anything goes on (`stillHas`), and at each call of a script. The agent is
  told as when a command is refused, and that its call wasn't made again. A tile's or an app's run goes on across workspaces.
- Stopped, a script hears 401 for the rest of its run, and no second card comes.
- With nobody there (a watch, a tile): no card and the page stays; the script gets a 401, never the sign-in page as if it were
  data, and the connection says it needs a sign-in. For a watch the user is told and waited for (docs/HOOKS.md, Watches).
- An API's key that worked and is refused: the last call that read is made again with it. It still works: only this call isn't
  allowed. It doesn't: a new key, as at the start, and the call again. A client ID's token is renewed without a word.
- A server's connection that drops during a command: signed in again; what only reads is run again, anything else is told.

## Speed: an agent's turns cost more than the page

An agent takes about 3 s for each turn; a click takes a fraction of one. So `pyl web` saves turns:
- `pyl web <conn> do '<step>' '<step>' …` runs several steps in one command. Each goes the same way as a command of its own (approvals too); it stops at the first that fails.
- click, type, select and key say what changed on the page, so it needn't be read after.
- An act is over when the page is: no load, no request it started, no change for a moment (`settle` in src/tools.js), never a fixed sleep.
- An act is for one control on one page. What it was when asked about (its page, its own words, its row's words: `sigOf` in src/page-lib.js) is compared at the press itself: the page stops a press that lands on anything else (`arm`, used by `press` in src/tools.js). Clocks, counts down and numbers that keep changing by themselves don't count as a change, nor what the pointer adds to a row. The same for what Enter would press (`presses`).
- While the user drives the tab (Manual), nothing of it is read, also not for what changed.

The same for trying Pylon itself: `pyl pylon test do`, `test wait`, `test text` (src/improve.js).
