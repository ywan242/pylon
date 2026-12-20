'use strict';
// The website an agent uses, on a phone (phone/app.js): pictures of its page, one whenever the phone asks, and
// only that. The page itself stays here. The one time the phone can also use it is while a guide waits for the
// user (pyl web <conn> guide): its taps and words go in the page, but nothing secret is typed there.
const crypto = require('crypto');

const SMALL = 720, LARGE = 1800, MINE_MS = 8000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, no) => Promise.race([p, sleep(ms).then(() => no)]);
const WORLD = 'pylon-phone';

// What's at a point, or has the keyboard: a field's kind, its name and what's in it. A secret's words never
// leave the page, and nor do those of a field Pylon can't look into (a frame of another site: a card's, mostly).
const FIELD = `(pick) => {
  const deep = (f) => { let e = f(document); while (e && e.shadowRoot && f(e.shadowRoot)) e = f(e.shadowRoot); return e; };
  let e = pick ? deep((d) => d.elementFromPoint(pick[0], pick[1])) : deep((d) => d.activeElement);
  if (!e) return { kind: '' };
  if (pick && e.tagName !== 'SELECT') { const l = e.closest && e.closest('label'); if (l && l.control) e = l.control; }
  const name = () => { let l = e.labels && e.labels[0]; if (l) { const c = l.cloneNode(true); c.querySelectorAll('input,select,textarea,button').forEach((n) => n.remove()); l = { innerText: c.textContent }; } const by = (e.getAttribute('aria-labelledby') || '').split(/\\s+/).map((i) => i && document.getElementById(i)).find(Boolean); return String((l && l.innerText) || e.getAttribute('aria-label') || (by && by.innerText) || e.placeholder || e.name || '').replace(/\\s+/g, ' ').trim().slice(0, 80); };
  const tag = e.tagName, type = String(e.type || '').toLowerCase(), auto = String(e.autocomplete || '').toLowerCase();
  if (/^(IFRAME|FRAME|OBJECT|EMBED)$/.test(tag)) return { kind: 'closed' };
  if (tag === 'SELECT') return { kind: 'choose', name: name(), at: e.selectedIndex, off: e.disabled, options: [...e.options].slice(0, 400).map((x) => ({ text: x.text.trim().slice(0, 120), off: x.disabled })) };
  if (tag === 'INPUT' && type === 'file') return { kind: 'file' };
  const write = e.isContentEditable || tag === 'TEXTAREA' || (tag === 'INPUT' && !/^(button|submit|reset|image|checkbox|radio|range|color|hidden)$/.test(type));
  if (!write || e.readOnly || e.disabled) return { kind: '' };
  if (type === 'password' || /\\b(cc-|current-password|new-password)/.test(auto) || /card.?(number|no\\b)|cvc|cvv|security.?code|passwor|passphrase|api.?key|secret/i.test([name(), e.name, e.id].join(' ')) || /disc|circle|square/.test(getComputedStyle(e).webkitTextSecurity || '')) return { kind: 'secret' };
  const code = auto.includes('one-time-code');
  return { kind: 'text', type: code ? 'code' : ['email', 'tel', 'url', 'number', 'search', 'date', 'time', 'datetime-local', 'month', 'week'].includes(type) ? type : '', lines: tag === 'TEXTAREA' || e.isContentEditable, name: name(), value: String(e.isContentEditable ? e.innerText : e.value || '').slice(0, 5000) };
}`;
// The field with the keyboard, emptied of what it had or (a date: nothing types there) set; left once it's written, so the page hears of it.
const READY = `() => { const deep = (d) => { let e = d.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; return e; }; const e = deep(document);
  if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } else if (e.select) e.select(); return true; }`;
const SET = `(v) => { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }`;
const LEAVE = '() => { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; if (e && e.blur) e.blur(); return true; }';
const CHOOSE = `(x, y, n) => { let e = document.elementFromPoint(x, y); while (e && e.shadowRoot && e.shadowRoot.elementFromPoint(x, y) && e.shadowRoot.elementFromPoint(x, y) !== e) e = e.shadowRoot.elementFromPoint(x, y);
  const l = e && e.tagName !== 'SELECT' && e.closest('label'); if (l && l.control) e = l.control;
  if (!e || e.tagName !== 'SELECT' || e.disabled || !e.options[n] || e.options[n].disabled) return false; e.selectedIndex = n; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }`;
const run = (t, fn, ...a) => within(t.evalIsolated(`(${fn})(${a.map((x) => JSON.stringify(x === undefined ? null : x)).join(',')})`, WORLD), 4000, null);

// Its own errors are for the phone to say. o: { tab(task) → { tab, name, conn } or null, awake(tab) keeps it drawn, guide(id) → the guide waiting in that task, marks(tab) → where its steps show, said(tab) (the phone used it), mac() }
function pages(o) {
  const NO = { secret: () => `Passwords, keys and cards are typed on ${o.mac()}, never on a phone.`, closed: () => `This part of the page can only be written in on ${o.mac()}.`, file: () => `Choose the file on ${o.mac()}.` };
  // The page, as it is now. have: the picture the phone has: the same one isn't sent again.
  async function look(task, a) {
    const x = o.tab(task);
    if (!x) return { none: true };
    const t = x.tab, out = { conn: x.conn, name: x.name, title: t.title || '', loading: !!t.wc.isLoading() };
    if (t.manual) return Object.assign(out, { why: `It’s open for you on ${o.mac()}.` });
    if (t.vaultFilled) return Object.assign(out, { why: 'Pylon is signing in. The page shows again after.' });
    await o.awake(t);
    let img = await within(t.wc.capturePage().catch(() => null), 5000, null);
    if (t.vaultFilled || t.manual) return look(task, a); // (meanwhile)
    if (!img || img.isEmpty()) {
      const { nativeImage } = require('electron');
      const r = await within(t.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 }).catch(() => null), 6000, null);
      if (t.vaultFilled || t.manual) return look(task, a);
      if (r && r.data) img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64'));
    }
    if (!img || img.isEmpty()) return Object.assign(out, { why: 'The page isn’t there yet.' });
    // Where to look: what the user is asked for, else where the agent just was.
    const g = o.guide(task.id), marks = g && g.tab === t ? ((await within(o.marks(t).catch(() => null), 1500, null)) || []).filter(Boolean) : [], v = marks.length ? await run(t, '() => [innerWidth, innerHeight]') : null;
    const { width } = img.getSize(), wide = Math.min(width, a.big ? LARGE : SMALL), b = (wide < width ? img.resize({ width: wide, quality: a.big ? 'best' : 'good' }) : img).toJPEG(a.big ? 72 : 60);
    const is = crypto.createHash('sha1').update(b).digest('base64').slice(0, 12), at = t.agentSpot;
    return Object.assign(out, { is, vw: t.view.getBounds().width / t.wc.getZoomFactor(), at: v ? [(marks[0].left + marks[0].right) / 2 / v[0], (marks[0].top + marks[0].bottom) / 2 / v[1]] : at && Date.now() - at.at < MINE_MS ? at.to : null }, is === a.have ? {} : { src: 'data:image/jpeg;base64,' + b.toString('base64') });
  }
  // Used from the phone: only while a guide waits there, and only its page.
  function mine(id) {
    const g = o.guide(id);
    if (!g || g.tab.wc.isDestroyed()) throw new Error('The agent has gone on with the page.');
    return g.tab;
  }
  const spot = async (t, a) => {
    await o.awake(t); // (a page not drawn takes no clicks)
    const v = await run(t, '() => [innerWidth, innerHeight]');
    if (!v) throw new Error('The page doesn’t answer. Try again.');
    const in1 = (n) => Math.min(0.9999, Math.max(0, Number(n) || 0));
    return [Math.round(in1(a.x) * v[0]), Math.round(in1(a.y) * v[1])];
  };
  const mouse = (t, type, x, y, e) => within(t.cdp('Input.dispatchMouseEvent', Object.assign({ type, x, y }, e)), 2500);
  async function tap(id, a) {
    const t = mine(id), [x, y] = await spot(t, a);
    const f = (await run(t, FIELD, [x, y])) || { kind: '' };
    if (f.kind === 'choose') return f.off ? { kind: '' } : f; // (a click would open the Mac's own menu)
    if (NO[f.kind] && f.kind !== 'closed') return { kind: 'no', why: NO[f.kind]() };
    o.said(t);
    const chooser = await t.catchChooser().catch(() => null); // a button that opens the Mac's file picker
    let file = null;
    try {
      await mouse(t, 'mouseMoved', x, y);
      await mouse(t, 'mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
      await mouse(t, 'mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 });
      file = chooser && await chooser.wait(300);
    } finally { if (chooser) await chooser.end(); }
    if (file) return { kind: 'no', why: NO.file() };
    if (f.kind !== 'text' && f.kind !== 'closed') return { kind: '' };
    const now = await run(t, FIELD);
    if (!now) return { kind: '' };
    return NO[now.kind] ? { kind: 'no', why: NO[now.kind]() } : now.kind === 'text' ? now : { kind: '' };
  }
  async function scroll(id, a) {
    const t = mine(id), [x, y] = await spot(t, a);
    o.said(t);
    await mouse(t, 'mouseWheel', x, y, { deltaX: 0, deltaY: Math.max(-4000, Math.min(4000, Number(a.by) || 0)) });
    return true;
  }
  async function type(id, a) {
    const t = mine(id), text = String(a.text || '').slice(0, 20000);
    await o.awake(t);
    const f = await run(t, FIELD);
    // (Looked at again: the keyboard may have moved on to a password meanwhile.)
    if (!f || f.kind !== 'text') return { kind: 'no', why: f && NO[f.kind] ? NO[f.kind]() : 'That field isn’t there any more. Tap it again.' };
    o.said(t);
    if (/^(date|time|datetime-local|month|week)$/.test(f.type)) await run(t, SET, text);
    else { await run(t, READY); if (text) await within(t.cdp('Input.insertText', { text }), 4000); else { await t.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); await t.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); } }
    await run(t, LEAVE);
    return { kind: '' };
  }
  async function choose(id, a) { const t = mine(id), [x, y] = await spot(t, a); o.said(t); return run(t, CHOOSE, x, y, a.n | 0); }
  // Given back: done, or not now.
  function back(id, a) { const g = o.guide(id); if (!g || (a.q && a.q !== g.id)) return false; g.end = a.not ? 'closed' : 'said'; return true; }
  return { look, tap, scroll, type, choose, back };
}
module.exports = { pages };
