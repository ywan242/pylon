'use strict';
const { PARTITION } = require('./tabs');
const { session, app, safeStorage, WebContentsView, net } = require('electron');
const SV = require('./services');
const { hostOf } = require('./vault');
const KEY_PLACE = require('./key-place');
const OUT = require('./out-of-sight');
const { signInUrl } = require('./pylon');
const SCR = require('./screens');
// Handed in (main.js, give):
//   ground: pushState kindOf sleep
//   layout-main: paneNow
//   mail-main: mailNow
//   main: conns settings tools
//   tabs-main: connOfTab
let conns, pushState, kindOf, connOfTab, settings, mailNow, paneNow, sleep, tools;
function take(o) {
  ({ conns = conns, pushState = pushState, kindOf = kindOf, connOfTab = connOfTab, settings = settings, mailNow = mailNow,
    paneNow = paneNow, sleep = sleep, tools = tools } = o);
}

// A tab in a connection's own cookie store (a second account of a site) is that connection's.
const ownStore = (t) => (t.partition && t.partition !== PARTITION ? conns.ofStore(t.partition, t.url) : null);
// Any other page is of the connection in the store all share: a site whose only one has its own isn't signed in here.
const sharedConn = (url) => { const c = conns.forUrl(url); return c && !c.partition ? c : null; };
/* Cookie stores. Pages share one; a second account of a site has its own. Each gets the same set-up
   (Pylon's own pages, downloads, the user agent, passkeys): eachSession runs a set-up on every store
   there is and every one made later; readySession makes one ready before its first page. */
const sessionHooks = [];
const sessionsReady = new Set();
function eachSession(fn) { sessionHooks.push(fn); for (const p of sessionsReady) fn(session.fromPartition(p)); }
function readySession(p) {
  if (!p || sessionsReady.has(p)) return;
  sessionsReady.add(p);
  for (const fn of sessionHooks) fn(session.fromPartition(p));
}
const allStores = () => [PARTITION].concat(conns.list().map((c) => c.partition).filter(Boolean));
const PALETTE = ['#2F5D50', '#2C4A7A', '#7A4E9C', '#9C4E4E', '#3A6B8C', '#8C6A2F', '#4E7A3A', '#5A4E9C', '#3A3A40'];
function look(c) {
  if (!c) return { letter: '', color: '' };
  if (c.kind === 'ssh') return { letter: '›', color: '#334155', fg: '#7BD88F' };
  const icon = c.kind === 'api' ? (siteIcon(c) || c.icon) : c.icon;
  if (icon) return { letter: (c.name.trim()[0] || '?').toUpperCase(), color: '', fg: '', icon, iconSmall: c.iconSmall || '' };
  let h = 0;
  for (const ch of c.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { letter: (c.name.trim()[0] || '?').toUpperCase(), color: c.color || PALETTE[h % PALETTE.length], fg: '#FFFFFF' };
}

/* A website connection's icon: the site's own (the largest it offers: its touch icon, else its
   favicon), kept with the connection as a data URL, so the sidebar, its tabs and its page show it
   even before the site is opened again. Learnt when one of its pages loads, or from the site's
   /favicon.ico when it's added. */
const iconBusy = new Set();
// An API's site: api.github.com → github.com. Its icon is the site's: the website connection's
// when there is one, else the site's own /favicon.ico, learnt when it's added.
const apiSite = SV.siteOf;
// The icons a page names in its <link> tags, the largest first (its touch icon, then by size).
async function pageIcons(url) {
  try {
    const r = await session.fromPartition(PARTITION).fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const html = (await r.text()).slice(0, 300000);
    const attr = (tag, k) => { const m = new RegExp(`\\b${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? m[1] || m[2] || m[3] || '' : ''; };
    return (html.match(/<link\b[^>]*>/gi) || []).map((tag) => ({ rel: attr(tag, 'rel').toLowerCase(), href: attr(tag, 'href'), size: parseInt(attr(tag, 'sizes'), 10) || 0 }))
      .filter((l) => /(^|\s)(icon|apple-touch-icon)(\s|$)/.test(l.rel) && l.href && !/\.svg(\?|$)/i.test(l.href))
      .map((l) => { try { return Object.assign(l, { href: new URL(l.href.replace(/&amp;/g, '&'), r.url || url).href, touch: /apple-touch/.test(l.rel) }); } catch (e) { return null; } })
      .filter((l) => l && /^https?:/.test(l.href)).sort((a, b) => (b.touch - a.touch) || (b.size - a.size)).map((l) => l.href).slice(0, 3);
  } catch (e) { return []; }
}
function siteIcon(c) {
  const site = SV.serviceOf(c, conns.list());
  const web = site && conns.list().find((x) => x.kind === 'web' && x.icon && (x.id === c.of || SV.serviceOf(x) === site));
  return web ? web.icon : '';
}
async function fetchIcon(url) {
  const r = await session.fromPartition(PARTITION).fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return '';
  const type = (r.headers.get('content-type') || '').split(';')[0].trim() || (/\.ico(\?|$)/i.test(url) ? 'image/x-icon' : '');
  if (!/^image\//.test(type)) return '';
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > 200000) return '';
  return `data:${type};base64,${buf.toString('base64')}`;
}
async function learnIcon(c, pageUrl) {
  if (c && c.kind === 'api' && !c.icon && !iconBusy.has(c.id)) {
    const site = apiSite(c.baseUrl);
    if (!site) return;
    iconBusy.add(c.id);
    try {
      for (const u of [`https://${site}/favicon.ico`].concat(await pageIcons(`https://${site}/`))) {
        let data = '';
        try { data = await fetchIcon(u); } catch (e) { /* next */ }
        if (data) { conns.update(c.id, { icon: data, iconFrom: u }); pushState(); return; }
      }
    } finally { iconBusy.delete(c.id); }
    return;
  }
  if (!c || c.kind !== 'web' || iconBusy.has(c.id)) return;
  const home = (c.hosts || [])[0] || '';
  // Only pages at the connection's own address decide (aws.amazon.com, not its console or sign-in
  // pages), so the icon doesn't change with the page; others only when there's none yet.
  const own = pageUrl ? hostOf(pageUrl) === home : true;
  if (c.icon && !own) return;
  iconBusy.add(c.id);
  try {
    let found = [];
    const t = pageUrl && tabs.all().find((x) => x.wc.getURL() === pageUrl);
    if (t) {
      try {
        found = await t.evalIsolated(`(() => { const L = Array.from(document.querySelectorAll('link[rel~="apple-touch-icon"], link[rel~="icon"], link[rel="shortcut icon"]'));
          const size = (l) => Math.max(0, ...String(l.sizes && l.sizes.value || '').split(/\\s+/).map((s) => parseInt(s, 10) || 0));
          return L.map((l) => ({ href: l.href, touch: /apple-touch/.test(l.rel), size: size(l) })).filter((x) => /^https?:/.test(x.href))
            .sort((a, b) => (b.touch - a.touch) || (b.size - a.size)).map((x) => x.href); })()`, 'pylon-icon') || [];
      } catch (e) { /* the page went */ }
    }
    if (!found.length) { try { found = [new URL('/favicon.ico', pageUrl || c.url).href].concat(await pageIcons(new URL('/', pageUrl || c.url).href)); } catch (e) { return; } }
    const best = found[0];
    if (c.iconFrom === best && c.icon) return;
    for (const u of found.slice(0, 3)) {
      let data = '';
      try { data = await fetchIcon(u); } catch (e) { /* next */ }
      if (data) { conns.update(c.id, { icon: data, iconFrom: u }); return; }
    }
  } finally { iconBusy.delete(c.id); }
}

// What seals the vault and the devices' keys (src/key-place.js: where its key is).
const sealer = () => KEY_PLACE.place({ dir: app.getPath('userData'), own: !!process.env.PYLON_DATA_DIR, safeStorage });

// A website connection's signed-in page: where a tab of it lands when it leaves the sign-in
// pages (the AWS console, after its sign-in). Its tab opens there, and the check looks there.
// A page that looks signed in: something to sign out with, or the account's own button ("Google
// Account: …", "Your profile"), and no Sign in / Log in button on show. For a site signed in to
// already (Gmail, after signing in to Google once), where no sign-in is ever seen.
const LOOKS_SIGNED_IN = String.raw`(() => {
  const label = (el) => [el.innerText || el.textContent, el.getAttribute('aria-label'), el.title, el.getAttribute('data-tooltip')].filter(Boolean).join(' ').trim();
  const all = [...document.querySelectorAll('a, button, [role=button], [role=menuitem], [aria-label]')];
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  if ([...document.querySelectorAll('input[type=password]')].some((el) => shown(el) && !el.readOnly && !el.disabled)) return false;
  if (all.some((el) => shown(el) && /^(sign ?in|log ?in|login)$/i.test(label(el)))) return false;
  return all.some((el) => /\b(sign ?out|log ?out|logout)\b/i.test(label(el)) || /^(google account|account|your profile|profile|my account)\b/i.test(el.getAttribute('aria-label') || '') || /@[\w-]+\.\w/.test(el.getAttribute('aria-label') || ''));
})()`;
async function looksSignedIn(t) {
  try { return !!(await Promise.race([t.evalIsolated(LOOKS_SIGNED_IN, 'pyl-signedin'), new Promise((r) => setTimeout(() => r(false), 3000))])); } catch (e) { return false; }
}
// Its signed-in page: where it is now, once it looks signed in.
function homeFrom(t, c) {
  let home = '';
  try { const u = new URL(t.url); home = u.origin + u.pathname; } catch (e) { return; }
  if (c.home !== home) conns.update(c.id, { home });
  conns.setState(c.id, { state: 'ok', note: 'Signed in' });
}
// Still signed in? A quick look, without a tab: the connection's signed-in page, loaded in a
// hidden page with Pylon's cookies, and where it ends up. Landing on a sign-in page means the
// session ended (AWS's console signs out after hours, with a script that sends you on). Anything
// else (offline, a slow site, one showing its sign-in at the same address) leaves the status as is.
async function stillSignedIn(c) {
  if (!c || c.kind !== 'web' || !c.home || c.state !== 'ok') return null;
  const part = c.partition || PARTITION;
  readySession(part);
  const v = new WebContentsView({ webPreferences: { partition: part, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const wc = OUT.mark(v.webContents);
  let unguard = () => {};
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    let last = Date.now(), stopped = '';
    wc.on('did-start-navigation', () => { last = Date.now(); });
    // Its sign-in page answering says enough: it never opens. Some sites send a code the moment it
    // does (GoDaddy), and nobody asked for one. (Passing through one and back is still signed in.)
    unguard = guardSignIn(wc, (url) => { stopped = url; return true; });
    const land = async (to) => {
      last = Date.now();
      stopped = '';
      wc.loadURL(to).catch(() => {});
      // Settled: no navigation for 3 s (or 25 s in all).
      const until = Date.now() + 25000;
      while (!stopped && Date.now() < until && (wc.isLoading() || Date.now() - last < 3000)) await new Promise((r) => setTimeout(r, 300));
      if (stopped) wc.stop();
      return stopped || wc.getURL();
    };
    let url = await land(c.home);
    // The page it landed on after signing in can be one that's used once (Shopify's sign-up
    // store picker goes back through its account chooser): the last page seen signed in says
    // more. When that one still opens, it's the home from now on.
    if (signInUrl(url) && c.lastOk && c.lastOk !== c.home) {
      const again = await land(c.lastOk);
      if (!signInUrl(again) && /^https?:/.test(again) && !wc.isLoading()) { conns.update(c.id, { home: c.lastOk }); return true; }
    }
    if (signInUrl(url)) {
      const now = conns.get(c.id);
      if (now && now.state === 'ok') { conns.setState(c.id, { state: 'needs', note: 'Signed out' }); pushState(); }
      return false;
    }
    return /^https?:/.test(url) && !wc.isLoading() ? true : null;
  } catch (e) { return null; } finally { unguard(); try { wc.close(); } catch (e) { /* gone */ } }
}
// A page out of sight with a store's sign-in, for a look (src/really-in.js).
const peek = (partition) => { readySession(partition); return OUT.openOut(partition || PARTITION, guardSignIn); };
// Does this page of the connection ask for a sign-in now? Looked at out of sight, so that the tab, with what's typed in it,
// stays as it is until that's sure. code(url): what says so on a page. → true, false, or null: it didn't load.
async function asksSignIn(c, url, code) {
  const part = c.partition || PARTITION;
  let still = Date.now(), failed = false, held = false; // (held for good: once stopped, the page it was on can start another)
  readySession(part);
  const p = OUT.openOut(part, (wc, fn) => guardSignIn(wc, (to) => { held = true; return fn(to); })), wc = p.wc;
  wc.on('did-start-navigation', () => { still = Date.now(); });
  try {
    wc.loadURL(url).catch((e) => { if (!/ABORTED/.test(e.message) || !wc.getURL()) failed = true; }); // (aborted with no page: the address was a file)
    for (const until = Date.now() + 15000; Date.now() < until;) {
      await new Promise((r) => setTimeout(r, 200));
      if (held) return true;
      if (failed) return null;
      if (wc.isLoadingMainFrame() || !/^https?:/.test(wc.getURL())) { still = Date.now(); continue; }
      if (await Promise.race([wc.executeJavaScriptInIsolatedWorld(1200, [{ code: code(wc.getURL()) }]).catch(() => false), new Promise((r) => setTimeout(() => r(false), 3000))])) return true;
      if (!wc.isLoading() && Date.now() - still > 2000) return false; // (a page drawn by scripts finds out a moment after it loaded)
    }
    return held;
  } catch (e) { return null; } finally { p.close(); }
}
// A page Pylon opens by itself, not one the person is looking at: when a site's sign-in page
// answers in it (the page itself, not a pass through one and back), fn(url) says whether it's held
// back before anything on it runs. Only while one is watched does a store see its responses.
// (A sign-in that passes through a page answering 200 and moving on by script, as Microsoft's and
// some work SAML ones do, reads as signed out here: look here first when one says so wrongly.)
const signGuards = new Map(); // webContents id → fn
const guardedStores = new Map(); // session → how many pages are watched in it
function guardSignIn(wc, fn) {
  const id = wc.id, ses = wc.session;
  signGuards.set(id, fn);
  const n = guardedStores.get(ses) || 0;
  if (!n) ses.webRequest.onHeadersReceived((d, cb) => {
    const f = d.resourceType === 'mainFrame' && d.statusCode >= 200 && d.statusCode < 300 && signGuards.get(d.webContentsId);
    cb(f && signInUrl(d.url) && f(d.url) ? { cancel: true } : {});
  });
  guardedStores.set(ses, n + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    signGuards.delete(id);
    const m = (guardedStores.get(ses) || 1) - 1;
    if (m) guardedStores.set(ses, m); else { guardedStores.delete(ses); ses.webRequest.onHeadersReceived(null); }
  };
}
const lookedAt = new Map(); // connection id → when it was last looked at quietly
function lookAgain(c, minMs) {
  if (!c || Date.now() - (lookedAt.get(c.id) || 0) < (minMs || 0)) return;
  lookedAt.set(c.id, Date.now());
  stillSignedIn(c).catch(() => {});
}
const lastOkAt = new Map(); // connection id → when its last signed-in page was written
function learnHome(t) {
  if (kindOf(t) !== 'web' || !/^https?:/.test(t.url)) return;
  if (t.private && !t.leftOff) return; // a step of signing in: where that ends is noted when it's over (rememberSignIn)
  // A window a page opened to sign in somewhere else ("Continue with Google", "Connect Slack"),
  // and the page it hands the answer to: not this site's own sign-in, nor its home.
  if (t.opener && tabs.get(t.opener.id)) {
    const on = connOfTab(t);
    if (signInUrl(t.url) && on && on.kind === 'web' && SV.siteOf(t.url) !== SV.siteOf(on.url)) t.forOther = true;
    if (t.forOther) return;
  }
  if (signInUrl(t.url)) {
    t.wasSignIn = true;
    // Its sign-in page: whatever the status said, it needs signing in now. Not when it only passes by (a site that sends
    // one through its sign-in and back).
    clearTimeout(t.signSoon);
    t.signSoon = setTimeout(() => {
      if (t.wc.isDestroyed() || !signInUrl(t.url) || (t.private && !t.leftOff)) return;
      const c = connOfTab(t);
      if (c && c.kind === 'web' && c.state !== 'needs') conns.setState(c.id, { state: 'needs', note: 'Needs you to sign in' });
    }, 1500);
    // The page after it may load for good (one that keeps asking its server): it counts once it's drawn, and has stayed.
    if (!t.signNext) {
      t.signNext = true;
      t.wc.once('dom-ready', () => { t.signNext = false; const at = t.url; setTimeout(() => { if (t.wasSignIn && !t.wc.isDestroyed() && t.url === at) learnHome(t); }, 2000); });
    }
    return;
  }
  if (!t.wasSignIn) {
    const c = connOfTab(t);
    // Signed in and somewhere on the site: the last such page, for the quiet look (stillSignedIn).
    if (c && c.kind === 'web' && c.home && c.state === 'ok') {
      let at = '';
      try { const u = new URL(t.url); at = u.origin + u.pathname; } catch (e) { /* no address */ }
      if (at && at !== c.lastOk && at !== c.home && Date.now() - (lastOkAt.get(c.id) || 0) > 60000) { lastOkAt.set(c.id, Date.now()); conns.update(c.id, { lastOk: at }); }
    }
    // Never seen signing in here: if the page shows it's signed in already, that's its home.
    if (c && c.kind === 'web' && !c.home && !t.lookedSignedIn) {
      t.lookedSignedIn = true;
      setTimeout(() => { looksSignedIn(t).then((yes) => { const n = conns.get(c.id); if (yes && n && !n.home && !t.wc.isDestroyed() && !(t.private && !t.leftOff) && connOfTab(t) === n) homeFrom(t, n); }); }, 1500);
    }
    return;
  }
  t.wasSignIn = false;
  const c = connOfTab(t);
  if (!c || c.kind !== 'web') return;
  homeFrom(t, c);
}

// Sites for what's typed into "Add a connection" (linkedin → www.linkedin.com): the ones you've
// been to here first, then the site Google's suggestions name and the companies Clearbit's
// search finds (several: amazon.com, amazon.jobs, mturk.com…) — those two only when Google is
// the search engine in Settings, so what's typed goes nowhere otherwise — then a plain guess.
// Sites that are already connections say so.
async function siteSuggest(q) {
  q = q.trim();
  if (q.length < 2 || /\s/.test(q) && !/[a-z]/i.test(q)) return [];
  const out = [], seen = new Set();
  const online = settings.get('search') === 'google';
  const add = (url, title, from) => {
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(url) ? url : 'https://' + url); } catch (e) { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    const host = u.hostname.replace(/^www\./, '');
    if (!host.includes('.') || seen.has(host)) return;
    seen.add(host);
    const c = conns.list().find((x) => x.kind === 'web' && (x.hosts || []).includes(host));
    out.push({ address: u.host, host, title: String(title || '').slice(0, 90), from, icon: settings.faviconFor(u.origin) || (online ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32` : ''), added: c ? c.name : '' });
  };
  for (const p of settings.matchPages(q, 5).pages) add(p.url, p.title, 'visited');
  if (online && !/^[\w-]+\.[a-z]{2,}/i.test(q)) {
    try {
      const r = await net.fetch(`https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(2500) });
      const j = JSON.parse(await r.text()); // its charset, from the reply (UTF-8 here)
      const types = (j[4] && j[4]['google:suggesttype']) || [];
      (j[1] || []).forEach((s, i) => { if (types[i] === 'NAVIGATION') add(s, (j[2] || [])[i], 'google'); });
    } catch (e) { /* offline, or Google said no: the rest still helps */ }
    try {
      const r = await net.fetch(`https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(2500) });
      for (const c of (JSON.parse(await r.text()) || []).slice(0, 8)) if (c && c.domain) add(c.domain, c.name, 'company');
    } catch (e) { /* the rest still helps */ }
  }
  if (/^[a-z0-9-]+$/i.test(q) && !out.length) add(q.toLowerCase() + '.com', '', 'guess'); // only when nothing else came up
  else if (/^[\w-]+(\.[\w-]+)+/i.test(q)) add(q, '', 'typed');
  return out.slice(0, 8);
}

/* ---------- Pylon ---------- */
// Each website connection has a tab agents work in; the user can watch it, and sign in there.
// (A website's tab is always this Mac's, whichever screen needs it.)
const ensureWebTab = (conn) => SCR.here.run(() => webTabOf(conn));
async function webTabOf(conn) {
  if (mailNow() && mailNow().isMail(conn.url)) await mailNow().look();
  // A tab showing the user's mail, while that's closed to agents, isn't one to work in.
  const shut = (x) => !!mailNow() && mailNow().shut(conn, x.url || '');
  const home = () => { if (!mailNow()) return conn.home || conn.url; const l = [conn.home || conn.url, conn.url].map((u) => mailNow().place(conn, u)); return l.find((u) => !mailNow().shut(conn, u)) || conn.url; };
  let t = tabs.all().find((x) => x.conn === conn.id && x.agentTab && !x.wc.isDestroyed());
  if (t && !shut(t)) {
    t.asked = true; // (brought back at the start: its sign-in page is wanted now)
    if (t.wake) await t.waitLoad(20000);
    return t.wc.isDestroyed() ? webTabOf(conn) : t; // (closed meanwhile: another)
  }
  // The user has it before them: theirs. Else it goes back to the connection's own page.
  if (t && (t.far || t.mgr.active === t || paneNow() === t)) letGo(t); // (far: on another Mac)
  else if (t) { t.wc.loadURL(home()).catch(() => {}); await sleep(200); await t.waitLoad(20000); return t; }
  t = tabs.all().find((x) => kindOf(x) === 'web' && x.url && !shut(x) && (!x.conn || x.conn === conn.id) && x.partition === (conn.partition || PARTITION) && connOfTab(x) === conn);
  if (!t) {
    t = tabs.open(home(), { activate: !tabs.active, src: conn.id });
    Object.assign(t, { conn: conn.id, agentTab: true }); // an agent's from its first request (the mail closed to agents)
    await new Promise((r) => setTimeout(r, 200));
    await t.waitLoad(20000);
  }
  t.asked = true;
  if (t.wake) await t.waitLoad(20000);
  if (t.wc.isDestroyed()) return webTabOf(conn);
  t.conn = conn.id;
  t.agentTab = true;
  t.letGo = false;
  pushState();
  return t;
}
// The user's from now on: agents work in another.
function letGo(t) { t.conn = ''; t.src = ''; t.agentTab = false; t.letGo = true; pushState(); }
// A page of its own for a connection, when the one it has is the user's to finish (words in it, src/words.js) and nobody
// asked for it now. over(keep): it stays the connection's, and the other is the user's; or it goes, and all is as before.
function pageBeside(conn, tab) {
  return SCR.here.run(() => {
    const at = conn.home || conn.url, n = tabs.open(mailNow() ? mailNow().place(conn, at) : at, { activate: false, src: conn.id }); // (behind what's on screen: it takes no keys)
    n.conn = conn.id;
    n.agentTab = true;
    tab.agentTab = false;
    pushState();
    let done = false;
    return { tab: n, over(keep) {
      if (done) return;
      done = true;
      if (keep && !n.wc.isDestroyed()) { letGo(tab); return; }
      if (!tab.wc.isDestroyed() && conns.get(conn.id)) tab.agentTab = true;
      if (!n.wc.isDestroyed()) n.mgr.close(n.id);
      pushState();
    } };
  });
}
// A click in a connection's tab opened another (a link to a new tab, a window.open): the agent's
// commands go on in that one, or it would carry on in the old page not knowing (Shopify's Create
// store ran a whole sign-up in a tab no one was watching). When it closes, back to the first.
function followTab(conn, tab, since) {
  const n = tabs.all().find((x) => x.opener === tab && !x.letGo && !x.wc.isDestroyed() && (x.born || 0) >= since);
  if (!n) return null;
  tab.agentTab = false;
  n.conn = conn.id;
  n.agentTab = true;
  n.wc.once('destroyed', () => {
    if (tab.wc.isDestroyed() || tabs.all().some((x) => x !== n && x.conn === conn.id && x.agentTab && !x.wc.isDestroyed())) return;
    tab.agentTab = true;
    pushState();
  });
  pushState();
  return n;
}
// "Continue with Google" on a sign-in page: the button the site shows for it (its own, or
// Google's, which sits in a frame from accounts.google.com), to press for the user from the card.
// Returns where it is on the page (scrolled into view), or null.
const GOOGLE_BUTTON = String.raw`(() => {
  const re = /\b(continue|sign ?in|log ?in|sign ?up)\s+(with|using|via|through)\s+google\b/i;
  const shown = (el) => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el);
    return r.width > 8 && r.height > 8 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.1; };
  let el = [...document.querySelectorAll('iframe[src*="accounts.google.com/gsi/button"]')].find(shown);
  if (!el) el = [...document.querySelectorAll('button, a, [role=button], input[type=submit], input[type=button]')]
    .find((b) => shown(b) && (re.test([b.innerText, b.value, b.getAttribute('aria-label'), b.title].join(' ')) || /^\s*google\s*$/i.test(b.innerText || '')));
  if (!el) return null;
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`;
async function googleButton(tab) {
  if (!tab || !SCR.here.tabs.get(tab.id) || tab.wc.isDestroyed() || kindOf(tab) !== 'web') return null;
  try { return await Promise.race([tab.evalIsolated(GOOGLE_BUTTON, 'pyl-google'), sleep(3000).then(() => null)]); } catch (e) { return null; }
}
// Pressed as a real click (a popup it opens is allowed, as for the user's own click).
async function pressGoogle(tab) {
  const at = await googleButton(tab);
  if (!at) return false;
  const ev = (type, extra) => tab.cdp('Input.dispatchMouseEvent', Object.assign({ type, x: at.x, y: at.y }, extra || {}));
  await ev('mouseMoved');
  await ev('mousePressed', { button: 'left', buttons: 1, clickCount: 1 });
  await ev('mouseReleased', { button: 'left', buttons: 0, clickCount: 1 });
  return true;
}
// Sign in, on the card: the saved sign-in goes into the page's form and Return sends it, as the user would. A site that
// asks for the name first and the password on its next page gets both; what comes after (a code, a wrong password) is theirs.
// → whether anything went in.
async function fillAndSend(tab, item) {
  let went = false;
  // on: the page's password box, or else the box just filled in, gets the keyboard for Enter (filling alone gives it to none).
  const SEEN = "const see = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.disabled && getComputedStyle(e).visibility !== 'hidden'; }, box = [...document.querySelectorAll('input')].filter(see), pw = box.find((e) => e.type === 'password')";
  const asks = () => tab.evalIsolated(`(() => { ${SEEN}; return !!pw; })()`, 'pyl-asks').catch(() => false);
  const on = () => tab.evalIsolated(`(() => { ${SEEN}, e = pw || box.find((x) => x.value && /^(text|email|tel)$/.test(x.type)); if (e) { e.focus(); window.pylEnter = false; e.addEventListener('keydown', () => { window.pylEnter = true; }, { capture: true, once: true }); } return !!e && document.activeElement === e; })()`, 'pyl-asks').catch(() => false);
  for (let i = 0; i < 2 && !tab.wc.isDestroyed(); i++) {
    const r = await tools.call('vault_fill', { tab_id: tab.id, item_id: item.id }, { who: 'You', user: true, gate: true });
    const put = r && !r.isError ? ((r.content || [])[0] || {}).text || '' : '';
    if (!/ → ref_/.test(put)) return went;
    went = true;
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    // A page only just on show loses the key: pressed again only while the box never got it, so a form is never sent twice.
    for (let n = 0, got = false; n < 4 && !got; n++) {
      if (!(await on())) return went;
      await tab.cdp('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown', text: '\r' }, key));
      await tab.cdp('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, key));
      await sleep(300);
      got = await tab.evalIsolated('window.pylEnter !== false', 'pyl-asks').catch(() => true);
    }
    if (/^password → /m.test(put)) return went;
    let next = false;
    for (let n = 0; n < 20 && !next; n++) { await sleep(400); next = await asks(); }
    if (!next) return went;
  }
  return went;
}

module.exports = { take,
  ownStore, sharedConn, eachSession, readySession, allStores, look, learnIcon, sealer, looksSignedIn, homeFrom, peek,
  asksSignIn, guardSignIn, lookAgain, learnHome, siteSuggest, ensureWebTab, letGo, pageBeside, followTab, googleButton,
  pressGoogle, fillAndSend };
