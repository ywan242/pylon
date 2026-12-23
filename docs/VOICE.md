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
                  pyl tasks status | <words> | show [--steps] | new | reply, pyl list,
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
- Who it's for: Pylon, or one agent (`voiceTo` in src/main.js). Started at an agent's conversation, or after
  "let me talk to Chief" (the desk's `talk_to`, an id or a name), what's said goes to that agent with `reply_task`,
  also what the voice could answer itself; "back to Pylon" ends that. The bar says who. Something new goes to
  Assistant, or is a task of its own without one. An agent told something in the call has its answer read out
  (`voiceWords`), wherever it is: a short one whole; of a long one the start, then "Want the rest?", and on a yes or
  "go on" the desk's `read_on` has Pylon read all of it. Speaking over it stops it; "go on" picks up at the piece it was in.
  (`src/readout.js`: the voice sums up anything over about 500 letters and drops its end, seen 23 Dec, so Pylon gives it
  pieces of 415 bytes at most, the next once the last was said, each asked for as "Speak now, without waiting for the
  user. Say this, word for word": without that line it puts them in its own words, or stays silent when nobody has spoken
  yet. A piece no word was heard of in 8 seconds is sent once more.) An answer that comes while another is read waits its
  turn; a question comes after the piece being said, and the reading waits for "go on". "Want the rest?" holds a minute.
  Everything goes through `voiceSay`: words answer an agent's question, never an approval, sign-in, key or
  payment, and go to nobody else when the agent was archived.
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

## Tested (14 Dec 2026, codex-cli 0.177.4, ChatGPT Plus)

In the test copy, with a recorded question played in as the microphone
(`Voice.start({ wav: <base64> })`):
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
