'use strict';
// This Mac's Pylon, used from other Macs (the other side is there.js; the connection, link.js).
//
// Each device that uses it has a screen of its own here (screens.js): its tabs, its workspace, in a
// window that's never shown. That Mac has a view for each of the screen's (not websites), showing the
// same page, at the same place. What a page there asks comes here and is done as if the copy here had
// asked; what Pylon tells a page goes there instead of to the copy here. The copies here are asleep
// (what they ask isn't done): two awake would both save, both answer. The Mac's own things (menus,
// file windows, the clipboard, notifications) show on the Mac that asked. Everything behind the
// screens (agents, files, connections) is one, whoever asks.
const { app, BaseWindow, Menu, dialog, clipboard, shell, webContents, nativeImage } = require('electron');
const { notify } = require('./notify');
const { EventEmitter } = require('events');
const path = require('path');
const PLACE = require('./maker-place');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { Link, pack, unpack } = require('./link');
const { Tells } = require('./needs-there');
const SCR = require('./screens');
const { Sites } = require('./site-far');

const TICK = 40; // how often a device's screen is looked at, while it uses this Pylon
const there = (name) => path.join(PLACE.kept('there'), name); // files on their way from and to a device
const real = { popup: Menu.prototype.popup, open: dialog.showOpenDialog, save: dialog.showSaveDialog, box: dialog.showMessageBox,
  write: clipboard.writeText, read: clipboard.readText, clear: clipboard.clear, external: shell.openExternal, reveal: shell.showItemInFolder, openPath: shell.openPath };

const IN_USE = 5 * 60000; // a device counts as using Pylon this long after it was last touched

// A device's place here: its connection, and the screen it has while it uses this Pylon.
class Seat {
  constructor(H, d, link) {
    Object.assign(this, { H, id: d.id, name: d.name, link });
    this.screen = null; // made when it first uses Pylon (devices-main.js), kept while Pylon runs
    this.on = false; // its window is open there
    this.size = [1440, 900]; this.focused = false; this.used = 0;
    this.hold = []; // said while the connection was lost, for when it's back
    this.held = new Map(); // a page's address → a message being written in it
    this.slept = new Set(); // pages it has had on screen: those are there now
  }
  inUse() { return this.on && this.link.isOpen && Date.now() - this.used < IN_USE; }
  out(name, d) {
    if (!this.on) return;
    if (this.link.isOpen) { this.link.event(name, d); return; }
    // Lost for a while: the last of each state, the rest in order.
    if (name === 'pages' && d.ch !== 'term') this.hold = this.hold.filter(([n, x]) => !(n === name && x.ch === d.ch && JSON.stringify(x.d) === JSON.stringify(d.d)));
    if (name === 'send' && d.ch === 'pyl') this.hold = this.hold.filter(([n, x]) => !(n === name && x.ch === d.ch && x.v === d.v));
    this.hold.push([name, d]);
    if (this.hold.length > 5000) this.hold.shift();
  }
  ask(fn, d) { return this.on && this.link.isOpen ? this.link.call(fn, d) : Promise.reject(new Error('The connection was lost.')); }
  // Messages being written there, by their page's address: after a new start its number is another's.
  drafts(l) { for (const x of Array.isArray(l) ? l : []) if (x.text) this.held.set(String(x.url), String(x.text)); else this.held.delete(String(x.url)); }
  draft(url) { const t = this.held.get(url) || ''; this.held.delete(url); return t; }
}

// o: { views(screen) → [{ wc, view, kind: 'shell' | 'page', file }] (Pylon's own, in its window), sites(screen) → websites on this Mac
//      that it would show: [{ wc, over (the view they lie on), b, what, url }], radius(view), invoke(channel, e, cmd, arg),
//      switched(seat, { ms, kept, late }) (how long going to a conversation took there), get(scheme, request) → Response, name(), theme(), css(), sit(seat, again) (it uses Pylon: its screen is made, or goes on), gone(seat)
//      (disconnected), touched() (someone there did something), layout(), backupKey(device, a) (on-server-keys.js, answer), ai(a) (home-ai.js), fresh(wc) (a layer's page loaded there), focused(on), open(url, wc), say(text), webBack(wc),
//      apart(url) → whose store an app's page has (app-stores.js), mayUse(wc, media) → true when the user lets that app,
//      pageFor(url) (the page at that address, opened behind when there's none) }: all but views and sites called in the device's screen.
// 'change' (seat): it began or stopped using this Pylon.
class Home extends EventEmitter {
  constructor(o) {
    super();
    this.o = o;
    this.boot = crypto.randomBytes(8).toString('hex'); // views' numbers are this start's
    this.seats = new Map(); // device id → its seat
    this.n = null; // how many things wait for the user here (needs); null: not known yet
    this.whose = new Map(); // webContents id → the seat whose screen it's in
    this.nav = new Map(); // webContents id → { n: loads so far, url }
    this.saves = new Map(); // a folder here → where on the other Mac its files go
    this.waits = [];
    this.far = new Sites(o.far); // websites of this Mac, shown on a device
    app.on('web-contents-created', (e, wc) => this.watch(wc));
    this.patch();
    fs.promises.rm(path.join(os.tmpdir(), 'pylon-there'), { recursive: true, force: true }).catch(() => {}); // (where they were before)
    // Not touched for a while: no longer said to be using it.
    setInterval(() => { const s = this.using().map((x) => x.id).join(); if (s !== this.was) { this.was = s; this.emit('change', null); } }, 15000);
  }
  using() { return [...this.seats.values()].filter((s) => s.inUse()); }
  // How many things wait for the user here (Needs you), for the devices this Pylon isn't shown on; one that shows it hears 'badge'.
  needs(n) { this.n = n; for (const s of this.seats.values()) s.tells.now(n); }
  seated() { return [...this.seats.values()].filter((s) => s.on); }

  /* ---------- Which views ---------- */
  owns(wc, seat) { if (seat) this.whose.set(wc.id, seat); }
  mine(seat, wc) { return seat.screen ? this.o.views(seat.screen).find((v) => v.wc === wc) || null : null; }
  unanswered() { return new Promise((r) => { this.waits.push(r); }); } // (kept: Electron complains of one it loses)
  // → the seat it's shown on, when the copy here is asleep. One not on screen yet goes on here: nothing of it is there.
  asleep(wc) {
    const seat = this.whose.get(wc.id);
    if (!seat || seat.agent || wc.isDestroyed()) return null; // (an agent's window is here, only not shown)
    if (seat.slept.has(wc)) return seat;
    const v = this.mine(seat, wc);
    if (!v || (v.kind !== 'shell' && (!v.view || !v.view.getVisible()))) return null;
    seat.slept.add(wc);
    return seat;
  }
  watch(wc) {
    const id = wc.id, st = { n: 0, url: '' };
    this.nav.set(id, st);
    wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { st.n++; st.url = d.url; } else if (d.isMainFrame) st.url = d.url; });
    wc.on('did-navigate-in-page', (e, url, main) => { if (main) st.url = url; });
    wc.once('destroyed', () => { this.nav.delete(id); const s = this.whose.get(id); this.whose.delete(id); if (s) s.slept.delete(wc); });
    const send = wc.send.bind(wc), focus = wc.focus.bind(wc), exec = wc.executeJavaScript.bind(wc), iso = wc.executeJavaScriptInIsolatedWorld.bind(wc), shot = wc.capturePage.bind(wc);
    const there = (a, b) => { const s = this.asleep(wc); return s ? a(s) : b(); };
    wc.send = (ch, ...a) => there((s) => s.out('send', { v: id, ch, a: pack(a) }), () => send(ch, ...a));
    wc.focus = () => { const s = this.whose.get(id); if (s && s.agent) return undefined; return there((x) => x.out('focus', { v: id }), focus); }; // (an agent's page never takes the user's keyboard)
    wc.executeJavaScript = (code, g) => there((s) => s.ask('exec', { v: id, code, g: !!g }).catch(() => exec(code, g)), () => exec(code, g));
    wc.executeJavaScriptInIsolatedWorld = (w, s, g) => there((t) => t.ask('exec', { v: id, w, code: s.map((x) => x.code).join('\n;') }).catch(() => iso(w, s, g)), () => iso(w, s, g));
    wc.capturePage = (r, x) => there((s) => s.ask('shot', { v: id, r }).then((d) => nativeImage.createFromBuffer(Buffer.from(d, 'base64')), () => shot(r, x)), () => shot(r, x));
  }

  /* ---------- Devices ---------- */
  add(d) {
    const l = new Link({ name: d.name, key: d.key, room: d.room, relay: d.relay, home: true }), seat = new Seat(this, d, l);
    this.seats.set(d.id, seat);
    const using = (fn) => (a) => { if (!seat.on) throw new Error('Not open.'); return seat.screen.run(() => fn(a)); };
    l.handle('take', (a) => this.sit(seat, a || {}));
    l.handle('leave', (a) => { if (seat.on) { seat.drafts(a && a.drafts); this.left(seat); } return true; });
    l.handle('invoke', using((a) => this.invoke(seat, a)));
    l.handle('get', using((a) => this.get(a)));
    l.handle('drafts', using((a) => { seat.drafts(a.drafts); return true; }));
    l.handle('css', using(() => this.o.css()));
    // An app's page there wants its microphone or camera: asked as for a page here, by the one that knows whose app it is.
    l.handle('may-use', using((a) => { const wc = webContents.fromId(Number(a.v)); return !!wc && !!this.mine(seat, wc) && this.o.mayUse(wc, Array.isArray(a.media) ? a.media : []); }));
    // A website, looked at there: only one its screen shows now.
    l.handle('site-on', using((a) => { const s = this.o.sites(seat.screen).find((x) => x.wc.id === Number(a.v)); if (!s) throw new Error('Not shown'); return this.far.on(seat, a, s); }));
    // (these two with no window of it open there, too)
    l.handle('report', () => this.o.report(d.name));
    l.handle('remote', (a) => this.o.remote(d.name, a && Array.isArray(a.argv) ? a.argv.slice(0, 50) : []));
    // Its key to this Pylon's backups, on a rented machine (on-server-keys.js).
    l.handle('backup-key', (a) => this.o.backupKey(d, a || {}));
    // This Mac's phones, on a Pylon in the cloud (phone-pylons.js).
    l.handle('phone-let', (a) => this.o.phoneLet(d, a || {}));
    l.handle('phones-are', (a) => this.o.phonesAre(d, a || {}));
    // The AIs on a rented machine: signed in or not, and signing in from there (home-ai.js).
    l.handle('ai', (a) => this.o.ai(a || {}));
    l.handle('move', (a) => this.o.move({ id: d.id, name: d.name }, a)); // (src/moving-main.js)
    l.handle('put', using((a) => this.put(a)));
    l.on('event', (name, a) => { if (seat.on) seat.screen.run(() => this.got(seat, name, a || {})); });
    l.on('open', () => {
      if (!seat.on) return;
      const held = seat.hold; seat.hold = []; seat.last = '';
      for (const [n, x] of held) l.event(n, x);
      this.emit('change', null);
    });
    l.on('lost', () => { this.far.gone(seat); if (seat.on) this.emit('change', null); });
    // Its place on the relay went (the relay lost it): made again, so the device finds it.
    l.room.on('gone', () => l.room.make(d.owner).catch(() => {}));
    seat.box = this.o.writes(d, l);
    seat.tells = new Tells(d.key, l.room); seat.tells.n = this.n; // how many things wait for the user here, also with no window of it open there
    l.start();
    return l;
  }
  touched(seat) { const was = seat.inUse(); seat.used = Date.now(); this.o.touched(); if (!was) this.emit('change', null); }
  got(seat, name, a) {
    if (name === 'size') { seat.size = sizeOf(a); this.o.layout(); return; }
    if (name === 'used') { this.touched(seat); return; }
    if (name === 'focus') { seat.focused = !!a.on; if (a.on) this.touched(seat); this.o.focused(seat.focused); return; }
    if (name === 'site') { this.touched(seat); this.far.got(seat, a); return; }
    if (name === 'menu') { this.emit('menu', a.path); return; }
    if (name === 'switched') { this.o.switched(seat, a); return; }
    const wc = a.v ? webContents.fromId(a.v) : null;
    if (name === 'webback' && wc) { this.o.webBack(wc); return; }
    if (!wc || !this.mine(seat, wc)) return;
    if (name === 'loaded') this.o.fresh(wc);
    else if (name === 'title') wc.emit('page-title-updated', { preventDefault() {} }, String(a.title), true);
    // (A website that takes the place of an app's page has none there, and here no sign-ins: in a tab of its own, as from a link to a new one.)
    else if (name === 'nav' && /^https?:/i.test(a.url) && /^app:/.test(this.urlOf(wc))) this.o.open(String(a.url), wc);
    else if (name === 'nav') wc.loadURL(String(a.url)).catch(() => {});
    else if (name === 'open') this.o.open(String(a.url), wc);
    else if (name === 'inpage') { const st = this.nav.get(wc.id), url = String(a.url); if (st) st.url = url; const f = wc.mainFrame; if (f) f.executeJavaScript(`history.replaceState(history.state, '', ${JSON.stringify(url)})`).catch(() => {}); }
  }
  // Pylon quits: what's typed there is saved, and it knows at once (it waits for the next start).
  async quit() {
    this.quitting = true;
    await Promise.all(this.seated().filter((s) => s.link.isOpen).map((s) => Promise.race([s.link.call('settle', { off: true }).catch(() => {}), new Promise((r) => setTimeout(r, 4000))])));
    for (const s of this.seats.values()) s.link.end();
  }
  remove(d) {
    const seat = this.seats.get(d.id);
    if (!seat) return;
    this.left(seat);
    this.seats.delete(d.id);
    if (seat.screen) this.o.gone(seat);
    seat.box.bye().catch(() => seat.box.end(true));
    seat.link.fns.clear(); // (until it has heard that, nothing it still asks is done)
    seat.link.event('bye', {});
    setTimeout(() => seat.link.end(d.owner), 1500);
  }
  // Its window opened there, or its connection came back (again: with its pages as they were).
  sit(seat, a) {
    if (this.quitting) throw new Error('Pylon is closing there.');
    const again = seat.on && a.boot === this.boot;
    Object.assign(seat, { on: true, size: sizeOf(a), focused: !!a.focused, last: '', badge: -1, used: Date.now() });
    if (!again) seat.hold = [];
    this.o.sit(seat, again);
    clearInterval(seat.timer);
    seat.timer = setInterval(() => this.look(seat), TICK);
    this.emit('change', seat);
    return { boot: this.boot, again, name: this.o.name(), theme: this.o.theme(), version: app.getVersion(), drawn: true, waits: true, asks: true }; // (drawn: its conversations say when they have; waits: what's written while this Mac is off waits for it, phone.js, writes; asks: may-use)
  }
  left(seat) {
    if (!seat.on) return;
    this.far.gone(seat);
    seat.on = false; seat.focused = false; seat.hold = [];
    clearInterval(seat.timer);
    this.emit('change', seat);
  }
  urlOf(wc) { return (this.nav.get(wc.id) || { url: '' }).url; }
  // A conversation's draft has changed since: what a device gave of it is no longer it.
  unhold(id) { for (const s of this.seats.values()) for (const url of [...s.held.keys()]) { let of = ''; try { of = new URL(url).searchParams.get('id'); } catch (e) { /* no address */ } if (of === id) s.held.delete(url); } }
  draft(wc) { const s = this.whose.get(wc.id); return s ? s.draft(this.urlOf(wc)) : ''; }

  /* ---------- What's on screen ---------- */
  look(seat) {
    const win = seat.screen.win;
    if (!seat.link.isOpen || win.isDestroyed()) return;
    const mine = new Map(this.o.views(seat.screen).map((v) => [v.wc, v])), list = [], sites = this.o.sites(seat.screen);
    this.far.look(seat, sites);
    const walk = (parent, x, y) => {
      for (const v of parent.children) {
        if (!v.webContents || v.webContents.isDestroyed() || !v.getVisible()) continue;
        const b = v.getBounds(), wc = v.webContents, m = mine.get(wc), st = this.nav.get(wc.id) || { n: 0, url: '' };
        if (!m || !b.width || !b.height || (m.kind !== 'shell' && !/^(browser|app):/.test(st.url))) continue;
        const it = { v: wc.id, k: m.kind, b: [x + b.x, y + b.y, b.width, b.height], r: seat.screen.run(() => this.o.radius(v)) };
        if (m.kind === 'shell') it.f = m.file; else { it.u = st.url; it.n = st.n; if (/^app:/.test(st.url)) it.s = seat.screen.run(() => this.o.apart(st.url)); it.z = Math.round((wc.getZoomFactor() || 1) * 1000) / 1000; }
        this.asleep(wc);
        list.push(it);
        for (const w of sites) if (w.over === v) list.push({ v: w.wc.id, k: 'web', b: w.b, r: 0, what: w.what, url: w.url, back: true });
        walk(v, x + b.x, y + b.y);
      }
    };
    walk(win.contentView, 0, 0);
    // The layer's own views, on screen or not: cards ask for their place from there.
    const shells = [...mine.values()].filter((m) => m.kind === 'shell').map((m) => { const b = m.view.getBounds(); return { v: m.wc.id, k: 'shell', f: m.file, b: [b.x, b.y, b.width || 480, b.height || 400], r: 0 }; });
    const s = JSON.stringify({ list, shells, all: [...mine.keys()].map((wc) => wc.id).concat(sites.map((w) => w.wc.id)) });
    if (s === seat.last) return;
    seat.last = s;
    seat.link.event('scene', JSON.parse(s));
  }

  /* ---------- What a page there asks ---------- */
  async invoke(seat, a) {
    // url: what was typed before this start, in a page by that address (there.js, take).
    const wc = a.url ? await this.o.pageFor(String(a.url)) : webContents.fromId(Number(a.v));
    if (!['ui', 'page', 'app'].includes(a.ch)) throw new Error('Not allowed');
    if (!wc || !this.mine(seat, wc)) return pack(null); // closed here meanwhile
    const e = { there: true, sender: wc, senderFrame: { url: wc.getURL(), parent: null } };
    return pack(await this.o.invoke(a.ch, e, a.cmd, unpack(a.arg)));
  }
  async get(a) {
    const u = new URL(String(a.url));
    const r = await this.o.get(u.protocol.slice(0, -1), new Request(a.url, { headers: a.headers || {} }));
    const body = Buffer.from(await r.arrayBuffer());
    return { status: r.status, headers: [...r.headers], body: body.toString('base64'), keep: r.status === 200 && u.protocol === 'browser:' && !/^\/(raw\/|board|system\.css)/.test(u.pathname) };
  }
  // A file from the other Mac (dropped, or picked there), in pieces: kept in a folder of its own here.
  async put(a) {
    const id = String(a.id).replace(/[^a-z0-9]/gi, ''), rel = path.normalize(String(a.rel)).replace(/^(\.\.(\/|$))+/, '');
    const root = there('in-' + id), to = path.join(root, rel);
    if (!id || !to.startsWith(root + path.sep)) throw new Error('Not allowed');
    if (a.dir) { await fs.promises.mkdir(to, { recursive: true }); return to; }
    await fs.promises.mkdir(path.dirname(to), { recursive: true });
    await (a.first ? fs.promises.writeFile : fs.promises.appendFile)(to, Buffer.from(String(a.d || ''), 'base64'));
    return to;
  }

  /* ---------- The Mac's own things, shown there ---------- */
  patch() {
    const H = this, seat = () => SCR.now().seat; // the device whose screen asks (null: this Mac's own)
    Menu.prototype.popup = function popup(opt) {
      const on = seat();
      if (!on || (opt && opt.here)) return real.popup.call(this, opt);
      const flat = (items, at) => items.map((i, n) => ({ t: i.type, l: i.label, e: i.enabled, c: i.checked, r: i.role || '', a: i.accelerator ? String(i.accelerator) : '', p: at.concat(n), s: i.submenu ? flat(i.submenu.items, at.concat(n)) : undefined }));
      const o = opt || {};
      on.ask('popup', { items: flat(this.items, []), x: o.x, y: o.y }).then((p) => {
        let it = null, items = this.items;
        for (const n of p || []) { it = items[n]; items = it && it.submenu ? it.submenu.items : []; }
        if (it && it.enabled) it.click();
        if (o.callback) o.callback();
      }, () => { if (o.callback) o.callback(); });
    };
    const opts = (a) => a.find((x) => x && typeof x === 'object' && !(x instanceof BaseWindow)) || {};
    const clean = (o) => { const { signal, icon, ...r } = o; return r; };
    dialog.showOpenDialog = (...a) => {
      const on = seat();
      if (!on) return real.open.apply(dialog, a);
      const o = clean(opts(a));
      // A key stays on the Mac it's on: only its path is kept, and that has to be here.
      if (/\.ssh/.test(String(o.defaultPath || ''))) return Promise.reject(new Error(`Choose the key on ${H.o.name()}: it stays there.`));
      delete o.defaultPath;
      return on.ask('open-files', o);
    };
    dialog.showSaveDialog = async (...a) => {
      const on = seat();
      if (!on) return real.save.apply(dialog, a);
      const o = clean(opts(a)), name = path.basename(String(o.defaultPath || 'File'));
      const r = await on.ask('save-file', Object.assign(o, { defaultPath: name }));
      if (r.canceled || !r.filePath) return { canceled: true, filePath: '' };
      // Written here first; it goes there when it's shown (shell.showItemInFolder, below).
      const dir = there('out-' + crypto.randomBytes(6).toString('hex'));
      fs.mkdirSync(dir, { recursive: true });
      H.saves.set(dir, r.filePath);
      return { canceled: false, filePath: path.join(dir, path.basename(r.filePath)) };
    };
    dialog.showMessageBox = (...a) => (seat() ? seat().ask('box', clean(opts(a))).catch(() => ({ response: opts(a).cancelId || 0, checkboxChecked: false })) : real.box.apply(dialog, a));
    clipboard.writeText = (t, ...r) => { const on = seat(); if (on) { on.out('copy', { t: String(t) }); return undefined; } return real.write.call(clipboard, t, ...r); };
    clipboard.readText = (...r) => (seat() ? seat().ask('paste') : real.read.call(clipboard, ...r));
    clipboard.clear = (...r) => { const on = seat(); if (on) { on.out('copy', { t: '' }); return undefined; } return real.clear.call(clipboard, ...r); };
    const name = () => H.o.name(), short = (p) => String(p).replace(os.homedir(), '~');
    shell.openExternal = (u, ...r) => {
      const on = seat();
      if (!on) return real.external.call(shell, u, ...r);
      if (/^(https?|mailto):/i.test(u)) on.out('browse', { u }); else H.o.say(`That opens on ${name()}.`);
      return Promise.resolve();
    };
    shell.showItemInFolder = (p) => {
      const on = seat();
      if (!on) return real.reveal.call(shell, p);
      const dir = [...H.saves.keys()].find((d) => p.startsWith(d + path.sep));
      if (dir) H.bring(on, dir).catch((e) => H.o.say(e.message)); else H.o.say(`It’s on ${name()}, in ${short(path.dirname(p))}`);
      return undefined;
    };
    shell.openPath = (p) => { if (!seat()) return real.openPath.call(shell, p); H.o.say(`It’s on ${name()}: ${short(p)}`); return Promise.resolve(''); };
  }
  // What was saved goes to where it was asked for on the other Mac.
  async bring(seat, dir) {
    const to = this.saves.get(dir), id = crypto.randomBytes(6).toString('hex');
    this.saves.delete(dir);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const files = walk(dir);
    for (const f of files) await sendFile(f, (x) => seat.ask('save-put', Object.assign(x, { id, to, rel: path.relative(dir, f) })));
    await seat.ask('save-show', { id });
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  // A notification on that device (seat), or on this Mac.
  note(o, seat) {
    if (!seat || !seat.on || !seat.link.isOpen) return notify(o);
    const n = new EventEmitter();
    n.show = () => { seat.ask('notify', { title: o.title, body: o.body }).then((clicked) => { if (clicked) seat.screen.run(() => n.emit('click')); }, () => {}); };
    n.close = () => {};
    return n;
  }
}
const sizeOf = (a) => [Math.max(400, a.w | 0), Math.max(300, a.h | 0)];

const CHUNK = 1 << 20;
async function sendFile(file, put) {
  const f = await fs.promises.open(file, 'r');
  try {
    let at = null;
    for (let first = true; ; first = false) {
      const b = Buffer.alloc(CHUNK), { bytesRead } = await f.read(b, 0, CHUNK);
      if (bytesRead || first) at = await put({ first, d: b.subarray(0, bytesRead).toString('base64') });
      if (bytesRead < CHUNK) return at;
    }
  } finally { await f.close(); }
}
module.exports = { Home, sendFile, real };
