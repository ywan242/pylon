'use strict';
// What Pylon's apps hold, one list: a design, a note, a sheet, a dashboard, a video, an app with a page of
// its own, a calendar entry and a file in Files. An agent opens each the same way (pyl … open, --asked
// brings it in front), and each has a card in a conversation that opens it. Everything that has to know the
// kinds reads them here (things.js, shelf.js, main.js's pieces, theirs.js, phone.js): a new app is one more entry.
const fs = require('fs');
const path = require('path');

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const low = (s) => String(s || '').trim().toLowerCase();
const clock = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = (n) => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`; };
const mtime = (f) => fs.statSync(f).mtimeMs;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// A file in Files by its place there; one in a project's Resources: pj:<project>/<its place there>. '': it isn't there.
const inProject = (item) => { const m = /^pj:([^/]+)\/([\s\S]+)$/.exec(item); return m && { id: m[1], rel: m[2] }; };
const docFile = (S, item) => { const p = inProject(item); return (p ? S.project && S.project(p.id, p.rel) : S.abs(item)) || ''; };
// Put away in the app's .trash under its name and when.
const inTrash = { dir: (S) => path.join(S.dir, '.trash'), when: (n, item) => { const m = /^([\s\S]*) (\d{13})$/.exec(n); return m && m[1] === item ? Number(m[2]) : 0; } };

// kind, name (as people say it), app (its connection), cmd (pyl's word for it), of(B): its store in a workspace.
// uses: the commands that say a conversation works with one; does: those that make, change or open one, so it gets its card.
// list(S) → [{ item, title, names, file }]; at(S, item): when it last changed; title(S, item); sub(S, item): a few words on it.
// open, trash and page: the ones that have it. read: how an agent looks at one.
const KINDS = [
  { kind: 'design', name: 'Design', app: 'designs', cmd: 'designs?', of: (B) => B.designs, page: 'design', arg: 'd', trash: inTrash,
    uses: 'new|add|write|board|open|show|shot|read|changes|notes|done|reply', does: 'new|add|write|board|open|show|remove',
    list: (S) => S.list().map((d) => ({ item: d.item, title: d.title, names: [d.title, d.item], file: path.join(S.dir, d.item) })),
    at: (S, item) => S.meta(item).at || 0, title: (S, item) => S.meta(item).title, sub: (S, item) => plural(S.meta(item).boards.length, 'artboard'), by: (S, item) => S.meta(item).task,
    read: (x) => `pyl designs shot "${x.item}" shows it, pyl designs read "${x.item}" its pages` },
  { kind: 'note', name: 'Note', app: 'notes', cmd: 'notes?', of: (B) => B.notes, page: 'note', arg: 'f',
    trash: { dir: (S) => path.join(S.dir, '.pylon', 'trash'), when: (n, item) => { const m = /^(\d{13})-([\s\S]*)$/.exec(n); return m && m[2] === String(item).replace(/[\\/]/g, '__') ? Number(m[1]) : 0; } },
    uses: 'new|add|edit|append|attach|open|show', does: 'new|add|edit|append|attach|open|show',
    list: (S) => S.list().map((n) => ({ item: n.rel, title: n.title, names: [n.title, path.basename(n.rel, '.md'), n.rel], file: path.join(S.dir, n.rel) })),
    at: (S, item) => mtime(S.full(item)), read: (x) => `pyl notes read "${x.item}"` },
  { kind: 'sheet', name: 'Sheet', app: 'sheets', cmd: 'sheets?', of: (B) => B.sheets, page: 'file', arg: 'sheet',
    uses: 'new|info|read|set|append|clear|insert|delete|fill|sort|format|tab|tabs|find|calc|undo|redo|open|show', does: 'new|set|append|clear|insert|delete|fill|sort|format|tab|undo|redo|open|show',
    list: (S) => S.list().filter((s) => s.here).map((s) => ({ item: path.basename(s.file), title: s.name, names: [s.name, path.basename(s.file)], file: s.file })),
    at: (S, item) => mtime(path.join(S.dir, path.basename(item))), read: (x) => `pyl sheet read "${x.item}"` },
  { kind: 'dashboard', name: 'Dashboard', app: 'dashboards', cmd: 'dashboards?', of: (B) => B.dashboards, page: 'dashboard', arg: 'd', trash: inTrash,
    uses: 'new|add|tile|open|show|read|info|run|test|remove|rm', does: 'new|add|tile|check|open|show',
    list: (S) => S.list().map((d) => ({ item: d.item, title: d.title, names: [d.title, d.item], file: path.join(S.dir, d.item) })),
    at: (S, item) => S.meta(item).at || 0, title: (S, item) => S.meta(item).title, sub: (S, item) => plural(S.meta(item).tiles.length, 'tile'), read: (x) => `pyl dashboards read "${x.item}"` },
  { kind: 'video', name: 'Video', app: 'videos', cmd: 'videos?', of: (B) => B.videos, page: 'video', arg: 'd', trash: inTrash,
    uses: 'new|open|show|check|look|words|export|restore|files', does: 'new|open|show|check|restore',
    list: (S) => S.list().map((d) => ({ item: d.item, title: d.title, names: [d.title, d.item], file: path.join(S.dir, d.item) })),
    at: (S, item) => { if (!S.exists(item)) throw new Error('gone'); return S.meta(item).at || 0; }, title: (S, item) => S.meta(item).title, sub: (S, item) => { const n = S.meta(item).length; return n ? clock(n) : ''; }, long: true,
    read: (x) => `pyl video look "${x.item}" shows moments of it, pyl video files "${x.item}" where its files are` },
  { kind: 'app', name: 'App', app: '', cmd: 'apps?', of: (B) => B.apps, page: '', arg: '', word: true,
    uses: 'new|open|check|logs|use', does: 'new|open|check',
    list: (S) => S.list().filter((a) => a.page).map((a) => ({ item: a.cmd, title: a.name, names: [a.name, a.cmd], file: S.folder(a.cmd) })),
    at: (S, item) => { if (!S.exists(item)) throw new Error('gone'); return 0; }, title: (S, item) => S.get(item).name, read: (x) => `pyl ${x.item} help says what it does, pyl apps shot ${x.item} shows its page` },
  // An entry by its id; a day (2027-01-05) is the calendar, open there.
  { kind: 'event', name: 'Calendar', app: 'calendar', cmd: 'cal(?:endar)?', of: (B) => B.calendar, page: '', arg: '',
    uses: '', does: 'add|change|open|show',
    list: (S) => S.entries.map((e) => ({ item: e.id, title: e.title, names: [e.title, e.id], file: '' })),
    at: (S, item) => { if (!DAY.test(item) && !S.get(item)) throw new Error('gone'); return 0; }, title: (S, item) => (DAY.test(item) ? 'Calendar' : S.get(item).title),
    sub: (S, item) => { const s = DAY.test(item) ? item : S.get(item).start; return new Date(+s.slice(0, 4), s.slice(5, 7) - 1, +s.slice(8, 10)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + (s.length > 10 ? `, ${s.slice(11, 16)}` : ''); }, long: true, read: () => 'pyl calendar list' },
  { kind: 'doc', name: 'File', app: 'files', cmd: 'files?', of: (B) => B.files, page: '', arg: '',
    uses: '', does: 'add|open|show',
    list: (S) => S.all().map((f) => ({ item: f.rel, title: f.name, names: [f.name, f.rel], file: S.abs(f.rel) })),
    at: (S, item) => mtime(docFile(S, item)), title: (S, item) => path.basename(item), read: (x) => `pyl files read "${x.item}"` },
];
const BY = new Map(KINDS.map((k) => [k.kind, k]));
const kindOf = (kind) => BY.get(kind) || null;
const NAMES = `(?:"([^"]+)"|'([^']+)'|([^\\s;&|]+))`;
const said = (k, verbs) => new RegExp(`(?:^|[\\s/;&|(])pyl ${k.cmd} (?:${verbs})\\s+${k.word ? '([a-z][a-z0-9-]*)' : NAMES}`, 'g');
// What a command names, by kind (taskview-main.js namesOf), and what it makes or changes (things.js named).
const USES = Object.fromEntries(KINDS.filter((k) => k.uses).map((k) => [k.kind, said(k, k.uses)]));
const DOES = Object.fromEntries(KINDS.map((k) => [k.kind, said(k, k.does)]));
const ofApp = (w) => KINDS.find((k) => new RegExp(`^${k.cmd}$`).test(w || '')) || null;
// A command that ran, by its words: { k, item: what it names, made: it's new, open: it was opened }. null: nothing gets a card.
function didOf(argv) {
  const k = ofApp(argv[0]), sub = argv[1];
  if (!k || !new RegExp(`^(?:${k.does})$`).test(sub || '')) return null;
  return { k, name: String(argv[2] || ''), made: ['new', 'add'].includes(sub), open: isOpen(argv) };
}
const isOpen = (argv) => !!ofApp(argv[0]) && ['open', 'show'].includes(argv[1]);
// The one a command named. dir: the conversation's folder, for a sheet's path. null: none of the workspace's own.
function resolve(d, S, dir) {
  const { k, name } = d;
  if (k.kind === 'doc' && d.made) return null; // (where it went: said by pyl files add, ctx.did)
  if (d.made && k.kind !== 'app') { // two can have the title: the newest
    const l = k.list(S).filter((x) => low(x.title) === low(name));
    if (l.length) return l.map((x) => ({ x, at: k.at(S, x.item) })).sort((a, b) => b.at - a.at)[0].x.item;
  }
  if (k.kind === 'app') return S.exists(name) && S.get(name).page ? name : null;
  if (k.kind === 'event') return DAY.test(name) || S.get(name) ? name : null;
  const p = k.kind === 'sheet' ? S.resolve(name, dir) : S.resolve(name);
  if (!p || (S.exists && !S.exists(p))) return null;
  return k.kind !== 'sheet' ? p : path.dirname(p) === S.dir ? path.basename(p) : null;
}
const title = (k, S, item) => { try { return (k.title && k.title(S, item)) || ''; } catch (e) { return ''; } };
const sub = (k, S, item) => { try { return (k.sub && k.sub(S, item)) || ''; } catch (e) { return ''; } };
// Where one put away is: the last one there under its name. '': nowhere.
function trashed(k, S, item) {
  if (!k.trash) return '';
  const dir = k.trash.dir(S);
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return ''; }
  const hit = names.filter((n) => k.trash.when(n, item)).sort((a, b) => k.trash.when(b, item) - k.trash.when(a, item))[0];
  return hit ? path.join(dir, hit) : '';
}
// The files a copy of one is: { from: to }; {}: it has no copy (an app, which goes by being shared).
function filesOf(k, S, item) {
  const dir = S.dir && !['note', 'sheet', 'doc', 'event', 'app'].includes(k.kind) ? S.full(item) : '', out = {};
  // (A link in place of a folder: said by whoever copies it.)
  const all = (sub, is) => { let st; try { st = fs.lstatSync(path.join(dir, sub)); } catch (e) { return; } if (!st.isDirectory()) { out[path.join(dir, sub)] = sub; return; } for (const n of fs.readdirSync(path.join(dir, sub))) if (!n.startsWith('.') && (!is || is.test(n))) out[path.join(dir, sub, n)] = path.join(sub, n); };
  if (k.kind === 'design') { out[path.join(dir, 'design.json')] = 'design.json'; all('boards'); all('pictures'); }
  if (k.kind === 'dashboard') { out[path.join(dir, 'dashboard.json')] = 'dashboard.json'; all('data', /\.json$/); }
  if (k.kind === 'video') out[path.join(dir, 'video.json')] = 'video.json'; // (never its recordings: they can be gigabytes)
  return out;
}
// What its card says beside its name: { long } (a video's length, an entry's day), {}: nothing.
function long(x, T) { const k = kindOf(x.kind), s = k && k.long && sub(k, T.store(x.kind, x.ws), x.item); return s ? { long: s } : {}; }
module.exports = { long, KINDS, kindOf, USES, DOES, didOf, isOpen, resolve, title, sub, trashed, filesOf, DAY, inProject, docFile };
