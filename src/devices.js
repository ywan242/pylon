'use strict';
// This Pylon's devices: the Macs that may use it (home.js), the phones (phone.js), and the other Macs' Pylons it opens
// (there.js). Kept in devices.json, sealed as the vault is: it holds each connection's key.
const { Menu, Notification, net, powerMonitor, powerSaveBlocker, nativeTheme } = require('electron');
const { notify } = require('./notify');
const { EventEmitter } = require('events');
const crypto = require('crypto');
const fs = require('fs');
const KEEP = require('./keep');
const { Offer, join, LinkOffer, joinLink, makeLink, parseConnect, Link } = require('./link');
const { deviceName } = require('./own-name');
const { Home } = require('./home');
const { There } = require('./there');
const { Waits } = require('./waits');
const { Asks } = require('./needs-there');
const { menuRows } = require('./devices-menu');
const { Phones } = require('./phone');
const { newKeys } = require('./push');
const { PhonePylons } = require('./phone-pylons');
const { HERE, server } = require('./where');
const qrcode = require('./qrcode'); // qrcode-generator by Kazuhiko Arase (MIT)

const PHONE_MS = 10 * 60000; // how long a QR code works

// o: { file, safe (seals: safeStorage, or a test copy's own), relay(), settings, home: Home's options, there: There's, phone: Phones', win(), changed() }
class Devices extends EventEmitter {
  constructor(o) {
    super();
    this.o = o;
    this.there = null;
    this.offer = null; this.joining = null;
    this.waiting = null; // the link that waits to be opened (kept as data.link), as it listens
    this.asked = new Map(); // links asked about here, not used yet: id → link
    const pushKeys = () => { if (!this.data.push) { this.data.push = newKeys(); this.save(); } return this.data.push; };
    this.pylons = new PhonePylons(this, { relay: o.relay, may: !!o.cloud, pushKeys }); // the user's Pylon in the cloud, on their phone too
    this.home = new Home(Object.assign({ writes: (d, l) => this.phones.writes(d, l), phoneLet: (d, a) => this.pylons.let(d, a), phonesAre: (d, a) => this.pylons.are(d, a) }, o.home));
    this.waits = new Map(); // what's written here to another Mac that's off, by that Mac (waits.js)
    this.needed = new Map(); // how many things wait for the user on another Mac's Pylon, where there are any, by that Mac
    this.counts = new Map(); // who asks for that number, for one that isn't shown (needs-there.js)
    this.home.on('change', (seat) => { const d = seat && this.device(seat.id); if (d) { d.last = Date.now(); this.save(); } this.awake(); o.changed(); });
    this.home.on('menu', (p) => this.emit('menu', p));
    this.phones = new Phones(Object.assign({ keep: () => this.save(), out: (d) => this.disconnect(d.id), pushKeys, pylons: () => this.pylons.said(), pylonJoin: (d, a) => this.pylons.join(d, a), phonesAre: (d, a) => this.pylons.are(d, a) }, o.phone));
    this.phones.on('change', (p) => { if (p && p.on) { p.d.last = Date.now(); this.save(); } o.changed(); });
    this.data = { devices: [], homes: [], away: [], left: [], shown: '', link: null, notice: '' };
    try { if (fs.existsSync(o.file)) this.data = Object.assign(this.data, JSON.parse(o.safe.decryptString(Buffer.from(fs.readFileSync(o.file, 'utf8'), 'base64')))); } catch (e) { console.error('Devices:', e.message); this.shut = true; }
    for (const ev of ['on-ac', 'on-battery']) powerMonitor.on(ev, () => this.awake());
    powerMonitor.on('resume', () => { for (const c of this.counts.values()) c.woke(); });
  }
  start() {
    for (const d of this.data.devices.filter((x) => !x.by)) this.on_(d).add(d);
    for (const d of this.data.devices.filter((x) => x.by)) { // (brought by a Mac: phone-pylons.js, first)
      const f = this.pylons.first(d), add = () => { if (this.device(d.id) === d) this.phones.add(d); };
      if (f) f.then(add); else add();
    }
    if (this.data.link) this.linkWait();
    for (const h of this.data.homes) this.waitsOf(h);
    this.awake(); this.pylons.say();
    if (!this.o.shut()) this.reopen();
    this.watches = true; this.watch();
  }
  // Where a device is kept: a phone isn't given a screen here, as a Mac is.
  on_(d) { return d.kind === 'phone' ? this.phones : this.home; }
  waitsOf(h) {
    if (!this.waits.has(h.id)) {
      const w = new Waits(h, { dir: this.o.waitsDir, save: () => this.save(), put: this.o.there.files.put, outside: this.o.outside });
      w.on('change', () => { if (this.there && this.there.home === h) this.there.emit('waits'); });
      w.on('over', () => this.byeOf(h));
      this.waits.set(h.id, w);
    }
    return this.waits.get(h.id);
  }
  // How many things wait for the user on that Pylon. 0 also when it can't be told: it's off, or too old to say.
  needs(id) { return this.needed.get(id) || 0; }
  needIs(id, n) { if (this.needs(id) === n) return; if (n) this.needed.set(id, n); else this.needed.delete(id); this.o.changed(); this.placed(); this.emit('needs', id, n); }
  // Something on a Pylon of theirs that isn't the one shown waits for the user. placed: the shown one's panel is told.
  elsewhere(id) { return this.data.homes.some((h) => h.id !== id && this.needs(h.id) > 0) || this.clouds().list.some((x) => x.needs && (!x.home || x.home !== id)); }
  clouds() { return this.o.cloud ? this.o.cloud() : { offer: false, list: [] }; } // (account-main.js, cloudSide)
  placed() { if (this.there) this.there.place(); }
  // One asks for each Pylon that isn't shown: the one that is says it itself.
  watch() {
    if (!this.watches) return;
    const shown = this.there ? this.there.home.id : '';
    for (const [id, c] of this.counts) if (id === shown || !this.homeOf(id)) { c.end(); this.counts.delete(id); }
    for (const id of [...this.needed.keys()]) if (!this.homeOf(id)) this.needIs(id, 0);
    for (const h of this.data.homes) if (h.id !== shown && !this.counts.has(h.id)) this.o.outside(() => {
      const c = new Asks(h); c.n = this.needs(h.id);
      c.on('change', (n) => this.needIs(h.id, n)); this.counts.set(h.id, c);
    });
  }
  device(id) { return this.data.devices.find((d) => d.id === id); }
  homeOf(id) { return this.data.homes.find((d) => d.id === id); }
  // (What couldn't be opened isn't written over.)
  save() { if (!this.shut) KEEP.write(this.o.file, this.o.safe.encryptString(JSON.stringify(this.data)).toString('base64'), { mode: 0o600 }); }
  name() { return deviceName(); }
  // For the window and Settings. of: the device whose screen asks (none: this Mac). also: who else uses this Pylon now.
  view(of) {
    const on = this.home.using().concat(this.phones.using()), also = on.filter((s) => s !== of).map((s) => s.name);
    return { mac: this.name(), on: of ? of.name : '', also, awake: server || !!this.o.settings.get('keepAwake'), // (a server never sleeps)
      // (When it ends, never the link itself: this goes to many places.)
      link: this.data.link ? { until: this.data.link.until } : null,
      back: this.data.devices.length && this.o.putBack ? this.o.putBack() : 0, // (on a server: when the backup was made that it was brought back from)
      devices: this.data.devices.map((d) => ({ id: d.id, name: d.name, phone: d.kind === 'phone', last: d.last || 0, now: on.some((s) => s.id === d.id), ...(this.pylons.by(d).length && { phones: this.pylons.by(d).map((x) => x.name) }) })),
      homes: this.data.homes.map((h) => ({ id: h.id, name: h.name, last: h.last || 0, cloud: !!h.cloud, needs: this.needs(h.id), ...(this.stay(h).length && { phones: this.stay(h) }), ...((h.phonesOut || []).length && { out: h.phonesOut.map((x) => x.name) }) })) };
  }
  // Only while it's plugged in: so agents keep working, and devices can reach it. The screen sleeps.
  awake() {
    const want = !!this.o.settings.get('keepAwake') && !powerMonitor.isOnBatteryPower();
    if (want && this.block === undefined) this.block = powerSaveBlocker.start('prevent-app-suspension');
    else if (!want && this.block !== undefined) { powerSaveBlocker.stop(this.block); this.block = undefined; }
  }

  /* ---------- This Pylon, on another device ---------- */
  // say(what): { code } (a new one after too many wrong), { asking: name, phone: it's one }, { done: name }, { end: why }
  // card: one of its own in a conversation: { ask(device) → its yes, for this offer alone; ended() when another code takes its place }.
  async offerStart(say, card) {
    this.offerEnd();
    if (!this.o.safe.isEncryptionAvailable() || this.shut) throw new Error('Pylon can’t open its Keychain, where the connection’s key is kept.');
    const f = this.offer = new Offer({ relay: this.o.relay(), name: this.name(), kind: 'mac', ask: card ? card.ask : (d) => new Promise((res) => { this.answer = res; say({ asking: d.name, phone: d.kind === 'phone' }); }) });
    f.card = card || null;
    f.on('code', (code) => say({ code }));
    f.on('end', (why) => { if (this.offer === f) { this.offer = null; this.answer = null; say({ end: why || 'ended' }); } });
    f.on('done', (r) => {
      say({ done: this.added(r).name });
      this.o.changed();
    });
    try { await f.start(); } catch (e) { this.offerEnd(); throw new Error('Pylon’s relay can’t be reached. Check the internet connection and try again.'); }
    return { code: f.code };
  }
  // On a phone: a QR code to scan, which connects who opens it as a link does, and a code to type when the
  // phone lost what it scanned (that one asks here, as any typed code). Whichever is used first ends the other.
  // → { qr: its rows, as 0s and 1s, code }
  async phoneStart(say) {
    const r = await this.offerStart(say), f = this.offer, off = () => this.offer !== f;
    if (off()) return {};
    let L;
    try { L = await LinkOffer.make(this.o.relay()); } catch (e) { this.offerEnd(); throw new Error('Pylon’s relay can’t be reached. Check the internet connection and try again.'); }
    L.until = Date.now() + PHONE_MS;
    const w = new LinkOffer({ link: L, name: this.name(), done: (d) => {
      // Always a phone, whatever it says it is: a QR code seen over the user's shoulder must not give a whole Mac's screen.
      const x = this.added(Object.assign({}, d, { kind: 'phone' }));
      say({ done: x.name }); this.o.changed();
      if (!off()) { this.offer = null; f.end('done'); }
    } });
    f.once('end', () => { if (!w.used) w.end(); });
    if (off()) { w.start(); w.end(); return {}; }
    w.start();
    const q = qrcode(0, 'L');
    q.addData(`${String(L.relay).replace(/\/+$/, '')}/phone/#${L.room}.${L.secret}.${Math.floor(L.until / 1000).toString(36)}.${encodeURIComponent(this.name())}`);
    q.make();
    const n = q.getModuleCount(), at = [...Array(n).keys()];
    return { code: r.code, qr: at.map((y) => at.map((x) => (q.isDark(y, x) ? '1' : '0')).join('')) };
  }
  offerAnswer(yes) { const a = this.answer; this.answer = null; if (a) a(!!yes); return !!a; }
  offerEnd() { const f = this.offer; this.offer = null; if (this.answer) { this.answer(false); this.answer = null; } if (f) f.end(); if (f && f.card) f.card.ended(); return true; }
  cardWaits() { return !!(this.offer && this.offer.card); }
  cardEnd(card) { if (this.offer && this.offer.card === card) this.offerEnd(); }
  // (A second iPhone is “iPhone 2”: they don't say whose they are.)
  called(name) { const has = (x) => this.data.devices.some((d) => d.name === x); let x = name; for (let n = 2; has(x); n++) x = `${name} ${n}`; return x; }
  added(r) {
    // (A Mac connected anew with the user's Pylon in the cloud: its entry from before makes room, and its name is free again.)
    const old = this.pylons.before(r);
    for (const x of old) this.disconnect(x.id, true);
    const d = { id: crypto.randomBytes(6).toString('hex'), name: this.called(r.name || 'Another Mac'), kind: r.kind || 'mac', key: r.key, room: r.room, owner: r.owner, relay: r.relay, added: Date.now(), last: 0, ...(r.by && { by: r.by, of: r.of, pushKeys: r.pushKeys, ...(r.mac && { mac: r.mac }) }) };
    if (old.length) this.pylons.follow(d, old);
    this.data.devices.push(d); this.save();
    // Its connection lives on after what let it in: added by an agent's command (pyl devices connect), all
    // that's done on it later would count as that agent's, and no page it opens would come to its screen.
    this.o.outside(() => this.on_(d).add(d)); this.awake();
    return d;
  }

  /* With a link: it waits a day, over new starts of Pylon too, and connects who opens it without asking. */
  // → { url, until, made (just now: it's copied) }. One at a time: asked again, it's the one that waits.
  async link() {
    if (!this.o.safe.isEncryptionAvailable() || this.shut) throw new Error('Pylon can’t open its Keychain, where the link’s key is kept.');
    const made = !this.data.link;
    if (made) {
      this.making = this.making || LinkOffer.make(this.o.relay()).finally(() => { this.making = null; });
      const L = await this.making.catch(() => { throw new Error('Pylon’s relay can’t be reached. Check the internet connection and try again.'); });
      if (this.data.link !== L) { this.data.link = L; this.save(); this.linkWait(); this.awake(); this.o.changed(); }
    }
    const L = this.data.link;
    return { url: makeLink(Object.assign({ name: this.name() }, L)), until: L.until, made };
  }
  linkWait() {
    const L = this.data.link;
    const D = this, w = this.waiting = new LinkOffer({ link: L, get name() { return D.name(); }, done: (r) => { // (a server may hear its name while it waits)
      // One save for both: the link is used, the device is there.
      this.data.link = null;
      const d = this.added(r);
      this.data.notice = d.id; this.save();
      this.emit('link', { used: d.name });
      this.said(d);
      this.o.changed();
    } });
    w.on('end', (why) => {
      if (this.waiting === w) this.waiting = null;
      if (this.data.link !== L) return;
      this.data.link = null; this.save(); this.awake();
      this.emit('link', { end: why });
      this.o.changed();
    });
    w.start();
  }
  linkCancel() { if (this.waiting && this.data.link) this.waiting.end('cancelled'); return true; }
  // Who connected with the link, until the user here has seen it: as a card (devices-main.js), and as a
  // notification behind other windows.
  notice() { const d = this.device(this.data.notice); return d ? { id: d.id, name: d.name } : null; }
  noticeDone(off) { const n = this.notice(); this.data.notice = ''; this.save(); if (n && off) this.disconnect(n.id); this.emit('notice'); return true; }
  said(d) {
    this.emit('notice');
    const win = this.o.win();
    if (!Notification.isSupported() || (win && !win.isDestroyed() && win.isFocused())) return;
    const n = this.told = notify({ title: `${d.name} connected with your link`, body: 'It can use this whole Pylon.' });
    n.on('click', () => { const w = this.o.win(); if (w && !w.isDestroyed() && !this.there) { this.o.opened(); w.show(); w.focus(); } });
    n.show();
  }
  // again: not for good, by Pylon itself (phone-pylons.js). phones: a Mac's, with the phones it brought here.
  disconnect(id, again, phones) {
    const d = this.device(id);
    if (!d) return false;
    if (phones) for (const x of this.pylons.by(d)) this.disconnect(x.id);
    if (!again) this.pylons.off(d);
    this.data.devices = this.data.devices.filter((x) => x !== d);
    if (this.data.notice === id) { this.data.notice = ''; this.emit('notice'); }
    this.save(); this.on_(d).remove(d); this.awake(); this.o.changed();
    this.emit('off', d, !!again);
    if (d.kind === 'phone') this.pylons.lost(d); // (out of the Pylon in the cloud too, where this one brought it)
    return true;
  }

  /* ---------- Another Mac's Pylon, here ---------- */
  async join(code, step) {
    this.joinEnd();
    const stop = this.joining = new AbortController();
    try {
      const r = await join({ relay: this.o.relay(), code, name: this.name(), kind: 'mac', step, signal: stop.signal });
      if (stop.signal.aborted) return { ended: true };
      return { name: this.joined(r).name };
    } catch (e) {
      if (stop.signal.aborted) return { ended: true };
      return { error: ['wrong', 'old', 'no', 'busy', 'offline'].includes(e.code) ? e.message : 'Pylon’s relay can’t be reached. Check the internet connection and try again.', code: e.code || '' };
    } finally { if (this.joining === stop) this.joining = null; }
  }
  // cloud: the thing at Pylon's cloud that it is (cloud-pylon.js). Connected by itself, so it isn't put in the window.
  joined(r, said, cloud) {
    const h = { id: crypto.randomBytes(6).toString('hex'), name: r.name || 'Another Mac', key: r.key, room: r.room, relay: r.relay, added: Date.now(), last: 0, ...(cloud && { cloud }) };
    this.data.homes.push(h); this.save(); this.watch();
    if (cloud) { this.pylons.came(h); this.o.changed(); return h; }
    setImmediate(() => this.show(h.id, said).catch((e) => console.error('Devices:', e)));
    return h;
  }
  // A link opened here: only read (nothing is used up by that). → { L, name, until, fault } or null: not one.
  linkOpened(text) {
    const L = parseConnect(text);
    if (!L || (!/^https:/.test(L.relay) && L.relay !== String(this.o.relay()).replace(/\/+$/, ''))) return null;
    return { L, name: L.name, until: L.until, fault: this.data.link && this.data.link.room === L.room ? 'mine' : '' };
  }
  // The window's question names one link, by this id: Connect there uses that one, whatever was opened since.
  linkAsk(L) {
    const id = crypto.randomBytes(6).toString('hex');
    this.asked.set(id, L);
    if (this.asked.size > 10) this.asked.delete(this.asked.keys().next().value);
    return id;
  }
  async linkJoin(id) {
    this.joinEnd();
    const L = this.asked.get(id), stop = this.joining = new AbortController();
    if (!L) return { fault: 'used' };
    try {
      const r = await joinLink(L, { name: this.name(), kind: 'mac', signal: stop.signal });
      if (stop.signal.aborted) return { ended: true };
      this.asked.delete(id);
      return { name: this.joined(r, true).name, room: L.room };
    } catch (e) {
      if (stop.signal.aborted) return { ended: true };
      return { fault: ['old', 'used', 'offline'].includes(e.code) ? e.code : 'net' };
    } finally { if (this.joining === stop) this.joining = null; }
  }
  // The user's own Pylon in the cloud (cloud-pylon.js): they ordered it, so nothing is asked. It never ends a connecting of theirs. → its id here
  // It's called as they ordered it, whatever its machine calls itself.
  async cloudJoin(L, cloud, name) {
    if (this.shut || !this.o.safe.isEncryptionAvailable()) throw Object.assign(new Error('No Keychain.'), { code: 'shut' });
    const r = await joinLink(L, { name: this.name(), kind: 'mac', was: this.data.left.map((x) => ({ room: x.room, ago: Math.max(0, Date.now() - x.at) })) });
    return this.joined({ ...r, name: name || r.name }, false, cloud).id;
  }
  joinEnd() { if (this.joining) this.joining.abort(); this.joining = null; return true; }
  // The user's Pylon in the cloud was removed (cloud-entry.js): its entry is nowhere to be seen, and kept, as it may be brought back.
  async aside(id) {
    if (this.there && this.there.home.id === id) await this.showHere(); // (first: closing it gives its waiting messages a connection again)
    const h = this.homeOf(id);
    if (!h || this.shut) return;
    if (this.data.shown === id) this.data.shown = '';
    this.data.homes = this.data.homes.filter((x) => x !== h); this.data.away.push(h);
    this.waitsOf(h).end(); this.waits.delete(id);
    this.save(); this.watch(); this.o.changed();
  }
  back(id) {
    const h = this.data.away.find((x) => x.id === id);
    if (!h) return;
    this.data.away = this.data.away.filter((x) => x !== h); this.data.homes.push(h);
    this.waitsOf(h); this.save(); this.watch(); this.pylons.came(h); this.o.changed();
  }
  // It was connected as any Mac, and is this thing at Pylon's cloud.
  // name: what it's ordered under. (A machine calls itself after its address.)
  mark(id, cloud, name) { const h = this.homeOf(id) || this.data.away.find((x) => x.id === id); if (h && (h.cloud !== cloud || (name && h.name !== name))) { h.cloud = cloud; if (name) h.name = name; this.save(); if (this.homeOf(id)) this.pylons.came(h); this.o.changed(); } }
  // One in the cloud this Mac gave up, or that let it go: where the two met is remembered. That Pylon may not have heard it, or be brought
  // back from a backup with this Mac still in it; connected anew (cloudJoin), it's told, and takes that entry out. Which Pylon it was
  // says nothing: brought back, it may be another thing at Cloud. So each of the user's own in the cloud hears them all.
  left(h) { if (h.cloud) this.data.left = [{ room: h.room, at: Date.now() }, ...this.data.left.filter((x) => x.room !== h.room)].slice(0, 20); }
  forget(id) {
    const h = this.homeOf(id);
    if (!h) {
      const a = this.data.away.find((x) => x.id === id);
      if (a) { this.waitsOf(a).end(true); this.waits.delete(id); this.data.away = this.data.away.filter((x) => x !== a); this.left(a); this.save(); }
      return false;
    }
    if (this.there && this.there.home.id === id) this.showHere();
    this.data.homes = this.data.homes.filter((x) => x !== h);
    this.waitsOf(h).end(true); this.waits.delete(id); this.left(h);
    this.save(); this.watch(); this.o.changed();
    return true;
  }
  byeOf(h) { const l = this.stay(h); if (this.forget(h.id)) this.o.say(`${h.name} disconnected ${HERE}.${l.length ? ` ${l.join(', ')} ${l.length > 1 ? 'stay' : 'stays'} connected with it.` : ''}`); }
  // This Mac's phones that may be on that Pylon in the cloud: without this Mac they go on there.
  stay(h) { return h.phones ? this.data.devices.filter((d) => d.kind === 'phone').map((d) => d.name) : []; }
  // Pylon's window shows that Mac's. This one's goes on behind it: its own agents, its own devices.
  // said: it just connected with a link, and says so once it's there.
  async show(id, said) {
    const h = this.homeOf(id), win = this.o.win();
    if (!h || (this.there && this.there.home.id === id)) return;
    await this.o.leave();
    const bounds = (this.there ? this.there.win : win).getBounds();
    if (this.there) await this.close();
    const T = this.there = new There(Object.assign({ home: h, bounds, said, waits: this.waitsOf(h), elsewhere: () => this.elsewhere(h.id), paused: () => this.clouds().list.some((x) => x.home === h.id && x.state === 'paused') }, this.o.there));
    T.on('reached', (name) => { if (name && !h.cloud) h.name = name; this.save(); this.emit('reached', h); this.pylons.say(); });
    T.on('bye', () => { if (this.there === T) this.byeOf(h); });
    T.on('unreached', () => { if (this.there === T) { this.showHere(true); this.o.say(`${h.name} can’t be reached.`); } });
    T.on('needs', (n) => { if (this.there === T) this.needIs(h.id, n); });
    T.on('close', () => this.o.close());
    this.watch();
    win.hide();
    this.o.opened();
    this.data.shown = id; this.save(); this.o.changed();
  }
  // next: that Mac is still the one to show, at the next start.
  async showHere(next) {
    if (!this.there) return;
    const win = this.o.win(), b = this.there.win.getBounds();
    if (!next) { this.data.shown = ''; this.save(); }
    await this.close();
    win.setBounds(b); win.show(); win.focus();
    this.o.changed();
  }
  // The window is closed: that Mac's Pylon isn't used from here meanwhile. Opened again, it's shown again.
  async leave() { await this.close(); this.o.changed(); }
  // → it's what the window shows, on its way
  reopen() {
    const id = this.data.shown;
    if (this.there || !id || !this.homeOf(id)) return false;
    if (!this.coming) this.coming = this.show(id).catch((e) => console.error('Devices:', e)).finally(() => { this.coming = null; });
    return true;
  }
  notShown() { if (!this.there && !this.coming && this.data.shown) { this.data.shown = ''; this.save(); } }
  // Asks that Mac's Pylon (home.js: report, remote): over the window's connection when it's shown here, else one
  // made for this. name: as in its list, or part of it. secs: how long to try to reach it.
  async ask(name, fn, arg, secs = 25) {
    const k = String(name).toLowerCase(), l = this.data.homes, h = l.find((x) => x.id === name || x.name.toLowerCase() === k) || l.find((x) => x.name.toLowerCase().includes(k)) || this.data.away.find((x) => x.id === name);
    if (!h) throw new Error(`No connected Pylon “${name}”. ${l.length ? `This Mac can open: ${l.map((x) => x.name).join(', ')}.` : 'This Mac isn’t connected to another Pylon: + › Connect a device.'}${this.data.devices.some((d) => d.name.toLowerCase().includes(k)) ? ' That one uses this Pylon, not the other way round: to read its own log, connect this Mac to it.' : ''}`);
    const own = this.waitsOf(h).link, link = own || new Link(Object.assign({ home: false }, h)).start();
    let late;
    try {
      let gone = false;
      const off = () => { gone = true; };
      link.on('gone', off);
      for (let i = 0; i < secs * 4 && !link.isOpen && !gone; i++) await new Promise((r) => setTimeout(r, 250));
      link.off('gone', off);
      if (gone) throw new Error(`${h.name} no longer lets this Mac in. Connect it again: + › Connect a device.`);
      if (!link.isOpen) throw new Error(`${h.name} doesn't answer: Pylon isn't open there, the Mac sleeps, or it's offline. Last reached ${h.last ? new Date(h.last).toLocaleString() : 'never'}.`);
      return { name: h.name, got: await Promise.race([link.call(fn, arg), new Promise((x, no) => { late = setTimeout(() => no(new Error(`${h.name} took over 90 seconds.`)), 90000); })]) };
    } catch (e) {
      if (/^Unknown: /.test(e.message)) throw new Error(`The Pylon on ${h.name} is too old for this: it needs ${fn === 'report' ? '0.1.19' : '0.1.20'} or later. Update it there: Settings › About › Check for updates, or the install command.`);
      throw e;
    } finally { clearTimeout(late); if (!own) link.end(); }
  }
  async report(name) { const r = await this.ask(name, 'report', {}); return `The Pylon on ${r.name}:\n\n${r.got}`; }
  // pyl remote: with no name, the Pylons this Mac can open and whether they answer. → { out, code }
  async remote(name, argv) {
    if (name) {
      if (argv[0] === 'report') return { out: await this.report(name), code: 0 }; // (0.1.19 has this one already)
      return (await this.ask(name, 'remote', { argv })).got;
    }
    if (!this.data.homes.length) return { out: 'This Mac isn’t connected to another Pylon: + › Connect a device.', code: 0 };
    const l = await Promise.all(this.data.homes.map(async (h) => `${h.name} · ${await this.ask(h.id, 'remote', { argv: ['hi'] }, 10).then((r) => `answers · ${r.got.out}`, (e) => e.message)}`));
    return { out: `${l.join('\n')}\n\nWhat's on one: pyl remote "<Mac>" list`, code: 0 };
  }
  async close() { const T = this.there; this.there = null; if (!T) return; T.win.hide(); await T.end(); if (T.waits.link === T.link) T.waits.use(null); nativeTheme.themeSource = this.o.settings.get('theme'); this.watch(); }
  // The row at the bottom of the side panel: which Pylon is shown.
  menu(at, openSettings) {
    const rows = menuRows({ shown: this.there ? this.there.home.id : '', homes: this.data.homes, cloud: this.clouds(), up: (h) => this.waitsOf(h).up(), needs: (h) => this.needs(h.id), online: net.isOnline() });
    // (The page of one in the cloud is this Mac's own, whatever is shown.)
    const page = async (id) => { await this.showHere(); this.o.page(`browser://cloud/${id ? `?id=${encodeURIComponent(id)}` : ''}`); };
    const item = (r) => (r.line ? { type: 'separator' } : { label: r.label, ...(r.on !== undefined && { type: 'radio', checked: r.on }), click: () => (r.page !== undefined ? page(r.page) : r.home ? this.show(r.home) : this.showHere()) });
    Menu.buildFromTemplate([...rows.map(item), { label: 'Devices…', click: openSettings }])
      .popup({ window: this.there ? this.there.win : this.o.win(), x: Math.round(at.x), y: Math.round(at.y), here: true });
    return true;
  }
}
module.exports = { Devices };
