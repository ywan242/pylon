'use strict';
// Signing in, by what a page shows: never by its address (/auth is a part of an app at one site, a sign-in at the next).
// An agent that reads a page judges it itself (pyl web … needs-sign-in). Pylon alone goes only by evidence: a box for a
// password or a code. Can't tell: not signed out.
const CHROME = require('./chrome');
const { asksCode } = require('./phone-page');

// A box to type a password into, on a page with no way to sign out. Not a secret the page shows masked (a Shopify app's
// client secret), or a change-password form.
const PASSWORD = String.raw`(() => {
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const label = (el) => [el.innerText || el.textContent, el.getAttribute('aria-label'), el.title, el.value].filter(Boolean).join(' ').trim();
  const buttons = Array.from(document.querySelectorAll('a, button, input[type=submit], [role=button], [role=menuitem]'));
  if (buttons.some((el) => /^(sign ?out|log ?out|logout)$/i.test(label(el)))) return false;
  const go = buttons.some((el) => shown(el) && /^(sign ?in|log ?in|login|continue|next|submit|verify)/i.test(label(el)));
  // A box already filled with no button to send it is a secret shown masked.
  return Array.from(document.querySelectorAll('input[type=password]')).some((el) => shown(el) && !el.readOnly && !el.disabled && el.autocomplete !== 'new-password' && (!el.value || go));
})()`;
// A page to sign in at that asks who it is first: a box for a user name (or an email beside “Sign in”), or “Continue with Google”. Told to
// the agent that opened it, and nothing more: a shop's page may have such a box too.
const NAME = String.raw`(() => {
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const label = (el) => [el.innerText || el.textContent, el.getAttribute('aria-label'), el.title, el.value].filter(Boolean)[0]?.trim() || '';
  const all = (q, at = document) => Array.from(at.querySelectorAll(q)), BUTTONS = 'a, button, input[type=submit], [role=button], [role=menuitem]', buttons = all(BUTTONS);
  if (buttons.some((el) => /^(sign ?out|log ?out|logout)$/i.test(label(el)))) return false;
  if (buttons.some((el) => shown(el) && /^(sign ?in|log ?in|continue) with (google|apple|microsoft|github|facebook)\b/i.test(label(el)))) return true;
  return all('input').some((el) => shown(el) && !el.readOnly && !el.disabled && (/\b(username|webauthn)\b/.test(el.autocomplete)
    || (/^(email|text)$/.test(el.type) && el.form && all(BUTTONS, el.form).some((b) => shown(b) && /^(sign ?in|log ?in|login)$/i.test(label(b))))));
})()`;
const within = (p, ms) => { let timer; return Promise.race([p, new Promise((r) => { timer = setTimeout(r, ms, false); })]).finally(() => clearTimeout(timer)); };
const asksPassword = async (tab) => !tab.wc.isDestroyed() && !(tab.dialog && !tab.dialog.done) && !!(await within(tab.evalIsolated(PASSWORD, 'pylon-signin').catch(() => false), 10000));
const asksName = async (tab) => !tab.wc.isDestroyed() && !!(await within(tab.evalIsolated(NAME, 'pylon-signin').catch(() => false), 10000));
// At a step of signing in, as the page shows it. → 'box' (for a password or a code), 'window' (one it opened meanwhile,
// “Continue with Google”), 'loading' or ''.
async function stepOf(tab) {
  if (tab.wc.isDestroyed() || (tab.wc.isLoadingMainFrame() && !tab.domReady)) return 'loading';
  if (await asksPassword(tab) || await asksCode(tab, true)) return 'box';
  return tab.mgr.all().some((x) => x.opener === tab && !x.wc.isDestroyed() && x.born >= (tab.signingAt || 0)) ? 'window' : '';
}

// The agent that waits for a sign-in says when they're in, by the page they've come to: its title and address without what's
// theirs (told, src/chrome.js), never what's on it. Asked at each page once, after it has stayed a moment; not at the
// one they began at, until they've been elsewhere or a box was there and went.
// ask(x), ask.there(): an agent waits; known(url): a page they were in at before, or the one asked for.
function makeJudge({ ask, known }) {
  const asked = new Map(), wrong = new Set(); // what it was asked about; and where its yes was wrong: not asked again, whatever the title (Chrome puts its own on a page it can't show again)
  let first = '', left = 0, on = { key: '', since: 0 };
  // (key: without numbers, a title may count down: “Approve within 4:59”)
  const place = (p) => `${left} ${p.url}`, key = (p) => `${left} ${CHROME.told.url(p.url)} ${CHROME.told.title(p.title).replace(/\d+/g, '#')}`;
  const about = (p, quiet) => {
    const a = Object.assign(asked.get(key(p)) || { n: asked.size + 1 }, { url: p.url, title: p.title });
    asked.set(key(p), a);
    const x = { n: a.n, title: CHROME.told.title(p.title), url: CHROME.told.url(p.url), known: known(p.url), chrome: !!p.chrome };
    if (!quiet) ask(x);
    return x;
  };
  return {
    begin(p) { if (!first) first = p.url; },
    away() { left = left || 1; }, // (at another site, or in by another tab)
    step() { left++; on = { key: '', since: 0 }; }, // (a box or a window is there: what comes after is another page)
    // Where they are now, looked at every second or so. A title says the most, and in Chrome comes up to ten seconds after the page.
    at(p) {
      if (!first) first = p.url;
      if (!left && p.url !== first) left = 1;
      if (on.key !== place(p)) on = { key: place(p), since: Date.now() };
      if (!left || !ask.there() || wrong.has(place(p)) || asked.has(key(p))) return;
      if (Date.now() - on.since > (known(p.url) ? 1000 : !p.title ? 9000 : p.far ? 8000 : 2500)) about(p);
    },
    // Its yes, about page n: only while they're still there (it takes some seconds, and the next page may be one to enter a code at).
    // → 'in', 'no' (said here before, and they weren't), or { page }: the one they're at now.
    says(n, p) {
      const a = [...asked.values()].find((x) => x.n === n);
      if (wrong.has(place(p))) return 'no';
      if (!a || a.url !== p.url || (asked.get(key(p)) !== a && a.title)) return { page: about(p, true) };
      wrong.add(place(p)); // (in, this is over; else a second yes there would end it again)
      return 'in';
    },
  };
}
module.exports = { PASSWORD, asksPassword, asksName, stepOf, makeJudge };
