# Apps

An app made for Pylon is a folder with an `app.json` that describes it. Pylon reads that file and
does the rest, the same way it does for Notes, Sheets, Calendar and Files:

- the `pyl` commands and their help,
- events agents' hooks can listen to (docs/HOOKS.md),
- approval cards,
- the panel's bar,
- the Share card,
- notifications,
- the entry under Pylon's apps.

The app owns only its page (what it shows) and its functions (what it does).

The framework is built (src/apps.js, app-run.js, app-host.js, apps-main.js), and apps can be
shared (src/app-share.js); its page can hand work to an agent, and its events can start tasks.
Sharing items, its schedule, and `needs` beyond the page's rules are not yet.

## A folder

```
~/Pylon/<workspace>/Apps/standup/
  app.json          what it is, what it uses, what it can do
  page/             what it shows: index.html and its own CSS, JS and libraries (no CDNs);
                    none makes it a tool, used only through pyl <cmd>, with no place in the sidebar
  functions.js      what it does: data, connections, events; none (and no "functions") makes it
                    a page alone: a web page, a site, a game
  icon.svg          optional; else a letter on a color
  data/             its state, as plain files (JSON or Markdown): its functions and agents both edit them
  assets/           big files the page loads (models, textures, sound); not in git
  .pylon/           Pylon's: items.json (its items), local.json (which connection fills each role)
```

Its state is files in `data/` (see Its data): an agent can change anything in the app with any tool,
not only what its functions offer.

`pyl apps new <cmd>` makes one from the template (templates/app), a small app that works as it is.
`pyl apps check <cmd>` says what's wrong with one; `pyl apps shot <cmd>` takes pictures of its page as it runs;
`pyl apps logs <cmd>` shows what its functions printed, and their errors.

An app lives in one workspace, like a note or a sheet. Its code is kept in git, so the builder's
changes can be undone.

## app.json

```json
{
  "name": "Team standup",
  "cmd": "standup",
  "about": "Daily standup: each person's update, next to their open Linear issues",
  "uses": { "linear": { "kind": "api", "like": "api.linear.app", "access": "read" } },
  "functions": {
    "day":    { "about": "a day's updates and open issues", "args": { "date": "date?" }, "does": "read" },
    "update": { "about": "add or replace your update", "args": { "text": "text", "date": "date?" }, "does": "change" },
    "remind": { "about": "remind whoever hasn't posted today", "does": "read" }
  },
  "events": { "update.added": "someone posted their update (keys: date, by)" },
  "schedule": { "remind": "every weekday 9:00" },
  "data": {
    "days/*.json": { "about": "One day's updates: person → their update. The file's name is the day.",
                     "schema": { "type": "object", "additionalProperties": { "type": "string", "minLength": 1 } } }
  },
  "share": { "label": "Standup" },
  "needs": []
}
```

| Field | What it says | What Pylon does with it |
| --- | --- | --- |
| `name`, `about` | its name; one line on what it's for | sidebar, `pyl list`, search |
| `cmd` | its pyl name: a short lowercase word | `pyl standup …` |
| `uses` | the connections it needs, each with a role name, the `kind` (`web`, `api`, `ssh`), a host it's `like`, and `access`: `read` or `write` | when the app is added, the user picks which of their connections fills each role (Pylon offers the ones `like` matches) |
| `functions` | each one's `about`, `args` and `does`: `read`, `change` or `danger` | `pyl standup <function>`, its help, the approval card |
| `events` | `<thing>.<what>` and the keys it carries | an agent's hook: `pyl hooks add "standup update.added" "…"` |
| `schedule` | functions to run on their own, at a time ("every weekday 9:00") | shown in its help (not run on their own yet) |
| `data` | each kind of file in `data/`: a pattern (`days/*.json`, `notes/**/*.md`), what one holds, and for JSON its `schema` | `pyl apps files`, `pyl <cmd> help`, and the checks on every write and edit (see Its data) |
| `share` | what one shared item is called | the Share card (see Sharing) |
| `needs` | extra powers its page needs (see Heavy apps) | loosens the page's rules for those only |
| `skill` | when an agent should reach for it, in a line ("a number in one unit wanted in another"); `about` stands in when it has a `guide` function and no `skill` | a line in every task's list of skills; the first time a task uses it, its `guide` function's answer comes with the output (on stderr), once |

### Arguments

Types: `text`, `number`, `boolean`, `date` (`YYYY-MM-DD`), `list` (of text), `json`, `file` (bytes).
A `?` makes one optional (`"date?"`). The function gives the default itself.

From `pyl`: `--date 2026-12-05`, `--text "…"`, a `file` as `--png @shot.png`, a `list` repeated
(`--tag a --tag b`), and `json` as a string or `@file.json`.

### What a function gives back

- **Nothing:** `pyl` prints `Done.`
- **A string:** printed as it is.
- **Anything else:** JSON. `pylon.call` gets the value itself.
- **An error:** a thrown `Error` is the error both show, with its message. `pyl` exits 1.

An agent uses a function freely, whatever its `does`: Pylon gives agents as much room as it can.
`does` still tells a dashboard tile (read only) from the rest. Adding an app asks the user once,
showing what it uses and its schedule.

## What Pylon makes from it

- **pyl.** `pyl standup update --text "…"`, and `pyl standup help` built from `functions`, in the
  same shape as `pyl notes help`. An agent uses the app the way it uses Notes.
- **Hooks.** Its events show in `pyl hooks events`; an agent's hook can listen to them
  (docs/HOOKS.md).
- **Settings › Command line** lists it with the other apps.
- **The panel.** Beside a task it gets the tabs row and the bar like any page (docs/PANEL.md). It
  never draws a header of its own there.
- **Sharing**, when it says `share`.
- **Notifications.** macOS notifications. Each app has an on/off switch on its page under Pylon's
  apps.
- **Sidebar.** Under Pylon's apps, with its icon.

## The page

`page/index.html` loads as `app://<cmd>/`, an origin of its own. It gets `page.css` (Pylon's colors, fonts and dark
mode as CSS variables) and one object, `pylon`:

```js
await pylon.call('day', { date: '2026-12-05' })               // one of its functions
await pylon.call('save', { png: await canvas.convertToBlob() }) // a file arg: a Blob or ArrayBuffer
pylon.data('shots/front.png')                                  // a URL for a file in data/, to show it
pylon.asset('model.glb')                                       // a URL for a file in assets/
pylon.frame.set({ title: 'Standup', meta: 'Fri, Dec 5', actions: [{ id: 'today', label: 'Today' }] })
pylon.frame.on((id) => { … })                                  // a bar button was pressed
pylon.on('update.added', (e) => { … })                         // its events, as they happen
pylon.on('data.changed', ({ files }) => { … })                 // data/ files edited from outside (an agent); read them again
pylon.on('item.changed', ({ item, by }) => { … })              // a shared item changed (anyone's edit)
pylon.on('open', ({ item }) => { … })                          // opened from a notification or a link
pylon.toast('Saved')
await pylon.agent.ask('Make the fox calmer', { files: ['projects/fox/'], title: 'The Lighthouse Fox', picture: true })
                                                               // hand it to an agent (see Asking an agent)
                                                               // fast: true for a quick job the page shows as it goes
                                                               // (a search): a quicker model at low effort, and no app checks
                                                               // ring: '[data-ring="base"]' for a part that moves (below)
pylon.on('asks', ({ list }) => { … })                          // its changes waiting or being made: ring those parts
pylon.agent.show(id)                                           // show a change's card in its task
pylon.share(button, item)                                      // the Share card for one item
pylon.jobs.on('render', async (args) => { … })                 // work its functions hand the page (ctx.page.run)
pylon.jobs.hidden                                              // true in the hidden copy that runs them
```

What agents play, picture or run as a page job is a copy of the page with a store of its own, so it doesn't see what
the user's page keeps (localStorage, IndexedDB), nor change it: what a job needs goes in `data/` or its arguments.

What the user's page keeps (localStorage, IndexedDB) is its workspace's: an app of the same name in another workspace has a
store of its own (`src/app-stores.js`), on a device too. So has its yes to the microphone or camera, which lasts until Pylon
closes. Its address is the same in both. One of them has the store all pages share, where it always was; a website's link in
another one opens in a tab of its own, as its store has no sign-ins. Which one has it is settled once, and not while a
workspace that may have it can't be read (a disk that isn't connected): one opened meanwhile gets a store of its own, and keeps it.

**By default** the page can:
- run its own scripts (from `page/`, with no outside scripts and no `eval`),
- draw with canvas and WebGL,
- load its `data/` and `assets/` through the URLs above.

It can't reach the network, connections, the vault or other apps: all of that goes through its
functions. `needs` adds more.

Nor can it send anything out in an address: going to one, opening one, a reload to one or a download by script alone is held
back (`pyl apps logs <cmd>` says so). A click, a tap, Enter or Space opens one web address, within 5 seconds, also after a
call to a function. Enter and Space don't while the person types: give a search box a button. Its own pages and Pylon's open without one (src/app-out.js). With `net` none of this holds.

### Asking an agent

Agents do the work; the person looks and decides. When they ask for something on the page (a
change, a new project, an approval that means "go on"), the page hands it to an agent:

```js
button.onclick = async () => {
  const r = await pylon.agent.ask(note.value, { files: [`projects/${id}/`], title: project.title, picture: true });
  // r: { id, n, task, started }: the ask, its number, and the agent it went to
};
```

- **Each ask is a message** to the agent responsible, in its own conversation, as a comment is
  (docs/COMMENTS.md): a picture, its number, what was asked, and Undo when the app's own files
  changed. While the agent is busy it waits in its line.
- **Who gets it:** the agent that last worked on those files (called the app's functions on them
  or edited them); else the one that last worked on the app; else the person chooses, in Comment's
  box over the page, and `ask` answers once it's sent (or fails: not sent).
- **What the agent gets:** the person's words, the app, its files (`files`: paths or folders in
  `data/`), and a picture of the page (`picture: true`) or of a part of it (`{ x, y, w, h }`).
  `fast: true`: a quick job the person watches (a search): with the app's commands, not a change to it.
- **Only after a click or a key:** it fails otherwise, so a page can't start agents on its own.

**How the page shows it** (Pylon's own comments on a page are another thing: docs/COMMENTS.md):

- While a change is being made, a thin ring turns around the part it's about (the project's card,
  the row, the picture): `pylon.on('asks', ({ list }) => …)` gives the changes waiting or being
  made (`{ id, n, state, title, files }`, `state` `queued`, `working` or `needs`); match them
  to your parts by `files` or `title`, and draw the ring while `state` is `working`. A click on the
  ring calls `pylon.agent.show(id)`, which shows its message in the agent's conversation.
- No "Working…" or "Sent" labels, spinners in buttons, or status text on the page. The ring is
  enough, and the conversation is the agent's.
- No Resolve, Done or check marks. A change is done when it looks right; the person leaves it.
- No thread, reply box or history of asks on the page: that's the agent's conversation.
- After asking, close the box and leave the page as it was, so the person sees it change.
- **A part that moves** (a part of a 3D object that turns, a layer that scrolls): pass `ring`, a CSS
  selector for an element over the part, and keep that element over it (`left`, `top`, `width`,
  `height`) as it moves. Pylon draws the ring and number there and follows it; while the element
  has no size (the part is out of view) the ring hides.

## The functions

`functions.js` exports one function per entry in `app.json`. Each one gets its arguments and `ctx`:

```js
exports.day = async ({ date = today() }, ctx) => {
  const updates = await ctx.data.read(`days/${date}.json`, {});
  const r = await ctx.conn('linear').post('/graphql', { query: OPEN_ISSUES });
  return { updates, issues: r.data.issues.nodes };
};
exports.update = async ({ text, date = today() }, ctx) => {
  const day = await ctx.data.read(`days/${date}.json`, {});   // read fresh: an agent may have edited it
  day[ctx.by.name] = text;
  await ctx.data.write(`days/${date}.json`, day);
  ctx.emit('update.added', { date, by: ctx.by.name });
};
exports.remind = async (args, ctx) => {
  const day = await ctx.data.read(`days/${today()}.json`, {});
  if (!day[ctx.me]) ctx.notify('Standup', 'Post your update', { item: today() });
};
```

| `ctx.` | |
| --- | --- |
| `conn(role)` | the connection filling that role in `uses`: `.get/.post/.put/.patch/.delete(path, body)`. Its address and sign-in come from the connection, so the path is enough. It answers with the parsed JSON (or text), and throws an `Error` with `.status` and `.body` when the site says no. Only `change` and `danger` functions can call a `write` connection |
| `data` | its `data/` folder, where its state is: `read(file, fallback)`, `write(file, value)` (a string, bytes, or a value kept as JSON), `list(folder)`, `remove(file)`. A write that doesn't fit app.json's `data` throws, saying why |
| `items` | its items, kept by Pylon in `.pylon/`: `get(id)`, `set(id, values)` (merged), `list()`, `remove(id)`. For sharing items, which isn't built yet: keep state in `data/` instead |
| `emit(event, values)` | sends one of its events: to agents' hooks, and to open pages |
| `notify(title, body, { item })` | a notification on this Mac; clicking it opens the app (with `item`) |
| `by` | who called: `{ name, agent, task }`, such as "Alex", or "Alex · Claude Code" in a task |
| `me` | the name of the person on this Mac (Settings › You) |
| `page.run(name, args)` | hands work to the page (`pylon.jobs.on(name, fn)`), for what only a page can do: drawing with WebGL, measuring layout. It runs in a hidden copy of the page, so the person's view never moves; `fn`'s answer comes back (Blobs and ArrayBuffers as bytes). Up to about 3 minutes |
| `dataDir` | the absolute path of its `data/` folder, to give agents paths they can open |

Functions run in a process of their own, one per app, with nothing from Node beyond `ctx`. Bytes
travel in calls of up to 50 MB. Bigger files go in `assets/`.

## Its data

An app's functions are shortcuts, not the only way in. However many there are, they can't cover
everything an agent might be asked to do, so an app's state is plain files any agent can edit with
any tool. Safety comes from checking the files after an edit, not from limiting what can be done.
Every app follows these rules:

1. **All its state is in `data/`,** as plain, readable files: JSON, or Markdown for text people
   write. One obvious place for each kind of thing (`days/2026-12-06.json`, `tasks/<id>.json`), not
   one big file. Nothing that only its functions can reach: no state in memory, in `.pylon/`
   items, or encoded so it can't be read.
2. **`app.json` says what each file holds,** in `data`, so an agent can edit one without reading
   the code: a pattern, an `about`, and for JSON a `schema`.

   ```json
   "data": {
     "days/*.json":   { "about": "One day's notes, oldest first; the file's name is the day", "schema": { … } },
     "settings.json": { "about": "Its settings", "schema": "schemas/settings.json" },
     "pages/**/*.md": { "about": "One page, in Markdown" }
   }
   ```

   A pattern is a path in `data/`: `*` is any name, `**/` any folders. A schema is JSON Schema,
   inline or a file in the app's folder: `type`, `properties`, `required`, `additionalProperties`,
   `items`, `enum`, `const`, `minItems`/`maxItems`, `uniqueItems`, `minLength`/`maxLength`,
   `pattern`, `format` (`date`, `time`, `date-time`, `email`, `uri`), `minimum`/`maximum`,
   `anyOf`/`oneOf`, `$ref` to `#/$defs/…`, and `description`. `pyl apps check` says if it uses
   anything else. Put `description` on fields whose meaning isn't plain from their name.
   Once `data` is there, a file in `data/` that matches no pattern is an error.
3. **It's checked, like a compiler.** After an agent edits files in `data/`, Pylon checks each
   one it changed against its schema, then runs the app's own `checkData` if it has one, and tells
   the agent what's wrong until it's fixed. For rules a schema
   can't say (a file's name, an id another file must have), functions.js exports:

   ```js
   exports.checkData = async ({ files }, ctx) => [ /* what's wrong, a line each */ ];
   ```

   It isn't one of its functions (not in `app.json`), it gets every file in `data/`, and it only
   reads. A function's own `ctx.data.write` gets the schema check too, and throws if it doesn't fit.
4. **Its page shows changes from outside.** Read data when it's needed; keep no copy that a save
   would write back over someone else's edit. A page that listens for `data.changed` reads again
   itself (keeping what the person was typing); one that doesn't is reloaded. Also where it's open on a
   device that uses this Pylon (docs/DEVICES.md).
5. **Functions stay conveniences:** each reads the files fresh, does one thing, and writes them
   back. `pyl apps files <cmd>` gives an agent the folder and each file's `about` and shape.
6. **What runs on its own isn't trusted from data alone.** If something runs without the user
   (a schedule, a trigger) and does what a file in `data/` says, it waits for the user to keep that
   file's version, recorded outside `data/` where agents can't write (as Dashboards does for its
   tiles). Apps don't run on their own yet; until they do, an app doesn't act on its data unattended.

## Sharing

### An app

Sharing an app gives a link: anyone with it can install the app
(src/app-share.js, over the share relay in docs/SHARING.md).

- **What goes:** its files (not `data/`, `assets/` or `.pylon/`), up to 700 KB, and what it is:
  name, version, roles, and the version of Pylon's app framework it needs (`APPS_API`).
- **Installing:** the card shows the roles, each with a pick from their connections of that kind.
  It runs on their Mac, with their data. A command they already have gets their name after it
  (`tally-alex`). `.pylon/shared.json` says whose it is.
- **Updates:** each version you publish goes to everyone who has it. One that needs nothing new
  comes in by itself. One with a new role (or a role that now changes things) asks first (so does one over an app you changed here: a copy of yours is kept), and
  one that needs a newer Pylon waits; until then they keep the version they have.
- **Guests only receive.** They can't share it on, and their changes don't go back.
- **Stop sharing:** they keep the version they have, without updates.

### Its items (not yet)

An item is whatever `ctx.items` keeps under one id: a day's standup, one review, one board.
`pylon.share(button, item)` will open the Share card for it; changes travel as named values, like
Sheets, and every open page gets `item.changed`. Accepting one installs the app as above.

## The catalog

Pylon's own apps (Calendar, Files, Sheets, Notes, Designs, Videos, Dashboards) are bundled and
always there. Apps made later come from the catalog: a GitHub repo that Pylon reads (src/catalog.js).

- **The repo:** `apps/<id>/` holds each app (its folder, as above) and a `catalog.json`:
  `{ "v": 3, "blurb": "One line for people", "cat": "Work", "notes": "What's new", "icon": "icon.svg" }`.
  `dist/` is what Pylon reads: `index.json`, `index.json.sig` and each app's bundle.
- **Signed:** `node bin/pylon-catalog.js keygen <private-key-file> --url <dist address>` makes the
  signing key once. The private key stays on your Mac, never in a repo; the public key and the
  address go in `src/catalog-config.json`, which Pylon ships with. Until it has both, there's no catalog.
- **Publishing:** `node bin/pylon-catalog.js build <repo> --key <private-key-file>` checks each app,
  writes its bundle and signs a new index; push `dist/`. Pylon checks the index's signature and each
  bundle's hash, so only what you signed installs.
- **Getting one:** the Apps page's Get more lists the catalog's apps you have in no workspace. Get puts
  one in the workspace shown; one that uses connections shows the Install card first: the roles, each
  with a pick from their connections. It installs in the workspace's Apps folder; `.pylon/catalog.json` says which catalog app and version.
- **Updates:** Pylon looks once a day (and when All apps opens, at most hourly). Like a shared app's,
  a version that needs nothing new comes in by itself; one with a new role, one over an app you changed (a copy of yours is kept), or one that needs a
  newer Pylon, waits for a yes when the app is opened.
- **Removing:** Remove… in its sidebar menu deletes it, data and all; it can be got again.

## What agents see

`pyl help` lists Pylon's apps and every app installed in the task's workspace (built here, shared
or from the catalog), a line each from `app.json`'s `about`; `pyl list` has them too, and
`pyl help all` includes each one's own help. `pyl <cmd> help` has an app's commands and its
files, which `pyl apps files <cmd>` opens to editing. Installing or
removing an app changes these at once.

## Heavy apps

The page is a Chromium page: WebGL, WebGPU, WASM, workers, audio and gamepads all work there, at full
frame rate. An app asks for the powers it needs, and the page gets only those:

| `needs` | allows |
| --- | --- |
| `wasm` | WebAssembly (Draco and meshopt decoders, physics engines) |
| `workers` | Web Workers, `blob:` ones too |
| `webgpu` | WebGPU |
| `net` | fetching public web addresses (no cookies, no connections) |
| `audio` | sound without a click first |
| `pointer-lock`, `fullscreen`, `gamepad` | what a game needs |
| `keys` | ⌘W, the arrows and the like go to the app while it has focus (⌘Q and ⌘, stay Pylon's) |
| `commands` | functions may run programs (a Blender command line); asks the user each time |
| `web` | functions may read public web pages: `ctx.web.page(url)` (title, text, links, and `pics`: each linked picture with its link) and `ctx.web.fetch(url, { from })` (bytes), in Pylon's hidden browser, several at once |
| `image` | functions may make pictures with the person's own image sign-in (OpenAI through Codex, or Nano Banana through Antigravity; Settings › AI): `ctx.image.make(prompt, { file, size, like })` and `ctx.image.edit(file, change, { file })`. Files are in `data/` (default `images/image-<time>.png`; an edit goes next to the one edited as `<name>-edited.png`); `like` and the file edited are in `data/` too. Gives `{ file, url, by, ms }`: the page shows it at `url` (`/_data/<file>`). Tens of seconds each, on the person's plan: make one when the person asks for it, not on a schedule |
| `ai` | functions may ask a model for one answer, with no tools: `ctx.ai.ask(prompt, { system, json, images })` (Sonnet at low effort; `json: true` parses the reply; `images`: `[{ label, data }]` with picture bytes, sent with the prompt). For choosing and judging, like which search results fit. Claude Code only |
| `seller` | functions may look at what the seller of Pylon's own services sees: `ctx.seller.get('identity' \| 'payment' \| 'cloud', '/seller…')` gives the JSON answer (`/seller` says what there is). Looking only, signed in by Pylon with the user's Pylon account, and no function sees the pass. Any other account gets “This account isn’t a seller”. Only for an app made in this Pylon: a shared one or one from the catalog gets nothing, an app with it can't be shared, and a guest's job can't use it. Where somebody the user shares agents with has had one at work, a new or changed one first needs the user's yes, on a card. It's about people, so don't log it or keep it in `data/`. Its errors: below |

**Errors of `ctx.seller`** have a fixed word, `err.code`, beside their sentence. Go by the word: a sentence may be reworded.
Only the function gets it: to show something of its own on the page, catch the error and give back the word.

| `err.code` | what it means |
| --- | --- |
| `signed_out` | nobody is signed in to a Pylon account |
| `invalid_scope` | this account isn't a seller |
| `off` | that service, or the Pylon account, isn't set up here |
| `down` | no answer now: try again later |
| `wrong_answer` | the answer couldn't be read |
| `misuse` | the service or the path isn't one there is to ask |
| `asked`, `declined`, `busy` | the user has a card for it; they said no; they're asked once no agent works for somebody else |
| `changed`, `old_page` | its files changed: call the function again; load the page again |
| `not_allowed` | not an app, or not a call, that may have these |
| `failed` | something else went wrong in Pylon |
| another one | the service's own word for its no, with `err.status` (`refused` when it gave none) |

- **Assets** are the user's files: the builder asks for them, and the user drops them on the app's
  page or names a path. They're streamed with range requests. Loaders that fetch a whole file
  still work, but should show progress.
- **Room.** Expand and Open in new window give it the whole window or a second screen.
- **Frames.** A hidden page gets no animation frames, so a game pauses when it's not shown. Aim for
  60 fps at the normal window size, unless the design says otherwise.
- **Heavy work** goes in the page's workers or WASM. Functions are for data and connections. A page
  saving a picture sends the bytes once; that's fine.

## Look

- **Use `page.css`.** Its variables give Pylon's colors, type and dark mode. No colors of an app's
  own for text or surfaces. It has no classes: name yours as you like.
  - Surfaces: `--bg` (page), `--panel`, `--raise` (cards, your messages), `--deep` (fields), `--chip`.
  - Lines: `--line`, `--line2`, `--line3` (faint to strong); `--hover`, `--soft` (fills).
  - Text: `--text`, `--strong`, `--dim`, `--faint`; on a filled button, `--on-text` (on `--text`)
    or `--on-ember` (on `--ember`).
  - Accent: `--ember` (Pylon's orange), `--ember-soft`; states: `--ok`, `--bad`.
  - Type: `--fs` (13px), `--mono`.
- **Width.** It works from 480px wide (beside a task) up to the whole window.
- **The bar.** Pylon draws it over the page: the app's name, who made it, and Comment (in its own
  tab, and beside a task, where its actions and menus go too: `pylon.frame`). The page shows no
  header of its own.
- **No forms for making things.** People ask an agent, which calls the app's functions; the page
  shows the result. Keep only what a person must do by hand (pick, approve, draw).
- **Dense and plain.** Copy follows Pylon's: clear, short, sentence case, verbs on buttons, no line
  that isn't needed.

## Building one

An agent builds it. Before it designs anything, it reads this file and a template app.

**Agents do the work; people look and decide.** In Pylon, a person asks an agent in a task, and
the agent does it with `pyl` and the app's files. So an app's page is for seeing the result,
picking between options, approving and asking for a change, not a tool full of controls for
making things by hand. Each control on the page should be something only the person can do.
Where making something needs a human hand (drawing, dragging), say so in the design and keep it
to that.

It asks about each part an app can have:

1. **What it's for**, in a line, and who uses it: just you, or people you share it with.
2. **What agents do with it.** These become its functions and `pyl` commands, on top of its files.
3. **What the person sees and decides:** what they look at, pick, approve or ask to change.
4. **What it keeps:** each kind of file in `data/`, what one holds and its shape (its `data` in
   `app.json`). An agent should be able to make any change by editing them.
5. **Which connections** it uses, and whether it only reads or also changes things. If one isn't
   connected yet, say so plainly: what it's for, and that the user adds it.
6. **What happens on its own:** a schedule, events, notifications.
7. **How heavy it is:** a list or a form, or a 3D scene or a game. That sets its `needs`, and any
   files you'll provide.
8. **Its pictures.** Photos and illustrations are real pictures, in the design (`pyl designs
   picture`) and in the app: ones it ships with are made once (`pyl image make`) into `page/`,
   small (a JPEG under 150 KB); ones it makes for people as it's used come from `ctx.image`
   (`needs: ["image"]`). Its icon stays a flat glyph.

**Start small.** If the app is big, the design names a first version: the smallest part that's
useful on its own. The rest is listed as later, and built once the first is in use.

It writes the answers as the design, then builds:

- **A spec artboard:** what it's for, what agents do, what the person decides, its files, its
  functions, its connections, and the first version.
- **Its home screen first:** what opens when the person clicks the app in the sidebar. Most
  often a list of its projects or files: each one's name, state (working, needs you, done) and
  when it last changed, what needs the person first, and how a new one starts (an agent makes
  it; the page may take a line of brief). An empty home, before there's anything, too.
- **An artboard per screen.** Home, each main screen, and the screens people use while an agent
  works: `pyl designs write <design> "<screen>" --file page.html`. The file is only the app's own
  page: never draw Pylon's sidebar, bar, or a task's conversation around it.

Each "ask for a change", "approve" or "new" on the page hands the request to an agent with
`pylon.agent.ask` (see Asking an agent), naming the files it's about, and shows it as that section
says: a ring on the part while it's made, nothing else on the page.

To ask whether to build it, the builder asks "Build it?" with one option, Build it: the user
types what to change in the same answer, so there's no second round trip.

An app is made or changed in a task, as anything else is: there's no builder of its own. In any
task, pyl apps new <cmd> makes it in `<workspace>/Apps/<cmd>`, live from the start; pyl apps check,
shot and play try it, and its page opens beside the task for the person to look at and point at.

Between two calls of play the page stands still: `requestAnimationFrame` waits for the next call, so
pages left open don't take the graphics card from the others. Timers and the clock go on, so cap the
time step (`Math.min(dt, 0.1)`), as for any tab that was hidden. All pages share one graphics process: compile
shaders with `createRenderPipelineAsync` (three's `renderer.compileAsync`), a few at a time, as many
at once the other way keep every page from starting until they're done. When WebGPU has stopped answering
(`requestAdapter()` never comes back), play starts the graphics process again as it opens the page
(`--new` to open it again), 8 times an hour at most, and says so;
`pyl pylon log --grep gpu` has what it was busy with. That ends the 3D of every open page:
a played one says so in its next call, and the user is told to reload an app that looks frozen.

### Testing

The tester gets this file, the design and the running app, and checks:

- it does what the design says, screen by screen;
- `pyl <cmd> help` matches its functions, and each function works from `pyl`, with good and bad
  arguments;
- `change` and `danger` functions ask, and it calls nothing outside `uses`;
- it uses the bar beside a task, and has no header of its own there;
- it works at 480px and full width, and in dark mode;
- its events fire, and its schedule is set;
- its `data/` files can be edited directly: the page shows an edit, a bad one is reported by
  `pyl check-edits`, and every file there matches its `data` in `app.json`;
- shared: a change made as a second person shows on the first one's open page;
- for heavy apps: it draws, holds its frame rate, and its controls respond.

## Not in the first version

- an app store, or apps across workspaces
- apps calling other apps' functions directly (agents can, through `pyl`)
- a guest changing a shared app's code

## How functions are kept in

Each app's functions run in a process of their own, started with Node's permission model (no
files, no programs, no workers) and in a macOS sandbox with no network. functions.js runs in a
context with nothing from Node and no code made from strings; it reaches files, connections and
Pylon only through `ctx`, which Pylon answers. A function marked `read`, or a role with `read`
access, can only read: its connection refuses anything else.
