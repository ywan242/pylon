'use strict';
// The agents of other people's Pylons that are shared with this one: the other end of src/guests.js. Joined with an invitation, their
// project is a row in the left panel with them under it. Each one's conversation is its owner's too; it's kept here as one of kind
// 'there', so all that was said can be read while the owner's Mac is off. The work runs over there; here nothing runs.
//
// What comes over the link is someone else's: only what's named in talk() and stepIn is taken from it, and a file's name
// is a place in the folder it's for, never one outside it.
// Kept in joined.json, sealed as the vault is: it holds each connection's key.
const { EventEmitter } = require('events');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');
const { joinLink, Link } = require('./link');
const { first } = require('./shared');
const { execFile } = require('child_process');
const THEIRS = require('./theirs');
const THEIR_AI = require('./their-ai');
const { Waiting, old } = require('./mailbox');

const PIECE = 240 * 1024, MAX = 50 * 1024 * 1024, STEPS = 4100;
// How much of one project is kept here without the user asking for it: what's sent is the owner's to say, the disk isn't.
// Files past it come when they're opened; of longer conversations the oldest steps lose what came back, then their words.
const FILES = 200 * 1024 * 1024, TALK = 8e6, TALKS = 60e6, LIST = 1e6, MANY = 300;
const GAP_MS = 15000; // their Mac is away this long before it shows: a new start of Pylon there, another network
// Why one that waited didn't go, as its screen says it (the words of any other are their Mac's).
const whyOf = (m) => (/isn’t shared/.test(m) ? 'unshared' : /agent isn’t there any more/.test(m) ? 'gone' : 'other');
const str = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const num = (n) => (Number.isFinite(n) ? n : 0);
const list = (l, n) => (Array.isArray(l) ? l : []).slice(0, n).filter((x) => x && typeof x === 'object');
// Whose words: someone's (a number for their color), or an agent's or a hook's there.
const whoIn = (w) => (w && typeof w === 'object' && str(w.name, 100) ? { id: str(w.id, 40), name: str(w.name, 100), n: num(w.n) } : null);
const fromIn = (f) => (f && typeof f === 'object' && str(f.name, 100) ? { id: '', name: str(f.name, 100), ...(f.hook ? { hook: 'hook', kind: str(f.kind, 10) } : {}) } : null);
// A step, each field of the type its page takes it for: an odd one would keep the page, or a phone's whole list, from being drawn.
// A kind that isn't drawn here stands as an empty one: the owner's side counts the steps.
const KINDS = new Set(['text', 'you', 'cmd', 'files', 'agent', 'hooknote', 'plan', 'made', 'compacted']);
const WORDS = { text: 200000, cmd: 20000, desc: 2000, out: 20000, state: 20, sub: 100, id: 100, title: 300, re: 2000, tone: 20, mid: 40 };
// v: whose agent it is. A message with nobody's name is the owner's; the user's own has none here.
const said = (x, v) => { const from = fromIn(x.from), who = whoIn(x.who); return from ? { from } : x.by === 'pylon' ? { by: 'pylon' } : who && who.id === v.me ? {} : { who: who || { id: 'o', name: v.from, n: 0 } }; };
const withIn = (m) => { const things = THEIRS.cardsIn(m.things), comments = THEIRS.commentsIn(m.comments); return { ...(things.length ? { things } : {}), ...(comments ? { comments } : {}) }; };
function stepIn(x, v) {
  if (!KINDS.has(x.kind)) return { kind: 'plan' };
  const o = { kind: x.kind };
  for (const [k, n] of Object.entries(WORDS)) if (typeof x[k] === 'string') o[k] = x[k].slice(0, n);
  for (const k of ['at', 'ms']) if (Number.isFinite(x[k])) o[k] = x[k];
  for (const k of ['names', 'files']) if (Array.isArray(x[k])) o[k] = x[k].slice(0, 200).map(below).filter(Boolean);
  if (x.shown) o.shown = true;
  if (typeof x.in === 'boolean') o.in = x.in; // (whether it came in while the agent worked: turns.js)
  if (x.end) o.end = true;
  if (o.kind === 'you') Object.assign(o, said(x, v));
  if (o.kind === 'you' && x.job && typeof x.job.name === 'string') o.job = { id: String(x.job.id || '').slice(0, 40), project: '', name: x.job.name.slice(0, 1000) };
  if (['you', 'made'].includes(o.kind)) { const l = THEIRS.cardsIn(x.things), c = o.kind === 'you' && THEIRS.commentsIn(x.comments); if (l.length) o.things = l; else if (o.kind === 'made') o.things = []; if (c) o.comments = c; }
  if (o.kind === 'cmd') o.cmd = o.cmd || ''; else if (o.kind === 'files') o.names = o.names || []; else if (o.kind === 'agent') o.title = o.title || 'Subagent'; else if (!['plan', 'compacted'].includes(o.kind)) o.text = o.text || '';
  return o;
}
// The steps, with no more words in them than there's room for: the newest keep theirs.
const long = (s) => (s.text || '').length + (s.cmd || '').length + (s.desc || '').length + (s.title || '').length + (s.re || '').length + (s.names || []).concat(s.files || []).join('').length + (s.things ? JSON.stringify(s.things).length : 0) + (s.comments ? JSON.stringify(s.comments).length : 0) + 40;
function fit(steps, room) {
  const l = steps.slice();
  for (let i = l.length - 1; i >= 0; i--) if ((room -= long(l[i])) < 0) { room = 0; l[i] = { kind: 'plan' }; }
  for (let i = l.length - 1; i >= 0; i--) if (l[i].out && (room -= l[i].out.length) < 0) { room = 0; l[i] = Object.assign({}, l[i], { out: '' }); }
  return l;
}
// The mark of a file from elsewhere, as a browser gives a download: macOS asks before it opens one that could do something.
// Linux has no such mark, and nothing there opens a file by itself: one that came just can't be run as a program.
const mark = (f) => (process.platform === 'linux' ? fs.promises.chmod(f, 0o600) : new Promise((ok, no) => execFile('/usr/bin/xattr', ['-w', 'com.apple.quarantine', `0081;${Math.floor(Date.now() / 1000).toString(16)};Pylon;`, f], (e) => (e ? no(new Error('That file couldn’t be marked as one from elsewhere, so it isn’t kept.')) : ok()))));
// A name with folders in it, as a place below one; '' for one that leads out of it, or into what's hidden.
function below(rel) {
  const l = str(rel, 1000).split('/').filter(Boolean);
  return l.length && l.length < 12 && !l.some((x) => x.startsWith('.') || x.includes('\0')) ? l.join('/') : '';
}

// o: { file, safe, me() (this user's name, as the owner reads it), outside,
//   tasks: { of(v) → its conversations, add(v, agent), set(id, patch), dir(id) }, agents(v) (which are shared now: v.agents), changed(v), over(v, why), say(id, text): what one is writing, so far,
//   things(id): what's part of it changed, or a copy came, looking(id) → the keys of those on a page now }
class Visits extends EventEmitter {
  constructor(o) {
    super();
    this.o = o; this.links = new Map(); this.moves = new Map(); this.moved = 0; this.data = { list: [] };
    try { if (fs.existsSync(o.file)) this.data = Object.assign(this.data, JSON.parse(o.safe.decryptString(Buffer.from(fs.readFileSync(o.file, 'utf8'), 'base64')))); } catch (e) { console.error('Visits:', e.message); this.shut = true; }
  }
  // (What couldn't be opened isn't written over.)
  save() { clearTimeout(this.saveT); this.saveT = null; if (!this.shut) KEEP.write(this.o.file, this.o.safe.encryptString(JSON.stringify(this.data)).toString('base64'), { mode: 0o600 }); }
  later() { if (!this.saveT) this.saveT = setTimeout(() => this.save(), 2000); }
  start() {
    for (const v of this.live()) this.open(v);
    // (When their Mac was last there, also if this Pylon ends without a word.)
    setInterval(() => { for (const v of this.live()) if (this.on_(v.id)) { v.last = Date.now(); this.later(); } }, 300000).unref();
  }
  quit() {
    for (const v of this.live()) if (this.on_(v.id)) { v.last = Date.now(); this.later(); }
    if (this.saveT) this.save();
    for (const g of this.links.values()) { g.box.end(); g.link.end(); }
  }
  live() { return this.data.list.filter((v) => !v.over); }
  get(id) { return this.data.list.find((v) => v.id === id) || null; }
  // Its Pylon is from before its things could be looked at: it doesn’t say what's part of a conversation.
  older(id) { const g = this.links.get(id); return !!g && !!g.older; }
  on_(id) { const g = this.links.get(id); return !!g && g.on && g.link.isOpen; }
  // As it's shown: a short gap isn't.
  seen(id) { const g = this.links.get(id); return this.on_(id) || (!!g && Date.now() - g.lostAt < GAP_MS); }

  // Since when their Mac isn't there; 0: it is, or it never was.
  since(id) { const v = this.get(id); return !v || this.seen(id) ? 0 : v.last || 0; }

  /* An invitation, taken: L from parseInvite. ws: the workspace it goes into, or what gives it, asked once it's joined (a link
     that's no good makes none). → the project here. */
  async join(L, ws, signal) {
    if (this.shut || !this.o.safe.isEncryptionAvailable()) throw new Error('Pylon can’t open its Keychain, where the project’s key is kept.');
    const was = this.data.list.find((v) => v.invite === L.room);
    if (was && !was.over) return was;
    const j = await joinLink(L, { name: this.o.me(), kind: 'mac', signal });
    const v = { id: 'v' + crypto.randomBytes(5).toString('hex'), ws: typeof ws === 'function' ? ws() : ws, invite: L.room, name: L.project, from: first(L.from), key: j.key, room: j.room, relay: j.relay, added: Date.now(), over: 0, agents: [] };
    this.data.list.push(v); this.save();
    this.o.outside(() => this.open(v));
    this.o.changed(v);
    return v;
  }
  // It has another workspace, its conversations' folders ([from, to]) with it (src/visit-place.js). What's on its way to or from
  // one of them goes on in the new place (nowAt).
  placed(v, ws, dirs) {
    v.ws = ws; this.moved++; this.save();
    for (const [from, to] of dirs) { this.moves.delete(to); this.moves.set(from, to); }
  }
  nowAt(f) {
    for (let d; (d = [...this.moves.keys()].find((x) => f === x || f.startsWith(x + path.sep)));) f = this.moves.get(d) + f.slice(d.length);
    return f;
  }
  // Something done with a file by its path. Moved before that opened it: done again, where it is now.
  async there(f, act) {
    for (;;) {
      const n = this.moved;
      try { return await act(this.nowAt(f)); } catch (e) { if (n === this.moved) throw e; }
    }
  }
  open(v) {
    const l = new Link({ name: v.from, key: v.key, room: v.room, relay: v.relay, home: false }), g = { link: l, on: false, talks: 0, words: new Map(), lostAt: 0, box: null };
    g.box = this.waiting(v, g);
    // (As this Pylon starts, it isn't said to be off before it could answer.)
    if (v.last) { g.lostAt = Date.now() - GAP_MS + 5000; g.gapT = setTimeout(() => this.o.changed(v), 5050); }
    this.links.set(v.id, g);
    const safely = (fn) => (d) => { try { if (this.links.get(v.id) === g) fn(d && typeof d === 'object' ? d : {}); } catch (e) { console.error('Visits:', e.message); } };
    const hi = () => l.call('hi', { v: 2 }).then((r) => {
      if (this.links.get(v.id) !== g) return;
      g.on = true; g.lostAt = 0; g.box.open(); clearTimeout(g.gapT); v.last = Date.now(); g.older = !r.look; v.me = str(r.id, 40); v.from = first(str(r.from, 100)) || v.from; v.name = str(r.project, 100) || v.name; this.later();
      this.o.changed(v); this.pump(v);
    }, (e) => { if (l.isOpen && /isn’t shared/.test(e.message)) this.end(v, 'stopped'); });
    l.on('open', hi);
    l.on('lost', () => {
      if (g.on) { g.lostAt = v.last = Date.now(); this.later(); }
      g.on = false; g.words.clear(); this.o.changed(v); g.box.lost();
      clearTimeout(g.gapT); g.gapT = setTimeout(() => this.o.changed(v), GAP_MS + 50);
    });
    l.room.on('up', () => g.box.soon());
    l.on('gone', () => this.end(v, 'stopped'));
    l.on('event', (ev, d) => ({ talk: safely((x) => this.talk(v, x)), say: safely((x) => this.words(v, g, x)), things: safely((x) => this.things(v, x)), agents: safely((x) => this.agents(v, x)), bye: () => this.end(v, 'stopped'),
      // Its owner put it away, or has it back.
      away: safely((x) => { if (x.on) { if (g.on) v.last = Date.now(); g.on = false; g.lostAt = 0; this.o.changed(v); } else hi(); }) }[ev] || (() => {}))(d));
    l.start();
  }
  // It isn't shared any more, or the user put it away: it leaves the left panel, and its conversations are kept.
  end(v, why) {
    if (v.over) return;
    v.over = Date.now(); this.save();
    const g = this.links.get(v.id);
    this.links.delete(v.id);
    if (g) { clearTimeout(g.gapT); g.box.end(); g.link.end(); }
    for (const t of this.o.tasks.of(v)) {
      this.forget(t);
      if ((t.there.out || []).some((m) => !m.sent && !m.why)) this.outs(t, (l) => l.map((m) => (m.sent || m.why ? m : Object.assign({}, m, why === 'left' ? { no: 'You left the project.', why: 'other' } : { no: 'It isn’t shared any more.', why: 'unshared' }))));
    }
    this.o.over(v, why);
  }
  async leave(v) {
    const g = this.links.get(v.id);
    // (Not there now: the owner sees them as a guest until they stop it. Nothing more of it comes here.)
    if (this.on_(v.id)) await Promise.race([g.link.call('leave', {}).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    // What still waits for that Mac on the relay isn't done any more.
    else if (g) await Promise.race([Promise.all(this.o.tasks.of(v).flatMap((t) => (t.there.out || []).filter((m) => m.box === 'in' && !m.sent).map((m) => g.box.mail.undo(m.id, m.boxSeq).catch(() => {})))), new Promise((r) => setTimeout(r, 3000))]);
    this.end(v, 'left');
  }
  // (In a short gap it waits for its end.)
  async call(v, fn, a) {
    const g = this.links.get(v.id);
    while (!this.on_(v.id) && this.seen(v.id)) await new Promise((r) => setTimeout(r, 100));
    if (!this.on_(v.id) || this.links.get(v.id) !== g) throw Object.assign(new Error(`${v.from}’s Mac is off.`), { off: true });
    return g.link.call(fn, a || {});
  }

  /* What comes. */
  task(v, agent) { return this.o.tasks.of(v).find((t) => t.there.agent === agent) || null; }
  // The room its other conversations take: their words, and what's said of their things.
  others(v, t) { return this.o.tasks.of(v).reduce((n, x) => n + (x === t ? 0 : (x.there.size || 0) + (x.there.listed || 0)), 0); }
  talk(v, d) {
    const h = d.head || {}, id = str(h.agent, 40);
    if (!id) return;
    // (Only of those it shares: they're said first.)
    let t = this.task(v, id);
    if (!t) { if (!(v.agents || []).includes(id) || this.o.tasks.of(v).length >= MANY) return; t = this.o.tasks.add(v, id); this.o.agents(v); }
    const by = Date.now() - num(d.clock), off = Math.abs(by) > 2000 && num(d.clock) ? by : 0, here = (x) => (x ? num(x) + off : 0);
    const others = this.others(v, t), left = Math.min(TALK, TALKS - others - (t.there.listed || 0)), room = Math.max(5e4, left);
    // (What's around the steps counts too, and past the room only its beginning is kept.)
    const most = left > 0 ? 200000 : 2000, prompt = str(h.prompt, most), answer = str(h.answer, most), queue = list(h.queue, 50).map((m) => ({ id: str(m.id, 40), ...(str(m.mid, 40) ? { mid: m.mid.slice(0, 40) } : {}), text: str(m.text, most / 10), ...said(m, v), files: (Array.isArray(m.files) ? m.files : []).slice(0, 200).map(below).filter(Boolean), ...withIn(m) }));
    const steps = fit((t.steps || []).slice(0, Math.max(0, d.keep | 0)).concat(list(d.steps, STEPS).map((s) => { const x = stepIn(s, v); if (x.at) x.at = here(x.at); return x; })).slice(-STEPS), room);
    const size = steps.reduce((n, s) => n + long(s) + (s.out || '').length, prompt.length + answer.length + queue.reduce((n, m) => n + long(m), 0));
    // (What was written here and has come there is that one: it has its number.)
    const came = new Set(steps.slice(-200).concat(queue).map((x) => x.mid).filter(Boolean));
    const q = h.ask && { id: str(h.ask.id, 40), type: 'question', ask: str(h.ask.ask, 2000), options: list(h.ask.options, 20).map((o) => ({ label: str(o.label, 300), desc: str(o.desc, 500) })), multi: !!h.ask.multi };
    const status = ['running', 'needs', 'done', 'stopped', 'failed', 'waits'].includes(h.status) ? h.status : 'done', first = !t.there.seen;
    this.o.tasks.set(t.id, { name: str(h.name, 100) || t.name, about: str(h.about, 1000), starts: list(h.starts, 5).map((s) => ({ say: str(s.say, 200), makes: str(s.makes, 40) })), prompt, from: fromIn(h.from), attached: (Array.isArray(h.attached) ? h.attached : []).slice(0, 200).map(below).filter(Boolean),
      steps, answer, error: str(h.error, 2000), turnAt: here(h.turnAt), ms: num(h.ms),
      there: Object.assign({}, t.there, { seen: true, size, under: str(h.under, 40), status, compacting: here(h.compacting), waits: str(h.waits, 100), ai: THEIR_AI.takenIn(h.ai, here), mine: !!h.mine, nostop: !!h.nostop, turn: whoIn(h.turn), ask: q || null, queue, out: (t.there.out || []).filter((m) => !m.sent && !came.has(m.id)) }) }, first);
    this.fetch(v, t.id);
  }
  // The words of an answer as they're written, some at a time (src/words-out.js): put together here, for its page. Kept nowhere:
  // the answer itself comes as a step.
  words(v, g, d) {
    const id = str(d.agent, 40), t = id && (v.agents || []).includes(id) && this.task(v, id), had = g.words.get(id) || '', from = num(d.from);
    if (!t || typeof d.text !== 'string' || !d.text || (from && from !== had.length)) return; // (some are missing: the answer comes)
    const text = str((from ? had : '') + str(d.text, 200000), 200000);
    g.words.set(id, text);
    this.o.say(t.id, text);
  }
  // Those that are shared now, in their order. One that isn't any more leaves the panel, as the project would.
  agents(v, d) {
    v.agents = [...new Set((Array.isArray(d.ids) ? d.ids : []).map((x) => str(x, 40)).filter(Boolean))].slice(0, 100); this.later();
    for (const t of this.o.tasks.of(v)) if (!v.agents.includes(t.there.agent)) this.forget(t);
    this.o.agents(v);
    this.o.changed(v);
  }
  // What's part of a conversation: which can be opened, and when each was changed last.
  things(v, d) {
    const t = this.task(v, str(d.agent, 40));
    if (!t) return;
    const by = num(d.clock) ? Date.now() - num(d.clock) : 0, off = Math.abs(by) > 2000 ? by : 0, l = THEIRS.entriesIn(d.things).map((x) => Object.assign(x, { v: x.at, at: x.at && x.at + off }));
    // One that was there and isn't said any more is gone (a dashboard is only known by its name).
    const has = new Set(l.map((x) => x.k)), gone = l.length >= THEIRS.MANY ? [] : (t.there.things || []).filter((x) => !has.has(x.k) && ['', 'gone', 'arch'].includes(x.state)).slice(0, 50).map((x) => Object.assign({}, x, x.state ? {} : { state: 'gone' }));
    // (It has its own room, in that of all: past it the sites' icons go first, then the oldest.)
    const all = l.concat(gone), long = (x) => JSON.stringify(x).length, room = Math.max(5e4, Math.min(LIST, TALKS - this.others(v, t) - (t.there.size || 0)));
    let listed = all.reduce((n, x) => n + long(x), 0);
    for (let i = all.length - 1; i >= 0 && listed > room; i--) if (all[i].look && all[i].look.icon) { listed -= all[i].look.icon.length; all[i].look.icon = ''; }
    while (listed > room) listed -= long(all.pop());
    this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { things: all, listed }) });
    this.o.things(t.id);
    this.fetch(v, t.id);
  }

  /* What goes. A message, or an answer, waits here until the owner's Mac has it: a row of there.out, { id, text, files, at,
     comments, on, q, sent, no, why ('' | 'days': it waited too long | 'unshared' | 'gone' | 'other': no says it), box, … (mailbox.js) };
     an answer has q (the question's number), choice, picked and own (what was written beside). */
  outs(t, fn) { this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { out: fn(t.there.out || []) }) }); }
  note(t, id, patch) { this.outs(t, (l) => l.map((x) => (x.id === id ? Object.assign({}, x, patch) : x))); }
  put(t, m) {
    this.outs(t, (l) => l.concat(Object.assign({ id: crypto.randomBytes(8).toString('hex'), at: Date.now() }, m)));
    const v = this.get(t.there.v), g = v && this.links.get(v.id);
    if (g) { this.pump(v); g.box.soon(); }
    return true;
  }
  // on: comments on one of its things: { k, name, items: [{ text, label, board, boardTitle, anchor }] }
  say(t, text, files, on) {
    const items = on ? THEIRS.itemsIn(on.items) : [];
    const more = items.length ? { on: { k: on.k, items }, comments: { id: crypto.randomBytes(8).toString('hex'), on: on.name, items: items.map((x) => ({ n: x.n, text: x.text, label: x.label, spot: '' })) } } : {};
    return this.put(t, { text: items.length ? THEIRS.itemsText(on.name, items) : text, files: files || [], ...more });
  }
  // Of this question, one: the first.
  answer(t, a, files) {
    const q = String(a.q || (t.there.ask || {}).id || ''), picked = (a.picked || []).map(String), own = String(a.text || '');
    if ((t.there.out || []).some((m) => m.q === q && !m.no && !m.why)) return true;
    return this.put(t, { q, choice: a.choice, picked, own, text: a.choice === 'skip' ? '' : picked.concat(own.trim() || []).join('\n'), files: files || [] });
  }
  // → { text, files }, and of an answer { q, picked } (text: what was written beside)
  async takeBack(t, id) {
    const g = this.links.get(t.there.v), of = () => (t.there.out || []).find((x) => x.id === id && !x.sent && this.going !== id), m = of();
    if (!m) return null;
    if (g && !m.no && !m.why) {
      if (this.on_(t.there.v) && m.box === 'in') return null; // (it has it by now)
      await g.box.undo(m);
    }
    if (!of()) return null;
    this.outs(t, (l) => l.filter((x) => x.id !== id));
    return m.q ? { text: m.own, files: m.files, q: m.q, picked: m.picked } : { text: m.text, files: m.files };
  }
  // All that wait for one Mac, in the order written: [its conversation, the row].
  rows(v, but) { return this.o.tasks.of(v).flatMap((t) => (t.there.out || []).filter((m) => !m.sent && !m.no && but(m)).map((m) => [t, m])).sort((a, b) => a[1].at - b[1].at); }
  // Their Mac isn't there: what waits here waits on the relay as well (src/mailbox.js), for when this Pylon is closed by then.
  waiting(v, g) {
    const all = () => this.rows(v, (m) => !m.why), of = (m) => all().find(([, x]) => x.id === m.id);
    return new Waiting({ dev: v, up: () => this.on_(v.id) || this.links.get(v.id) !== g, room: () => g.link.room, all: () => all().map(([, m]) => m),
      size: (m) => (m.files || []).reduce((n, f) => { try { return n + fs.statSync(this.nowAt(f)).size; } catch (e) { return n; } }, m.text.length),
      mark: (m, patch) => { const x = of(m); if (x) this.note(x[0], m.id, patch); },
      pack: async (m) => {
        const files = [], agent = of(m)[0].there.agent;
        for (const p of m.files || []) files.push({ f: crypto.randomBytes(8).toString('hex'), name: path.basename(p), b: await this.there(p, (y) => fs.promises.readFile(y)) });
        return { ...this.asked(m, agent, files.map((y) => y.f)), files };
      } });
  }
  asked(m, agent, files) { return m.q ? { fn: 'answer', a: { agent, q: m.q, choice: m.choice, picked: m.picked, text: m.own, files } } : { fn: 'say', a: { agent, text: m.text, files, ...(m.on ? { on: m.on } : {}) } }; }
  async pump(v) {
    const g = this.links.get(v.id);
    if (!g || g.pumping || !this.on_(v.id)) return;
    g.pumping = true;
    try {
      for (let x; this.on_(v.id) && (x = this.rows(v, (m) => !m.sure && (!m.why || m.why === 'days'))[0]);) {
        const [t, m] = x;
        try {
          this.going = m.id;
          // One that waited too long goes only if their Mac had it in time.
          if (m.why || old(m)) {
            if (!await this.call(v, 'had', { mid: m.id })) { this.note(t, m.id, { why: 'days', sure: true }); continue; }
          } else {
            const { fn, a } = this.asked(m, t.there.agent, await this.send(v, m.files)), r = await this.call(v, fn, { ...a, mid: m.id });
            if (m.q && r && (t.there.ask || {}).id === m.q) this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { ask: null, status: 'running' }) }); // (until it says so itself)
          }
          this.note(t, m.id, { sent: Date.now(), why: '' }); // (shown until its conversation comes with it)
          setTimeout(() => { if ((t.there.out || []).some((z) => z.id === m.id)) this.outs(t, (l) => l.filter((z) => z.id !== m.id)); }, 3000);
        } catch (e) {
          if (e.lost || e.off || !this.on_(v.id)) continue; // (it goes again, now or once they're back; its number says it's the same one)
          this.note(t, m.id, { no: e.message, why: whyOf(e.message) });
        } finally { this.going = ''; }
      }
    } finally { g.pumping = false; }
  }
  // Files of this Mac, sent: the numbers they have over there.
  async send(v, paths) {
    const ids = [];
    for (const p of paths || []) {
      const f = crypto.randomBytes(8).toString('hex'), b = await this.there(p, (x) => fs.promises.readFile(x));
      if (b.length > MAX) throw new Error(`${path.basename(p)} is over 50 MB.`);
      for (let at = 0; at === 0 || at < b.length; at += PIECE) await this.call(v, 'file', { f, name: path.basename(p), first: !at, last: at + PIECE >= b.length, d: b.subarray(at, at + PIECE).toString('base64') });
      ids.push(f);
    }
    return ids;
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
    to = this.nowAt(to); root = this.nowAt(root);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!KEEP.within(KEEP.real(path.dirname(to)), KEEP.real(root))) throw new Error('That file has no place here.');
    const half = `${to}.${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(half, Buffer.concat(parts), { flag: 'wx', mode: 0o600 });
    try { await this.there(half, mark); fs.renameSync(this.nowAt(half), this.nowAt(to)); } catch (e) { fs.rmSync(this.nowAt(half), { force: true }); throw e; }
    return this.nowAt(to);
  }
  // What the files kept without asking come to.
  held(v) { let n = 0; for (const t of this.o.tasks.of(v)) for (const f of Object.keys(t.there.got || {})) try { n += fs.statSync(path.join(this.o.tasks.dir(t.id), f)).size; } catch (e) { /* not here */ } for (const t of this.o.tasks.of(v)) for (const f of this.kept(t)) n += f.size; return n; }

  /* Its designs, notes, sheets and dashboards, to look at: copies of them, in a folder of the conversation's that isn't shown. */
  kept(t) { const d = path.join(this.o.tasks.dir(t.id), '.there'); try { return fs.readdirSync(d).map((n) => ({ f: path.join(d, n), n, size: fs.statSync(path.join(d, n)).size })); } catch (e) { return []; } }
  forget(t) {
    if (!t.there.copies && !this.kept(t).length) return;
    fs.rmSync(path.join(this.o.tasks.dir(t.id), '.there'), { recursive: true, force: true });
    const there = Object.assign({}, t.there); delete there.copies;
    this.o.tasks.set(t.id, { there });
  }
  thing(t, k) { return (t.there.things || []).find((x) => x.k === k) || null; }
  copyAt(t, k) { return path.join(this.o.tasks.dir(t.id), '.there', `${k}.json`); }
  // One as the user opens it, as new as can be had. → { state, name, kind, at, from, off, got: when its copy came }: with
  // state '' its copy is here; 'off' and 'over' are this side's own (src/theirs.js, line).
  async look(t, k) {
    const v = this.get(t.there.v), from = v ? v.from : 'Someone', x = this.thing(t, k) || { name: 'It', kind: 'note', state: 'not', at: 0 }, as = (state, o) => Object.assign({ state, name: x.name, kind: x.kind, look: x.look, at: x.at, from, off: !v || !this.on_(v.id), got: 0 }, o);
    if (!v || v.over || t.archived) return as('over');
    if (x.state) return as(x.state);
    let why = '';
    if (this.on_(v.id) && ((t.there.copies || {})[k] || {}).v !== x.v) try { const state = await this.copy(v, t, k, MAX); if (state) return as(state); } catch (e) { if (this.on_(v.id)) why = e.message; }
    const c = (t.there.copies || {})[k];
    if (c && fs.existsSync(this.copyAt(t, k))) return as('', { got: c.got, at: c.at });
    if (why) throw new Error(why);
    return as('off');
  }
  // Its contents, fetched; one at a time of each. → '' or why not
  copy(v, t, k, room) {
    const g = this.links.get(v.id), id = t.id + k;
    g.copying = g.copying || new Map();
    if (!g.copying.has(id)) g.copying.set(id, this.copy_(v, t, k, room).finally(() => g.copying.delete(id)));
    return g.copying.get(id);
  }
  async copy_(v, t, k, room) {
    const x = this.thing(t, k), dir = this.o.tasks.dir(t.id);
    let id = '', state = '', at = 0;
    const ask = () => this.take(v, async (from) => {
        const r = await this.call(v, 'look', { agent: t.there.agent, k, from, id });
        state = r && ['not', 'gone', 'arch'].includes(r.state) ? r.state : '';
        if (state) throw new Error(state);
        id = str(r.id, 60); at = num(r.at);
        return r;
      }, this.copyAt(t, k), dir, room);
    // (Changed while it came: once more, from its start.)
    try { await ask().catch((e) => { if (!/changed just now/.test(e.message)) throw e; id = ''; return ask(); }); } catch (e) { if (state) return state; if (/No such|Unknown/i.test(e.message)) throw new Error(THEIRS.line({ state: 'older' }, v.from)); throw e; }
    try { THEIRS.open(fs.readFileSync(this.copyAt(t, k))); } catch (e) { fs.rmSync(this.copyAt(t, k), { force: true }); throw new Error('That can’t be shown here.'); }
    this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { copies: Object.assign({}, t.there.copies, { [k]: { v: at, at: x && x.v === at ? x.at : at, got: Date.now() } }) }) });
    this.spare(v, t.id + k);
    return '';
  }
  // More than there's room for: the copies that came longest ago go, but those on a page now.
  spare(v, but) {
    let over = this.held(v) - FILES;
    if (over <= 0) return;
    const l = this.o.tasks.of(v).flatMap((t) => { const on = this.o.looking(t.id); return Object.entries(t.there.copies || {}).filter(([k]) => t.id + k !== but && !on.includes(k)).map(([k, c]) => ({ t, k, got: c.got })); }).sort((a, b) => a.got - b.got);
    for (const { t, k } of l) {
      if (over <= 0) return;
      try { over -= fs.statSync(this.copyAt(t, k)).size; } catch (e) { /* gone */ }
      fs.rmSync(this.copyAt(t, k), { force: true });
      const copies = Object.assign({}, t.there.copies); delete copies[k];
      this.o.tasks.set(t.id, { there: Object.assign({}, t.there, { copies }) });
    }
  }
  // Those that changed and have a copy here: one on a page now at once, the others when its agent is done.
  async renew(v, t) {
    const on = this.o.looking(t.id), rest = !['running', 'waits'].includes(t.there.status);
    for (const k of Object.keys(t.there.copies || {})) {
      const x = this.thing(t, k), c = t.there.copies[k];
      if (!x || x.state || !c || c.v === x.v || !this.on_(v.id) || !(on.includes(k) || rest)) continue;
      try { await this.copy(v, t, k, on.includes(k) ? MAX : Math.max(0, Math.min(MAX, FILES - this.held(v)))); if (on.includes(k)) this.o.things(t.id); } catch (e) { if (!e.size) console.error('Visits, a copy:', e.message); }
    }
  }
  // A card's picture. → its file, or ''
  async pic(t, id) {
    const v = this.get(t.there.v), f = path.join(this.o.tasks.dir(t.id), '.there', `${id}.pic`);
    if (!/^[a-f0-9]{16}$/.test(id) || !v) return '';
    if (fs.existsSync(f)) return f;
    if (!this.on_(v.id) || t.archived || this.held(v) > FILES) return '';
    try { return await this.take(v, (from) => this.call(v, 'look', { agent: t.there.agent, pic: id, from }), f, this.o.tasks.dir(t.id), 2e6); } catch (e) { return ''; }
  }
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
          try { const f = await this.take(v, (from) => this.call(v, 'shown', { agent: t.there.agent, name: n, from }), path.join(dir, n), dir, Math.max(0, Math.min(room, MAX))); room -= fs.statSync(f).size; delete later[n]; } catch (e) { if (!this.on_(v.id)) break; if (e.size) later[n] = e.size; else console.error('Visits, a file:', e.message); }
          got[n] = at; this.o.tasks.set(one, { there: Object.assign({}, t.there, { got: Object.assign({}, got), later: Object.assign({}, later) }) });
        }
        await this.renew(v, t);
      }
    } finally { g.fetching = false; }
  }
}
module.exports = { Visits };
