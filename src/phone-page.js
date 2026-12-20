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
  const EVER = window.__pylEver || (window.__pylEver = new WeakSet());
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
  const code = auto.includes('one-time-code'), words = [name(), e.name, e.id].join(' '), value = String(e.isContentEditable ? e.innerText : e.value || '');
  const card = /^[3-6]\\d{13,18}$/.test(value.replace(/[\\s-]/g, '')), paying = !!document.querySelector('[autocomplete^="cc-"],[name*="card" i],[id*="card" i]');
  if (type === 'password') EVER.add(e);
  if (EVER.has(e) || card || /\\b(cc-|current-password|new-password)/.test(auto) || /disc|circle|square/.test(getComputedStyle(e).webkitTextSecurity || '')) return { kind: 'secret' };
  if (!code && (/card.?(number|no\\b)|cvc|cvv|passwor|passwd|\\bpwd|\\bpsw|passphrase|api.?key|secret|kennwort|passwort|mot.?de.?passe|contrase|senha|palavra.?passe|wachtwoord|senord|adgangskode|passord|salasana|hasło|parola|пароль|密码|密碼|パスワード|비밀번호/i.test(words) || /kart(en|e)?.?(nummer|nr)|kaart.?nummer|kort.?nummer|n[uú]m(ero|éro)?.{0,6}(carte|tarjeta|cart[aã]o|carta)|prüfziffer|карт|卡号|卡號|カード番号|카드/i.test(words) || (paying && /security.?code/i.test(words)))) return { kind: 'secret' };
  return { kind: 'text', type: code ? 'code' : ['email', 'tel', 'url', 'number', 'search', 'date', 'time', 'datetime-local', 'month', 'week'].includes(type) ? type : '', lines: tag === 'TEXTAREA' || e.isContentEditable, name: name(), value: value.slice(0, 5000) };
}`;
// A box that was ever a password's stays a secret, also once the page shows what's in it (its "Show" button makes it a
// plain one). Watched from when the page is first used so. → whether one shows its words now.
const WATCH = `() => {
  const ever = window.__pylEver || (window.__pylEver = new WeakSet()), see = (n) => { if (n.nodeType !== 1) return; if (n.matches('input[type=password i]')) ever.add(n); for (const e of n.querySelectorAll('input[type=password i]')) ever.add(e); };
  if (!window.__pylWatch) {
    see(document.documentElement);
    window.__pylWatch = new MutationObserver((l) => { for (const m of l) { if (m.type !== 'attributes') m.addedNodes.forEach(see); else { if (String(m.oldValue).toLowerCase() === 'password') ever.add(m.target); see(m.target); } } });
    window.__pylWatch.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['type'], attributeOldValue: true });
  }
  return [...document.querySelectorAll('input')].some((e) => ever.has(e) && e.type !== 'password' && e.value && e.getClientRects().length > 0);
}`;
const watchSecrets = (t) => run(t, WATCH).catch(() => {});
// A card's number, whatever the box is called.
const isCard = (v) => { const d = String(v).replace(/[\s-]/g, ''); return /^[3-6]\d{13,18}$/.test(d) && [...d].reverse().reduce((n, c, i) => n + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0; };
// The field with the keyboard, emptied of what it had or (a date: nothing types there) set; left once it's written, so the page hears of it.
const READY = `() => { const deep = (d) => { let e = d.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; return e; }; const e = deep(document);
  if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } else if (e.select) e.select(); return true; }`;
const SET = `(v) => { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }`;
const LEAVE = '() => { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; if (e && e.blur) e.blur(); return true; }';
const CHOOSE = `(x, y, n) => { let e = document.elementFromPoint(x, y); while (e && e.shadowRoot && e.shadowRoot.elementFromPoint(x, y) && e.shadowRoot.elementFromPoint(x, y) !== e) e = e.shadowRoot.elementFromPoint(x, y);
  const l = e && e.tagName !== 'SELECT' && e.closest('label'); if (l && l.control) e = l.control;
  if (!e || e.tagName !== 'SELECT' || e.disabled || !e.options[n] || e.options[n].disabled) return false; e.selectedIndex = n; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }`;
// The box for a one-time code, if the page asks for one: { n: how long the code is (0: not said), letters }, and with
// `go`, the keyboard in it (a box for each character: in the one at `go`, from 0). Never a password's or a card's.
const CODE = `(go) => {
  const all = [], into = (d) => { for (const e of d.querySelectorAll('*')) { if (e.tagName === 'INPUT') all.push(e); if (e.shadowRoot) into(e.shadowRoot); } };
  into(document);
  const free = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.disabled && !e.readOnly && /^(text|tel|number|)$/.test(e.type); };
  const words = (e) => [e.name, e.id, e.placeholder, e.getAttribute('aria-label'), ...[...(e.labels || [])].map((l) => l.textContent)].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  const not = (e) => /\\b(cc-|postal)/.test(e.autocomplete) || /card|cvc|cvv|passwor|api.?key|secret|zip|postal|post.?code|coupon|promo|gift|discount|country|area.?code|referral|invite/i.test(words(e)) || (/security.?code/i.test(words(e)) && !!document.querySelector('[autocomplete^="cc-"],[name*="card" i],[id*="card" i]'));
  const is = (e) => String(e.autocomplete).includes('one-time-code') || /\\b(otp|totp|mfa|2fa)|one.?time|(verif\\w*|auth(entication|enticator|orization|)\\b|login|sign.?in|confirmation|security|sms|two.?factor|digit).{0,12}code|code.{0,24}(sent|texted|emailed)|pass.?code|enter.{0,12}code|(guard|recovery|backup).?code|^\\W*(code|pin)\\W*$|验证码|驗證碼|認証コード|인증/i.test(words(e));
  // A page of one box only, with the words for it above.
  const alone = (l) => l.length === 1 && !/mail|user|phone|search|name/i.test(l[0].type + ' ' + words(l[0])) && (!words(l[0]).trim() || (l[0].maxLength >= 4 && l[0].maxLength <= 8) || /numeric|decimal/.test(l[0].inputMode) || l[0].type === 'tel')
    && /\\b(enter|type)\\b.{0,30}\\bcode\\b|\\bcode\\b.{0,40}\\b(sent|text|texted|app|emailed|email)\\b|\\b(sent|texted|emailed)\\b.{0,40}\\bcode\\b|验证码|驗證碼|認証コード/i.test(document.body.innerText.slice(0, 3000));
  // Whoever can sign out is in: there, only a box that says itself it's for a code.
  const inn = [...document.querySelectorAll('a, button, input[type=submit], [role=button], [role=menuitem]')].some((e) => /^(sign ?out|log ?out)$/i.test(String(e.innerText || e.textContent || e.value || e.getAttribute('aria-label') || '').trim()));
  const l = all.filter((e) => free(e) && !not(e)), ones = l.filter((e) => e.maxLength === 1), split = ones.length >= 4 && ones.length <= 8 && (ones.some(is) || (!inn && /code/i.test(document.body.innerText.slice(0, 5000))));
  const e = split ? ones[0] : l.find(is) || (!inn && alone(l) ? l[0] : null);
  if (!e) return null;
  if (typeof go === 'number') { if (split && !go) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; for (const o of ones) if (o.value) { set.call(o, ''); o.dispatchEvent(new Event('input', { bubbles: true })); } } const to = split ? ones[go] : e; if (!to) return null; to.focus(); to.select(); }
  return { n: split ? ones.length : e.maxLength >= 4 && e.maxLength <= 8 ? e.maxLength : 0, split, letters: !(e.type === 'number' || e.type === 'tel' || /numeric|decimal/.test(e.inputMode) || /^\\^?(\\[0-9\\]|\\\\d)/.test(e.pattern)) };
}`;
const run = (t, fn, ...a) => within(t.evalIsolated(`(${fn})(${a.map((x) => JSON.stringify(x === undefined ? null : x)).join(',')})`, WORLD), 4000, null);

// Its own errors are for the phone to say. o: { tab(task) → { tab, name, conn } or null, awake(tab) keeps it drawn, guide(id) → the guide waiting in that task, marks(tab) → where its steps show, said(tab) (the phone used it), mac() }
function pages(o) {
  const NO = { secret: () => `Passwords, keys and cards are typed on ${o.mac()}, never on a phone.`, closed: () => `This part of the page can only be written in on ${o.mac()}.`, file: () => `Choose the file on ${o.mac()}.` };
  // Whatever waits for the page also ends when the page stops to ask something (its alert or confirm).
  const orBox = (t, p) => { let on = true; return Promise.race([p, (async () => { while (on) { await sleep(60); if (t.dialog && !t.dialog.done) return null; } return null; })()]).finally(() => { on = false; }); };
  // The page, as it is now. have: the picture the phone has: the same one isn't sent again.
  async function look(task, a) {
    const x = o.tab(task);
    if (!x) return { none: true };
    const t = x.tab, out = { conn: x.conn, name: x.name, title: t.title || '', loading: !!t.wc.isLoading() };
    if (t.manual) return Object.assign(out, { why: `It’s open for you on ${o.mac()}.` });
    if (t.dialog && !t.dialog.done) return Object.assign(out, { box: { type: t.dialog.type, message: t.dialog.message.slice(0, 1000) } });
    if (t.phoneSays) { out.say = t.phoneSays; t.phoneSays = ''; }
    if (t.vaultFilled) return Object.assign(out, { why: 'Pylon filled in something private here. The page shows again once it moves on.' });
    const SHOWS = 'A password shows on the page. It’s back here once that’s hidden.';
    if (await orBox(t, run(t, WATCH))) return Object.assign(out, { why: SHOWS });
    await o.awake(t);
    let img = await orBox(t, within(t.wc.capturePage().catch(() => null), 3000, null));
    if (t.vaultFilled || t.manual) return look(task, a); // (meanwhile)
    if (t.dialog && !t.dialog.done) return look(task, a);
    if (!img || img.isEmpty()) {
      const { nativeImage } = require('electron');
      const r = await orBox(t, within(t.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 }).catch(() => null), 2500, null));
      if (t.vaultFilled || t.manual) return look(task, a);
      if (r && r.data) img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64'));
    }
    if (t.dialog && !t.dialog.done) return look(task, a);
    if (!img || img.isEmpty()) return Object.assign(out, { why: out.loading ? 'The page is loading.' : `No picture of the page. Pylon’s window may be hidden on ${o.mac()}.` });
    if (await run(t, WATCH)) return Object.assign(out, { why: SHOWS });
    // Where to look: what the user is asked for, else where the agent just was.
    const g = o.guide(task.id), marks = g && g.tab === t ? ((await within(o.marks(t).catch(() => null), 1500, null)) || []).filter(Boolean) : [], v = marks.length ? await run(t, '() => [innerWidth, innerHeight]') : null;
    const { width } = img.getSize(), wide = Math.min(width, a.big ? LARGE : SMALL), b = (wide < width ? img.resize({ width: wide, quality: a.big ? 'best' : 'good' }) : img).toJPEG(a.big ? 72 : 60);
    const is = crypto.createHash('sha1').update(b).digest('base64').slice(0, 12), at = t.agentSpot;
    return Object.assign(out, { is, vw: t.view.getBounds().width / t.wc.getZoomFactor(), at: v ? [(marks[0].left + marks[0].right) / 2 / v[0], (marks[0].top + marks[0].bottom) / 2 / v[1]] : at && Date.now() - at.at < MINE_MS ? at.to : null }, is === a.have ? {} : { src: 'data:image/jpeg;base64,' + b.toString('base64') });
  }
  // Used from the phone: only while a guide waits there, and only its page.
  function mine(id) {
    const g = o.guide(id);
    if (!g || g.end || g.tab.wc.isDestroyed()) throw new Error('The agent has gone on with the page.');
    if (g.tab.manual || g.tab.vaultFilled) throw new Error(`Finish this page on ${o.mac()}.`);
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
    if (t.dialog && !t.dialog.done) return { kind: '' };
    await run(t, WATCH);
    const f = (await run(t, FIELD, [x, y])) || { kind: '' };
    if (f.kind === 'choose') return f.off ? { kind: '' } : f; // (a click would open the Mac's own menu)
    if (NO[f.kind] && f.kind !== 'closed') return { kind: 'no', why: NO[f.kind]() };
    mine(id); // (it may have gone on meanwhile)
    o.said(t); t.phoneAt = Date.now();
    if (t.phoneChooser) await t.phoneChooser.end();
    const chooser = t.phoneChooser = await t.catchChooser().catch(() => null); // a button that opens the Mac's file picker
    let file = null;
    try {
      await mouse(t, 'mouseMoved', x, y);
      await orBox(t, mouse(t, 'mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }));
      await orBox(t, mouse(t, 'mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 }));
      file = chooser && await orBox(t, chooser.wait(300));
    } finally {
      // Some ask for the file a moment later: watched for a little longer, and said with the next picture.
      const end = () => { if (t.phoneChooser === chooser) t.phoneChooser = null; return chooser.end(); };
      if (chooser && file) await end(); else if (chooser) chooser.wait(2500).then((f) => { if (f) t.phoneSays = NO.file(); return end(); }).catch(() => {});
    }
    if (file) return { kind: 'no', why: NO.file() };
    if ((t.dialog && !t.dialog.done) || (f.kind !== 'text' && f.kind !== 'closed')) return { kind: '' };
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
    if (isCard(text)) return { kind: 'no', why: NO.secret() };
    mine(id);
    o.said(t); t.phoneAt = Date.now();
    if (/^(date|time|datetime-local|month|week)$/.test(f.type)) await run(t, SET, text);
    else { await run(t, READY); if (text) await within(t.cdp('Input.insertText', { text }), 4000); else { await t.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); await t.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); } }
    await run(t, LEAVE);
    return { kind: '' };
  }
  async function choose(id, a) { const t = mine(id), [x, y] = await spot(t, a); o.said(t); return run(t, CHOOSE, x, y, a.n | 0); }
  // What the page asked (alert, confirm), answered.
  function box(id, a) { const t = mine(id), d = t.dialog; if (!d || d.done) return false; t.phoneAt = Date.now(); d.answer(!!a.ok); return true; }
  // Given back: done, or not now.
  function back(id, a) { const g = o.guide(id); if (!g || (a.q && a.q !== g.id)) return false; g.end = a.not ? 'closed' : 'said'; return true; }
  // A one-time code for a sign-in that waits: into the page's own box, and Enter where the page doesn't go on by itself.
  async function code(id, a) {
    const s = o.signin(id), text = String(a.text || '').replace(/[\s-]/g, '').slice(0, 12);
    if (!s || s.id !== a.q || !s.tab || s.tab.wc.isDestroyed()) throw new Error('It doesn’t wait for a code any more.');
    const t = s.tab;
    if (!/^[a-z0-9]{3,12}$/i.test(text)) return { kind: 'no', why: 'A code is letters and digits only.' };
    if (t.manual) return { kind: 'no', why: `Type it on ${o.mac()}.` };
    await o.awake(t);
    const f = await run(t, CODE, 0);
    if (!f) return { kind: 'no', why: 'The page doesn’t ask for a code any more.' };
    const was = t.wc.getURL();
    o.said(t); s.went(true);
    const n = t.reqs.size;
    if (f.split) for (let i = 0; i < text.length && (!i || await run(t, CODE, i)); i++) await within(t.cdp('Input.insertText', { text: text[i] }), 2500);
    else await within(t.cdp('Input.insertText', { text }), 4000);
    await sleep(900);
    const asks = async () => t.wc.getURL() === was && !t.wc.isLoading() && !!(await run(t, CODE));
    // It went already, and the page is slow: Enter would send it twice.
    if (f.split || t.reqs.size > n) for (let i = 0; i < 6 && await asks(); i++) await sleep(500);
    if (await asks()) for (const type of ['rawKeyDown', 'char', 'keyUp']) await within(t.cdp('Input.dispatchKeyEvent', Object.assign({ type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }, type === 'char' ? { text: '\r' } : {})), 2500);
    // In, when no box for a code is there any more (twice: between two pages there's none either). One on a new page: it asks again.
    for (let i = 0, gone = 0; i < 14 && gone < 2; i++) {
      await sleep(500);
      if (t.wc.isDestroyed()) return { kind: '' };
      if (t.wc.isLoading()) { gone = 0; continue; }
      if (!(await run(t, CODE))) gone++; else if (t.wc.getURL() !== was) break; else gone = 0;
      if (gone === 2) return { kind: '' };
    }
    s.went(false);
    return { kind: 'no', why: `${s.name} still asks for a code. Check it and try again.` };
  }
  return { code, look, tap, scroll, type, choose, box, back };
}
// The box for a one-time code the page asks for, if it does (a sign-in that isn't through yet).
const asksCode = async (t) => (t.manual || t.wc.isDestroyed() ? null : run(t, CODE).catch(() => null));
module.exports = { pages, watchSecrets, asksCode };
