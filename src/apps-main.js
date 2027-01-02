'use strict';
// Apps made for Pylon, as the rest of Pylon sees them (docs/APPS.md): their pages at app://<cmd>/,
// the pylon object those pages get (page-preload.js), their functions (app-run.js), pyl apps and
// pyl <cmd>, their entries in the left panel, events and notifications.
const fs = require('fs');
const path = require('path');
const { Notification, nativeImage } = require('electron');
const { makeAppRunner } = require('./app-run');
const { serveFile, TYPES } = require('./serve-file');
const { Apps, argsOf, helpOf } = require('./apps');
const AD = require('./app-data');
const gpu = require('./gpu');
const { makeAppPages } = require('./app-pages');
const { makeAppStores, readable } = require('./app-stores');
const OUT = require('./app-out');
const { AppSeller, no: sellerNo } = require('./app-seller');
const BEGUN = require('./begun');

const LOG_MAX = 400;

function setupApps(M) {
  // M: bundle(ws), wsNow(), wsFor(ctx), tabs(), conns(), pylon(), me(), pushState(), PAGES, ROOT,
  //    taskDir(id), toast(text)
  const logs = new Map(); // ws:cmd → [{ at, level, text }]
  // sp: where an app runs, its workspace.
  const store = (sp) => M.bundle(sp).apps;
  const S = () => store(M.wsNow());
  const urlOf = (cmd) => `app://${cmd}/`;

  // Its page where nobody looks (played, pictured, or at a job): in a store of its own that knows its workspace,
  // whichever one is shown. One for each agent, so what it saves playing isn't the user's, nor another agent's.
  const storeWs = new WeakMap(); // session → its workspace
  // alone: a page that's no app (playPage). Its store has none of Pylon's own pages nor the apps', or a frame
  // in it would put another workspace's design in the agent's picture.
  const alone = new WeakSet();
  function ownSession(sp, who, no) {
    const p = `${no ? 'made' : 'app'}-${sp}-${who || 'jobs'}`; // (kept in memory: gone when Pylon closes)
    M.readySession(p);
    if (no) alone.add(require('electron').session.fromPartition(p));
    storeWs.set(require('electron').session.fromPartition(p), sp);
    return p;
  }
  // (Nor does a window one opens come up on the user's screen.)
  // Nor is it heard: the user would hear a game they aren't playing.
  const shutWindows = (w) => { OUT.unseen(w.webContents); w.webContents.setAudioMuted(true); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); return w; };
  const wsOfPage = (ses) => (ses && storeWs.get(ses)) || M.wsNow();
  // On the screen of a device, or of an agent: a page's address says the app and not its workspace, and what it loads is
  // asked from outside any screen. So its store says it, or it would get the app of that name this Mac shows.
  // On this Mac's own (no screen named): '', the store all pages share, or its workspace's, kept, when that one is another
  // workspace's app of that name (app-stores.js).
  const ofWs = (ws) => `persist:apps-${ws}`;
  const spaces = () => M.workspaces.items.concat(M.workspaces.archived).map((w) => ({ id: w.id, cmds: () => { const d = path.join(M.workspaces.dir(w.id), 'Apps'); return readable(d) ? new Apps(d).cmds() : null; } }));
  const stores = makeAppStores({ spaces, missing: () => M.workspaces.missing(), get: () => M.settings.get('appStores'), set: (v) => M.settings.set('appStores', v), opened: () => M.settings.get('appsOpened') || {} });
  stores.settle();
  // url → its workspace when its page has that one's store, else ''. (A device keeps them apart the same way: there.js.)
  const apart = (url) => { const cmd = hostIn(url); return cmd ? stores.apart(M.wsNow(), cmd) : ''; };
  function storeOf(url, screen) {
    if (!hostIn(url)) return '';
    if (screen) return ownSession(M.wsNow(), `on-${screen}`);
    const ws = apart(url), p = ws && ofWs(ws);
    if (ws) { M.readySession(p); storeWs.set(require('electron').session.fromPartition(p), ws); }
    return p;
  }
  // The workspaces' stores there are, for what clears them.
  const kept = () => M.workspaces.items.concat(M.workspaces.archived).map((w) => ofWs(w.id)).filter((p) => fs.existsSync(path.join(require('electron').app.getPath('userData'), 'Partitions', p.slice(8))));

  // What its page would have sent out by itself (app-out.js): in its log, and in what an agent that plays it reads.
  // (Another Mac's app shown here isn't this one's of that name: nothing of it in its log.)
  OUT.watch(require('electron').app, (wc, cmd, where) => {
    if (OUT.isAway(wc.session)) return;
    const text = `it tried to open ${where || 'an address'} with nobody clicking: held back. A page without "net" in needs opens one when the person clicks.`;
    log(wsOfPage(wc.session), cmd, { level: 'error', text: `page: ${text}` });
    for (const p of plays.values()) if (p.w.webContents === wc) p.logs.push(`note: ${text}`);
  }, (ses, cmd) => { try { return store(wsOfPage(ses)).get(cmd).needs.includes('net'); } catch (e) { return true; } }); // (one it doesn't know may have it)
  require('electron').ipcMain.on('app-typed', (e) => OUT.typed(e.sender));

  // Errors on an app's own pages go to its log (pyl apps logs <cmd>), wherever the page is shown.
  require('electron').app.on('web-contents-created', (e, wc) => {
    if (wc.jobPage) return;
    // What the files of an app with the seller's calls were as its page came up: one that won't go away can't use a yes for later ones.
    const appAt = (url) => { const m = /^app:\/\/([a-z0-9-]+)\//.exec(url), ws = m && wsOfPage(wc.session); return m ? { ws, cmd: m[1] } : null; };
    wc.on('did-start-navigation', (ev) => { const x = ev.isMainFrame && !ev.isSameDocument && appAt(ev.url); if (x) wc.madeIn = sellers.turn(x.ws, x.cmd); });
    wc.on('did-navigate', (ev, url) => { const x = appAt(url); wc.madeOf = x && sells(x.ws, x.cmd) ? sellers.page(store(x.ws).folder(x.cmd), wc.madeIn) : ''; });
    wc.on('console-message', (ev, level, text, line, src) => {
      if (level < 2 || wc.jobPage || OUT.isAway(wc.session)) return;
      const m = /^app:\/\/([a-z0-9-]+)\//.exec(String(wc.getURL() || ''));
      if (!m) return;
      const ws = wsOfPage(wc.session);
      log(ws, m[1], { level: 'error', text: `page: ${String(text).slice(0, 1500)}${src ? ` (${String(src).replace(/^app:\/\/[^/]+\//, '')}:${line})` : ''}` });
    });
  });
  function log(ws, cmd, e) {
    const k = `${ws}:${cmd}`;
    const l = logs.get(k) || [];
    l.push(Object.assign({ at: Date.now() }, e));
    if (l.length > LOG_MAX) l.splice(0, l.length - LOG_MAX);
    logs.set(k, l);
  }

  // Which of the user's connections fills a role: the one picked (pyl apps use), else the only one
  // of its kind whose id is the role or whose address is like the one it names.
  function connFor(ws, app, role) {
    const u = app.uses[role];
    const C = M.conns();
    const local = store(ws).local(app.cmd);
    const picked = local.roles && local.roles[role];
    if (picked) { const c = C.find(picked); if (c && c.kind === u.kind) return c; }
    const like = u.like;
    const fits = C.list().filter((c) => c.kind === u.kind && (c.id === role || (like && ((c.hosts || []).some((h) => h === like || h.endsWith('.' + like) || like.endsWith('.' + h)) || String(c.baseUrl || c.host || '').toLowerCase().includes(like)))));
    if (fits.length === 1) {
      store(ws).setLocal(app.cmd, Object.assign({}, local, { roles: Object.assign({}, local.roles, { [role]: fits[0].id }) }));
      return fits[0];
    }
    const kinds = { web: 'website', api: 'API', ssh: 'SSH host' };
    throw new Error(fits.length
      ? `More than one ${kinds[u.kind]} could fill “${role}” for ${app.name} (${fits.map((c) => c.id).join(', ')}). Pick one: pyl apps use ${app.cmd} ${role} <conn>`
      : `No connection fills “${role}” for ${app.name} (an ${kinds[u.kind]}${like ? ' like ' + like : ''}). Add one, or pick one: pyl apps use ${app.cmd} ${role} <conn>`);
  }

  async function connCall(ws, app, role, method, p, body, call) {
    const c = connFor(ws, app, role);
    const caller = call.caller || {};
    const readOnly = call.does === 'read' || app.uses[role].access !== 'write';
    const who = (caller.by && (caller.by.agent || caller.by.name)) || M.me();
    const run = M.pylon().appRun([c.id], `${app.name} › ${call.fn || 'a function'}`, who, { task: caller.task || '' }, readOnly);
    try {
      const headers = {};
      let buf = Buffer.alloc(0);
      if (body !== undefined && body !== null) {
        if (typeof body === 'string') { buf = Buffer.from(body); headers['content-type'] = 'text/plain; charset=utf-8'; }
        else if (body instanceof Uint8Array) { buf = Buffer.from(body); headers['content-type'] = 'application/octet-stream'; }
        else { buf = Buffer.from(JSON.stringify(body)); headers['content-type'] = 'application/json'; }
      }
      const r = await M.pylon().proxy(run.key, c.id, { method, path: p.startsWith('/') ? p : '/' + p, headers, body: buf });
      const type = String((r.headers || {})['content-type'] || (r.headers || {})['Content-Type'] || '');
      const text = Buffer.from(r.body || '').toString('utf8');
      let v = text;
      if (/json/i.test(type) || /^\s*[[{]/.test(text)) { try { v = JSON.parse(text); } catch (e) { /* as text */ } }
      if (r.status >= 400) {
        const msg = (v && typeof v === 'object' && (v.error && (v.error.message || v.error))) || (typeof v === 'string' ? v.slice(0, 300) : '') || `HTTP ${r.status}`;
        throw Object.assign(new Error(`${c.name} said ${r.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 300)}`), { status: r.status, body: v });
      }
      return v;
    } finally { run.end(); }
  }

  const hostIn = (u) => { try { const x = new URL(u); return x.protocol === 'app:' ? x.hostname : ''; } catch (e) { return ''; } };
  const hostOf = hostIn;
  // A page's app and where it runs.
  const pageOf = (u, ws) => ({ cmd: hostIn(u), sp: ws });
  // Its open pages, on every screen that shows its workspace (app-pages.js).
  const pages = makeAppPages({ wsNow: M.wsNow, hostIn });
  const toPages = (sp, cmd, msg) => pages.send(sp, cmd, 'app:event', msg);

  function emit(sp, app, event, values, caller) {
    toPages(sp, app.cmd, { event, values });
    // The task that caused it, so what an agent did doesn't set off its own hooks.
    const data = Object.assign({}, values || {}, caller && caller.task ? { task: caller.task } : {});
    try { M.bundle(sp).tell('app:' + app.cmd, event, data); } catch (e) { /* no hooks for it */ }
  }
  function notify(sp, app, title, body, item) {
    if (store(sp).local(app.cmd).quiet) return;
    try {
      const n = (M.note || ((o) => new Notification(o)))({ title: title || app.name, body: body || '', silent: false });
      n.on('click', () => openApp(app.cmd, { item }));
      n.show();
    } catch (e) { /* no notifications here */ }
  }

  // Jobs for its page (ctx.page.run → pylon.jobs.on): work only a page can do, like rendering with
  // the GPU. They run in a hidden copy of its page, kept open a few minutes between jobs, so the
  // person's own view is never moved and nothing shows.
  const JOB_MS = 170000, JOB_IDLE = 4 * 60000;
  const jobPages = new Map(); // sp:cmd → { w, ready, idle }
  const jobWaits = new Map(); // id → { res, rej, timer }
  let jobSeq = 0;
  function jobPage(sp, cmd) {
    const k = `${sp}:${cmd}`;
    let j = jobPages.get(k);
    if (j && !j.w.isDestroyed()) return j;
    const { BrowserWindow } = require('electron');
    const w = shutWindows(new BrowserWindow({ show: false, width: 1000, height: 800, useContentSize: true, webPreferences: { disableDialogs: true, partition: ownSession(sp), sandbox: true, contextIsolation: true, backgroundThrottling: false, offscreen: false, preload: path.join(__dirname, 'page-preload.js') } }));
    w.webContents.jobPage = true;
    j = { w, idle: null };
    j.ready = w.loadURL(urlOf(cmd) + '?job=1').then(() => new Promise((r) => setTimeout(r, 300)));
    j.ready.catch(() => { try { w.destroy(); } catch (e) { /* gone */ } }); // the next job opens it again
    w.on('closed', () => {
      if (jobPages.get(k) === j) jobPages.delete(k);
      for (const [id, x] of jobWaits) if (x.j === j) { jobWaits.delete(id); clearTimeout(x.timer); x.rej(new Error(`Its page closed while it worked on “${x.name}”.`)); }
    });
    w.webContents.on('console-message', (e, level, text) => { if (level >= 2) log(sp, cmd, { level: 'error', text: `page: ${String(text).slice(0, 1500)}` }); });
    w.webContents.on('render-process-gone', () => { try { w.destroy(); } catch (er) { /* gone */ } });
    jobPages.set(k, j);
    return j;
  }
  async function pageRun(sp, app, name, args) {
    if (!/^[\w.-]{1,40}$/.test(name)) throw new Error('A page job needs a name: ctx.page.run("render", { … }).');
    const j = jobPage(sp, app.cmd);
    clearTimeout(j.idle);
    await j.ready;
    const id = ++jobSeq;
    try {
      return await new Promise((res, rej) => {
        const timer = setTimeout(() => { jobWaits.delete(id); rej(new Error(`The page took over ${JOB_MS / 1000} s on “${name}”.`)); }, JOB_MS);
        jobWaits.set(id, { res, rej, timer, j, name });
        j.w.webContents.send('app:job', { id, name, args });
      });
    } finally {
      clearTimeout(j.idle);
      if (![...jobWaits.values()].some((x) => x.j === j)) j.idle = setTimeout(() => shutJob(j), JOB_IDLE);
    }
  }
  function jobDone(a) {
    const w = jobWaits.get(Number(a && a.id));
    if (!w) return false;
    jobWaits.delete(Number(a.id));
    clearTimeout(w.timer);
    if (a.error) w.rej(new Error(String(a.error).slice(0, 2000))); else w.res(a.value === undefined ? null : a.value);
    return true;
  }
  // (Off the list at once, so the next job opens a new one.)
  function shutJob(j) { for (const [k, x] of jobPages) if (x === j) jobPages.delete(k); gpu.close(j.w); }
  function stopJobs(cmd, sp) { for (const [k, j] of jobPages) if (!cmd || k === `${sp}:${cmd}`) shutJob(j); }

  // The seller's calls (account.js): only for an app made in this Pylon and shared with nobody, and only while its page, or a command in a job of
  // the user's own, waits for it. A page Pylon opened for a job may do that for anyone's. Whose its files are: app-seller.js.
  const sellers = new AppSeller({ file: path.join(require('electron').app.getPath('userData'), 'seller-apps.json'), tasks: () => M.conns().tasks, prompt: M.prompt, stale: (ws, cmd) => runner.reload(ws, cmd),
    again: (ws, cmd) => pages.again(ws, cmd) });
  BEGUN.told(() => sellers.came());
  const sells = (ws, cmd) => { try { return store(ws).get(cmd).needs.includes('seller'); } catch (e) { return false; } };
  function seller(ws, app, service, p, call, code) {
    const c = call.caller || {};
    if (!['page', 'pyl'].includes(c.from)) throw sellerNo('not_allowed', 'The seller’s calls are for a function that its page or pyl calls, and only while it runs.');
    if (!M.madeHere || !M.madeHere(ws, app.cmd)) throw sellerNo('not_allowed', 'The seller’s calls are only for an app made in this Pylon, which isn’t shared.');
    sellers.may(ws, app, store(ws).folder(app.cmd), c.from === 'page' ? String(c.page || '') : undefined, code);
    return M.seller(service, p, (c.by && c.by.agent) || app.name);
  }
  // A guest's job gets nothing of an app that has them: what it read for the user may still be in it.
  const notTheirs = (ctx, app) => (ctx.guest && app.needs.includes('seller') ? { out: `${app.name} shows what only the user may see, and this job is for ${ctx.guest}, a guest. Tell them so.`, code: 77 } : null);

  const runner = makeAppRunner({ store, conn: connCall, emit, notify, log, web: M.web, ai: M.ai, image: M.image, seller, page: pageRun });

  // Item changes reach open pages (anyone's edit, a function's, a shared one coming in).
  function onItem(sp, ev) { toPages(sp, ev.cmd, { event: 'item.changed', values: { item: ev.id, values: ev.item, by: (ev.by && ev.by.name) || ev.by || '' } }); }
  // Its files changed: its functions load again and its pages reload (an app being built shows
  // each change as it's made).
  // Its data/ edited from outside (an agent, with any tool): a page that listens for data.changed
  // reads it again itself; any other page reloads (page-preload.js).
  function onData(sp, ev) { pages.send(sp, ev.cmd, 'app:data', { files: ev.files || [ev.file] }); }
  const checkData = (sp, cmd, files) => runner.checkData(sp, cmd, files);
  function onFiles(sp, ev) {
    runner.reload(sp, ev.cmd);
    sellers.changed(sp, ev.cmd, store(sp).folder(ev.cmd));
    if (/^(page[\\/]|app\.json)/.test(ev.file) || !ev.file) stopJobs(ev.cmd, sp);
    if (/^(page[\\/]|app\.json)/.test(ev.file) || !ev.file) pages.again(sp, ev.cmd);
    if (pages.shown(sp)) M.pushState();
  }

  /* ---------- Its page ---------- */
  function csp(app) {
    const n = new Set(app.needs);
    return [
      "default-src 'self'",
      `script-src 'self'${n.has('wasm') ? " 'wasm-unsafe-eval'" : ''}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' data: blob:",
      `connect-src 'self' blob: data:${n.has('net') ? ' https:' : ''}`, // (blob: what the page made itself, as the pictures inside a .glb)
      `worker-src ${n.has('workers') ? "'self' blob:" : "'none'"}`,
      "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
    ].join('; ');
  }
  async function serve(req, ses) {
    const u = new URL(req.url);
    const { cmd, sp } = pageOf(req.url, wsOfPage(ses));
    const St = store(sp);
    let app;
    try { app = St.get(cmd); } catch (e) {
      const why = St.exists(cmd) ? e.message : `No app “${cmd}” in this workspace.`;
      return new Response(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/_pylon/page.css"><body style="font:13px system-ui;padding:32px;color:#5D6067;white-space:pre-wrap">${why.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</body>`,
        { status: St.exists(cmd) ? 200 : 404, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" } });
    }
    const head = { 'content-security-policy': csp(app), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin' };
    OUT.served(ses, req.url, head['content-security-policy']);
    // No WebRTC (calls to other computers), which csp can't keep it from. Every address passes here (*:* is mailto: and the like), for what the user clicks: csp and app-out.js mind those.
    if (!app.needs.includes('net')) head['connection-allowlist'] = '("*://*:*/*" "*:*"); webrtc=block';
    const rel = decodeURIComponent(u.pathname);
    let f = '';
    // With less motion, what an app moves by itself is at its end at once (Pylon's own pages say it one by one).
    const LESS = '\n@media (prefers-reduced-motion: reduce) { *:not(.ui-spinner), *::before, *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; } }\n';
    if (rel === '/_pylon/page.css') return new Response(M.designCss(sp) + LESS, { headers: Object.assign({ 'content-type': 'text/css; charset=utf-8' }, head) });
    if (rel === '/_pylon/ui.js') return new Response(fs.readFileSync(path.join(M.ROOT, 'ui', 'system', 'ui.js')), { headers: Object.assign({ 'content-type': 'text/javascript; charset=utf-8' }, head) });
    else if (rel.startsWith('/_data/')) f = St.inside(cmd, 'data', rel.slice(7));
    else if (rel.startsWith('/_assets/')) f = St.inside(cmd, 'assets', rel.slice(9));
    else f = St.inside(cmd, 'page', rel === '/' ? 'index.html' : rel.slice(1));
    if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return new Response('Not found', { status: 404, headers: head });
    let type = TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream';
    const asks = sellers.allowed(sp, cmd); // (not by its needs: app.json may be another one for this moment)
    if (rel.startsWith('/_data/') && (asks || app.needs.includes('seller')) && /script|html/.test(type)) type = 'application/octet-stream'; // (only what app-seller.js looks at runs in it)
    const sent = () => { const b = fs.readFileSync(f); if (asks) sellers.sent(sp, cmd, path.relative(St.folder(cmd), f), b); return b; };
    if (/^\/(index\.html)?$/.test(rel)) {
      // Its page gets Pylon's design system (page.css) before its own styles.
      let html = sent().toString('utf8');
      const link = '<link rel="stylesheet" href="/_pylon/page.css">';
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + link) : link + html;
      return new Response(html, { headers: Object.assign({ 'content-type': type }, head) });
    }
    if (asks && !rel.startsWith('/_data/') && !/^(image\/(?!svg)|audio\/|video\/|font\/)/.test(type)) return new Response(sent(), { headers: Object.assign({ 'content-type': type }, head) }); // (what can run)
    // Big files (assets) stream, with ranges.
    return serveFile(f, type, req, head);
  }

  // An app's page.css is Pylon's system.css (src/design.js): the tokens, with this workspace's
  // changes, and the shared ui- components, whose prefix keeps them off an app's own class names.

  // The pylon object's requests (page-preload.js): only from an app's own page, at its top.
  async function ipc(e, op, a) {
    const fr = e.senderFrame;
    const { cmd, sp: ws } = fr && !fr.parent ? pageOf(fr.url, wsOfPage(e.sender.session)) : {};
    if (!cmd) throw new Error('Not allowed');
    const app = store(ws).get(cmd);
    if (op === 'call') {
      const fn = app.functions[String(a && a.fn)];
      if (!fn) throw new Error(`${app.name} has no function “${a && a.fn}”.`);
      const args = argsOf(fn, (a && a.args) || {});
      return runner.call(ws, cmd, a.fn, args, { by: { name: M.me() }, me: M.me(), from: e.sender.jobPage ? 'job' : 'page', page: e.sender.madeOf });
    }
    if (op === 'frame') {
      e.sender.appFrame = { title: String((a && a.title) || '').slice(0, 80), meta: String((a && a.meta) || '').slice(0, 80), actions: Array.isArray(a && a.actions) ? a.actions.slice(0, 6).map((x) => ({ id: String(x.id || ''), label: String(x.label || '').slice(0, 30) })) : [] };
      M.pushState();
      return true;
    }
    if (op === 'again') { pages.againOne(e.sender); return true; } // its data changed, and it doesn't listen for that
    if (op === 'toast') { M.toast(String(a || '').slice(0, 200)); return true; }
    // A page job's answer: only from the hidden page Pylon opened for jobs.
    if (op === 'job-done') { if (!e.sender.jobPage) throw new Error('Not allowed'); return jobDone(a); }
    if (op === 'job-page') return !!e.sender.jobPage;
    // Comments' pins on its page (ui/pages/comment.js), beside an agent. Nothing is
    // written or sent from here: that's in a view of Pylon's own (commentWrite in comments-main.js).
    if (op === 'beside') return M.commentOn(e.sender);
    if (op === 'comments') return M.commentPins(e.sender, a || {});
    // Its changes, for the rings on what's being changed; a click on one shows it in its agent's conversation.
    if (op === 'asks') { M.sendAsks(ws, cmd); return true; }
    if (op === 'ask-focus') return M.askFocus(e.sender, cmd, String(a && a.id || ''));
    // pylon.agent.ask: the person hands something to an agent (see M.agentAsk).
    if (op === 'agent-ask') return M.agentAsk(e.sender, ws, cmd, a || {});
    if (op === 'share') throw new Error('Sharing an app’s items isn’t here yet.');
    throw new Error('Not allowed');
  }

  // Pictures of its page as it runs: in a hidden window with a tab's preload, so it's
  // the page as anyone sees it (its own data, its functions), but for what the user's own page keeps; a screen at a time down the page.
  async function shot(ws, cmd, width, ctx) {
    const { BrowserWindow } = require('electron');
    const vh = width <= 500 ? 844 : 900;
    const note = await cardFree(cmd, ctx);
    const w = shutWindows(new BrowserWindow({ show: false, width, height: vh, useContentSize: true, webPreferences: { disableDialogs: true, partition: ownSession(ws, (ctx && ctx.task) || 'me'), sandbox: true, contextIsolation: true, preload: path.join(__dirname, 'page-preload.js') } }));
    const dir = ctx && ctx.task ? path.join(M.taskDir(ctx.task), 'Shots') : path.join(M.filesRoot(), 'Screenshots');
    fs.mkdirSync(dir, { recursive: true });
    const out = [];
    try {
      await w.loadURL(urlOf(cmd));
      await new Promise((r) => setTimeout(r, 700)); // its first calls
      await w.webContents.insertCSS('::-webkit-scrollbar { display: none; } html, body { scroll-behavior: auto !important; }');
      const full = Math.max(200, await w.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)').catch(() => vh));
      const parts = Math.min(8, Math.ceil(full / vh));
      for (let i = 0; i < parts; i++) {
        const y = Math.min(i * vh, Math.max(0, full - vh));
        await w.webContents.executeJavaScript(`window.scrollTo(0, ${y}); 1`).catch(() => 0);
        await new Promise((r) => setTimeout(r, i ? 150 : 300));
        const img = await w.webContents.capturePage();
        const f = path.join(dir, `${cmd}-${Date.now()}${parts > 1 ? '-' + (i + 1) : ''}.png`);
        fs.writeFileSync(f, img.toPNG());
        out.push(f);
      }
    } finally { gpu.close(w); }
    return { files: out, note };
  }

  // Split at commas, but not those in brackets or quotes: read near(1, 2), game.hp
  function commas(s) {
    const out = [''];
    let deep = 0, quote = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quote) { if (c === '\\') out[out.length - 1] += s[i++]; else if (c === quote) quote = ''; } else if (/["'`]/.test(c)) quote = c;
      else if (/[([{]/.test(c)) deep++; else if (/[)\]}]/.test(c)) deep--;
      else if (c === ',' && deep <= 0) { out.push(''); continue; }
      out[out.length - 1] += s[i] || '';
    }
    return out;
  }

  // Playing it: its page in a hidden window that stays open between calls (10 minutes idle), so a
  // game keeps its state from one call to the next. Steps: key <Key> [<ms held>], type <text>,
  // click <x> <y>, wait <ms>, shot. Each call ends with a picture, and what the page printed.
  // Between calls it stands still (no new frames), so it leaves the graphics card to the others.
  const plays = new Map(); // ws:task:cmd → { w, logs, timer }
  const PAUSE = `(() => { if (window.__pylPause) return; const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window);
    let on = false, id = 1e9; const held = new Map(), real = new Map();
    const ask = (f, n) => real.set(n, raf((t) => { real.delete(n); if (on) held.set(n, f); else f(t); }));
    window.requestAnimationFrame = (f) => { const n = ++id; if (on) held.set(n, f); else ask(f, n); return n; };
    window.cancelAnimationFrame = (n) => { held.delete(n); if (real.has(n)) { caf(real.get(n)); real.delete(n); } else caf(n); };
    window.__pylPause = (v) => { on = v; if (!v) { const l = [...held]; held.clear(); for (const [n, f] of l) ask(f, n); } }; })()`;
  const KEYS = { up: 'Up', down: 'Down', left: 'Left', right: 'Right', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', space: 'Space', ' ': 'Space', enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab', shift: 'Shift', backspace: 'Backspace', control: 'Control', ctrl: 'Control', alt: 'Alt', option: 'Alt', cmd: 'Meta', meta: 'Meta', delete: 'Delete' };
  async function play(ws, cmd, steps, o, ctx) {
    const key = `${ws}:${ctx.task || ''}:${cmd}`;
    playing.set(key, (playing.get(key) || 0) + 1);
    const was = plays.get(key);
    if (was) clearTimeout(was.timer); // it closes 10 minutes after the last call, never during one
    if (!o.fresh) await pause(was, false);
    try { return await playSteps(ws, cmd, steps, o, ctx); } finally {
      const left = playing.get(key) - 1;
      if (left) playing.set(key, left); else { playing.delete(key);
        const p = plays.get(key);
        if (p) { clearTimeout(p.timer); p.timer = setTimeout(() => { if (plays.get(key) === p) plays.delete(key); gpu.close(p.w); }, 600000); }
        await pause(p, true);
      }
    }
  }
  // A page that's no app (what a project makes, src/products.js), used the same way. It stays at its own
  // address: from there it could show the agent a page that isn't its to read.
  async function playPage(ws, name, url, steps, o, ctx) {
    const width = Math.max(320, Math.min(1920, Number(o.width) || 960)), height = Math.max(320, Math.min(1200, Number(o.height) || 640));
    const r = await play(ws, name, steps, { width, height, fresh: o.fresh, url, page: o.page }, ctx);
    return playedOut(r, o.title, width, height);
  }
  const playedOut = (r, name, width, height) => ({ out: `${r.started ? `Opened ${name} (${width}×${height}); it stays open between calls for 10 minutes (--new starts it again).\n` : ''}${[r.shots.length ? `${r.shots.join('\n')}\n\nLook with your Read tool${r.shots.length > 1 ? ' (the last one is now)' : ''}.` : '', (r.said || []).join('\n')].filter(Boolean).join('\n\n')}${r.logs.length ? `\n\nThe page printed:\n${r.logs.slice(-30).join('\n')}` : ''}`, code: 0 });
  const playing = new Map(); // the calls at work on each
  // (A page that hangs never answers: not waited for.)
  const gone = (p) => p.w.isDestroyed() || p.w.webContents.isCrashed(); // (a crashed page answers nothing, and isn't destroyed)
  const pause = (p, v) => p && !gone(p) && Promise.race([p.w.webContents.executeJavaScript(`window.__pylPause && window.__pylPause(${v})`).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  // The graphics process ended: the 3D of every open page is gone, and a page seldom says so.
  gpu.traceTo(M.trace);
  let saidAt = 0; // (the user is told once a minute at most)
  gpu.onEnd(async () => {
    for (const p of plays.values()) if (p.open && !p.w.isDestroyed()) p.logs.push('error: the graphics process was started again, so this page’s 3D is gone: open it again with --new');
    for (const j of [...jobPages.values()]) if (![...jobWaits.values()].some((x) => x.j === j)) { try { j.w.destroy(); } catch (e) { /* gone */ } } // the next job opens it again
    const drawn = await Promise.all(M.tabs().all().filter((t) => !t.wc.isDestroyed() && hostIn(t.wc.getURL())).map((t) => Promise.race([t.wc.executeJavaScript('!!document.querySelector("canvas")').catch(() => false), new Promise((r) => setTimeout(() => r(false), 1500))])));
    if (drawn.some(Boolean) && Date.now() - saidAt > 60000) saidAt = Date.now(), M.toast('3D graphics were restarted. If an app you have open looks frozen, reload it.');
  });
  // Before a page is opened where nobody looks: with the card held up, it would hang as it loads.
  async function cardFree(cmd, ctx) {
    const bad = await gpu.stuck();
    M.trace('gpu', `${cmd} opened by ${(ctx && ctx.task) || 'the user'}${bad ? ': WebGPU stuck' : ''} · ${plays.size} open already · graphics process ${gpu.size()} MB`);
    if (!bad) return '';
    const did = await gpu.restart();
    if (!did && await gpu.stuck(3000)) { // (another call's restart may have cleared it)
      throw new Error('The graphics card is held up, most likely by a page that has it compile many shaders at once, so the page wasn’t opened. Pylon restarted the graphics less than 2 minutes ago, or 8 times this hour, and doesn’t again now. Try again in 2 minutes.');
    }
    return did === true ? 'note: WebGPU didn’t answer for 20 s, so Pylon started the graphics process again before it loaded this page' : '';
  }
  async function playSteps(ws, cmd, steps, o, ctx) {
    const { BrowserWindow } = require('electron');
    const key = `${ws}:${ctx.task || ''}:${cmd}`;
    let p = plays.get(key), note = '';
    if (!p || o.fresh || gone(p) || p.width !== o.width) {
      note = await cardFree(cmd, ctx);
      p = plays.get(key); // (as another call may have left it)
    }
    if (p && (o.fresh || gone(p) || p.width !== o.width)) { clearTimeout(p.timer); gpu.close(p.w); plays.delete(key); p = null; }
    const started = !p;
    if (!p) {
      const w = shutWindows(new BrowserWindow({ show: false, width: o.width, height: o.height, useContentSize: true, webPreferences: { disableDialogs: true, partition: ownSession(ws, (ctx && ctx.task) || 'me', !!o.url), sandbox: true, contextIsolation: true, backgroundThrottling: false, ...(o.url ? {} : { preload: path.join(__dirname, 'page-preload.js') }) } }));
      p = { w, logs: [], width: o.width };
      // What's under way in a page that crashes or closes never answers: the call ends with this.
      p.ended = new Promise((_, no) => { w.webContents.on('render-process-gone', () => no(new Error('The page crashed. The next call opens it again.'))); w.on('closed', () => no(new Error('The page was closed. The next call opens it again.'))); });
      p.ended.catch(() => {});
      if (o.url) {
        const at = (u) => { try { const x = new URL(u); return x.protocol + '//' + x.host.replace(/^(127\.0\.0\.1|\[::1\])/, 'localhost'); } catch (e) { return ''; } }, own = at(o.url);
        const stay = (e) => { if (e.isMainFrame === false || at(e.url) === own) return; e.preventDefault(); p.logs.push(`note: it went to ${String(e.url).slice(0, 200)}, which isn’t part of it: not opened here`); };
        w.webContents.on('will-navigate', stay); w.webContents.on('will-redirect', stay);
        if (o.page) o.page(w);
      }
      w.webContents.on('console-message', (e, level, message) => { if (level >= 1 && !/Electron Security Warning/.test(message)) p.logs.push(`${level >= 3 ? 'error' : level === 2 ? 'warning' : 'log'}: ${String(message).slice(0, 300)}`); });
      w.webContents.on('render-process-gone', () => p.logs.push('error: the page crashed'));
      plays.set(key, p);
      w.webContents.on('dom-ready', async () => { // (also after it loads itself again)
        await w.webContents.executeJavaScript(PAUSE).catch(() => {});
        if (!playing.get(key)) pause(p, true);
      });
      if (note) p.logs.push(note);
      // Loaded again when the graphics process ended meanwhile: it may have got no WebGPU.
      for (let i = 0; i < 3; i++) {
        const at = Date.now();
        await Promise.race([w.loadURL(o.url || urlOf(cmd)), p.ended]);
        await new Promise((r) => setTimeout(r, 900));
        if (!(await gpu.endedSince(at))) break;
        p.logs = ['note: the graphics process was started again as this page opened, so Pylon loaded the page again'];
      }
      p.open = true;
    }
    return Promise.race([runSteps(p, cmd, steps, o, ctx, started), p.ended]);
  }
  async function runSteps(p, cmd, steps, o, ctx, started) {
    const wc = p.w.webContents;
    const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.min(30000, ms))));
    const dir = ctx.task ? path.join(M.taskDir(ctx.task), 'Shots') : path.join(M.filesRoot(), 'Screenshots');
    fs.mkdirSync(dir, { recursive: true });
    const shots = [];
    const snap = async () => { const f = path.join(dir, `${cmd}-play-${Date.now()}.png`); let img = await wc.capturePage(); if (img.getSize().width > p.width) img = img.resize({ width: p.width }); fs.writeFileSync(f, img.toPNG()); shots.push(f); }; // page pixels, as click takes them
    p.w.focusOnWebView && p.w.focusOnWebView();
    const list = String(steps || '').split(/[;\n]+/).map((x) => x.trim()).filter(Boolean);
    if (list.length > 400) throw new Error(`${list.length} steps: 400 at most in one call. For many pictures of something that moves: film <pictures> <what to run before each, n is its number>.`);
    const keyOf = (a, st) => { const k = KEYS[String(a || '').toLowerCase()] || a; if (!k) throw new Error(`Which key? ${st}`); return k; };
    const held = new Set(); // keys held down (down <Key>) until up <Key>, or the end of this call
    let mouse = p.mouse || { x: Math.round(o.width / 2), y: Math.round(o.height / 2) };
    const mods = () => [...held].map((k) => ({ Shift: 'shift', Control: 'control', Alt: 'alt', Meta: 'meta' })[k]).filter(Boolean);
    // The mouse through DevTools: its moves carry movementX/Y (a locked-pointer camera) and the
    // buttons held (a drag), which plain input events don't.
    const dbg = wc.debugger;
    if (!dbg.isAttached()) { try { dbg.attach('1.3'); } catch (e) { /* another one has it */ } }
    const MODS = { alt: 1, control: 2, meta: 4, shift: 8 };
    const mouseEv = (type, x, y, button, buttons, clickCount) => dbg.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: button || 'none', buttons: buttons || 0, clickCount: clickCount || 0, modifiers: mods().reduce((a, m) => a | MODS[m], 0) });
    let pressed = 0; // the buttons held now (1 left, 2 right)
    const moveTo = async (x, y, ms) => {
      // In small steps, so a locked pointer and a drag both see the way there.
      const n = Math.max(1, Math.round((ms || 0) / 16));
      const x0 = mouse.x, y0 = mouse.y;
      for (let i = 1; i <= n; i++) {
        const xi = Math.round(x0 + ((x - x0) * i) / n), yi = Math.round(y0 + ((y - y0) * i) / n);
        await mouseEv('mouseMoved', xi, yi, pressed & 1 ? 'left' : pressed & 2 ? 'right' : 'none', pressed);
        if (n > 1) await sleep(16);
      }
      mouse = p.mouse = { x, y };
    };
    const num = (v, st) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error(`A number, please: ${st}`); return n; };
    const js = (code) => wc.executeJavaScript(code, true);
    // A gamepad the page sees through navigator.getGamepads(), standard layout.
    const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, select: 8, start: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15, home: 16 };
    const padInit = `(() => { if (window.__pylPad) return; const pad = { id: 'Pylon virtual pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(),
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
      window.__pylPad = pad; navigator.getGamepads = () => [pad, null, null, null];
      const e = new Event('gamepadconnected'); e.gamepad = pad; window.dispatchEvent(e); })()`;
    const padSet = (code) => js(`${padInit}; (() => { const pad = window.__pylPad; ${code}; pad.timestamp = performance.now(); })()`);
    const said = []; // what read, perf and clip found, for the output
    // A hidden window can't lock the pointer: here a lock is granted as the page asks (the moves
    // carry movementX/Y as they would), so a game that waits for it plays on.
    await js(`(() => { if (window.__pylLock) return; window.__pylLock = true; let on = null;
      Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get() { return on; } });
      Element.prototype.requestPointerLock = function () { on = this; document.dispatchEvent(new Event('pointerlockchange')); return Promise.resolve(); };
      Document.prototype.exitPointerLock = function () { on = null; document.dispatchEvent(new Event('pointerlockchange')); };
      addEventListener('keydown', (e) => { if (e.key === 'Escape' && on) document.exitPointerLock(); }, true); })()`).catch(() => {});
    for (const st of list) {
      const [verb, ...args] = st.split(/\s+/);
      const v = verb.toLowerCase();
      if (v === 'key' || v === 'press' || v === 'hold') {
        const k = keyOf(args[0], st);
        const ms = Number(args[1]) || (v === 'hold' ? 500 : 60);
        const times = Math.max(1, Math.min(50, Number((args[2] || '').replace(/^x/, '')) || 1));
        for (let i = 0; i < times; i++) {
          wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods() });
          if (k.length === 1) wc.sendInputEvent({ type: 'char', keyCode: k, modifiers: mods() });
          await sleep(ms);
          wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods() });
          if (times > 1) await sleep(40);
        }
      } else if (v === 'down' || v === 'up') {
        // Keys held together: down Right; down Up; wait 800; up Right; up Up.
        const k = keyOf(args[0], st);
        if (v === 'down') { wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods() }); if (k.length === 1) wc.sendInputEvent({ type: 'char', keyCode: k }); held.add(k); }
        else { held.delete(k); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods() }); }
      } else if (v === 'type') {
        for (const ch of st.slice(verb.length).trim()) { wc.sendInputEvent({ type: 'keyDown', keyCode: ch }); wc.sendInputEvent({ type: 'char', keyCode: ch }); wc.sendInputEvent({ type: 'keyUp', keyCode: ch }); await sleep(30); }
      } else if (v === 'click' || v === 'rclick' || v === 'dclick') {
        const x = Math.round(Number(args[0])), y = Math.round(Number(args[1]));
        if (!(x >= 0 && y >= 0)) throw new Error(`${v} <x> <y>, in the page's pixels: ${st}`);
        const button = v === 'rclick' ? 'right' : 'left', bit = button === 'right' ? 2 : 1;
        await moveTo(x, y, 0);
        for (let c = 1; c <= (v === 'dclick' ? 2 : 1); c++) {
          await mouseEv('mousePressed', x, y, button, bit, c);
          await sleep(50);
          await mouseEv('mouseReleased', x, y, button, 0, c);
        }
      } else if (v === 'move') {
        // move <x> <y> [<ms>]: the mouse there (hover, aim), over <ms>.
        await moveTo(Math.round(num(args[0], st)), Math.round(num(args[1], st)), Number(args[2]) || 0);
      } else if (v === 'drag') {
        // drag <x1> <y1> <x2> <y2> [<ms>]: press, move, let go (drag a piece, rotate a view).
        const [x1, y1, x2, y2] = args.slice(0, 4).map((a) => Math.round(num(a, st)));
        await moveTo(x1, y1, 0);
        await mouseEv('mousePressed', x1, y1, 'left', 1, 1);
        pressed = 1;
        await moveTo(x2, y2, Number(args[4]) || 300);
        pressed = 0;
        await mouseEv('mouseReleased', x2, y2, 'left', 0, 1);
      } else if (v === 'look') {
        // look <dx> <dy> [<ms>]: turn a camera on a locked pointer (or move by that much).
        const dx = num(args[0], st), dy = num(args[1], st);
        await moveTo(Math.round(mouse.x + dx), Math.round(mouse.y + dy), Number(args[2]) || 200);
      } else if (v === 'wheel') {
        const dy = num(args[0], st);
        await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseWheel', x: mouse.x, y: mouse.y, deltaX: 0, deltaY: dy });
      } else if (v === 'pad') {
        // pad <button> [<ms>]: press a gamepad button (A B X Y LB RB LT RT Back Start LS RS Up Down Left Right).
        const b = PAD[String(args[0] || '').toLowerCase()];
        if (b === undefined) throw new Error(`Which button? ${Object.keys(PAD).join(' ')}: ${st}`);
        await padSet(`pad.buttons[${b}] = { pressed: true, touched: true, value: 1 }`);
        await sleep(Number(args[1]) || 120);
        await padSet(`pad.buttons[${b}] = { pressed: false, touched: false, value: 0 }`);
      } else if (v === 'stick') {
        // stick left|right <x> <y> [<ms>]: tilt a stick (-1 to 1; y down is +), then let it go.
        const side = String(args[0] || '').toLowerCase();
        if (side !== 'left' && side !== 'right') throw new Error(`stick left|right <x> <y> [<ms>]: ${st}`);
        const i = side === 'left' ? 0 : 2, x = Math.max(-1, Math.min(1, num(args[1], st))), y = Math.max(-1, Math.min(1, num(args[2], st)));
        await padSet(`pad.axes[${i}] = ${x}; pad.axes[${i + 1}] = ${y}`);
        await sleep(Number(args[3]) || 500);
        await padSet(`pad.axes[${i}] = 0; pad.axes[${i + 1}] = 0`);
      } else if (v === 'read') {
        // read <expressions, split by commas>: values from the page (what the game puts on window).
        const exprs = commas(st.slice(verb.length)).map((x) => x.trim()).filter(Boolean);
        for (const e of exprs) {
          let out;
          try { out = await js(`(() => { try { const v = (${e}); return v === undefined ? 'undefined' : JSON.stringify(v, (k, x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x)).slice(0, 400); } catch (err) { return 'error: ' + err.message; } })()`); }
          catch (err) { out = 'error: ' + err.message; }
          said.push(`read ${e} = ${out}`);
        }
      } else if (v === 'perf') {
        // perf [<ms>]: frames per second, the slowest frame and how many stuttered, as it runs.
        const ms = Math.max(500, Math.min(15000, Number(args[0]) || 3000));
        const r = await js(`new Promise((done) => { const t = []; let last = performance.now(); const end = last + ${ms};
          const f = (now) => { t.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else {
            const n = t.length, s = t.slice().sort((a, b) => a - b);
            done({ n, fps: Math.round(n / (${ms} / 1000)), avg: Math.round(${ms} / Math.max(1, n) * 10) / 10, p95: Math.round(s[Math.floor(n * 0.95)] * 10) / 10, worst: Math.round(s[n - 1] * 10) / 10, slow: t.filter((x) => x > 33.4).length,
              heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }); } };
          requestAnimationFrame(f); })`);
        said.push(`perf over ${ms} ms: ${r.fps} fps (${r.n} frames), frame ${r.avg} ms on average, 95% under ${r.p95} ms, worst ${r.worst} ms, ${r.slow} stutter${r.slow === 1 ? '' : 's'} over 33 ms${r.heap ? `, ${r.heap} MB of JS memory` : ''}`);
      } else if (v === 'clip') {
        // clip [<ms>] [<frames>]: frames over <ms> in one picture, left to right, top to bottom, to judge motion.
        const ms = Math.max(200, Math.min(10000, Number(args[0]) || 2000)), n = Math.max(2, Math.min(12, Number(args[1]) || 6));
        const frames = [];
        const t0 = Date.now();
        for (let i = 0; i < n; i++) {
          const want = t0 + (ms * i) / (n - 1);
          await sleep(want - Date.now());
          frames.push(await wc.capturePage());
        }
        const cols = n <= 4 ? 2 : 3, rows = Math.ceil(n / cols), fw = Math.round(p.width / cols), sz = frames[0].getSize(), fh = Math.round((sz.height * fw) / sz.width);
        const G = 4, W = fw * cols + G * (cols - 1), H = fh * rows + G * (rows - 1), out = Buffer.alloc(W * H * 4, Buffer.from([200, 200, 200, 255])); // light lines between frames
        frames.forEach((img, i) => {
          const b = img.resize({ width: fw, height: fh }).toBitmap(), cx = (i % cols) * (fw + G), cy = Math.floor(i / cols) * (fh + G);
          for (let y = 0; y < fh; y++) b.copy(out, ((cy + y) * W + cx) * 4, y * fw * 4, (y + 1) * fw * 4);
        });
        const f = path.join(dir, `${cmd}-clip-${Date.now()}.png`);
        fs.writeFileSync(f, nativeImage.createFromBitmap(out, { width: W, height: H }).toPNG());
        shots.push(f);
        said.push(`clip: ${n} frames over ${ms} ms in ${path.basename(f)}, left to right, top to bottom`);
      } else if (v === 'film') {
        // film <pictures> [<expression>]: runs it before each picture (n counts from 0), waits until it's
        // drawn, and saves them all in one folder: a film frame by frame, however slow each is to draw.
        const n = Number(args[0]), expr = st.slice(verb.length).trim().slice(String(args[0] || '').length).trim() || '0';
        if (!Number.isInteger(n) || n < 2 || n > 900) throw new Error(`film <pictures, 2 to 900> <what to run before each>, like: film 90 game.at(n / 30). Not: ${st}`);
        try { new (require('vm').Script)(`(async (n) => { await (${expr}); })`); } catch (e) { throw new Error(`film: ${e.message} in what to run before each: ${expr}`); } // (only read, not run)
        const to = path.join(dir, `${cmd}-film-${Date.now()}`), t0 = Date.now();
        fs.mkdirSync(to, { recursive: true });
        const take = async () => { let img = await wc.capturePage(); if (img.getSize().width > p.width) img = img.resize({ width: p.width }); return img.toJPEG(95); };
        const drawn = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))';
        let last = null, same = 0;
        for (let i = 0; i < n; i++) {
          const bad = await Promise.race([sleep(30000).then(() => 'not done after 30 s'), js(`(async (n) => { try { await (${expr}); } catch (e) { return String((e && e.message) || e); } await ${drawn}; return ''; })(${i})`)]);
          if (bad) throw new Error(`film, picture ${i}: ${bad}`);
          let b = await take();
          if (last && b.equals(last)) { await sleep(80); b = await take(); if (b.equals(last)) same++; } // not drawn yet, or nothing moved
          await fs.promises.writeFile(path.join(to, `${String(i).padStart(4, '0')}.jpg`), b);
          last = b;
        }
        said.push(`film: ${n} pictures in ${Math.round((Date.now() - t0) / 100) / 10} s, 0000.jpg on, in ${to}${same ? ` (${same} the same as the one before)` : ''}. As a film: ffmpeg -framerate 30 -i "${to}/%04d.jpg" -pix_fmt yuv420p out.mp4`);
      } else if (v === 'wait') await sleep(Number(args[0]) || 500);
      else if (v === 'shot' || v === 'screenshot') await snap();
      else throw new Error(`No step "${verb}". Steps: key <Key> [<ms>] [x<times>], down <Key>, up <Key>, type <text>, click|rclick|dclick <x> <y>, move <x> <y> [<ms>], drag <x1> <y1> <x2> <y2> [<ms>], look <dx> <dy> [<ms>], wheel <dy>, pad <button> [<ms>], stick left|right <x> <y> [<ms>], read <expr, …>, perf [<ms>], clip [<ms>] [<frames>], film <pictures> <expr with n>, wait <ms>, shot.`);
    }
    for (const k of held) wc.sendInputEvent({ type: 'keyUp', keyCode: k }); // nothing stays held after the call
    // Only values read, or a film made: no picture.
    if (!list.length || !list.every((st) => /^(read|perf|film)\b/i.test(st))) { await sleep(150); await snap(); }
    const logs = p.logs.splice(0);
    return { shots, logs, started, said };
  }

  /* ---------- Opening it ---------- */
  function openApp(cmd, o) {
    o = o || {};
    if (M.onOpen) M.onOpen(M.wsNow(), cmd, !o.quiet); // a version waiting for a yes
    const T = M.tabs();
    let t = T.all().find((x) => !x.wc.isDestroyed() && hostOf(x.wc.getURL()) === cmd);
    if (!t) t = T.open(`app://${cmd}/`, { activate: !o.quiet });
    else if (!o.quiet) T.select(t.id);
    // Beside a task: its page can be commented on. A change's run
    // (hidden under that task) leaves it beside that task.
    if (o.task) { const k = M.conns().task(o.task); if (k && k.under) o = Object.assign({}, o, { task: k.under }); }
    // (A tab another task has keeps it, unless this task opens it itself: pyl apps open|new.)
    if (o.task && t.taskOf !== o.task && (o.claim || !t.taskOf || !M.conns().task(t.taskOf))) {
      t.taskOf = o.task;
      if (!t.wc.isLoading()) M.commentOn(t.wc);
      M.pushState();
    }
    if (o.item !== undefined && o.item !== '') {
      const go = () => t.wc.send('app:event', { event: 'open', values: { item: o.item } });
      if (t.wc.isLoading()) t.wc.once('did-finish-load', go); else go();
    }
    return t;
  }
  // An app's own icon.svg, if its folder has one, so an app not from the catalog shows its drawing too.
  const ownIcons = new Map(); // file → { at, uri }
  function ownIcon(cmd, St) {
    const f = path.join((St || S()).folder(cmd), 'icon.svg');
    let at;
    try { at = fs.statSync(f).mtimeMs; } catch (e) { return undefined; }
    const c = ownIcons.get(f);
    if (c && c.at === at) return c.uri;
    let uri;
    try { const b = fs.readFileSync(f); uri = b.length < 64 * 1024 ? 'data:image/svg+xml;base64,' + b.toString('base64') : undefined; } catch (e) {}
    ownIcons.set(f, { at, uri });
    return uri;
  }
  // The left panel's entries: each app in this workspace, with its state.
  function sidebar() {
    return S().list().filter((a) => a.page).map((a) => {
      const sh = M.shareMark ? M.shareMark(M.wsNow(), a.cmd) : null; // shared with you: whose, and a version waiting
      const cat = !sh && M.catalogMark ? M.catalogMark(M.wsNow(), a.cmd) : null; // from Pylon's catalog
      if (cat) {
        const cnote = !a.ok ? 'Has problems' : cat.waiting ? (cat.newer ? `v${cat.waiting} needs a newer Pylon` : `v${cat.waiting} is waiting for you`) : `v${cat.v}`;
        return { id: 'app:' + a.cmd, name: a.name, kind: 'app', userApp: true, fromCatalog: true, icon: cat.icon || ownIcon(a.cmd), state: a.ok && !cat.waiting ? 'ok' : 'needs', stateNote: cnote, about: a.about };
      }
      const note = !a.ok ? 'Has problems' : sh && sh.waiting ? (sh.newer ? `v${sh.waiting} needs a newer Pylon` : `v${sh.waiting} is waiting for you`) : sh ? `${sh.from}’s${sh.v ? ' · v' + sh.v : ''}` : `On ${require('./where').HERE}`;
      return { id: 'app:' + a.cmd, name: sh ? `${a.name} · ${sh.from}’s` : a.name, kind: 'app', userApp: true, shared: !!sh, icon: ownIcon(a.cmd), state: a.ok && !(sh && sh.waiting) ? 'ok' : 'needs', stateNote: note, about: a.about };
    });
  }

  // Its line for people, when it's one of the catalog's own (about is for agents too).
  const ownBlurb = (dir) => { try { return String(JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json'), 'utf8')).blurb || ''); } catch (e) { return ''; } };
  // The apps made or got in a workspace, for the Apps page: also those without a page (agents use them).
  function rows(ws) {
    const St = store(ws);
    return St.list().map((a) => {
      const sh = M.shareMark ? M.shareMark(ws, a.cmd) : null, cat = !sh && M.catalogMark ? M.catalogMark(ws, a.cmd) : null, m = sh || cat;
      const note = !a.ok ? 'Has problems' : m && m.waiting ? (m.newer ? `v${m.waiting} needs a newer Pylon` : `v${m.waiting} is waiting for you`) : '';
      return { cmd: a.cmd, ws, name: sh ? `${a.name} · ${sh.from}’s` : a.name, about: (cat && cat.blurb) || ownBlurb(St.folder(a.cmd)) || a.about, icon: (cat && cat.icon) || ownIcon(a.cmd, St), tool: !a.page, shared: !!sh, got: !!cat, note, at: St.lastAt(a.cmd) };
    });
  }

  /* ---------- pyl apps, pyl <cmd> ---------- */
  function isUserApp(verb, ctx) { try { return store(M.wsFor(ctx)).exists(verb); } catch (e) { return false; } }
  const readFrom = (ctx) => (p) => {
    const f = path.isAbsolute(p) ? p : path.join(ctx.cwd || (ctx.task ? M.taskDir(ctx.task) : process.cwd()), p);
    return fs.readFileSync(f);
  };
  const shown = (v) => (v === undefined || v === null ? 'Done.' : typeof v === 'string' ? v : JSON.stringify(v, (k, x) => (x && x.type === 'Buffer' && Array.isArray(x.data) ? `<${x.data.length} bytes>` : x), 2));

  // The apps installed in a task's workspace, for pyl help and pyl list: each with its own help.
  function userApps(ctx) {
    const St = M.bundle(M.wsFor(ctx)).apps;
    return St.list().map((a) => { let help = '', events = []; try { const x = St.get(a.cmd); help = helpOf(x, null, true); events = Object.keys(x.events); } catch (e) { /* has problems */ } return { cmd: a.cmd, taken: a.taken, name: a.name, about: a.about, ok: a.ok, help, events, page: a.page, skill: a.skill, guide: a.guide }; });
  }
  async function userAppCmd(cmd, argv, who, ctx, h) {
    const ws = M.wsFor(ctx);
    const St = store(ws);
    let app;
    try { app = St.get(cmd); } catch (e) { return { out: `${e.message}\n\nFix it, then pyl apps check ${cmd}.`, code: 1 }; }
    if (notTheirs(ctx, app)) return notTheirs(ctx, app);
    const [fn, ...rest] = argv;
    if (!fn || /^(help|--help|-h)$/.test(fn)) return { out: helpOf(app), code: 0 };
    const f = app.functions[fn];
    if (!f) return { out: `${app.name} has no function “${fn}”.\n\n${helpOf(app)}`, code: 64 };
    if (rest[0] === 'help' && rest.length === 1 || rest.some((x) => /^(--help|-h)$/.test(x))) return { out: helpOf(app, fn), code: 0 };
    let args;
    try { args = argsOf(f, rest, readFrom(ctx)); } catch (e) { return { out: `${e.message}\n\n${helpOf(app, fn)}`, code: 64 }; }
    try {
      if (ctx.task) try { St.worked(cmd, [], ctx.task); } catch (e) { /* not recorded */ }
      const v = await runner.call(ws, cmd, fn, args, { by: { name: M.me(), agent: who, task: ctx.task || '' }, me: M.me(), from: 'pyl', task: ctx.task || '' });
      return { out: shown(v), code: 0 };
    } catch (e) { return { out: e.message, code: 1 }; }
  }

  const DESIGN_GUIDE = `How an app follows Pylon's look (docs/DESIGN-SYSTEM.md has all of it).

Pylon puts its design system first in every app's page: /_pylon/page.css. It has the tokens and the
ui- components. When the person changes Pylon's look (its Design page), the app changes with it, as
long as it uses them. Add <script src="/_pylon/ui.js"></script> for menus, dialogs and toasts.

Tokens (CSS variables):
  color   --bg --bg-soft --bg-raised --text --text-dim --text-faint --line --line-strong --hover
          --pressed --selected --solid --on-solid --accent --accent-soft --accent-text --ok --warn
          --bad --agent (only for "an agent is working") and data colors --c-gray … --c-pink
  type    --t-xs --t-sm --t-base --t-md --t-lg --t-xl; --font, --mono. Weights 400, 500, 600.
  space   --s-1 (4px) … --s-12 (48px); control heights --h-sm 24px, --h-md 28px, --h-lg 32px
  shape   --r-sm --r-md --r-lg --r-xl --r-full; shadows --e-0 … --e-3
  motion  --d-fade (what appears fades in) --d-move (what changes place, at most); --ease. Hover at once
Dark mode comes by itself (prefers-color-scheme): use tokens, not colors, and it just works.

Components (classes):
  ui-button [primary | quiet | danger | sm | lg], ui-icon-button (with aria-label)
  ui-field, ui-search (svg + input), ui-label, ui-seg (buttons, .on), ui-switch, ui-check
  ui-page-head (h1, ui-spacer, buttons), ui-section + ui-section-head, ui-card [open], ui-rows
  ui-row, ui-table, ui-tabs, ui-badge [ok | warn | bad | accent], ui-dot, ui-kbd
  ui-empty (svg, h2, p, one button), ui-spinner, ui-progress, ui-skeleton
With ui.js: ui.menu(button, items), ui.popover(button, node), ui.dialog({ title, text, actions }),
ui.confirm(title, text, 'Delete'), ui.toast('Saved', { action: 'Undo', run }).

Rules: one primary button per view. Sentence case. Short words on buttons ("Add note", not "OK").
An empty list says what's missing and what to do. Hover changes color only. No gradients or glows.
pyl apps check <cmd> points at colors and sizes written by hand; pyl apps shot <cmd> shows the page.`;

  // Colors, sizes and corners written by hand in an app's page, where Pylon's tokens would follow
  // the look people choose (Design page). Warnings, not errors: the app works either way.
  function designWarnings(dir) {
    const out = [];
    const walk = (d, rel) => { let n = []; try { n = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } for (const x of n) { if (x.name.startsWith('.') || x.name === 'node_modules') continue; const r = rel ? rel + '/' + x.name : x.name; if (x.isDirectory()) walk(path.join(d, x.name), r); else if (/\.(css|html)$/i.test(x.name)) check(path.join(d, x.name), r); } };
    const check = (f, rel) => {
      let text = '';
      try { text = fs.readFileSync(f, 'utf8'); } catch (e) { return; }
      if (/\.html$/i.test(f)) text = (text.match(/<style[\s\S]*?<\/style>|style="[^"]*"/gi) || []).join('\n');
      const lines = text.split('\n');
      lines.forEach((l, i) => {
        if (/^\s*(\/\*|\*)/.test(l) || /--[a-z0-9-]+\s*:/.test(l)) return;
        const at = `page/${rel}:${i + 1}`;
        const col = l.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/i);
        if (col && !/svg|url\(/i.test(l)) out.push(`${at}: the color ${col[0]}; use a token (--text, --text-dim, --line, --bg-soft, --accent, --bad…)`);
        if (/font-size\s*:\s*\d/.test(l) || /\bfont\s*:[^;]*\d+px/.test(l)) out.push(`${at}: a font size in px; use --t-sm, --t-base, --t-md or --t-lg`);
        if (/border-radius\s*:\s*\d+px/.test(l)) out.push(`${at}: a radius in px; use --r-sm, --r-md, --r-lg or --r-xl`);
        if (/box-shadow\s*:\s*\d/.test(l)) out.push(`${at}: a shadow by hand; use --e-1, --e-2 or --e-3`);
      });
    };
    walk(path.join(dir, 'page'), '');
    return out.slice(0, 30);
  }

  async function appsCmd(argv, who, ctx, h) {
    const [sub, cmd, ...rest] = argv;
    const ws = M.wsFor(ctx);
    const St = store(ws);
    const flag = (k) => { const i = rest.indexOf('--' + k); return i >= 0 ? rest[i + 1] || '' : ''; };
    if (!sub || sub === 'list' || sub === 'ls') {
      const l = St.list();
      if (!l.length) return { out: `No apps here yet. pyl apps new <cmd> makes one (folder: ${St.dir}).`, code: 0 };
      return { out: l.map((a) => `  ${a.cmd.padEnd(16)} ${a.name}${a.about ? ' — ' + a.about : ''}${a.ok && !a.taken ? '' : `\n${' '.repeat(19)}${a.ok ? 'Its commands can’t be reached' : 'Has problems'}: pyl apps check ${a.cmd}`}`).join('\n') + `\n\nFolder: ${St.dir}`, code: 0 };
    }
    // What was asked on its page before that went as a message to its agent, with the replies.
    if (sub === 'changes') {
      if (!cmd) return { out: 'pyl apps changes <cmd> [<n>]', code: 64 };
      const all = M.bundle(M.wsFor(ctx)).appAsks.ofApp(cmd).filter((x) => !rest[0] || String(x.n) === String(rest[0]).replace(/^#/, ''));
      if (!all.length) return { out: rest[0] ? `No change ${rest[0]} on ${cmd}.` : `No changes asked on ${cmd}.`, code: rest[0] ? 64 : 0 };
      return { out: all.slice(-20).map((x) => `#${x.n} [${x.state}] ${x.on}\n    ${x.extra}\n` + x.msgs.map((m) => `    ${m.note ? '·' : m.by + ':'} ${String(m.text).replace(/\n/g, '\n      ')}`).join('\n')).join('\n'), code: 0 };
    }
    if (sub === 'guide' && cmd === 'design') return { out: DESIGN_GUIDE, code: 0 };
    if (sub === 'guide') { try { return { out: fs.readFileSync(path.join(M.ROOT, 'docs', 'APPS.md'), 'utf8'), code: 0 }; } catch (e) { return { out: 'The guide is missing.', code: 1 }; } }
    if (sub === 'new') {
      if (!cmd) return { out: 'pyl apps new <cmd> [--name "…"] [--about "…"]', code: 64 };
      const dir = St.create(cmd, flag('name'), flag('about'));
      if (ctx.task && ws === M.wsNow()) openApp(cmd, { quiet: true, task: ctx.task, claim: true });
      M.pushState();
      return { out: `Made ${dir}\n  app.json, page/index.html, functions.js: a small app that works as it is. Change it into yours, then pyl apps check ${cmd}.`, code: 0 };
    }
    if (!cmd) return { out: AREA, code: 64 };
    if (!St.exists(cmd)) return { out: `No app “${cmd}”. pyl apps lists them.`, code: 64 };
    if (['files', 'shot', 'screenshot', 'play'].includes(sub)) { let no = null; try { no = notTheirs(ctx, St.get(cmd)); } catch (e) { /* its problems, below */ } if (no) return no; }
    // Direct editing of its data: the files its functions keep in data/, with any tool. Its open
    // pages show the change.
    if (sub === 'files') {
      let app;
      try { app = St.get(cmd); } catch (e) { return { out: `${e.message}\n\nFix it, then pyl apps check ${cmd}.`, code: 1 }; }
      if (ctx.task) try { St.worked(cmd, [], ctx.task); } catch (e) { /* not recorded */ }
      const dir = path.join(St.folder(cmd), 'data');
      const list = [];
      const walk = (d, rel) => { let n = []; try { n = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } for (const x of n) { if (x.name.startsWith('.')) continue; const r = rel ? rel + '/' + x.name : x.name; if (x.isDirectory()) walk(path.join(d, x.name), r); else if (list.length < 60) list.push(`  data/${r}  (${fs.statSync(path.join(d, x.name)).size} bytes)`); } };
      walk(dir, '');
      const fmt = AD.formatOf(app.data);
      return { out: `${dir}\n${list.join('\n') || '  (empty)'}\n\n` + (fmt
        ? `What each file holds:\n${fmt}\n\nEdit them with any tool; ${app.name}'s open pages show the change. Pylon checks each edit against these shapes and tells you what's wrong. Then check it looks right: pyl apps shot ${cmd}.`
        : `These are ${app.name}'s own files: its functions (${St.folder(cmd)}/functions.js) read and write them, so read that file first to see their format, and keep to it. Edit them with any tool; ${app.name}'s open pages show the change. Then check it looks right: pyl apps shot ${cmd}.`), code: 0 };
    }
    if (sub === 'check') {
      const p = St.problems(cmd);
      const w = designWarnings(St.folder(cmd));
      if (w.length && !p.length) return { out: `${cmd} works. To follow Pylon's look (pyl apps guide design), ${w.length} thing${w.length === 1 ? '' : 's'} to change:\n- ${w.join('\n- ')}`, code: 0 };
      return p.length ? { out: `${cmd} has ${p.length} problem${p.length === 1 ? '' : 's'}:\n- ${p.join('\n- ')}`, code: 1 } : (() => { const a = St.get(cmd), n = Object.keys(a.functions).length; return { out: `${cmd} looks right: app.json, ${a.page ? 'page/index.html' : 'no page (a tool: pyl only)'}${n ? ` and functions.js (${n} function${n === 1 ? '' : 's'})` : ', no functions (a page alone)'}.`, code: 0 }; })();
    }
    // A tool has no page to open, picture or play.
    if (['open', 'shot', 'screenshot', 'play'].includes(sub)) { try { if (!St.get(cmd).page) return { out: `${cmd} has no page: it's a tool, used through pyl ${cmd} (pyl ${cmd} help).`, code: 1 }; } catch (e) { /* its problems, below */ } }
    if (sub === 'open') { if (ws !== M.wsNow()) return { out: `The user is in another workspace, so ${cmd} wasn’t opened. They find it in ${M.wsName(ws)}, under Apps. To see it yourself: pyl apps shot ${cmd}, pyl apps play ${cmd}.`, code: 1 }; if (ctx.task) M.openThing('app', cmd, ctx); else openApp(cmd, { claim: true }); return { out: `${cmd} is open${ctx.task ? ' beside the conversation' : ''}.`, code: 0 }; }
    if (sub === 'shot' || sub === 'screenshot') {
      const width = Math.max(320, Math.min(2400, Number(flag('width')) || 480));
      const { files, note } = await shot(ws, cmd, width, ctx);
      return { out: `${files.join('\n')}\n\nIts page at ${width}px wide${files.length > 1 ? ', a screen at a time' : ''}. Look at ${files.length > 1 ? 'them' : 'it'} with your Read tool.${note ? `\n\n${note.replace('before it loaded this page', 'before it took this')}` : ''}`, code: 0 };
    }
    if (sub === 'play') {
      const width = Math.max(320, Math.min(1920, Number(flag('width')) || 960)), height = Math.max(320, Math.min(1200, Number(flag('height')) || 640));
      const steps = argv.slice(2).filter((x, i, a) => !/^--/.test(x) && !/^--(width|height)$/.test(a[i - 1] || '')).join(' ');
      const r = await play(ws, cmd, steps, { width, height, fresh: argv.includes('--new') }, ctx);
      return playedOut(r, cmd, width, height);
    }
    if (sub === 'logs') {
      const l = (logs.get(`${ws}:${cmd}`) || []).slice(-Number(flag('n') || 80));
      return { out: l.length ? l.map((x) => `${new Date(x.at).toTimeString().slice(0, 8)} ${x.level === 'log' ? '' : x.level + ': '}${x.text}`).join('\n') : 'Nothing yet.', code: 0 };
    }
    if (sub === 'use') {
      const [role, id] = rest;
      const app = St.get(cmd);
      if (!role || !id) return { out: `pyl apps use ${cmd} <role> <conn>. Its roles: ${Object.keys(app.uses).join(', ') || 'none'}.`, code: 64 };
      if (!app.uses[role]) return { out: `“${role}” isn’t one of its roles: ${Object.keys(app.uses).join(', ') || 'none'}.`, code: 64 };
      const c = M.conns().find(id);
      if (!c || c.kind !== app.uses[role].kind) return { out: `No ${app.uses[role].kind} connection “${id}”. pyl list shows them.`, code: 64 };
      const local = St.local(cmd);
      St.setLocal(cmd, Object.assign({}, local, { roles: Object.assign({}, local.roles, { [role]: c.id }) }));
      return { out: `${c.name} fills “${role}” for ${app.name}.`, code: 0 };
    }
    return { out: AREA, code: 64 };
  }

  return { runner, serve, ipc, openApp, shot, playPage, isAlone: (ses) => alone.has(ses), storeOf, apart, kept, wsOfPage, rows, sidebar, onItem, onFiles, onData, checkData, appsCmd, userAppCmd, userApps, isUserApp, hostOf, hostIn, pageOf, logs: (ws, cmd) => logs.get(`${ws}:${cmd}`) || [], connFor };
}

const AREA = require('./pylon').AREA_HELP.apps;

module.exports = { setupApps };
