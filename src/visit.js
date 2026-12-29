'use strict';
// The projects of other people's Pylons that this one is a guest of: the other end of src/guests.js. Joined with an invitation,
// each is a row in the left panel with its agents, whose conversations are kept here as conversations of their own
// (kind 'there'): so all that was said can be read while the owner's Mac is off. Their work runs over there; here nothing runs.
//
// What comes over the link is someone else's: only what's named in talk(), stepIn and viewOf is taken from it, and a file's name
// is a place in the folder it's for, never one outside it.
// Kept in joined.json, sealed as the vault is: it holds each connection's key.
const { EventEmitter } = require('events');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');
const { joinLink, Link } = require('./link');
const { execFile } = require('child_process');

const PIECE = 240 * 1024, MAX = 50 * 1024 * 1024, STEPS = 3000;
// How much of one project is kept here without the user asking for it: what's sent is the owner's to say, the disk isn't.
// Files past it come when they're opened; of longer conversations the oldest steps lose what came back, then their words.
const FILES = 200 * 1024 * 1024, TALK = 8e6, TALKS = 60e6, MANY = 300;
const str = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const num = (n) => (Number.isFinite(n) ? n : 0);
const list = (l, n) => (Array.isArray(l) ? l : []).slice(0, n).filter((x) => x && typeof x === 'object');
const web = (u) => { try { return /^https?:$/.test(new URL(u).protocol) ? String(u).slice(0, 2000) : ''; } catch (e) { return ''; } };
// A step, each field of the type its page takes it for: an odd one would keep the page, or a phone's whole list, from being drawn.
// A kind that isn't drawn here stands as an empty one: the owner's side counts the steps.
const KINDS = new Set(['text', 'you', 'cmd', 'files', 'agent', 'hooknote', 'plan']);
const WORDS = { text: 200000, cmd: 20000, desc: 2000, out: 20000, state: 20, sub: 100, id: 100, title: 300, re: 2000, tone: 20 };
function stepIn(x) {
  if (!KINDS.has(x.kind)) return { kind: 'plan' };
  const o = { kind: x.kind };
  for (const [k, n] of Object.entries(WORDS)) if (typeof x[k] === 'string') o[k] = x[k].slice(0, n);
  for (const k of ['at', 'ms']) if (Number.isFinite(x[k])) o[k] = x[k];
  for (const k of ['names', 'files']) if (Array.isArray(x[k])) o[k] = x[k].slice(0, 200).map(below).filter(Boolean);
  if (x.shown) o.shown = true;
  if (o.kind === 'cmd') o.cmd = o.cmd || ''; else if (o.kind === 'files') o.names = o.names || []; else if (o.kind === 'agent') o.title = o.title || 'Subagent'; else if (o.kind !== 'plan') o.text = o.text || '';
  return o;
}
// The steps, with no more words in them than there's room for: the newest keep theirs.
const said = (s) => (s.text || '').length + (s.cmd || '').length + (s.desc || '').length + (s.title || '').length + (s.re || '').length + (s.names || []).concat(s.files || []).join('').length + 40;
function fit(steps, room) {
  const l = steps.slice();
  for (let i = l.length - 1; i >= 0; i--) if ((room -= said(l[i])) < 0) { room = 0; l[i] = { kind: 'plan' }; }
  for (let i = l.length - 1; i >= 0; i--) if (l[i].out && (room -= l[i].out.length) < 0) { room = 0; l[i] = Object.assign({}, l[i], { out: '' }); }
  return l;
}
// The mark of a file from elsewhere, as a browser gives a download: macOS asks before it opens one that could do something.
const mark = (f) => new Promise((ok, no) => execFile('/usr/bin/xattr', ['-w', 'com.apple.quarantine', `0081;${Math.floor(Date.now() / 1000).toString(16)};Pylon;`, f], (e) => (e ? no(new Error('That file couldn’t be marked as one from elsewhere, so it isn’t kept.')) : ok())));
// A name with folders in it, as a place below one; '' for one that leads out of it, or into what's hidden.
function below(rel) {
  const l = str(rel, 1000).split('/').filter(Boolean);
  return l.length && l.length < 12 && !l.some((x) => x.startsWith('.') || x.includes('\0')) ? l.join('/') : '';
}

function itemOf(x) { const rel = below(x.rel); return rel && { rel, name: rel.split('/').pop(), at: num(x.at), about: str(x.about, 300), ...(x.folder ? { folder: true, count: num(x.count) } : {}) }; }
function viewOf(v) {
  return { name: str(v.name, 100), missing: !!v.missing, busy: str(v.busy, 100), items: list(v.items, 1000).map(itemOf).filter(Boolean),
    agents: list(v.agents, 100).map((a) => ({ id: str(a.id, 40), name: str(a.name, 100), under: !!a.under })),
    versions: list(v.versions, 100).map((x) => ({ id: str(x.id, 100), name: str(x.name, 300), by: str(x.by, 200), at: num(x.at), about: str(x.about, 5000) })),
    products: list(v.products, 50).map((p) => ({ name: str(p.name, 100), what: str(p.what, 300), versions: list(p.versions, 50).map((y) => ({ id: str(y.id, 100), name: str(y.name, 100), about: str(y.about, 300), at: num(y.at), word: 'Open', url: web(y.url) })).filter((y) => y.url) })).filter((p) => p.versions.length) };
}

// o: { file, safe, me() (this user's name, as the owner reads it), outside, dir(v) (where its files are kept here),
//   tasks: { of(v) → its conversations, add(v, agent), set(id, patch), dir(id) }, agents(v) (which are shared now: v.agents), changed(v), over(v, why) }
class Visits extends EventEmitter {
  constructor(o) {
    super();
    this.o = o; this.links = new Map(); this.data = { list: [] };
    try { if (fs.existsSync(o.file)) this.data = Object.assign(this.data, JSON.parse(o.safe.decryptString(Buffer.from(fs.readFileSync(o.file, 'utf8'), 'base64')))); } catch (e) { console.error('Visits:', e.message); this.shut = true; }
  }
  // (What couldn't be opened isn't written over.)
  save() { clearTimeout(this.saveT); this.saveT = null; if (!this.shut) KEEP.write(this.o.file, this.o.safe.encryptString(JSON.stringify(this.data)).toString('base64'), { mode: 0o600 }); }
  later() { if (!this.saveT) this.saveT = setTimeout(() => this.save(), 2000); }
  start() { for (const v of this.live()) this.open(v); }
  quit() { if (this.saveT) this.save(); for (const g of this.links.values()) g.link.end(); }
  live() { return this.data.list.filter((v) => !v.over); }
  get(id) { return this.data.list.find((v) => v.id === id) || null; }
  on_(id) { const g = this.links.get(id); return !!g && g.on && g.link.isOpen; }

  /* An invitation, taken: L from parseInvite. → the project here. */
  async join(L, ws, signal) {
    if (this.shut || !this.o.safe.isEncryptionAvailable()) throw new Error('Pylon can’t open its Keychain, where the project’s key is kept.');
    const was = this.data.list.find((v) => v.invite === L.room);
    if (was && !was.over) return was;
    const j = await joinLink(L, { name: this.o.me(), kind: 'mac', signal });
    const v = { id: 'v' + crypto.randomBytes(5).toString('hex'), ws, invite: L.room, name: L.project, from: L.from, key: j.key, room: j.room, relay: j.relay, added: Date.now(), over: 0, agents: [], view: null, got: {} };
    this.data.list.push(v); this.save();
    this.o.outside(() => this.open(v));
    this.o.changed(v);
    return v;
  }
  open(v) {
    const l = new Link({ key: v.key, room: v.room, relay: v.relay, home: false }), g = { link: l, on: false, talks: 0 };
    this.links.set(v.id, g);
    const safely = (fn) => (d) => { try { if (this.links.get(v.id) === g) fn(d && typeof d === 'object' ? d : {}); } catch (e) { console.error('Visits:', e.message); } };
    const hi = () => l.call('hi', { v: 1 }).then((r) => {
      if (this.links.get(v.id) !== g) return;
      g.on = true; v.from = str(r.from, 100) || v.from; v.name = str(r.project, 100) || v.name; this.later();
      this.o.changed(v); this.pump(v);
    }, (e) => { if (l.isOpen && /isn’t shared/.test(e.message)) this.end(v, 'stopped'); });
    l.on('open', hi);
    l.on('lost', () => { g.on = false; this.o.changed(v); });
    l.on('gone', () => this.end(v, 'stopped'));
    l.on('event', (ev, d) => ({ talk: safely((x) => this.talk(v, x)), agents: safely((x) => this.agents(v, x)), project: safely((x) => { v.view = viewOf(x); v.name = v.view.name || v.name; this.later(); this.o.changed(v); }), bye: () => this.end(v, 'stopped'),
      // Its owner put it away, or has it back.
      away: safely((x) => { if (x.on) { g.on = false; this.o.changed(v); } else hi(); }) }[ev] || (() => {}))(d));
    l.start();
  }
  // It isn't shared any more, or the user put it away: it leaves the left panel, and its conversations are kept.
  end(v, why) {
    if (v.over) return;
    v.over = Date.now(); this.save();
    const g = this.links.get(v.id);
    this.links.delete(v.id);
    if (g) g.link.end();
    this.o.over(v, why);
  }
  async leave(v) {
    const g = this.links.get(v.id);
    // (Not there now: the owner sees them as a guest until they stop it. Nothing more of it comes here.)
    if (this.on_(v.id)) await Promise.race([g.link.call('leave', {}).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    this.end(v, 'left');
  }
  call(v, fn, a) {
    const g = this.links.get(v.id);
    if (!this.on_(v.id)) return Promise.reject(Object.assign(new Error(`${v.from}’s Mac is off.`), { off: true }));
    return g.link.call(fn, a || {});
  }

  /* What comes. */
  task(v, agent) { return this.o.tasks.of(v).find((t) => t.there.agent === agent) || null; }
  talk(v, d) {
    const h = d.head || {}, id = str(h.agent, 40);
    if (!id) return;
    // (Only of those it shares: they're said first.)
    let t = this.task(v, id);
    if (!t) { if (!(v.agents || []).includes(id) || this.o.tasks.of(v).length >= MANY) return; t = this.o.tasks.add(v, id); this.o.agents(v); }
    const by = Date.now() - num(d.clock), off = Math.abs(by) > 2000 && num(d.clock) ? by : 0, here = (x) => (x ? num(x) + off : 0);
    const others = this.o.tasks.of(v).reduce((n, x) => n + (x === t ? 0 : x.there.size || 0), 0), left = Math.min(TALK, TALKS - others), room = Math.max(5e4, left);
    // (What's around the steps counts too, and past the room only its beginning is kept.)
    const long = left > 0 ? 200000 : 2000, prompt = str(h.prompt, long), answer = str(h.answer, long), queue = list(h.queue, 50).map((m) => ({ id: str(m.id, 40), text: str(m.text, long / 10), files: (Array.isArray(m.files) ? m.files : []).slice(0, 200).map(below).filter(Boolean) }));
    const steps = fit((t.steps || []).slice(0, Math.max(0, d.keep | 0)).concat(list(d.steps, STEPS).map((s) => { const x = stepIn(s); if (x.at) x.at = here(x.at); return x; })).slice(-STEPS), room);
    const size = steps.reduce((n, s) => n + said(s) + (s.out || '').length, prompt.length + answer.length + queue.reduce((n, m) => n + m.text.length + m.files.join('').length, 0));
    const q = h.ask && { id: str(h.ask.id, 40), type: 'question', ask: str(h.ask.ask, 2000), options: list(h.ask.options, 20).map((o) => ({ label: str(o.label, 300), desc: str(o.desc, 500) })), multi: !!h.ask.multi };
    const status = ['running', 'needs', 'done', 'stopped', 'failed', 'waits'].includes(h.status) ? h.status : 'done', first = !t.there.seen;
    this.o.tasks.set(t.id, { name: str(h.name, 100) || t.name, about: str(h.about, 1000), starts: list(h.starts, 5).map((s) => ({ say: str(s.say, 200), makes: str(s.makes, 40) })), prompt, attached: (Array.isArray(h.attached) ? h.attached : []).slice(0, 200).map(below).filter(Boolean),
      steps, answer, error: str(h.error, 2000), turnAt: here(h.turnAt), ms: num(h.ms),
      there: Object.assign({}, t.there, { seen: true, size, under: str(h.under, 40), status, waits: !!h.waits, ask: q || null, queue, out: (t.there.out || []).filter((m) => !m.sent) }) }, first);
    this.fetch(v, t.id);
  }
  // Those that are shared now, in their order. One that isn't any more leaves the panel, as the project would.
  agents(v, d) {
    v.agents = [...new Set((Array.isArray(d.ids) ? d.ids : []).map((x) => str(x, 40)).filter(Boolean))].slice(0, 100); this.later();
    this.o.agents(v);
    this.o.changed(v);
  }

  /* What goes. A message waits here until the owner's Mac has it. */
  say(t, text, files) {
    this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { out: (t.there.out || []).concat({ id: crypto.randomBytes(8).toString('hex'), text, files: files || [], at: Date.now() }) }) });
    const v = this.get(t.there.v);
    if (v) this.pump(v);
    return true;
  }
  takeBack(t, id) {
    const m = (t.there.out || []).find((x) => x.id === id);
    if (!m || m.sent || this.going === m.id) return null;
    this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { out: t.there.out.filter((x) => x !== m) }) });
    return { text: m.text, files: m.files };
  }
  async pump(v) {
    const g = this.links.get(v.id);
    if (!g || g.pumping || !this.on_(v.id)) return;
    g.pumping = true;
    const next = () => { for (const t of this.o.tasks.of(v)) { const m = (t.there.out || []).find((x) => !x.sent && !x.no); if (m) return [t, m]; } return null; };
    const note = (t, m, patch) => this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { out: (t.there.out || []).map((x) => (x.id === m.id ? Object.assign({}, x, patch) : x)) }) });
    try {
      for (let x; this.on_(v.id) && (x = next());) {
        const [t, m] = x;
        try {
          this.going = m.id;
          const fs_ = await this.send(v, m.files);
          await this.call(v, 'say', { agent: t.there.agent, mid: m.id, text: m.text, files: fs_ });
          note(t, m, { sent: Date.now() }); // (shown until its conversation comes with it)
          setTimeout(() => { const y = (t.there.out || []).filter((z) => z.id !== m.id); if (y.length !== (t.there.out || []).length) this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { out: y }) }); }, 3000);
        } catch (e) {
          if (!this.on_(v.id)) break; // (it goes again once they're back; its number says it's the same one)
          note(t, m, { no: e.message });
        } finally { this.going = ''; }
      }
    } finally { g.pumping = false; }
  }
  // Files of this Mac, sent: the numbers they have over there.
  async send(v, paths) {
    const ids = [];
    for (const p of paths || []) {
      const f = crypto.randomBytes(8).toString('hex'), b = await fs.promises.readFile(p);
      if (b.length > MAX) throw new Error(`${path.basename(p)} is over 50 MB.`);
      for (let at = 0; at === 0 || at < b.length; at += PIECE) await this.call(v, 'file', { f, name: path.basename(p), first: !at, last: at + PIECE >= b.length, d: b.subarray(at, at + PIECE).toString('base64') });
      ids.push(f);
    }
    return ids;
  }
  async answer(t, a, files) {
    const v = this.get(t.there.v);
    const ok = await this.call(v, 'answer', { agent: t.there.agent, q: String(a.q || (t.there.ask || {}).id || ''), choice: a.choice, picked: a.picked, text: a.text, files: await this.send(v, files) });
    if (ok) this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { ask: null, status: 'running' }) }); // (until it says so itself)
    return true;
  }
  stop(t) { return this.call(this.get(t.there.v), 'stop', { agent: t.there.agent }); }
  now(t, qid) { return this.call(this.get(t.there.v), 'now', { agent: t.there.agent, qid }); }

  /* Files of it, kept here once they've come. */
  // room: more than that isn't taken now (the error says how big it is).
  async take(v, ask, to, root, room = MAX) {
    const parts = [];
    for (let at = 0, size = 1; at < size;) {
      const r = await ask(at), b = Buffer.from(str(r && r.d, 2e6), 'base64');
      size = num(r && r.size);
      if (size > MAX) throw new Error(`${path.basename(to)} is over 50 MB. It can’t be opened from here.`);
      if (size > room) throw Object.assign(new Error('Later.'), { size });
      if (!b.length && size) throw new Error('That file didn’t arrive. Try again.');
      parts.push(b); at += b.length;
      if (!size) break;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!KEEP.within(KEEP.real(path.dirname(to)), KEEP.real(root))) throw new Error('That file has no place here.');
    const half = `${to}.${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(half, Buffer.concat(parts), { flag: 'wx', mode: 0o600 });
    try { await mark(half); fs.renameSync(half, to); } catch (e) { fs.rmSync(half, { force: true }); throw e; }
    return to;
  }
  // What the files kept without asking come to.
  held(v) { let n = 0; for (const t of this.o.tasks.of(v)) for (const f of Object.keys(t.there.got || {})) try { n += fs.statSync(path.join(this.o.tasks.dir(t.id), f)).size; } catch (e) { /* not here */ } return n; }
  // One that's still over there (there.later: its size), as it's opened.
  async shown(t, name) {
    if (!Object.hasOwn(t.there.later || {}, name)) return;
    const v = this.get(t.there.v), dir = this.o.tasks.dir(t.id);
    await this.take(v, (from) => this.call(v, 'shown', { agent: t.there.agent, name, from }), path.join(dir, name), dir);
    const later = Object.assign({}, t.there.later); delete later[name];
    this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { later }) });
  }
  // What an agent showed in a conversation: fetched as it comes, so it's there when their Mac is off too.
  async fetch(v, id) {
    const g = this.links.get(v.id);
    if (!g) return;
    g.want = (g.want || new Set()).add(id);
    if (g.fetching) return;
    g.fetching = true;
    try {
      for (let one; this.on_(v.id) && (one = [...g.want][0]);) {
        g.want.delete(one);
        const t = this.o.tasks.of(v).find((x) => x.id === one), due = new Map();
        for (const s of (t && t.steps) || []) if (s.kind === 'files' && s.shown) for (const n of s.names || []) due.set(n, s.at || 1);
        if (!t) continue;
        const was = t.there.got || {}, got = {}, later = {}, dir = this.o.tasks.dir(one);
        for (const n of due.keys()) { if (was[n]) got[n] = was[n]; if ((t.there.later || {})[n]) later[n] = t.there.later[n]; }
        let room = FILES - this.held(v);
        for (const [n, at] of due) {
          if (got[n] === at || !this.on_(v.id)) continue;
          try { await this.take(v, (from) => this.call(v, 'shown', { agent: t.there.agent, name: n, from }), path.join(dir, n), dir, Math.max(0, Math.min(room, MAX))); room -= fs.statSync(path.join(dir, n)).size; delete later[n]; } catch (e) { if (!this.on_(v.id)) break; if (e.size) later[n] = e.size; else console.error('Visits, a file:', e.message); }
          got[n] = at; this.o.tasks.set(one, { there: Object.assign({}, t.there, { got: Object.assign({}, got), later: Object.assign({}, later) }) });
        }
      }
    } finally { g.fetching = false; }
  }
  // One of its Resources: from there, or the one kept here when their Mac is off.
  async file(v, rel) {
    const r = below(rel), dir = this.o.dir(v), to = r && path.join(dir, r);
    if (!to) throw new Error('That isn’t there any more.');
    if (!this.on_(v.id)) { if (fs.existsSync(to)) return to; throw new Error(`${v.from}’s Mac is off. This opens when it’s on again.`); }
    return this.take(v, (from) => this.call(v, 'bytes', { rel: r, from }), to, dir);
  }
  kept(v, rel) { const r = below(rel), to = r && path.join(this.o.dir(v), r); return to && fs.existsSync(to) && KEEP.within(KEEP.real(to), KEEP.real(this.o.dir(v))) && fs.statSync(to).isFile() ? to : null; }
  async list(v, rel) { const r = await this.call(v, 'list', { rel }); return { rel: r && r.rel ? below(r.rel) : '', items: list(r && r.items, 1000).map(itemOf).filter(Boolean) }; }
}
module.exports = { Visits, viewOf, below };
