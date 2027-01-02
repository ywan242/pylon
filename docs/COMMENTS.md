# Comments

The person points at parts of something an agent made (a design, a dashboard, a video, an app's page,
a note, a sheet, Pylon's own lists and calendar), writes, and sends. All of it goes as one message to the agent
that made it, in its own conversation. It has one name everywhere: Comment.

## On the page

- **Comment** (C on a design or a dashboard) turns pointing on. Click a part, or drag over an area
  (not on a dashboard, where the parts are its tiles). A box opens by it; write, and click the next
  part, or send (Enter). What isn't sent stays as a pin, also after leaving the page. A click opens
  it again; emptied, it goes.
- **Pins:** blue outline, not sent. Gray, sent and waiting. Orange ring, worked on. Filled orange, the
  agent needs you. A blue tick, done: it goes once it has been seen. A red "!", it didn't work; why
  is in the conversation. A click on a sent one shows its message there.
- **To:** the agent that made it. With none (archived, gone), the one picked for
  this page before, else the agent it's open beside; else you pick. Picking another while there's a maker is for that
  message only. Only agents of the page's own workspace: an agent can't change another's things.
- On an app's page the button is in Pylon's bar over it (in its own tab, `#abar` in ui/index.html,
  and beside a conversation), with no key (C may be one of the app's own).
- On Pylon's own pages (Notes, a note, Sheets, a sheet, Files, Calendar, Designs, Dashboards) it is
  in the page bar (`pageBar`), with C. In a sheet C types into the cell: there only the button.
  The parts: a row, a paragraph, a cell (or a range), an event, a design's card. A note or a sheet
  goes to the agent that last changed it; the lists and Calendar to Assistant.
- On a video, a comment is on a moment: a part of the picture then, a time on the strip, or a line of
  what's said. A click on it in the conversation opens the video there (docs/VIDEO.md).
- Over an app's page the box, the outlines, the picker and Send are in a view of Pylon's own, laid
  over the app's while Comment is on. An app can type and press keys in its own page, so nothing that
  writes or sends is in there: only the numbered pins are, without the words.
  It's for that app only: when the page goes to another one, what's written is kept and the view goes.

## The message

In the conversation: a row for each comment, with a picture of the part, its number and the words.
The agent also gets the part's name, its artboard, its element (a CSS path, or the area in pixels) and
a file with the picture. Sent while the agent works, it waits like any message, with Send now.
Pointing at a row outlines its part on the page; a click shows it.

When the turn ends, a line says what changed, with **Undo** for all of it: the artboards as they were
(a version each), an app's own files (not its data or assets; up to 400 files and 20 MB), or the
tiles. Something changed again since asks first. No Undo: a tile that wasn't kept yet before (that
would take it off the dashboard), a changed tile kept since (it's refused, and says so), and an app
too big for it (the line says so). Undo on an app works only in the folder it was in when the work
began: moved, or a link now, nothing is touched.

## Asked with a page's own button

A new tile on a dashboard, an app's `pylon.agent.ask` (docs/APPS.md) and a change asked on the
Look page go the same way: a message of one (`ask` in what's kept), to the agent that made it
(Look: Assistant), followed and undone as one. It has no pin; the page shows it its own way: the
tile being made, the app's ring, the Look page's line. Nobody responsible: the same box opens with
the words in it, to choose who gets it (`C.ask` in comment.js). A tile being made ends with its
message: made, or saying why not (`tileEnd`).

A message ends with the turn it was in, also while the agent still has a command running in the
background from before (a training: hours). One begun since the message came may be for it: then it
ends with that (`turnEnd`).

Until 2026-12-29 these, and changes on a design, had a task each. Their cards still show in the
conversation, with Undo; a reply on one goes to the agent responsible, with what was said (`oldReply`).

## The code

- `src/comments.js`: what's kept, per workspace, in Pylon's data folder (`comments/`): drafts,
  messages sent and their state, who was picked, pictures not sent yet, an app's files for Undo.
- `src/comments-main.js`: who it goes to, the pictures, the agent's text, the state
  (`syncComments`, with the agent's turns), Undo. `askSend`: what's asked with a page's own button.
- `ui/pages/comment.js`: pointing, the box, the pins, in a closed shadow root. `design.js` and
  `dashboard.js` say what a part is; Pylon's other pages use `pylonPageComments` (its `part`, and
  `C.on(el)` to begin on one), and `ownPage` in comments-main.js says whose they are. On an app's page Pylon runs it in the preload's own world for the
  pins, and to say where parts are (`commentOn`, `commentPins`, `pylonPart.ask`).
- `ui/pages/comment.html`, `comment-over.js`: the view over an app's page (`commentWrite`). It may ask
  Pylon for comments and the app's parts, nothing else (`commentOverCommand`).
