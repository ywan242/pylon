'use strict';
// The guests of this Pylon's projects, over the sealed link (src/link.js): letting one in with an invitation, and what each may
// see and do from their own Pylon. Which agents they have is src/shared.js.
//
// A guest is no device: they get no screen and no page of this Pylon, only the calls below, each for an agent that's shared
// with them now. There it's the agent's own conversation, the one its owner has: they read all of it and write in it.
// Kept in guests.json, sealed as the vault is: it holds each connection's key.
const { EventEmitter } = require('events');
const crypto = require('crypto');
const fs = require('fs');
const KEEP = require('./keep');
const { LinkOffer, Link, makeInvite } = require('./link');
const { WordsOut } = require('./words-out');
const { mailIn, single } = require('./mailbox');
const { SHOWN, cardsOut, commentsOut, itemsIn } = require('./theirs');

const V = 2; // what's said between the two: the guest's Pylon may be newer or older
const SOON = 200, FILE_MAX = 50 * 1024 * 1024, KEPT = 200, OUT = 20000;
const IN_USE = 5 * 60000; // since they last read or wrote something here: its Pylon stays connected with nobody at it
const STEPS = 3000, MORE = 1000, OUTS = 400; // how far back a conversation is sent, by how much it may grow, and from where on with what commands printed
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) : s; };
const base = (p) => String(p).split('/').pop();

/* ---------- What's sent ---------- */
// Someone's words: a message without who is the owner's, one with from is an agent's (or a hook's).
const whoOf = (w) => ({ id: w.id, name: w.name, n: w.n || 0 });
const fromOf = (f) => ({ name: f.name || '', ...(f.hook ? { hook: 'hook', kind: f.kind || '' } : {}) });
// A step as the guest's Pylon draws it. Only what's named here: something new in a step isn't sent by itself.
const STEP = ['kind', 'text', 'cmd', 'desc', 'out', 'state', 'sub', 'id', 'title', 'names', 'shown', 'at', 're', 'answer', 'tone', 'items', 'ms', 'by', 'in', 'end', 'mid'];
function stepOf(s, bare) {
  const o = {};
  for (const k of STEP) if (s[k] !== undefined && !(bare && k === 'out')) o[k] = typeof s[k] === 'string' ? cut(s[k], k === 'text' ? 200000 : OUT) : s[k];
  if (s.safe) o.text = s.safe; // (a password in it stays here)
  if (s.files) o.files = s.files.map(base);
  if (s.who) o.who = whoOf(s.who);
  if (s.from) o.from = fromOf(s.from);
  // (Those on what the agent sent another one aren't in the guest's conversation: src/theirs.js, Parts.of.)
  if (s.things && SHOWN.includes(s.kind)) o.things = cardsOut(s.things);
  if (s.comments && SHOWN.includes(s.kind)) o.comments = commentsOut(s.comments);
  return o;
}
// The same step is the same words: written once, however often its conversation changes.
const written = [new WeakMap(), new WeakMap()];
function wordsOf(s, bare) { const m = written[bare ? 1 : 0]; let w = m.get(s); if (!w) { w = JSON.stringify(stepOf(s, bare)); m.set(s, w); } return w; }
// How the conversation t of an agent stands, for guest id. o: { q: the question that waits for them, waits: who it waits for else, ai: why its AI can't go on (their-ai.js) }
function headOf(a, t, id, o) {
  const turn = t.turnOf || null;
  return { agent: a.id, name: a.name, about: a.about || '', starts: a.starts || [], under: a.under || '', status: (t.steps || []).length || t.prompt || t.status === 'waits' ? t.status : 'new', waits: o.waits || '', ...(o.ai ? { ai: o.ai } : {}), ...(o.compacting ? { compacting: o.compacting } : {}), mine: !!turn && turn.id === id, nostop: !turn || turn.id !== id || (t.alsoOf || []).some((x) => x !== id), turn: turn && whoOf(turn),
    prompt: t.prompt, ...(t.from ? { from: fromOf(t.from) } : {}), attached: (t.attached || []).map(base), created: t.created, updated: t.updated, turnAt: t.turnAt || 0, ms: t.ms || 0, error: t.error || '', answer: t.answer || '',
    queue: (t.queue || []).filter((m) => !m.ran).map((m) => ({ id: m.id, ...(m.mid ? { mid: m.mid } : {}), text: m.safe || m.text, files: (m.files || []).map(base), ...(m.who ? { who: whoOf(m.who) } : {}), ...(m.from ? { from: fromOf(m.from) } : {}), ...(m.things ? { things: cardsOut(m.things) } : {}), ...(m.comments ? { comments: commentsOut(m.comments) } : {}) })),
    ask: o.q ? { id: o.q.id, type: 'question', ask: o.q.ask, options: (o.q.options || []).map((x) => ({ label: x.label, desc: x.desc || '' })), multi: !!o.q.multi } : null };
}

/* ---------- Each guest ---------- */
// o: { file, safe, relay(), outside, me() (the owner's name), changed(project), project(id) → { id, name } or null,
//   guest(d): they have an agent there now, kept(d): or will again (it's archived), names(id, agents) → their names, each with its team, or [],
//   join(id, { id, name }, agents) → their name here, left(id, guest),
//   steps(agent id) → its conversation's, agents(link) → theirs, may(link, agent, off) → that agent, or throws (off: one off the list too); talk(link, agent) → { t, q, waits, ai, compacting },
//   things(agent) → what's part of its conversation, look(agent, a) → one of those, in pieces (src/theirs.js),
//   say(link, agent, text, files, on: { k, items } or null, the thing its comments are on), answer(link, agent, a), stop(link, agent), now(link, agent, qid), save(name, type, data) → a path, shown(link, agent, name, from) }
class Guests extends EventEmitter {
  constructor(o) {
    super();
    this.o = o; this.on_ = new Map(); this.waits = new Map(); this.data = { invites: {}, links: [] }; // invites: by the place they meet at, { …the link, project, agents }
    try { if (fs.existsSync(o.file)) this.data = Object.assign(this.data, JSON.parse(o.safe.decryptString(Buffer.from(fs.readFileSync(o.file, 'utf8'), 'base64')))); } catch (e) { console.error('Guests:', e.message); this.shut = true; }
  }
  // (What couldn't be opened isn't written over.)
  save() { if (!this.shut) KEEP.write(this.o.file, this.o.safe.encryptString(JSON.stringify(this.data)).toString('base64'), { mode: 0o600 }); }
  start() {
    this.sync();
    for (const [id, L] of Object.entries(this.data.invites)) this.wait(id, L);
    for (const d of this.data.links) this.add(d);
  }
  // Whoever isn't a guest any more is let go, and an invitation to nothing any more is over.
  // (Archived, it's only shut: its guests are told, and it's open to them again once it's back.)
  sync() {
    for (const d of this.data.links.slice()) if (!this.o.kept(d)) this.remove(d); else this.shutOrNot(d);
    for (const [room, L] of Object.entries(this.data.invites)) if (!L.agents || !this.o.names(L.project, L.agents).length) this.uninvite(room);
  }
  shutOrNot(d) {
    const g = this.on_.get(d.id), away = !this.o.guest(d);
    if (!g || g.away === away) return;
    g.away = away; g.on = false;
    g.link.event('away', { on: away });
  }

  /* An invitation: a link that lets in one person, for a day, with the agents it was made for. */
  async invite(id, agents) {
    const p = this.o.project(id);
    if (!p) throw new Error('That project isn’t there any more.');
    if (!this.o.safe.isEncryptionAvailable() || this.shut) throw new Error('Pylon can’t open its Keychain, where the link’s key is kept.');
    const L = await LinkOffer.make(this.o.relay()).catch(() => { throw new Error('Pylon’s relay can’t be reached. Check the internet connection and try again.'); }), names = this.o.names(id, agents);
    if (!names.length) throw new Error('Those agents aren’t there any more.');
    this.data.invites[L.room] = Object.assign(L, { kind: 'project', project: id, agents }); this.save(); this.wait(L.room, L); this.o.changed(id);
    return makeInvite({ relay: L.relay, room: L.room, secret: L.secret, until: L.until, project: p.name, from: this.o.me(), agents: names });
  }
  invited(id) { return Object.values(this.data.invites).filter((L) => L.project === id).map((L) => ({ id: L.room, agents: L.agents })); }
  wait(room, L) {
    const w = new LinkOffer({ link: L, name: this.o.me(), done: (r) => {
      const gid = 'g-' + crypto.randomBytes(6).toString('hex'), name = this.o.join(L.project, { id: gid, name: r.name }, L.agents);
      if (!name) throw new Error('Those agents aren’t there any more.');
      const d = { id: gid, project: L.project, name, key: r.key, room: r.room, owner: r.owner, relay: r.relay, added: Date.now(), last: 0, said: [] };
      delete this.data.invites[room];
      this.data.links.push(d); this.save();
      this.o.outside(() => this.add(d));
      this.emit('joined', d); this.o.changed(L.project);
    } });
    w.on('end', () => { if (this.waits.get(room) === w) this.waits.delete(room); if (this.data.invites[room] === L) { delete this.data.invites[room]; this.save(); this.o.changed(L.project); } });
    this.waits.set(room, w);
    w.start();
  }
  uninvite(room) { const w = this.waits.get(room), L = this.data.invites[room]; if (w) w.end('cancelled'); else if (L) { delete this.data.invites[room]; this.save(); if (L.project) this.o.changed(L.project); } return !!L; }

  /* What a guest may ask. */
  add(d) {
    const l = new Link({ name: d.name, key: d.key, room: d.room, relay: d.relay, home: true }), g = { d, link: l, on: false, sent: new Map(), things: new Map(), files: new Map() };
    this.on_.set(d.id, g);
    // The words of an answer as they're written: { agent, at, from, text }, only of what's shared with them now.
    g.words = new WordsOut({ steps: this.o.steps, first: () => this.send(g), send: (agent, x) => { if (g.on && this.o.kept(d) && this.o.guest(d) && this.o.agents(d).some((y) => y.id === agent)) l.event('say', Object.assign({ agent }, x)); } });
    const did = (fn, off) => async (a) => {
      if (!this.o.kept(d)) { this.remove(d); throw new Error('That isn’t shared with you any more.'); }
      if (!this.o.guest(d)) throw new Error('That is put away for now.');
      a = a && typeof a === 'object' ? a : {};
      g.used = Date.now();
      const r = await fn(a, a.agent === undefined ? null : this.o.may(d, String(a.agent), off));
      return r === undefined ? null : r;
    };
    const need = (fn, off) => did((a, x) => { if (!x) throw new Error('Say which agent.'); return fn(a, x); }, off);
    // They're there: all they may see is sent, then what changes.
    l.handle('hi', did(() => { g.on = true; g.sent.clear(); g.things.clear(); g.words.clear(); g.ids = null; d.last = Date.now(); this.save(); setImmediate(() => this.send(g)); return { v: V, look: true, id: d.id, from: this.o.me(), project: this.o.project(d.project).name }; }));
    l.handle('say', single(need((a, x) => this.say(g, x, a), true))); // (true: one off the list too, which this brings back)
    l.handle('answer', single(need((a, x) => this.answer(g, x, a))));
    l.handle('stop', need((a, x) => this.o.stop(d, x)));
    l.handle('now', need((a, x) => this.o.now(d, x, String(a.qid))));
    l.handle('file', did((a) => this.file(g, a)));
    l.handle('shown', need((a, x) => this.o.shown(d, x, cut(a.name, 1000), Math.max(0, a.from | 0))));
    // A thing of the conversation, to look at: this side says each time whether it's part of it.
    l.handle('look', need((a, x) => this.o.look(x, { k: a.k, pic: a.pic === undefined ? undefined : String(a.pic), from: a.from, id: a.id })));
    l.handle('leave', () => { setImmediate(() => { this.o.left(d.project, d.id); }); return true; });
    l.on('lost', () => { g.on = false; });
    l.room.on('gone', () => l.room.make(d.owner).catch(() => {}));
    g.box = mailIn(d, l, () => this.save()); // what they wrote while this Mac was away
    l.start();
    return g;
  }
  remove(d) {
    this.data.links = this.data.links.filter((x) => x !== d); this.save();
    const g = this.on_.get(d.id);
    this.on_.delete(d.id);
    if (g) { g.on = false; g.box.end(true); g.link.fns.clear(); g.link.event('bye', {}); setTimeout(() => g.link.end(d.owner), 1500); } // (they hear it first; not there: their next call finds no such place)
  }
  // The names of those connected.
  here() { return [...this.on_.values()].filter((g) => g.on).map((g) => g.d.name || 'Someone'); }
  using() { return [...this.on_.values()].filter((g) => g.on && Date.now() - (g.used || 0) < IN_USE); }
  quit() { for (const g of this.on_.values()) { g.box.end(); g.link.end(); } for (const w of this.waits.values()) if (w.room) w.room.end(); }

  /* What changed, to those who are there. */
  tell() {
    if (this.soon || ![...this.on_.values()].some((g) => g.on)) return;
    this.soon = setTimeout(() => { this.soon = null; for (const g of this.on_.values()) this.send(g); }, SOON);
  }
  saying(id, text) { for (const g of this.on_.values()) if (g.on && g.sent.has(id)) g.words.more(id, text); }
  send(g) {
    const { d, link: l } = g;
    if (!g.on || !l.isOpen) return;
    if (!this.o.kept(d)) { this.remove(d); return; }
    if (!this.o.guest(d)) return;
    try {
      const agents = this.o.agents(d);
      // First which are theirs: a conversation of any other isn't taken there.
      const ids = agents.map((a) => a.id), s = ids.join();
      for (const id of g.sent.keys()) if (!ids.includes(id)) { g.sent.delete(id); g.things.delete(id); }
      if (g.ids !== s) { g.ids = s; l.event('agents', { ids }); for (const x of g.sent.values()) x.steps = null; } // (which jobs they may see goes by it)
      for (const a of agents) {
        const { t, q, waits, ai, compacting } = this.o.talk(d, a), h = JSON.stringify(headOf(a, t, d.id, { q, waits, ai, compacting })), steps = t.steps || [];
        // Where it begins stays while it grows, or every new step would be all of them anew.
        let was = g.sent.get(a.id);
        if (was && was.h === h && was.steps === steps) { this.things(g, a, t); continue; }
        if (!was || steps.length - was.from > STEPS + MORE || steps.length < was.from) was = { h: '', all: [], from: Math.max(0, steps.length - STEPS), outs: Math.max(0, steps.length - OUTS) };
        const all = steps.slice(was.from).map((x, i) => { const w = wordsOf(x, was.from + i < was.outs), j = x.job && x.kind === 'you' && this.o.job(agents, x.job); return j ? `${w.slice(0, -1)},"job":${JSON.stringify(j)}}` : w; });
        let same = 0;
        while (same < all.length && same < was.all.length && all[same] === was.all[same]) same++;
        const news = was.h !== h || same < all.length || same < was.all.length;
        g.sent.set(a.id, { h, all, steps, from: was.from, outs: was.outs });
        if (news) l.event('talk', { head: JSON.parse(h), clock: Date.now(), keep: same, steps: all.slice(same).map((x) => JSON.parse(x)) });
        this.things(g, a, t);
      }
    } catch (e) { console.error('Guests:', e); }
  }

  // What's part of its conversation, as it is now: which can be opened, and when each was changed last. (An event of its own: an older
  // Pylon there leaves it, and a design that changed isn't the whole conversation again.)
  things(g, a, t) {
    const l = this.o.things(t), s = JSON.stringify(l);
    if ((g.things.get(a.id) || '[]') === s) return;
    g.things.set(a.id, s);
    g.link.event('things', { agent: a.id, clock: Date.now(), things: l });
  }

  /* A file for a message, in pieces: kept here until what it's for comes. */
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
    const files = this.took(g, a.files), items = a.on && typeof a.on === 'object' ? itemsIn(a.on.items) : [];
    if (!text && !files.length) return false;
    d.said = d.said.concat(mid).slice(-KEPT);
    try { await this.o.say(d, x, text, files, items.length ? { k: String(a.on.k), items } : null, mid); } catch (e) { d.said = d.said.filter((m) => m !== mid); throw e; }
    this.save();
    return true;
  }
  // (From an older Pylon it has no number.)
  async answer(g, x, a) {
    const d = g.d, mid = cut(a.mid, 40);
    if (!['answer', 'skip'].includes(a.choice)) return false;
    if (mid && d.said.includes(mid)) return true;
    const files = this.took(g, a.files), picked = (Array.isArray(a.picked) ? a.picked : []).map(String).slice(0, 10), text = cut(a.text, 20000);
    let ok = await this.o.answer(d, x, { q: String(a.q), choice: a.choice, picked, text, files, ...(mid ? { mid } : {}) });
    // One that waited, for a question that's over by now: told as a message.
    const words = picked.concat(text.trim() || []).join('\n');
    if (!ok && mid && a.choice === 'answer' && (words || files.length)) { await this.o.say(d, x, words, files, null, mid); ok = true; }
    if (mid) { d.said = d.said.concat(mid).slice(-KEPT); this.save(); }
    return ok || !!mid;
  }
}
module.exports = { Guests };
