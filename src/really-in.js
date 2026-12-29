'use strict';
// The user says they're in (“I'm signed in”), on a page that doesn't show it. Pylon looks for itself, in a page out of sight
// with the same sign-in: theirs stays as it is, with a code half typed or a sign-up half made.
// Believed only for what's sure. A wrong yes sends the agent on to a page nobody is signed in at; a wrong no costs little:
// at the next page inside, the wait goes on by itself.
const SIGNING = require('./signing');
const ALL = 12000, ONE = 5000; // for all of it, and for one page
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
// Without what's after the “?”: a ticket used once, or a thing done by opening it.
const bare = (u) => { try { const x = new URL(u); x.search = ''; return x.href; } catch (e) { return ''; } };
// Any “Log in” in the page, also one it hides (behind a menu, on a narrow page).
const LOGIN = String.raw`[...document.querySelectorAll('a, button, [role=button], [role=menuitem]')].some((e) => /^(sign|log) ?in$/i.test(String(e.textContent || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()))`;
const PASSWORD = "[...document.querySelectorAll('input[type=password]')].some((e) => e.getBoundingClientRect().width > 0)";

// o: { tab, opened: the page an agent asked for, sent: it had sent them to sign in, home: where they landed another time,
// seen: where the front page led while they were signed out, when Pylon was there,
// start: the sign-in page, front: the site's address, signInUrl, asksCode, peek(partition) → { wc, held(), close() } (src/out-of-sight.js),
// over() → stopped, others(tab) → it's another connection's, leads({ sites, front }): told where the site's own addresses lead on another domain (ledTo, src/signing.js) }
// → the address of a page they're in at, or ''.
async function reallyIn(o) {
  const by = Date.now() + ALL, over = () => Date.now() > by || o.tab.wc.isDestroyed() || o.over();
  let p = null, end = false;
  const look = (async () => {
    p = o.peek(o.tab.partition);
    const me = { wc: p.wc, domReady: true, manual: false, mgr: { all: () => [] }, evalIsolated: (js) => p.wc.executeJavaScriptInIsolatedWorld(1207, [{ code: js }]) };
    const here = o.front || o.home || o.opened || o.start, led = { sites: [], front: '' }, start = bare(o.start);
    const ours = (u) => SIGNING.isAt(u, here) || led.sites.some((x) => SIGNING.isAt(u, x));
    // What an address shows them: 'in' (a way to sign out), 'maybe' (nothing of signing in), 'step', or '' (a sign-in page, a code, no answer).
    // leads: one of the site's own addresses: another domain it leads to, by itself, to a page that's no step, is the site's too.
    const at = async (url, leads) => {
      if (!url || end) return '';
      let ready = false;
      const onReady = () => { ready = true; }, till = Date.now() + ONE;
      p.wc.once('dom-ready', onReady);
      p.wc.loadURL(url).catch(() => {});
      while (!end && !p.held() && Date.now() < till && !(ready && !p.wc.isLoading())) await sleep(100);
      if (!end && ready && !p.held()) await sleep(900); // (its scripts draw, or send them on)
      if (end) return '';
      p.wc.removeListener('dom-ready', onReady);
      const u = p.wc.getURL();
      if (p.held() || !ready || !/^https?:/.test(u) || o.signInUrl(u)) return '';
      const far = !ours(u);
      if (far && (!leads || SIGNING.siteOf(u) === SIGNING.siteOf(here) || SIGNING.stepUrl(u))) return '';
      // At a service others sign in through (a firm's apps at Okta): theirs when an address of theirs leads there, not only the
      // sign-in page, and it has a way to sign out.
      const service = far && SIGNING.isService(u);
      if (service && url === start) return '';
      // Where the front page leads opens for anyone, unless it sent them to sign in, or led them elsewhere before.
      if (url === o.front && !(o.sent && SIGNING.samePage(url, o.opened)) && !SIGNING.isAt(u, here)) led.front = o.seen || u;
      if (await o.asksCode(me, true)) return '';
      const x = await SIGNING.at(me, ours(u) && SIGNING.isAt(u, here) ? here : u);
      if (service && x !== 'in') return '';
      if (x !== 'in' && await me.evalIsolated(PASSWORD).catch(() => true)) return '';
      const says = x || (await me.evalIsolated(LOGIN).catch(() => true) ? 'step' : 'maybe');
      if (far && says !== 'step') led.sites.push(u);
      return says;
    };
    const now = () => p.wc.getURL(), stays = (url) => SIGNING.samePage(now(), url);
    // The page that was asked for sent them to sign in, and opens now. (A step itself, as a sign-up, opens for anyone.)
    if (o.opened && !SIGNING.stepUrl(o.opened)) {
      const x = await at(o.opened, true);
      if (x === 'in' || (x && o.sent && stays(o.opened))) return now();
      if (led.sites.length) { if (!SIGNING.samePage(o.front, o.opened)) await at(o.front, true); if (!end) o.leads(led); }
      return '';
    }
    // Another page of the site's here shows them in (the link in the mail opened there): it does in this one too.
    const beside = async (base, far) => {
      for (const x of o.tab.mgr.all()) {
        if (x === o.tab || x.wc.isDestroyed() || x.private || x.partition !== o.tab.partition || hostOf(x.wc.getURL()) !== hostOf(base) || (far && o.others(x))) continue;
        if (await SIGNING.at(x, base) === 'in' && await at(x.wc.getURL()) === 'in') return true;
      }
      return false;
    };
    if (await beside(here)) return now();
    // Where they landed another time opens at its own address, or the sign-in page sends them on there. (The front page opens for anyone.)
    const home = o.home && !SIGNING.samePage(o.home, o.front) ? bare(o.home) : '';
    const two = [home, start];
    for (const u of home && !ours(home) ? two.reverse() : two) { const x = await at(u, u !== home); if (x === 'in' || (x === 'maybe' && home && stays(home))) return now(); }
    if (await at(o.front, true) === 'in') return now();
    for (const x of led.sites) if (await beside(x, true)) return now();
    if (!end && led.sites.length) o.leads(led);
    return '';
  })().catch(() => '');
  const stop = (async () => { while (!end && !over()) await sleep(150); return ''; })();
  try { return await Promise.race([look, stop]); } finally { end = true; if (p) p.close(); }
}
module.exports = { reallyIn };
