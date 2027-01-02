'use strict';
// What a guest can open of a conversation that's shared with them (docs/PROJECTS.md, Sharing): the designs, notes, sheets
// and dashboards that are part of it, to look at. Both ends are here: Parts is the owner's side, what's part of a conversation
// and its contents, asked by src/guests.js; the rest is the guest's, asked by src/visit.js.
//
// The owner's Mac decides what's part: shown in the conversation as a card, linked in the agent's words, or opened beside it by
// the agent. What its commands only named is known to be there and can't be opened. A guest asks by a key that says nothing;
// for anything that isn't part, the answer is the same whether it's there or not.
// What comes is a copy of the contents alone: no path, workspace, connection, tile's script or earlier version. The guest's
// Pylon takes it as someone else's: every field is checked, and nothing of it runs.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { anchorOf } = require('./comments');
const { checkData, RANGES, AS } = require('./dashboards');

const MANY = 300, PIECE = 240 * 1024, HOLD = 60000, HELD = 100 * 1024 * 1024, MOST = 20;
const KN = require('./kinds');
const NF = require('./note-files');
const KINDS = ['design', 'note', 'sheet', 'dashboard'];
// Known to be there, by name, and opened only on the owner's Mac.
const FAR = KN.KINDS.map((k) => k.kind).filter((k) => !KINDS.includes(k)), CARDS = KINDS.concat(FAR);
const SHOWN = ['you', 'made']; // the steps whose cards are part of it
const low = (s) => String(s || '').trim().toLowerCase();
const str = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const num = (n) => (Number.isFinite(n) ? n : 0);
const list = (l, n) => (Array.isArray(l) ? l : []).slice(0, n).filter((x) => x && typeof x === 'object');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
const keyOf = (kind, ws, item) => hash(`${kind}|${ws}|${item}`);
const isKey = (k) => typeof k === 'string' && /^[a-f0-9]{20}$/.test(k);
const LINK = /\]\(design:([^)"<>]+)\)/g; // (as ui/pages/md.js makes a link of one)
const unesc = (y) => { try { return decodeURIComponent(y); } catch (e) { return y; } };
const linkTo = (to) => { const [name, board] = String(to || '').split('/').map(unesc); return { name: String(name || '').trim(), board: String(board || '').trim() }; };
// What an agent's command showed the user, rather than only read or changed (what it makes gets a card).
const SHOWS = /pyl (note|sheet|design|dashboard|video)s? (open|show|new|add|tile)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/g;
const showsOf = (cmd) => [...cmd.matchAll(SHOWS)].filter((m) => ['open', 'show'].includes(m[2]) || m[1] === 'dashboard').map((m) => `${m[1]}|${m[3] || m[4] || m[5]}`);

/* ---------- The owner's side ---------- */
// o: { bundle(ws), wsOf(task), names(step) → what its command named (namesOf), find(q, ws) → a connection of that workspace, look(connection),
//   ran(cmd) → what of a command is run, not only written in it, now(thing) → how a card's thing is, dir(task) → its folder,
//   pic(id) → a card's picture, its file, copy(thing, folder) → a copy of its own files there, never of what a link in it leads to }
class Parts {
  constructor(o) { this.o = o; this.steps = new WeakMap(); this.found = new Map(); this.held = new Map(); }
  // Something was made, changed or put away: names are looked up again.
  moved() { this.found.clear(); }
  // What one step brings: { things, links, names, shows }; read once, as a step that changes is a new object.
  of(s) {
    let x = this.steps.get(s);
    if (x) return x;
    x = { things: (s.things || []).filter((y) => CARDS.includes(y.kind)), links: s.kind === 'text' ? [...String(s.text || '').matchAll(LINK)].map((m) => linkTo(m[1]).name).filter(Boolean) : [], names: null, shows: [] };
    // (Those on what the agent sent another one aren't in the guest's conversation.)
    if (s.kind && !SHOWN.includes(s.kind)) x.things = [];
    if (s.kind === 'cmd') { x.names = this.o.names(s); x.shows = x.names && s.state !== 'error' ? showsOf(this.o.ran(s.cmd || '')) : []; if (s.state === 'run') return x; }
    this.steps.set(s, x);
    return x;
  }
  // One by the name a command or a link gave it. → its item, or null
  item(kind, ws, q, task) {
    const id = `${kind}|${ws}|${kind === 'sheet' ? task.id : ''}|${q}`;
    if (this.found.has(id)) return this.found.get(id);
    const B = this.o.bundle(ws), S = KN.kindOf(kind).of(B);
    let r = null;
    try {
      r = !S ? null : kind === 'sheet' ? S.resolve(q, this.o.dir(task)) : S.resolve(q);
      if (r && S.exists && !S.exists(r)) r = null;
      // A sheet is one of the workspace's own; a file the agent has elsewhere is no part of it.
      if (r && kind === 'sheet') r = path.dirname(r) === S.dir ? path.basename(r) : null;
    } catch (e) { r = null; }
    if (this.found.size > 5000) this.found.clear();
    this.found.set(id, r);
    return r;
  }
  file(kind, ws, item) { const B = this.o.bundle(ws); return kind === 'sheet' ? path.join(B.sheets.dir, path.basename(item)) : kind === 'note' ? B.notes.full(item) : path.join(B[kind + 's'].full(item), kind + '.json'); }
  // How it is now: { name, at, state }.
  now(x) {
    const B = this.o.bundle(x.ws);
    if (x.kind === 'dashboard') {
      if (!B.dashboards.exists(x.item)) return { name: x.title, at: 0, state: 'gone' };
      const m = B.dashboards.meta(x.item);
      let at = Math.max(m.at || 0, fs.statSync(this.file('dashboard', x.ws, x.item)).mtimeMs);
      for (const t of m.tiles) at = Math.max(at, (B.dashboards.data(x.item, t.id) || {}).at || 0);
      return { name: m.title || x.title, at, state: '' };
    }
    const n = this.o.now({ kind: x.kind, ws: x.ws, item: x.item, title: x.title, at: 0 });
    if (['gone', 'arch'].includes(n.state)) return { name: n.title, at: 0, state: n.state };
    if (FAR.includes(x.kind)) return { name: n.title, at: 0, state: 'far' };
    return { name: n.title, at: Math.max(fs.statSync(this.file(x.kind, x.ws, x.item)).mtimeMs, x.kind === 'design' ? B.designs.meta(x.item).at || 0 : 0), state: '' };
  }
  // All of a conversation, the newest first: what's sent, with whose thing it is under `own` for this side only.
  list(task) {
    const tw = this.o.wsOf(task), all = new Map(), sites = new Map();
    const put = (kind, ws, item, title, shown, at) => {
      const k = keyOf(kind, ws, item), was = all.get(k);
      if (was) { was.shown = was.shown || shown; was.used = Math.max(was.used, at); if (title && !was.title) was.title = title; } else all.set(k, { k, kind, ws, item, title, shown, used: at });
    };
    for (const s of (task.steps || []).concat((task.queue || []).filter((m) => !m.ran))) {
      const x = this.of(s), at = s.at || 0;
      for (const y of x.things) put(y.kind, y.ws, y.item, y.title, true, at);
      for (const q of x.links) { const item = this.item('design', tw, q, task); put('design', tw, item || q, item ? '' : q, true, at); }
      if (!x.names) continue;
      for (const kind of CARDS) for (const q of x.names[kind] || []) { const item = this.item(kind, tw, q, task); if (item) put(kind, tw, item, '', x.shows.includes(`${kind}|${q}`), at); }
      // (A name tried in vain says nothing: whether it's a site elsewhere isn't the guest's to know.)
      if (s.state !== 'error') for (const [kind, q] of x.names.conns || []) { const c = kind === 'web' ? this.o.find(q, tw) : null; if (c && c.kind === 'web') sites.set(c.id, { c, used: at }); }
    }
    const out = [];
    for (const x of all.values()) {
      let n;
      try { n = this.now({ kind: x.kind, ws: x.ws, item: x.item, title: x.title || path.basename(x.item).replace(/\.(md|xlsx|csv|tsv)$/i, '') }); } catch (e) { n = { name: x.title || x.item, at: 0, state: 'gone' }; }
      out.push({ own: { ws: x.ws, item: x.item }, used: x.used, k: x.k, kind: x.kind, name: n.name, ...(x.kind === 'design' ? { as: x.item } : {}), at: Math.round(n.at), state: x.shown ? n.state : 'not' });
    }
    for (const { c, used } of sites.values()) {
      const l = this.o.look(c), icon = [l.iconSmall, l.icon].find((i) => typeof i === 'string' && i.startsWith('data:image/') && i.length < 30000) || '';
      // Never signed in to, and nothing kept to sign in with: anyone sees what the owner sees there.
      const open = !c.home && !c.secretId && !c.signName && !['ok', 'needs'].includes(c.state) && /^https?:\/\//.test(c.url || '');
      out.push({ used, k: keyOf('site', '', c.id), kind: 'site', name: c.name, at: 0, state: open ? 'open' : 'site', look: { letter: l.letter, color: l.color, fg: l.fg, icon }, ...(open ? { url: plain(c.url) } : {}) });
    }
    return out.sort((a, b) => b.used - a.used).slice(0, MANY);
  }
  // As it's sent.
  sent(task) { return this.list(task).map(({ own, used, ...x }) => x); }
  one(task, k) { return (isKey(k) && this.list(task).find((x) => x.k === k && x.own)) || null; }
  // Its contents in pieces, or a card's picture ({ pic }). The first piece makes the copy the others are of.
  async look(task, a) {
    const from = Math.max(0, a.from | 0), piece = (b) => ({ size: b.length, d: b.subarray(from, from + PIECE).toString('base64') });
    if (a.pic !== undefined) {
      const f = (task.steps || []).concat(task.queue || []).some((s) => this.of(s).things.some((y) => y.pic && y.pic === a.pic)) ? this.o.pic(a.pic) : '';
      if (!f) throw new Error('That picture isn’t there any more.');
      return piece(fs.readFileSync(f));
    }
    const x = this.one(task, a.k);
    if (!x || x.state === 'not') return { state: 'not' };
    if (x.state) return { state: x.state, kind: x.kind, name: x.name };
    let id = `${x.k}-${x.at}`;
    // (Changed since its first piece: the rest is of that one still.)
    if (from && str(a.id, 60).startsWith(x.k + '-')) id = a.id;
    let h = this.held.get(id);
    if (!h) {
      if (from) throw new Error('That changed just now. Try again.');
      h = { buf: this.pack({ kind: x.kind, ws: x.own.ws, item: x.own.item, title: x.name }), until: 0 };
      this.held.set(id, h);
    }
    h.until = Date.now() + HOLD;
    h.buf = await Promise.resolve(h.buf).catch((e) => { this.held.delete(id); throw e; });
    this.drop(id);
    return Object.assign({ state: '', kind: x.kind, name: x.name, at: x.at, id }, piece(h.buf));
  }
  drop(but) {
    clearTimeout(this.timer);
    let n = 0;
    for (const [id, h] of [...this.held].reverse()) { n += h.buf.length || 0; if (id !== but && (h.until < Date.now() || n > HELD)) this.held.delete(id); }
    if (this.held.size) { this.timer = setTimeout(() => this.drop(''), HOLD + 1000); if (this.timer.unref) this.timer.unref(); }
  }
  // (Read from a copy of its own files: an agent could put a link in it to a file elsewhere, which Pylon may read and it may not.)
  async pack(x) {
    const { kind, ws, item, title } = x, B = this.o.bundle(ws), out = (o) => Buffer.from(JSON.stringify(Object.assign({ kind, title }, o)));
    if (kind === 'dashboard') {
      const dir = B.dashboards.full(item), root = fs.realpathSync(B.dashboards.dir), json = (f) => { if (!fs.realpathSync(path.dirname(f)).startsWith(root + path.sep)) throw new Error('no'); const fd = fs.openSync(f, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); try { return JSON.parse(fs.readFileSync(fd, 'utf8')); } finally { fs.closeSync(fd); } };
      const m = json(path.join(dir, 'dashboard.json'));
      return out({ range: m.range, tiles: list(m.tiles, 100).filter((t) => ['kept', 'new'].includes(t.state) && /^[\w-]+$/.test(t.id)).map((t) => { const d = safe(() => json(path.join(dir, 'data', t.id + '.json'))) || {}; let data = null; try { data = d.data ? checkData(t.as, d.data) : null; } catch (e) { /* none */ } return { id: t.id, title: t.title, as: t.as, w: t.w, h: t.h, range: t.range, data, at: d.okAt || d.at || 0 }; }) });
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pyl-theirs-'));
    try {
      if (kind === 'sheet') await B.sheets.flush(this.file(kind, ws, item)); // an edit of a moment ago
      let f;
      try { f = this.o.copy({ kind, ws, item, title, file: kind === 'design' ? B.designs.full(item) : this.file(kind, ws, item) }, dir); } catch (e) { throw new Error(/50 MB/.test(e.message) ? `${title} is over 50 MB. It can’t be opened from here.` : `${title} can’t be opened from here.`); }
      if (kind === 'note') { const text = fs.readFileSync(f, 'utf8'); return out({ text, files: NF.pack(B.notes, item, text) }); }
      if (kind === 'sheet') return out({ ext: path.extname(f).toLowerCase(), file: fs.readFileSync(f).toString('base64') });
      const { Designs } = require('./designs'), S = new Designs(dir), at = path.basename(f);
      return out({ boards: S.meta(at).boards.map((b) => ({ id: b.id, title: b.title, w: b.w, h: b.h, html: safe(() => S.shown(at, b.id)) })) });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
}
const safe = (fn) => { try { return fn(); } catch (e) { return ''; } };
// An address without what may be someone's in it.
function plain(url) { try { const u = new URL(url); u.username = u.password = u.search = u.hash = ''; return u.href; } catch (e) { return ''; } }

// Comments on a thing, as they come from a guest: [{ n, text, label, board, boardTitle, anchor }].
const itemsIn = (l) => list(l, MOST).map((x, i) => ({ n: i + 1, text: str(x.text, 4000).trim(), label: str(x.label, 120), board: str(x.board, 120), boardTitle: str(x.boardTitle, 120), anchor: anchorOf(x.anchor) })).filter((x) => x.text);
// The same as words, for a Pylon that doesn't know them.
const itemsText = (name, items) => `On ${name}:\n${items.map((x) => `${x.n}. ${x.text}${x.label ? ` (${x.label}${x.boardTitle ? `, on “${x.boardTitle}”` : ''})` : ''}`).join('\n')}`;

/* ---------- The guest's side ---------- */
const STATES = ['', 'far', 'not', 'gone', 'arch', 'site', 'open'];
const COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/deg-]{1,60}\)|var\(--[a-z0-9-]{1,40}\))$/i;
const lookIn = (l) => { l = l && typeof l === 'object' ? l : {}; const c = (x) => (COLOR.test(str(x, 80)) ? x : ''); return { letter: str(l.letter, 2), color: c(l.color), fg: c(l.fg), icon: /^data:image\/(png|jpeg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/=]*$/i.test(str(l.icon, 30000)) ? l.icon : '' }; };
// One of the list the owner's Mac sends.
function entryIn(x) {
  const kind = CARDS.concat('site').includes(x.kind) ? x.kind : '', state = STATES.includes(x.state) ? x.state : 'not';
  if (!kind || !isKey(x.k) || (kind === 'site') !== ['site', 'open'].includes(state) || (FAR.includes(kind) && !state)) return null;
  const url = state === 'open' && /^https?:\/\//.test(str(x.url, 2000)) ? plain(x.url) : '';
  if (state === 'open' && !url) return null;
  return { k: x.k, kind, name: str(x.name, 200) || 'Untitled', at: num(x.at), state, ...(kind === 'design' ? { as: str(x.as, 200) } : {}), ...(kind === 'site' ? { look: lookIn(x.look) } : {}), ...(url ? { url } : {}) };
}
const entriesIn = (l) => { const seen = new Set(); return list(l, MANY).map(entryIn).filter((x) => x && !seen.has(x.k) && seen.add(x.k)); };
// A card in a step: what cardsOf (ui/pages/task.js) draws, its thing by the owner's key.
const cardIn = (x) => (!CARDS.includes(x.kind) || !isKey(x.k) ? null : { kind: x.kind, ws: '', item: x.k, title: str(x.title, 200) || 'Untitled', sub: str(x.sub, 60), at: num(x.at), pic: /^[a-f0-9]{16}$/.test(str(x.pic, 20)) ? x.pic : '', snip: str(x.snip, 400),
  rows: (Array.isArray(x.rows) ? x.rows : []).slice(0, 7).map((r) => (Array.isArray(r) ? r : []).slice(0, 4).map((c) => str(c, 24))) });
const cardsIn = (l) => list(l, 20).map(cardIn).filter(Boolean);
const commentsIn = (c) => {
  if (!c || typeof c !== 'object') return null;
  const items = list(c.items, MOST).map((x) => ({ n: num(x.n), text: str(x.text, 4000), label: str(x.label, 300), spot: str(x.spot, 700) }));
  return items.length ? { id: /^[a-z0-9]{1,40}$/i.test(str(c.id, 40)) ? c.id : 'c', on: str(c.on, 200), items } : null;
};
// The same as they're sent, on the owner's side.
const cardOut = (x) => ({ k: keyOf(x.kind, x.ws, x.item), kind: x.kind, title: x.title, sub: x.sub || '', at: x.at || 0, pic: x.pic || '', ...(x.snip ? { snip: x.snip } : {}), ...(x.rows ? { rows: x.rows } : {}) });
const cardsOut = (l) => (l || []).filter((x) => CARDS.includes(x.kind)).map(cardOut);
const commentsOut = (c) => ({ id: c.id, on: c.on, items: (c.items || []).map((x) => ({ n: x.n, text: x.text, label: x.label, spot: x.spot })) });

// A copy, as it came: what's in it, each field of its type. Throws for one that isn't.
function open(buf) {
  const x = JSON.parse(buf.toString('utf8')), title = str(x && x.title, 200) || 'Untitled';
  if (!x || !KINDS.includes(x.kind)) throw new Error('That can’t be shown here.');
  if (x.kind === 'note') return { kind: 'note', title, text: str(x.text, 5e6), files: NF.unpack(x.files) };
  if (x.kind === 'sheet') return { kind: 'sheet', title, ext: ['.xlsx', '.csv', '.tsv'].includes(x.ext) ? x.ext : '.xlsx', file: Buffer.from(str(x.file, 7e7), 'base64') };
  if (x.kind === 'design') { const seen = new Set(); return { kind: 'design', title, boards: list(x.boards, 500).map((b) => ({ id: str(b.id, 120), title: str(b.title, 200) || 'Artboard', w: Math.min(10000, Math.max(50, num(b.w) || 1280)), h: num(b.h) > 0 ? Math.min(50000, Math.max(50, b.h)) : 0, html: str(b.html, 6e7) })).filter((b) => /^[a-z0-9][a-z0-9-]*$/.test(b.id) && !seen.has(b.id) && seen.add(b.id)) }; }
  const size = (n, most) => Math.min(most, Math.max(1, Math.round(num(n)) || 1));
  return { kind: 'dashboard', title, range: RANGES[x.range] ? x.range : '7d', tiles: list(x.tiles, 100).filter((t) => AS.includes(t.as)).map((t, i) => { let data = null; try { data = t.data ? checkData(t.as, t.data) : null; } catch (e) { /* none */ } return { id: /^[\w-]{1,60}$/.test(str(t.id, 61)) ? t.id : 't' + i, title: str(t.title, 200), as: t.as, w: size(t.w, 4), h: t.h ? size(t.h, 6) : 0, range: RANGES[t.range] ? t.range : 'follow', data, at: num(t.at), state: 'kept' }; }) };
}
// The copy as what draws and exports the real ones takes it: a store of one thing.
function store(c) {
  if (c.kind === 'sheet') return { dir: '', table: (tab, want) => sheet(c, { op: 'table', tab, want }) };
  if (c.kind === 'design') return { dir: '', theirs: true, exists: () => true, meta: () => ({ title: c.title, at: c.at || 0, boards: c.boards.map(({ html, ...b }) => b) }), shown: (i, id) => { const b = c.boards.find((x) => x.id === id); if (!b) throw new Error('That artboard isn’t in the design any more.'); return b.html; },
    boardOf: (i, name) => { const q = low(name), b = c.boards.find((x) => x.id === q) || c.boards.find((x) => low(x.title) === q); return b ? { id: b.id, title: b.title, w: b.w, h: b.h } : null; } };
  return { dir: '', get: () => ({ rel: '', title: c.title, text: c.text, at: c.at || 0 }), read: () => c.text, held: () => c.files || new Map() };
}
// A sheet's copy, as a table to look at or on its way out (src/theirs-sheet.js: a). It's in a file only while that takes.
async function sheet(c, a) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pyl-theirs-'));
  try { const file = path.join(dir, 'sheet' + c.ext); fs.writeFileSync(file, c.file, { mode: 0o600 }); return await require('./theirs-sheet').read(Object.assign({ file }, a)); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// The line for one that can't be seen, word for word as the user agreed on it. x: the entry, or { state: 'off' | 'over', name }
function line(x, from) {
  const n = x.name;
  if (x.state === 'over') return `${from} doesn’t share this with you any more.`;
  if (x.state === 'far') return `${n} opens only on ${from}’s Mac.`;
  if (x.state === 'site') return `${n} is open with ${from}’s sign‑in, so only ${from} can see it.`;
  if (x.state === 'off') return `${n} opens when ${from}’s Mac is on again.`;
  if (x.state === 'older') return `${from}’s Pylon is an older one. This opens once it’s updated.`;
  if (x.state === 'gone') return `${n} was deleted.`;
  if (x.state === 'arch') return `${n} was archived.`;
  return `${n} isn’t part of this conversation, so only ${from} can see it.`;
}
module.exports = { Parts, KINDS, SHOWN, MANY, isKey, linkTo, itemsIn, itemsText, entriesIn, cardsIn, commentsIn, cardsOut, commentsOut, open, store, sheet, line };
