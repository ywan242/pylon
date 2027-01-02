# Signing in to Claude and ChatGPT where Pylon runs on a server

The person has a laptop or a phone, and nobody touches the server. On a Mac the sign-in page leads back to the program by
itself (`src/signin.js`); from another device it can't reach the server, so each program's own way for that is used
(`src/signin-far.js`, chosen by `make` on Linux):

| | Program | The person |
|---|---|---|
| Claude (`paste`) | `claude auth login` prints an address | signs in there, copies the code it ends with, pastes it in Pylon |
| ChatGPT (`type`) | `codex login --device-auth` prints an address and a code, good for 15 minutes | pastes that code on the page; Pylon sees by itself when it's done |

The sign-in is between the person, the AI's own page and its unmodified program, which keeps it: `~/.claude/.credentials.json`,
`~/.codex/auth.json`. Nothing is copied from a Mac, and no token is asked for. ChatGPT allows codes only when device code
login is on in its security settings; a workspace's admin may have it off.

- Both are installed in `~/.local` (`src/setup.js`). Codex's own updater would put a second one beside it, so updating is installing again.
- Gemini isn't there yet: its row says so (`no`).
- The code is in no log, no file and no message. An agent's own window of Pylon's pages gets `veil`: that someone signs in, not
  with what. Agents can't read the two files either (SERVER.md, The sandbox).
- While one is under way a file says so (`signing-in-<ai>.json`: the program's number and when). After a restart its leftover
  programs are ended (Codex is two, one in the other) and the row says it was cut off.

## On the laptop

The rows in Settings › AI and in Welcome (`ui/pages/settings.js`, `farRow`), in the laptop's window of that Pylon. Its page opens
in the laptop's own browser. On a server the Assistant is there from the start and uses Claude unless they chose ChatGPT.

## On the phone

Only the owner's phones, never a guest's (`src/farsign-main.js`, `farAi`). When a conversation waits for an AI that's missing or
signed out, its card is over the box (`phone/aicard.js`), and Home has one row for each such AI under Needs you, however many wait.
As soon as a phone shows the card, the program is installed if it's missing and the sign-in begun, so the button can be a
real link: a phone opens a page only from the tap itself.

- `run` says which try a card is of. The phone keeps two things for that try, in case Pylon is put away while the person is on the
  page: that the page was opened, and what's in the box. Another try, or none: both go.
- A code that ran out before anyone opened the page is replaced without a word.
- “This is a new code” is said once it's there; until then it's getting ready.
- What couldn't begin is tried again after 6 seconds, then twice as long each time, 5 minutes at most.

## From the Mac

On the page of a Pylon in the cloud (docs/CLOUD-PYLON.md), without that Pylon being shown: `src/home-ai.js` answers over the connection, only
the owner's own Macs, checked on the machine. It's the same sign-in as the one above: whoever presses second joins it.

- `look` says how each AI is. `start` installs it first when it's missing. `page` gives the address and a code to type, `code` takes the
  pasted one, `cancel` ends it. Nothing opens on the machine.
- The Mac opens the address only when it's https at the AI's own site (`mayOpen`, src/cloud-page.js), and puts a code to type on the clipboard.
- The address and the codes are in no log, no state and no error's words, on either side.

## Signed out

Nobody sits at the server, so an AI that's signed out, or that nobody signed in yet, is said where the person is (`src/ai-out.js`; on a Mac
none of this is used). Whoever stops for it waits: an agent, a hook's job, a one-off job, a helper.

- One row per AI under Needs you, however many wait: “Sign in to Claude”, “Travel and 2 more wait”. Its button begins the sign-in in
  Settings › AI. A hidden job counts as the agent it works for. On the phone it's the row and card above, and only on the owner's.
- One notification on the laptop once everybody's away from it, and one on the phone. Who was told is in `ai-out.json`, so a restart doesn't tell
  again; it's forgotten when the AI is back or nobody waits any more.
- Signed in again, one agent goes first. Once it's answered the others go on, each once.
- It's asked only when it's sure. Its program is missing or says it's signed out: at once. Its program says it's signed in and the AI
  refuses: once it was tried again and refused again. After that it's tried every 10 minutes, and at once after a sign-in.
- A used-up limit, no network or a busy AI never asks for it, also when the error speaks of signing in (`meant` reads the AI's own words).

## Trying it

`scripts/check-ai-out.js` goes through "Signed out" with a made-up AI, as a server and as a Mac.

`scripts/check-signin-far.js` (in `npm run check`) goes through it with made-up programs. What only a real account shows is the
last step: a good code.
