'use strict';
// The guests of this Pylon's projects, over the sealed link (src/link.js): letting one in with an invitation, and what each may
// see and do from their own Pylon. What a project shares is src/shared.js; the box a guest's agent works in, src/guest.js.
//
// A guest is no device: they get no screen and no page of this Pylon, only the calls below. Each looks anew whether they are
// still a guest and the agent is still shared. An agent's id stands for their own conversation with it, the only one they reach.
// All that's sent goes through clean(): not the owner's account, nor where things are on this Mac.
// Kept in guests.json, sealed as the vault is: it holds each connection's key.
const { EventEmitter } = require('events');
const crypto = require('crypto');
const fs = require('fs');
const KEEP = require('./keep');
const { LinkOffer, Link, makeInvite } = require('./link');

const V = 1; // what's said between the two: the guest's Pylon may be newer or older
const SOON = 200, FILE_MAX = 50 * 1024 * 1024, KEPT = 60, STEPS = 3000, OUT = 20000;
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) : s; };
const base = (p) => String(p).split('/').pop();

/* ---------- What's sent ---------- */
// home: this Mac's home folder; mine: words that are the owner's own (their accounts' addresses, the Mac user's names).
function cleaner(home, mine) {
  const at = home.replace(/\//g, '-'), words = mine.filter((w) => w && w.length > 3).sort((a, b) => b.length - a.length);
  const one = (s) => {
    s = s.split(home).join('~').split(at).join('-~');
    for (const w of words) if (s.toLowerCase().includes(w.toLowerCase())) s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), w.includes('@') ? 'the owner’s account' : 'the owner');
    return s;
  };
  const all = (v) => (typeof v === 'string' ? one(v) : Array.isArray(v) ? v.map(all) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, all(x)])) : v);
  return all;
}
// A step as the guest's Pylon draws it. Only what's named here: something new in a step isn't sent by itself.
const STEP = ['kind', 'text', 'cmd', 'desc', 'out', 'state', 'sub', 'id', 'title', 'names', 'shown', 'at', 're', 'answer', 'tone', 'items', 'ms'];
function stepOf(s) {
  const o = {};
  for (const k of STEP) if (s[k] !== undefined) o[k] = typeof s[k] === 'string' ? cut(s[k], k === 'text' ? 200000 : OUT) : s[k];
  if (s.files) o.files = s.files.map(base);
  return o;
}
// The conversation t of an agent (null: nothing said yet). q: the question that waits for the guest.
function talkOf(a, t, q) {
  const head = { agent: a.id, name: a.name, about: a.about || '', starts: a.starts || [], under: a.under || '' };
  if (!t) return { head: Object.assign(head, { status: 'new' }), steps: [] };
  const waits = t.status === 'needs' && !q;
  return { head: Object.assign(head, { status: t.status, waits, prompt: t.prompt, attached: (t.attached || []).map(base), created: t.created, updated: t.updated, turnAt: t.turnAt || 0, ms: t.ms || 0, error: t.error || '', answer: t.answer || '',
    queue: (t.queue || []).filter((m) => !m.ran && !m.from).map((m) => ({ id: m.id, text: m.text, files: (m.files || []).map(base) })),
    ask: q ? { id: q.id, type: 'question', ask: q.ask, options: (q.options || []).map((o) => ({ label: o.label, desc: o.desc || '' })), multi: !!q.multi } : null }),
  steps: (t.steps || []).slice(-STEPS).map(stepOf) };
}

/* ---------- Each guest ---------- */
// o: { file, safe, relay(), outside, me() (the owner's name), home, mine() (words never sent), changed(project),
//   project(id) → { id, name } or null, kept(d) (it's still shared with them, archived or not), fresh() (looks again whose AI account it is), join(id, { id, name }) → their name here, left(id, guest),
//   agents(link) → those shared, may(link, agent) → that agent, or throws; talk(link, agent) → { t, q },
//   say(link, agent, text, files), answer(link, agent, a), stop(link, agent), now(link, agent, qid), save(name, type, data) → a path,
//   view(link) → the project's page, list(link, rel), bytes(link, rel, from), shown(link, agent, name, from), add(link, paths, rel), back(link, to) }
class Guests extends EventEmitter {
  constructor(o) {
    super();
    this.o = o; this.on_ = new Map(); this.waits = new Map(); this.data = { invites: {}, links: [] };
    try { if (fs.existsSync(o.file)) this.data = Object.assign(this.data, JSON.parse(o.safe.decryptString(Buffer.from(fs.readFileSync(o.file, 'utf8'), 'base64')))); } catch (e) { console.error('Guests:', e.message); this.shut = true; }
  }
  // (What couldn't be opened isn't written over.)
  save() { if (!this.shut) KEEP.write(this.o.file, this.o.safe.encryptString(JSON.stringify(this.data)).toString('base64'), { mode: 0o600 }); }
  start() {
    this.sync();
    for (const [id, L] of Object.entries(this.data.invites)) this.wait(id, L);
    for (const d of this.data.links) this.add(d);
  }
  // Whoever isn't a guest any more is let go, and a project that isn't shared any more has no invitation.
  // (Archived, it's only shut: its guests are told, and it's open to them again once it's back.)
  sync() {
    for (const d of this.data.links.slice()) if (!this.o.kept(d)) this.remove(d); else this.shutOrNot(d);
    for (const id of Object.keys(this.data.invites)) if (!this.o.kept({ project: id })) this.uninvite(id);
  }
  shutOrNot(d) {
    const g = this.on_.get(d.id), away = !this.o.guest(d);
    if (!g || g.away === away) return;
    g.away = away; g.on = false;
    g.link.event('away', { on: away });
  }

  /* An invitation: a link that lets in one person, for a day. One at a time for a project: asked again, it's the one that waits. */
  async invite(id) {
    const p = this.o.project(id);
    if (!p) throw new Error('That project isn’t there any more.');
    if (!this.o.safe.isEncryptionAvailable() || this.shut) throw new Error('Pylon can’t open its Keychain, where the link’s key is kept.');
    this.making = this.making || new Map();
    if (!this.data.invites[id]) {
      if (!this.making.has(id)) this.making.set(id, LinkOffer.make(this.o.relay()).finally(() => this.making.delete(id)));
      const L = await this.making.get(id).catch(() => { throw new Error('Pylon’s relay can’t be reached. Check the internet connection and try again.'); });
      if (!this.data.invites[id]) { this.data.invites[id] = Object.assign(L, { kind: 'project' }); this.save(); this.wait(id, L); this.o.changed(id); }
    }
    const L = this.data.invites[id];
    return { url: makeInvite(Object.assign({}, L, { project: p.name, from: this.o.me() })), until: L.until };
  }
  invited(id) { const L = this.data.invites[id]; return L ? { until: L.until } : null; }
  wait(id, L) {
    const w = new LinkOffer({ link: L, name: this.o.me(), done: (r) => {
      const gid = 'g-' + crypto.randomBytes(6).toString('hex'), name = this.o.join(id, { id: gid, name: r.name });
      if (!name) throw new Error('The project isn’t there any more.');
      const d = { id: gid, project: id, name, key: r.key, room: r.room, owner: r.owner, relay: r.relay, added: Date.now(), last: 0, said: [] };
      delete this.data.invites[id];
      this.data.links.push(d); this.save();
      this.o.outside(() => this.add(d));
      this.emit('joined', d); this.o.changed(id);
    } });
    w.on('end', () => { if (this.waits.get(id) === w) this.waits.delete(id); if (this.data.invites[id] === L) { delete this.data.invites[id]; this.save(); this.o.changed(id); } });
    this.waits.set(id, w);
    w.start();
  }
  uninvite(id) { const w = this.waits.get(id); if (w) w.end('cancelled'); else if (this.data.invites[id]) { delete this.data.invites[id]; this.save(); } }

  /* What a guest may ask. */
  add(d) {
    const l = new Link({ key: d.key, room: d.room, relay: d.relay, home: true }), g = { d, link: l, on: false, sent: new Map(), view: '', files: new Map() };
    this.on_.set(d.id, g);
    const did = (fn) => async (a) => {
      if (!this.o.kept(d)) { this.remove(d); throw new Error('This project isn’t shared with you any more.'); }
      if (!this.o.guest(d)) throw new Error('This project is put away for now.');
      a = a && typeof a === 'object' ? a : {};
      const r = await fn(a, a.agent === undefined ? null : this.o.may(d, String(a.agent)));
      return this.clean(r === undefined ? null : r);
    };
    const need = (fn) => did((a, x) => { if (!x) throw new Error('Say which agent.'); return fn(a, x); });
    // They're there: all they may see is sent, then what changes.
    l.handle('hi', did(async () => { await this.o.fresh(); g.on = true; g.sent.clear(); g.view = ''; d.last = Date.now(); this.save(); setImmediate(() => this.send(g)); const p = this.o.project(d.project); return { v: V, from: this.o.me(), you: d.name, project: p.name }; }));
    l.handle('say', need((a, x) => this.say(g, x, a)));
    l.handle('answer', need((a, x) => (['answer', 'skip'].includes(a.choice) ? this.o.answer(d, x, { q: String(a.q), choice: a.choice, picked: (Array.isArray(a.picked) ? a.picked : []).map(String).slice(0, 10), text: cut(a.text, 20000), files: this.took(g, a.files) }) : false)));
    l.handle('stop', need((a, x) => this.o.stop(d, x)));
    l.handle('now', need((a, x) => this.o.now(d, x, String(a.qid))));
    l.handle('file', did((a) => this.file(g, a)));
    l.handle('shown', need((a, x) => this.o.shown(d, x, cut(a.name, 1000), Math.max(0, a.from | 0))));
    l.handle('list', did((a) => this.o.list(d, cut(a.rel, 2000))));
    l.handle('bytes', did((a) => this.o.bytes(d, cut(a.rel, 2000), Math.max(0, a.from | 0))));
    l.handle('add', did((a) => this.o.add(d, this.took(g, a.files), cut(a.rel, 2000))));
    l.handle('back', did((a) => this.o.back(d, cut(a.to, 100))));
    l.handle('leave', () => { setImmediate(() => { this.o.left(d.project, d.id); }); return true; });
    l.on('lost', () => { g.on = false; this.o.changed(d.project); });
    l.room.on('gone', () => l.room.make(d.owner).catch(() => {}));
    l.start();
    return g;
  }
  remove(d) {
    this.data.links = this.data.links.filter((x) => x !== d); this.save();
    const g = this.on_.get(d.id);
    this.on_.delete(d.id);
    if (g) { g.on = false; g.link.fns.clear(); g.link.event('bye', {}); setTimeout(() => g.link.end(d.owner), 1500); } // (they hear it first; not there: their next call finds no such place)
  }
  quit() { for (const g of this.on_.values()) g.link.end(); for (const w of this.waits.values()) if (w.room) w.room.end(); }
  here(gid) { const g = this.on_.get(gid); return !!g && g.on && g.link.isOpen; }
  clean(v) { return cleaner(this.o.home, this.o.mine())(v); }

  /* What changed, to those who are there. */
  tell() {
    if (this.soon || ![...this.on_.values()].some((g) => g.on)) return;
    this.soon = setTimeout(() => { this.soon = null; for (const g of this.on_.values()) this.send(g); }, SOON);
  }
  send(g) {
    const { d, link: l } = g;
    if (!g.on || !l.isOpen) return;
    if (!this.o.kept(d)) { this.remove(d); return; }
    if (!this.o.guest(d)) return;
    try {
      const agents = this.o.agents(d), clean = cleaner(this.o.home, this.o.mine());
      // First which are shared: a conversation of any other isn't taken there.
      const ids = agents.map((a) => a.id), s = ids.join();
      for (const id of g.sent.keys()) if (!ids.includes(id)) g.sent.delete(id);
      if (g.ids !== s) { g.ids = s; l.event('agents', { ids }); }
      for (const a of agents) {
        const { t, q } = this.o.talk(d, a), x = clean(talkOf(a, t, q)), h = JSON.stringify(x.head), all = x.steps.map((s) => JSON.stringify(s)), was = g.sent.get(a.id) || { h: '', all: [] };
        let same = 0;
        while (same < all.length && same < was.all.length && all[same] === was.all[same]) same++;
        if (was.h === h && same === all.length && same === was.all.length) continue;
        g.sent.set(a.id, { h, all });
        l.event('talk', { head: x.head, clock: Date.now(), keep: same, steps: x.steps.slice(same) });
      }
    } catch (e) { console.error('Guests:', e); }
    this.sendView(g);
  }
  // The project's page. (Not said again when it's the same; one at a time.)
  async sendView(g) {
    if (g.viewing) { g.again = true; return; }
    g.viewing = true;
    try {
      const v = this.clean(await this.o.view(g.d)), s = JSON.stringify(v);
      if (v && s !== g.view && g.on && g.link.isOpen && this.o.guest(g.d)) { g.view = s; g.link.event('project', v); }
    } catch (e) { console.error('Guests:', e.message); }
    g.viewing = false;
    if (g.again) { g.again = false; this.sendView(g); }
  }

  /* A file for a message or for Resources, in pieces: kept here until what it's for comes. */
  file(g, a) {
    const f = cut(a.f, 60), b = Buffer.from(String(a.d || ''), 'base64');
    if (a.first) g.files.set(f, { name: cut(base(a.name || 'File'), 200), type: cut(a.type, 100), parts: [], size: 0 });
    const x = g.files.get(f);
    if (!x || x.path) throw new Error('Send that file again.');
    x.size += b.length; x.parts.push(b);
    // Begun and not finished, they stay in memory: the oldest go when they're more than the most one message can carry of big ones.
    for (const [k, y] of g.files) { if ([...g.files.values()].reduce((n, z) => n + (z.path ? 0 : z.size), 0) <= FILE_MAX * 4) break; if (y !== x && !y.path) g.files.delete(k); }
    if (x.size > FILE_MAX) { g.files.delete(f); throw new Error(`${x.name} is over 50 MB.`); }
    if (a.last) { x.path = this.o.save(x.name, x.type, Buffer.concat(x.parts)); x.parts = []; }
    while (g.files.size > 100) g.files.delete(g.files.keys().next().value);
    return true;
  }
  took(g, ids) {
    const l = (Array.isArray(ids) ? ids : []).map(String).slice(0, 20), at = l.map((f) => (g.files.get(f) || {}).path);
    if (at.some((p) => !p)) throw new Error('Those files didn’t arrive. Add them again.');
    for (const f of l) g.files.delete(f);
    return at;
  }
  // mid: the message's own number: one that comes again, as its answer was lost on the way, isn't said twice.
  async say(g, x, a) {
    const d = g.d, mid = cut(a.mid, 40), text = cut(a.text, 200000).trim();
    if (!mid || d.said.includes(mid)) return true;
    const files = this.took(g, a.files);
    if (!text && !files.length) return false;
    d.said = d.said.concat(mid).slice(-KEPT);
    try { await this.o.say(d, x, text, files); } catch (e) { d.said = d.said.filter((m) => m !== mid); throw e; }
    this.save();
    return true;
  }
}
module.exports = { Guests, cleaner, stepOf, talkOf };
