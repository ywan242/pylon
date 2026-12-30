'use strict';
const { app, nativeImage, session } = require('electron');
const { shotFile } = require('./shots');
const fs = require('fs');
const { think } = require('./claude');
// Handed in (main.js, give):
//   ground: sleep file FAST_MODEL
//   main: settings
let sleep, file, settings, FAST_MODEL;
function take(o) {
  ({ sleep = sleep, file = file, settings = settings, FAST_MODEL = FAST_MODEL } = o);
}

/* ---------- pyl browse: public pages, through a browser of Pylon's own ---------- */
// An agent's fetch tools are often turned away (a 403 from a site's bot check); a real browser
// isn't. This one is hidden and kept apart from the user's: its own cookies, none of their
// sign-ins, so a page an agent reads never gets the user's session.
// Up to BROWSE_AT_ONCE hidden windows, so agents looking at the web in parallel load their pages
// at the same time; more visits than that wait for a free window. They share one cookie jar, so a
// bot check passed in one counts in all.
const BROWSE_AT_ONCE = 4, BROWSE_MAX = 60000;
const browseFree = [], browseWait = [];
let browseCount = 0;
function browseWindow() {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { partition: 'persist:pyl-browse', sandbox: true, contextIsolation: true, javascript: true, backgroundThrottling: false } });
  w.webContents.setUserAgent(app.userAgentFallback);
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return w;
}
function browseTake() {
  while (browseFree.length) { const w = browseFree.pop(); if (!w.isDestroyed()) return Promise.resolve(w); browseCount--; }
  if (browseCount < BROWSE_AT_ONCE) { browseCount++; return Promise.resolve(browseWindow()); }
  return new Promise((r) => browseWait.push(r));
}
function browseGive(w, broken) {
  if (broken || w.isDestroyed()) { if (!w.isDestroyed()) w.destroy(); browseCount--; const next = browseWait.shift(); if (next) { browseCount++; next(browseWindow()); } return; }
  const next = browseWait.shift();
  if (next) next(w); else browseFree.push(w);
}
// Load a page and wait until it settles (a bot check may send it on once or twice). A page that
// never finishes loading is stopped at 25 s and read as it is: loadURL alone can wait forever.
async function browseLoad(w, url) {
  const wc = w.webContents;
  let last = Date.now();
  const moved = () => { last = Date.now(); };
  wc.on('did-navigate', moved); wc.on('did-finish-load', moved);
  const until = Date.now() + 25000;
  try {
    await Promise.race([wc.loadURL(url).catch(() => {}), sleep(20000)]);
    while (Date.now() < until && (wc.isLoading() || Date.now() - last < 1500)) await sleep(250);
    if (wc.isLoading()) wc.stop();
  } finally { wc.off('did-navigate', moved); wc.off('did-finish-load', moved); }
  return wc;
}
// One visit in one window, none longer than 60 s: a window stuck past that (a page whose script
// never lets go) is thrown away and a fresh one takes its place.
async function browseOne(fn) {
  const w = await browseTake();
  let timer, broken = false;
  const cap = new Promise((_, no) => { timer = setTimeout(() => { broken = true; no(new Error('The page took too long to load. Try another page.')); }, BROWSE_MAX); });
  try { return await Promise.race([fn(w), cap]); }
  finally { clearTimeout(timer); browseGive(w, broken); }
}
// Runs in a page: each linked picture on it (a gallery's result cards), its link and its best
// source (lazy-loaded ones too), largest first; and the page's own share picture.
function pagePics() {
  const best = (img) => {
    const set = img.getAttribute('srcset') || img.getAttribute('data-srcset') || '';
    const fromSet = set.split(',').map((s) => s.trim().split(/\s+/)).filter((p) => p[0]).map((p) => ({ u: p[0], w: parseInt(p[1], 10) || 0 })).sort((a, b) => b.w - a.w)[0];
    const lazy = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || '';
    let u = (fromSet && fromSet.u) || lazy || img.currentSrc || img.src || '';
    if (/^data:/.test(u)) u = lazy || (fromSet && fromSet.u) || '';
    try { return u ? new URL(u, location.href).href : ''; } catch (e) { return ''; }
  };
  const out = [], seen = new Set();
  for (const img of document.querySelectorAll('a img, a picture img')) {
    const a = img.closest('a[href]');
    const src = best(img);
    if (!a || !src || !/^https?:/.test(a.href) || seen.has(a.href + src)) continue;
    const r = img.getBoundingClientRect();
    const w = img.naturalWidth || Math.round(r.width), h = img.naturalHeight || Math.round(r.height);
    if ((w && w < 120) || (h && h < 80)) continue; // icons and avatars
    seen.add(a.href + src);
    const card = a.closest('article, li, figure, [class*="card"], [class*="item"]') || a;
    const title = (img.alt || a.title || a.getAttribute('aria-label') || (card.querySelector('h1,h2,h3,h4,[class*="title"]') || {}).innerText || a.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    out.push({ href: a.href, src, w, h, title });
  }
  const og = document.querySelector('meta[property="og:image"], meta[name="og:image"], meta[name="twitter:image"]');
  return { cards: out.slice(0, 80), og: og ? new URL(og.content, location.href).href : '' };
}
const PYLON_API = {
  page: (url) => browseOne(async (w) => {
    const wc = await browseLoad(w, url);
    const r = await wc.executeJavaScript(`({ title: document.title, url: location.href,
      text: (document.body && document.body.innerText || '').replace(/\\n{3,}/g, '\\n\\n'),
      links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: (a.innerText || a.title || '').trim().replace(/\\s+/g, ' ').slice(0, 120) })).filter((l) => /^https?:/.test(l.href)).slice(0, 400) })`, true);
    r.pics = await wc.executeJavaScript(`(${pagePics.toString()})()`, true).catch(() => []);
    return r;
  }),
  shot: (url, large) => browseOne(async (w) => {
    const wc = await browseLoad(w, url);
    let img = await wc.capturePage();
    if (!large && img.getSize().width > 1200) img = nativeImage.createFromBuffer(img.toPNG()).resize({ width: 1200, quality: 'good' }); // (as pyl web's)
    const f = shotFile(file('screenshots'), `browse-${Date.now()}.png`);
    fs.writeFileSync(f, img.toPNG());
    return { file: f, title: wc.getTitle(), url: wc.getURL() };
  }),
  // A file (a PDF, an .ics, a picture): fetched with the same browser's cookies. A window is taken
  // (one of the few pages open at once) only when the site turns it away: its page is loaded first,
  // so a bot check passed there counts.
  fetch: async (url, from) => {
    const ses = session.fromPartition('persist:pyl-browse');
    const get = (h) => ses.fetch(url, { headers: Object.assign({ 'User-Agent': app.userAgentFallback }, h) }).catch(() => null);
    let r = await get({});
    if ((!r || r.status === 403 || r.status === 503) && from) r = await browseOne(async (w) => { await browseLoad(w, from); return get({ Referer: from }); });
    if (!r) return { status: 0, type: '', buf: Buffer.alloc(0) };
    return { status: r.status, type: r.headers.get('content-type') || '', buf: Buffer.from(await r.arrayBuffer()) };
  },
};

// An app's functions reading the web (needs: ["web"]): public addresses only, in the same hidden
// browser as pyl browse. A page comes back with its links and pictures; a file as bytes.
function publicWeb(u) {
  let x;
  try { x = new URL(u); } catch (e) { return null; }
  if (!/^https?:$/.test(x.protocol)) return null;
  const h = x.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '[::1]' || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || /^\[?(fc|fd|fe80)/i.test(h)) return null;
  return x.toString();
}
async function appWeb(op, url, from) {
  const u = publicWeb(url);
  if (!u) throw new Error(`${url} isn’t a public web address.`);
  if (op === 'page') return PYLON_API.page(u);
  if (op === 'fetch') {
    const r = await PYLON_API.fetch(u, from ? publicWeb(from) : null);
    if (r.buf.length > 8 * 1024 * 1024) throw new Error('That file is over 8 MB.');
    return { status: r.status, type: r.type, bytes: new Uint8Array(r.buf) };
  }
  throw new Error(`web.${op} isn’t a thing: page or fetch.`);
}

// An app's functions asking a model (needs: ["ai"]): one answer, no tools, quick (Sonnet at low
// effort, as for fast agent jobs), with pictures when given. Claude Code only for now.
const AI_PIC = 512; // a picture's longest side, enough to judge it
function aiPicture(x) {
  const b = Buffer.from(x && x.data ? x.data : []);
  if (!b.length) return null;
  const head = b.subarray(0, 12);
  const type = head[0] === 0x89 && head[1] === 0x50 ? 'image/png' : head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg'
    : head.toString('latin1', 0, 4) === 'GIF8' ? 'image/gif' : head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '';
  if (!type) return null; // an SVG or something else a model can't take
  if (type === 'image/png' || type === 'image/jpeg') {
    const img = nativeImage.createFromBuffer(b);
    if (!img.isEmpty()) {
      const { width, height } = img.getSize();
      const s = Math.min(1, AI_PIC / Math.max(width, height));
      return { label: x.label, type: 'image/jpeg', data: (s < 1 ? img.resize({ width: Math.round(width * s), height: Math.round(height * s), quality: 'good' }) : img).toJPEG(80).toString('base64') };
    }
  }
  return b.length <= 3.5 * 1024 * 1024 ? { label: x.label, type, data: b.toString('base64') } : null;
}
async function appAI({ app: name, system, prompt, images, json }) {
  if (settings.get('agent') !== 'claude') throw new Error('Asking a model needs Claude as the agent (Settings › AI).');
  const pics = [];
  for (const x of images || []) {
    const p = aiPicture(x);
    if (p) pics.push(p); else if (x && x.label) pics.push({ label: `${x.label} (no picture)`, data: '' });
  }
  const sys = (system || `You answer for the app ${name}.`) + (json ? ' Reply with JSON only.' : '');
  // A label with no picture travels as text before the prompt.
  const missing = pics.filter((p) => !p.data).map((p) => p.label).join('\n');
  const out = await think(sys, (missing ? missing + '\n\n' : '') + prompt, { model: FAST_MODEL.claude.model, effort: FAST_MODEL.claude.effort, images: pics.filter((p) => p.data), ms: 90000 });
  if (!json) return out;
  const m = /[\[{][\s\S]*[\]}]/.exec(out);
  try { return JSON.parse(m ? m[0] : out); } catch (e) { throw new Error('The model’s answer wasn’t JSON.'); }
}

module.exports = { take,
  PYLON_API, appWeb, appAI };
