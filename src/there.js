'use strict';
// Another Mac's Pylon, used here (that Mac's side is home.js; the connection, link.js): a window of
// its own with a view for each of that Pylon's, loading its pages from there and passing on what
// they ask. Nothing is kept here but the pages' own small settings (what's folded). When the
// connection drops the last screen stays, to read and to write in, and says since when (away); it goes on when it's back.
const { LIGHTS } = require('./lights');
const { app, BaseWindow, WebContentsView, Menu, session, shell, systemPreferences, nativeTheme } = require('electron');
const { notify } = require('./notify');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Link, pack, unpack } = require('./link');
const { real, sendFile } = require('./home');
const { keepTyped, typedIn } = require('./typed');
const DOCK = require('./dock');
const OUT = require('./app-out');
const { loadAgain } = require('./old-page');

const EARLY_MS = 5000; // said to a page not made here yet: kept this long
const KEEP_VIEWS = 10; // pages not on screen that stay as they are, for coming back to
const LOST_MS = 15000, GAP_MS = 15000; // how long it's tried when it opens; a gap, or a new start of Pylon there, that shows nothing: what a page asks waits for its end (ready)
const FRESH_MS = 4000; // after a new start of it, its pages as they were lie over the new ones at most this long, till those have drawn
const taskIn = (u) => { const m = /^browser:\/\/task\/\?(?:.*&)?id=([^&#]+)/.exec(u || ''); return m ? decodeURIComponent(m[1]) : ''; };
const HOLD_MS = 800; // the conversation before stays this long at most, as on that Mac itself (tabs-main.js, holdOver): what's asked goes over the relay
const isTalk = (x) => !!x && x.kind === 'page' && /^browser:\/\/task\/\?(?!.*float=1)/.test(x.url);
const HOP = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection']);

// o: { home: { id, name, key, room, relay, last, can (it takes what was written while it was off) }, waits (src/waits.js), files: { save(a) → a file to
//      write with, as the message box shows it, mine(path) (it's one of those), thumb(path, side), put }, bounds, partition (this Pylon's own, for its pages about the connection), bg() }
// 'waits' (what's written here and waits for that Mac changed: waits.list(task)), 'change', 'bye' (disconnected for good there), 'close' (its window was closed), 'reached' (its name), 'unreached' (it didn't answer as it opened)
class There extends EventEmitter {
  constructor(o) {
    super();
    this.o = o; this.home = o.home; this.waits = o.waits;
    this.views = new Map(); // its number there → { view, kind, n, url, files: paths dropped on it }
    this.kept = new Map(); // address → its answer, for this start of that Pylon
    this.state = 'opening'; // opening, on, lost, taken
    this.off = 0; // it's away for more than a gap: since when
    this.old = []; // its pages from before it started again, over the new ones for a moment
    this.saving = new Map();
    this.early = new Map(); // a page's number → what was said to it before it was made here
    this.partition = `persist:there-${o.home.id}`;
    this.served = new Set(); this.serve(this.partition);
    this.win = new BaseWindow({ ...(o.bounds || { width: 1440, height: 900 }), minWidth: 960, minHeight: 600, title: 'Pylon', backgroundColor: o.bg(), titleBarStyle: 'hiddenInset', trafficLightPosition: LIGHTS });
    this.win.on('resize', () => { this.size(); this.fitOver(); });
    this.win.on('focus', () => this.tell('focus', { on: true }));
    this.win.on('blur', () => this.tell('focus', { on: false }));
    this.win.on('close', (e) => { if (!this.ended) { e.preventDefault(); this.emit('close'); } });
    this.over = new WebContentsView({ webPreferences: { partition: o.partition, sandbox: true, contextIsolation: true, preload: path.join(__dirname, 'page-preload.js') } });
    this.over.setBackgroundColor('#00000000');
    this.win.contentView.addChildView(this.over);
    this.waits.use(this.link = new Link(Object.assign({ home: false }, o.home)));
    this.link.start();
    this.link.on('open', () => { if (this.state !== 'taken') this.take().catch((e) => console.error('There:', e.message)); });
    this.link.on('lost', () => { if (this.state === 'on') this.say('lost'); this.emit('needs', 0); });
    this.link.on('event', (n, d) => this.got(n, d));
    this.usedAt = 0;
    this.on('waits', () => this.sayOff());
    this.answers();
    this.say('opening');
  }
  tell(name, d) { if (this.link.isOpen && this.state === 'on') this.link.event(name, d); }
  size() { const [w, h] = this.win.getContentSize(); this.tell('size', { w, h }); }

  async take() {
    const [w, h] = this.win.getContentSize();
    // Only what the home had not saved: it took Pylon back while the connection was down.
    const loose = this.loose && this.views.size > 0;
    const r = await this.link.call('take', { w, h, boot: this.boot || '', focused: this.win.isFocused(), auto: !!this.was });
    if (r.taken) { this.by = r.taken; this.say('taken'); return; }
    const met = this.was;
    this.was = true;
    if (!r.again) {
      // Another start of it, or taken back there meanwhile: its pages begin again, once what was typed
      // in them is saved (a start has other pages: they're found by address, see ask).
      this.boot = r.boot;
      if (loose || this.unsent) {
        this.later = {}; this.state = 'on';
        try { const drafts = loose ? await this.settle() : this.unsent; this.unsent = null; await this.link.call('drafts', { drafts }); } catch (e) { console.error('There:', e.message); }
      }
      const had = this.at && this.views.get(this.at);
      if (met) this.stays();
      for (const id of [...this.views.keys()]) this.forget(id);
      // (Its numbers are other ones now: the page they were in is known by its address.)
      if (this.at) this.want = had && had.kind === 'page' ? { url: had.url, at: Date.now() } : null;
      this.at = this.page = 0;
      this.kept.clear(); this.early.clear();
      const s = this.later && this.later.s;
      this.later = null;
      if (!this.link.isOpen) { this.say('lost'); return; }
      if (s) this.scene(s);
    }
    this.loose = true;
    this.home.last = Date.now(); this.home.can = !!r.waits; this.asks = !!r.asks; // (an older one can't ask for an app)
    this.emit('reached', r.name);
    this.draws = !!r.drawn; // (an older Pylon doesn't say when a conversation has drawn)
    if (['light', 'dark', 'system'].includes(r.theme)) nativeTheme.themeSource = r.theme;
    this.say('on');
    this.away(0);
    for (const x of this.views.values()) if (x.kind === 'web' && !x.view.webContents.isDestroyed()) x.view.webContents.send('page:site', { again: true });
    if (this.o.said) { this.o.said = false; this.hello(); }
    if (r.again) for (const [v, x] of this.views) if (x.asked) { x.asked = false; this.tell('loaded', { v }); }
  }
  // Use it here, when it was taken there.
  again() { this.was = false; this.state = 'opening'; if (this.link.isOpen) return this.take(); this.say('opening'); return Promise.resolve(); }

  /* ---------- What's over it, and what it says while it's away ---------- */
  say(state) {
    clearTimeout(this.lostT); clearTimeout(this.gapT); clearTimeout(this.helloT); this.small = false;
    this.state = state;
    if (state === 'taken') DOCK.count('there', 0); // (what waits there isn't heard of any more; it's said again once it's back)
    if (state === 'opening') this.lostT = setTimeout(() => { if (!this.ended) this.emit('unreached'); }, LOST_MS);
    if (state === 'lost') { const at = Date.now(); this.gapT = setTimeout(() => this.away(at), GAP_MS); }
    this.cover();
    this.emit('change');
  }
  // It's away since then (0: back). Its last screen stays as it is; each page says what has changed for it (the event 'off', ui/app.js and
  // ui/pages/task.js): { name ('': it's there), since, cloud (it's the user's own there), task (the agent on screen, for the left panel), waits (what was written here to that one) }
  away(since) {
    const was = this.off;
    this.off = since;
    if (since) DOCK.count('there', 0);
    if (since || was) this.sayOff();
    const id = !since && this.picked;
    if (!since) this.picked = '';
    if (id) this.goTo(id);
  }
  offOf(x) {
    const id = x.kind === 'page' ? taskIn(x.url) : '';
    return { name: this.off ? this.home.name : '', since: this.off, cloud: !!this.home.cloud, ...(x.kind === 'shell' ? { task: this.picked || this.onTask() } : {}),
      waits: !id || !this.waits ? [] : this.waits.list(id).map((m) => (this.off || m.why ? m : Object.assign(m, { out: 'going' }))) }; // (in a gap it's only on its way)
  }
  onTask() { const i = this.last && this.last.list.find((y) => y.k === 'page' && isTalk(this.views.get(y.v))); return i ? taskIn(this.views.get(i.v).url) : ''; }
  // To its left panel: how it's called on this Mac when it's the user's own in the cloud, and whether another Pylon of theirs needs them.
  place(only) { for (const x of only ? [only] : this.views.values()) if (x.kind === 'shell' && !x.loading && !x.view.webContents.isDestroyed()) x.view.webContents.send('place', { cloud: this.home.cloud ? this.home.name : '', needs: this.o.elsewhere(), paused: this.o.paused() }); }
  sayOff(only) {
    for (const x of only ? [only] : this.views.values()) if (x.kind !== 'web' && !x.loading && !x.view.webContents.isDestroyed()) x.view.webContents.send(x.kind === 'shell' ? 'off' : 'page:off', this.offOf(x));
  }
  // Another agent, picked while it's away: as it was here last, if its page is still kept.
  pick(id) {
    const s = this.last, of = (v) => taskIn((this.views.get(v) || {}).url), to = [...this.views].find(([, x]) => isTalk(x) && taskIn(x.url) === id && x.drew);
    const on = s && s.list.find((i) => i.k === 'page' && isTalk(this.views.get(i.v)));
    if (!to || !on) { const u = this.shell('index.html'); if (u) u.send('side-toast', { text: `Opens when ${this.home.name} is on.` }); this.sayOff(); return null; }
    if (of(on.v) !== id) { this.picked = id; this.scene(Object.assign({}, s, { list: s.list.map((i) => (i === on ? Object.assign({}, on, { v: to[0], n: to[1].n, u: to[1].url }) : i)) })); this.sayOff(); }
    return null;
  }
  // Back: that Mac goes to it too. What it shows till then isn't drawn here.
  goTo(id) {
    const u = this.shell('index.html'), f = u && this.of(u);
    if (!f) return;
    const P = this.going = { id, s: null }, done = () => { if (this.going !== P) return; this.going = null; clearTimeout(t); if (P.s) this.scene(P.s); }, t = setTimeout(done, 3000);
    P.done = done;
    this.link.call('invoke', { v: f.v, ch: 'ui', cmd: 'open-task', arg: pack({ id, at: Date.now() }) }).catch(done);
  }
  // Pylon started again there: what's on screen stays over its new pages till they have drawn (scene, newer).
  stays() {
    const cv = this.win.contentView;
    for (const o of this.old.splice(0)) this.drop(o);
    for (const [v, x] of [...this.views]) if (x.kind !== 'web' && x.view.getVisible() && cv.children.includes(x.view)) { this.views.delete(v); this.old.push(x); }
    clearTimeout(this.oldT);
    this.oldT = setTimeout(() => this.newer(true), FRESH_MS);
  }
  async newer(now) {
    if (!this.old.length || this.looking) return;
    const l = [...this.views.values()].filter((x) => x.view.getVisible() && x.kind !== 'web');
    if (!now) {
      if (!l.some((x) => x.kind === 'page') || l.some((x) => x.loading || (this.draws && isTalk(x) && !x.drew))) return;
      this.looking = true;
      // (Two frames: they're on screen by then, not only in the page.)
      await Promise.race([Promise.all(l.map((x) => x.view.webContents.executeJavaScript('new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), 150)).then(() => 1)').catch(() => {}))), new Promise((r) => setTimeout(r, 1500))]);
      this.looking = false;
    }
    clearTimeout(this.oldT);
    for (const x of this.old.splice(0)) this.drop(x);
    this.hand();
  }
  drop(x) {
    try { this.win.contentView.removeChildView(x.view); } catch (e) { /* not there */ }
    if (!x.view.webContents.isDestroyed()) x.view.webContents.close();
  }
  // Over it: that it opens, or is in use elsewhere.
  cover() {
    const { state } = this, show = state === 'opening' || state === 'taken';
    if (this.ended) return;
    if (show) {
      this.over.webContents.loadURL(`browser://away/?state=${state}&name=${encodeURIComponent(this.home.name)}&by=${encodeURIComponent(this.by || '')}`).catch(() => {});
      this.over.setBackgroundColor(this.o.bg());
    }
    this.over.setVisible(show);
    this.fitOver();
    if (show && this.win.isFocused()) this.over.webContents.focus();
  }
  // “Connected to …”, for a moment, over what it shows: only as big as its words need.
  hello() {
    this.over.setBackgroundColor('#00000000');
    const wc = this.over.webContents;
    // (Not loadURL's promise: the page before this one, cut short, fails it.)
    const loaded = () => {
      if (!/[?&]state=connected\b/.test(wc.getURL())) return;
      wc.off('did-finish-load', loaded);
      if (this.state !== 'on' || this.ended) return;
      this.small = true; this.over.setVisible(true); this.fitOver();
      this.helloT = setTimeout(() => { if (!this.small || this.ended) return; this.small = false; this.over.setVisible(false); this.fitOver(); }, 4000);
    };
    wc.on('did-finish-load', loaded);
    wc.loadURL(`browser://away/?state=connected&name=${encodeURIComponent(this.home.name)}`).catch(() => {});
  }
  fitOver() {
    const [w, h] = this.win.getContentSize(), cv = this.win.contentView;
    this.over.setBounds(this.small ? { x: Math.round(w / 2 + 112 - 220), y: 44, width: 440, height: 110 } : { x: 0, y: 0, width: w, height: h });
    if (this.over.getVisible() && cv.children[cv.children.length - 1] !== this.over) cv.addChildView(this.over);
  }

  /* ---------- Its pages ---------- */
  // s: the workspace of an app's page that doesn't keep what it saves in the store all share, as the home says (app-stores.js).
  storeFor(s) {
    const ws = String(s || '').replace(/[^a-z0-9-]/g, '');
    if (!ws) return this.partition;
    const p = `${this.partition}-${ws}`;
    if (!this.served.has(p)) this.serve(p);
    return p;
  }
  serve(partition) {
    this.served.add(partition);
    const ses = session.fromPartition(partition);
    OUT.away(ses);
    const answer = async (req) => {
      const key = req.url.replace(/[?#].*$/, ''), was = req.method === 'GET' && this.kept.get(key);
      const back = (r) => new Response(r.status === 204 || r.status === 304 ? null : Buffer.from(r.body, 'base64'), { status: r.status, headers: r.headers.filter(([k]) => !HOP.has(k.toLowerCase())) });
      if (was) return back(was);
      const headers = {};
      for (const k of ['range', 'accept', 'content-type']) { const v = req.headers.get(k); if (v) headers[k] = v; }
      try {
        const r = await this.call('get', { url: req.url, headers });
        OUT.served(ses, req.url, (r.headers.find(([k]) => k.toLowerCase() === 'content-security-policy') || [])[1]);
        if (r.keep) this.kept.set(key, r);
        return back(r);
      } catch (e) { return new Response('', { status: 503 }); }
    };
    // (Made for the same Mac before, this start: the latest window answers.)
    for (const s of ['browser', 'app']) { if (ses.protocol.isProtocolHandled(s)) ses.protocol.unhandle(s); ses.protocol.handle(s, answer); }
    ses.setPermissionRequestHandler((wc, what, cb, d) => {
      const x = [...this.views.values()].find((y) => y.view.webContents === wc);
      if (!x) return cb(false);
      // An app's page: the user says so for that app, as on the home, which knows it and its workspace.
      if (what === 'media' && this.asks && /^app:/.test(wc.getURL())) {
        const media = ((d && d.mediaTypes) || []).filter((m) => ['audio', 'video'].includes(m)), here = (m) => systemPreferences.askForMediaAccess(m === 'video' ? 'camera' : 'microphone');
        this.call('may-use', { v: this.of(wc).v, media }).then(async (ok) => { for (const m of media) ok = ok && await here(m); cb(!!ok && media.length > 0); }).catch(() => cb(false));
        return undefined;
      }
      // Talk to Pylon: this Mac's microphone.
      if (what === 'media' && !((d && d.mediaTypes) || []).includes('video')) { systemPreferences.askForMediaAccess('microphone').then((ok) => cb(ok), () => cb(false)); return undefined; }
      return cb(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].includes(what));
    });
  }
  // While the connection is down for a moment, what a page asks waits for it.
  async call(fn, d) { await this.ready(fn); return this.link.call(fn, d); }
  async ready(fn) {
    for (const end = Date.now() + 60000; !this.ended && this.state !== 'taken' && Date.now() < end && !(this.link.isOpen && (this.state === 'on' || fn === 'take'));) { if (this.off) throw new Error(`${this.home.name} is ${this.home.cloud ? 'down' : 'offline'}.`); await new Promise((r) => setTimeout(r, 100)); }
  }
  of(wc) { for (const [v, x] of this.views) if (x.view.webContents === wc) return { v, x }; return null; }
  owns(wc) { return wc === this.over.webContents || [...this.views.values(), ...this.old].some((x) => x.view.webContents === wc); }
  async ask(wc, ch, cmd, arg) {
    const f = this.of(wc);
    if (!f) return null;
    const own = this.here(f.x, cmd, arg);
    if (own) return own;
    if (this.off && ch === 'ui' && cmd === 'open-task') return this.pick(String((arg && arg.id) || arg));
    const a = pack(await this.carry(f.x, arg));
    if (cmd === 'open-task' && ch === 'ui') this.went = { at: Date.now() }; // a click in the side panel
    await this.ready('invoke');
    // It started again: its pages have other numbers now. What's being saved goes by the page's address.
    const anew = f.x.boot !== this.boot;
    if (anew && !(this.later && ch === 'page' && f.x.kind === 'page')) throw new Error('Pylon started again there.');
    if (cmd === 'task-drawn') return this.drew(f.v, f.x);
    return unpack(await this.link.call('invoke', anew ? { url: f.x.url, ch, cmd, arg: a } : { v: f.v, ch, cmd, arg: a }));
  }
  // What a page writes to an agent while that Mac is off, and the files for it, stay here meanwhile (waits.js). → null: not one of these
  here(x, cmd, a) {
    const { waits: W, o: { files: F } } = this, off = !(this.link.isOpen && this.state === 'on'), one = a && typeof a === 'object' ? a : {}, mine = (l) => (Array.isArray(l) ? l : []).some((f) => F.mine(f));
    if (cmd === 'task-take-back' && W.has(one.qid)) return W.back(one.qid).then((r) => { for (const f of (r && r.files) || []) x.files.add(f); return r; });
    if (['attach-thumb', 'attach-full'].includes(cmd) && F.mine(a)) return F.thumb(a, cmd === 'attach-full' ? 2400 : 0);
    if (!this.home.can) return null;
    if (cmd === 'task-reply' && (off || mine(a.files) || W.first(String(a.id)))) return !!(String(a.text || '').trim() || (a.files || []).length) && !!W.say({ task: a.id, text: a.text, files: this.had(a.files) });
    if (cmd === 'task-answer' && ['answer', 'skip'].includes(a.choice) && a.q && (off || mine(a.files))) return !!W.say({ task: a.id, text: a.text, files: this.had(a.files), q: { id: a.q, choice: a.choice, picked: a.picked } });
    if (!off) return null;
    if (cmd === 'attach-add') return F.save(a);
    if (cmd === 'attach-pick') return real.open.call(require('electron').dialog, this.win, { title: 'Add files or photos', buttonLabel: 'Add', properties: ['openFile', 'multiSelections'] }).then((r) => Promise.all((r.canceled ? [] : r.filePaths.slice(0, 20)).map((p) => F.save({ path: p }).catch((e) => ({ error: e.message })))));
    return null;
  }
  // (A file that went over before that Mac was off is there, not here.)
  had(l) { const files = (Array.isArray(l) ? l : []).map(String); if (files.some((f) => !this.o.files.mine(f))) throw new Error(`Add the files again: ${this.home.name} is off, and they’re there.`); return files; }
  // A file dropped on a page is named by where it is on this Mac: it goes over, and the page's
  // request names where it is there.
  dropped(wc, p) { const f = this.of(wc); if (f && p) f.x.files.add(String(p)); }
  async carry(x, arg) {
    if (!x.files.size) return arg;
    const there = new Map();
    const walk = async (v) => {
      if (typeof v === 'string') {
        if (!x.files.has(v)) return v;
        if (!there.has(v)) there.set(v, (await this.send([v]))[0] || v);
        return there.get(v);
      }
      if (Array.isArray(v)) { const l = []; for (const y of v) l.push(await walk(y)); return l; }
      if (v && Object.getPrototypeOf(v) === Object.prototype) { const o = {}; for (const [k, y] of Object.entries(v)) o[k] = await walk(y); return o; }
      return v;
    };
    return walk(arg);
  }
  // Files of this Mac, to that one. Gives where each is there.
  async send(paths) {
    const out = [];
    for (const p of paths) {
      const id = crypto.randomBytes(6).toString('hex'), put = (x) => this.call('put', Object.assign({ id }, x));
      const go = async (from, rel) => {
        const st = await fs.promises.stat(from);
        if (st.isFile()) return sendFile(from, (x) => put(Object.assign(x, { rel })));
        if (!st.isDirectory()) return '';
        const at = await put({ rel, dir: true });
        for (const n of await fs.promises.readdir(from)) if (n !== '.DS_Store') await go(path.join(from, n), path.join(rel, n));
        return at;
      };
      out.push(await go(p, path.basename(p)));
    }
    return out;
  }

  /* ---------- What's on screen there ---------- */
  got(name, d) {
    if (name === 'bye') { this.emit('bye'); return; }
    if (name === 'taken') { if (this.state !== 'taken') { this.by = d.by; this.say('taken'); } return; }
    const x = d && d.v ? this.views.get(d.v) : null, wc = x && !x.view.webContents.isDestroyed() ? x.view.webContents : null;
    if (name === 'site') { if (wc && x.kind === 'web') { if (d.d) d.d = Buffer.from(d.d, 'base64'); wc.send('page:site', d); } return; }
    if (name === 'scene') this.scene(d);
    else if (name === 'send') {
      if (wc && !x.loading) wc.send(d.ch, ...unpack(d.a));
      else if (x) x.q.push(d);
      else { const l = this.early.get(d.v) || []; l.push(Object.assign({ at: Date.now() }, d)); this.early.set(d.v, l.slice(-200)); }
    }
    else if (name === 'pages') { const v = unpack(d.d); if (d.ch === 'design') { this.kept.clear(); this.css(); } for (const y of this.views.values()) if (y.kind === 'page' && !y.view.webContents.isDestroyed()) y.view.webContents.send('page:' + d.ch, v); }
    // back: a dialog closed, so to the page it was in before Pylon's own layer took it; gone or not known, to none.
    else if (name === 'focus' && d.back) { const p = this.views.get(this.page); if (p && p.view.getVisible()) { this.want = { v: this.page, at: Date.now() }; this.hand(); } }
    // from: only if it's in that view now (-1: in none yet). What they type elsewhere goes on there.
    else if (name === 'focus') { if (!d.from || d.from === (this.at || -1)) { this.want = { v: d.v, at: Date.now() }; this.hand(); } }
    else if (name === 'copy') { if (d.t) real.write.call(require('electron').clipboard, d.t); else real.clear.call(require('electron').clipboard); }
    else if (name === 'browse') { if (/^(https?|mailto):/i.test(d.u)) real.external.call(shell, d.u); }
    else if (name === 'theme') nativeTheme.themeSource = d.t;
    else if (name === 'badge') { DOCK.count('there', d.n); this.emit('needs', d.n); }
  }
  // Another conversation, not drawn yet: the one on screen stays over it until it has (task-drawn), or for HOLD_MS.
  hold(s) {
    const it = s.list.find((i) => i.k === 'page' && isTalk({ kind: 'page', url: i.u || '' })), x = it && this.views.get(it.v), h = this.held;
    if (!it || !this.draws || (x && x.drew)) { if (h) this.letGo(); this.front = it ? it.v : 0; return; }
    if (it.v === this.front) return;
    const was = h ? h.on : [...this.views].filter(([v, y]) => v !== it.v && y.kind !== 'shell' && y.view.getVisible()).map(([v]) => v);
    if (h) clearTimeout(h.timer);
    this.front = it.v; this.held = null;
    const on = was.filter((v) => v !== it.v && !s.list.some((i) => i.v === v));
    if (on.some((v) => isTalk(this.views.get(v)))) this.held = { v: it.v, on, timer: setTimeout(() => { if (this.went) this.went.late = true; this.letGo(it.v); }, HOLD_MS) };
    else for (const v of on) if (this.views.has(v)) this.views.get(v).view.setVisible(false);
  }
  // to: the one that's on screen now. It gets the keyboard if that was in one that goes (clicked meanwhile).
  letGo(to) {
    const h = this.held;
    if (!h) return;
    clearTimeout(h.timer); this.held = null;
    const keys = to && h.on.some((v) => { const x = this.views.get(v); return x && !x.view.webContents.isDestroyed() && x.view.webContents.isFocused(); });
    for (const v of h.on) { const x = this.views.get(v); if (x && !(this.shown || new Set()).has(v) && x.view.getVisible()) { x.view.setVisible(false); x.at = Date.now(); } }
    if (keys) { this.want = { v: to, at: Date.now() }; this.hand(); }
  }
  // A conversation has drawn: how long that took since the click goes to that Pylon's log.
  drew(v, x) {
    const kept = !!x.drew;
    x.drew = true;
    if (this.held && this.held.v === v) this.letGo(v);
    this.newer();
    const w = this.went;
    if (w && v === this.front) { this.went = null; this.tell('switched', { ms: Date.now() - w.at, kept, late: !!w.late }); }
    return { typed: typedIn(x) };
  }
  scene(s) {
    if (this.later) { this.later.s = s; return; }
    if (this.going) { this.going.s = s; if (s.list.some((i) => taskIn(i.u) === this.going.id)) this.going.done(); return; }
    this.last = s;
    this.hold(s);
    const want = [];
    // Pylon's own layer, always there: cards and the voice bar say themselves when they're to show.
    for (const it of s.shells || []) if (!this.views.has(it.v)) this.show(this.make(it), it);
    for (const it of s.list) {
      let x = this.views.get(it.v);
      if (x && x.store !== this.storeFor(it.s)) { this.forget(it.v); x = null; } // (another app in that tab, kept elsewhere)
      if (!x) x = this.make(it);
      this.show(x, it);
      want.push(x.view);
    }
    const on = this.shown = new Set(s.list.map((i) => i.v)), all = new Set(s.all), held = this.held ? this.held.on : [];
    for (const [v, x] of [...this.views]) {
      if (on.has(v)) continue;
      if (!all.has(v)) { this.forget(v); continue; }
      if (x.kind === 'shell') { if (this.win.contentView.children.includes(x.view)) this.win.contentView.removeChildView(x.view); continue; }
      if (x.view.getVisible() && !held.includes(v)) { x.view.setVisible(false); x.at = Date.now(); }
    }
    if (this.held) { const at = s.list.reduce((n, i, k) => (i.k === 'shell' ? n : k + 1), 0); want.splice(at, 0, ...held.filter((v) => !on.has(v) && this.views.has(v)).map((v) => this.views.get(v).view)); } // (under a card and the voice bar)
    const idle = [...this.views].filter(([v, x]) => !on.has(v) && !held.includes(v) && x.kind === 'page').sort((a, b) => b[1].at - a[1].at);
    for (const [v] of idle.slice(KEEP_VIEWS)) this.forget(v);
    const cv = this.win.contentView, kids = cv.children.filter((v) => want.includes(v));
    if (!(kids.length === want.length && kids.every((v, i) => v === want[i]))) for (const v of want) cv.addChildView(v);
    for (const x of this.old) cv.addChildView(x.view);
    this.fitOver();
    this.hand();
  }
  // Where the keyboard goes, as the home says: no view takes it by loading (an agent's page comes on screen too). One
  // that isn't here yet gets it when it is.
  hand() {
    const w = this.want, x = w && (w.url ? [...this.views.values()].find((y) => y.kind === 'page' && y.url === w.url) : this.views.get(w.v));
    if (w && Date.now() - w.at > EARLY_MS) { this.want = null; return; }
    if (!x || x.view.webContents.isDestroyed() || !x.view.getVisible()) return;
    this.want = null;
    if (this.win.isFocused()) x.view.webContents.focus();
  }
  make(it) {
    const web = it.k === 'web';
    const view = new WebContentsView({ webPreferences: { partition: web ? this.o.partition : this.storeFor(it.s), sandbox: true, contextIsolation: true, backgroundThrottling: false, focusOnNavigation: false, preload: path.join(__dirname, it.k === 'shell' ? 'preload.js' : 'page-preload.js') } });
    const x = { view, kind: it.k, store: this.storeFor(it.s), boot: this.boot, n: -1, url: '', files: new Set(), at: 0, loading: true, q: (this.early.get(it.v) || []).filter((d) => Date.now() - d.at < EARLY_MS) }, wc = view.webContents;
    this.views.set(it.v, x); this.early.delete(it.v);
    view.setBackgroundColor(it.k === 'shell' || /[?&]float=1/.test(it.u || '') || /^browser:\/\/comment\//.test(it.u || '') ? '#00000000' : this.o.bg());
    // Someone is using it: that Pylon then counts this Mac in, and tells it what needs them.
    wc.on('focus', () => { this.at = it.v; if (it.k !== 'shell') this.page = it.v; });
    wc.on('input-event', (e, input) => { if (input && /^(mouseDown|keyDown|rawKeyDown)$/.test(input.type)) this.want = null; if (input && /^(mouseDown|mouseWheel|keyDown|rawKeyDown)$/.test(input.type) && Date.now() - this.usedAt > 5000) { this.usedAt = Date.now(); this.tell('used', {}); } });
    if (web) return x;
    if (this.draws && isTalk({ kind: it.k, url: it.u || '' })) keepTyped(x, wc);
    wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { x.loading = true; x.drew = false; } });
    wc.on('did-finish-load', () => { x.loading = false; for (const d of x.q.splice(0)) wc.send(d.ch, ...unpack(d.a)); if (this.off || (this.waits && x.kind === 'page')) this.sayOff(x); this.place(x); this.newer(); });
    wc.on('will-navigate', (e) => { e.preventDefault(); if (it.k === 'page' && OUT.may(wc, e.url, e.initiator)) this.tell('nav', { v: it.v, url: e.url }); });
    wc.setWindowOpenHandler(({ url }) => { if (OUT.may(wc, url)) this.tell('open', { v: it.v, url }); return { action: 'deny' }; });
    wc.on('did-navigate-in-page', (e, url, main) => { if (main && it.k === 'page' && url !== x.url) { x.url = url; this.tell('inpage', { v: it.v, url }); } });
    wc.on('page-title-updated', (e, title) => { if (it.k === 'page') this.tell('title', { v: it.v, title }); });
    wc.on('did-finish-load', () => { if (it.k !== 'shell') return; if (this.state === 'on') this.tell('loaded', { v: it.v }); else x.asked = true; });
    if (it.k === 'shell') wc.on('dom-ready', () => this.css(x));
    wc.on('render-process-gone', (e, g) => { if (g.reason !== 'clean-exit' && !wc.isDestroyed()) setTimeout(() => { if (wc.isDestroyed()) return; const had = this.at; wc.once('did-navigate', () => { this.want = { v: had, at: Date.now() }; this.hand(); }); wc.reload(); }, 500); });
    wc.on('context-menu', (e, p) => {
      const m = [];
      if (p.linkURL) m.push({ label: 'Copy link address', click: () => real.write.call(require('electron').clipboard, p.linkURL) }, { type: 'separator' });
      if (p.isEditable) m.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }); else if (p.selectionText) m.push({ role: 'copy' });
      if (m.length) Menu.buildFromTemplate(m).popup({ window: this.win, here: true });
    });
    return x;
  }
  show(x, it) {
    const [a, b, w, h] = it.b, o = x.view.getBounds();
    if (o.x !== a || o.y !== b || o.width !== w || o.height !== h) x.view.setBounds({ x: a, y: b, width: w, height: h });
    if (x.r !== it.r) { x.r = it.r; if (typeof x.view.setBorderRadius === 'function') x.view.setBorderRadius(it.r || 0); }
    const wc = x.view.webContents;
    if (it.k === 'shell') { if (x.n < 0) { x.n = 0; wc.loadURL(`browser://shell/${it.f}`).catch(() => {}); } }
    else if (it.k === 'web') {
      // (Its address there isn't in this one: it changes as the site is used, and this page stays.)
      const url = `browser://site/?state=web&by=${encodeURIComponent(this.home.name)}&what=${encodeURIComponent(it.what || '')}&back=${it.back ? 1 : ''}`;
      if (!x.url) { x.url = url; wc.loadURL(url).catch(() => {}); }
    } else {
      // An app's page that loads again (its files changed) shows what it showed until the new one is drawn, as on the home.
      const again = x.n >= 0 && x.url === it.u && /^app:/.test(it.u);
      if (x.n !== it.n) { x.n = it.n; x.url = it.u; x.files.clear(); if (again) { x.loading = true; loadAgain(wc, x.view.getVisible()); } else wc.loadURL(it.u).catch(() => {}); }
      if (x.z !== it.z) { x.z = it.z; wc.setZoomFactor(it.z || 1); }
    }
    if (!x.view.getVisible()) x.view.setVisible(true);
  }
  forget(v) {
    const x = this.views.get(v);
    if (!x) return;
    if (this.at === v && !this.want) this.want = { v, at: Date.now() }; // (made again: it has it again)
    this.views.delete(v);
    try { this.win.contentView.removeChildView(x.view); } catch (e) { /* not there */ }
    if (!x.view.webContents.isDestroyed()) x.view.webContents.close();
  }
  // A website of the home's, looked at and used here (ui/pages/site.js): looking is asked for, and lasts while it's on
  // screen; what's done on it goes at once or not at all.
  site(wc, cmd, a) {
    const f = this.of(wc);
    if (!f || f.x.kind !== 'web') return null;
    if (cmd === 'site-on') return this.link.call('site-on', { v: f.v, g: a.g, k: a.k });
    if (cmd === 'site-do' && this.state === 'on') this.link.loose('site', { v: f.v, g: a.g, l: a.l, drew: a.drew });
    return true;
  }
  // The design system's styles, in Pylon's own layer (its pages link them).
  async css(only) {
    const l = only ? [only] : [...this.views.values()].filter((x) => x.kind === 'shell');
    const text = l.length ? await this.call('css').catch(() => '') : '';
    for (const x of l) { if (x.view.webContents.isDestroyed()) continue; const old = x.css; try { x.css = await x.view.webContents.insertCSS(text); if (old) x.view.webContents.removeInsertedCSS(old).catch(() => {}); } catch (e) { /* it's loading again */ } }
  }
  shell(file) { const [x] = [...this.views.values()].filter((y) => y.kind === 'shell' && y.view.webContents.getURL().includes(file)); return x ? x.view.webContents : null; }

  /* ---------- What that Pylon asks of this Mac ---------- */
  answers() {
    const l = this.link, { dialog, clipboard } = require('electron');
    const page = (v) => { const x = this.views.get(v); if (!x || x.view.webContents.isDestroyed()) throw new Error('Not shown'); return x.view.webContents; };
    l.handle('exec', (a) => (a.w ? page(a.v).executeJavaScriptInIsolatedWorld(a.w, [{ code: a.code }]) : page(a.v).executeJavaScript(a.code, a.g)));
    l.handle('shot', async (a) => (await page(a.v).capturePage(a.r || undefined)).toPNG().toString('base64'));
    l.handle('settle', async (a) => {
      const d = await this.settle();
      this.loose = false;
      if (a && a.off) this.unsent = d; // it starts again with none of its pages: given back then
      // It's closing: looked for anew rather than waited for.
      if (a && a.off) { this.say('lost'); setTimeout(() => this.link.lose(), 500); }
      return d;
    });
    l.handle('popup', (a) => new Promise((done) => {
      let got = null;
      const tpl = (items) => items.map((i) => (i.t === 'separator' ? { type: 'separator' } : i.r && i.r !== 'undefined' ? { role: i.r, label: i.l || undefined } : { label: i.l, type: i.s ? 'submenu' : i.t, enabled: i.e, checked: i.c, accelerator: i.a || undefined, registerAccelerator: false, submenu: i.s ? tpl(i.s) : undefined, click: () => { got = i.p; } }));
      Menu.buildFromTemplate(tpl(a.items)).popup({ window: this.win, x: a.x, y: a.y, here: true, callback: () => setTimeout(() => done(got), 80) });
    }));
    l.handle('open-files', async (o) => {
      const r = await real.open.call(dialog, this.win, o);
      return { canceled: r.canceled, filePaths: r.canceled ? [] : await this.send(r.filePaths) };
    });
    l.handle('save-file', async (o) => {
      const r = await real.save.call(dialog, this.win, Object.assign(o, { defaultPath: path.join(app.getPath('downloads'), path.basename(String(o.defaultPath || 'File'))) }));
      if (!r.canceled && r.filePath) this.saving.set(r.filePath, []);
      return { canceled: r.canceled, filePath: r.filePath };
    });
    // Only where the user just chose to save, and beside it (an export of several files).
    l.handle('save-put', async (a) => {
      if (!this.saving.has(a.to)) throw new Error('Not asked for');
      const dir = path.dirname(a.to), to = path.join(dir, path.normalize(String(a.rel)));
      if (!to.startsWith(dir + path.sep)) throw new Error('Not allowed');
      const got = this.saving.get(a.to);
      if (!a.first && !got.includes(to)) throw new Error('Not asked for');
      if (a.first) {
        // Another of that name (the one asked about aside) stays.
        if (to !== a.to && fs.existsSync(to)) throw new Error(`There’s already a file “${path.basename(to)}” there.`);
        await fs.promises.mkdir(path.dirname(to), { recursive: true });
        got.push(to);
      }
      this.saveIds = this.saveIds || new Map(); this.saveIds.set(a.id, a.to);
      await (a.first ? fs.promises.writeFile : fs.promises.appendFile)(to, Buffer.from(a.d, 'base64'));
      return true;
    });
    l.handle('save-show', (a) => { const to = this.saveIds && this.saveIds.get(a.id), got = to && this.saving.get(to); if (got && got[0]) real.reveal.call(shell, got[0]); this.saving.delete(to); return true; });
    l.handle('box', async (o) => { const r = await real.box.call(dialog, this.win, o); return { response: r.response, checkboxChecked: r.checkboxChecked }; });
    l.handle('paste', () => real.read.call(clipboard));
    l.handle('notify', (o) => new Promise((done) => {
      const n = notify({ title: String(o.title || '').slice(0, 120), body: String(o.body || '').slice(0, 240) });
      n.on('click', () => { this.win.show(); this.win.focus(); done(true); });
      n.on('close', () => done(false));
      setTimeout(() => done(false), 10 * 60000);
      n.show();
    }));
  }
  // What's typed and not saved yet, saved before it's shown somewhere else; messages not sent yet, given.
  async settle() {
    await Promise.all([...this.views.values()].filter((x) => x.kind === 'page' && !x.view.webContents.isDestroyed())
      .map((x) => Promise.race([x.view.webContents.executeJavaScript('window.pylonLeave && window.pylonLeave().then(() => 1)').catch(() => {}), new Promise((r) => setTimeout(r, 3000))])));
    const out = [];
    for (const x of this.views.values()) if (x.kind === 'page' && !x.view.webContents.isDestroyed()) { const text = await x.view.webContents.executeJavaScript('window.pylonDraft ? window.pylonDraft() : null').catch(() => null); if (text !== null && text !== undefined) out.push({ url: x.url, text: String(text) }); }
    return out;
  }
  // The other Pylon goes on alone.
  async end() {
    if (this.ended) return;
    if (this.link.isOpen && this.state === 'on') { const drafts = await this.settle(); await Promise.race([this.link.call('leave', { drafts }).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]); }
    this.ended = true;
    DOCK.count('there', 0);
    for (const t of [this.lostT, this.gapT, this.helloT, this.oldT]) clearTimeout(t);
    this.link.end();
    if (!this.win.isDestroyed()) this.win.destroy();
    for (const x of [...this.views.values(), ...this.old, { view: this.over }]) if (!x.view.webContents.isDestroyed()) x.view.webContents.close();
    this.views.clear();
  }
}
module.exports = { There };
