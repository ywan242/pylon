'use strict';
// Two devices' connection to each other: one Mac's Pylon (the home) used from another. Pairing once,
// with a code the home shows, and a live channel after that. Both go over Pylon's relay as passing
// notes (relay/server.js, /hi: passed on, never kept), sealed: the relay sees sizes and times only.
//
// Pairing. The code is 8 characters: the first 4 say where on the relay the two meet, the last 4
// are the secret, never sent. Each side makes a key pair; then, one character at a time, both show
// they know it (a commitment first, opened after the other's came: as Bluetooth does with a typed
// passkey). Someone in the middle, the relay included, gets one guess at the code and can't work it
// out from what passed. What comes out is a key only the two have. The user's yes is asked after.
//
// Or with a link (below): the secret in it is long, so it needs no such rounds, and whoever has it
// connects without a yes. It works for a day, once.
//
// The channel. Each connection makes new keys (X25519, proven with the pairing's key), so one
// that leaks later doesn't open what passed before. Messages are numbered, sealed in order, and sent
// again until the other side says it has them: a dropped connection loses nothing.
const crypto = require('crypto');
const os = require('os');
const zlib = require('zlib');
const { EventEmitter } = require('events');
const { Ways } = require('./ways.js');

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // without 0 O 1 I L
const b64u = (b) => Buffer.from(b).toString('base64url');
const un = (s) => Buffer.from(String(s || ''), 'base64url');
const rand = (n) => crypto.randomBytes(n);
const sha = (s) => crypto.createHash('sha256').update(s).digest();
const hmac = (key, ...parts) => { const h = crypto.createHmac('sha256', key); for (const p of parts) { const b = Buffer.from(p); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); h.update(n); h.update(b); } return h.digest(); };
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const derive = (key, salt, what, n) => Buffer.from(crypto.hkdfSync('sha256', key, salt, what, n || 32));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function keyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  return { pub: publicKey.export({ format: 'jwk' }).x, priv: privateKey };
}
function agree(priv, pub) {
  const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: String(pub) }, format: 'jwk' });
  return crypto.diffieHellman({ privateKey: priv, publicKey: key });
}
// iv: the message's number, never used twice with one key.
function seal(key, n, data) {
  const iv = Buffer.alloc(12); iv.writeUIntBE(n, 6, 6);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return b64u(Buffer.concat([c.update(data), c.final(), c.getAuthTag()]));
}
function open(key, n, s) {
  try {
    const b = un(s), iv = Buffer.alloc(12); iv.writeUIntBE(n, 6, 6);
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(b.subarray(b.length - 16));
    return Buffer.concat([d.update(b.subarray(0, b.length - 16)), d.final()]);
  } catch (e) { return null; }
}

/* ---------- The relay ---------- */
const QUIET_MS = 50000; // it says something every 20 s
// It answers at once, with our own first note; a request over a dead connection never gets one, and is given up. After a
// sleep soon (4 s), then after twice as long each time, so a slow line gets there too (Room.slow: how many times).
const ANSWER_MS = 4000;
// A place on the relay both listen at. 'note' (what the other sent), 'up', 'down', 'gone' (not there).
class Room extends EventEmitter {
  constructor(base, id) { super(); this.base = String(base).replace(/\/+$/, ''); this.id = id; this.me = b64u(rand(6)); this.ended = false; this.up = false; this.slow = 2; }
  url(what) { return `${this.base}/v1/s/${this.id}${what || ''}`; }
  // Made by the home; the other side only comes to it. False: somebody has it already.
  async make(owner) {
    const h = (s) => sha(s).toString('hex');
    const r = await fetch(this.url(), { method: 'PUT', body: JSON.stringify({ write: h(b64u(rand(18))), owner: h(owner) }), signal: AbortSignal.timeout(15000) });
    if (r.status !== 201 && r.status !== 409) throw new Error(`The relay answered ${r.status}.`);
    return r.status === 201;
  }
  async remove(owner) { await fetch(this.url(), { method: 'DELETE', headers: { 'x-owner': owner }, signal: AbortSignal.timeout(15000) }).catch(() => {}); }
  async post(o) {
    const r = await fetch(this.url(`/hi?me=${this.me}`), { method: 'POST', body: JSON.stringify(Object.assign({ f: this.me }, o)), signal: AbortSignal.timeout(20000) });
    await r.arrayBuffer();
    if (r.status === 410) { this.set(false); this.emit('gone'); }
    if (!r.ok) throw new Error(`The relay answered ${r.status}.`);
  }
  set(up) { if (this.up === up) return; this.up = up; this.emit(up ? 'up' : 'down'); }
  async listen() {
    for (this.tries = 0; !this.ended;) {
      const stop = this.stop = new AbortController();
      let quiet = null, knock = null, late = false;
      const alive = (ms) => { this.last = Date.now(); clearTimeout(quiet); quiet = setTimeout(() => { late = !!ms; stop.abort(); }, ms || QUIET_MS); };
      try {
        alive(Math.min(ANSWER_MS * 2 ** this.slow, QUIET_MS));
        // An older relay's answer starts with the first note passed on: one of our own brings it at once.
        const t0 = Date.now();
        const tap = () => { knock = setTimeout(() => { this.post({ t: 'here' }).catch(() => {}); tap(); }, Date.now() - t0 < 1000 ? 60 : 1500); };
        tap();
        const r = await fetch(this.url(`/live?me=${this.me}`), { signal: stop.signal });
        clearTimeout(knock);
        if (r.status === 410) { this.emit('gone'); throw new Error('gone'); }
        if (!r.ok) throw new Error(String(r.status));
        this.tries = 0; this.slow = 1;
        alive();
        this.set(true);
        const dec = new TextDecoder();
        let text = '';
        // (Read by hand: not every browser can walk over it, and the phone runs this too.)
        for (const rd = r.body.getReader(); ;) {
          const { done, value: part } = await rd.read();
          if (done) break;
          alive();
          text += dec.decode(part, { stream: true });
          for (let i; (i = text.indexOf('\n\n')) >= 0;) {
            const line = text.slice(0, i); text = text.slice(i + 2);
            if (!line.startsWith('data: ')) continue;
            let m; try { m = JSON.parse(line.slice(6)); } catch (e) { continue; }
            if (m.gone) this.emit('gone');
            if (!m.hi) continue;
            let o; try { o = JSON.parse(m.hi); } catch (e) { continue; }
            if (o && o.f !== this.me) this.emit('note', o);
          }
        }
      } catch (e) { /* tried again */ }
      clearTimeout(quiet); clearTimeout(knock);
      if (late) this.slow++;
      this.set(false);
      if (!this.ended && !this.rush) await new Promise((r) => { this.hurry = r; setTimeout(r, Math.min(500 * 2 ** this.tries++, 15000)); });
      this.rush = false; this.hurry = null;
    }
  }
  // Tried again at once, and often again from here on. hard: also what's open or being asked now, which may be dead.
  soon(hard) { this.tries = 0; if (hard) this.slow = 0; if (this.hurry) { this.hurry(); return; } if (hard && this.stop) { this.rush = true; this.stop.abort(); } }
  end() { this.ended = true; if (this.stop) this.stop.abort(); this.removeAllListeners(); }
}

/* ---------- Pairing ---------- */
const CODE_MS = 10 * 60000, ROUNDS = 4;
const makeCode = () => Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const isCode = (s) => s.length === 8 && [...s].every((c) => LETTERS.includes(c));
const roomOf = (code) => b64u(sha('pylon pairing ' + code.slice(0, 4)));
const proof = (nonce, side, i, join, home, ch) => hmac(nonce, side, String(i), join, home, ch);
// What both keep: the key, and where on the relay they meet from now on.
const linkRoom = (key) => b64u(derive(key, 'pylon', 'room'));
// The Mac's own name, as in System Settings ("Yu's MacBook Air").
let named = '';
const deviceName = () => {
  if (!named) try { named = plain(require('child_process').execFileSync('/usr/sbin/scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2000 })); } catch (e) { /* not a Mac */ }
  return named || (named = os.hostname().replace(/\.(local|lan|home)$/i, '').replace(/-/g, ' '));
};

// The home's side: shows `code`, and waits. o: { relay, name, ask(device) → true | false }
// 'code' (a new one, after a wrong try), 'asking' (device), 'done' ({ key, room, owner, name }), 'end' (why)
class Offer extends EventEmitter {
  constructor(o) { super(); this.o = o; this.code = ''; this.on_ = true; }
  async start() {
    for (let n = 0; n < 5; n++) {
      const code = makeCode(), room = new Room(this.o.relay, roomOf(code)), owner = b64u(rand(18));
      if (!await room.make(owner)) continue; // someone's code starts the same
      if (!this.on_) { room.remove(owner); return ''; }
      this.drop();
      this.code = code; this.room = room; this.owner = owner; this.now = null;
      this.timer = setTimeout(() => this.end('old'), CODE_MS);
      // (The old code's place hears on for a moment: who still tries it there isn't at this one.)
      room.on('note', (m) => { if (this.room === room) this.got(m).catch(() => this.bad()); });
      room.listen();
      this.emit('code', code);
      return code;
    }
    throw new Error('Couldn’t make a code. Try again.');
  }
  say(o) { return this.room.post(o); }
  bad() {
    if (!this.now) return;
    const to = this.now.from; this.now = null;
    this.say({ t: 'bad', to }).catch(() => {});
    // Each try shows how far it was right: one try per code, then a new one.
    this.start().catch((e) => this.end(e.message));
  }
  async got(m) {
    const P = this.now;
    if (m.t === 'join') {
      if (P && (P.asking || Date.now() - P.at < 15000)) return this.say({ t: 'busy', to: m.f });
      if (P) { this.bad(); } // one that stopped half way counts as a try
      const me = keyPair();
      this.now = { from: m.f, at: Date.now(), me, pub: String(m.pk), i: 0 };
      return this.say({ t: 'pk', to: m.f, pk: me.pub });
    }
    if (!P || m.f !== P.from) return;
    const ch = this.code[4 + P.i];
    if (m.t === 'c' && m.i === P.i && !P.c) {
      P.c = un(m.c); P.n = rand(32);
      return this.say({ t: 'c', to: P.from, i: P.i, c: b64u(proof(P.n, 'home', P.i, P.pub, P.me.pub, ch)) });
    }
    if (m.t === 'r' && m.i === P.i && P.c) {
      if (!same(P.c, proof(un(m.n), 'join', P.i, P.pub, P.me.pub, ch))) return this.bad();
      const n = P.n, i = P.i; P.c = P.n = null; P.i++;
      if (P.i === ROUNDS) P.key = derive(agree(P.me.priv, P.pub), P.pub + P.me.pub, 'pylon pair');
      return this.say({ t: 'r', to: P.from, i, n: b64u(n) });
    }
    if (m.t === 'who' && P.key && !P.asking) {
      const who = open(derive(P.key, 'join', 'hello'), 1, m.d);
      if (!who) return this.bad();
      P.asking = true;
      const d = JSON.parse(who.toString());
      const device = { name: plain(d.name) || 'Another Mac', kind: d.kind === 'phone' ? 'phone' : 'mac' };
      this.emit('asking', device);
      const yes = await this.o.ask(device);
      if (this.now !== P) return;
      const room = linkRoom(P.key), owner = b64u(rand(18));
      if (yes) await new Room(this.o.relay, room).make(owner);
      await this.say({ t: 'answer', to: P.from, d: seal(derive(P.key, 'home', 'hello'), 1, JSON.stringify({ ok: !!yes, name: this.o.name || deviceName() })) });
      if (yes) this.emit('done', Object.assign({ key: b64u(P.key), room, owner, relay: this.o.relay }, device));
      this.end(yes ? 'done' : 'no');
    }
  }
  drop() { clearTimeout(this.timer); if (this.room) { const r = this.room, w = this.owner; this.room = null; setTimeout(() => { r.end(); r.remove(w); }, 1500); } }
  end(why) { if (!this.on_) return; this.on_ = false; this.drop(); this.emit('end', why || ''); }
}

// The other side: types it. step: 'code' (right so far: waiting for the home's yes).
// → { key, room, relay, name }, or throws with code: wrong, old, no, busy, offline.
const spent = new Set(); // a code that failed half way shows some of itself: not used again
async function join(o) {
  const code = cleanCode(o.code), fail = (c, msg) => Object.assign(new Error(msg), { code: c });
  const WRONG = 'That code doesn’t work. Check it, or get a new one on the other Mac.', OLD = 'That code has run out. Get a new one on the other Mac.';
  if (!isCode(code)) throw fail('wrong', WRONG);
  if (spent.has(code)) throw fail('old', OLD);
  const room = new Room(o.relay, roomOf(code)), me = keyPair(), got = [];
  let wake = () => {}, gone = false;
  room.on('gone', () => { gone = true; wake(); });
  room.on('note', (m) => { if (m.to === room.me) { got.push(m); wake(); } });
  const next = async (t, ms) => {
    for (const end = Date.now() + ms; Date.now() < end && !(o.signal && o.signal.aborted);) {
      const m = got.shift();
      if (m && m.t === 'bad') throw fail('wrong', 'That code didn’t match. The other Mac shows a new one now.');
      if (m && m.t === 'busy') throw fail('busy', 'Another device is using that code. Try again in a moment.');
      if (m && m.t === t) return m;
      if (m) continue;
      if (gone) throw fail('wrong', WRONG);
      await new Promise((r) => { wake = r; setTimeout(r, 500); });
    }
    throw fail('offline', o.signal && o.signal.aborted ? 'Stopped.' : 'The other Mac didn’t answer. Check that the code is still showing there.');
  };
  try {
    const up = new Promise((r) => { room.once('up', r); room.once('gone', r); setTimeout(r, 12000); });
    room.listen();
    await up;
    if (gone) throw fail('wrong', WRONG);
    if (!room.up) throw fail('offline', 'No connection. Check the internet on this Mac.');
    await room.post({ t: 'join', pk: me.pub });
    const home = (await next('pk', 15000)).pk;
    for (let i = 0; i < ROUNDS; i++) {
      const ch = code[4 + i], n = rand(32);
      await room.post({ t: 'c', i, c: b64u(proof(n, 'join', i, me.pub, home, ch)) });
      const c = un((await next('c', 15000)).c);
      spent.add(code);
      await room.post({ t: 'r', i, n: b64u(n) });
      const r = await next('r', 15000);
      if (!same(c, proof(un(r.n), 'home', i, me.pub, home, ch))) throw fail('wrong', WRONG);
    }
    const key = derive(agree(me.priv, home), me.pub + home, 'pylon pair');
    await room.post({ t: 'who', d: seal(derive(key, 'join', 'hello'), 1, JSON.stringify({ name: o.name || deviceName(), kind: o.kind || 'mac' })) });
    if (o.step) o.step('code');
    const a = open(derive(key, 'home', 'hello'), 1, (await next('answer', CODE_MS)).d);
    const x = a && JSON.parse(a.toString());
    if (!x) throw fail('wrong', WRONG);
    if (!x.ok) throw fail('no', 'The other Mac said not now.');
    return { key: b64u(key), room: linkRoom(key), relay: o.relay, name: plain(x.name) || 'Another Mac' };
  } finally { room.end(); }
}

/* ---------- A link instead of a code ---------- */
// <relay>/c/<where they meet>#<secret>.<until>.<the home's name>: what's after the # never reaches the
// relay. The secret is 32 random bytes, so nothing is compared piece by piece as a code is, and a wrong
// try takes nothing: only who holds it can use it up, once.
const LINK_MS = 24 * 3600000;
const ROOM_ID = /^[A-Za-z0-9_-]{16,64}$/;
// A name as it's shown: no control or direction marks, and not cut inside a character.
const plain = (s) => [...String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').toWellFormed().trim()].slice(0, 60).join('').trim();
const makeLink = (o) => `${String(o.relay).replace(/\/+$/, '')}/c/${o.room}#${o.secret}.${Math.floor(o.until / 1000).toString(36)}.${encodeURIComponent(plain(o.name))}`;
// The link, or pylon://connect?u=<link> (the relay's page hands it over so). → { relay, room, secret, until, name } or null
function parseConnect(link) {
  try {
    let u = String(link || '').trim();
    if (/^pylon:/i.test(u)) { const p = new URL(u); if (p.host !== 'connect' || !/^\/?$/.test(p.pathname)) return null; u = p.searchParams.get('u') || ''; }
    const x = new URL(u), m = /^\/c\/([^/]+)\/?$/.exec(x.pathname), [secret, until, ...name] = x.hash.slice(1).split('.');
    if (!/^https?:$/.test(x.protocol) || !m || !ROOM_ID.test(m[1]) || !/^[A-Za-z0-9_-]{43}$/.test(secret || '') || un(secret).length !== 32) return null;
    const at = parseInt(until, 36) * 1000;
    return { relay: x.origin, room: m[1], secret, until: Number.isFinite(at) ? at : 0, name: plain(decodeURIComponent(name.join('.'))) || 'Another Mac' };
  } catch (e) { return null; }
}
// An invitation to a project (src/guests.js): another address, and other proofs, so that it can't be used to connect a device,
// whatever is done to its words. Its name is the project's, whose, and the agents it gives, each with its team. L.kind: 'project'.
const makeInvite = (o) => `${String(o.relay).replace(/\/+$/, '')}/g/${o.room}#${o.secret}.${Math.floor(o.until / 1000).toString(36)}.${[[o.project], [o.from]].concat((o.agents || []).slice(0, 12).map((l) => l.slice(0, 8))).map((l) => l.map((x) => encodeURIComponent(plain(x)).replace(/~/g, '%7E')).join(',')).join('~')}`;
// The link, or pylon://project?u=<link>. → { kind, relay, room, secret, until, project, from, agents: [[name, …its team]] } or null
function parseInvite(link) {
  try {
    let u = String(link || '').trim();
    if (/^pylon:/i.test(u)) { const p = new URL(u); if (p.host !== 'project' || !/^\/?$/.test(p.pathname)) return null; u = p.searchParams.get('u') || ''; }
    const x = new URL(u), m = /^\/g\/([^/]+)\/?$/.exec(x.pathname), L = m && parseConnect(`${x.origin}/c/${m[1]}${x.hash}`);
    if (!L) return null;
    const [[project] = [], [from] = [], ...agents] = x.hash.slice(1).split('.').slice(2).join('.').split('~').map((s) => s.split(',').map((x) => plain(decodeURIComponent(x))));
    return { kind: 'project', relay: L.relay, room: L.room, secret: L.secret, until: L.until, project: project || 'A project', from: from || 'Someone', agents: agents.slice(0, 12).map((l) => l.filter(Boolean).slice(0, 8)).filter((l) => l.length) };
  } catch (e) { return null; }
}
const linkFor = (L) => (L.kind === 'project' ? 'pylon project' : 'pylon connect');
const linkProof = (L, side, ...keys) => hmac(un(L.secret), linkFor(L), side, L.room, ...keys);
const linkKey = (L, priv, theirs, join, home) => derive(Buffer.concat([agree(priv, theirs), un(L.secret)]), join + home, linkFor(L));

// The home's side: waits where the link points, also after a new start of Pylon (L is kept: devices.js).
// o: { link: { relay, room, secret, owner, until }, name, done(device) (kept, before the other is told) }. 'end' (why: done, old, cancelled)
class LinkOffer extends EventEmitter {
  constructor(o) { super(); this.L = o.link; this.o = o; this.on_ = true; this.tries = new Map(); this.used = null; }
  static async make(relay) {
    const L = { relay, room: b64u(rand(16)), secret: b64u(rand(32)), owner: b64u(rand(18)), until: Date.now() + LINK_MS };
    if (!await new Room(relay, L.room).make(L.owner)) throw new Error('Couldn’t make a link. Try again.');
    return L;
  }
  start() {
    const r = this.room = new Room(this.L.relay, this.L.room);
    r.on('note', (m) => this.got(m).catch((e) => console.error('Link:', e.message)));
    // Its place on the relay went (the relay lost it): made again, for as long as the link works.
    r.on('gone', () => { if (this.on_ && !this.used) r.make(this.L.owner).catch(() => {}); });
    r.listen();
    // By the clock, not one long timer: that one stands still while the Mac sleeps.
    this.timer = setInterval(() => this.old(), 20000);
    this.old();
    return this;
  }
  old() { if (this.on_ && !this.used && Date.now() >= this.L.until) this.end('old'); return !this.on_; }
  async got(m) {
    if (this.old() || typeof m.f !== 'string') return;
    if (m.t === 'join') {
      const pk = String(m.pk);
      if (!same(un(m.m), linkProof(this.L, 'join', pk))) return;
      if (this.used) { await this.room.post({ t: 'used', to: m.f, m: b64u(linkProof(this.L, 'used', pk)) }); return; }
      let P = this.tries.get(m.f);
      if (!P || P.pub !== pk) { // (said again, it gets the same answer)
        const me = keyPair();
        P = { pub: pk, mine: me.pub, key: linkKey(this.L, me.priv, pk, pk, me.pub), owner: b64u(rand(18)) };
        this.tries.delete(m.f); this.tries.set(m.f, P);
      }
      if (this.tries.size > 20) this.tries.delete(this.tries.keys().next().value);
      await this.room.post({ t: 'pk', to: m.f, pk: P.mine, m: b64u(linkProof(this.L, 'home', pk, P.mine)) });
      return;
    }
    const P = this.tries.get(m.f);
    if (m.t !== 'who' || !P) return;
    // Asked again: its answer was lost on the way.
    if (this.used) { if (this.used === P && P.answer) await this.room.post({ t: 'answer', to: m.f, d: P.answer }); return; }
    const who = open(derive(P.key, 'join', 'hello'), 1, m.d);
    if (!who) return;
    const d = JSON.parse(who.toString());
    this.used = P; // from here it's this one's, whoever else comes
    const room = linkRoom(P.key);
    try { await new Room(this.L.relay, room).make(P.owner); } catch (e) { this.used = null; throw e; }
    if (!this.on_) { new Room(this.L.relay, room).remove(P.owner); return; } // cancelled meanwhile
    this.o.done({ key: b64u(P.key), room, owner: P.owner, relay: this.L.relay, name: plain(d.name) || 'Another Mac', kind: d.kind === 'phone' ? 'phone' : 'mac', ...(Array.isArray(d.was) && { was: d.was.slice(0, 20).map((x) => ({ room: String((x || {}).room), ago: Number((x || {}).ago) || 0 })) }) });
    P.answer = seal(derive(P.key, 'home', 'hello'), 1, JSON.stringify({ name: this.o.name || deviceName() }));
    setTimeout(() => this.end('done'), 10000); // (there a little longer, in case the answer is asked for again)
    await this.room.post({ t: 'answer', to: m.f, d: P.answer });
  }
  end(why) {
    if (!this.on_) return;
    this.on_ = false; clearInterval(this.timer);
    if (this.room) { this.room.end(); this.room.remove(this.L.owner); }
    this.emit('end', why || 'cancelled');
  }
}

// o.was: the places on the relay of connections this device had before, for a Pylon that may still have them (devices.js, left).
// The other side. → as join, or throws with code: old, used, offline (the home doesn't answer), net (no connection here), stopped.
async function joinLink(L, o) {
  // The home's clock decides whether its day is over; this Mac's (which may be wrong) only says why it didn't work.
  const fail = (c) => { const x = ['used', 'offline'].includes(c) && Date.now() >= L.until ? 'old' : c; return Object.assign(new Error(x), { code: x }); }, off = () => o.signal && o.signal.aborted;
  const room = new Room(L.relay, L.room), me = keyPair(), got = [];
  let wake = () => {}, gone = false;
  room.on('gone', () => { gone = true; wake(); });
  room.on('note', (m) => { if (m.to === room.me) { got.push(m); wake(); } });
  // Said again every few seconds until what's waited for comes.
  const ask = async (say, read, ms) => {
    for (let end = Date.now() + ms, said = 0; Date.now() < end;) {
      if (off()) throw fail('stopped');
      for (let m; (m = got.shift());) { if (m.t === 'used' && same(un(m.m), linkProof(L, 'used', me.pub))) throw fail('used'); const r = read(m); if (r) return r; }
      if (gone) return null;
      if (Date.now() - said > 3000) { said = Date.now(); room.post(say).catch(() => {}); }
      await new Promise((r) => { wake = r; setTimeout(r, 500); });
    }
    return null;
  };
  try {
    const up = new Promise((r) => { room.once('up', r); room.once('gone', r); setTimeout(r, 12000); if (o.signal) o.signal.addEventListener('abort', r, { once: true }); });
    room.listen();
    await up;
    if (off()) throw fail('stopped');
    if (gone) throw fail('used');
    if (!room.up) throw fail('net');
    const home = await ask({ t: 'join', pk: me.pub, m: b64u(linkProof(L, 'join', me.pub)) },
      (m) => (m.t === 'pk' && same(un(m.m), linkProof(L, 'home', me.pub, String(m.pk))) ? String(m.pk) : null), 12000);
    if (!home) throw fail(gone ? 'used' : 'offline');
    const key = linkKey(L, me.priv, home, me.pub, home), at = linkRoom(key);
    const a = await ask({ t: 'who', d: seal(derive(key, 'join', 'hello'), 1, JSON.stringify({ name: o.name || deviceName(), kind: o.kind || 'mac', ...((o.was || []).length && { was: o.was }) })) },
      (m) => { const d = m.t === 'answer' && open(derive(key, 'home', 'hello'), 1, m.d); return d ? JSON.parse(d.toString()) : null; }, 15000);
    // No answer, but the place only the two know of is there: it said yes, and that got lost.
    if (!a && !await new Room(L.relay, at).post({ t: 'here' }).then(() => true, () => false)) throw fail(gone ? 'used' : 'offline');
    return { key: b64u(key), room: at, relay: L.relay, name: plain(a && a.name) || L.name };
  } finally { room.end(); }
}

/* ---------- The channel ---------- */
const PIECE = 480 * 1024, AT_ONCE = 4, RESEND_MS = 4000, PING_MS = 8000, LOST_MS = 20000, STALE_MS = 12000, DOWN_MS = 5000;
// A call that got no answer, as its connection ended: not a no. It may have been done there; the connection may be up again already (use).
const cut = (msg) => Object.assign(new Error(msg), { lost: true });
const ACK_MS = 100; // what came is said in one: a request for each picture of a page would be half of all (relay/server.js, FAIR)
// o: { key, room, relay, home: true | false, name: the other device's, for Pylon's log }. 'open' (connected, or again), 'lost', 'gone' (the home
// disconnected this device), 'event' (name, data). handle(name, fn): answers the other's calls.
class Link extends EventEmitter {
  constructor(o) {
    super();
    this.key = un(o.key); this.home = !!o.home; this.who = o.name || ''; this.fns = new Map(); this.calls = new Map(); this.nextCall = 1;
    this.room = new Room(o.relay, o.room);
    this.S = null; this.next = new Map(); this.trying = null; this.ended = false; this.isOpen = false; this.heard = 0;
    this.room.on('note', (m) => { try { this.got(m); } catch (e) { console.error('Link:', e.message); } });
    // (The home is back: whoever waits for it hears so, and greets it at once.)
    this.room.on('up', () => { if (this.S) this.again(0); if (!this.home) this.hello(); else if (!this.isOpen && !Link.asleep) this.room.post({ t: 'back', m: b64u(hmac(this.key, 'back')) }).catch(() => {}); });
    // Said soon when this end lost the relay; the other end going quiet shows by LOST_MS.
    this.room.on('down', () => { clearTimeout(this.downT); this.downT = setTimeout(() => { if (!this.ways.up()) this.lose(); }, DOWN_MS); });
    this.room.on('gone', () => { if (!this.home) this.emit('gone'); });
    // Events are numbered over all connections: each says, on a new one, the last it had of the other's,
    // and the rest come again. So none said as a connection dropped is lost, and none comes twice.
    this.inst = b64u(rand(9)); this.peer = ''; this.evn = 0; this.evin = 0; this.evs = []; this.synced = false; this.mark = 0;
    this.ways = new Ways(this); // the relay, and straight to the other device beside it
    this.tick = setInterval(() => this.beat(), 2000);
  }
  start() { Link.all.add(this); this.room.listen(); return this; }
  handle(name, fn) { this.fns.set(name, fn); return this; }

  /* Hello: the one that comes says it, the home answers; only then do they have keys. */
  hello() {
    if (this.home || this.ended || Link.asleep || !this.room.up || (this.calm && this.calm())) return;
    this.trying = { s: b64u(rand(12)), me: keyPair(), at: Date.now() };
    const { s, me } = this.trying;
    this.room.post({ t: 'hello', s, e: me.pub, m: b64u(hmac(this.key, 'hello', s, me.pub)) }).catch(() => {});
  }
  session(s, mine, theirs, first, second) {
    const k = derive(Buffer.concat([agree(mine, theirs), this.key]), s + first + second, 'pylon link', 64);
    const [a, b] = [k.subarray(0, 32), k.subarray(32)];
    return { s, tx: this.home ? a : b, rx: this.home ? b : a, out: 0, sent: new Map(), queue: [], flying: 0, in: 0, held: new Map(), parts: [] };
  }
  got(m) {
    if (m.t === 'hello' && this.home) {
      if (Link.asleep) return;
      if (!same(un(m.m), hmac(this.key, 'hello', String(m.s), String(m.e)))) return;
      const me = keyPair();
      // Not the one in use until it has shown it holds the keys: an old hello sent again is nothing.
      // Two said close together may come the other way round, so the last few are kept: the other end
      // says which by using it.
      this.next.delete(String(m.s)); this.next.set(String(m.s), this.session(String(m.s), me.priv, m.e, String(m.e), me.pub));
      if (this.next.size > 4) this.next.delete(this.next.keys().next().value);
      this.room.post({ t: 'welcome', s: m.s, e: me.pub, m: b64u(hmac(this.key, 'welcome', String(m.s), String(m.e), me.pub)) }).catch(() => {});
      return;
    }
    if (m.t === 'welcome' && !this.home) {
      const T = this.trying;
      if (!T || m.s !== T.s || !same(un(m.m), hmac(this.key, 'welcome', T.s, T.me.pub, String(m.e)))) return;
      this.trying = null;
      this.use(this.session(T.s, T.me.priv, m.e, T.me.pub, String(m.e)));
      return;
    }
    // The home has no such connection any more (it started anew, or gave this one up): greeted again at once.
    if (m.t === 'new' && !this.home) { if (this.S && m.s === this.S.s && same(un(m.m), hmac(this.key, 'new', this.S.s))) { this.lose(); this.hello(); } return; }
    // The other side goes (Link.goes), or is back.
    if (m.t === 'off') { if (this.S && m.s === this.S.s && same(un(m.m), hmac(this.key, 'off', this.home ? 'join' : 'home', this.S.s))) this.lose(); return; }
    if (m.t === 'back') { if (!this.home && !this.isOpen && (!this.trying || Date.now() - this.trying.at > 500) && same(un(m.m), hmac(this.key, 'back'))) this.hello(); return; }
    if (m.t !== 'x' && m.t !== 'a') return;
    if (this.home && m.t === 'x' && this.next.has(m.s)) {
      const n = this.next.get(m.s);
      if (!open(n.rx, m.q, m.d)) return;
      for (const s of [...this.next.keys()]) { this.next.delete(s); if (s === m.s) break; } // those before it are over
      this.use(n);
    }
    const S = this.S;
    if (!S || m.s !== S.s) {
      if (this.home && m.t === 'x' && !this.next.has(m.s) && Date.now() - (this.told || 0) > 1000) { this.told = Date.now(); this.room.post({ t: 'new', s: String(m.s), m: b64u(hmac(this.key, 'new', String(m.s))) }).catch(() => {}); }
      return;
    }
    if (m.t === 'a') { this.heard = Date.now(); for (const q of S.sent.keys()) if (q <= m.a) S.sent.delete(q); this.flush(); return; }
    if (!Number.isSafeInteger(m.q) || m.q <= S.in) { if (m.q <= S.in) this.ack(); return; }
    if (S.held.has(m.q) || m.q > S.in + 4000) return;
    const d = open(S.rx, m.q, m.d);
    if (!d) return;
    this.ways.count(m.d.length);
    this.heard = Date.now();
    S.held.set(m.q, d);
    while (S.held.has(S.in + 1)) { const x = S.held.get(++S.in); S.held.delete(S.in); this.take(S, x); if (this.S !== S) return; }
    this.ack();
  }
  // What came straight: only what's sealed and numbered goes that way.
  heardBy(s) { try { const m = JSON.parse(s); if (m && (m.t === 'x' || m.t === 'a')) this.got(m); } catch (e) { console.error('Link:', e.message); } }
  use(S) {
    const was = this.isOpen;
    // Whatever a call was waiting for was asked on the last one: it can't come any more.
    this.ways.lost();
    this.S = S; this.heard = Date.now(); this.isOpen = true;
    this.failCalls('The connection was lost.');
    this.synced = false; this.mark = this.evn;
    this.had();
    this.emit('open', was);
  }
  ack() { const S = this.S; if (S.ackT) return; S.ackT = setTimeout(() => { S.ackT = null; if (this.S === S) this.ways.post({ t: 'a', s: S.s, a: S.in }).catch(() => {}); }, ACK_MS); }
  // First byte: what it is (1: more pieces follow, 2: packed).
  take(S, b) {
    S.parts.push(b.subarray(1));
    if (b[0] & 1) return;
    const whole = Buffer.concat(S.parts); S.parts = [];
    for (const o of JSON.parse((b[0] & 2 ? zlib.inflateRawSync(whole, { maxOutputLength: 512 << 20 }) : whole).toString('utf8'))) this.on1(o);
  }
  on1(o) {
    if (o.had) {
      const h = o.had;
      this.ways.hears(h);
      if (h.me !== this.peer) { this.peer = h.me; this.evin = 0; }
      // The other side started anew: what was said to the one before it isn't for it.
      if (h.of === this.inst) this.evs = this.evs.filter((e) => e.n > h.n); else if (!this.synced) this.evs = this.evs.filter((e) => e.n > this.mark);
      if (!this.synced) { this.synced = true; for (const e of this.evs) this.send(e); }
      return;
    }
    if (o.dw) { this.ways.got(o.dw).catch((e) => console.error('Link:', e.message)); return; }
    if (o.ev) { if (o.n <= this.evin) return; this.evin = o.n; this.emit('event', o.ev, o.d); return; }
    if (o.lo) { this.emit('event', o.lo, o.d); return; }
    if (o.call) {
      const fn = this.fns.get(o.fn), S = this.S;
      Promise.resolve().then(() => { if (!fn) throw new Error(`Unknown: ${o.fn}`); return fn(o.d); })
        .then((r) => ({ re: o.call, d: r === undefined ? null : r }), (e) => ({ re: o.call, err: e && e.message ? e.message : String(e) }))
        .then((r) => { if (this.S === S) this.send(r); });
      return;
    }
    if (o.re) { const c = this.calls.get(o.re); if (!c) return; this.calls.delete(o.re); if (o.err !== undefined) c.no(new Error(o.err)); else c.yes(o.d); }
  }
  call(fn, d) {
    if (!this.isOpen) return Promise.reject(cut('The connection was lost.'));
    return new Promise((yes, no) => { const call = this.nextCall++; this.calls.set(call, { yes, no }); this.send({ call, fn, d }); });
  }
  event(ev, d) { if (!this.isOpen) return; const e = { ev, d, n: ++this.evn }; this.evs.push(e); if (this.synced) this.send(e); }
  // Only worth something now (a picture of a page, a move of the mouse): not kept for after a lost connection.
  loose(ev, d) { if (this.isOpen) this.send({ lo: ev, d }); }
  had() { this.send({ had: Object.assign({ me: this.inst, of: this.peer, n: this.evin }, this.ways.says()) }); }
  send(o) {
    const S = this.S;
    if (!S) return;
    S.queue.push(o);
    if (!S.soon) S.soon = setImmediate(() => { S.soon = null; this.flush(); });
  }
  // All that's waiting goes as one, in pieces the relay takes; a few on their way at a time.
  flush() {
    const S = this.S;
    if (!S || !this.ways.up() || S.flying >= AT_ONCE) return;
    if (S.queue.length && S.sent.size <= 200) { // (what's to go again always may)
      let b = Buffer.from(JSON.stringify(S.queue)), packed = 0;
      S.queue = [];
      if (b.length > 600) { const z = zlib.deflateRawSync(b, { level: 4 }); if (z.length < b.length * 0.9) { b = z; packed = 2; } }
      for (let i = 0; i < b.length; i += PIECE) {
        const q = ++S.out, last = i + PIECE >= b.length;
        S.sent.set(q, { d: seal(S.tx, q, Buffer.concat([Buffer.from([(last ? 0 : 1) | packed]), b.subarray(i, i + PIECE)])), at: 0 });
      }
    }
    for (const [q, x] of S.sent) { if (S.flying >= AT_ONCE) break; if (!x.at) this.put(S, q, x); }
  }
  put(S, q, x) {
    x.at = Date.now(); x.straight = this.ways.on; S.flying++; this.ways.count(x.d.length);
    this.ways.post({ t: 'x', s: S.s, q, d: x.d }).catch(() => { x.at = 0; return wait(400); }).then(() => { S.flying--; if (this.S === S) this.flush(); });
  }
  again(ms) { const S = this.S; if (!S) return; for (const x of S.sent.values()) if (x.at && Date.now() - x.at > ms) x.at = 0; this.flush(); }
  beat() {
    if (this.S && this.isOpen) {
      this.again(RESEND_MS);
      if (Date.now() - (this.pinged || 0) > PING_MS) { this.pinged = Date.now(); this.had(); }
      if (Date.now() - this.heard > LOST_MS) this.lose();
    }
    // Nothing from the other end (not even part of something big on a slow line): the stream from the relay may be dead without having said so (wifi to mobile). A new one.
    const since = Math.max(this.heard, this.room.last || 0, this.fresh || 0, this.isOpen ? 0 : this.began || (this.began = Date.now()));
    if ((this.isOpen || !this.home) && this.room.up && Date.now() - since > STALE_MS && this.room.stop) { this.fresh = Date.now(); this.room.stop.abort(); }
    if (!this.home && !this.isOpen && this.room.up && (!this.trying || Date.now() - this.trying.at > 4000)) this.hello();
  }
  failCalls(msg) { for (const c of this.calls.values()) c.no(cut(msg)); this.calls.clear(); }
  // Tried again at once, not at its next turn. hard: what's open may be dead, and is cut; ask: only when it doesn't
  // answer, as calls under way would be lost with it.
  now(hard, ask) {
    this.trying = null;
    if (hard) this.ways.soon();
    const t = Date.now(), asks = hard && ask && this.isOpen && this.room.up;
    if (hard) clearTimeout(this.askT);
    this.room.soon(hard && !asks);
    if (asks) { this.had(); this.askT = setTimeout(() => { if (!this.ended && this.room.up && this.room.last < t) this.room.soon(true); }, 2500); }
    this.beat();
  }
  lose() { if (!this.isOpen) return; this.isOpen = false; this.S = null; this.ways.lost(); this.failCalls('The connection was lost.'); this.emit('lost'); }
  // This side goes for now: the other hears it, and doesn't wait for it to go quiet.
  goes() {
    const S = this.S;
    if (!S) return Promise.resolve();
    const said = this.room.post({ t: 'off', s: S.s, m: b64u(hmac(this.key, 'off', this.home ? 'home' : 'join', S.s)) }).catch(() => {});
    this.lose();
    return said;
  }
  // The home disconnects this device for good: its place on the relay goes too.
  end(owner) { this.ended = true; Link.all.delete(this); clearInterval(this.tick); clearTimeout(this.askT); this.ways.end(); this.failCalls('Disconnected.'); this.isOpen = false; this.S = null; const r = this.room; r.end(); if (owner) r.remove(owner); this.removeAllListeners(); }
}
Link.all = new Set(); // those of this Pylon
Link.asleep = false; // this Mac sleeps, or Pylon closes: nobody is let in, and none is greeted (src/comings.js)

// What pages and Pylon say to each other may hold bytes (a pasted picture): kept through JSON.
function pack(v) {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof ArrayBuffer) return { $bytes: Buffer.from(v).toString('base64'), as: 'ArrayBuffer' };
  if (ArrayBuffer.isView(v)) return { $bytes: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64'), as: 'Uint8Array' };
  if (v instanceof Date) return { $date: v.getTime() };
  if (Array.isArray(v)) return v.map(pack);
  if (v instanceof Map || v instanceof Set) return { $list: pack([...v]), as: v instanceof Map ? 'Map' : 'Set' };
  const o = {};
  for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') o[k] = pack(x);
  return o;
}
function unpack(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(unpack);
  if (typeof v.$bytes === 'string') { const b = Uint8Array.from(Buffer.from(v.$bytes, 'base64')); return v.as === 'ArrayBuffer' ? b.buffer : b; }
  if (typeof v.$date === 'number') return new Date(v.$date);
  if (v.$list) { const l = unpack(v.$list); return v.as === 'Map' ? new Map(l) : new Set(l); }
  const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = unpack(x);
  return o;
}

// A link's address without what's after its #, for what's written down (tabs, history).
// The same relay under the name it had until 2027: links, shares and phones from before still come by it.
const OLD_RELAY = 'https://relay.pylonapp.dev';
const linkBare = (url) => (parseConnect(url) || parseInvite(url) ? String(url).replace(/#.*$/, '') : url);

module.exports = { OLD_RELAY, linkBare, pack, unpack, Offer, join, LinkOffer, joinLink, makeLink, parseConnect, makeInvite, parseInvite, LINK_MS, Link, Room, seals: { b64u, un, rand, sha, derive, seal, open }, makeCode, cleanCode, isCode, deviceName };
