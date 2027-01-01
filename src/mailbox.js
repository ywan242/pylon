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
// it came first. Taken back: a word in the log after it. That Mac reads all of it before it does any.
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

// The side that writes. None there (an older Pylon on that Mac): fails with code 410, and it waits here as before.
class MailOut extends Box {
  // m: { mid, fn, a (what fn is asked with), files: [{ f (its number in a), name, type, b }] }
  async put(m) {
    const files = m.files || [], all = join2({ at: Date.now(), fn: m.fn, a: m.a, files: files.map((x) => ({ f: x.f, name: x.name, type: x.type || '', n: x.b.length })) }, Buffer.concat(files.map((x) => x.b)));
    for (let i = 0, n = Math.ceil(all.length / PART); i < n; i++) await this.write({ mid: m.mid, i, n, at: Date.now() }, all.subarray(i * PART, (i + 1) * PART));
  }
  undo(mid) { return this.write({ undo: mid }); }
  // That Mac disconnected this device while it was away (MailIn.bye).
  async over() { return (await this.ask('GET', '/m')).log.some((x) => { const y = this.read1(x.d); return !!y && !!y[0].bye; }); }
  write(head, b) { return this.ask('POST', '/m', this.shut(head, b), { 'x-write': this.word }); }
}
// Whether one more fits beside those that wait there already. l: [{ size, at (when it was put) }]
const fits = (l, size) => { const w = l.filter((x) => Date.now() - x.at < WAIT_MS); return w.length < MANY && w.reduce((n, x) => n + x.size, size) <= SIZE; };

// Waited there as long as it may: it isn't done any more (m: one that waits, as Waiting marks it).
const old = (m) => m.box === 'in' && Date.now() - m.boxAt > WAIT_MS;

// What someone wrote here to a Mac that isn't there, put on the relay too, one after another in the order written. o: {
//   dev (key, room, relay), up() (that Mac is there), all() → those that wait ({ id or mid, box: '' | 'in' | 'full' (it stays here
//   only, till both are on), boxSize, boxAt }), size(m), pack(m) → { fn, a, files }, mark(m, what's new of it), room() }
const numOf = (m) => m.mid || m.id;
class Waiting {
  constructor(o) { this.o = o; this.mail = new MailOut(o.dev); this.from = Date.now(); this.none = false; this.at = ''; }
  later(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.go(), ms); if (this.timer.unref) this.timer.unref(); }
  soon() { if (!this.over && !this.o.up()) this.later(Math.max(0, this.from + AFTER_MS - Date.now())); }
  lost() { this.from = Date.now(); this.soon(); }
  open() { this.none = false; clearTimeout(this.timer); }
  async go() {
    if (this.busy || this.none || this.over || this.o.up()) return;
    this.busy = true; clearTimeout(this.timer);
    const all = () => this.o.all();
    try {
      const line = this.o.room(); // (this side without the internet doesn't know how that Mac is)
      if (line && line.up) for (const m of all()) if (old(m)) this.o.mark(m, { why: 'days' });
      for (let m; !this.over && !this.o.up() && (m = all().find((x) => x.box !== 'in'));) {
        const size = this.o.size(m), has = () => all().some((x) => numOf(x) === numOf(m));
        // In the order written: past one that doesn't fit, none goes. It goes when both are there, as all did before.
        if (!fits(all().filter((x) => x.box === 'in').map((x) => ({ size: x.boxSize, at: x.boxAt })), size)) { if (m.box !== 'full') this.o.mark(m, { box: 'full' }); break; }
        this.at = numOf(m);
        const x = await this.o.pack(m);
        if (!has()) continue; // (taken back meanwhile)
        this.putting = this.mail.put(Object.assign({ mid: this.at }, x));
        await this.putting;
        if (has()) this.o.mark(m, { box: 'in', boxSize: size, boxAt: Date.now() });
        const r = this.o.room();
        if (r) r.post({ t: 'mail' }).catch(() => {}); // (it may be there after all)
      }
      // Some may get too old while it's away; one that didn't fit may fit then.
      if (!this.over && !this.o.up() && all().length) this.later(3600000);
    } catch (e) { if (e.code === 410) this.none = true; else if (!this.over) this.later(15000); } finally { this.busy = false; this.at = ''; this.putting = null; }
  }
  // Taken back there first, or that Mac would still find it.
  async undo(m) {
    if (m.box !== 'in' && this.at !== numOf(m)) return;
    await Promise.resolve(this.putting).catch(() => {});
    if (!old(m)) await this.mail.undo(numOf(m)).catch(() => { throw new Error('It can’t be taken back now: Pylon can’t reach the internet.'); });
  }
  end() { this.over = true; clearTimeout(this.timer); }
}

// The Mac it's for. o: { key, relay, owner, mids: { its number: when } (what came this way, kept by whoever keeps the device), save(), does(m) }
class MailIn extends Box {
  constructor(o) { super(o); this.own = b64u(derive(Buffer.from(String(o.owner)), 'pylon', 'mail owner')); }
  // All that's there, done in the order written. Asked while it reads: read again after.
  read() {
    if (this.now) { this.again = true; return this.now; }
    this.now = (async () => { do { this.again = false; await this.once(); } while (this.again && !this.over); })().catch((e) => { if (!this.over) console.error('What waited:', e.message); }).finally(() => { this.now = null; });
    return this.now;
  }
  async once() {
    let log;
    try { log = (await this.ask('GET', '/m')).log; } catch (e) { if (e.code !== 410 || this.over) throw e; await this.make(); return; }
    const all = new Map(), undone = new Set(), t = Date.now(), last = log.length ? log[log.length - 1].seq : 0;
    let any = false, size = 0, many = 0;
    for (const { seq, d } of log) {
      const x = this.read1(d), h = x && x[0];
      if (!h || h.done) { if (!h) any = true; continue; }
      any = true;
      if (h.undo) { undone.add(String(h.undo)); continue; }
      const mid = String(h.mid || ''), m = all.get(mid) || { n: h.n, at: 0, seqs: [], parts: new Map() };
      if (!mid || !(h.i >= 0 && h.i < h.n && h.n === m.n)) continue;
      m.parts.set(h.i, x[1]); m.seqs.push(seq); m.at = Number(h.at) || 0; all.set(mid, m);
    }
    const { mids } = this.o, half = [];
    for (const k of Object.keys(mids)) if (t - mids[k] > WAIT_MS * 2) delete mids[k];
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
    if (any && !this.over) await this.ask('PUT', '/keep', JSON.stringify({ to: last, keep: half, add: this.shut({ done: last }) }), { 'x-owner': this.own });
  }
  async make() {
    const h = (s) => sha(s).toString('hex');
    await this.ask('PUT', '', JSON.stringify({ write: h(this.word), owner: h(this.own) })).catch((e) => { if (e.code !== 409) throw e; });
  }
  // Disconnected while that device is away: it finds this, and forgets what it kept.
  async bye() { this.over = true; await this.ask('PUT', '/keep', JSON.stringify({ to: Number.MAX_SAFE_INTEGER, keep: [], add: this.shut({ bye: 1 }) }), { 'x-owner': this.own }); }
  end(gone) { this.over = true; if (gone) this.ask('DELETE', '', undefined, { 'x-owner': this.own }).catch(() => {}); }
}

// A device's place for what waits, beside its link l (src/guests.js, src/phone.js): what's in it is asked of this Pylon as if it
// came over the link, with the same checks. d: the device, as it's kept.
function mailIn(d, l, save) {
  if (!d.mids) d.mids = {};
  const box = new MailIn({ key: d.key, relay: d.relay, owner: d.owner, mids: d.mids, save, does: async (m) => {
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
