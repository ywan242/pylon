'use strict';
// One phone, several Pylons (docs/PHONE-PYLONS.md): a phone that's connected with this Mac gets the user's Pylon in the cloud from it, by
// itself. Both sides are here. The Mac's: which there are, and a link for one, which it asks of that Pylon and only passes on. The
// cloud Pylon's: it lets that phone in, and lets go of those the Mac no longer has. The phone's own side is phone/pylons.js.
const crypto = require('crypto');
const { LinkOffer, Room } = require('./link');
const { MailOut } = require('./mailbox');

const LINK_MS = 2 * 60000, MINUTE = 60000, AGAIN = 3600000, SOON = 5 * MINUTE;
const MANY = 10, OFTEN = 5; // phones let in for one Mac; links in a minute
const ID = /^[0-9a-f]{12}$/, ROOM = /^[\w-]{16,64}$/;
const long = (s, n) => typeof s === 'string' && /^[\w-]+$/.test(s) && Buffer.from(s, 'base64url').length === n;
const pushOf = (k) => (k && long(k.pub, 65) && long(k.priv, 32) ? { pub: k.pub, priv: k.priv } : null);
const host = (u) => { try { return new URL(u).origin; } catch (e) { return ''; } };

class PhonePylons {
  // D: devices.js's. o: { relay(), may: this Pylon runs in the cloud, so a Mac may bring its phones, pushKeys(), again: ms (tests) }
  constructor(D, o) { this.D = D; this.o = o; this.made = new Map(); this.offers = new Set(); this.timer = null; }

  /* ---------- On the Mac ---------- */
  // cloud: the thing it is at Pylon's cloud. Connected with anew it has another number here, and is the same one on the phone.
  list() { return this.D.data.homes.filter((h) => h.cloud).map((h) => ({ id: h.id, name: h.name, cloud: h.cloud })); }
  // gone: those the user removed, or that are away till they're brought back. (One this Mac only lost is in neither: the phone keeps it.)
  said() { return { list: this.list(), gone: this.D.data.away.map((h) => h.id) }; }
  // Each word about its phones is numbered, over a restored backup of this Mac too: one that waited on the relay is no news after a later one.
  next(h) { h.phonesN = Math.max(Date.now(), (h.phonesN || 0) + 1); this.D.save(); return h.phonesN; }
  // Who this Mac is to those Pylons, over connecting with one anew: so the phones it brought before are still its own there.
  me() { if (!this.D.data.me) { this.D.data.me = crypto.randomBytes(16).toString('hex'); this.D.save(); } return this.D.data.me; }
  ours() { return this.D.data.devices.filter((d) => d.kind === 'phone').map((d) => d.id); }
  // A Pylon in the cloud was connected with, or is back: it may have this Mac's phones from before.
  came(h) { if (!h.cloud) return; if (this.D.data.me) h.phones = true; if (h.phones) { this.D.save(); this.say(); } }
  // For a phone (d) that asks. have: the place of the connection it has with that one, where nobody answers it.
  // → { link } or { known: true } or { fault: 'gone' | 'away' (it can't be asked now) | 'old' (its Pylon) | 'off' (the user disconnected the phone there) | 'many' | 'relay' }
  async join(d, { id, room } = {}) {
    const h = this.D.data.homes.find((x) => x.id === id && x.cloud);
    if (!h) return { fault: 'gone' };
    const was = h.phones;
    h.phones = true; // (from now on it's told which there are)
    let r;
    try { r = (await this.D.ask(h.id, 'phone-let', { of: d.id, n: this.next(h), mac: this.me(), are: this.ours(), name: d.name, push: this.o.pushKeys(), ...(ROOM.test(room || '') && { room }) }, 12)).got; } catch (e) { const old = /too old/.test(e.message); if (old && !was) { h.phones = false; this.D.save(); } return { fault: old ? 'old' : 'away' }; }
    // (Disconnected meanwhile: it gets nothing.)
    if (!this.D.device(d.id)) return { fault: 'gone' };
    if (!r || r.known || r.fault) return r && r.known ? { known: true } : { fault: String((r && r.fault) || 'away') };
    const L = r.link || {};
    if (!ROOM.test(L.room || '') || !long(L.secret, 32)) return { fault: 'away' };
    if (host(L.relay) !== host(d.relay)) return { fault: 'relay' }; // (a phone's page may only ask the relay it came from)
    return { link: { relay: L.relay, room: L.room, secret: L.secret, until: Number(L.until) || 0, name: h.name } };
  }
  // A phone was disconnected here: it's still let in there until that Pylon has said it has the list without it (out, for Settings).
  lost(d) {
    const l = this.D.data.homes.concat(this.D.data.away).filter((h) => h.phones);
    for (const h of l) h.phonesOut = (h.phonesOut || []).filter((x) => x.of !== d.id).concat({ of: d.id, name: d.name });
    if (l.length) { this.D.save(); this.say(); }
  }
  // Says to each that took a phone of this Mac's which there are. All of them, so nothing has to be remembered of one that couldn't be reached.
  say() {
    if (this.saying) { this.more = true; return this.saying; }
    this.saying = this.sayNow().catch((e) => console.error('Phones there:', e.message)).then(() => { this.saying = null; if (this.more) { this.more = false; return this.say(); } return undefined; });
    return this.saying;
  }
  async sayNow() {
    clearTimeout(this.timer);
    if (this.D.shut) return; // (this Mac can't read its own list, so it knows nothing)
    const l = this.D.data.homes.filter((h) => h.cloud && h.phones);
    await Promise.all(l.map((h) => this.sayTo(h)));
    if (!l.length) return;
    this.timer = setTimeout(() => this.say(), this.o.again || (l.some((h) => (h.phonesOut || []).length) ? SOON : AGAIN));
    if (this.timer.unref) this.timer.unref();
  }
  async sayTo(h) {
    const of = this.ours(), out = (h.phonesOut || []).slice(), n = this.next(h);
    // Somebody was taken out: it waits on the relay for that Pylon too, which reads it before it lets anyone in, this Mac there or not.
    if (out.length) await new MailOut(h).phones(of, n).catch(() => {});
    let r;
    try { r = (await this.D.ask(h.id, 'phones-are', { of, n, mac: this.me() }, 12)).got; } catch (e) { return; } // (away: said again, and when it's next reached)
    if (r !== true) { this.more = true; return; } // (something newer got there first: said once more, with a number of its own)
    if (!out.length) return;
    h.phonesOut = (h.phonesOut || []).filter((x) => !out.some((y) => y.of === x.of));
    this.D.save(); this.D.o.changed();
  }
  // Something changed here: the phones that know of several hear which there are now.
  tell() {
    const s = JSON.stringify(this.said());
    for (const p of this.D.phones.open()) if (p.pylons !== undefined && p.pylons !== s) { p.pylons = s; p.link.event('pylons', this.said()); }
  }

  /* ---------- On the Pylon in the cloud ---------- */
  by(d) { return this.D.data.devices.filter((x) => x.kind === 'phone' && x.by === d.id); }
  isOff(d, of) { return (this.D.data.phonesOff || []).some((x) => x.by === d.id && x.of === of); }
  only(d, what) { if (!this.o.may || d.kind === 'phone') throw new Error(`Unknown: ${what}`); } // (as an older Pylon says it)
  // The entries a Mac has here from before, by the places it says it met this Pylon at (devices.js, left): only the two knew those.
  // One heard from after it was given up is another Mac's: a copy has the same connection, and so the same place.
  before(r) { const was = this.o.may && r.kind === 'mac' && Array.isArray(r.was) ? r.was : []; return was.length ? this.D.data.devices.filter((x) => x.kind !== 'phone' && x.room !== r.room && was.some((y) => y.room === x.room && !(this.heardOf(x) > Date.now() - y.ago + 1000))) : []; }
  heardOf(x) { const s = this.D.home.seats.get(x.id); return (s && s.link.heard) || 0; }
  // d takes the place of those: their phones are its own, and so are their keys to the backups (ids), until it's disconnected itself.
  follow(d, old) {
    const ids = old.map((x) => x.id), { data } = this.D;
    for (const x of data.devices.concat(data.phonesOff || [])) if (ids.includes(x.by)) x.by = d.id;
    d.before = [...new Set(old.flatMap((x) => [x.id, ...(x.before || [])]))].slice(0, 20);
  }
  // The phones this Mac brought when it was connected here before are its own again. mac: who it is (me, above).
  adopt(d, mac) {
    if (!/^[0-9a-f]{32}$/.test(mac || '')) return;
    d.mac = mac;
    // (Its entry from before may still be here: a Mac that disconnects doesn't always get to say so. One that was heard from since this
    // one came is a Mac of its own: a copy of it, which says the same of who it is, doesn't get its phones.)
    d.phonesAt = Date.now();
    const heard = (o) => { const x = this.D.home.seats.get(o.id); return Math.max(o.phonesAt || 0, (x && x.link.heard) || 0); };
    const gone = (by) => { const o = by !== d.id && this.D.device(by); return by !== d.id && (!o || (o.mac === mac && o.added <= d.added && heard(o) <= d.added)); };
    for (const x of this.D.data.devices) if (x.kind === 'phone' && x.by && (x.mac === mac ? gone(x.by) : x.by === d.id)) { x.by = d.id; x.mac = mac; }
    for (const x of this.D.data.phonesOff || []) if (x.mac === mac && gone(x.by)) x.by = d.id;
  }
  // d: the Mac that asks. a: { are: all its phones, mac: who it is, of: the phone's number there, n, name, push: that Mac's key for notifications, room }
  async let(d, a) {
    this.only(d, 'phone-let');
    const of = String(a.of || ''), n = Number(a.n) || 0, { data } = this.D, had = () => this.by(d).find((x) => x.of === of);
    if (!ID.test(of)) throw new Error('Not a phone.');
    if (n <= (d.phonesN || 0)) return { fault: 'away' }; // (said before something newer: it asks again)
    d.phonesN = n; this.adopt(d, a.mac);
    if (Array.isArray(a.are)) this.only_(d, a.are); // (the newest word always says which there are: an older one still on its way is no news then)
    this.D.save();
    if (this.isOff(d, of)) return { fault: 'off' };
    const now = had();
    // (Its key for notifications again: that Mac may have another by now.)
    if (now && a.room && now.room === a.room) { now.pushKeys = pushOf(a.push); this.D.save(); return { known: true }; }
    const t = Date.now(), made = (this.made.get(d.id) || []).filter((x) => t - x < MINUTE);
    if (made.length >= OFTEN || (!now && this.by(d).length >= MANY)) return { fault: 'many' };
    this.made.set(d.id, made.concat(t));
    for (const x of [...this.offers]) if (x.by === d.id && x.of === of) this.shut(x); // (one link for each)
    // While the link is made or waits, that Mac or the phone may be disconnected: then it's over (shut), and nobody gets in with it.
    const o = { by: d.id, of, off: false, w: null };
    this.offers.add(o);
    const L = await LinkOffer.make(this.o.relay()).catch((e) => { this.offers.delete(o); throw e; });
    L.until = Date.now() + LINK_MS;
    const w = o.w = new LinkOffer({ link: L, name: this.D.name(), done: (r) => {
      if (o.off || !this.D.device(d.id) || this.isOff(d, of)) { w.end('cancelled'); new Room(r.relay, r.room).remove(r.owner); throw new Error('No longer let in.'); }
      this.offers.delete(o);
      // The same phone again takes the old one's place, and its name. Also one that another Mac of theirs had brought: it's this one's now.
      for (const x of data.devices.filter((y) => y.kind === 'phone' && y.by && ((y.by === d.id && y.of === of) || (a.room && y.room === a.room)))) this.D.disconnect(x.id, true);
      this.D.added(Object.assign({}, r, { kind: 'phone', by: d.id, of, mac: d.mac, pushKeys: pushOf(a.push) })); this.D.o.changed();
    } });
    w.once('end', () => this.offers.delete(o));
    w.start();
    if (o.off) { w.end('cancelled'); return { fault: 'gone' }; }
    return { link: { relay: L.relay, room: L.room, secret: L.secret, until: L.until } };
  }
  shut(o) { o.off = true; this.offers.delete(o); if (o.w) o.w.end('cancelled'); }
  // Which phones that Mac has: the others it brought are out. Nobody else's are touched. It comes from that Mac itself, or waited on the relay.
  are(d, a) {
    this.only(d, 'phones-are');
    if (!Array.isArray(a.of)) throw new Error('Say which.');
    const n = Number(a.n) || 0;
    if (n <= (d.phonesN || 0)) return 'older'; // (than what it said since)
    d.phonesN = n; this.adopt(d, a.mac); this.only_(d, a.of);
    this.D.save();
    return true;
  }
  only_(d, l) {
    const of = new Set(l.map(String)), { data } = this.D;
    for (const x of [...this.offers]) if (x.by === d.id && !of.has(x.of)) this.shut(x);
    for (const x of this.by(d)) if (!of.has(x.of)) this.D.disconnect(x.id, true);
    data.phonesOff = (data.phonesOff || []).filter((x) => (x.by === d.id ? of.has(x.of) : x.mac || this.D.device(x.by)));
  }
  // The user disconnected one here: the Mac that brought it can't bring it again. (Connected anew with that Mac, it's another.)
  off(x) {
    for (const o of [...this.offers]) if (o.by === x.id || (o.by === x.by && o.of === x.of)) this.shut(o);
    if (x.by) this.D.data.phonesOff = (this.D.data.phonesOff || []).concat({ by: x.by, of: x.of, ...(x.mac && { mac: x.mac }) }).slice(-100);
  }
  // A start: the phones a Mac brought wait until what that Mac left on the relay is read, as it may have taken one out. → a promise, or null: no need
  first(d) { const m = d.by && this.D.device(d.by), s = m && this.D.home.seats.get(m.id); return s && s.box ? s.box.ready : null; }
}
module.exports = { PhonePylons };
