'use strict';
// A website of this Mac, shown and used on another device (the device's side: there.js and ui/pages/site.js). The page
// stays here: Chromium hands over each new picture of it, what changed in it goes over the sealed link, and the clicks and
// keys that come back go into the page as real ones. Only while the device looks at it.
//
// No debugger is needed for it, so a tab Pylon leaves alone (manual, tabs.js) works the same. Nothing typed is kept or
// logged, and no agent gets a picture or a word by this way: what they may see of a tab is judged where it always is.
const { BaseWindow, Menu, dialog } = require('electron');

// On a server nobody sits at the screen: the window takes the keyboard, and a page left alone shows where it writes.
const ALONE = process.platform === 'linux';
// Pictures on their way at once: enough for a line where each takes a while, few enough to stay now. How many bytes, the line
// says itself (Viewer.line): 250 KB at least, 1 MB at most.
const FLY = 20, FLY_LEAST = 250e3, FLY_MOST = 1e6;
const EVERY = 45; // while much of it moves (a scroll): 20 a second. A picture takes some 10 ms to make, on Pylon's own thread.
const SCROLLS = 150; // no turn of the wheel for this long: it isn't scrolled any more
const REST = 200; // nothing big moved for this long: sharp again
const KEYS = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Enter: 'Return', ' ': 'Space' };
const NAMED = /^(Left|Right|Up|Down|Return|Space|Tab|Backspace|Delete|Escape|Home|End|PageUp|PageDown|F\d{1,2})$/;

/* ---------- In the page, in a world of its own ---------- */
// Boxes a click opens outside the page, on this Mac's screen, where nobody is: a select's list comes back from here (its
// words, and where it is), to be shown on the device; the calendars and color boxes stay shut (typing works).
const WAIT = `(() => {
  if (!window.__pylBoxes) {
    window.__pylBoxes = {};
    const of = (e) => { const n = e.composedPath()[0]; return n && n.nodeType === 1 ? n : null; };
    const list = (s) => s && !s.multiple && !(s.size > 1) && !s.disabled;
    const ask = (s) => { const r = s.getBoundingClientRect(), B = window.__pylBoxes; B.el = s; s.focus(); if (B.tell) B.tell({ x: r.left, y: r.bottom, at: s.selectedIndex, l: [...s.options].slice(0, 1000).map((o) => ({ t: (o.label || o.text).trim().slice(0, 200), off: o.disabled || (o.parentNode.tagName === 'OPTGROUP' && o.parentNode.disabled), hid: o.hidden })) }); };
    addEventListener('mousedown', (e) => { const n = of(e), s = n && n.closest('select'); if (e.isTrusted && !e.button && list(s)) { e.preventDefault(); ask(s); } }, true);
    addEventListener('keydown', (e) => { const n = of(e); if (e.isTrusted && n && n.tagName === 'SELECT' && list(n) && (e.key === ' ' || (e.altKey && /^Arrow(Up|Down)$/.test(e.key)))) { e.preventDefault(); ask(n); } }, true);
    addEventListener('click', (e) => { const n = of(e); if (e.isTrusted && n && n.tagName === 'INPUT' && /^(date|time|datetime-local|month|week|color)$/.test(n.type)) e.preventDefault(); }, true);
  }
  return new Promise((r) => { window.__pylBoxes.tell = r; });
})()`;
const PICK = (n) => `(() => { const s = (window.__pylBoxes || {}).el; if (!s || !s.options[${n}] || s.selectedIndex === ${n}) return 0; s.selectedIndex = ${n}; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`;
const FOCUSED = 'const deep = (d) => { let e = d.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; return e; }; const e = deep(document);';
// What's selected, never a password's.
const SELECTED = `(() => { ${FOCUSED} if (e && /^(INPUT|TEXTAREA)$/.test(e.tagName)) { if (e.type === 'password') return ''; try { return e.value.slice(e.selectionStart, e.selectionEnd); } catch (x) { return ''; } } return String(getSelection()); })()`;
// Boxes of one letter each (a code): what's pasted is typed, so that it goes on from box to box.
const SPLIT = `(() => { ${FOCUSED} return !!e && e.tagName === 'INPUT' && e.maxLength > 0 && e.maxLength < 3; })()`;

/* ---------- What changed ---------- */
// From one picture to the next, both as bytes: the box around it, or null.
function changed(was, now, w, h) {
  const row = w * 4, same = (y, a, b) => was.compare(now, y * row + a, y * row + b, y * row + a, y * row + b) === 0, C = 256;
  let y0 = 0, y1 = h - 1, l = row, r = 0;
  while (y0 < h && same(y0, 0, row)) y0++;
  if (y0 === h) return null;
  while (y1 > y0 && same(y1, 0, row)) y1--;
  for (let y = y0; y <= y1 && !(l === 0 && r === row); y++) {
    for (let c = 0; c < l; c += C) if (!same(y, c, Math.min(l, c + C))) { l = c; break; }
    for (let c = row; c > r; c -= C) if (!same(y, Math.max(r, c - C), c)) { r = c; break; }
  }
  return { x: l / 4, y: y0, width: (r - l) / 4, height: y1 - y0 + 1 };
}

// One device looking at one page.
class Viewer {
  constructor(P, seat, a) {
    Object.assign(this, { P, seat, g: Number(a.g) || 0, half: Number(a.k) < 1.5 }); // g: this look's number; what's of an earlier one is let go
    this.fly = new Map(); this.bytes = 0; this.n = 0; // number → { b, at, done }: on their way
    this.done = 0; this.most = FLY_LEAST; this.least = 0; this.leastAt = 0;
    this.img = null; this.last = null; this.was = null; this.size = '';
    this.moving = false; this.bigAt = 0; this.sentAt = 0; this.rest = null; this.soon = null;
  }
  picture(i) { this.img = i; this.imgAt = Date.now(); this.go(); }
  drew(n) {
    let f = null;
    for (const [k, x] of this.fly) if (k <= n) { this.fly.delete(k); this.bytes -= x.b; this.done += x.b; f = x; }
    if (f && f.b > 30e3) this.line(f);
    if (this.more && !this.full()) this.more();
    this.go();
  }
  // What the line holds: how fast it takes them, times how long one takes when nothing's in its way. More than that, so that
  // it grows where there's room; once they queue, each takes longer, and it stops growing.
  line(f) {
    const now = Date.now(), took = Math.max(1, now - f.at);
    if (!this.least || took < this.least || now - this.leastAt > 10000) { this.least = took; this.leastAt = now; }
    const holds = (this.done - f.done) / took * this.least * 1.5;
    this.most = Math.min(FLY_MOST, Math.max(FLY_LEAST, this.most + (holds - this.most) * 0.3));
  }
  full() { return this.fly.size >= FLY || (this.fly.size > 0 && this.bytes > this.most); }
  go(sharp) {
    if ((!this.img && !sharp) || this.full() || this.soon) return;
    const now = Date.now();
    if (this.moving && !sharp && now - this.sentAt < EVERY) { this.soon = setTimeout(() => { this.soon = null; this.go(); }, EVERY - (now - this.sentAt)); return; }
    if (this.img) this.at = this.imgAt; // when it was made
    const i = this.img || this.last, { width: w, height: h } = i.getSize(), size = `${w}x${h}`, all = { x: 0, y: 0, width: w, height: h };
    this.img = null; this.last = i;
    // While much of it moves: whole and half as sharp. Made smaller first, and only then compared: on a server each of
    // these steps takes long, and they're all on Pylon's own thread.
    const small = this.moving && !sharp && this.size === size;
    const halve = (p, r) => p.resize({ width: Math.max(1, Math.round(r.width / 2)), height: Math.max(1, Math.round(r.height / 2)), quality: 'good' });
    let p, r = all;
    if (small) {
      p = w > 1000 ? halve(i, all) : i;
      const z = p.getSize(), px = p.toBitmap(), was = this.less;
      this.less = px;
      const n = was && was.length === px.length ? changed(was, px, z.width, z.height) : { width: z.width, height: z.height };
      if (!n) return;
      // (A small thing that moves on by itself doesn't keep the rest of it unsharp.)
      if (n.width * n.height > z.width * z.height / 4) { this.bigAt = now; this.rests(); }
    } else {
      const px = i.toBitmap();
      if (!sharp && this.was && this.size === size) r = changed(this.was, px, w, h);
      this.was = px; this.size = size; this.less = null;
      if (!r) return;
      if (!sharp && r.width * r.height > w * h / 4) {
        if (now - this.bigAt < 150) { this.moving = true; this.rests(); if (this.P.cast(this, w, h)) return; }
        this.bigAt = now;
      }
      // Half: for a screen that shows no more than that.
      const half = this.half && w > 1000;
      if (half) { const x = r.x & ~1, y = r.y & ~1; r = { x, y, width: Math.min(w - x, r.width + 3 & ~1), height: Math.min(h - y, r.height + 3 & ~1) }; }
      p = r.width === w && r.height === h ? i : i.crop(r);
      if (half) p = halve(p, r);
    }
    this.send(p.toJPEG(small ? 50 : r.width * r.height < 200000 ? 85 : 72), r, [w, h]);
  }
  send(d, r, s) {
    this.sentAt = Date.now();
    this.fly.set(++this.n, { b: d.length, at: this.sentAt, done: this.done }); this.bytes += d.length;
    const say = { v: this.P.id, g: this.g, n: this.n, b: [r.x, r.y, r.width, r.height], s, d: d.toString('base64') };
    if (this.seat.phone) this.ifClear(say, this.at); else this.seat.link.loose('site', say);
  }
  // To a phone no picture goes while a password's words show on the page (phone-page.js), or while that can't be told:
  // asked after the picture was made and before it goes. Then the whole of it again, once they're hidden.
  async ifClear(say, at) {
    const shows = await this.P.F.o.shows(this.P.t, at).catch(() => null);
    if (this.ended) return;
    if (shows === false) { this.seat.link.loose('site', say); return; }
    this.drew(this.n); this.was = null;
    clearTimeout(this.later);
    this.later = setTimeout(() => { if (!this.ended && !this.P.wc.isDestroyed()) this.P.begin(); }, 400);
  }
  rests() { clearTimeout(this.rest); this.rest = setTimeout(() => this.settle(), REST); }
  settle() { if (this.full()) { this.rest = setTimeout(() => this.settle(), 50); return; } this.moving = false; clearTimeout(this.soon); this.soon = null; this.go(true); }
  end() { this.ended = true; clearTimeout(this.later); clearTimeout(this.rest); clearTimeout(this.soon); this.soon = this.rest = null; this.img = this.last = this.was = null; this.go = () => {}; }
}

// A page with someone looking.
class Page {
  constructor(F, t) {
    this.F = F; this.t = t; this.wc = t.wc; this.id = t.wc.id;
    this.seen = new Map(); // seat → its Viewer
    this.casting = null; this.wheelAt = 0;
    this.by = null; this.byAt = 0; // whoever used it last
    this.box = null; this.b = null; // the window it's in meanwhile; where the device has it
    this.ended = false; this.waits = new Map();
    const wc = this.wc, on = (n, f) => { wc.on(n, f); this.offs.push(() => wc.off(n, f)); };
    this.offs = [];
    on('cursor-changed', (e, type) => { this.cursor = type; this.say({ cursor: type }); });
    on('dom-ready', () => this.boxes());
    on('did-frame-finish-load', () => this.boxes());
    wc.once('destroyed', () => F.shut(this));
    const files = (e, m, p, s) => { if (m === 'Page.fileChooserOpened' && !t.agents) this.files(p, s).catch((x) => console.error('A file for a site:', x.message)); };
    wc.debugger.on('message', files); this.offs.push(() => wc.debugger.off('message', files));
    // Whatever the page opens or asks (a menu, its own question, a file) shows where it's used.
    t.far = Object.assign((fn) => this.where(fn), { inside: () => !!this.box, phone: () => !!(this.user() || {}).phone });
    // Its pictures keep the size they were begun with: the page would stand in the middle of the old one, and a click land beside
    // what's seen. (Also when it's Pylon's window here that changed.)
    const size = () => { const b = t.view.getBounds(); return `${b.width}x${b.height}`; };
    let was = size();
    const sized = () => { const n = size(); if (n !== was) { was = n; this.begin(); } };
    t.view.on('bounds-changed', sized); this.offs.push(() => t.view.off('bounds-changed', sized));
    // As wide as the phone, until the page says it needs more.
    on('did-navigate', () => this.phoneFit());
    on('dom-ready', () => this.phoneWide()); on('did-stop-loading', () => this.phoneWide());
    this.focus();
    this.boxes();
  }
  // A page that stands still has nothing new to hand over, not even its first picture to someone who just came: asked
  // for until it's there, and as large as the page is now: less often each time. (Begun once the page is in its window: begun before, one that had drawn already gave none.)
  begin(wait = 60) {
    clearTimeout(this.first);
    if (this.casting) this.casting.end();
    if (this.ended || this.wc.isDestroyed()) return;
    this.wc.beginFrameSubscription(false, (i) => { if (!i.isEmpty()) for (const v of this.seen.values()) v.picture(i); });
    this.wc.invalidate();
    const fits = (i) => { const p = i.getSize(), b = this.t.view.getBounds(); return Math.abs(p.height - p.width * b.height / b.width) < 3; };
    this.first = setTimeout(() => { if (!this.wc.isDestroyed() && [...this.seen.values()].some((v) => !v.last || !fits(v.last))) this.begin(Math.min(2000, wait * 1.5)); }, wait);
  }
  // While someone scrolls, Chromium itself makes the pictures, half as sharp and on a thread of its own: made here, they took
  // all of Pylon's on a server. Only then: what else moves (a film, a small thing that turns) is looked at in Viewer.go.
  // Not in a tab left alone (no debugger), nor for a phone (each of its pictures is asked about first).
  cast(v, w, h) {
    if (!ALONE || this.casting || this.t.manual || this.seen.size !== 1 || v.seat.phone || Date.now() - this.wheelAt > SCROLLS) return false;
    const wc = this.wc, all = { x: 0, y: 0, width: w, height: h }, n = w > 1000 ? 2 : 1;
    const got = (e, m, p, s) => {
      if (m !== 'Page.screencastFrame' || s || this.casting !== c) return;
      const at = Date.now();
      // The next one is made once this one is answered: so never more than the line takes. (Chromium has up to three unanswered:
      // each is answered, or it makes fewer and fewer.)
      c.owed.push(() => { const a = setTimeout(() => this.t.cdp('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {}), Math.max(0, EVERY - (Date.now() - at))); c.next.push(a); });
      v.send(Buffer.from(p.data, 'base64'), all, [w, h]);
      if (!v.full()) v.more();
    };
    const c = this.casting = { owed: [], next: [], end: () => {
      this.casting = null; clearInterval(c.look); c.next.forEach(clearTimeout); v.more = null; v.moving = false; clearTimeout(v.rest);
      wc.debugger.off('message', got);
      if (!wc.isDestroyed()) this.t.cdp('Page.stopScreencast').catch(() => {});
    } };
    v.more = () => { for (const f of c.owed.splice(0)) f(); };
    clearTimeout(this.first); wc.endFrameSubscription(); clearTimeout(v.rest);
    wc.debugger.on('message', got);
    c.look = setInterval(() => { if (this.casting === c && (Date.now() - this.wheelAt > SCROLLS || this.seen.size !== 1)) { c.end(); this.begin(); } }, 40);
    this.t.cdp('Page.startScreencast', { format: 'jpeg', quality: 50, maxWidth: Math.round(w / n), maxHeight: Math.round(h / n) }).catch(() => { if (this.casting === c) { c.end(); this.wheelAt = 0; this.begin(); } });
    return true;
  }
  say(d) { for (const v of this.seen.values()) v.seat.link.loose('site', Object.assign({ v: this.id, g: v.g }, d)); }
  // Used at the home itself meanwhile (both have it open): there.
  // On a phone nothing opens: its page asks what waits there (phone-page.js, look), and answers.
  where(fn) { const s = this.user(); return s && s.phone ? new Promise(() => {}) : s && s.screen ? s.screen.run(fn) : this.F.o.here(fn); }
  user() { const v = this.by && Date.now() - this.byAt < 60000 && this.seen.get(this.by) ? this.seen.get(this.by) : this.box ? this.seen.values().next().value : null; return v ? v.seat : null; }
  // The page takes keys, and shows where they go, though its window never has the keyboard.
  focus() { if (this.t.manual) { if (this.box) this.wc.focus(); } else this.t.cdp('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {}); }

  /* A window of its own that's never seen, as large as the device has room for: a page draws only in a window that's
     shown, and Pylon's may be hidden, minimised or on something else. On screen here as well, it stays there. */
  fit(b) {
    if (this.ended || this.wc.isDestroyed()) return;
    this.b = b;
    const w = Math.max(200, b[2]), h = Math.max(150, b[3]), o = this.F.o;
    if (o.shown(this.t, !!this.phone())) { if (this.box) this.leave(); return; }
    if (!this.box) {
      const x = this.box = new BaseWindow({ width: w, height: h, show: false, frame: false, hasShadow: false, focusable: ALONE, skipTaskbar: true, hiddenInMissionControl: true, resizable: false, enableLargerThanScreen: true, title: 'Pylon' });
      x.setOpacity(0); x.setIgnoreMouseEvents(true);
      this.sound = this.wc.isAudioMuted(); this.wc.setAudioMuted(true); // (it would sound in an empty room)
      o.take(this.t); x.contentView.addChildView(this.t.view);
      if (ALONE) x.show(); // (On a Mac it draws unshown too; showing it would bring all of Pylon back after ⌘H.)
      this.t.view.setVisible(true);
    }
    // (Its tab was picked here meanwhile, in a window that isn't on screen: that took it.)
    if (!this.box.contentView.children.includes(this.t.view)) { this.F.o.take(this.t); this.box.contentView.addChildView(this.t.view); this.begin(); }
    const [cw, ch] = this.box.getContentSize(), v = this.t.view.getBounds();
    if (cw !== w || ch !== h) this.box.setContentSize(w, h);
    if (v.x || v.y || v.width !== w || v.height !== h) { this.t.view.setBounds({ x: 0, y: 0, width: w, height: h }); this.wc.invalidate(); }
    if (!this.t.view.getVisible()) this.t.view.setVisible(true);
  }
  // For a phone the page is laid out as wide as the phone, as most sites have a layout for that. One that has none (it runs
  // out at the side) gets the width it needs, and is seen smaller.
  phone() { const v = [...this.seen.values()]; return v.length && v.every((x) => x.seat.phone) ? v[v.length - 1].place : null; }
  async bars(hide) { if (!this.t.manual) await this.t.cdp('Emulation.setScrollbarsHidden', { hidden: hide }).catch(() => {}); } // (a phone has none; seen from the page's next size on)
  phoneFit() { const p = this.phone(); if (p) this.fit([0, 0, p[0], p[1]]); }
  async phoneWide() {
    const p = this.phone();
    if (!p || !this.box || this.t.dialog) return;
    // Measured once it has the width it was just given (a moment later; one that never says so is measured as it is).
    const z = this.wc.getZoomFactor(), has = Math.round(this.b[2] / z);
    const need = z * await this.t.evalIsolated(`(async () => { for (let i = 0; i < 20 && Math.abs(innerWidth - ${has}) > 1; i++) await new Promise((r) => setTimeout(r, 25)); return Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0); })()`, 'pylon-far').catch(() => 0);
    if (this.ended || this.phone() !== p || !(need > this.b[2] * 1.05)) return;
    const w = Math.min(1100, Math.ceil(need));
    this.fit([0, 0, w, Math.round(p[1] * w / p[0])]);
  }
  leave() {
    const x = this.box; this.box = null;
    if (!this.wc.isDestroyed()) { x.contentView.removeChildView(this.t.view); this.wc.setAudioMuted(!!this.sound); this.F.o.back(this.t); }
    x.destroy();
  }

  /* ---------- What's done there ---------- */
  got(seat, a) {
    const v = this.seen.get(seat);
    if (!v || a.g !== v.g || this.wc.isDestroyed()) return;
    for (const x of Array.isArray(a.l) ? a.l.slice(0, 500) : []) { this.by = seat; this.byAt = Date.now(); this.t.farAt = this.byAt; this.next(() => this.one(seat, x)); }
    if (a.drew) v.drew(Number(a.drew));
  }
  // One after the other: words take a moment to go in, and a Backspace after them came before them. (Not for long: a page
  // that stopped to ask something takes none.)
  next(fn) {
    const go = () => (this.ended || this.wc.isDestroyed() ? null : fn());
    this.line = (this.line || Promise.resolve()).then(() => Promise.race([go(), new Promise((r) => setTimeout(r, 1500))])).catch((e) => console.error('A website used from a device:', e.message));
  }
  at(x) { const b = this.t.view.getBounds(), in1 = (n) => Math.min(0.99999, Math.max(0, Number(n) || 0)); return { x: Math.floor(in1(x.x) * b.width), y: Math.floor(in1(x.y) * b.height) }; }
  one(seat, x) {
    const wc = this.wc, mods = (Array.isArray(x.m) ? x.m : []).filter((m) => ['shift', 'control', 'alt', 'meta', 'leftButtonDown', 'middleButtonDown', 'rightButtonDown'].includes(m));
    const button = ['left', 'middle', 'right'][x.b] || 'left', send = (e) => wc.sendInputEvent(Object.assign({ modifiers: mods }, e));
    if (x.t === 'move') send({ type: 'mouseMove', ...this.at(x) });
    else if (x.t === 'out') send({ type: 'mouseLeave', x: 0, y: 0 });
    else if (x.t === 'down' || x.t === 'up') {
      if (x.t === 'down' && !this.t.manual && !this.t.agents) this.t.cdp('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => {}); // (an agent's click turns it off after it)
      send({ type: x.t === 'down' ? 'mouseDown' : 'mouseUp', ...this.at(x), button, clickCount: Math.min(3, Math.max(1, x.c | 0)) });
    } else if (x.t === 'wheel') { this.wheelAt = Date.now(); send({ type: 'mouseWheel', ...this.at(x), deltaX: -Number(x.dx) || 0, deltaY: -Number(x.dy) || 0, hasPreciseScrollingDeltas: true, canScroll: true }); }
    else if (x.t === 'key') return this.key(String(x.k || ''), send, x.p !== false);
    else if (x.t === 'text') return this.text(String(x.s || '').slice(0, 100000));
    else if (x.t === 'paste') return this.paste(String(x.s || '').slice(0, 1000000), send);
    else if (x.t === 'copy' || x.t === 'cut') return this.t.evalIsolated(SELECTED, 'pylon-far').then((s) => { if (!s) return; seat.out('copy', { t: String(s) }); if (x.t === 'cut') wc.delete(); }).catch(() => {});
    else if (['selectAll', 'undo', 'redo'].includes(x.t)) wc[x.t]();
    return null;
  }
  // types: it also writes (not with ⌘ or ⌃).
  key(k, send, types) {
    const code = KEYS[k] || k;
    if (!NAMED.test(code) && [...k].length !== 1) return null;
    if (!NAMED.test(code) && !/^[\x21-\x7e]$/.test(k)) return this.text(k); // (no key of its own: é, 中)
    send({ type: 'keyDown', keyCode: code });
    if (types && (code === 'Return' || code === 'Space' || !NAMED.test(code))) send({ type: 'char', keyCode: code });
    send({ type: 'keyUp', keyCode: code });
    return null;
  }
  text(s) { return s ? Promise.resolve(this.wc.insertText(s)).catch(() => {}) : null; }
  async paste(s, send) {
    if (/^[\x21-\x7e]{2,12}$/.test(s) && await this.t.evalIsolated(SPLIT, 'pylon-far').catch(() => false)) for (const c of s) this.key(c, send, true);
    else await this.text(s);
  }

  /* ---------- What would open on this Mac's screen ---------- */
  // Each frame is waited in: the page's own, and those of other sites in it (their own way in is the debugger's: not in a tab left alone).
  async boxes() {
    if (this.ended || this.wc.isDestroyed()) return;
    const t = this.t, own = { key: 'page', run: (js) => t.evalIsolated(js, 'pylon-far'), at: async () => [0, 0] };
    const more = t.manual ? [] : (await t.frames().catch(() => [])).map((f) => ({ key: f.frameId, run: (js) => t.evalFrame(f, js, 'pylon-far'), at: () => this.frameAt(f) }));
    for (const f of [own, ...more]) this.wait(f);
  }
  async wait(f) {
    const mine = {};
    this.waits.set(f.key, mine);
    while (!this.ended && this.waits.get(f.key) === mine) {
      let s;
      try { s = await f.run(WAIT); } catch (e) { return; } // (gone with its page: the next one is waited in from dom-ready)
      if (this.ended || this.waits.get(f.key) !== mine) return;
      if (s && s.l) { const [x, y] = await f.at().catch(() => [0, 0]); this.list(f, s, x, y); }
    }
  }
  async frameAt(f) { const { backendNodeId } = await this.t.cdp('DOM.getFrameOwner', { frameId: f.frameId }, f.ownerSession), m = (await this.t.cdp('DOM.getBoxModel', { backendNodeId }, f.ownerSession)).model.content; return [m[0], m[1]]; }
  list(f, s, x, y) {
    const pick = (n) => f.run(PICK(n)).catch(() => {}), z = this.wc.getZoomFactor() || 1, b = this.b || [0, 0, 0, 0];
    this.where(() => {
      const items = s.l.map((o, n) => ({ label: o.t.replace(/&/g, '&&') || ' ', type: 'checkbox', checked: n === s.at, enabled: !o.off, visible: !o.hid, click: () => pick(n) }));
      if (items.length) Menu.buildFromTemplate(items).popup(this.box || this.byAt ? { x: Math.round(b[0] + (x + s.x) * z), y: Math.round(b[1] + (y + s.y) * z) } : {});
    });
  }
  async files(p, session) {
    if (this.t.far.phone()) { this.F.o.noFile(this.t); return; }
    const r = await this.where(() => dialog.showOpenDialog({ properties: ['openFile'].concat(p.mode === 'selectMultiple' ? ['multiSelections'] : []) }));
    if (!r.canceled && r.filePaths.length && !this.wc.isDestroyed()) await this.t.cdp('DOM.setFileInputFiles', { files: r.filePaths, backendNodeId: p.backendNodeId }, session || undefined);
  }

  end() {
    if (this.ended) return;
    this.ended = true; clearTimeout(this.first);
    if (this.casting) this.casting.end();
    for (const v of this.seen.values()) v.end();
    this.seen.clear(); this.waits.clear();
    const t = this.t;
    delete t.far;
    if (this.wc.isDestroyed()) { if (this.box) this.box.destroy(); this.box = null; return; }
    for (const f of this.offs) f();
    this.wc.endFrameSubscription();
    this.bars(false);
    if (!t.manual) for (const [m, p] of [['Emulation.setFocusEmulationEnabled', { enabled: false }], ['Page.setInterceptFileChooserDialog', { enabled: false }]]) t.cdp(m, p).catch(() => {});
    // (Those it still waits for a list in are let go: the guard stays in the page, and does as Chromium would for the user here.)
    if (this.box) this.leave();
  }
}

// (A phone is a seat too, with no screen of its own: phone.js.)
// shows(t): a password's words show on the page; noFile(t): the phone is told that a file is chosen at the Mac.
// o: { tab(id) → this Mac's website tab by its page's number, shown(t, phone) → it's on screen on this Mac (for a phone: and someone is at it, else the page takes the phone's size), take(t) and back(t) (its view
//      leaves Pylon's window, and is put back), here(fn) (run on this Mac's own screen) }
class Sites {
  constructor(o) { this.o = o; this.pages = new Map(); }
  // A device looks at one: a → { v, g, k (its screen's dots to a point) }; s: its place, as home.js says it.
  on(seat, a, s) {
    const t = this.o.tab(s.wc.id);
    if (!t) throw new Error('Not shown');
    let P = this.pages.get(t.wc.id);
    if (!P) this.pages.set(t.wc.id, P = new Page(this, t));
    const was = P.seen.get(seat);
    if (was) was.end();
    const V = new Viewer(P, seat, a);
    P.seen.set(seat, V);
    if (seat.phone) V.place = s.b.slice(2);
    if (seat.phone) P.bars(true).then(() => { if (!P.ended) { P.phoneFit(); P.phoneWide(); } });
    else P.fit(s.b);
    P.begin();
    if (P.cursor) P.say({ cursor: P.cursor });
    return true;
  }
  off(seat, id) {
    const P = this.pages.get(id), v = P && P.seen.get(seat);
    if (!v) return;
    v.end(); P.seen.delete(seat);
    if (P.by === seat) P.by = null;
    if (!P.seen.size) this.shut(P);
  }
  // Someone may have come to this Mac, or left it, since: its size is theirs, or the phone's.
  fits(seat) { for (const P of this.pages.values()) if (P.seen.has(seat) && !!P.box === this.o.shown(P.t, !!P.phone())) { P.phoneFit(); P.phoneWide(); } }
  shut(P) { if (this.pages.get(P.id) === P) this.pages.delete(P.id); P.end(); }
  got(seat, a) { const P = this.pages.get(a.v); if (P) P.got(seat, a); }
  // What a device has on screen now (home.js, look): the ones it left are over.
  look(seat, list) {
    for (const P of [...this.pages.values()]) {
      if (!P.seen.has(seat)) continue;
      const s = list.find((x) => x.wc.id === P.id);
      if (!s) this.off(seat, P.id); else if (!P.by || P.by === seat || P.seen.size === 1) P.fit(s.b); // (two devices at one page: as large as on the one that used it last)
    }
  }
  gone(seat) { for (const P of [...this.pages.values()]) this.off(seat, P.id); }
}
module.exports = { Sites, changed };
