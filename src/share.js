'use strict';
// Sharing: one mechanism for every app. An app says what can be shared and how to read and write
// one of its things as a set of named values (Sheets: its cells; Notes: its text); Pylon does the
// rest: the link, the key, the relay, the card the other person accepts, who's there, and keeping
// both copies the same.
//
// A share is a log of sealed changes on a relay (relay/server.js). The key is in the link's #
// part, so the relay passes changes on without being able to read them. Each value carries a
// clock: when two people change the same value, the later change wins on both sides. Each side
// keeps a full copy and works without the other; they catch up when they meet again.
//
// A text two people write in (an adapter with merge) goes another way: a later version must not
// take the place of one it doesn't hold. Each change says which one it was made on (its number in
// the log, the same for everyone), and it counts only if that is the last that counted; otherwise
// everyone leaves it, and its sender puts theirs into it and sends it again. One at a time is on its
// way, with what was written meanwhile after it. s.text[key] = { v, on, by: the last that counted;
// file: what our file was last known to hold; sent: the number of the one on its way; over }.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { slim } = require('./share-log');

const b64u = (b) => Buffer.from(b).toString('base64url');
const rand = (n) => b64u(crypto.randomBytes(n));
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const HERE_MS = 75000; // seen in this long: here now
const HI_MS = 30000;
const QUIET_MS = 50000; // the relay says something every 20 s: nothing for this long is a dead connection (after sleep, say)
const MAX_MSG = 1 << 20; // what the relay takes in one message
const PIECE = 200 * 1024; // characters of a value too big for one message, sent in pieces
const RUNTIME = new Set(['conn', 'retry', 'resend', 'idle', 'soon', 'noting', 'noteBy', 'seen', 'dirty', 'chain', 'flushing', 'offline', 'full', 'log', 'making', 'madeAt', 'failed', 'makeAt', 'freed', 'out', 'crowd', 'savedAt', 'saving', 'told']); // not kept
const SMALL = 100 * 1024; // a message that may go before the big ones when those don't fit
const SAVE_MS = 1000; // while much is on its way: written down this often at most

function seal(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return b64u(Buffer.concat([iv, ct, c.getAuthTag()]));
}
function open(key, s) {
  try {
    const b = Buffer.from(String(s), 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(b.length - 16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString('utf8'));
  } catch (e) { return null; }
}
// A clock: [counter, who]; the larger wins, ties go by who.
const later = (a, b) => (!b || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]));
// A value as text, its keys in order: the same thing reads the same however it was put together.
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',')}}` : JSON.stringify(v === undefined ? null : v));
const mark = (v) => { const t = canon(v); return t.length < 40 ? t : crypto.createHash('sha1').update(t).digest('base64').slice(0, 16); };

// https://relay/s/<id>#<key>[.<write>]
function parseLink(link) {
  try {
    let u = String(link || '').trim();
    if (/^pylon:/.test(u)) u = new URL(u).searchParams.get('u') || '';
    const x = new URL(u);
    const m = /^\/s\/([A-Za-z0-9_-]{16,64})\/?$/.exec(x.pathname);
    const [key, write] = x.hash.slice(1).split('.');
    if (!m || !key || Buffer.from(key, 'base64url').length !== 32) return null;
    return { relay: x.origin, id: m[1], key, write: write || '' };
  } catch (e) { return null; }
}

class Share extends EventEmitter {
  // dir: where shares are kept; relay: () => its address; me: () => {name}
  constructor(dir, o) {
    super();
    this.dir = dir;
    this.o = o;
    fs.mkdirSync(dir, { recursive: true });
    this.apps = new Map(); // app → adapter
    this.S = new Map(); // id → share
    this.meFile = path.join(dir, 'me.json');
    try { this.me = JSON.parse(fs.readFileSync(this.meFile, 'utf8')); } catch (e) { this.me = null; }
    if (!this.me || !this.me.id) { this.me = { id: rand(9) }; this.saveMe(); }
    for (const f of fs.readdirSync(dir)) {
      if (!/^[A-Za-z0-9_-]+\.json$/.test(f) || f === 'me.json') continue;
      try { const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (s.id) this.S.set(s.id, s); } catch (e) { /* skip */ }
    }
  }
  saveMe() { fs.writeFileSync(this.meFile, JSON.stringify(this.me)); }
  name() { return (this.o.me && this.o.me().name) || this.me.name || os.userInfo().username.replace(/^./, (c) => c.toUpperCase()); }
  save(s) {
    clearTimeout(s.saving); s.saving = null;
    if (!this.S.has(s.id)) return;
    const began = Date.now(), t = path.join(this.dir, s.id + '.json.tmp');
    fs.writeFileSync(t, JSON.stringify(s, (k, v) => (RUNTIME.has(k) ? undefined : v)));
    fs.renameSync(t, path.join(this.dir, s.id + '.json'));
    s.savedAt = Date.now() + (Date.now() - began) * 9; // (a big one less often: a tenth of the time at most)
  }
  // Now, or a moment after the last time.
  saveSoon(s) {
    if (s.saving) return;
    s.saving = setTimeout(() => this.save(s), Math.max(0, (s.savedAt || 0) + SAVE_MS - Date.now()));
  }
  // Said to the pages when it reads otherwise than before: who's here, what's on. list: as a list shows it too.
  tell(s) {
    if (!this.S.has(s.id)) return;
    const v = this.view(s), was = s.told || [], row = JSON.stringify([v.title, v.role, v.from, v.people.length, s.item]);
    const all = JSON.stringify([v, s.item]);
    if (was[0] === all) return;
    s.told = [all, row];
    this.say(s, was[1] !== row);
  }
  say(s, list) { this.emit('change', s.id, { app: s.app, ws: s.ws, item: s.item, list: !!list }); }
  keyOf(s) { return Buffer.from(s.key, 'base64url'); }
  link(s, edit) { return `${s.relay}/s/${s.id}#${s.key}${edit && s.write ? '.' + s.write : ''}`; }
  canEdit(s) { return s.role === 'owner' || !!s.write; }

  /* Apps say what they share. adapter: {
       label: 'Sheet',                       what one is called
       read(ws, item) → {key: value}          its values now
       write(ws, item, values, by)            make it so (all of them)
       create(ws, title, values, by) → item   a new one, for someone who accepts it
       title(ws, item) → string
       exists(ws, item) → bool
       norm(key, value) → value               (optional) the value as it reads once saved and opened again
       merge(base, mine, theirs) → { text, over }  (optional) two changes to one text put together; over: theirs
                                              didn't fit in and has to be kept beside it
       keep(ws, item, key, text, by)          (optional) keeps that other version
       saved(ws, item) → bool                 (optional) waits until it's on disk as it is now
       loose(ws, item) → bool                 (optional) its file doesn't keep all of it
       light(key, value) → value              (optional) what's kept of it here once it's in its file (a picture: not itself)
       late(key) → bool                       (optional) goes after the rest: large, and the rest says something without it
       weigh(key, value) → number             (optional) how much of it went, for one kept light
     } and calls changed(app, ws, item, by) when one of its things changes here. */
  register(app, adapter) { this.apps.set(app, adapter); }
  find(app, ws, item) { for (const s of this.S.values()) if (s.app === app && s.ws === ws && s.item === item && !s.gone && !s.ending) return s; return null; }
  // What a list shows next to an item: whose it is and what you can do.
  badge(app, ws, item) {
    const s = this.find(app, ws, item);
    if (!s) return null;
    return { share: s.id, owner: s.role === 'owner' ? '' : s.from, role: s.role === 'owner' ? 'owner' : s.write ? 'edit' : 'view', people: this.people(s).length };
  }
  // What a note's pictures and files are as it's shared (note-files.js): null, it isn't.
  notesFiles(ws, item) {
    const s = this.find('notes', ws, item);
    if (!s) return null;
    const files = {};
    for (const [k, x] of Object.entries(s.state)) if (k.startsWith('f:') && x.v) files[k.slice(2)] = x.v;
    return { mine: s.role === 'owner', files, text: String((s.state.text || {}).v || ''), coming: (l) => Object.values(s.pieces || {}).some((p) => p.k === 'f:' + l) };
  }
  lockOf(app, ws, item) { const s = this.find(app, ws, item); return s && !this.canEdit(s) ? `${s.from} shared this to view. Make a copy to change it.` : ''; }
  people(s) {
    const now = Date.now();
    return Object.entries(s.people || {}).filter(([id]) => id !== this.me.id)
      .map(([id, p]) => ({ id, name: p.name, role: p.role, here: now - (p.seen || 0) < HERE_MS && !p.left, left: !!p.left }))
      .filter((p) => !p.left);
  }
  view(s) {
    return { id: s.id, app: s.app, title: s.title, role: s.role === 'owner' ? 'owner' : s.write ? 'edit' : 'view', from: s.from, me: this.name(),
      people: this.people(s), edit: s.role === 'owner' ? this.link(s, true) : s.write ? this.link(s, true) : '', viewLink: this.link(s, false), offline: !!s.offline, full: this.fullOf(s), gone: !!s.gone };
  }

  async api(s, method, p, body, headers) {
    const r = await fetch(`${s.relay}/v1/s/${s.id}${p}`, { method, body, headers: Object.assign({ 'content-type': 'text/plain' }, headers || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `The relay said ${r.status}`), { status: r.status });
    return j;
  }

  /* Sharing one of yours. */
  async start(app, ws, item) {
    const a = this.apps.get(app);
    if (!a) throw new Error(`${app} can’t share yet.`);
    const had = this.find(app, ws, item);
    if (had) return this.view(had);
    const relay = String(this.o.relay() || '').replace(/\/+$/, '');
    if (!relay) throw new Error('Sharing needs a relay. Set one in Settings.');
    const s = { id: rand(16), app, ws, item, relay, key: rand(32), write: rand(18), owner: rand(18), role: 'owner', from: this.name(),
      title: a.title(ws, item), label: a.label, state: {}, clock: 0, seq: 0, people: {}, outbox: [], at: Date.now() };
    await this.api(s, 'PUT', '', JSON.stringify({ write: hash(s.write), owner: hash(s.owner) }), { 'content-type': 'application/json' });
    this.S.set(s.id, s);
    // Everything it has, as the first change; then what it's called.
    const now = await a.read(ws, item);
    s.seen = this.marks(s, now);
    this.capture(s, Object.entries(now), '');
    this.note(s);
    this.save(s);
    // The link is given once it's all there to open.
    while (s.flushing) await new Promise((r) => setTimeout(r, 50));
    this.connect(s);
    this.say(s, true);
    return this.view(s);
  }
  async stop(id) {
    const s = this.S.get(id);
    if (!s) return false;
    if (s.role === 'owner') { try { await this.api(s, 'DELETE', '', '', { 'x-owner': s.owner }); } catch (e) { if (e.status !== 410) throw e; } }
    else this.hi(s, true);
    this.drop(s);
    return true;
  }
  drop(s) {
    if (s.conn) s.conn.abort();
    for (const t of [s.retry, s.resend, s.soon, s.noting, s.saving, s.crowd]) clearTimeout(t);
    clearInterval(s.idle);
    this.S.delete(s.id);
    try { fs.unlinkSync(path.join(this.dir, s.id + '.json')); } catch (e) { /* gone */ }
    this.say(s, true);
  }

  // One of yours was renamed here: it's still the one that's shared.
  moved(app, ws, from, to) { const s = this.find(app, ws, from); if (!s) return; s.item = to; this.save(s); this.changed(app, ws, to, ''); }
  // It was deleted here: yours stops being shared, one shared with you is left. Offline, as soon as
  // the relay answers. (Others keep their copies; theirs never brings it back here.)
  async removed(app, ws, item) {
    const s = this.find(app, ws, item);
    if (!s) return;
    s.ending = true;
    this.save(s);
    await this.end(s);
  }
  end(s) { return this.stop(s.id).catch(() => { s.resend = setTimeout(() => this.end(s), 60000); if (s.resend.unref) s.resend.unref(); }); }

  /* Someone's link: what it is, before adding it. */
  async peek(link) {
    const L = parseLink(link);
    if (!L) throw new Error('That isn’t a Pylon share link.');
    if (this.S.has(L.id)) return Object.assign(this.view(this.S.get(L.id)), { have: true });
    const tmp = { relay: L.relay, id: L.id };
    const key = Buffer.from(L.key, 'base64url');
    const { log } = await this.api(tmp, 'GET', '/m?after=0');
    let title = '', from = '', app = '';
    for (const m of log) { const x = open(key, m.d); if (x && x.title) { title = x.title; from = x.name; app = x.app; } }
    if (!app) throw new Error('That link doesn’t open: it may have been changed.');
    const a = this.apps.get(app);
    return { id: L.id, title, from, app, label: a ? a.label : app, role: L.write ? 'edit' : 'view', can: !!a };
  }
  // What a link holds, before adding it: its values as they are now (an app's Install card).
  async preview(link) {
    const info = await this.peek(link);
    if (info.have) return { info, values: this.values(this.S.get(info.id)) };
    const L = parseLink(link);
    const tmp = { id: L.id, relay: L.relay, key: L.key, state: {}, clock: 0, seq: 0, people: {}, role: 'guest' };
    const { log } = await this.api(tmp, 'GET', '/m?after=0');
    for (const m of log) this.take(tmp, m, true);
    return { info, values: this.values(tmp) };
  }
  async accept(link, ws) {
    const L = parseLink(link);
    if (!L) throw new Error('That isn’t a Pylon share link.');
    if (this.S.has(L.id)) return this.view(this.S.get(L.id));
    const info = await this.peek(link);
    const a = this.apps.get(info.app);
    if (!a) throw new Error(`This Pylon can’t open a ${info.label} yet. Update Pylon.`);
    const s = { id: L.id, app: info.app, ws, item: '', relay: L.relay, key: L.key, write: L.write, role: 'guest', from: info.from,
      title: info.title, label: a.label, state: {}, clock: 0, seq: 0, people: {}, outbox: [], at: Date.now() };
    const { log } = await this.api(s, 'GET', '/m?after=0');
    for (const m of log) this.take(s, m, true);
    s.item = await a.create(ws, info.title, this.values(s), info.from);
    this.lighten(s, Object.keys(s.state));
    this.S.set(s.id, s);
    if (s.app !== 'apps') { try { s.seen = this.marks(s, await a.read(ws, s.item)); } catch (e) { /* as it's read next */ } this.note(s); }
    this.save(s);
    this.connect(s);
    this.say(s, true);
    return this.view(s);
  }

  /* Keeping both the same. */
  values(s) { const v = {}; for (const [k, x] of Object.entries(s.state)) if (x.v !== null && x.v !== undefined) v[k] = x.v; return v; }
  /* What's an edit made here: a value that reads otherwise than when we last looked (s.seen). Never
     one that only differs from what's shared: a saved file says some things its own way (a color, a
     width), and a change of someone's may not have reached the file yet. s.disk is the same for the
     file as it was last saved, with the shared value it had then: what the next start goes by. */
  markOf(s, k, v) { const a = this.apps.get(s.app), n = a && a.norm ? a.norm(k, v) : v; return n === null || n === undefined ? '' : mark(n); }
  marks(s, now) { const m = {}; for (const [k, v] of Object.entries(now)) { const x = this.markOf(s, k, v); if (x) m[k] = x; } return m; }
  // What our file holds now, for the next change made in it.
  inFile(s, now) { const a = this.apps.get(s.app); if (a && a.merge) for (const [k, v] of Object.entries(now)) if (typeof v === 'string') this.textOf(s, k).file = v; }
  stateMark(s, k) { return s.state[k] ? this.markOf(s, k, s.state[k].v) : ''; }
  edits(s, now, marks, since) {
    const ops = [];
    for (const [k, m] of Object.entries(marks)) if ((!since || since[k] !== m) && this.stateMark(s, k) !== m) ops.push([k, now[k]]);
    for (const k of Object.keys(since || s.state)) if (!marks[k] && this.stateMark(s, k)) ops.push([k, null]);
    return ops;
  }
  // Once it's on disk: what the file holds, for the next start.
  note(s) {
    if (s.app === 'apps') return;
    // Waits for a pause, but no longer than a few seconds while changes keep coming.
    const now = Date.now();
    if (!s.noteBy || now > s.noteBy + 5000) s.noteBy = now + 5000;
    clearTimeout(s.noting);
    s.noting = setTimeout(() => this.inTurn(s, async () => {
      s.noteBy = 0;
      const a = this.apps.get(s.app);
      if (!this.S.has(s.id)) return;
      if (this.canEdit(s)) await this.sync(s); else s.seen = null;
      let now;
      try { if (a.saved && !(await a.saved(s.ws, s.item))) return this.note(s); now = this.marks(s, await a.read(s.ws, s.item)); } catch (e) { return undefined; }
      if (!s.seen) s.seen = now;
      // Edited again meanwhile: what's on disk isn't known until that is sent too.
      if (s.dirty || Object.keys(now).some((k) => now[k] !== (s.seen || {})[k])) return this.note(s);
      s.disk = {};
      for (const k of new Set(Object.keys(now).concat(Object.keys(s.state)))) { const f = now[k] || '', t = this.stateMark(s, k); if (f || t) s.disk[k] = f === t ? f : [f, t]; }
      this.save(s);
      return undefined;
    }), Math.max(0, Math.min(1500, s.noteBy - now)));
    if (s.noting.unref) s.noting.unref();
  }
  // Pylon has just started. A file that isn't as it was saved then was edited since: that is sent.
  // A value shared since then that never reached the file (a crash) goes into it. Anything else is
  // left alone, so an old value never goes out as if it were new.
  async catchUp(s) {
    const a = this.apps.get(s.app);
    let now;
    try { now = await a.read(s.ws, s.item); } catch (e) { return; }
    s.seen = this.marks(s, now);
    // A text's record says what the file held, also before the first note of the rest.
    const known = (k) => !!s.disk || ((s.text || {})[k] || {}).file !== undefined;
    if (s.disk || s.text) {
      const disk = s.disk || {};
      const file = (k) => { const d = disk[k]; return Array.isArray(d) ? d[0] : d || ''; }, had = (k) => { const d = disk[k]; return Array.isArray(d) ? d[1] : d || ''; };
      if (this.canEdit(s) && !(a.loose && a.loose(s.ws, s.item))) {
        const was = {};
        for (const k of Object.keys(disk)) if (file(k)) was[k] = file(k);
        for (const [k, T] of Object.entries(s.text || {})) if (T.file !== undefined) was[k] = this.markOf(s, k, T.file);
        if (this.capture(s, this.edits(s, now, s.seen, was).filter(([k]) => known(k)), '')) this.save(s);
        this.inFile(s, now);
      }
      const keys = Object.keys(s.state).filter((k) => known(k) && ((s.text || {})[k] || this.stateMark(s, k) !== had(k)) && this.stateMark(s, k) !== (s.seen[k] || ''));
      if (keys.length) await this.apply(s, { keys, name: s.role === 'owner' ? this.name() : s.from, by: '' });
    }
    this.note(s);
  }
  // What changed here: sealed and sent. A title is the owner's to send.
  capture(s, ops, by) {
    if (!ops.length && (s.role !== 'owner' || s.title === s.sentTitle)) return 0;
    const t = ++s.clock, send = [];
    for (const [k, v] of ops) {
      const T = typeof v === 'string' && this.textOf(s, k);
      if (this.frees(s, k, v)) { (s.freed = s.freed || new Set()).add(k); this.makeSoon(s); }
      if (!T) { s.state[k] = { v, t: [t, this.me.id] }; send.push([k, v, [t, this.me.id]]); continue; }
      // Written in the file as we last knew it: what came since and hasn't reached it stays.
      const cur = s.state[k] ? s.state[k].v : undefined;
      const r = typeof cur === 'string' && T.file !== undefined && cur !== T.file ? this.apps.get(s.app).merge(T.file, v, cur) : { text: v };
      if (r.over && this.apps.get(s.app).keep) this.apps.get(s.app).keep(s.ws, s.item, k, cur, T.by);
      s.state[k] = { v: r.text, t: [t, this.me.id] };
      T.file = v;
      if (by) T.who = by; else delete T.who;
      const op = this.textOp(s, k);
      if (op) send.push(op);
    }
    const a = this.apps.get(s.app), late = a.late ? send.filter(([k]) => a.late(k)) : [];
    this.put(s, late.length ? send.filter((x) => !late.includes(x)) : send, by);
    if (late.length) this.put(s, late, by);
    this.lighten(s, late.map(([k]) => k));
    return ops.length;
  }
  lighten(s, keys) { const a = this.apps.get(s.app); if (a.light) for (const k of keys) if (s.state[k]) s.state[k].v = a.light(k, s.state[k].v); }
  // A text's own record (see the top); nothing for the rest.
  textOf(s, k) {
    const a = this.apps.get(s.app);
    if (!a || !a.merge) return null;
    s.text = s.text || {};
    // on: 0 before anything is in the log; null when it isn't known (shared before Pylon kept this):
    // basis() looks it up.
    return s.text[k] || (s.text[k] = { v: s.state[k] ? s.state[k].v : null, on: s.state[k] ? null : 0, by: '' });
  }
  // Our text as a change to send, unless one is on its way or there's nothing new in it.
  textOp(s, k) {
    const T = this.textOf(s, k), x = s.state[k];
    if (T.sent || T.on === null || !x || x.v === T.v) return null;
    T.sent = rand(6);
    x.t = [++s.clock, this.me.id];
    return [k, x.v, x.t, { on: T.on, id: T.sent, ...(T.over ? { over: true } : {}) }];
  }
  // Seals changes ([key, value, clock, extra]) and sends them.
  put(s, ops, by) {
    if (!ops.length && (s.role !== 'owner' || s.title === s.sentTitle)) return;
    // The relay takes a message up to 1 MB: big values (a design's pictures) go in several, in order.
    // One too big for a message of its own (a page of HTML, a picture) goes in pieces, before the rest.
    const groups = [[]], big = [];
    let size = 0;
    for (const [k, v, t, more] of ops) {
      const json = JSON.stringify(v === undefined ? null : v), n = Buffer.byteLength(json) + k.length;
      if (n > 600 * 1024) { big.push([k, json, t, more]); continue; }
      if (size && size + n > 600 * 1024) { groups.push([]); size = 0; }
      groups[groups.length - 1].push(more ? [k, v, t, more] : [k, v, t]);
      size += n;
    }
    // What it's called goes first: a link opened while the rest is on its way opens.
    if (big.length && s.role === 'owner' && s.title !== s.sentTitle) { s.outbox.push(seal(this.keyOf(s), { from: this.me.id, name: this.name(), by, ops: [], title: s.title, app: s.app })); s.sentTitle = s.title; }
    for (const [k, json, t, more] of big) {
      const id = rand(6), of = Math.ceil(json.length / PIECE);
      for (let i = 0; i < of; i++) s.outbox.push(seal(this.keyOf(s), { from: this.me.id, name: this.name(), by, ops: [], piece: { id, i, of, k, t, more, d: json.slice(i * PIECE, (i + 1) * PIECE) } }));
    }
    groups.forEach((out, i) => {
      if (!out.length && big.length && s.title === s.sentTitle) return;
      const msg = { from: this.me.id, name: this.name(), by, ops: out };
      if (!i && s.role === 'owner' && s.title !== s.sentTitle) { Object.assign(msg, { title: s.title, app: s.app }); s.sentTitle = s.title; }
      s.outbox.push(seal(this.keyOf(s), msg));
    });
    this.flush(s);
  }
  // by: who made the change here (an agent's name), '' for you.
  // Changes here are gathered for a moment, then sent. A change of ours that only put someone
  // else's in finds nothing new, so it isn't sent back.
  changed(app, ws, item, by) {
    const s = this.find(app, ws, item);
    if (!s || !this.canEdit(s)) return;
    s.dirty = { by: by || '' };
    clearTimeout(s.soon);
    s.soon = setTimeout(() => this.inTurn(s, () => this.sync(s)), 200);
  }
  // One thing at a time per share: what changed here is always gathered before someone else's
  // change goes in, so neither is lost.
  inTurn(s, fn) { s.chain = (s.chain || Promise.resolve()).then(fn).catch((e) => console.error('Sharing:', e.message)); return s.chain; }
  async sync(s) {
    clearTimeout(s.soon);
    if (!s.dirty) return;
    const { by } = s.dirty;
    s.dirty = null;
    const a = this.apps.get(s.app);
    let now;
    try { now = await a.read(s.ws, s.item); } catch (e) { return; }
    const t = a.title(s.ws, s.item);
    if (s.role === 'owner' && t && t !== s.title) s.title = t;
    const marks = this.marks(s, now), ops = this.edits(s, now, marks, s.seen);
    s.seen = marks;
    if (this.capture(s, ops, by)) this.save(s);
    this.inFile(s, now);
    // Put together with something that hadn't reached the file: into it.
    const keys = Object.keys(s.text || {}).filter((k) => s.state[k] && now[k] !== undefined && s.state[k].v !== now[k]);
    if (keys.length) await this.apply(s, { keys, name: s.role === 'owner' ? this.name() : s.from, by: '' });
    this.note(s);
  }
  async flush(s) {
    if (s.flushing || !s.outbox.length || !this.S.has(s.id)) return;
    s.flushing = true;
    let again = 5000;
    try {
      while (s.outbox.length) {
        // Never taken by the relay (from before big values went in pieces): it would hold up all the rest.
        if (s.outbox[0].length > MAX_MSG) { console.error('Sharing: a change too big to send was left out of', s.title); s.outbox.shift(); continue; }
        await this.api(s, 'POST', '/m', s.outbox[0], { 'x-write': s.write });
        s.outbox.shift();
        this.saveSoon(s); // (all of it each time: a design of 20 MB goes in some fifty)
        s.full = false;
      }
      s.offline = false;
    } catch (e) {
      if (e.status === 410) return this.gone(s);
      // Its log is full: that's not being offline. The owner's Pylon makes room at once and goes on; anyone
      // else's waits for that, with what's written here kept.
      const full = e.status === 413, room = full && s.role === 'owner' && await this.makeRoom(s);
      const next = full && (room || this.thin(s)); // (something may still fit: a picture deleted makes room)
      s.full = full && room === false;
      s.offline = !full || room === null; // (null: it couldn't be asked)
      if (full) again = next ? 0 : s.role !== 'owner' ? 60000 : s.failed ? Math.max(1000, s.makeAt - Date.now()) : 600000;
      if (full && !next && s.role !== 'owner') this.hi(s, false, { full: true });
      // Its own timer: the one that listens again (connect) has to go on too.
      clearTimeout(s.resend);
      s.resend = setTimeout(() => this.flush(s), again);
    } finally { s.flushing = false; this.tell(s); }
  }
  /* The relay keeps every change, up to a limit. Long before that, the owner's Pylon has it leave those that say
     nothing any more (share-log.js). s.log: { size, max, last } as the relay said when we came in, and what came since. */
  crowded(s) {
    const L = s.log;
    // (Nearly full: soon again, as a guest on an older Pylon doesn't say that it waits.)
    if (s.role !== 'owner' || !L || this.waits(s) || Date.now() - (s.madeAt || 0) < (L.size > L.max * 0.875 ? 5000 : 60000)) return false;
    // Not again for the little that came since the last time.
    return L.size > Math.min(Math.max(L.max / 2, 2 * (L.least || 0)), L.max * 0.875) && L.size - (L.least || 0) > L.max / 16;
  }
  look(s) {
    clearTimeout(s.crowd);
    if (this.crowded(s)) this.makeRoom(s);
    // Too soon after the last time, and nothing more comes in to look again for once it's full.
    else if (s.role === 'owner' && s.log && s.log.size > s.log.max * 0.875) { s.crowd = setTimeout(() => this.look(s), 6000); if (s.crowd.unref) s.crowd.unref(); }
  }
  // True when there's room again; false: what's in it now is too big; null: it couldn't be done just now.
  makeRoom(s) {
    if (!s.log || !this.S.has(s.id)) return Promise.resolve(false); // (a relay from before this doesn't say)
    if (s.making) return s.making;
    if (this.waits(s)) return Promise.resolve(s.failed.big ? false : null);
    s.making = this.room(s).then((r) => {
      // Each try reads the whole log: after one that didn't help, longer until the next.
      const n = s.failed ? s.failed.n + 1 : 1;
      s.failed = r ? null : { n, big: r === false };
      s.makeAt = Date.now() + Math.min(5000 * 2 ** n, 600000);
      return r;
    }).finally(() => { s.making = null; });
    return s.making;
  }
  waits(s) { return !!s.failed && Date.now() < s.makeAt; }
  // Something big goes, where there was no room: worth another try before its time.
  frees(s, k, v) {
    const was = s.failed && s.state[k], a = this.apps.get(s.app);
    return !!was && was.v !== null && ((a && a.weigh && a.weigh(k, was.v)) || JSON.stringify(was.v === undefined ? null : was.v).length) - JSON.stringify(v === undefined ? null : v).length > SMALL;
  }
  makeSoon(s) {
    if (!s.failed || s.role !== 'owner') return;
    s.makeAt = Math.min(s.makeAt, Math.max(Date.now() + 1000, s.madeAt + 20000));
    clearTimeout(s.resend);
    s.resend = setTimeout(() => this.flush(s), s.makeAt - Date.now() + 50);
  }
  // The first of what waits doesn't fit. What a later value took the place of needn't go any more, and the small
  // ones go first: values go by their clocks, whatever the order. True when there's something else to try now.
  thin(s) {
    const key = this.keyOf(s), known = s.out || new Map(), first = s.outbox[0], small = [], rest = [];
    const past = ([k, , t, more]) => !more && !(s.text || {})[k] && !!s.state[k] && later(s.state[k].t, t);
    s.out = new Map(); // what's in the big ones, so that they're opened once
    let titled = false;
    for (let d of s.outbox) {
      let x = known.get(d);
      if (!x) {
        const m = open(key, d), p = m.piece;
        x = { ops: m.ops.map(([k, , t, more]) => [k, 0, t, more]), piece: p && [p.k, 0, p.t, p.more], title: !!m.title };
      }
      if (x.piece && past(x.piece)) continue;
      if (x.ops.some(past)) {
        const m = open(key, d);
        m.ops = m.ops.filter((o) => !past(o));
        if (!m.ops.length && !m.title) continue;
        d = seal(key, m); x.ops = x.ops.filter((o) => !past(o));
      }
      // (What it's called stays in order.)
      if (d.length < SMALL && !x.piece && !(x.title && titled)) small.push(d);
      else { rest.push(d); titled = titled || x.title; s.out.set(d, x); }
    }
    s.outbox = small.concat(rest);
    return !!s.outbox.length && s.outbox[0] !== first;
  }
  async room(s) {
    s.madeAt = Date.now();
    try {
      const { log } = await this.api(s, 'GET', '/m?after=0');
      const a = this.apps.get(s.app), key = this.keyOf(s);
      const r = await slim(log, { open: (d) => open(key, d), texts: !!(a && a.merge) });
      const keep = new Set(r.keep.concat(r.move.flatMap((x) => x.from)));
      const ask = async (add) => {
        const { size } = await this.api(s, 'PUT', '/keep', JSON.stringify({ to: r.to, keep: [...keep], add }), { 'content-type': 'application/json', 'x-owner': s.owner });
        if (s.log) Object.assign(s.log, { size, least: size });
      };
      await ask();
      for (const x of r.move) {
        for (const q of x.from) keep.delete(q);
        await ask(seal(key, { from: this.me.id, name: this.name(), by: '', ops: x.ops }));
      }
      if (!s.log) return null;
      const ok = s.log.max - s.log.size > Math.max(MAX_MSG, s.log.max * 0.05);
      if (ok) this.hi(s, false, { made: true });
      return ok;
    } catch (e) { console.error('Sharing: no room made:', e.message); return e.status === 413 ? false : null; }
  }
  // Why a full one waits, as its page says it.
  fullOf(s) {
    if (!s.full) return '';
    if (s.role === 'owner') return s.log ? 'Too big to keep up to date' : 'Full: its relay has to be updated';
    const o = Object.entries(s.people || {}).find(([, p]) => p.role === 'owner'), here = o && this.people(s).some((p) => p.id === o[0] && p.here);
    return here ? (o[1].room ? '' : `Full until ${s.from} updates Pylon`) : `Full until ${s.from} opens Pylon`;
  }
  // A change from the log: values whose clock is later than ours win.
  take(s, m, quiet) {
    if (m.seq <= s.seq) return null;
    s.seq = m.seq;
    if (s.log && m.seq > s.log.last) { s.log.last = m.seq; s.log.size += m.d.length; }
    const x = open(this.keyOf(s), m.d);
    if (!x || !Array.isArray(x.ops)) return null;
    if (x.title && s.role !== 'owner') s.title = x.title;
    if (x.from !== this.me.id && !quiet && !(s.people[x.from] && !s.people[x.from].left)) this.hi(s); // someone new: say we're here
    if (x.from !== this.me.id) this.seen(s, x.from, x.name);
    // Our own too: they're in the log when a link is opened again after leaving it. Those we have
    // already are no later than ours, so nothing comes of them.
    const ops = x.ops.slice(), p = x.piece;
    // (whole: come already. A sender that was cut off may send its last ones twice.)
    if (p && p.id && !(s.whole || []).includes(p.id) && p.of > 0 && p.of < 10000 && p.i >= 0 && p.i < p.of) {
      const got = (s.pieces = s.pieces || {})[p.id] || (s.pieces[p.id] = {});
      got[p.i] = String(p.d); if (p.i === 0) Object.defineProperty(got, 'k', { value: p.k, enumerable: false });
      if (Object.keys(got).length === p.of) {
        delete s.pieces[p.id];
        s.whole = (s.whole || []).concat(p.id).slice(-50);
        try { ops.push([p.k, JSON.parse(Array.from({ length: p.of }, (_, i) => got[i]).join('')), p.t, p.more]); } catch (e) { /* not whole */ }
      }
    }
    const keys = [];
    for (const [k, v, t, more] of ops) {
      if (!Array.isArray(t)) continue;
      s.clock = Math.max(s.clock, Number(t[0]) || 0);
      if (s.freed && x.from === this.me.id && s.freed.delete(k)) this.makeSoon(s); // ours, and it's in the log now
      if (typeof v === 'string' && this.textOf(s, k)) {
        if (this.takeText(s, m.seq, k, v, t, more, x, quiet)) keys.push(k);
        const op = quiet ? null : this.textOp(s, k);
        if (op) this.put(s, [op], s.text[k].who || '');
        continue;
      }
      if (later(t, s.state[k] && s.state[k].t)) { if (this.frees(s, k, v)) this.makeSoon(s); s.state[k] = { v, t }; keys.push(k); }
    }
    return keys.length ? { keys, name: x.name, by: x.by } : null;
  }
  // A change to a text, from the log. True when ours reads otherwise now.
  takeText(s, seq, k, v, t, more, x, quiet) {
    const T = this.textOf(s, k), a = this.apps.get(s.app);
    const ours = !!(more && T.sent && more.id === T.sent);
    if (ours) T.sent = '';
    // Made on another than the last that counted: left by everyone; if it's ours, it goes again (take).
    if (more && T.on !== null && more.on < T.on) return false;
    // One that had no room for the last (both rewrote the same part): that one is kept beside it.
    if (more && more.over && !quiet && a.keep && this.canEdit(s) && typeof T.v === 'string' && T.v !== v) a.keep(s.ws, s.item, k, T.v, T.by);
    const base = typeof T.v === 'string' ? T.v : v, mine = s.state[k] && typeof s.state[k].v === 'string' ? s.state[k].v : base;
    Object.assign(T, { v, on: seq, by: x.by ? `${x.name} · ${x.by}` : x.name });
    if (ours) { T.over = false; return false; } // ours may read on from it already
    const r = mine === base ? { text: v } : a.merge(base, mine, v);
    if (r.over) T.over = true;
    if (r.text === v) T.over = false;
    s.state[k] = { v: r.text, t: [Math.max(Number(t[0]) || 0, s.clock), t[1]] };
    return r.text !== mine;
  }
  // A text shared before Pylon kept which change counted last: looked up in the log, once.
  async basis(s) {
    const a = this.apps.get(s.app);
    if (!a || !a.merge) return;
    for (const [k, x] of Object.entries(s.state)) if (typeof x.v === 'string') this.textOf(s, k);
    const keys = Object.entries(s.text || {}).filter(([, T]) => T.on === null).map(([k]) => k);
    if (!keys.length) return;
    const { log } = await this.api(s, 'GET', '/m?after=0');
    await this.inTurn(s, async () => {
      const tmp = { id: s.id, app: s.app, key: s.key, role: 'guest', state: {}, clock: 0, seq: 0, people: {} };
      for (const m of log) if (m.seq <= s.seq) this.take(tmp, m, true);
      const send = [];
      for (const k of keys) {
        const T = s.text[k], was = (tmp.text || {})[k];
        if (T.on !== null) continue;
        Object.assign(T, was ? { v: was.v, on: was.on, by: was.by } : { v: null, on: 0 });
        const op = this.canEdit(s) && this.textOp(s, k);
        if (op) send.push(op);
      }
      if (send.length) this.put(s, send, '');
      this.save(s);
    });
  }
  // Someone's change, put into the app's own thing; by: who, as the app shows it ("Ben · Codex").
  async apply(s, got) {
    const a = this.apps.get(s.app);
    // Gone from here (moved away outside Pylon): not made anew.
    if (a.exists && !a.exists(s.ws, s.item)) return;
    try { await a.write(s.ws, s.item, this.values(s), got.by ? `${got.name} · ${got.by}` : got.name, got.keys); }
    catch (e) { console.error('Sharing:', e.message); return; }
    this.lighten(s, got.keys);
    if (s.app === 'apps') return;
    // Now it reads as they made it: that's no edit of ours. One made here meanwhile still is.
    try {
      const read = await a.read(s.ws, s.item), now = this.marks(s, read), seen = s.seen || {}, theirs = new Set(got.keys);
      for (const k of new Set(Object.keys(now).concat(Object.keys(seen)))) if (theirs.has(k) || !s.seen || (now[k] || '') === this.stateMark(s, k)) { if (now[k]) seen[k] = now[k]; else delete seen[k]; }
      s.seen = seen;
      this.inFile(s, read);
    } catch (e) { /* gone */ }
    this.note(s);
  }
  seen(s, id, name, role) {
    if (!id) return;
    const p = s.people[id] || (s.people[id] = {});
    p.name = name || p.name || 'Someone';
    p.seen = Date.now();
    if (role !== undefined && role !== null) p.role = role;
    p.left = false;
  }
  // more: { full } it takes nothing more, says a guest; { made } there's room again, says the owner.
  hi(s, leaving, more) {
    const d = seal(this.keyOf(s), { ...more, hi: true, from: this.me.id, name: this.name(), role: s.role === 'owner' ? 'owner' : s.write ? 'edit' : 'view', left: !!leaving, room: s.role === 'owner' && !!s.log });
    this.api(s, 'POST', '/hi', d).catch(() => {});
  }
  gone(s) {
    s.gone = true;
    this.emit('gone', Object.assign(this.view(s), { ws: s.ws, item: s.item }));
    this.drop(s);
  }
  // Listening: the log after what we have, then each change as it comes.
  async connect(s) {
    if (s.conn) s.conn.abort();
    const ctl = new AbortController();
    s.conn = ctl;
    clearTimeout(s.retry);
    clearInterval(s.idle);
    let heard = Date.now(), dead = false;
    const again = () => { if (s.conn === ctl && this.S.has(s.id)) { clearInterval(s.idle); s.offline = true; this.tell(s); clearTimeout(s.retry); s.retry = setTimeout(() => this.connect(s), 4000); } };
    s.idle = setInterval(() => { if (Date.now() - heard > QUIET_MS) { dead = true; ctl.abort(); again(); } }, 10000);
    if (s.idle.unref) s.idle.unref();
    try {
      const r = await fetch(`${s.relay}/v1/s/${s.id}/live?after=${s.seq}`, { signal: ctl.signal });
      if (r.status === 410) return this.gone(s);
      if (!r.ok || !r.body) return again();
      const L = /^(\d+)\/(\d+)\/(\d+)$/.exec(r.headers.get('x-log') || '');
      s.log = L ? { size: +L[1], max: +L[2], last: +L[3], least: (s.log || {}).least } : null;
      await this.basis(s);
      s.offline = false;
      this.hi(s);
      setTimeout(() => { if (s.conn === ctl) this.hi(s); }, 3000);
      this.flush(s);
      this.tell(s);
      this.look(s);
      const dec = new TextDecoder();
      let buf = '';
      for await (const chunk of r.body) {
        heard = Date.now();
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const ev = buf.slice(0, i); buf = buf.slice(i + 2);
          const line = ev.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          let m; try { m = JSON.parse(line.slice(6)); } catch (e) { continue; }
          if (m.gone) return this.gone(s);
          if (m.hi) {
            const h = open(this.keyOf(s), m.hi);
            if (!h || h.from === this.me.id) continue;
            const known = s.people[h.from] && !s.people[h.from].left;
            this.seen(s, h.from, h.name, h.role);
            s.people[h.from].room = !!h.room;
            if (h.left) s.people[h.from].left = true;
            else if (!known) this.hi(s); // someone new: say we're here too
            // (Only when it can be so: anyone with a link to view can say it too.)
            if (h.full && s.role === 'owner' && s.log && s.log.size + MAX_MSG > s.log.max && Date.now() - (s.madeAt || 0) > 5000) this.makeRoom(s);
            if (h.made && s.full) this.flush(s);
            this.tell(s);
            continue;
          }
          await this.inTurn(s, async () => {
            await this.sync(s);
            const got = this.take(s, m);
            // Written down before it goes into the file: else, after a crash, theirs reads as an edit made here.
            if (got) { this.save(s); await this.apply(s, got); }
            this.saveSoon(s);
          });
          this.tell(s);
          this.look(s);
        }
      }
      again();
    } catch (e) { if (!ctl.signal.aborted && !dead) again(); }
  }
  startAll() {
    for (const s of this.S.values()) {
      s.outbox = s.outbox || [];
      if (s.ending) { this.end(s); continue; }
      // Changed just before Pylon closed, or while it was. (An app goes out when published.)
      if (s.app !== 'apps') this.inTurn(s, () => this.catchUp(s));
      this.connect(s);
    }
    // (tell: someone not heard for a while isn't here any more)
    this.tick = setInterval(() => { for (const s of this.S.values()) if (!s.ending) { if (!s.offline) this.hi(s); this.tell(s); this.look(s); } }, HI_MS);
    this.tick.unref();
  }
  list() { return [...this.S.values()].filter((s) => !s.ending).map((s) => this.view(s)); }
}

module.exports = { Share, parseLink, seal, open };
