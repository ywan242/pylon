'use strict';
// Connections: the websites, APIs and SSH hosts Pylon signs in to for agents. Each has a
// memo (Markdown: before you start, map, functions, pitfalls) and tasks. Secrets live in the vault.
const EventEmitter = require('events');
const fs = require('fs');
const KEEP = require('./keep');
const { StepFile } = require('./stepfile');
const path = require('path');
const crypto = require('crypto');

const KINDS = ['web', 'api', 'ssh', 'app'];
const SECTIONS = { before: 'Tips', map: 'Where things are', functions: 'Functions', pitfalls: 'Pitfalls' };
// Headings a memo had before (agents add with tip and where now): read as the new ones, and saved so.
const OLD_HEADS = [['## Before you start', '## Tips'], ['## Map', '## Where things are']];
const ORDER = ['before', 'map', 'functions', 'pitfalls'];

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'connection';
const hostOf = (u) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };

// With no name given, one from the address: the host for a website or an SSH host, and the host
// with "API" for an API (unless the host already says api). Commands use it without the domain's
// ending: admin.example.com → pyl web admin-example.
function hostPort(u) { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'https://' + u).host.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } }
// Pylon's own apps: their names, a line for people (blurb; about is for agents), and icons (a rounded square, like a site's). An essential app is
// always there (added at start, never removed, nothing to add).
const appIcons = require('./app-icons');
const { HERE } = require('./where');
const APPS = {
  calendar: { essential: true, blurb: 'Events, deadlines and agent work on a schedule', cmd: 'calendar', about: 'Your calendar: dates, deadlines and events; its Agents calendar shows agents’ timer hooks (pyl hooks)', name: 'Calendar', icon: '' },
  files: { essential: true, blurb: 'Your documents: search, read and ask them', cmd: 'files', about: 'Your documents (PDFs, Word, slides, spreadsheets): search, read and ask them; files worth keeping go here', name: 'Files', icon: '' },
  sheets: { essential: true, blurb: 'Spreadsheets with formulas', cmd: 'sheet', about: 'Spreadsheets: tables, lists of records and reports go here, with formulas', name: 'Sheets', icon: '' },
  designs: { essential: true, blurb: 'Screens and layouts to look at and comment on', cmd: 'designs', about: 'Designs: screens and layouts you draw as HTML for the user to look at and give feedback on', name: 'Designs', icon: '' },
  dashboards: { essential: true, blurb: 'Live numbers and charts from your connections', cmd: 'dashboards', about: 'Dashboards: live tiles (numbers, charts, tables) from the user\'s connections and sheets, refreshed by Pylon', name: 'Dashboards', icon: '' },
  videos: { essential: true, blurb: 'Videos agents edit, to play and comment on', cmd: 'video', about: 'Videos: agents cut and edit videos (a short, a product demo, a long recording) for the user to play and comment on', name: 'Videos', icon: '' },
  builder: { essential: true, blurb: 'Apps made for Pylon', cmd: 'apps', about: 'Apps made for Pylon: an agent makes or changes one in any task with pyl apps (its page, functions and data)', name: 'Apps', icon: '' },
  cards: { essential: true, blurb: 'Your cards, and what agents may pay with them', cmd: 'cards', about: 'Your saved payment cards and the limits you set: agents pay at a checkout with pyl web <conn> pay (you say yes each time), never by typing a number', name: 'Cards', icon: '' },
  notes: { essential: true, blurb: 'Notes you and agents write', cmd: 'notes', about: 'Your notes: summaries, plans and write-ups go here', name: 'Notes', icon: '' },
};
// Their icons: Pylon's own glyphs (ui/system/icons.json), a large and a small drawing.
for (const [id, a] of Object.entries(APPS)) { a.icon = appIcons.uri(id) || a.icon; a.iconSmall = appIcons.uri(id, true); }
const isEssential = (c) => !!(c && c.kind === 'app' && APPS[c.app] && APPS[c.app].essential);
// A server's address as ssh is given it. A host or a user that begins with "-" would be one of ssh's own options, and some of
// those run a command on this Mac.
function serverAt(x) {
  const host = String(x.host || '').trim(), user = String(x.user || '').trim(), port = Number(x.port || 22);
  if (!/^[a-z0-9._][a-z0-9._-]*$/i.test(host)) throw new Error('Give the SSH host, like 10.0.4.21 or prod.example.com.');
  if (/^-|[^\S ]|\p{Cc}/u.test(user)) throw new Error('Give the user you sign in as, like ubuntu: on one line, not beginning with “-”.'); // (“Ann Lee” is one, on Windows)
  if (!(Number.isInteger(port) && port > 0 && port < 65536)) throw new Error('The port is a number from 1 to 65535.');
  return { host, user, port };
}
// The workspaces a connection is in: Pylon's apps are in every one; a connection from before
// workspaces is in the first (workspaces.js).
const wsOf = (c) => (c && Array.isArray(c.ws) && c.ws.length ? c.ws : ['personal']);
const inWs = (c, ws) => !!c && (c.kind === 'app' || wsOf(c).includes(ws));
function nameFor(kind, spec) {
  if (kind === 'web') return hostPort(spec.url || '');
  if (kind === 'api') { const h = hostPort(spec.baseUrl || ''); return h && !/^api\./.test(h) ? h + ' API' : h; }
  return String(spec.host || '').trim();
}
const idFor = (name) => slug(String(name).replace(/\.[a-z]{2,6}(?=$|[\s:])/i, ''));

// A memo line's words, to tell repeats apart from lines that only share a topic.
const STOP = new Set('the and for with then that this from into when your you are is it to of on in a an or be not if by as at use pyl web'.split(' '));
const words = (s) => new Set(String(s).toLowerCase().replace(/\(tested [^)]*\)|\(not tested\)/g, '').split(/[^\p{L}\p{M}\p{N}/._-]+/u).filter((w) => w.length > 2 && !STOP.has(w)));
// A line without its punctuation, to find the same one twice: letters of every script count, and signs
// that say something (+, <, €, %, an emoji). One of punctuation only is compared as it is.
const norm = (s) => {
  const t = String(s).normalize('NFC').toLowerCase().replace(/\(tested [^)]*\)|\(not tested\)/g, '');
  return t.replace(/[^\p{L}\p{M}\p{N}\p{Sm}\p{Sc}\p{So}%#]+/gu, ' ').trim() || t.trim();
};

// Keeps a memo free of repeats, section by section: one entry per function (the newest, or the
// tested one when the newest wasn't tried), one of each line Pylon keeps up to date
// (“… (noted by Pylon …”), no line twice, and no line that another one already says in full.
function tidy(md) {
  const lines = md.split('\n');
  const drop = new Set();
  let start = 0;
  const section = (from, to) => {
    const items = [];
    for (let i = from; i < to; i++) if (lines[i].startsWith('- ')) items.push(i);
    const fn = (i) => (/^- `([^`]+)`:/.exec(lines[i]) || [])[1];
    const noted = (i) => (/^- (.+?) \(noted by Pylon/.exec(lines[i]) || [])[1];
    const groups = new Map();
    for (const i of items) {
      const k = fn(i) ? 'f:' + fn(i) : noted(i) ? 'g:' + noted(i) : 'l:' + norm(lines[i]);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(i);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      // Keep the newest (the last written); a tested function beats a newer untried one.
      let keep = g[g.length - 1];
      if (/\(not tested\)\s*$/.test(lines[keep])) keep = [...g].reverse().find((i) => /\(tested [^)]*\)\s*$/.test(lines[i])) ?? keep;
      lines[g[0]] = lines[keep];
      for (const i of g.slice(1)) drop.add(i);
    }
    // A plain line that a longer one in the same section already says word for word.
    const plain = items.filter((i) => !drop.has(i) && !fn(i) && !noted(i));
    for (const i of plain) {
      const a = norm(lines[i]);
      if (a.length >= 12 && plain.some((j) => j !== i && !drop.has(j) && norm(lines[j]).length > a.length && (' ' + norm(lines[j]) + ' ').includes(' ' + a + ' '))) drop.add(i);
    }
  };
  for (let i = 0; i <= lines.length; i++) {
    if (i === lines.length || /^## /.test(lines[i])) { section(start, i); start = i + 1; }
  }
  return lines.filter((l, i) => !drop.has(i)).join('\n').replace(/\n{3,}/g, '\n\n');
}

class Connections extends EventEmitter {
  // connsDir: the connections' own folders (~/Pylon/Connections), where each memo is a file, MEMO.md,
  // that agents read and edit directly.
  // goesOn(task): its agent was left at work, and is taken up again (run-main.js, takeUp).
  constructor(dir, connsDir, goesOn) {
    super();
    this.dir = dir;
    this.connsDir = connsDir || path.join(dir, 'Connections');
    this.file = path.join(dir, 'connections.json');
    this.tasksFile = path.join(dir, 'tasks.json');
    this.items = KEEP.readJson(this.file, [], KEEP.isList);
    // A memo edited as a file (by an agent, or the user): its pages show it.
    try {
      fs.mkdirSync(this.connsDir, { recursive: true });
      KEEP.watch(this.connsDir, { recursive: true, want: (f) => !f.includes('/') }, (ev, f) => {
        const m = /^([^/\\]+)[/\\]MEMO\.md$/.exec(String(f || ''));
        if (m && this.get(m[1])) this.emit('memo', m[1]);
        // connection.json edited (its name, about, workspaces, mail): Pylon applies it (connections-main.js).
        const j = /^([^/\\]+)[/\\]connection\.json$/.exec(String(f || ''));
        if (j && this.get(j[1])) { const d = this.readInfo(j[1]); if (d && JSON.stringify(d) !== JSON.stringify(this.info(this.get(j[1])))) this.emit('info', j[1], d); }
      });
    } catch (e) { /* no watching: pages show it when opened */ }
    // Memos from before, in the data folder: moved into their connection's folder.
    const old = path.join(dir, 'memos');
    for (const c of this.items) {
      const from = path.join(old, slug(c.id) + '.md'), to = this.memoPath(c.id);
      if (!fs.existsSync(from) || fs.existsSync(to)) continue;
      try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); fs.renameSync(from, from + '.moved'); } catch (e) { console.error('Moving the memo of', c.id, e.message); }
    }
    // An app's icon is always Pylon's current one (it was saved with the app when added).
    for (const c of this.items) if (c.kind === 'app' && APPS[c.app]) { c.icon = APPS[c.app].icon; c.iconSmall = APPS[c.app].iconSmall; if (c.app === 'builder') c.name = APPS.builder.name; }
    // And where it is, as it is now: a Mac's Pylon may have been brought back on a server.
    for (const c of this.items) if (c.kind === 'app' && /^On (this Mac|your server)$/.test(c.stateNote || '')) c.stateNote = `On ${HERE}`;
    this.tasks = KEEP.readJson(this.tasksFile, [], KEEP.isList);
    // Each task keeps its steps in a file of its own, agents/<id>.json here, with what changed since
    // beside it (stepfile.js); tasks.json holds the rest of it. Steps still in tasks.json (from a Pylon that kept them
    // there, or whose file couldn't be written) go to their files at once.
    this.stepsDir = path.join(dir, 'agents');
    this.stepsOn = new Map(); // task id → its StepFile
    this.stepsUnread = new Map(); // a task whose steps file couldn't be read → the empty list it has instead
    this.stepsSaid = new Map(); // task id → its list of steps as last written (a step added or changed makes a new list)
    this.stepsFailed = 0; // how many files couldn't be written the last time (said when it changes)
    let inOne = false;
    for (const t of this.tasks) {
      if (Array.isArray(t.steps)) { inOne = true; t.steps = this.goneOn(t); continue; }
      const none = [];
      t.steps = this.stepsAt(t.id).read(none);
      if (t.steps === none) this.stepsUnread.set(t.id, none); else this.stepsSaid.set(t.id, t.steps);
    }
    // Once, before the steps first leave it: the tasks with all of theirs.
    if (inOne && !fs.existsSync(this.tasksFile + '.before-steps')) { try { fs.copyFileSync(this.tasksFile, this.tasksFile + '.before-steps.tmp'); fs.renameSync(this.tasksFile + '.before-steps.tmp', this.tasksFile + '.before-steps'); } catch (e) { console.error('Keeping a copy of the tasks:', e.message); } }
    // Once, before agents first change it: the tasks as they were.
    if (this.tasks.length && !fs.existsSync(this.tasksFile + '.before-agents')) { try { fs.copyFileSync(this.tasksFile, this.tasksFile + '.before-agents'); } catch (e) { /* none yet */ } }
    // A task that was running when the app closed didn't finish: stopped, with what it was in the
    // middle of (a command, a wait for a sign-in) ended too, and marked so its page offers to go on.
    let cut = false;
    for (const t of this.tasks) {
      if (t.run) {
        if (goesOn && goesOn(t)) { if (t.status === 'needs') { t.status = 'running'; delete t.waiting; cut = true; } continue; } // (what it waited for, its command asks again)
        t.run = ''; cut = true;
      }
      if (t.status !== 'running' && t.status !== 'needs') continue;
      // It was at rest, with a question open: that comes back (main's openAsks).
      if (t.status === 'needs' && t.waiting === 'question' && (t.open || []).length && !(t.steps || []).some((st) => st.state === 'run')) { t.status = 'done'; delete t.waiting; cut = true; continue; }
      this.cutOff(t);
      cut = true;
    }
    // (A disk that can't be written now doesn't keep Pylon from opening: tried again in a moment.)
    if (cut || inOne) { this.tasksT = 1; try { this.flushTasks(); } catch (e) { console.error('Saving tasks:', e.message); this.saveTasks(); } }
    // A region or service saved as "true" (pyl add read --region without its value, before that
    // was fixed): dropped, so they come from the address again.
    let fixed = false;
    for (const c of this.items) if (c.auth) for (const k of ['region', 'service']) if (c.auth[k] === 'true' || c.auth[k] === true) { delete c.auth[k]; fixed = true; }
    // A mark of who signed in, kept for a short while: it's in memory only now (signed-as.js).
    for (const c of this.items) if ('signedAs' in c) { delete c.signedAs; fixed = true; }
    if (fixed) KEEP.writeJson(this.file, this.items, { mode: 0o600 });
  }

  // Its agent was cut off with Pylon. For going on by itself (main's resumeInterrupted): what it was waiting on, and the
  // commands cut off midway (they may or may not have done their work).
  cutOff(t) {
    t.cut = { at: Date.now(), who: (t.turnOf || {}).id || '', waiting: t.waiting || '', cmds: (t.steps || []).filter((st) => st.state === 'run' && st.cmd).map((st) => String(st.cmd).slice(0, 300)).slice(-3) };
    t.status = 'stopped';
    t.interrupted = true;
    delete t.waiting;
    for (const st of t.steps || []) if (st.state === 'run') st.state = 'error', st.out = (st.out ? st.out + '\n' : '') + 'Pylon restarted.';
    this.stepsSaid.delete(t.id); // altered in place
  }

  save() { KEEP.writeJson(this.file, this.items, { mode: 0o600 }); this.writeInfos(); this.emit('change'); }

  // What anyone may change about a connection by editing a file: ~/Pylon/Connections/<id>/
  // connection.json, with its name, what it's for, and the workspaces it's in. Its address, keys
  // and approval rules stay in Pylon's data folder (changed through pyl or its page), so an edit
  // can't send a key somewhere else or take an approval away.
  infoPath(id) { return path.join(this.connsDir, String(id), 'connection.json'); }
  info(c) { return Object.assign({ name: c.name, about: c.about || '', workspaces: wsOf(c) }, (c.mail || []).length ? { mail: c.mail } : {}); } // mail: src/mail-box.js
  readInfo(id) { try { const d = JSON.parse(fs.readFileSync(this.infoPath(id), 'utf8')); return d && typeof d === 'object' ? d : null; } catch (e) { return null; } }
  writeInfos() {
    for (const c of this.items) {
      if (c.kind === 'app') continue;
      const f = this.infoPath(c.id), body = JSON.stringify(this.info(c), null, 2) + '\n';
      try { if (fs.readFileSync(f, 'utf8') === body) continue; } catch (e) { /* not yet */ }
      try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); } catch (e) { console.error('connection.json of', c.id, e.message); }
    }
  }
  // Said at once, written at most once a second: a task at work changes several times a step, and
  // every task is in the one file. flushTasks writes what waits (Pylon calls it as it quits).
  saveTasks() {
    if (!this.tasksT) this.tasksT = setTimeout(() => { try { this.flushTasks(); } catch (e) { console.error('Saving tasks:', e.message); this.saveTasks(); } }, 800);
    this.emit('tasks');
  }
  flushTasks() {
    if (!this.tasksT) return;
    clearTimeout(this.tasksT); this.tasksT = null;
    const gone = this.trimTasks();
    this.wrote = 0; this.wroteSteps = 0; // bytes, for Pylon's meter: all, and steps
    // The steps first, then the rest: cut off in between, tasks.json still has what it had.
    // One file that can't be written holds up nothing else: that task's steps stay in tasks.json.
    const failed = new Set();
    let why = '';
    for (const t of this.tasks) {
      const said = t.steps || [];
      if (this.stepsSaid.get(t.id) === said || (this.stepsUnread.has(t.id) && this.stepsUnread.get(t.id) === said)) continue; // (not read: its file is tried again next time)
      const f = this.stepsAt(t.id);
      try {
        if (!this.stepsSaid.has(t.id)) { fs.mkdirSync(this.stepsDir, { recursive: true }); this.keepOther(f.file, said); }
        const n = f.save(said, this.stepsSaid.get(t.id));
        this.wrote += n; this.wroteSteps += n;
        this.stepsSaid.set(t.id, said); this.stepsUnread.delete(t.id);
      } catch (e) { failed.add(t); why = e.message; }
    }
    if (failed.size && failed.size !== this.stepsFailed) console.error(`Saving the steps of ${failed.size} tasks (${[...failed][0].id}…), kept in tasks.json:`, why);
    this.stepsFailed = failed.size;
    const all = JSON.stringify(this.tasks.map((t) => (failed.has(t) ? t : Object.assign({}, t, { steps: undefined }))));
    this.wrote += all.length;
    KEEP.write(this.tasksFile, all, { mode: 0o600 });
    for (const t of gone) { this.stepsSaid.delete(t.id); this.stepsUnread.delete(t.id); this.stepsAt(t.id).drop(); this.stepsOn.delete(t.id); }
  }
  // As Pylon quits: what waits is written, and each conversation is one file again (an older Pylon
  // reads only that one).
  closeTasks() {
    this.flushTasks();
    for (const t of this.tasks) this.foldSteps(t);
  }
  // Saved already, in two files: now in one. (Couldn't be: they stay as they are, and it's tried again.)
  foldSteps(t) {
    const f = this.stepsOn.get(t.id);
    if (!f || !f.logged || this.stepsSaid.get(t.id) !== t.steps) return;
    try { const n = f.whole(t.steps); this.wrote += n; this.wroteSteps += n; } catch (e) { console.error('Saving the steps of', t.id, e.message); }
  }
  // A task's steps in tasks.json, or its file's when that goes on from them (tasks.json couldn't be
  // written after the file was).
  goneOn(t) {
    const was = fs.existsSync(this.stepsFile(t.id)) ? this.stepsAt(t.id).read(null) : null;
    return Array.isArray(was) && t.steps.length && was.length > t.steps.length && t.steps.every((x, i) => x.kind === was[i].kind && (x.at || 0) === (was[i].at || 0) && (x.text === was[i].text || i === t.steps.length - 1)) ? was : t.steps;
  }
  // A file already there that these steps don't go on from (it couldn't be read when they began) is
  // set aside, not written over.
  keepOther(f, said) {
    let was;
    try { was = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return; }
    if (Array.isArray(was) && (!was.length || (was.length <= said.length && (was[0].at || 0) === (said[0].at || 0) && was[0].kind === said[0].kind))) return;
    fs.renameSync(f, `${f}.other-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`);
  }
  stepsAt(id) { let f = this.stepsOn.get(id); if (!f) this.stepsOn.set(id, f = new StepFile(this.stepsFile(id))); return f; }
  stepsFile(id) { return path.join(this.stepsDir, String(id).replace(/[^\w-]/g, '') + '.json'); }
  // The user's own tasks are kept, all of them. Ones nobody opened by hand (a trigger's runs, an
  // app's quick jobs) are kept to the latest 300, by when they last did something.
  trimTasks() {
    const auto = this.tasks.filter((t) => (t.hidden || t.byTrigger) && !t.improve && !['running', 'needs'].includes(t.status) && !(t.queue || []).length);
    if (auto.length <= 300) return [];
    const go = new Set(auto.sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0)).slice(300));
    this.tasks = this.tasks.filter((t) => !go.has(t));
    return [...go];
  }

  list() { return this.items.slice(); }
  get(id) { return this.items.find((c) => c.id === id) || null; }
  // (only: of which ones, when not of all)
  find(nameOrId, only) {
    const q = String(nameOrId || '').trim().replace(/^@/, '').toLowerCase();
    const l = only ? this.items.filter(only) : this.items;
    // Spaces, dashes and the like don't matter; letters of every script do (a slug keeps only a-z).
    const bare = (s) => String(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, ''), like = bare(q);
    return l.find((c) => c.id === q) || l.find((c) => c.name.toLowerCase() === q) || (like && l.find((c) => bare(c.name) === like)) || null;
  }

  // The website connection a page belongs to, by its host (a subdomain belongs too).
  forUrl(url) {
    const h = hostOf(url);
    if (!h) return null;
    const all = this.items.filter((c) => c.kind === 'web' && (c.hosts || []).some((x) => h === x || h.endsWith('.' + x)));
    // Another account of a site (its own cookie store) has its own tabs; any other page of the site is the first's.
    return all.find((c) => !c.partition) || all[0] || null;
  }
  // The connection a page in a store of its own belongs to: the one at that address (the closest: calendar.google.com before google.com), else the first there.
  ofStore(partition, url) {
    const h = hostOf(url), all = this.items.filter((c) => c.partition === partition);
    const fits = (c) => Math.max(0, ...(c.hosts || []).filter((x) => h && (h === x || h.endsWith('.' + x))).map((x) => x.length));
    return all.reduce((a, b) => (fits(b) > fits(a) ? b : a), all[0]) || null;
  }
  // The cookie store of a connection's pages: its own for a second account of a site, else the shared one ('').
  partitionOf(id) { const c = this.get(id); return (c && c.partition) || ''; }

  add(spec) {
    const kind = String(spec.kind || '');
    if (!KINDS.includes(kind)) throw new Error('A connection is a website (web), an API (api) or an SSH host (ssh).');
    // One of Pylon's own apps (Notes): kept on this Mac, nothing to sign in to.
    if (kind === 'app') {
      const app = APPS[spec.app];
      if (!app) throw new Error('No such app.');
      const have = this.items.find((c) => c.kind === 'app' && c.app === spec.app);
      if (have) return have;
      const c = { id: spec.app, name: app.name, kind, app: spec.app, created: Date.now(), icon: app.icon, iconSmall: app.iconSmall, state: 'ok', stateNote: `On ${HERE}` };
      this.items.push(c);
      this.save();
      this.memo(c.id);
      return c;
    }
    const name = String(spec.name || nameFor(kind, spec)).trim().slice(0, 60);
    if (!name) throw new Error(kind === 'web' ? 'Give the website’s address, like admin.example.com.' : kind === 'api' ? 'Give the API’s base URL, like https://api.example.com/v1.' : 'Give the SSH host, like deploy@10.0.4.21.');
    const base = spec.id ? slug(spec.id) : idFor(name);
    let id = base;
    for (let n = 2; this.get(id); n++) id = base + '-' + n;
    // Two connections never share a name: the second is "<name> 2", like its id.
    let shown = name;
    for (let n = 2; this.items.some((c) => c.name.toLowerCase() === shown.toLowerCase()); n++) shown = `${name} ${n}`;
    const c = { id, name: shown, kind, created: Date.now() };
    if (Array.isArray(spec.ws) && spec.ws.length) c.ws = spec.ws.map(String);
    if (String(spec.usedFor || '').trim()) c.usedFor = String(spec.usedFor).trim().slice(0, 200);
    if (kind === 'web') {
      const url = /^[a-z]+:\/\//i.test(spec.url || '') ? spec.url : 'https://' + String(spec.url || '').trim();
      if (!hostOf(url)) throw new Error('Give the website’s address, like admin.example.com.');
      // A site that has a connection already: this one is another account, with a cookie store of
      // its own, so signing in here leaves the other signed in as it was.
      // (shared: Pylon's own, in the shared store all the same; own: always in a store of its own; store: the one of
      // the account that was chosen, '' the shared one, 'new' its own: src/accounts.js.)
      const at = spec.shared ? '' : spec.store !== undefined ? spec.store : spec.own || this.forUrl(url) ? 'new' : '';
      c.url = url;
      c.hosts = [hostOf(url)];
      // (named after it; one removed can have left that name to others still in its store)
      if (at === 'new') for (let n = 1; !c.partition || this.items.some((x) => x.partition === c.partition); n++) c.partition = `persist:conn-${id}${n > 1 ? `.${n}` : ''}`;
      else if (at) c.partition = at;
    } else if (kind === 'api') {
      if (!/^https?:\/\/[^\s]+$/i.test(String(spec.baseUrl || '').trim())) throw new Error('Give the API’s base URL, like https://api.example.com/v1.');
      c.baseUrl = String(spec.baseUrl).trim().replace(/\/+$/, '');
      c.auth = { type: ['bearer', 'header', 'basic', 'aws', 'client', 'none'].includes(spec.authType) ? spec.authType : 'bearer', header: String(spec.authHeader || (spec.authType === 'client' ? '' : 'X-API-Key')).trim() };
      // A client ID and secret: where tokens come from, and what to ask for.
      if (c.auth.type === 'client') { c.auth.tokenUrl = String(spec.tokenUrl || '').trim(); if (spec.scope) c.auth.scope = String(spec.scope).trim(); }
      // AWS: the region and service, when the address doesn't say (it usually does: s3.us-east-2.amazonaws.com).
      if (c.auth.type === 'aws') { if (spec.region) c.auth.region = String(spec.region).trim(); if (spec.service) c.auth.service = String(spec.service).trim(); }
      c.secretId = spec.secretId || '';
      c.testPath = String(spec.testPath || '').trim();
    } else {
      Object.assign(c, serverAt(spec));
      c.keyPath = String(spec.keyPath || '').trim();
      c.keyId = String(spec.keyId || '');
      c.production = !!spec.production;
    }
    this.items.push(c);
    this.save();
    this.memo(id); // creates the memo
    return c;
  }

  update(id, patch) {
    const c = this.get(id);
    if (!c) throw new Error('No connection ' + id);
    if (c.kind === 'ssh' && ['host', 'user', 'port'].some((k) => k in patch)) serverAt(Object.assign({}, c, patch));
    for (const k of ['name', 'url', 'baseUrl', 'testPath', 'host', 'user', 'port', 'keyPath', 'keyId', 'production', 'secretId', 'askBefore', 'always', 'sshOpts', 'icon', 'iconFrom', 'checkedAt', 'passwordId', 'home', 'lastOk', 'pace', 'about', 'mail', 'usedFor', 'ws', 'of', 'manual', 'handover', 'handed', 'setup', 'watch', 'login']) if (patch[k] !== undefined) c[k] = patch[k];
    if (patch.authType) c.auth = Object.assign({}, c.auth, { type: patch.authType });
    if (patch.authHeader) c.auth = Object.assign({}, c.auth, { header: patch.authHeader });
    if (patch.url) c.hosts = [hostOf(patch.url)];
    this.save();
    return c;
  }

  remove(id) {
    if (isEssential(this.get(id))) return false;
    this.items = this.items.filter((c) => c.id !== id);
    this.save();
    try { fs.renameSync(this.memoPath(id), this.memoPath(id).replace(/\.md$/, '.removed.md')); } catch (e) { /* none */ }
  }

  // One removed earlier comes back: its memo, set aside then, is there again.
  unearth(id) {
    const p = this.memoPath(id);
    if (!fs.existsSync(p)) try { fs.renameSync(p.replace(/\.md$/, '.removed.md'), p); } catch (e) { /* none */ }
  }

  // State Pylon learns as it works: signed in or not, when last used, by which agents.
  setState(id, state) {
    const c = this.get(id);
    if (!c) return;
    const changed = c.state !== state.state || (c.stateNote || '') !== (state.note || '');
    const was = c.state;
    Object.assign(c, { state: state.state, stateNote: state.note || '', stateAt: Date.now() });
    if (changed) this.save();
    if (was !== state.state) this.emit('state', c, was);
  }
  // An agent works with it: the latest used come first in pyl list and on the Connections page. Once an
  // hour is enough for that: a script makes hundreds of calls, and each save writes them all down.
  markUsed(id) {
    const c = this.get(id);
    if (!c || Date.now() - (c.usedAt || 0) < 3600000) return;
    delete c.usedBy; // (kept until 0.1.29, for nobody)
    c.usedAt = Date.now();
    this.save();
  }

  /* ---------- Memos ---------- */
  memoPath(id) { return path.join(this.connsDir, String(id), 'MEMO.md'); }
  memo(id) {
    const c = this.get(id);
    const p = this.memoPath(id);
    if (!fs.existsSync(p)) fs.mkdirSync(path.dirname(p), { recursive: true });
    if (!fs.existsSync(p)) fs.writeFileSync(p, `# ${c ? c.name : id}\n\n` + ORDER.map((k) => `## ${SECTIONS[k]}\n`).join('\n'));
    const md = fs.readFileSync(p, 'utf8');
    const now = OLD_HEADS.reduce((t, [a, b]) => t.replace(new RegExp(`^${a}[ \\t]*$`, 'm'), b), md);
    if (now !== md) fs.writeFileSync(p, now);
    return now;
  }
  setMemo(id, text) { fs.mkdirSync(path.dirname(this.memoPath(id)), { recursive: true }); fs.writeFileSync(this.memoPath(id), String(text || '')); this.emit('memo', id); }
  // The memo with its repeats gone (a memo from before tidying, or edited by hand), saved that way.
  tidyMemo(id) {
    const md = this.memo(id), t = tidy(md);
    if (t !== md) this.setMemo(id, t);
    return t;
  }

  // The memo's lines that say something (its bullets), with the section each is in.
  memoLines(id) {
    let sec = '';
    const out = [];
    for (const l of this.memo(id).split('\n')) {
      const h = /^## (.+)$/.exec(l);
      if (h) { sec = Object.keys(SECTIONS).find((k) => SECTIONS[k] === h[1].trim()) || ''; continue; }
      if (l.startsWith('- ')) out.push({ section: sec, line: l });
    }
    return out;
  }
  // The one line that has these words in it (a function's name works too), for removing or replacing it.
  findInMemo(id, words) {
    const q = String(words || '').trim().toLowerCase();
    if (!q) throw new Error('Say which line: a few words from it, or a function’s name.');
    const all = this.memoLines(id);
    const byName = all.filter((x) => x.line.toLowerCase().startsWith(`- \`${q}\`:`));
    const hits = byName.length ? byName : all.filter((x) => x.line.toLowerCase().includes(q));
    if (!hits.length) throw new Error(`No line in the memo has “${words}”.`);
    if (hits.length > 1) throw new Error(`${hits.length} lines have “${words}”; give more of the one you mean:\n${hits.map((x) => x.line).join('\n')}`);
    return hits[0];
  }
  removeFromMemo(id, words) {
    const hit = this.findInMemo(id, words);
    const lines = this.memo(id).split('\n');
    lines.splice(lines.indexOf(hit.line), 1);
    this.setMemo(id, tidy(lines.join('\n')));
    return hit.line;
  }
  // Lines already in a section that say much the same as a new one: likely repeats, or now out of date.
  similarInMemo(id, section, line) {
    const w = words(line);
    if (w.size < 3) return [];
    return this.memoLines(id).filter((x) => x.section === section && x.line !== line).filter((x) => {
      const o = words(x.line);
      let same = 0;
      for (const t of w) if (o.has(t)) same++;
      return same / Math.min(w.size, o.size) >= 0.6;
    }).map((x) => x.line);
  }

  // Adds a line under a section: a fact to know first, where things are, a function (name: how), or a pitfall.
  // `replace` is the start of a line to replace in that section (a function's name, or a line the
  // Pylon keeps up to date, like its sign-in note), so the memo is updated rather than repeated.
  // `replaces` is a few words from a line that the new one makes out of date, in any section.
  // Each write also tidies the memo: no line twice, one entry per function.
  addToMemo(id, section, text, name, replace, replaces) {
    const key = { tip: 'before', where: 'map', before: 'before', note: 'before', map: 'map', function: 'functions', functions: 'functions', pitfall: 'pitfalls', pitfalls: 'pitfalls' }[section];
    if (!key) throw new Error('Add a tip, where, function or pitfall: pyl memo <conn> add tip "<text>"');
    const line = key === 'functions' ? `- \`${String(name || '').trim()}\`: ${String(text).trim()}` : `- ${String(text).trim()}`;
    if (key === 'functions' && !String(name || '').trim()) throw new Error('A function needs a name.');
    if (replaces) {
      // The old line goes: in its place when it's in the same section, else just removed.
      const old = this.findInMemo(id, replaces);
      if (old.section === key && key !== 'functions') replace = old.line.slice(2);
      else this.removeFromMemo(id, replaces);
    }
    const starts = key === 'functions' ? `- \`${String(name).trim()}\`:` : replace ? `- ${replace}` : '';
    const md = this.memo(id);
    this.setMemo(id, tidy(this.insert(md, key, line, starts)));
    return line;
  }
  insert(md, key, line, starts) {
    if (starts) {
      const lines = md.split('\n');
      const head = lines.indexOf(`## ${SECTIONS[key]}`);
      if (head >= 0) {
        let end = lines.findIndex((l, i) => i > head && /^## /.test(l));
        if (end < 0) end = lines.length;
        const at = lines.findIndex((l, i) => i > head && i < end && l.startsWith(starts));
        if (at >= 0) {
          // Replace the first, drop any repeats from before this.
          const out = lines.filter((l, i) => !(i > at && i < end && l.startsWith(starts)));
          out[at] = line;
          return out.join('\n');
        }
      }
    }
    const head = `## ${SECTIONS[key]}`;
    if (!md.includes(head)) {
      // A memo from before this section existed: put it in its place, ahead of the next one there.
      const later = ORDER.slice(ORDER.indexOf(key) + 1).map((k) => `\n## ${SECTIONS[k]}`).find((h) => md.includes(h));
      md = later ? md.replace(later, `\n${head}\n${later}`) : md.trimEnd() + `\n\n${head}\n`;
    }
    const at = md.indexOf(head) + head.length;
    const next = md.indexOf('\n## ', at);
    const end = next < 0 ? md.length : next;
    const body = md.slice(at, end).replace(/\s+$/, '');
    return md.slice(0, at) + body + '\n' + line + '\n' + (next < 0 ? '' : '\n' + md.slice(next + 1));
  }
  // The memo as sections, for the connection's page.
  memoParts(id) {
    const md = this.memo(id);
    const part = (title) => {
      const at = md.indexOf(`## ${title}`);
      if (at < 0) return [];
      const next = md.indexOf('\n## ', at + 3);
      return md.slice(at + title.length + 3, next < 0 ? md.length : next).split('\n').map((l) => l.trim()).filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
    };
    return { before: part(SECTIONS.before), map: part(SECTIONS.map), functions: part(SECTIONS.functions), pitfalls: part(SECTIONS.pitfalls), text: md };
  }

  /* ---------- Tasks ---------- */
  addTask(spec) {
    const t = { id: 't' + crypto.randomBytes(4).toString('hex'), connId: spec.connId || '', prompt: String(spec.prompt || '').trim(), mentions: spec.mentions || [],
      agent: spec.agent || 'claude', ws: spec.ws || 'personal', status: (spec.kind === 'agent' && !spec.prompt) || spec.there ? 'done' : 'running',
      ...(spec.kind === 'agent' ? { kind: 'agent', name: spec.name, about: spec.about || '', dir: spec.dir, ...(spec.parent ? { parent: spec.parent } : {}), ...(spec.project ? { project: spec.project } : {}), folder: true } : {}), ...(spec.there ? { kind: 'there', there: spec.there, name: spec.name, folder: true } : {}), ...(spec.setup && spec.kind !== 'agent' ? { setup: true, name: spec.name } : {}), ...(spec.byTrigger ? { byTrigger: spec.byTrigger } : {}), ...((spec.behind || []).length ? { behind: spec.behind } : {}), steps: [], answer: '', created: Date.now(), updated: Date.now() };
    this.tasks.push(t);
    this.saveTasks();
    return t;
  }
  task(id) { return this.tasks.find((t) => t.id === id) || null; }
  updateTask(id, patch) {
    const t = this.task(id);
    if (!t) return null;
    Object.assign(t, patch, { updated: Date.now() });
    if (patch.session === '') { delete t.sessions; delete t.shortened; } // (a new conversation: the earlier parts of the old one go with it)
    this.saveTasks();
    return t;
  }
}

module.exports = { APPS, isEssential, wsOf, inWs, serverAt, Connections, slug, hostOf, KINDS, tidy };
