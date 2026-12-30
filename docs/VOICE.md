# Voice

Talking to Pylon: GPT-Live listens and speaks; a Codex conversation behind it, the desk, routes
what's asked to tasks. `src/voice.js` runs Codex's app server and the desk; `ui/voice.js` is the
microphone and speaker over WebRTC in the window.

## How it fits

```
microphone ⇄ WebRTC (ui/voice.js) ⇄ GPT-Live (ChatGPT's servers)
                                        │ hands off
                                        ▼
                         the desk: a Codex thread (codex app-server)
                                        │ its tools, answered by Pylon
                                        ▼
                  pyl agents --recent | show | new --once | message, pyl list,
                  on_screen (what's in front in Pylon), show (bring one to the front)
```

- `thread/start` makes the desk: ephemeral, read-only sandbox, no approvals, the first model
  Codex offers at low effort, Pylon's instructions, and Pylon's tools as `dynamicTools`. Codex
  sends each tool call as an `item/tool/call` request; Pylon runs the pyl command and answers.
- `thread/realtime/start` with `version: "v3"`, `outputModality: "audio"` and
  `transport: { type: "webrtc", sdp }` starts the voice on the desk; the answer comes back as
  `thread/realtime/sdp`. `initialItems` gives it where tasks are and what's on screen when it
  starts.
- What's on screen: the page in front (a task, with its id; a web page, with its address and
  connection; a note…), the page beside a task, and whether a card waits there. The desk's
  `on_screen` tool also gives what those pages say (a task's own words come from `task_show`),
  for "this", "that" or "here". While voice is on, a change of page is a note to it
  (`thread/realtime/appendText`, developer), sent when the description changes.
- When a task finishes or starts waiting for the user, Pylon says so with
  `thread/realtime/appendSpeech`.
- Transcripts come as `thread/realtime/transcript/done` (role user or assistant).

## Using it

- **Talk to Pylon**, at the bottom of the side panel, or ⌥Space from anywhere on the Mac (a
  global shortcut; another app may hold it): starts, and again stops. The row says Starting…,
  Listening… (green) or Speaking… (blue, while Pylon talks; talk over it to interrupt), or what's
  missing when it can't start (its tooltip has the whole message).
- The voice bar (ui/voicebar.html, its own view over the page, placed by `placeVbar`): how loud
  (green: you, blue: Pylon), the last thing said, the task it went to (click to open), Open when a
  task needs you, and stop. Over a task's conversation when a page is open beside it.
- "Show me…" or "open…" is not a task: the desk's `show` brings a connection, a task, Apps,
  Connections, Settings or Set up to the front (and the window). A task's prompt is the user's
  request in their words, without guesses about Pylon's parts. What they name to open may be an
  earlier task ("the Google Maps session"): the desk looks in tasks and connections, and asks when
  it can't tell.
- Who it's with: one agent at a time (`voiceTo` in src/voice-main.js), and only that one speaks. Started at an agent's
  conversation it's that agent; anywhere else Assistant, and Pylon itself only where there is none. "Let me talk to
  Chief" (`talk_to`) switches; opening another page doesn't. `src/voice-call.js` decides all of this and what is said
  when; `scripts/check-voice-call.js` plays whole calls against it with a clock of its own (npm run check).
  - The others are quiet. What they finish is a count under the name, offered once at a pause ("Two others finished.
    Want to hear?", at most every 90 seconds) or told when asked (`others`). An agent under a lead isn't counted: it
    works for its lead. A lead is heard when its team is through, but for its answer to what the user just said.
  - Another's question: "Tidelight Lead has a question. Take it now?" A yes (`take`, or the button) hands the call over,
    and once it's answered the call goes back by itself. "What's waiting for me?" (`waiting`) goes through them all.
  - One thing is open at a time, and a yes counts only for what was said to its end.
  - An answer (`answer`): its name, "the first one", "the short one", "your pick", or their own words. It's said back and
    ticked on the card, and sent three seconds later, so "no, the other one" changes it; for a minute after that it goes
    as a message. A question back ("what's the difference?") is answered from the card's words alone.
  - An approval, a payment, a key or a sign-in: said once, its card shown under the call on the phone. Never by voice.
  - A yes picks one of several answers only when the voice said which one the agent would take; else it asks which. "Um",
    "hold on" and "thanks" answer nothing. A yes up to a minute late is still for the offer or approval it came after.
  - What the call's agent finished during a handover is said once it's back. A noisy room (sound for 10 seconds without a
    word) holds nothing up, and an answer goes after 15 seconds at the latest.
  - One thing said goes to one agent: the same words to a second one are not sent.
- An agent's answer is read out: a short one whole; of a long one the start, then "Want the rest?", and on a yes or
  "go on" the desk's `read_on` has Pylon read all of it. Speaking over it stops it; "go on" picks up at the piece it was in.
  (`src/readout.js`: the voice sums up anything over about 500 letters and drops its end, seen 23 Dec, so Pylon gives it
  pieces of 415 bytes at most, the next once the last was said, each asked for as "Speak now, without waiting for the
  user. Say this, word for word": without that line it puts them in its own words, or stays silent when nobody has spoken
  yet. A piece no word was heard of in 8 seconds is sent once more.) "Want the rest?" holds a minute.
  When Pylon says something itself after a tool, the desk's turn is ended at once: the voice is silent while it works.
  The user's own words come written down seconds late, sometimes after the answer to them.
- What the user would do with the mouse, the desk does itself (not as tasks): `stop_task`,
  `continue_task`, `beside` (a task's page in the panel beside it; `on_screen` lists them),
  `panel` (hide or show the side panel, or the one beside a task), `workspace`, `close_tab`.
  Tested (15 Dec): "Hide the side panel", "Now hide the page on the right", "Bring the GitHub page
  back beside it", in one call.
- Once the sound is through, two rising notes say it listens (as on the phone), with the microphone off for them.
- Nobody speaking and nothing said for two minutes: it turns off and the bar says so.
- The window asks macOS for the microphone the first time.
- The sound goes between the phone (or the window) and ChatGPT, past Pylon, so a call can outlive the Pylon behind it: the
  voice then only says "one moment". So an update waits for a call to end (`othersBusy`), quitting ends the call first
  (reason `quit`), and a phone asks the Mac whether the call is still its own (`heard`) as someone speaks and whenever it's
  connected again; cut off for 10 seconds, the call ends too.
- `pyl pylon log --grep voice` has what each call did: tools and how long they took, how the desk's turns ended, and how much of an answer was read. Never what was said.

## Which voice

`thread/realtime/start` asks for `gpt-live-1.2` (its `model`); codex-cli 0.179's own is `gpt-live-1.1-codex`. If the
start fails with it, Pylon starts again with Codex's own and doesn't ask again until it restarts. (21 Dec, ChatGPT Plus:
the server took gpt-live-1.2 and also a made-up name without a word, and no event names the model, so whether 1.2 is
the one speaking isn't confirmed.)

## What it needs

- Codex installed and signed in with ChatGPT **Plus or more**. On ChatGPT Go, ChatGPT's server
  answers 404 at `chatgpt.com/backend-api/codex/realtime/calls`.
- WebRTC, not websocket: over websocket Codex asks for an OpenAI API key.
- v3: v2 is websocket only; text output needs v2. GPT-Live hears speech: `appendText` from the
  user is only context, it doesn't answer it.
- The microphone (the app's Info.plist has NSMicrophoneUsageDescription; macOS asks once).

## Before a call

Whether ChatGPT is connected is known before Talk is pressed, so nothing starts that can't go on: no microphone, no Codex.

- `src/talk.js` decides: `ready` (true, false, null: not looked yet), `why` (`none`: no Codex; `signedout`; `apikey`;
  `noplus`: Free or Go, or a call was refused for it, believed for an hour or until the account changes) and `line`, the
  words. A look that gets no answer changes nothing: the last clear one holds, and with none yet the call goes through.
  Only a call refused before ChatGPT gave it says something of the plan; one that breaks off later doesn't.
- `src/codex-account.js` asks Codex who is signed in and on what plan. `src/talk-main.js` looks as Pylon starts, when
  Codex's `auth.json` changes (its date, never what's in it), and when the window or a phone comes back and it wasn't ready.
- The window has it in its state (`S.talk`), a phone in `look` and the event `talks` (`voice.V.can`). `stood` is how it was
  when last known (`talk.json`), so nothing blinks while Pylon that just opened looks. The main process says no too (`talkOk`).
- Not ready, on the Mac: the row is gray, just "Talk", and one word beside it can be pressed (`micOff`, ui/app.js): Connect ChatGPT;
  Connecting… (its page again); Try again (why is in its title); Needs Plus (`Talk.plans()`: ChatGPT's plans in the browser, and
  the plan is asked for again each time Pylon comes to the front); a code, where it takes one (copied, and the page opened).
  ⌥Space is left to other apps and the menu's Talk to Pylon is gray (`talkKeys`, src/window-main.js). Once connected it doesn't
  start by itself. On the phone there's no Talk at all then, and it comes by itself (`noTalk`, phone/app.js).
- On screen it's always ChatGPT, never Codex.
- Connecting from there: `Talk.connect() / open() / stop() / again()` in the window; not on the phone, which only hears
  whether they can talk. How it goes is `S.talk.connect`: `{ how, state: installing | starting | waiting | failed, message }`.
  On this Mac (`how: browser`) as Settings › AI does it. On another Mac's screen, and with Pylon on a server, with a code
  (`how: code`): the page (`url`) opens in the browser there and the `code` is typed in it. Only the screen that asked is
  given it, and it ends when that Mac is taken off this one. The usual page can't be used there: it comes back to an address on the Mac itself. An agent can't start or stop any of it.
- It takes the place of the sign-in Codex had, an API key too.

## Tested (14 Dec 2026, codex-cli 0.177.4, ChatGPT Plus)

In the test copy, with a recorded question played in as the microphone
(`Voice.start({ wav: <base64> })`; a microphone without the faint noise of a room is dead silent, and then the voice
never speaks first, seen 25 Dec):
- "What tasks are running right now": desk called `tasks_status`, voice answered.
- "Start a new task: reply with just the word PONG": desk called `new_task`, the task ran,
  Pylon said it was done, the voice said its answer.
- "When I asked Pylon to open the GitHub profile page for GH Test, why did it not open?": desk
  called `find_tasks` and `task_show` with steps, answered from them (it needed a sign-in; the
  last try stopped when Pylon restarted), and started nothing.
- (15 Dec) "What is this page I am looking at about?" with GitHub's sign-in page in front: desk
  called `on_screen`, answered that it's GitHub's sign-in page.
- (15 Dec) Voice started on that page, the GH Test task opened during the call, then "Why did
  this one stop?": desk called `on_screen`, then `task_show` on that task, and answered.

Codex marks all of this protocol experimental: a Codex update may change it.
