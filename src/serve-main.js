'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const design = require('./design');
const SCR = require('./screens');
const { AREA_HELP } = require('./pylon');
const { net } = require('electron');
const { pathToFileURL } = require('url');
const { typeOf, serveFile } = require('./serve-file');
const THEIRS = require('./theirs');
const NP = require('./note-page');
const { svg: appIconSvg } = require('./app-icons');
const { picture } = require('./convert');
const PLACE = require('./maker-place');
const { uiJs } = require('./where');
// Handed in (main.js, give):
//   ground: wsNow sendPages wsFor ROOT PAGES
//   main: workspaces apps conns visits
//   phone-main: lent
//   projects-main: products projectFile
//   run-main: taskFilePath
//   sites-main: eachSession
//   things-main: videoMain boardResponse BOARD_CSP
//   workspaces-main: bundle
let workspaces, wsNow, sendPages, wsFor, eachSession, apps, products, ROOT, lent, bundle, projectFile, taskFilePath, videoMain,
  boardResponse, conns, visits, BOARD_CSP, PAGES;
function take(o) {
  ({ workspaces = workspaces, wsNow = wsNow, sendPages = sendPages, wsFor = wsFor, eachSession = eachSession, apps = apps,
    products = products, ROOT = ROOT, lent = lent, bundle = bundle, projectFile = projectFile, taskFilePath = taskFilePath,
    videoMain = videoMain, boardResponse = boardResponse, conns = conns, visits = visits, BOARD_CSP = BOARD_CSP, PAGES = PAGES } = o);
}

// browser://settings/ → ui/pages/settings.html; browser://settings/settings.js → ui/pages/settings.js.
// The terminal's xterm.js comes from node_modules.
const VENDOR = { 'mediabunny.js': '../lib/mediabunny/mediabunny.min.mjs', 'xterm.js': '@xterm/xterm/lib/xterm.js', 'xterm.css': '@xterm/xterm/css/xterm.css', 'addon-fit.js': '@xterm/addon-fit/lib/addon-fit.js',
  'xlsx.js': 'xlsx/dist/xlsx.full.min.js', 'mammoth.js': 'mammoth/mammoth.browser.min.js',
  'marked.js': 'marked/lib/marked.esm.js', 'turndown.js': 'turndown/lib/turndown.browser.es.js', 'turndown-gfm.js': 'turndown-plugin-gfm/lib/turndown-plugin-gfm.browser.es.js' };
// A task's file, for the file viewer: browser://file/raw/<name>?task=&name=&k= (the name in the path
// titles the PDF viewer), k being a key made at
// start and given only to Pylon's own pages, so a website can't load a task's files.
const FILE_KEY = crypto.randomBytes(16).toString('hex');
function viewable(p) {
  let st;
  try { st = fs.statSync(p); } catch (e) { return Promise.resolve(''); }
  let dir;
  try { dir = PLACE.kept('pyl-view'); } catch (e) { return Promise.resolve(''); }
  const to = path.join(dir, crypto.createHash('sha1').update(`${p}:${st.mtimeMs}:${st.size}`).digest('hex') + '.jpg');
  if (fs.existsSync(to)) return Promise.resolve(to);
  return new Promise((resolve) => execFile(...picture(p, to, { kind: 'jpeg', side: 3000 }), { timeout: 60000 }, (err) => resolve(!err && fs.existsSync(to) ? to : '')));
}
// The design system (src/design.js): one stylesheet, system.css, made of Pylon's tokens with this
// workspace's changes (Design/tokens.json) and the shared components. Pylon's pages link it
// (browser://<page>/system.css), apps get it as /_pylon/page.css, and the shell and the note card
// get it put in. When it changes, every open view takes the new one at once.
const designDir = () => (workspaces ? workspaces.dir(wsNow()) : null);
const designCss = () => design.css(designDir());
const shellCss = new Map(); // a shell view's webContents → the key of the stylesheet put in it
async function designShell(wc) {
  if (!wc || wc.isDestroyed()) return;
  const old = shellCss.get(wc);
  try { shellCss.set(wc, await wc.insertCSS(designCss())); } catch (e) { return; }
  if (old) wc.removeInsertedCSS(old).catch(() => {});
}
const RELINK = `for (const l of document.querySelectorAll('link[rel=stylesheet]')) if (/(\\/system\\.css|\\/_pylon\\/page\\.css)(\\?|$)/.test(l.href)) { const n = l.cloneNode(); n.href = l.href.replace(/[?#].*$/, '') + '?v=' + Date.now(); n.onload = () => l.remove(); l.after(n); }`;
function designChanged() {
  SCR.each(() => { for (const v of [ui, note]) if (v) designShell(v.webContents); });
  const { webContents } = require('electron');
  for (const wc of webContents.getAllWebContents()) {
    if (wc.isDestroyed()) continue;
    if (/^(browser|app):/.test(wc.getURL())) wc.executeJavaScript(RELINK).catch(() => {});
  }
  sendPages('design', null);
}
async function designCmd(argv, who, ctx) {
  const ws = workspaces.dir(workspaces.of(wsFor(ctx)).id);
  const [sub, ...rest] = argv;
  const flag = (k) => { const i = rest.indexOf('--' + k); if (i < 0) return ''; const v = rest[i + 1] || ''; rest.splice(i, 2); return v; };
  const has = (k) => { const i = rest.indexOf('--' + k); if (i < 0) return false; rest.splice(i, 1); return true; };
  // token value pairs → { light | dark | all: { token: value } }
  const pairs = (list, scheme) => {
    const d = design.defaults(), out = {};
    if (!list.length || list.length % 2) throw new Error('Give tokens and values in pairs: accent "#3F6FD9" r-md 8px');
    for (let i = 0; i < list.length; i += 2) {
      const k = list[i].replace(/^--/, ''), v = list[i + 1];
      const g = k in d.all ? 'all' : scheme;
      if (!(k in d[g])) throw new Error(`“${k}” isn't one of Pylon's tokens. pyl look show lists them.`);
      (out[g] = out[g] || {})[k] = v;
    }
    return out;
  };
  if (!sub || sub === 'show') {
    const S = design.show(ws);
    const rows = S.tokens.map((t) => `  ${(t.group === 'all' ? '' : t.group + ' ').padEnd(6)}${('--' + t.token).padEnd(16)} ${t.value}${t.changed ? `   (changed; Pylon's: ${t.pylon})` : ''}`);
    return { out: `${rows.join('\n')}\n\n${S.proposal ? `Waiting on the Design page: “${S.proposal.title}”.\n` : ''}${S.history.length ? `${S.history.length} change${S.history.length === 1 ? '' : 's'} so far: pyl look history.\n` : ''}Change one: pyl look try "<what>" <token> <value> … (the user applies it on the Design page).`, code: 0 };
  }
  if (sub === 'history') {
    const h = design.history(ws);
    return { out: h.length ? h.map((x) => `  ${x.id}  ${new Date(x.at).toLocaleString()}  ${x.title}`).join('\n') + '\n\nUndo one: pyl look undo <id>' : 'No changes yet: Pylon’s own look.', code: 0 };
  }
  if (sub === 'try' || sub === 'set') {
    const scheme = has('dark') ? 'dark' : 'light';
    const title = flag('title') || (rest.length % 2 ? rest.shift() : '');
    const changes = pairs(rest, scheme);
    if (sub === 'try') {
      const p = design.propose(ws, changes, title);
      if (ctx.task && ws === workspaces.dir(wsNow())) showDesignPage();
      return { out: p.problems.length ? `Not shown: ${p.problems.join(' ')}` : `Shown on the Design page as “${p.title}”, with a preview. The user applies or discards it there.`, code: p.problems.length ? 1 : 0 };
    }
    const r = design.apply(ws, changes, title || 'A change');
    return { out: `Changed ${r.changed} value${r.changed === 1 ? '' : 's'}; every open view has the new look. pyl look undo takes it back.`, code: 0 };
  }
  if (sub === 'undo') {
    const h = design.history(ws);
    const id = rest[0] || (h[0] && h[0].id);
    if (!id) return { out: 'Nothing to undo.', code: 1 };
    design.undo(ws, id);
    return { out: 'Undone.', code: 0 };
  }
  if (sub === 'reset') { const r = design.reset(ws); return { out: r.changed ? 'Back to Pylon’s own look.' : 'Already Pylon’s own look.', code: 0 }; }
  return { out: AREA_HELP.look, code: sub === 'help' ? 0 : 64 };
}
function showDesignPage() { if (!tabs) return; const ex = tabs.all().find((t) => /^browser:\/\/look/.test(t.wc.getURL())); if (ex) tabs.select(ex.id); else tabs.open('browser://look/'); }

const designStops = new Map(); // a workspace's folder → stops watching it
// (Each workspace some screen shows.)
function watchDesign() {
  const want = new Set(SCR.open().map((s) => s.run(designDir)).filter(Boolean));
  for (const [d, stop] of designStops) if (!want.has(d)) { stop(); designStops.delete(d); }
  for (const d of want) if (!designStops.has(d)) designStops.set(d, design.watch(d, designChanged));
}

function serveInternal() {
  eachSession((ses) => ses.protocol.handle('app', (req) => (apps && !apps.isAlone(ses) ? apps.serve(req, ses) : new Response('Not found', { status: 404 }))));
  eachSession((ses) => ses.protocol.handle('browser', (req) => (apps && apps.isAlone(ses) ? new Response('Not found', { status: 404 }) : internal(req))));
  eachSession((ses) => ses.protocol.handle('made', (req) => products().serve(req)));
}
function internal(req) {
    const u = new URL(req.url);
    // Pylon's own layer, for another Mac that shows it (there.js): the window's files.
    if (u.hostname === 'shell') {
      const f = path.join(ROOT, 'ui', path.normalize(u.pathname));
      if ((!/^\/(system\/)?[a-z0-9-]+\.(html|js|css|svg|png|woff2)$/i.test(u.pathname) && u.pathname !== '/pages/steady.js') || !fs.existsSync(f)) return new Response('Not found', { status: 404 });
      return new Response(u.pathname === '/system/ui.js' ? uiJs(fs.readFileSync(f)) : fs.readFileSync(f), { headers: { 'content-type': { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2' }[path.extname(f).slice(1).toLowerCase()] } });
    }
    // A PDF being drawn for a phone, by its own address (phoneView).
    if (u.hostname === 'file' && u.pathname.startsWith('/lent/')) {
      const p = lent.get(u.pathname.slice(6));
      return p ? new Response(p, { headers: { 'content-type': 'application/pdf' } }) : new Response('Not found', { status: 404 });
    }
    if (u.hostname === 'file' && u.pathname.startsWith('/raw/')) {
      const ok = u.searchParams.get('k') === FILE_KEY;
      const w = u.searchParams.get('ws'), F = w && workspaces.get(w) ? bundle(w).files : files; // (its own workspace's, whichever is shown)
      const nt = u.searchParams.get('note'), N = nt && (w && workspaces.get(w) ? bundle(w).notes : notes);
      const p = ok && (nt ? N && NP.fileIn(N, nt, u.searchParams.get('l')) : u.searchParams.get('pj') ? projectFile(u.searchParams.get('pj'), u.searchParams.get('f')) : u.searchParams.get('f') ? F && F.abs(u.searchParams.get('f')) : taskFilePath(u.searchParams.get('task'), u.searchParams.get('name')));
      if (!p) return new Response('Not found', { status: 404 });
      // Pictures Chromium can't show (HEIC from an iPhone, TIFF): shown as a JPEG made of them.
      if (/\.(heic|heif|tiff?)$/i.test(p)) return viewable(p).then((j) => serveFile(j || p, typeOf(j || p), req));
      // Read by Pylon, never by Chromium from its path: an agent could put a link there to a closed file (src/guard.js).
      return serveFile(p, typeOf(p), req);
    }
    // A picture in a note: on the note's own page.
    if (u.hostname === 'note' && u.pathname === '/in') {
      const g = (k) => u.searchParams.get(k) || '', N = workspaces.get(g('ws')) ? bundle(g('ws')).notes : notes;
      return g('k') === FILE_KEY && N ? NP.pic(N, g('f'), g('l'), viewable) : new Response('Not found', { status: 404 });
    }
    // PDF.js, for the PDF viewer: its library, viewer, and what text in other scripts needs (cmaps, fonts).
    const pj = /^\/pdfjs\/(build|web|web\/images|cmaps|standard_fonts|wasm|iccs)\/([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(u.pathname);
    if (pj) {
      const f = path.join(ROOT, 'node_modules', 'pdfjs-dist', pj[1], pj[2]);
      if (!fs.existsSync(f)) return new Response('Not found', { status: 404 });
      const type = /\.mjs$/.test(f) ? 'text/javascript' : /\.css$/.test(f) ? 'text/css' : /\.svg$/.test(f) ? 'image/svg+xml' : /\.wasm$/.test(f) ? 'application/wasm' : 'application/octet-stream';
      return new Response(fs.readFileSync(f), { headers: { 'content-type': type } });
    }
    const vid = videoMain().respond(u, req); // a video's recordings, and what's being drawn of it
    if (vid) return vid;
    // A design's artboard: same origin as the design's page (which reads it to place notes), with
    // no scripts and nothing from the network.
    if (u.hostname === 'design' && u.pathname === '/board' && designs) return boardResponse(u.searchParams.get('ws') && workspaces.get(u.searchParams.get('ws')) ? bundle(u.searchParams.get('ws')).designs : designs, u.searchParams.get('d') || '', u.searchParams.get('b') || '');
    // The same, of a design on someone else's Mac: from its copy here.
    if (u.hostname === 'theirs' && u.pathname === '/board') {
      const x = conns.task(u.searchParams.get('t') || ''), k = u.searchParams.get('k') || '';
      try { if (x && x.there && !x.archived && THEIRS.isKey(k)) return new Response(THEIRS.store(THEIRS.open(fs.readFileSync(visits.copyAt(x, k)))).shown('', u.searchParams.get('b') || ''), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': BOARD_CSP, 'cache-control': 'no-store' } }); } catch (e) { /* gone */ }
      return new Response('Not found', { status: 404 });
    }
    const name = u.pathname === '/' || u.pathname === '' ? u.hostname + '.html' : u.pathname.slice(1);
    if (name === 'system.css') return new Response(designCss(), { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-store' } });
    const ic = /^app-([a-z]+)\.svg$/.exec(name); // an app's small icon, in its page's bar
    if (ic) return new Response(appIconSvg(ic[1], true), { status: 200, headers: { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' } });
    if (name === 'ui.js') return new Response(uiJs(fs.readFileSync(path.join(ROOT, 'ui', 'system', 'ui.js'))), { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name)) return new Response('Not found', { status: 404 });
    const f = VENDOR[name] ? path.join(ROOT, 'node_modules', VENDOR[name]) : path.join(PAGES, name);
    if (!fs.existsSync(f)) return new Response('Not found', { status: 404 });
    // Pylon's own pages, styles and scripts: never kept from an earlier version.
    return net.fetch(pathToFileURL(f).toString()).then((r) => { const h = new Headers(r.headers); h.set('cache-control', 'no-store'); return new Response(r.body, { status: r.status, headers: h }); });
}

module.exports = { take,
  FILE_KEY, designDir, designCss, designShell, designChanged, designCmd, showDesignPage, watchDesign, serveInternal, internal };
