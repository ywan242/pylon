# Pictures and files in a note

A note is a Markdown file and stays one. Each picture or file is a line any editor knows:

```
![Shop front](files/Shop-front-3f9a2b.jpg)      a picture, shown in the text
[Prices.pdf](files/Prices-81c0de.pdf)           a file, a row that opens
```

They lie in one folder `files` beside the note. Everything there is a copy: nothing is taken from where the
original lies. A name carries a few letters of what's in the file, so another picture is another
file, and every earlier version of the note still has its own. (A spreadsheet opens in Sheets, and edits there change it.) What's shown is the name without them.

## Where what is

- `src/note-files.js`: reads and writes those lines, and keeps the files with their note. `notes.js` calls it.
- `src/note-page.js`: what the note's page asks for, and a file's page opened from it.
- `ui/pages/note-files.js`: the pictures and rows on the page; paste, drop, the paperclip, Backspace, Undo.
- `src/note-word.js`: puts the pictures into the Word export, as the Mac's own converter leaves them out.

## How they come in

- The person pastes, drops or uses the paperclip. A picture over 2400 px is made smaller, HEIC and TIFF become JPEG or PNG.
- An agent: `pyl notes attach <note> <file>… [--after "<heading>" | --under "<words>"]`.
- An agent that writes a picture by where it is on this Mac (`![Shop](/path/shop.png)`): it's taken in when the note is
  written. By a command or after `pyl notes files`: what that agent may read. By anything else that changes the file:
  only from the workspace's own folder. Only what is a picture by its content, never a file by its name.

## They follow the note

`meta.files[note].holds` says what each note had last. A note that's there without one of its files (`settle`) gets it
from the trash, or from beside where the note was. Deleted, they go to the trash with it; what another note still has is
copied there. A file whose line is removed stays until the note is deleted, as an earlier version may have it.

## Shared

Each goes as a value of its own, in pieces, after the text. Together up to 20 MB of one note, as the relay's log holds
64 MB; one that's too big stays on its Mac, and both sides see that.

- Only `files/<name>` is ever sent, and only what the person or their agents put there. A line someone else wrote is
  never followed to a file here: not taken in by a path, not sent by a name (`theirs`, `said`), also when a file of that
  name comes here later. That stays so when the note is moved or comes back from the trash, until they send the file
  themselves or it's put in here.
- One that hasn't come is "On its way" for ten minutes, then missing.
- A guest who may read a conversation gets a copy of the note: its pictures in it, its files by name.

## Elsewhere

PDF, Word and web page have the pictures in them, files by name. Markdown gets a folder `files` beside it. On the phone
each picture is asked for as it comes in view, and a tap opens one.
