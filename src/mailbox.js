'use strict';
// What's written to a Mac that isn't there (asleep, closed, no network) waits for it, sealed, in a place of its own on the relay:
// so it's done once that Mac is back, also when whoever wrote it has closed their Pylon by then. Only messages and answers
// wait: a stop, a yes to something or a command is for now, and would be wrong later.
//
// The place is a log like a shared thing's (relay/server.js). Where it is, the word for writing there and its key all come from
// the key the two share (src/link.js); only the Mac it's for can empty it or take it away. The relay sees how much, never what.
//
// The one who wrote it keeps it too, until that Mac itself says it has it (visit.js, pump; phone/app.js): what's in the log is
// only a second way there. So nothing is lost when the log is, and each has its number (mid), so it's done once, whichever way
// it came first. Taken back: a word in the log after it. That Mac reads all of it before it does any, and says in the log how far it
// has read before the first: of that and a word to take one back, the one that stands first there holds, for both sides.
const { seals } = require('./link');
const { b64u, un, rand, sha, derive, seal, open } = seals;

// Kept within what one relay can hold for everybody, and what somebody back from a holiday still wants done.
const WAIT_MS = 7 * 86400000, MANY = 100, SIZE = 20 << 20;
const PART = 600 * 1024, HALF_MS = 86400000; // the relay takes 1 MB at a time; parts of one never finished stay this long
const AFTER_MS = 4000; // not connected this long: it goes there (a short gap needs no second way)
const FNS = { say: () => true, answer: (a) => ['answer', 'skip'].includes(a.choice) };

const number = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const join2 = (o, b) => { const j = Buffer.from(JSON.stringify(o)); return Buffer.concat([number(j.length), j, b || Buffer.alloc(0)]); };
const split2 = (b) => { const n = b.readUInt32BE(0); return [JSON.parse(b.subarray(4, 4 + n).toString('utf8')), b.subarray(4 + n)]; };

class Box {
  constructor(o) {
    const k = un(o.key), of = (what) => derive(k, 'pylon', what);
    this.o = o; this.word = b64u(of('mail write')); this.k = of('mail seal');
    this.at = `${String(o.relay).replace(/\/+$/, '')}/v1/s/${b64u(of('mail room'))}`;
  }
  async ask(method, what, body, headers) {
    const r = await fetch(this.at + what, { method, body, headers, signal: AbortSignal.timeout(60000) }), text = await r.text();
    if (!r.ok) throw Object.assign(new Error(`The relay answered ${r.status}.`), { code: r.status });
    return JSON.parse(text);
  }
  // Each with a key of its own, as two that write (the phone's page open twice) can't count together.
  shut(head, b) { const s = rand(16); return `${b64u(s)}.${seal(derive(this.k, s, 'mail'), 1, join2(head, b))}`; }
  read1(d) { const [s, x] = String(d).split('.'), b = open(derive(this.k, un(s), 'mail'), 1, x); try { return b && split2(b); } catch (e) { return null; } }
}

// How far that Mac has read the log, by this word of it (read: before it did them; done: they're cleared away).
const readTo = (h) => Number(h.read || h.done) || 0;

// The side that writes. None there (an older Pylon on that Mac): fails with code 410, and it waits here as before.
class MailOut extends Box {
  // m: { mid, fn, a (what fn is asked with), files: [{ f (its number in a), name, type, b }] }
  async put(m) {
    const files = m.files || [], all = join2({ at: Date.now(), fn: m.fn, a: m.a, files: files.map((x) => ({ f: x.f, name: x.name, type: x.type || '', n: x.b.length })) }, Buffer.concat(files.map((x) => x.b)));
    let seq = 0;
    for (let i = 0, n = Math.ceil(all.length / PART); i < n; i++) ({ seq } = await this.write({ mid: m.mid, i, n, at: Date.now() }, all.subarray(i * PART, (i + 1) * PART)));
    return seq; // (where it stands in the log)
  }
  // seq: where it stands (0: not known). → false: that Mac had read it before.
  async undo(mid, seq) {
    const u = (await this.write({ undo: mid })).seq;
    let at = seq || 0, read = 0;
    for (const x of await this.after(at)) {
      if (x.seq >= u) break;
      if (!seq && x.h.mid === mid) at = x.seq;
      read = Math.max(read, x.read);
    }
    return !at || read < at;
  }
  async after(seq) { return (await this.ask('GET', `/m?after=${seq}`)).log.map(({ seq: n, d }) => { const h = (this.read1(d) || [{}])[0]; return { seq: n, h, read: readTo(h) }; }); }
  // That Mac disconnected this device while it was away (MailIn.bye).
  async over() { return (await this.ask('GET', '/m')).log.some((x) => { const y = this.read1(x.d); return !!y && !!y[0].bye; }); }
  // This device disconnects itself, and that Mac isn't there to hear it.
  off() { return this.write({ off: 1 }); }
  // Which phones this Mac has, for a Pylon in the cloud (phone-pylons.js). n: the newest holds.
  phones(of, n) { return this.write({ phones: of, n }); }
  write(head, b) { return this.ask('POST', '/m', this.shut(head, b), { 'x-write': this.word }); }
}
// Whether one more fits beside those that wait there already. l: [{ size, at (when it was put) }]
const fits = (l, size) => { const w = l.filter((x) => Date.now() - x.at < WAIT_MS); return w.length < MANY && w.reduce((n, x) => n + x.size, size) <= SIZE; };

// Waited there as long as it may: it isn't done any more (m: one that waits, as Waiting marks it).
const old = (m) => m.box === 'in' && Date.now() - m.boxAt > WAIT_MS;

// What someone wrote here to a Mac that isn't there, put on the relay too, one after another in the order written. o: {
//   dev (key, room, relay), up() (that Mac is there), all() → those that wait ({ id or mid, box: '' | 'in' | 'full' (it stays here
//   only, till both are on) | 'there' (that Mac has read it), boxSize, boxAt, boxSeq }), size(m), pack(m) → { fn, a, files }, mark(m, what's new of it), room() }
const numOf = (m) => m.mid || m.id;
class Waiting {
  constructor(o) { this.o = o; this.mail = new MailOut(o.dev); this.from = Date.now(); this.none = false; this.at = ''; this.put = new Set(); this.backs = new Set(); } // put: those that may be there; backs: taken back
  later(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.go(), ms); if (this.timer.unref) this.timer.unref(); }
  soon() { if (!this.over && !this.o.up()) this.later(Math.max(0, this.from + AFTER_MS - Date.now())); }
  lost() { this.from = Date.now(); this.soon(); }
  open() { this.none = false; clearTimeout(this.timer); }
  async go() {
    if (this.busy || this.none || this.over || this.o.up()) return;
    this.busy = true; clearTimeout(this.timer);
    const all = () => this.o.all();
    try {
      // That Mac may have been there while this side wasn't. (Before any is put: what it says stands after the last of them.)
      const last = Math.max(0, ...all().filter((m) => m.box === 'in').map((m) => m.boxSeq || 0));
      if (last) { const read = Math.max(0, ...(await this.mail.after(last)).map((x) => x.read)); for (const m of all()) if (m.box === 'in' && m.boxSeq <= read) this.o.mark(m, { box: 'there' }); }
      const line = this.o.room(); // (this side without the internet doesn't know how that Mac is)
      if (line && line.up) for (const m of all()) if (old(m)) this.o.mark(m, { why: 'days' });
      for (let m; !this.over && !this.o.up() && (m = all().find((x) => x.box !== 'in' && x.box !== 'there' && !this.backs.has(numOf(x))));) {
        const size = this.o.size(m), k = numOf(m), has = () => !this.backs.has(k) && all().some((x) => numOf(x) === k);
        // In the order written: past one that doesn't fit, none goes. It goes when both are there, as all did before.
        if (!fits(all().filter((x) => x.box === 'in').map((x) => ({ size: x.boxSize, at: x.boxAt })), size)) { if (m.box !== 'full') this.o.mark(m, { box: 'full' }); break; }
        this.at = k; this.putting = null;
        const x = await this.o.pack(m);
        if (!has()) continue; // (taken back meanwhile)
        this.put.add(k);
        this.putting = this.mail.put(Object.assign({ mid: k }, x));
        const boxSeq = await this.putting;
        if (all().some((y) => numOf(y) === k)) this.o.mark(m, { box: 'in', boxSize: size, boxAt: Date.now(), boxSeq });
        const r = this.o.room();
        if (r) r.post({ t: 'mail' }).catch(() => {}); // (it may be there after all)
      }
      // Some may get too old while it's away; one that didn't fit may fit then.
      if (!this.over && !this.o.up() && all().length) this.later(3600000);
    } catch (e) { if (e.code === 410) this.none = true; else if (!this.over) this.later(15000); } finally { this.busy = false; this.at = ''; this.putting = null; }
  }
  // Taken back there first, or that Mac would still find it.
  async undo(m) {
    const k = numOf(m), there = () => new Error('It can’t be taken back: that Mac has it already.');
    if (m.box === 'there') throw there();
    this.backs.add(k);
    if (m.box !== 'in' && !this.put.has(k)) return;
    try {
      const seq = (this.at === k && await Promise.resolve(this.putting).catch(() => 0)) || m.boxSeq;
      if (!old(m) && !await this.mail.undo(k, seq).catch(() => { throw new Error('It can’t be taken back now: Pylon can’t reach the internet.'); })) { this.o.mark(m, { box: 'there' }); throw there(); }
    } catch (e) { this.backs.delete(k); throw e; }
  }
  end() { this.over = true; clearTimeout(this.timer); }
}

// The Mac it's for. o: { key, relay, owner, mids: { its number: when } (what came this way, kept by whoever keeps the device), save(), does(m), off() (it disconnected itself), phones({ of, n }) (which that Mac has) }
class MailIn extends Box {
  constructor(o) { super(o); this.ready = new Promise((r) => { this.isReady = r; }); this.own = b64u(derive(Buffer.from(String(o.owner)), 'pylon', 'mail owner')); }
  // (ready: read once, or over.)
  // All that's there, done in the order written. Asked while it reads: read again after.
  read() {
    if (this.now) { this.again = true; return this.now; }
    this.now = (async () => { do { this.again = false; await this.once(); } while (this.again && !this.over); this.isReady(); })().catch((e) => { if (!this.over) console.error('What waited:', e.message); }).finally(() => { this.now = null; });
    return this.now;
  }
  async once() {
    let log;
    try { log = (await this.ask('GET', '/m')).log; } catch (e) { if (e.code !== 410 || this.over) throw e; await this.make(); return; }
    const all = new Map(), undone = new Set(), t = Date.now(), { mids } = this.o, half = [], last = log.length ? log[log.length - 1].seq : 0;
    let gone = false, phones = null, any = false, size = 0, many = 0, read = 0;
    // (One it had read by then isn't taken back any more, and whoever wrote it knows.)
    const undo = (id) => { const m = all.get(id); if (!m || !m.seqs.length || m.seqs[m.seqs.length - 1] > read) undone.add(id); };
    for (const { seq, d } of log) {
      const x = this.read1(d), h = x && x[0];
      if (!h || readTo(h)) { if (h) read = Math.max(read, readTo(h)); else any = true; continue; }
      any = true;
      if (h.undo) { undo(String(h.undo)); continue; }
      if (h.off) { gone = true; continue; }
      if (Array.isArray(h.phones)) { if (!phones || h.n > phones.n) phones = { of: h.phones, n: h.n }; continue; }
      const mid = String(h.mid || ''), m = all.get(mid) || { n: h.n, at: 0, seqs: [], parts: new Map() };
      if (!mid || !(h.i >= 0 && h.i < h.n && h.n === m.n)) continue;
      m.parts.set(h.i, x[1]); m.seqs.push(seq); m.at = Number(h.at) || 0; all.set(mid, m);
    }
    for (const k of Object.keys(mids)) if (t - mids[k] > WAIT_MS * 2) delete mids[k];
    if ([...all].some(([mid, m]) => !undone.has(mid) && !mids[mid] && m.parts.size === m.n)) {
      const { seq } = await this.ask('POST', '/m', this.shut({ read: last }), { 'x-write': this.word });
      for (const x of (await this.ask('GET', `/m?after=${last}`)).log) { const h = x.seq < seq && (this.read1(x.d) || [{}])[0]; if (h && h.undo) undo(String(h.undo)); }
    }
    for (const [mid, m] of all) {
      if (this.over) return;
      if (undone.has(mid) || mids[mid]) continue;
      if (m.parts.size < m.n) { if (t - m.at < HALF_MS) half.push(...m.seqs); continue; }
      try {
        const [h, b] = split2(Buffer.concat([...Array(m.n).keys()].map((i) => m.parts.get(i))));
        size += b.length;
        // (Past what may wait, it isn't done from here: whoever wrote it still has it.)
        if (t - h.at > WAIT_MS || size > SIZE * 1.1 || ++many > MANY || !Object.hasOwn(FNS, h.fn) || !FNS[h.fn](h.a || {})) continue;
        let from = 0;
        await this.o.does({ mid, fn: h.fn, a: h.a, files: (h.files || []).map((x) => ({ f: x.f, name: x.name, type: x.type, b: b.subarray(from, from += x.n) })) });
        mids[mid] = t; this.o.save();
      } catch (e) { console.error('What waited:', e.message); } // (the one who wrote it asks again when they're both here, and hears why)
    }
    if (phones && this.o.phones && !this.over) { try { this.o.phones(phones); } catch (e) { console.error('What waited:', e.message); } }
    if (gone && this.o.off && !this.over) { this.o.off(); return; } // (what it wrote before that is done)
    if (any && !this.over) await this.ask('PUT', '/keep', JSON.stringify({ to: last, keep: half, add: this.shut({ done: last }) }), { 'x-owner': this.own });
  }
  async make() {
    const h = (s) => sha(s).toString('hex');
    await this.ask('PUT', '', JSON.stringify({ write: h(this.word), owner: h(this.own) })).catch((e) => { if (e.code !== 409) throw e; });
  }
  // Disconnected while that device is away: it finds this, and forgets what it kept.
  async bye() { this.over = true; this.isReady(); await this.ask('PUT', '/keep', JSON.stringify({ to: Number.MAX_SAFE_INTEGER, keep: [], add: this.shut({ bye: 1 }) }), { 'x-owner': this.own }); }
  end(gone) { this.over = true; this.isReady(); if (gone) this.ask('DELETE', '', undefined, { 'x-owner': this.own }).catch(() => {}); }
}

// A device's place for what waits, beside its link l (src/guests.js, src/phone.js): what's in it is asked of this Pylon as if it
// came over the link, with the same checks. d: the device, as it's kept.
// more: { off(), phones(a) }, as MailIn's
function mailIn(d, l, save, more) {
  if (!d.mids) d.mids = {};
  const box = new MailIn({ key: d.key, relay: d.relay, owner: d.owner, mids: d.mids, save, ...more, does: async (m) => {
    for (const x of m.files) await l.fns.get('file')({ f: x.f, name: x.name, type: x.type, first: true, last: true, d: x.b.toString('base64') });
    const r = await l.fns.get(m.fn)(Object.assign({}, m.a, { mid: m.mid }));
    if (r && r.files) throw new Error('Its files didn’t arrive.');
  } });
  // One that waited too long is only sent if it was done in time: the one who wrote it asks.
  l.handle('had', (a) => { const mid = String((a && a.mid) || ''); return !!mid && ((d.said || []).includes(mid) || !!d.mids[mid]); });
  l.room.on('up', () => box.read());
  l.room.on('note', (m) => { if (m.t === 'mail') box.read(); }); // (just put there, by one who found no connection)
  return box;
}
// The same message, come both ways at once: one does it, and both hear how it went.
function single(fn) {
  const now = new Map();
  return (a) => {
    const k = String((a && a.mid) || '');
    if (!k) return fn(a);
    if (!now.has(k)) now.set(k, Promise.resolve().then(() => fn(a)).finally(() => now.delete(k)));
    return now.get(k);
  };
}
module.exports = { MailOut, MailIn, Waiting, mailIn, single, fits, old, AFTER_MS, WAIT_MS, MANY, SIZE };
