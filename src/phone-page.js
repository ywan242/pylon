'use strict';
// The website an agent uses, on a phone (phone/app.js): pictures of its page, one whenever the phone asks, and
// only that. The page itself stays here. The phone can also use it while it waits for the user: a guide (pyl web
// <conn> guide), or a sign-in. Then it's live (site-far.js), its taps and words go in the page. Of what's secret, only a
// password, and only on the page of a sign-in that waits: from the phone's box over the sealed link into the page's own
// box, kept and logged nowhere (tabs.js keeps nothing such a page sends either). Keys and cards never.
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
  if (EVER.has(e) || card || /\\b(cc-|current-password|new-password)/.test(auto) || /disc|circle|square/.test(getComputedStyle(e).webkitTextSecurity || '')) {
    // pw: a sign-in's password, in a box that hides it now. Not a new one, nor a key or a card's code in such a box.
    const own = [name(), e.name, e.id, e.placeholder].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    return { kind: 'secret', name: name(), pw: tag === 'INPUT' && type === 'password' && !card && !/\\b(cc-|new-password)/.test(auto) && !(e.form && [...e.form.querySelectorAll('input[type=password]')].some((x) => x !== e && x.getClientRects().length)) && !/\\b(new|confirm\\w*|repeat|again|neue?s?|wiederhol\\w*|bestätig\\w*|nouveau|confirme[rz]|nueva|repet\\w*|repite|nova|nuova|ripeti|conferma\\w*|nieuwe?|herhaal|nytt?|nyt|gentag|upprepa|gjenta|card|cvc|cvv|csc|iban)\\b|нов|повтор|新|确认|確認|再|security.?code|\\b(key|secret|token|passphrase|mnemonic)\\b|(seed|recovery|secret).?(phrase|words)/i.test(own) && !document.querySelector('[autocomplete^="cc-"],input[name*="cardnum" i],input[id*="cardnum" i]') };
  }
  if (!code && (/card.?(number|no\\b)|cvc|cvv|passwor|passwd|\\bpwd|\\bpsw|passphrase|api.?key|secret|kennwort|passwort|mot.?de.?passe|contrase|senha|palavra.?passe|wachtwoord|senord|adgangskode|passord|salasana|hasło|parola|пароль|密码|密碼|パスワード|비밀번호/i.test(words) || /kart(en|e)?.?(nummer|nr)|kaart.?nummer|kort.?nummer|n[uú]m(ero|éro)?.{0,6}(carte|tarjeta|cart[aã]o|carta)|prüfziffer|карт|卡号|卡號|カード番号|카드/i.test(words) || (paying && /security.?code/i.test(words)))) return { kind: 'secret' };
  return { kind: 'text', type: code ? 'code' : ['email', 'tel', 'url', 'number', 'search', 'date', 'time', 'datetime-local', 'month', 'week'].includes(type) ? type : '', lines: tag === 'TEXTAREA' || e.isContentEditable, name: name(), value: value.slice(0, 5000) };
}`;
// A box that was ever a password's stays a secret, also once the page shows what's in it: its "Show" button makes it a
// plain one, or puts a plain one in its place. Watched from when the page is first used so, in what's in its shadow roots
// too; a frame is watched by itself (shows). → whether one shows its words now, or did since `from` (a picture may be of
// a moment ago: one held down to look is hidden again before anyone asks).
const WATCH = `(from) => {
  const ever = window.__pylEver || (window.__pylEver = new WeakSet());
  let W = window.__pylWatch;
  if (!W) {
    W = window.__pylWatch = { roots: new Set(), gone: [], own: new WeakSet(), on: false, any: false, last: 0 };
    const opts = { subtree: true, childList: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden'], attributeOldValue: true };
    const add = (e) => { ever.add(e); W.any = true; }, pw = (e) => e.type === 'password', plain = (e) => /^(text|search|tel|email|number|url)$/.test(e.type);
    const inputs = () => { const l = []; for (const r of W.roots) { if (r.isConnected) l.push(...r.querySelectorAll('input')); else W.roots.delete(r); } return l; };
    const each = (n, f) => { if (n.nodeType === 1) f(n); if (n.querySelectorAll) for (const e of n.querySelectorAll('*')) f(e); };
    W.see = (n) => each(n, (e) => { if (e.tagName === 'INPUT' && pw(e)) add(e); if (e.shadowRoot) root(e.shadowRoot); });
    const root = (r) => { if (W.roots.has(r)) return; W.roots.add(r); W.obs.observe(r, opts); W.see(r); };
    // One that took a password's place: the same words, or the same name just after.
    const took = (e) => e.autocomplete !== 'one-time-code' && W.gone.some((g) => ['name', 'id', 'placeholder'].some((k) => g[k] && g[k] === e[k]));
    // The user's name, called so and in plain sight beside the password's: a box of its own, which may say the same (admin,
    // admin). Any other may be the one "Show" puts the words in, also one that waits empty, off screen or clipped.
    const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length > 0;
    const over = (a, b) => { const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom; };
    const inView = (e) => { const r = e.getBoundingClientRect(); return seen(e) && r.width > 20 && r.height > 8 && e.getRootNode().elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).includes(e); };
    const user = (e) => { const s = [e.name, e.id, e.autocomplete, e.placeholder].join(' '); return /user|mail|login/i.test(s) && !/pass|pw|psw|secret|show|plain|visible|clear/i.test(s); };
    W.check = (all) => {
      const l = inputs(), now = Date.now();
      if (all) for (const e of l) if (pw(e) || /disc|circle|square/.test(getComputedStyle(e).webkitTextSecurity || '')) add(e);
      if (!W.any) return false;
      const words = new Set([...l.filter((e) => ever.has(e)), ...W.gone].map((e) => e.value).filter((v) => v.length > 3));
      const hides = l.filter((e) => pw(e) && seen(e));
      let on = false;
      for (const e of l) {
        if (!plain(e)) continue;
        if (!ever.has(e) && !W.own.has(e) && hides.length && user(e) && inView(e) && !hides.some((h) => over(h, e))) W.own.add(e);
        if (!ever.has(e) && ((words.has(e.value) && !W.own.has(e)) || took(e))) add(e);
        if (ever.has(e) && e.value && seen(e) && !/disc|circle|square/.test(getComputedStyle(e).webkitTextSecurity || '')) on = true;
      }
      if (on || W.on) W.last = now;
      return (W.on = on);
    };
    W.obs = new MutationObserver((l) => {
      for (const m of l) {
        if (m.type === 'attributes') {
          if (m.attributeName !== 'type') continue;
          if (String(m.oldValue).toLowerCase() === 'password') add(m.target);
          if (m.target.tagName === 'INPUT' && pw(m.target)) { if (ever.has(m.target) && m.target.value) W.last = Date.now(); add(m.target); }
        } else for (const n of m.removedNodes) each(n, (e) => { if (e.tagName === 'INPUT' && ever.has(e)) { const g = { name: e.name, id: e.id, placeholder: e.placeholder, value: e.value }; W.gone.push(g); setTimeout(() => W.gone.splice(W.gone.indexOf(g), 1), 3000); } });
      }
      for (const m of l) m.addedNodes.forEach((n) => W.see(n));
      if (W.any) W.check();
    });
    root(document);
  } else if (Date.now() - W.seen > 1000) W.see(document); // (a shadow root made since says nothing)
  if (!(Date.now() - W.seen <= 1000)) W.seen = Date.now();
  return W.check(true) || (!!from && W.last >= from);
}`;
// For a tab Pylon leaves alone, the frames in it: only looked at, nothing left there.
const PLAIN = "[...document.querySelectorAll('input')].some((e) => /^(text|search|tel|email)$/.test(e.type) && e.value && e.getClientRects().length > 0 && /passwor|passwd|kennwort|passwort|mot.?de.?passe|contrase|senha/i.test([e.name, e.id, e.placeholder, e.autocomplete].join(' ')))";
const watchSecrets = (t) => shows(t).catch(() => {});
// A card's number, whatever the box is called.
const isCard = (v) => { const d = String(v).replace(/[\s-]/g, ''); return /^[3-6]\d{13,18}$/.test(d) && [...d].reverse().reduce((n, c, i) => n + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0; };
// The field with the keyboard, emptied of what it had or (a date: nothing types there) set; left once it's written, so the page hears of it.
const READY = `() => { const deep = (d) => { let e = d.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; return e; }; const e = deep(document);
  if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } else if (e.select) e.select(); return true; }`;
// The box tapped for a password, kept to know it by: only that one gets what's typed for it.
const ACTIVE = '() => { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; ';
const HOLD = ACTIVE + 'window.__pylTap = e; return !!e; }', HELD = ACTIVE + 'return !!e && window.__pylTap === e; }';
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
// Something of the vault's is on the page: no picture of it. A sign-in's password only fills a box that hides it, and what follows is the user's.
const secret = (t) => !!t.vaultFilled && !(t.far && t.vaultFilled === 'login');
const hostOf = (t) => { try { return new URL(t.wc.getURL()).host.replace(/^www\./, ''); } catch (e) { return ''; } };
const run = (t, fn, ...a) => within(t.evalIsolated(`(${fn})(${a.map((x) => JSON.stringify(x === undefined ? null : x)).join(',')})`, WORLD), 4000, null);

// Whether a password's words show on the page or in a frame of it, now or since just before `at` (when a picture of it was made); null: can't tell.
async function shows(t, at) {
  const from = (at || Date.now()) - 500, main = t.wc.mainFrame, kids = main.framesInSubtree.length > 1;
  const l = [run(t, WATCH, at ? from : 0).catch(() => null)];
  if (kids && t.manual) for (const f of main.framesInSubtree) { if (f !== main) l.push(within(f.executeJavaScript(PLAIN).catch(() => null), 1500, null)); }
  // A frame that hangs (an ad's) draws nothing new: after 5 s it counts as it last answered, or it would stop every picture.
  const said = t.farShows || (t.farShows = new Map());
  const frames = kids && !t.manual ? await within(t.frames(800).catch(() => null), 3000, null) : [];
  if (!frames) l.push(null);
  for (const f of frames || []) {
    const was = said.get(f.frameId) || { on: false, hung: 0 };
    said.set(f.frameId, was);
    if (f.hung) { was.hung = was.hung || Date.now(); l.push(was.on || (Date.now() - was.hung > 5000 ? false : null)); continue; }
    was.hung = 0;
    l.push(within(t.evalFrame(f, `(${WATCH})(${at ? from : 0})`, WORLD).catch(() => (/^(https?|about|blob|data):|^$/.test(f.url) ? null : false)), 1500, null).then((v) => { if (v !== null) was.on = v; return v; }));
  }
  const r = await Promise.all(l);
  return r.includes(true) ? true : r.includes(null) ? null : false;
}
// Its own errors are for the phone to say. o: { tab(task) → { tab, name, conn } or null, awake(tab) keeps it drawn, guide(id) → the guide waiting in that task, said(tab) (the phone used it), mac() }
function pages(o) {
  const NO = { secret: () => `Type it on ${o.mac()}. Keys and cards are never typed on a phone.`, password: () => `Passwords are typed on a phone only to sign in. Type it on ${o.mac()}.`, closed: () => `This part of the page can only be written in on ${o.mac()}.`, file: () => `Choose the file on ${o.mac()}.` };
  // Whatever waits for the page also ends when the page stops to ask something (its alert or confirm).
  const orBox = (t, p) => { let on = true; return Promise.race([p, (async () => { while (on) { await sleep(60); if (t.dialog && !t.dialog.done) return null; } return null; })()]).finally(() => { on = false; }); };
  // The page, as it is now. have: the picture the phone has: the same one isn't sent again.
  async function look(task, a) {
    const x = o.tab(task);
    if (!x) return { none: true };
    const t = x.tab, out = { conn: x.conn, name: x.name, title: t.title || '', host: hostOf(t), loading: !!t.wc.isLoading() };
    // Used live, its pictures come by themselves (site-far.js): only the words then.
    if (a.live) Object.assign(out, { live: true, tab: t.wc.id, vw: t.view.getBounds().width / t.wc.getZoomFactor() });
    if (t.manual && !t.far) return Object.assign(out, { why: `It’s open for you on ${o.mac()}.` });
    if (t.dialog && !t.dialog.done) return Object.assign(out, { box: { type: t.dialog.type, message: t.dialog.message.slice(0, 1000) } });
    if (t.phoneSays) { out.say = t.phoneSays; t.phoneSays = ''; }
    if (secret(t)) return Object.assign(out, { why: 'Pylon filled in something private here. The page shows again once it moves on.' });
    const SHOWS = 'A password shows on the page. It’s back here once that’s hidden.';
    if (await orBox(t, shows(t))) return Object.assign(out, { why: SHOWS });
    // held: the box tapped for a password is still the one with the keyboard. If not, the phone's own box shuts.
    if (a.live) { if (t.phoneField) out.held = !!(await orBox(t, run(t, HELD))); return out; }
    await o.awake(t);
    let made = Date.now();
    let img = await orBox(t, within(t.wc.capturePage().catch(() => null), 3000, null));
    if (t.vaultFilled || t.manual) return look(task, a); // (meanwhile)
    if (t.dialog && !t.dialog.done) return look(task, a);
    if (!img || img.isEmpty()) {
      const { nativeImage } = require('electron');
      made = Date.now();
      const r = await orBox(t, within(t.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 }).catch(() => null), 2500, null));
      if (t.vaultFilled || t.manual) return look(task, a);
      if (r && r.data) img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64'));
    }
    if (t.dialog && !t.dialog.done) return look(task, a);
    if (!img || img.isEmpty()) return Object.assign(out, { why: out.loading ? 'The page is loading.' : `No picture of the page. Pylon’s window may be hidden on ${o.mac()}.` });
    const seen = await shows(t, made);
    if (seen !== false) return Object.assign(out, { why: seen ? SHOWS : 'The page is busy. Its picture comes once it answers.' });
    // Where to look: where the agent just was.
    const { width } = img.getSize(), wide = Math.min(width, a.big ? LARGE : SMALL), b = (wide < width ? img.resize({ width: wide, quality: a.big ? 'best' : 'good' }) : img).toJPEG(a.big ? 72 : 60);
    const is = crypto.createHash('sha1').update(b).digest('base64').slice(0, 12), at = t.agentSpot;
    return Object.assign(out, { is, vw: t.view.getBounds().width / t.wc.getZoomFactor(), at: at && Date.now() - at.at < MINE_MS ? at.to : null }, is === a.have ? {} : { src: 'data:image/jpeg;base64,' + b.toString('base64') });
  }
  // Used from the phone: only while a guide or a sign-in waits there, and only its page.
  function mine(id) {
    const g = o.guide(id), t = g && !g.end ? g.tab : (o.signin(id) || {}).page;
    if (!t || t.wc.isDestroyed()) throw new Error('The agent has gone on with the page.');
    if ((t.manual && !t.far) || secret(t)) throw new Error(`Finish this page on ${o.mac()}.`);
    return t;
  }
  // The page live, for a phone that may use it: which.
  function live(id) { const g = o.guide(id), t = g && !g.end ? g.tab : (o.signin(id) || {}).page; return t && !t.wc.isDestroyed() && (!t.vaultFilled || t.vaultFilled === 'login') ? t : null; }
  // A password box, for the phone: only on the page of a sign-in that waits (never a guide's).
  const signsIn = (id, t) => { const g = o.guide(id); return !(g && !g.end) && (o.signin(id) || {}).page === t; };
  const asPw = (id, t, f) => (f && f.pw && signsIn(id, t) ? { kind: 'password', name: f.name } : null);
  const noOf = (f) => NO[f.pw ? 'password' : f.kind]();
  const spot = async (t, a) => {
    await o.awake(t); // (a page not drawn takes no clicks)
    const v = await run(t, '() => [innerWidth, innerHeight]');
    if (!v) throw new Error('The page doesn’t answer. Try again.');
    const in1 = (n) => Math.min(0.9999, Math.max(0, Number(n) || 0));
    return [Math.round(in1(a.x) * v[0]), Math.round(in1(a.y) * v[1])];
  };
  // (A tab Pylon leaves alone has no debugger: the same as input of its window, which says nothing when it's in: a moment for it.)
  const RAW = { mouseMoved: 'mouseMove', mousePressed: 'mouseDown', mouseReleased: 'mouseUp', mouseWheel: 'mouseWheel' };
  const mouse = async (t, type, x, y, e) => (t.manual ? t.wc.sendInputEvent(Object.assign({ type: RAW[type], x, y }, e, type === 'mouseWheel' ? { deltaX: 0, deltaY: -e.deltaY } : {})) || sleep(60) : within(t.cdp('Input.dispatchMouseEvent', Object.assign({ type, x, y }, e)), 2500));
  async function tap(id, a) {
    const t = mine(id), [x, y] = await spot(t, a);
    if (t.dialog && !t.dialog.done) return { kind: '' };
    await shows(t); // (watched from here on)
    const f = (await run(t, FIELD, [x, y])) || { kind: '' };
    if (f.kind === 'choose') return f.off ? { kind: '' } : f; // (a click would open the Mac's own menu)
    if (NO[f.kind] && f.kind !== 'closed' && !asPw(id, t, f)) return { kind: 'no', why: noOf(f) };
    mine(id); // (it may have gone on meanwhile)
    o.said(t); t.phoneAt = Date.now();
    if (t.phoneChooser) await t.phoneChooser.end();
    const chooser = t.phoneChooser = t.manual ? null : await t.catchChooser().catch(() => null); // a button that opens the Mac's file picker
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
    if ((t.dialog && !t.dialog.done) || !['text', 'closed', 'secret'].includes(f.kind)) return { kind: '' };
    const now = await run(t, FIELD);
    if (!now) return { kind: '' };
    const pw = asPw(id, t, now);
    t.phoneField = !!pw && !!(await run(t, HOLD));
    return pw || (NO[now.kind] ? { kind: 'no', why: noOf(now) } : now.kind === 'text' ? now : { kind: '' });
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
    // What was typed as a password goes into a password box only, and nothing else does.
    const pw = asPw(id, t, f);
    if (!f || (a.pw ? !pw : f.kind !== 'text')) return { kind: 'no', why: f && NO[f.kind] && !pw ? noOf(f) : 'That field isn’t there any more. Tap it again.' };
    // Another page came, or another box has the keyboard: what was meant for the one tapped goes nowhere else.
    if (pw && !(await run(t, HELD))) return { kind: 'no', why: 'The page has changed. Tap the box again.' };
    if (isCard(text)) return { kind: 'no', why: NO.secret() };
    mine(id);
    o.said(t); t.phoneAt = Date.now();
    if (/^(date|time|datetime-local|month|week)$/.test(f.type)) await run(t, SET, text);
    else if (t.manual) { await run(t, READY); if (text) await within(t.wc.insertText(text), 4000); else t.wc.delete(); }
    else { const ready = await run(t, READY); if (pw && !(ready && await run(t, HELD))) return { kind: 'no', why: 'The page has changed. Tap the box again.' }; if (text) await within(t.cdp('Input.insertText', { text }), 4000); else { await t.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); await t.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); } }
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
  return { live, code, look, tap, scroll, type, choose, box, back };
}
const asksPassword = (t) => run(t, `() => [...document.querySelectorAll('input[type=password]')].some((e) => e.getClientRects().length > 0)`);
// The box for a one-time code the page asks for, if it does (a sign-in that isn't through yet).
// (also: in manual mode too, where Pylon only looks)
const asksCode = async (t, also) => ((t.manual && !also) || t.wc.isDestroyed() ? null : run(t, CODE).catch(() => null));
module.exports = { asksPassword, shows, pages, watchSecrets, asksCode };
