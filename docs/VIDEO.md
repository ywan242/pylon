# Videos

Agents edit a video by editing its file; the user views it, plays it and says what to change with
Comment (docs/COMMENTS.md). Nothing on the page edits. Any kind of video: a short, a product demo, a
cut of long footage.

## On disk

`<workspace>/Videos/<video>/`

- `video.json`: what's in it. The whole format is in `pyl video help` (src/video-cmd.js): that text is
  what agents work from, so a change to the format goes there first.
- `media/`: its recordings, pictures and sounds. Never changed.
- `words/<file>.json`: what's said in one of them, each word with its time. `….part` beside it: what's
  written down so far, while it's at it.
- `history/`: `v<n>.json` (each version), `now.json` (the file as it last was right), its cover. `unkept.json`: an edit
  that wasn't right yet when the user put an earlier version back over it.
- `about.json`: who changed it, when, the task that made it.

Deleted ones go to `Videos/.trash`.

## The code

- `ui/pages/video-plan.js`: turns video.json into what plays when, all times in seconds from the start,
  and says what's wrong with it in words an agent can act on. Plain functions, no page and no disk:
  the main process and the page use the same.
- `ui/pages/video-engine.js`: draws one moment, plays, makes the strip's pictures and the finished
  file. One `draw()` for all of them, so what's exported is what was seen.
- `ui/pages/video-view.js`: which part of the time the strip shows, and how scrolling changes it. Only numbers.
- `ui/pages/video-strip.js`: the strip's rows, drawn for that part. Only how it looks (with video.css).
- `ui/pages/video-words.js`: captions, titles, numbers and chapter cards, drawn on the canvas.
- `ui/pages/video.js`, `videos.js`: the page of one, and the list.
- `ui/pages/videowork.html`: a hidden window for pictures, covers and exports, so they go on without the page.
- `src/videos.js`: the store. `src/video-main.js`: files for the pages, the hidden window, what's said.
  `src/video-cmd.js`: `pyl video`. `src/hear.py`: writes down what's said.
- `lib/mediabunny/`: reads and writes the files, with the Mac's own decoders and encoders
  (WebCodecs). MPL-2.0, unmodified. No ffmpeg. A recording they can't play (ProRes) is made
  into one they can by `pyl video convert`, with macOS's avconvert.

## How it works

- **The file is the edit.** There's no command per edit. Commands are for what a file can't do: check
  it, look at moments, write down what's said, export. `pyl video check` keeps the file as a version.
- **The page follows the file.** Saved right, it shows at once. While it's wrong, the last right one
  stays, with a line saying what's wrong.
- **Tracks:** as many of each kind as the video needs. The page has a row for what the video uses,
  no others; titles on several tracks share one where they never overlap.
- **The strip zooms** by scrolling up and down over it, or a pinch, around the time under the pointer; sideways, or with
  Shift, goes along. Over the names it scrolls the rows. All the way out is the whole video, all the way in a picture
  for each frame. Only what's in sight is drawn, anew for each step. A clip is halved, and halved again, as it
  gets wider, each part with the picture of its middle; till that's read, the clip's nearest shows. The page keeps the zoom
  when the video changes. While it plays the strip follows the playhead, but not for a second after it's scrolled.
- **The strip's look** is Design's ("Layers, …" in the design "Video editor"): each clip a block with an edge. A
  recording's pictures are of the recording alone, without the clip's zoom, box or fade; a still or a color has one at its
  start, or fills its clip in a row with recordings; a sound is blue where it plays, silence empty. The clip a comment is on has a ring, and its stretch a line under the times.
- **Playing** goes by the sound's clock. Pictures come from one reader per clip, a few ahead; one that
  comes late is skipped, never the sound. Sound is read a piece at a time, so an hour takes no more
  memory than a minute.
- **What's said** (faster-whisper on the CPU, with uv) goes five minutes at a time and keeps each: when
  Pylon reopens halfway, the next run goes on from there. The model is in `~/Library/Caches/Pylon/speech`.
- **Export** writes to `<file>.….part` and gives it its name once it's whole. The user can stop it.

## Comments

A comment is on a moment: `board` is its time in seconds, `boardTitle` the same as a clock. On the
picture it's a part or an area; on the strip or a line of what's said, it's that time. It says which
clip plays then and where in its file, so the agent finds it in video.json. A click on it in the
conversation opens the video there.

## Not here

- Sharing a video, with someone or on the phone.
- Fonts other than the Mac's own.

A page out of sight (another tab in front) isn't drawn, so playing pauses there and stays at that moment. A file replaced under the same name is read anew (its stamp, size and time, is part of its address); its words keep the stamp they were written from.
