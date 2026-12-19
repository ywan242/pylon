'use strict';
// This Mac's Pylon, used from another Mac (the other side is there.js; the connection, link.js).
//
// Pylon's window is a pile of views: its own layer, the page on show, the one beside it, cards. While
// another Mac uses it, that Mac has a view for each of Pylon's own (not websites), showing the same
// page, at the same place. What a page there asks comes here and is done as if this Mac's copy had
// asked; what Pylon tells a page goes there instead of to the copy here. The copies here are asleep
// (what they ask isn't done): two awake would both save, both answer. They load again when this Mac
// is used again. The Mac's own things (menus, file windows, the clipboard, notifications) show there.
// Agents, files and everything behind it go on here as ever.
const { app, BaseWindow, WebContentsView, Menu, dialog, clipboard, shell, webContents, nativeImage, Notification } = require('electron');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { Link, pack, unpack } = require('./link');

const TICK = 40; // how often what's on screen is looked at, while it's used from another Mac
const TMP = path.join(os.tmpdir(), 'pylon-there');
const real = { popup: Menu.prototype.popup, open: dialog.showOpenDialog, save: dialog.showSaveDialog, box: dialog.showMessageBox,
  write: clipboard.writeText, read: clipboard.readText, clear: clipboard.clear, external: shell.openExternal, reveal: shell.showItemInFolder, openPath: shell.openPath };

// o: { win, views() → [{ wc, view, kind: 'shell' | 'page', file }] (Pylon's own, in the window), radius(view), invoke(channel, e, cmd, arg),
//      get(scheme, request) → Response, name(), layout(), settle() (before it goes there), back(pages) (here again: those load anew), fresh(wc) (a layer's page loaded there),
//      focused(on), open(url, wc), say(text), webBack(wc), busyHere() (someone at this Mac now),
//      pageFor(url) (the page at that address, opened behind when there's none) }
class Home extends EventEmitter {
  constructor(o) {
    super();
    this.o = o;
    this.boot = crypto.randomBytes(8).toString('hex'); // views' numbers are this start's
    this.links = new Map(); // device id → Link
    this.user = null; // { id, name, link, size, focused } while a device uses it
    this.nav = new Map(); // webContents id → { n: loads so far, url }
    this.hold = []; // said while the connection was lost, for when it's back
    this.saves = new Map(); // a folder here → where on the other Mac its files go
    this.cover = null;
    this.sentOver = new Set(); // addresses of messages being written here when it was taken
    this.left = new Set(); // devices it was taken back from
    this.waits = [];
    this.held = new Map(); // a page's address → a message being written in it
    this.slept = new Set(); // pages used there since it was taken
    app.on('web-contents-created', (e, wc) => this.watch(wc));
    this.patch();
    fs.promises.rm(TMP, { recursive: true, force: true }).catch(() => {});
  }

  /* ---------- Which views ---------- */
  mine(wc) { return this.o.views().find((v) => v.wc === wc) || null; }
  // Used from the other Mac: this one's copy is asleep.
  // (Kept until this Mac is used again and its pages load anew: Electron complains of one it loses.)
  unanswered() { return new Promise((r) => { this.waits.push(r); }); }
  // One not on screen since it was taken goes on here: nothing of it is there yet.
  asleep(wc) {
    if (!this.user || wc.isDestroyed()) return false;
    const v = this.mine(wc);
    if (!v) return false;
    if (v.kind === 'shell' || this.slept.has(wc)) return true;
    if (!v.view || !v.view.getVisible()) return false;
    this.slept.add(wc);
    return true;
  }
  watch(wc) {
    const id = wc.id, st = { n: 0, url: '' };
    this.nav.set(id, st);
    wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { st.n++; st.url = d.url; } else if (d.isMainFrame) st.url = d.url; });
    wc.on('did-navigate-in-page', (e, url, main) => { if (main) st.url = url; });
    wc.once('destroyed', () => this.nav.delete(id));
    const send = wc.send.bind(wc), focus = wc.focus.bind(wc), exec = wc.executeJavaScript.bind(wc), iso = wc.executeJavaScriptInIsolatedWorld.bind(wc), shot = wc.capturePage.bind(wc);
    wc.send = (ch, ...a) => { if (this.asleep(wc)) this.out('send', { v: id, ch, a: pack(a) }); else send(ch, ...a); };
    wc.focus = () => { if (this.asleep(wc)) this.out('focus', { v: id }); else focus(); };
    wc.executeJavaScript = (code, g) => (this.asleep(wc) ? this.ask('exec', { v: id, code, g: !!g }).catch(() => exec(code, g)) : exec(code, g));
    wc.executeJavaScriptInIsolatedWorld = (w, s, g) => (this.asleep(wc) ? this.ask('exec', { v: id, w, code: s.map((x) => x.code).join('\n;') }).catch(() => iso(w, s, g)) : iso(w, s, g));
    wc.capturePage = (r, x) => (this.asleep(wc) ? this.ask('shot', { v: id, r }).then((d) => nativeImage.createFromBuffer(Buffer.from(d, 'base64')), () => shot(r, x)) : shot(r, x));
  }

  /* ---------- Devices ---------- */
  add(d) {
    const l = new Link({ key: d.key, room: d.room, relay: d.relay, home: true });
    this.links.set(d.id, l);
    const using = (fn) => (a) => { if (!this.user || this.user.id !== d.id) throw new Error(`Pylon is in use on ${this.o.name()}.`); return fn(a); };
    l.handle('take', (a) => this.take(d, l, a || {}));
    l.handle('leave', (a) => { if (this.user && this.user.id === d.id) { this.drafts(a && a.drafts); this.drop(false); } return true; });
    l.handle('invoke', using((a) => this.invoke(a)));
    l.handle('get', using((a) => this.get(a)));
    l.handle('drafts', using((a) => { this.drafts(a.drafts); return true; }));
    l.handle('css', using(() => this.o.css()));
    l.handle('put', using((a) => this.put(a)));
    l.on('event', (name, a) => {
      if (!this.user || this.user.id !== d.id) return;
      const wc = a && a.v ? webContents.fromId(a.v) : null, v = wc && this.mine(wc);
      if (name === 'size') { this.user.size = [Math.max(400, a.w | 0), Math.max(300, a.h | 0)]; this.o.layout(); }
      else if (name === 'focus') { this.user.focused = !!a.on; this.o.focused(!!a.on); }
      else if (name === 'menu') this.emit('menu', a.path);
      else if (name === 'webback' && wc) this.o.webBack(wc);
      else if (!v) return;
      else if (name === 'loaded') this.o.fresh(wc);
      else if (name === 'title') wc.emit('page-title-updated', { preventDefault() {} }, String(a.title), true);
      else if (name === 'nav') wc.loadURL(String(a.url)).catch(() => {});
      else if (name === 'open') this.o.open(String(a.url), wc);
      else if (name === 'inpage') { const st = this.nav.get(wc.id), url = String(a.url); if (st) st.url = url; const f = wc.mainFrame; if (f) f.executeJavaScript(`history.replaceState(history.state, '', ${JSON.stringify(url)})`).catch(() => {}); }
    });
    l.on('open', () => {
      if (!this.user || this.user.id !== d.id) return;
      const held = this.hold; this.hold = []; this.last = '';
      for (const [n, x] of held) l.event(n, x);
    });
    // Its place on the relay went (the relay lost it): made again, so the device finds it.
    l.room.on('gone', () => l.room.make(d.owner).catch(() => {}));
    l.start();
    return l;
  }
  // Pylon quits: what's typed there is saved, and it knows at once (it waits for the next start).
  async quit() {
    this.quitting = true;
    const on = this.user;
    if (on && on.link.isOpen) await Promise.race([on.link.call('settle', { off: true }).then((l) => this.drafts(l), () => {}), new Promise((r) => setTimeout(r, 4000))]);
    for (const l of this.links.values()) l.end();
  }
  remove(d) {
    const l = this.links.get(d.id);
    if (this.user && this.user.id === d.id) this.drop(false);
    this.links.delete(d.id);
    if (!l) return;
    l.event('bye', {});
    setTimeout(() => l.end(d.owner), 1500);
  }

  /* ---------- There, and back ---------- */
  async take(d, link, a) {
    if (this.quitting) throw new Error('Pylon is closing there.');
    // Its connection came back by itself: not when Pylon was taken here, or by another, meanwhile.
    const taken = a.auto && (this.user && this.user.id !== d.id ? this.user.name : !this.user && (this.left.has(d.id) || this.o.busyHere()) ? this.o.name() : '');
    if (taken) return { taken };
    this.left.delete(d.id);
    if (this.user && this.user.id !== d.id) { const was = this.user; await this.saved(was); was.link.event('taken', { by: d.name }); this.left.add(was.id); }
    // What's typed here and not saved yet is saved first.
    if (!this.user) { await this.o.settle(); this.sentOver = new Set(this.held.keys()); }
    const again = this.user && this.user.id === d.id && a.boot === this.boot;
    this.user = { id: d.id, name: d.name, link, size: [Math.max(400, a.w | 0), Math.max(300, a.h | 0)], focused: !!a.focused };
    if (!again) this.hold = [];
    this.last = '';
    this.covered();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.look(), TICK);
    this.o.layout();
    this.emit('change');
    return { boot: this.boot, again, name: this.o.name(), theme: this.o.theme(), version: app.getVersion() };
  }
  // Messages being written there, for their pages here (or on the next Mac).
  // By the page's address: after a new start its number is another's.
  urlOf(wc) { return (this.nav.get(wc.id) || { url: '' }).url; }
  drafts(l) { for (const x of Array.isArray(l) ? l : []) { this.sentOver.delete(String(x.url)); if (x.text) this.held.set(String(x.url), String(x.text)); else this.held.delete(String(x.url)); } }
  draft(wc) { const u = this.urlOf(wc), t = this.held.get(u) || ''; this.held.delete(u); return t; }
  async saved(on) { if (on.link.isOpen) this.drafts(await Promise.race([on.link.call('settle').catch(() => []), new Promise((r) => setTimeout(r, 4000))])); }
  // save: what's typed there is saved first (“Use it here”).
  async drop(save) {
    const on = this.user;
    if (!on) return;
    if (save) {
      await this.saved(on);
      if (this.user !== on) return;
      on.link.event('taken', { by: this.o.name() });
      this.left.add(on.id); // it may not have heard: it only comes back by being asked to
    }
    this.user = null;
    this.waits = [];
    this.hold = [];
    clearInterval(this.timer);
    if (this.cover) { try { this.o.win().contentView.removeChildView(this.cover); this.cover.webContents.close(); } catch (e) { /* went already */ } this.cover = null; }
    const slept = [...this.slept, ...this.o.views().filter((v) => v.kind === 'shell').map((v) => v.wc)];
    // What went over from here and was never opened there: its page here still has it, and may have
    // changed when it's next needed.
    const went = new Set([...this.slept].filter((wc) => !wc.isDestroyed()).map((wc) => this.urlOf(wc)));
    for (const u of this.sentOver) if (!went.has(u)) this.held.delete(u);
    this.sentOver.clear();
    this.slept.clear();
    this.o.back(slept);
    this.emit('change');
  }
  // Who connected with a link, said over the cover until it's closed there (devices.js, notice).
  notice() { const n = this.o.notice && this.o.notice(); return n ? `&link=${encodeURIComponent(n.name)}` : ''; }
  covered() {
    const win = this.o.win();
    const url = `browser://away/?state=taken&by=${encodeURIComponent(this.user.name)}&here=1${this.notice()}`;
    if (!this.cover) {
      this.cover = new WebContentsView({ webPreferences: { partition: this.o.partition, sandbox: true, contextIsolation: true, preload: path.join(__dirname, 'page-preload.js') } });
      this.cover.setBackgroundColor(this.o.bg());
      const fit = () => { if (!this.cover || win.isDestroyed()) return; const [w, h] = win.getContentSize(); this.cover.setBounds({ x: 0, y: 0, width: w, height: h }); };
      if (!this.fit) win.on('resize', this.fit = () => fit());
      fit();
    }
    this.cover.webContents.loadURL(url).catch(() => {});
    this.onTop();
  }
  // Whatever Pylon puts in the window goes under the cover.
  onTop() { const cv = this.o.win().contentView; if (this.cover && cv.children[cv.children.length - 1] !== this.cover) cv.addChildView(this.cover); }

  /* ---------- What's on screen ---------- */
  look() {
    const win = this.o.win();
    if (!this.user || win.isDestroyed()) return;
    this.onTop();
    if (!this.user.link.isOpen) return;
    const mine = new Map(this.o.views().map((v) => [v.wc, v])), list = [];
    const walk = (parent, x, y) => {
      for (const v of parent.children) {
        if (v === this.cover || !v.webContents || v.webContents.isDestroyed() || !v.getVisible()) continue;
        const b = v.getBounds(), wc = v.webContents, m = mine.get(wc), st = this.nav.get(wc.id) || { n: 0, url: '' };
        if (!b.width || !b.height) continue;
        const it = { v: wc.id, k: m ? m.kind : 'web', b: [x + b.x, y + b.y, b.width, b.height], r: this.o.radius(v) };
        if (m && m.kind === 'shell') it.f = m.file;
        else if (m) { it.u = st.url; it.n = st.n; it.z = Math.round((wc.getZoomFactor() || 1) * 1000) / 1000; } else Object.assign(it, this.o.site(wc));
        if (m && m.kind !== 'shell' && !/^(browser|app):/.test(st.url)) continue;
        if (m) this.asleep(wc);
        list.push(it);
        walk(v, x + b.x, y + b.y);
      }
    };
    walk(win.contentView, 0, 0);
    // The layer's own views, on screen or not: cards ask for their place from there.
    const shells = [...mine.values()].filter((m) => m.kind === 'shell').map((m) => { const b = m.view.getBounds(); return { v: m.wc.id, k: 'shell', f: m.file, b: [b.x, b.y, b.width || 480, b.height || 400], r: 0 }; });
    const s = JSON.stringify({ list, shells, all: [...mine.keys()].map((wc) => wc.id) });
    if (s === this.last) return;
    this.last = s;
    this.user.link.event('scene', JSON.parse(s));
  }
  out(name, d) {
    if (!this.user) return;
    if (this.user.link.isOpen) { this.user.link.event(name, d); return; }
    // Lost for a while: the last of each state, the rest in order.
    if (name === 'pages' && d.ch !== 'term') this.hold = this.hold.filter(([n, x]) => !(n === name && x.ch === d.ch && JSON.stringify(x.d) === JSON.stringify(d.d)));
    if (name === 'send' && d.ch === 'pyl') this.hold = this.hold.filter(([n, x]) => !(n === name && x.ch === d.ch && x.v === d.v));
    this.hold.push([name, d]);
    if (this.hold.length > 5000) this.hold.shift();
  }
  ask(fn, d) { return this.user && this.user.link.isOpen ? this.user.link.call(fn, d) : Promise.reject(new Error('The connection was lost.')); }
  // To all of Pylon's pages: once over the connection.
  pages(ch, data) { if (!this.user) return false; this.out('pages', { ch, d: pack(data) }); return true; }

  /* ---------- What a page there asks ---------- */
  async invoke(a) {
    // url: what was typed before this start, in a page by that address (there.js, take).
    const wc = a.url ? await this.o.pageFor(String(a.url)) : webContents.fromId(Number(a.v));
    if (!['ui', 'page', 'app'].includes(a.ch)) throw new Error('Not allowed');
    if (!wc || !this.mine(wc)) return pack(null); // closed here meanwhile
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
    const root = path.join(TMP, 'in-' + id), to = path.join(root, rel);
    if (!id || !to.startsWith(root + path.sep)) throw new Error('Not allowed');
    if (a.dir) { await fs.promises.mkdir(to, { recursive: true }); return to; }
    await fs.promises.mkdir(path.dirname(to), { recursive: true });
    await (a.first ? fs.promises.writeFile : fs.promises.appendFile)(to, Buffer.from(String(a.d || ''), 'base64'));
    return to;
  }

  /* ---------- The Mac's own things, shown there ---------- */
  patch() {
    const H = this;
    Menu.prototype.popup = function popup(opt) {
      if (!H.user || (opt && opt.here)) return real.popup.call(this, opt);
      const flat = (items, at) => items.map((i, n) => ({ t: i.type, l: i.label, e: i.enabled, c: i.checked, r: i.role || '', a: i.accelerator ? String(i.accelerator) : '', p: at.concat(n), s: i.submenu ? flat(i.submenu.items, at.concat(n)) : undefined }));
      const o = opt || {};
      H.ask('popup', { items: flat(this.items, []), x: o.x, y: o.y }).then((p) => {
        let it = null, items = this.items;
        for (const n of p || []) { it = items[n]; items = it && it.submenu ? it.submenu.items : []; }
        if (it && it.enabled) it.click();
        if (o.callback) o.callback();
      }, () => { if (o.callback) o.callback(); });
    };
    const opts = (a) => a.find((x) => x && typeof x === 'object' && !(x instanceof BaseWindow)) || {};
    const clean = (o) => { const { signal, icon, ...r } = o; return r; };
    dialog.showOpenDialog = (...a) => {
      if (!H.user) return real.open.apply(dialog, a);
      const o = clean(opts(a));
      // A key stays on the Mac it's on: only its path is kept, and that has to be here.
      if (/\.ssh/.test(String(o.defaultPath || ''))) return Promise.reject(new Error(`Choose the key on ${H.o.name()}: it stays there.`));
      delete o.defaultPath;
      return H.ask('open-files', o);
    };
    dialog.showSaveDialog = async (...a) => {
      if (!H.user) return real.save.apply(dialog, a);
      const o = clean(opts(a)), name = path.basename(String(o.defaultPath || 'File'));
      const r = await H.ask('save-file', Object.assign(o, { defaultPath: name }));
      if (r.canceled || !r.filePath) return { canceled: true, filePath: '' };
      // Written here first; it goes there when it's shown (shell.showItemInFolder, below).
      const dir = path.join(TMP, 'out-' + crypto.randomBytes(6).toString('hex'));
      fs.mkdirSync(dir, { recursive: true });
      H.saves.set(dir, r.filePath);
      return { canceled: false, filePath: path.join(dir, path.basename(r.filePath)) };
    };
    dialog.showMessageBox = (...a) => (H.user ? H.ask('box', clean(opts(a))).catch(() => ({ response: opts(a).cancelId || 0, checkboxChecked: false })) : real.box.apply(dialog, a));
    clipboard.writeText = (t, ...r) => { if (H.user) { H.out('copy', { t: String(t) }); return undefined; } return real.write.call(clipboard, t, ...r); };
    clipboard.readText = (...r) => (H.user ? H.ask('paste') : real.read.call(clipboard, ...r));
    clipboard.clear = (...r) => { if (H.user) { H.out('copy', { t: '' }); return undefined; } return real.clear.call(clipboard, ...r); };
    const name = () => H.o.name(), short = (p) => String(p).replace(os.homedir(), '~');
    shell.openExternal = (u, ...r) => {
      if (!H.user) return real.external.call(shell, u, ...r);
      if (/^(https?|mailto):/i.test(u)) H.out('browse', { u }); else H.o.say(`That opens on ${name()}.`);
      return Promise.resolve();
    };
    shell.showItemInFolder = (p) => {
      if (!H.user) return real.reveal.call(shell, p);
      const dir = [...H.saves.keys()].find((d) => p.startsWith(d + path.sep));
      if (dir) H.bring(dir).catch((e) => H.o.say(e.message)); else H.o.say(`It’s on ${name()}, in ${short(path.dirname(p))}`);
      return undefined;
    };
    shell.openPath = (p) => { if (!H.user) return real.openPath.call(shell, p); H.o.say(`It’s on ${name()}: ${short(p)}`); return Promise.resolve(''); };
  }
  // What was saved goes to where it was asked for on the other Mac.
  async bring(dir) {
    const to = this.saves.get(dir), id = crypto.randomBytes(6).toString('hex');
    this.saves.delete(dir);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const files = walk(dir);
    for (const f of files) await sendFile(f, (x) => this.ask('save-put', Object.assign(x, { id, to, rel: path.relative(dir, f) })));
    await this.ask('save-show', { id });
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  note(o) {
    if (!this.user || !this.user.link.isOpen) return new Notification(o);
    const n = new EventEmitter();
    n.show = () => { this.ask('notify', { title: o.title, body: o.body }).then((clicked) => { if (clicked) n.emit('click'); }, () => {}); };
    n.close = () => {};
    return n;
  }
}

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
