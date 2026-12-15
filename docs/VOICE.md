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
                  pyl tasks status | <words> | show [--steps] | new | reply, pyl list
```

- `thread/start` makes the desk: ephemeral, read-only sandbox, no approvals, the first model
  Codex offers at low effort, Pylon's instructions, and Pylon's tools as `dynamicTools`. Codex
  sends each tool call as an `item/tool/call` request; Pylon runs the pyl command and answers.
- `thread/realtime/start` with `version: "v3"`, `outputModality: "audio"` and
  `transport: { type: "webrtc", sdp }` starts the voice on the desk; the answer comes back as
  `thread/realtime/sdp`. `initialItems` gives it where tasks are when it starts.
- When a task finishes or starts waiting for the user, Pylon says so with
  `thread/realtime/appendSpeech`.
- Transcripts come as `thread/realtime/transcript/done` (role user or assistant).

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

Codex marks all of this protocol experimental: a Codex update may change it.
