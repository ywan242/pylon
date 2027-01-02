# Hooks

A hook is an agent's own: "When <something happens, or a time>, [if <this>], tell me <words>." It
always arrives as a message in that agent's one conversation. Hooks replace the triggers connections
and apps used to have (src/hooks.js; the design "Hooks").

## What a hook is

- **Its agent** (`owner: agent:<task>`). Only an agent has hooks; it adds, changes and removes its own
  with `pyl hooks`. Nothing asks the user: a hook only writes to the agent that has it.
- **When**: a time (`every weekday 8:00`, `every hour`, `at 2026-12-15 10:00`), or an event of a
  source (`when.from`): an app (Notes, Sheets, Files, Designs, an app made in Pylon), a connection
  (its watch's events, `signed_out`), or the agent itself (`done`: Keep going).
- **If** (`--if key=value`, `key~words`): only events whose data holds.
- **Tell me**: the words the agent gets with what happened (each event's own data, as JSON lines).
- **For whom** (`whose`): made in a guest's turn, it's that guest's, and so are the turns it begins.

A file each, in Pylon's data folder (`hooks/<workspace>/hk_<id>.json`), where agents can't write:
only `pyl hooks` makes one, for the agent running it. Each time a hook comes, Pylon checks again that
its agent is in that workspace and that what it listens to is one the workspace may use. Removed ones
are archived there (`archived`), never deleted.

## How it comes

- As a message in the agent's conversation, folded like one from another agent: the hook's name
  (its sentence, or `--name`) with a bolt (an event), a clock (a time) or a loop (Keep going), and
  what happened in a line or two.
- Bursts of events come as one message (20 s apart; a note or sheet once it's left alone a minute,
  and at least every 15 minutes however long they keep coming).
- While the agent works it waits in its queue like any message; what comes meanwhile goes with the
  next one, after the agent has read the last.
- What an agent changes never sets off its own hooks (the event's task is the agent), nor one hook
  another round and round (`hookBy`: the hooks behind the turn an agent is in). A hook that comes more
  than 60 times in an hour turns itself off and says so.
- No new tasks and no notifications of their own: the agent decides whether to tell the user.

## Keep going

`pyl hooks keep-going "<goal>"`: a hook on the agent's own finish. Each time it finishes a turn with
nothing waiting, it's asked: "You finished. Anything more toward the goal: <goal>? If not, say so and
I'll stop." It stops, with a quiet line in the conversation saying why, when:

- the agent says nothing's left (it runs `pyl hooks remove keep-going`);
- the user writes (their message goes first; the agent carries on only if they ask);
- 10 rounds in a row go by without the user.

## Watches: how a connection sends events

A watch is one of the connection's functions (`<connection folder>/functions/`), written by an agent,
which Pylon runs at the connection's refresh rate (at most every 5 minutes), without AI and only
reading (as a dashboard tile runs: `pylon.tileRun`). It prints what is there now as JSON: a list of
items, each with an `id` that stays the same, and a `title`; its other keys come with the event, and
an item may name its own `event`. Each item not seen before is an event; the first look only
remembers what's there. `PYL_SINCE` is the time of the last good look.

`pyl watch <conn> <function> [--every 5m] [--event mail.received]`, `pyl watch <conn> off|on|run`.
Kept on the connection (`watch: { fn, every, event, on, by, task, seen, lately, last, out }`; src/watch.js).

**Signed out, or its key refused, while nobody is there** (src/watch-wait.js): the user is told once and waited for, for as
long as it takes. The wait is the agent's whose watch it is (the one that set it up, else the first with a hook on it): the
usual card, on its page, in Needs you and on the phone, and one message that says there's nothing to do. With no agent it's on
the connection. Nothing comes forward on screen. No look is made meanwhile; once they're in, one is at once, and `seen` keeps
anything from coming twice. A restart brings back the card, not the message (`watch.out`). "Not now": not asked again,
but the looks go on and find out when it works.

- Words on the connection's page (any, however old: src/words.js) are never lost to a watch: the sign-in comes on a page beside
  it (`pageBeside`, src/sites-main.js), behind what's on screen, and takes no keys. In: that page is the connection's from then on, and the
  one with the words is the user's. Stopped: it closes.
- In by another way (another tab of the site, another connection to it with the same cookies): the wait looks out of sight
  (`inAgain`, src/pylon.js) as another tab shows them in, else every 5 minutes unless their page is at a box, and the watch goes on. A look
  whose page still asks for a password no longer needed goes to the connection's own page first.
- A look that went through sets the connection's state right. Removed, the connection takes its card with it. An agent the user
  turned the connection off for isn't asked: the next with a hook on it is, or the connection shows it.

No page of the site asks for a password: the agent is told, and there's no card.
Back as another account: what's there then counts as seen, and the agent is told.

## Where it shows

- **An agent's header**: its name (what it does on pointing at it), then Memory, Hooks N and Files.
  Hooks opens the list beside the conversation, in the panel's place: one row each (what sets it
  off, what it says, when it last came, or Keep going's round) and a switch. A click on a row shows
  where it comes from, lately, its event, and a way to the connection. "Ask <agent> to add, change
  or remove one."
- **A connection's page**: its watch, the events it sends with the agents that listen, and lately.
- **The Calendar's Agents calendar**: timer hooks, named by the agent; a click shows the hook and
  opens the agent. You add entries only to your own calendars.

The switch is the user's: a hook they turned off says so in `pyl hooks` (off (by the user)), and the
agent can't turn it on again (`pyl hooks keep-going`); it asks them.
