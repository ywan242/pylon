'use strict';
// Where opening an address led (pyl web … open, src/pylon.js). Right after a sign-in a site is often still sending its page
// on to where someone was before (GoDaddy), and what an agent asked for is lost on the way.
const SIGNING = require('./signing');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// open(): opens url in the tab, → what the tool says. When the site went on by a sign-in address and came out at another
// page, it's opened once more. Not when the site itself answers that address with another page, also after renewing its
// session on the way: opening it again could do something twice. still(): throws when the agent may no longer.
async function arrive(tab, url, signInUrl, open, still) {
  const wc = tab.wc, since = Date.now();
  let at = '', through = false, last = since; // through: by a sign-in, and not at what was asked for since. at: the page that came last (the tab's own address can be one only on its way)
  const main = (e) => e && e.isMainFrame && !e.isSameDocument;
  const by = (to) => { last = Date.now(); if (SIGNING.samePage(to, url)) through = false; else if (signInUrl(to)) through = true; };
  const on = {
    'did-start-navigation': (e) => { if (main(e)) last = Date.now(); },
    'did-redirect-navigation': (e) => { if (main(e)) by(e.url); },
    'did-navigate': (e, to) => { at = to; by(to); },
    'did-navigate-in-page': (e, to, top) => { if (top) at = to; },
  };
  const there = () => SIGNING.samePage(at, url);
  for (const k of Object.keys(on)) wc.on(k, on[k]);
  // Opened, and then until it has stayed on one page for a moment (10 s at most): its script may send it on once it's there.
  // over: nothing more to look at (it failed, was closed, or it's a file, which leaves the page where it was).
  const moving = () => Date.now() - last < 1200 || (!tab.domReady && wc.isLoadingMainFrame());
  const go = async () => {
    const r = await open();
    if (r.isError || r.asking) return { r, over: true };
    for (const until = Date.now() + 10000; !wc.isDestroyed() && Date.now() < until && moving();) await sleep(150);
    if (wc.isDestroyed() || !at || (tab.got && tab.got.at >= since)) return { r, over: true };
    const said = (r.content || []).some((x) => String(x.text || '').includes(tab.url)); // (else it has gone on since)
    return { r: said ? r : { content: [{ type: 'text', text: `Loaded ${tab.title || '(no title)'} · ${tab.url}${tab.status ? `\nHTTP ${tab.status}` : ''}` }] } };
  };
  try {
    const one = await go();
    if (one.over || there() || signInUrl(at) || !through) return one.r;
    still();
    const two = await go();
    if (!two.over && !there()) two.r.content[0].text += `\nThat isn't the page asked for: it came instead of ${url}, twice.`;
    return two.r;
  } finally { if (!wc.isDestroyed()) for (const k of Object.keys(on)) wc.off(k, on[k]); }
}

// Signed out, some addresses lead to a page for anyone on another host, with a “Sign in” (Google Calendar), and never ask.
// → where that “Sign in” leads, or ''. Only when it's clear: it leads back to the address asked for, or they have been in at that very
// address (been).
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const none = new Set(); // the pages that had no “Sign in”: looked at once from then on, not waited for
const elsewhere = (tab, url, signInUrl) => { const at = tab.wc.isDestroyed() ? '' : tab.wc.getURL(); return /^https?:/.test(at) && host(at) !== host(url) && !signInUrl(at); };
async function door(tab, url, been, signInUrl) {
  let page = '';
  for (let i = 0; i < 4 && elsewhere(tab, url, signInUrl); i++) { // (one drawn by scripts has it a moment later)
    const to = await SIGNING.doorOf(tab);
    if (to) return signInUrl(to) && (been || back(to, host(url))) ? to : '';
    page = `${host(url)} ${tab.wc.isDestroyed() ? '' : tab.wc.getURL().split(/[?#]/)[0]}`;
    if (none.has(page)) return '';
    await sleep(400);
  }
  if (page) none.add(page);
  return '';
}
const back = (to, h) => { try { return [...new URL(to).searchParams.values()].some((v) => host(v) === h); } catch (e) { return false; } };
module.exports = { arrive, door, elsewhere };
