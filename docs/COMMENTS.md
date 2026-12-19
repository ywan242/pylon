# Comments

The person points at parts of something an agent made (a design, a dashboard, an app's page), writes,
and sends. All of it goes as one message to the agent that made it, in its own conversation.

## On the page

- **Comment** (C on a design or a dashboard) turns pointing on. Click a part, or drag over an area
  (not on a dashboard, where the parts are its tiles). A box opens by it; write, and click the next
  part, or send (Enter). What isn't sent stays as a pin, also after leaving the page. A click opens
  it again; emptied, it goes.
- **Pins:** blue outline, not sent. Gray, sent and waiting. Orange ring, worked on. Filled orange, the
  agent needs you. A blue tick, done: it goes once it has been seen. A red "!", it didn't work; why
  is in the conversation. A click on a sent one shows its message there.
- **To:** the agent that made it. With none (archived, gone), the agent it's open beside, or the one
  picked for this page before; else you pick. Picking another while there's a maker is for that
  message only. Only agents of the page's own workspace: an agent can't change another's things.
- On an app's page the button is in the bar over it, beside a conversation or in App Builder, with no
  key (C may be one of the app's own).

## The message

In the conversation: a row for each comment, with a picture of the part, its number and the words.
The agent also gets the part's name, its artboard, its element (a CSS path, or the area in pixels) and
a file with the picture. Sent while the agent works, it waits like any message, with Send now.
Pointing at a row outlines its part on the page; a click shows it.

When the turn ends, a line says what changed, with **Undo** for all of it: the artboards as they were
(a version each), an app's own files (not its data or assets; up to 400 files and 20 MB), or the
tiles. Something changed again since asks first. No Undo: a tile that wasn't kept yet before (that
would take it off the dashboard), and a changed tile kept since (it's refused, and says so).

## The code

- `src/comments.js`: what's kept, per workspace, in Pylon's data folder (`comments/`): drafts,
  messages sent and their state, who was picked, pictures not sent yet, an app's files for Undo.
- `src/main.js`, "Comments": who it goes to, the pictures, the agent's text, the state
  (`syncComments`, with the agent's turns), Undo.
- `ui/pages/comment.js`: pointing, the box, the pins, in a closed shadow root. `design.js` and
  `dashboard.js` say what a part is. On an app's page Pylon runs it in the preload's own world, where
  the app can't reach it (`commentOn`, `pylonPart`).
