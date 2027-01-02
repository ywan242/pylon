'use strict';
const { BaseWindow, WebContentsView, Menu, clipboard, dialog } = require('electron');
const SHUT = require('./shut');
const TELL = require('./page-tell');
const path = require('path');
const USE = require('./usage');

const PARTITION = 'persist:browser';
// Pylon's own pages are served on browser:// (see serve-main.js); home is where an empty window starts.
const NEWTAB = 'about:blank'; // a tab an agent opens without an address
const OUT = require('./app-out');
const MK = require('./made-keys');
const PAGE_PRELOAD = path.join(__dirname, 'page-preload.js');
const POPUP_PRELOAD = path.join(__dirname, 'popup-preload.js');
const MAX_LOGS = 500, MAX_REQS = 600;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fmtArg(a) {
  if (!a) return '';
  if (a.type === 'string') return a.value;
  if (a.value !== undefined) return typeof a.value === 'object' ? JSON.stringify(a.value) : String(a.value);
  if (a.unserializableValue) return a.unserializableValue;
  return a.description || a.type;
}

function errorPage(code, desc, url) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><meta charset="utf-8"><title>Can’t open this page</title>
<style>body{margin:0;font:15px/1.6 -apple-system,system-ui,sans-serif;color:#16181D;background:#fff;display:grid;place-items:center;height:100vh}
main{max-width:520px;padding:32px}h1{font-size:24px;margin:0 0 8px}p{margin:0 0 6px;color:#4A4F57}code{font:13px ui-monospace,Menlo,monospace;word-break:break-all;color:#16181D}
button{margin-top:16px;height:36px;padding:0 16px;border:0;border-radius:18px;background:#16181D;color:#fff;font:600 13px -apple-system,system-ui}</style>
<main><h1>Can’t open this page</h1><p>${esc(desc)} (${code})</p><p><code>${esc(url)}</code></p>
<button onclick="location.href=${esc(JSON.stringify(url))}">Try again</button></main>`;
}

// Passkeys, in the page's own world before its scripts run. Electron has no dialog for passkeys
// or security keys, so without help a page that asks waits forever (an AWS sign-in sat on
// "Additional verification required"). Pylon is told (window.__pylPasskey, a JSON message).
// - Pylon passkeys (the usual way): each request waits while Pylon asks for Touch ID and
//   puts this site's passkeys from the vault into the tab's authenticator (Chromium's own, which
//   Pylon runs); then it goes through, and Pylon takes them out again ("done").
//   Quiet requests (passkey autofill) stay pending, so nothing asks for Touch ID unasked.
// - With Touch ID passkeys (the app is signed for them): let the request through; if it fails
//   or nothing answers in 90 s (a passkey kept elsewhere), end it and say why.
function passkeyScript(touchID) {
  return `(() => {
  const c = navigator.credentials;
  if (!c || !window.PublicKeyCredential || c.__pyl) return;
  Object.defineProperty(c, '__pyl', { value: true });
  const tell = (m) => { try { window.__pylPasskey(JSON.stringify(m)); } catch (e) { /* not attached */ } };
  const touchID = ${touchID ? 'true' : 'false'};
  const waits = new Map();
  let seq = 0;
  Object.defineProperty(window, '__pylPasskeyGo', { value: (n, ok) => { const w = waits.get(n); if (w) { waits.delete(n); w(!!ok); } } });
  const pending = (o) => new Promise((res, rej) => { if (o.signal) o.signal.addEventListener('abort', () => rej(o.signal.reason || new DOMException('Aborted', 'AbortError'))); });
  for (const name of ['get', 'create']) {
    const orig = c[name].bind(c);
    c[name] = function (o) {
      if (!o || !o.publicKey) return orig(o);
      const quiet = name === 'get' && o.mediation === 'conditional';
      if (!touchID) {
        if (quiet) return pending(o);
        const pk = o.publicKey, n = ++seq;
        const rpId = name === 'get' ? (pk.rpId || location.hostname) : ((pk.rp && pk.rp.id) || location.hostname);
        return new Promise((res) => { waits.set(n, res); tell({ kind: name, n, rpId, user: name === 'create' && pk.user ? String(pk.user.name || '') : '' }); })
          .then((ok) => { if (!ok) throw new DOMException('No passkey was used.', 'NotAllowedError'); return orig(o); })
          .finally(() => tell({ kind: 'done', n }));
      }
      if (quiet) return orig(o);
      const ac = new AbortController();
      if (o.signal) { if (o.signal.aborted) ac.abort(o.signal.reason); else o.signal.addEventListener('abort', () => ac.abort(o.signal.reason)); }
      const timer = setTimeout(() => ac.abort(new DOMException('No passkey answered.', 'NotAllowedError')), 90000);
      return orig(Object.assign({}, o, { signal: ac.signal })).then((r) => { clearTimeout(timer); return r; }, (e) => {
        clearTimeout(timer);
        if (!(o.signal && o.signal.aborted)) tell({ kind: name + '-failed' });
        throw e;
      });
    };
  }
  if (!touchID && PublicKeyCredential.isConditionalMediationAvailable) PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
})();`;
}

const PRINT_HELD = '(its print box, which was kept closed)';
// A page that loads leaves the keyboard where it is (Electron would hand it over at each load, an agent's too, and what someone
// was typing would go on in that page). It gets it when the user goes there: giveKeys and keysHere, tabs-main.js.
const KEYS_STAY = { focusOnNavigation: false };
class Tab {
  // `adopt`: the options Chromium made for a page's popup (window.open), whose page it already
  // holds; the tab shows that page, so the popup keeps its link to the page that opened it.
  // `partition`: the cookie store its pages use. Every tab shares one, but a second account of a
  // site (a connection of its own beside the first) keeps its own; a tab can't change stores.
  constructor(mgr, id, adopt, partition, manual) {
    this.mgr = mgr;
    this.manual = !!manual;
    this.born = Date.now();
    this.id = id;
    this.partition = partition || PARTITION;
    this.view = new WebContentsView(adopt || {
      webPreferences: { partition: this.partition, sandbox: true, contextIsolation: true, backgroundThrottling: false, preload: PAGE_PRELOAD,
        ...KEYS_STAY },
    });
    this.view.setBackgroundColor(mgr.background());
    // Pages sit in a card with rounded corners (see the window's layer).
    if (mgr.radius && typeof this.view.setBorderRadius === 'function') this.view.setBorderRadius(mgr.radius);
    const show = this.view.setVisible.bind(this.view);
    this.view.setVisible = (on) => { show(on); TELL.look(this); };
    this.wc = this.view.webContents;
    this.wcId = this.wc.id; // (known once it's closed, too)
    // A link to a new tab: Chromium itself starts its first load, and hands it the keyboard whatever KEYS_STAY says. That
    // once it goes back (tabs-main.js, where the keyboard is noted), unless it was given (toKeys).
    this.opening = !!adopt;
    if (adopt) {
      this.wc.once('did-start-navigation', () => setImmediate(() => { this.opening = false; }));
      setTimeout(() => { this.opening = false; }, 300);
    }
    mgr.made(this.wc);
    this.title = '';
    this.favicon = '';
    this.status = 0;
    this.statusText = '';
    this.error = null;
    this.logs = [];
    this.reqs = new Map();
    this.touched = 0;
    this.vaultFilled = false;
    this.agents = 0; // agents' commands at work in it now
    this.agentAt = 0;
    this.said = []; // what the page's alerts said to an agent
    this.dialog = null; // a question of the page's (confirm) waiting for its answer
    this.signing = false; // the user signs in on it: no agent reads it (private, setSigning)
    this.src = ''; // the connection whose tabs this one is among, when its address doesn't say
    this.wire();
    this.attach();
  }

  get url() {
    const u = this.wc.isDestroyed() ? '' : this.wc.getURL();
    return u === NEWTAB ? '' : u;
  }
  isNewTab() { const u = this.wc.getURL(); return !u || u === NEWTAB; }
  isInternal() { return /^browser:/.test(this.wc.getURL()); }
  history() { return this.wc.navigationHistory || this.wc; }

  // Manual mode: the user drives the tab, and nothing of Pylon's is in the page. No debugger (an
  // agent's clicks, reads and logs all go through it), no scripts added to the page (passkeys), no
  // marks drawn on it. Pylon still knows where it is, and can look from a world of its own the page
  // can't see (signed in yet?). The page loads again either way, so it starts clean.
  setManual(on) {
    on = !!on;
    if (on === !!this.manual || this.wc.isDestroyed()) return;
    this.manual = on;
    this.handed = null; // { task, at } when an agent handed it to the user (pylon.js manualOn)
    this.worlds = {}; this.fworlds = {};
    if (on) {
      try { if (this.wc.debugger.isAttached()) this.wc.debugger.detach(); } catch (e) { /* not attached */ }
      this.authenticator = null;
      if (!this.isNewTab()) this.reload();
    } else this.attach();
    this.mgr.changed(true);
  }

  // The user is signing in on this page, or in a window it opened (Google's): what they type and what the page sends
  // is theirs. Agents' tools keep off it (tools.js), and what's noted of its requests is only that they were made.
  get private() { for (let t = this, n = 0; t && n < 5; t = t.opener, n++) if (t.signing) return true; return false; }
  // left: the wait is over and they aren't in. They may sign in all the same, so it stays theirs until an agent's next
  // command finds them in, or opens another page (pylon.js webNow).
  setSigning(on, left) {
    if (on && !this.signing) this.signingAt = Date.now();
    this.signing = !!on; this.leftOff = !!left;
    if (on) { this.logs = []; for (const x of this.reqs.values()) Object.assign(x, { post: '', kept: true }); }
  }

  /* A page's own boxes (alert, confirm) stop everything on it until they're answered.
     Yours show as usual. One an agent's command brought up is the agent's: an alert is closed and
     told to it, a question waits for its answer (pyl web <conn> dialog), and after a minute
     without one it's shown to you. (Electron has no prompt(): pages that ask that way get an error.) */
  byAgent() { return !this.private && (this.agents > 0 || Date.now() - this.agentAt < 4000); }
  onDialog(info, callback) {
    const d = { type: info.dialogType || 'alert', message: String(info.messageText || '') };
    d.answer = (ok) => {
      if (d.done) return;
      d.done = true;
      clearTimeout(d.timer);
      if (d.box) d.box.abort();
      if (this.dialog === d) this.dialog = null;
      callback(!!ok, '');
    };
    d.show = () => {
      if (d.done || d.box || this.mgr.win.isDestroyed()) return;
      // On a window that's closed (hidden) nobody could answer it: asked once it's open.
      const on = this.ownWin() || this.mgr.win;
      if (SHUT.is && !this.far && on === this.mgr.win) { clearTimeout(d.timer); if (!d.held) { d.held = true; SHUT.opened().then(() => { d.held = false; d.show(); }); } return; }
      // Someone looks at it on a phone, where it's asked: here once they've gone.
      if (this.far && this.far.phone()) { clearTimeout(d.timer); d.timer = setTimeout(d.show, 2000); return; }
      d.box = new AbortController();
      let host = '';
      try { host = new URL(this.wc.getURL()).host; } catch (e) { /* none */ }
      this.there(() => dialog.showMessageBox(on, { message: d.message || ' ', detail: host ? `From ${host}` : '', buttons: d.type === 'confirm' ? ['OK', 'Cancel'] : ['OK'], defaultId: 0, cancelId: d.type === 'confirm' ? 1 : 0, signal: d.box.signal }))
        .then((r) => { d.box = null; d.answer(r.response === 0); }, () => {});
    };
    this.dialog = d;
    // Brought up from a phone: answered there (phone-page.js), or after a minute here.
    if (Date.now() - (this.phoneAt || 0) < 4000) { d.timer = setTimeout(d.show, 60000); return; }
    if (!this.byAgent()) { d.show(); return; }
    if (d.type === 'alert') { this.said.push(d.message.slice(0, 500)); if (this.said.length > 20) this.said.shift(); d.answer(true); return; }
    d.timer = setTimeout(d.show, 60000);
    if (this.onAsk) this.onAsk(d);
  }
  // The print box, which stops the page too: kept closed while an agent works in it (also on the
  // page a click of its goes to), and told to it. Yours opens as usual.
  async holdPrint(on) {
    if (this.manual || this.wc.isDestroyed()) return;
    const code = (ms) => `(() => {
      const until = Date.now() + ${ms};
      if (window.__pylPrint) { window.__pylPrint.until = until; return; }
      const real = window.print, o = { until };
      Object.defineProperty(window, '__pylPrint', { value: o });
      window.print = function print() { if (Date.now() < o.until) { try { window.__pylPasskey('{"kind":"print"}'); } catch (e) { /* not attached */ } return; } return real.call(window); };
    })();`;
    if (on) {
      this.cdp('Page.addScriptToEvaluateOnNewDocument', { source: code(8000) }).then((r) => { this.printHold = r.identifier; }).catch(() => {});
      this.cdp('Runtime.evaluate', { expression: code(60000) }).catch(() => {});
      // Its frames, each in a window of its own (another site's runs apart): told when one asks.
      for (const f of this.framesIn()) {
        f.executeJavaScript(`(() => {
          const real = window.__pylReal || window.print, o = window.__pylHold = { until: Date.now() + 60000 };
          if (!window.__pylReal) Object.defineProperty(window, '__pylReal', { value: real });
          return new Promise((res) => {
            o.end = res; setTimeout(res, 60000);
            window.print = function print() { if (window.__pylHold && Date.now() < window.__pylHold.until) { res('print'); return; } return real.call(window); };
          });
        })()`).then((x) => { if (x === 'print') this.said.push(PRINT_HELD); }, () => {});
      }
    } else {
      if (this.printHold) this.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.printHold }).catch(() => {});
      this.printHold = '';
      this.cdp('Runtime.evaluate', { expression: 'window.__pylPrint && (window.__pylPrint.until = Date.now() + 2000)' }).catch(() => {});
      for (const f of this.framesIn()) f.executeJavaScript("{ const o = window.__pylHold; if (o) { o.until = Date.now() + 2000; o.end(''); } } 0").catch(() => {});
    }
  }
  framesIn() { try { const m = this.wc.mainFrame; return m.framesInSubtree.filter((f) => f !== m && !f.isDestroyed()).slice(0, 40); } catch (e) { return []; } }
  // The Mac's file picker, kept from opening while an agent clicks: what asked for it instead.
  async catchChooser(session) {
    let got = null, wake = () => {};
    const on = (e, method, p, s) => { if (method === 'Page.fileChooserOpened') { got = { backendNodeId: p.backendNodeId, mode: p.mode, session: s || undefined }; wake(got); } };
    const dbg = this.wc.debugger;
    dbg.on('message', on);
    const set = (enabled) => this.cdp('Page.setInterceptFileChooserDialog', { enabled }, session);
    try { if (session) await this.cdp('Page.enable', {}, session); await set(true); } catch (e) { dbg.off('message', on); throw e; }
    return {
      wait: (ms) => (got ? Promise.resolve(got) : new Promise((r) => { wake = r; setTimeout(() => r(got), ms); })),
      end: async () => { if (!this.wc.isDestroyed()) { dbg.off('message', on); await set(false).catch(() => {}); } return got; },
    };
  }

  attach() {
    const d = this.wc.debugger;
    if (this.manual || this.wc.isDestroyed() || d.isAttached()) return;
    try { d.attach('1.3'); } catch (e) { return; }
    for (const m of ['Runtime.enable', 'Log.enable', 'Page.enable']) d.sendCommand(m).catch(() => {});
    d.sendCommand('Network.enable', { maxTotalBufferSize: 50e6, maxResourceBufferSize: 10e6 }).catch(() => {});
    d.sendCommand('Runtime.addBinding', { name: '__pylPasskey' }).catch(() => {});
    // Frames from other sites run apart from the page (Shopify's admin shows each settings page in
    // one): the debugger hands each its own session, so the page tools can read and act in them.
    this.kids = new Map();
    d.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }).catch(() => {});
    d.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: passkeyScript(this.mgr.touchID) }).catch(() => {});
    // Pylon passkeys: Chromium's authenticator for this tab, empty until a request is approved.
    if (!this.mgr.touchID) {
      this.authenticator = d.sendCommand('WebAuthn.enable', { enableUI: false })
        .then(() => d.sendCommand('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }))
        .then((r) => r.authenticatorId).catch(() => '');
    }
  }

  // For its first page, which the script added above misses (page-preload.js).
  passkeyHelp() { return this.manual || this.isInternal() ? '' : passkeyScript(this.mgr.touchID); }

  cdp(method, params, session) {
    if (this.manual) return Promise.reject(Object.assign(new Error('The user is driving this tab (manual mode).'), { manual: true }));
    if (this.wake) return this.waitLoad(20000).then(() => this.cdp(method, params, session)); // (a page never loaded doesn't answer)
    this.attach();
    return session ? this.wc.debugger.sendCommand(method, params || {}, session) : this.wc.debugger.sendCommand(method, params || {});
  }

  // A frame from another site came or went (its session is its own; nested ones attach to it).
  onKid(method, p, parent) {
    this.kids = this.kids || new Map();
    if (method === 'Target.attachedToTarget' && p.targetInfo && p.targetInfo.type === 'iframe') {
      this.kids.set(p.sessionId, { frameId: p.targetInfo.targetId, parent: parent || '' });
      this.wc.debugger.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, p.sessionId).catch(() => {});
    } else if (method === 'Target.detachedFromTarget') this.kids.delete(p.sessionId);
  }

  // The frames of the page whose content its own scripts can't reach (another site's), in page
  // order: [{ frameId, session (the debugger session it runs in), owner (the frame holding it),
  // ownerSession, no (a number of its own, for its refs) }].
  // ms: how long each site's part may take to answer; one that doesn't is marked hung; when it's the page itself, this fails.
  async frames(ms) {
    if (this.manual) return [];
    this.attach();
    this.frameNos = this.frameNos || new Map();
    const kids = [...(this.kids || new Map())];
    const out = [];
    const walk = async (session, depth) => {
      let tree;
      try {
        const asked = this.cdp('Page.getFrameTree', {}, session);
        let timer;
        const r = await (ms ? Promise.race([asked, new Promise((ok) => { timer = setTimeout(ok, ms, null); })]).finally(() => clearTimeout(timer)) : asked);
        if (!r) {
          if (!session) throw new Error('The page is busy.');
          for (const f of out) if (f.session === session) f.hung = true;
          return;
        }
        tree = r.frameTree;
      } catch (e) { if (ms && !session) throw e; return; }
      const seen = new Set();
      const visit = async (node) => {
        for (const ch of node.childFrames || []) {
          const id = ch.frame.id;
          seen.add(id);
          const kid = kids.find(([, k]) => k.frameId === id);
          const f = { frameId: id, session: kid ? kid[0] : session, owner: node.frame.id, ownerSession: session, url: ch.frame.url || '' };
          out.push(f);
          if (kid) { if (depth < 4) await walk(kid[0], depth + 1); } else await visit(ch);
        }
      };
      await visit(tree);
      // A frame from another site may be left out of its parent's tree: its session says where it is.
      for (const [sid, k] of kids) {
        if (k.parent !== (session || '') || seen.has(k.frameId)) continue;
        out.push({ frameId: k.frameId, session: sid, owner: tree.frame.id, ownerSession: session, url: '' });
        if (depth < 4) await walk(sid, depth + 1);
      }
    };
    await walk(undefined, 0);
    for (const f of out) {
      if (!this.frameNos.has(f.frameId)) this.frameNos.set(f.frameId, this.frameNos.size + 1);
      f.no = this.frameNos.get(f.frameId);
    }
    return out;
  }

  // Code in an isolated world of one frame (see evalIsolated).
  async evalFrame(f, code, name) {
    const key = f.frameId + '|' + (name || 'pylon');
    this.fworlds = this.fworlds || {};
    for (let attempt = 0; ; attempt++) {
      if (!this.fworlds[key]) this.fworlds[key] = (await this.cdp('Page.createIsolatedWorld', { frameId: f.frameId, worldName: name || 'pylon' }, f.session)).executionContextId;
      let r;
      try { r = await this.cdp('Runtime.evaluate', { expression: code, contextId: this.fworlds[key], awaitPromise: true, returnByValue: true, userGesture: true }, f.session); }
      catch (e) { delete this.fworlds[key]; if (attempt < 1) continue; throw e; }
      if (r.exceptionDetails) { const ex = r.exceptionDetails.exception; throw new Error((ex && ex.description) || r.exceptionDetails.text || 'The frame threw an error.'); }
      return r.result ? r.result.value : undefined;
    }
  }

  // Tells the frame's owner element (the iframe, in the world named) which frame it is, so the
  // page tools reading the owner know where to look: el.__pylFrame = f.no.
  async markOwner(f, name) {
    const { backendNodeId } = await this.cdp('DOM.getFrameOwner', { frameId: f.frameId }, f.ownerSession);
    const main = !f.ownerSession && (await this.cdp('Page.getFrameTree')).frameTree.frame.id === f.owner;
    let ctx;
    if (main) { await this.evalIsolated('1', name); ctx = this.worlds[name]; }
    else { const of = { frameId: f.owner, session: f.ownerSession }; await this.evalFrame(of, '1', name); ctx = this.fworlds[f.owner + '|' + name]; }
    const { object } = await this.cdp('DOM.resolveNode', { backendNodeId, executionContextId: ctx }, f.ownerSession);
    await this.cdp('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function (n) { this.__pylFrame = n; }', arguments: [{ value: f.no }] }, f.ownerSession);
    this.cdp('Runtime.releaseObject', { objectId: object.objectId }, f.ownerSession).catch(() => {});
  }

  // Run code in an isolated world of the page (its own globals; the page can't see or change them).
  // Through the DevTools protocol, which runs it now; Electron's own executeJavaScript waits until
  // every frame has loaded, and some pages (Gmail) take long or never finish.
  async evalIsolated(code, name) {
    const key = name || 'pylon';
    // Manual: Electron's own isolated world, no debugger. (It waits for the page to load.)
    if (this.manual) {
      let n = 0;
      for (const ch of key) n = (n * 31 + ch.charCodeAt(0)) % 500;
      return this.wc.executeJavaScriptInIsolatedWorld(1100 + n, [{ code }], true);
    }
    this.worlds = this.worlds || {};
    for (let attempt = 0; ; attempt++) {
      if (!this.worlds[key]) {
        const { frameTree } = await this.cdp('Page.getFrameTree');
        const { executionContextId } = await this.cdp('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: key });
        this.worlds[key] = executionContextId;
      }
      let r;
      try {
        r = await this.cdp('Runtime.evaluate', { expression: code, contextId: this.worlds[key], awaitPromise: true, returnByValue: true, userGesture: true });
      } catch (e) {
        delete this.worlds[key]; // the document changed under it
        if (attempt < 1) continue;
        throw e;
      }
      if (r.exceptionDetails) {
        const ex = r.exceptionDetails.exception;
        throw new Error((ex && ex.description) || r.exceptionDetails.text || 'The page threw an error.');
      }
      return r.result ? r.result.value : undefined;
    }
  }

  wire() {
    const wc = this.wc;
    const changed = () => this.mgr.changed();
    wc.on('page-title-updated', (e, t) => { this.title = t; this.titled = true; changed(); });
    wc.on('page-favicon-updated', (e, f) => {
      this.favicon = (f && f[0]) || '';
      if (OUT.closed(wc) && /^https?:/i.test(this.favicon)) this.favicon = ''; // (the window would fetch it: app-out.js)
      this.mgr.onFavicon(wc.getURL(), this.favicon);
      changed();
    });
    wc.on('did-start-loading', changed);
    wc.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) TELL.loading(this); });
    // A page with no title of its own doesn't keep the one before's.
    wc.on('dom-ready', () => { this.domReady = Date.now(); TELL.look(this); if (!this.titled && !this.error && this.title) { this.title = ''; changed(); } });
    wc.removeAllListeners('-run-dialog');
    wc.on('-run-dialog', (info, callback) => this.onDialog(info, callback));
    wc.removeAllListeners('-cancel-dialogs'); // the page that asked has gone
    wc.on('-cancel-dialogs', () => { if (this.dialog) this.dialog.answer(false); });
    wc.on('will-prevent-unload', (e) => this.onStay(e));
    wc.on('did-stop-loading', () => { changed(); this.mgr.onLoaded(this); });
    wc.on('did-start-navigation', (e, url, inPlace, mainFrame) => {
      const main = e && typeof e.isMainFrame === 'boolean' ? e.isMainFrame : mainFrame;
      const same = e && typeof e.isSameDocument === 'boolean' ? e.isSameDocument : inPlace;
      if (main && !same) { this.drawn = false; this.reqs.clear(); this.error = null; this.favicon = ''; this.vaultFilled = false; this.domReady = 0; }
    });
    wc.on('did-navigate', (e, url, code, text) => {
      this.worlds = {}; this.fworlds = {};
      if (!this.guided) this.guideTyped = null; // (only now: the call that brought this page may carry what was typed)
      this.status = code; this.statusText = text || ''; this.titled = false;
      this.view.setBackgroundColor(this.mgr.background(url));
      this.mgr.onVisit(url);
      this.mgr.changed(true);
    });
    wc.on('page-title-updated', (e, t) => this.mgr.onVisit(wc.getURL(), t));
    // What goes wrong in one of Pylon's own pages counts in its usage report (only where: usage.js).
    wc.on('console-message', (e, level, text, line, src) => { if (level >= 3 && /^browser:/.test(String(src))) USE.inPage(src, line, text); });
    wc.on('did-navigate-in-page', () => { this.mgr.changed(true); this.mgr.onLoaded(this); });
    wc.on('did-fail-load', (e, code, desc, url, isMain) => {
      if (!isMain || code === -3) return; // -3: aborted, e.g. a redirect or a download
      this.error = { code, desc, url };
      this.title = 'Can’t open this page';
      wc.executeJavaScript(`document.open();document.write(${JSON.stringify(errorPage(code, desc, url))});document.close();`).catch(() => {});
      changed();
    });
    // A page that crashed opens again by itself, once; if it goes on crashing, it says so.
    wc.on('render-process-gone', (e, d) => {
      const url = this.url;
      if (d.reason === 'clean-exit') return;
      console.error(`Page crashed (${d.reason}):`, String(url).split(/[?#]/)[0]);
      const again = Date.now() - (this.crashedAt || 0) < 60000;
      this.crashedAt = Date.now();
      setTimeout(() => {
        if (wc.isDestroyed() || this.mgr.get(this.id) !== this) return;
        const back = this.mgr.onBack(this);
        if (back) wc.once('did-navigate', () => back());
        if (!again) { wc.loadURL(url).catch(() => {}); return; }
        wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(errorPage(d.reason, 'The page keeps crashing', url))).catch(() => {});
      }, 300);
      this.error = { code: d.reason, desc: 'The page crashed', url };
      changed();
    });
    // A page's new window opens as a tab, still linked to its opener (window.opener): a sign-in
    // popup ("Continue with Google") hands its result back that way, then closes itself.
    wc.on('will-navigate', (e) => {
      if (e.defaultPrevented || !(this.ofApp || /^app:/i.test(wc.getURL())) || !this.mgr.elsewhere(this, e.url)) return;
      e.preventDefault();
      if (!OUT.may(wc, e.url, e.initiator)) return;
      this.beside(e.url);
      if (/^(about:blank)?$/.test(wc.getURL())) setImmediate(() => this.mgr.close(this.id)); // (an empty window it had opened for it)
    });
    wc.setWindowOpenHandler(({ disposition, url }) => (!OUT.may(wc, url) ? { action: 'deny' } : this.mgr.elsewhere(this, url) ? (this.beside(url, disposition !== 'background-tab'), { action: 'deny' }) : {
      action: 'allow',
      outlivesOpener: true,
      overrideBrowserWindowOptions: { webPreferences: { ...KEYS_STAY, preload: POPUP_PRELOAD } },
      createWindow: (options) => { const t = this.mgr.open(null, { adopt: options, activate: disposition !== 'background-tab', after: this, opener: this }); OUT.opened(wc, t.wc); return t.wc; },
    }));
    // The page closed itself (window.close), or its opener did.
    wc.once('destroyed', () => { if (!this.mgr.win.isDestroyed() && this.mgr.get(this.id) === this) this.mgr.along(this, () => this.mgr.close(this.id, this.opener && this.mgr.get(this.opener.id) ? this.opener.id : undefined)); });
    wc.on('context-menu', (e, p) => this.menu(p));
    wc.debugger.on('message', (e, method, params, session) => {
      if (method === 'Target.attachedToTarget' || method === 'Target.detachedFromTarget') this.onKid(method, params, session);
      if (!session) this.onCdp(method, params);
    });
  }

  // Used on another device (site-far.js): what it opens or asks shows there.
  // The window of its own it's in (Open in new window), if it is.
  ownWin() { return this.away ? BaseWindow.getAllWindows().find((w) => w !== this.mgr.win && w.contentView.children.includes(this.view)) || null : null; }
  there(fn) { return this.far ? this.far(fn) : fn(); }
  menu(p) {
    const wc = this.wc, h = this.history();
    const sep = { type: 'separator' };
    const items = [];
    if (p.linkURL) {
      items.push({ label: 'Open link in new tab', click: () => this.mgr.open(p.linkURL, { activate: false, after: this, opener: this }) });
      items.push({ label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) }, sep);
    }
    if (p.hasImageContents && p.srcURL) items.push({ label: 'Copy image address', click: () => clipboard.writeText(p.srcURL) }, sep);
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, sep);
    else if (p.selectionText) items.push({ role: 'copy' }, sep);
    items.push(
      { label: 'Back', enabled: h.canGoBack(), click: () => this.step(-1) },
      { label: 'Forward', enabled: h.canGoForward(), click: () => this.step(1) },
      { label: 'Reload', click: () => this.reload() },
    );
    if (!this.far) items.push(sep, { label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) }); // (its tools open here)
    this.there(() => Menu.buildFromTemplate(items).popup());
  }

  log(level, text) {
    if (this.private) return;
    this.logs.push({ level, text: String(text || '').slice(0, 4000), time: Date.now() });
    if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS);
  }

  onCdp(method, p) {
    if (method === 'Page.frameNavigated') { if (p.frame && !p.frame.parentId) this.mainFrame = p.frame.id; }
    else if (method === 'Page.frameRequestedNavigation') { if (!this.mainFrame || p.frameId === this.mainFrame) this.going = { url: p.url, at: Date.now() }; }
    else if (method === 'Runtime.bindingCalled') {
      if (p.name === '__pylPasskey') {
        let m;
        try { m = JSON.parse(p.payload); } catch (e) { m = { kind: String(p.payload || 'get') }; }
        if (m.kind === 'print') { this.said.push(PRINT_HELD); return; }
        m.context = p.executionContextId;
        this.mgr.onPasskey(this, m);
      }
    } else if (method === 'Runtime.consoleAPICalled') {
      const level = p.type === 'warning' ? 'warn' : p.type;
      const where = p.stackTrace && p.stackTrace.callFrames && p.stackTrace.callFrames[0];
      this.log(level, p.args.map(fmtArg).join(' ') + (where && where.url ? `  (${where.url}:${where.lineNumber + 1})` : ''));
    } else if (method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails || {};
      this.log('error', ((d.exception && d.exception.description) || d.text || 'Uncaught error') + (d.url ? `  (${d.url}:${(d.lineNumber || 0) + 1})` : ''));
    } else if (method === 'Log.entryAdded') {
      const en = p.entry || {};
      this.log(en.level === 'warning' ? 'warn' : en.level, (en.text || '') + (en.url ? `  (${en.url})` : ''));
    } else if (method === 'Network.requestWillBeSent') {
      const r = p.request || {}, kept = this.private || (this.guided && 'guide'), typed = MK.typedNow(this, r); // (the user's part: pyl web … guide)
      const prev = this.reqs.get(p.requestId);
      this.reqs.set(p.requestId, Object.assign(prev || {}, {
        id: p.requestId, method: r.method, from: prev && !kept ? prev.from || prev.url : '', how: prev ? prev.how || prev.method : '', url: kept ? String(r.url).split(/[?#]/)[0] : MK.hideTyped(this, String(r.url), true, typed || []), kept, typed, type: p.type || '', time: Date.now(),
        post: r.postData && !kept ? MK.hideTyped(this, r.postData, true, typed || []).slice(0, 20000) : '', status: 0, mime: '', size: 0, done: false, failed: '',
        headers: r.headers || {}, // the ones the page set (pyl web fetch --like copies them; cookies are the browser's)
      }));
      if (this.reqs.size > MAX_REQS) this.reqs.delete(this.reqs.keys().next().value);
    } else if (method === 'Network.responseReceived') {
      const x = this.reqs.get(p.requestId);
      if (x) { x.status = p.response.status; x.mime = p.response.mimeType || ''; x.type = p.type || x.type; }
    } else if (method === 'Network.loadingFinished') {
      const x = this.reqs.get(p.requestId);
      if (x) { x.done = true; x.size = p.encodedDataLength || 0; }
    } else if (method === 'Network.loadingFailed') {
      const x = this.reqs.get(p.requestId);
      if (x) { x.done = true; x.failed = p.errorText || 'failed'; }
    }
  }

  // The page asks to stay ("changes may not be saved"). Without an answer Chromium stays, and the
  // link you clicked just seems dead: you're asked, and Leave goes where you were going.
  onStay(e) {
    if (this.leaveOk) { e.preventDefault(); return; }
    this.stayed = true;
    if (SHUT.is && !this.far && !this.ownWin()) return; // (nobody to ask: it stays)
    if (this.byAgent() || this.staying || this.mgr.win.isDestroyed() || !(this.far || this.mgr.onScreen(this))) return;
    this.staying = true;
    const to = this.going && Date.now() - this.going.at < 3000 ? this.going : null;
    // (From a phone: a tap on a link means it.)
    (this.far && this.far.phone() ? Promise.resolve({ response: 0 }) : this.there(() => dialog.showMessageBox(this.ownWin() || this.mgr.win, { message: 'Leave this page?', detail: 'What you changed on it may not be saved.', buttons: ['Leave', 'Stay'], defaultId: 0, cancelId: 1 }))).then((r) => {
      this.staying = false;
      if (r.response !== 0 || this.wc.isDestroyed()) return;
      this.leaveOk = true;
      setTimeout(() => { this.leaveOk = false; }, 10000);
      if (to && to.step) this.step(to.step); else if (to && to.url && to.url !== this.wc.getURL()) this.wc.loadURL(to.url).catch(() => {}); else this.wc.reload();
    }, () => { this.staying = false; });
  }

  // Only explicit tab commands replace this marker. Page redirects belong
  // to the same command, even when they load another document.
  reload(stopIfLoading = false) {
    this.navigation = {};
    if (stopIfLoading && this.wc.isLoading()) { this.wc.stop(); return false; }
    this.wc.reload();
    return true;
  }
  // In a tab of its own, next to this one.
  beside(url, activate) { return this.mgr.along(this, () => this.mgr.open(url, { activate, after: this, opener: this })); }
  // Back (-1) or forward (1). To an app's page that is another workspace's by now: in a tab of its own, as from the address bar.
  step(n) {
    const h = this.history();
    if (n < 0 ? !h.canGoBack() : !h.canGoForward()) return false;
    const to = h.getEntryAtIndex && h.getEntryAtIndex(h.getActiveIndex() + n);
    if (to && this.mgr.elsewhere(this, to.url)) { this.beside(to.url); return true; }
    this.navigation = {};
    this.going = { step: n, at: Date.now() };
    if (n < 0) h.goBack(); else h.goForward();
    return true;
  }
  // Its page loads in a moment (TabManager.loadLater), or at once when it's needed (wake). Until then it says where it's
  // going and that it's loading, as a page on its way does. asked: someone waits for it,
  // it isn't only its turn (wake(true)).
  later(url) {
    const wc = this.wc, own = { getURL: () => url, isLoading: () => true, isLoadingMainFrame: () => true };
    this.wanted = url;
    Object.assign(wc, own);
    const over = this.notLater = () => { if (!this.wake) return; this.wake = null; if (!wc.isDestroyed()) for (const k of Object.keys(own)) delete wc[k]; this.mgr.nextLater(); };
    this.wake = (turn) => { if (!turn) this.asked = true; this.go(url); };
    wc.once('did-start-navigation', over); // (sent somewhere else meanwhile)
    wc.once('destroyed', over);
  }
  async go(url) {
    this.navigation = {};
    if (this.wake) this.notLater();
    if (this.mgr.webAs && /^https?:/i.test(url)) url = this.mgr.webAs(url, this);
    this.going = { url, at: Date.now() };
    this.error = null;
    this.domReady = 0;
    this.wanted = url; // what it's going to, until the page says
    try { await this.wc.loadURL(url); } catch (e) { return e; }
    return null;
  }

  // Until the page has loaded, or until 2 s after its document was ready: frames and long polls
  // (Gmail's never finish) keep a page "loading" for good.
  waitLoad(ms) {
    if (this.wake) this.wake();
    if (!this.wc.isLoadingMainFrame()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const events = ['did-stop-loading', 'did-finish-load', 'did-fail-load', 'dom-ready', 'destroyed'];
      let grace = null;
      const done = (ok) => { clearTimeout(t); clearTimeout(grace); for (const e of events) this.wc.off(e, check); resolve(ok); };
      const check = () => {
        if (this.wc.isDestroyed() || !this.wc.isLoadingMainFrame()) return done(true);
        if (this.domReady && !grace) grace = setTimeout(() => done(true), Math.max(0, this.domReady + 2000 - Date.now()));
      };
      const t = setTimeout(() => done(false), ms || 15000);
      for (const e of events) this.wc.on(e, check);
      check();
    });
  }
}

const LATE_AT_ONCE = 3, LATE_MS = 3000; // tabs brought back: how many load at once, and how long one holds up the next
class TabManager {
  constructor({ win, onChange, onActivate, onSelect, stays, onNavigate, onVisit, onLoaded, onFavicon, onPasskey, touchID, background, inherit, radius, place, onPlaced, onClosed, onEmpty, onAway, onBack, along, partitionOf, storeOf, onSession, mayShow, onScreen, prefix, made, webAs }) {
    this.prefix = prefix || 't'; // of its tabs' ids: no two screens share one
    this.made = made || (() => {}); // a tab's page, before it loads anything
    this.webAs = webAs || null; // a device's screen: websites stay on this Mac, and this is the page shown for one
    // Whether the tab on show may change now: not from an agent's command (the user is looking).
    this.mayShow = mayShow || (() => true);
    this.onScreen = onScreen || ((t) => t.id === this.activeId); // the user sees it now
    this.partitionOf = partitionOf || (() => '');
    this.storeOf = storeOf || (() => ''); // the store of an app's page, when it isn't the one all share (apps-main.js)
    this.onSession = onSession || (() => {});
    this.place = place || (() => false);
    this.onPlaced = onPlaced || (() => {});
    this.onClosed = onClosed || (() => {});
    this.onEmpty = onEmpty || (() => {}); // the last tab closed: what to show instead
    this.along = along || ((t, fn) => fn()); // what a page does by itself: the keyboard goes along only from there
    this.onBack = onBack || (() => {}); // it's there again after a crash
    this.onAway = onAway || (() => {}); // a tab in a window of its own was picked
    this.win = win;
    this.onPasskey = onPasskey || (() => {});
    this.touchID = !!touchID; // Touch ID passkeys are on (the app is signed for them)
    this.inherit = inherit || (() => '');
    this.radius = radius || 0;
    this.onVisit = onVisit || (() => {});
    this.onLoaded = onLoaded || (() => {});
    this.onFavicon = onFavicon || (() => {});
    this.background = background || (() => '#FFFFFF');
    this.list = [];
    this.leaving = new Set(); // closed, saving what was typed in them
    this.activeId = null;
    this.n = 0;
    this.lateFrom = 0; // when the tabs brought back began to load (0: not yet)
    this.onChange = onChange;
    this.onActivate = onActivate;
    this.onSelect = onSelect || (() => {}); // another tab is about to show: (it, the one before)
    this.stays = stays || (() => false); // it stays on screen a moment longer
    this.onNavigate = onNavigate || (() => {});
    this.timer = null;
  }

  all() { return this.list; }
  get active() { return this.list.find((t) => t.id === this.activeId) || null; }
  get(id) { return this.list.find((t) => t.id === id) || null; }

  // A page goes to an address that's kept in another store than its own: an app's, or what isn't one from an app in a store
  // for those (a website there would be without its sign-ins). It opens in a tab of its own.
  elsewhere(t, url) {
    if (!t.ofApp && !/^app:/i.test(url)) return false;
    const s = this.storeOf(url);
    return s ? s !== t.partition : t.ofApp && /^(https?|browser|made|app):/i.test(url);
  }

  open(url, opts) {
    const o = opts || {};
    // A page opened from another stays among that one's tabs, and in its cookie store (a popup
    // Chromium made is already in it).
    const src = o.src || (o.opener ? this.inherit(o.opener) : '');
    // (A store for apps is for their pages only: what else is opened from one isn't kept in it.)
    const apps = o.adopt ? '' : this.storeOf(url), from = o.opener && (o.adopt || !o.opener.ofApp) ? o.opener.partition : '';
    const partition = apps || from || this.partitionOf(src) || PARTITION;
    if (!o.adopt) this.onSession(partition);
    const t = new Tab(this, this.prefix + (++this.n), o.adopt, partition, !!(o.opener && o.opener.manual)); // a popup of a manual tab is manual too
    t.ofApp = !!apps || !!(o.adopt && o.opener && o.opener.ofApp);
    t.opener = o.adopt ? o.opener : null;
    t.openedBy = o.opener ? o.opener.id : ''; // which tab it came from (a link opened from an app stays with the app)
    // Opened from a page that sits somewhere else (beside a task): it goes there too.
    const placed = !!(o.opener && this.place(t, o.opener));
    t.src = src;
    const at = o.after ? this.list.indexOf(o.after) + 1 : this.list.length;
    this.list.splice(at > 0 ? at : this.list.length, 0, t);
    this.win.contentView.addChildView(t.view);
    t.view.setVisible(false);
    if (o.later) { t.later(url); this.changed(true); return t; }
    if (!o.adopt) t.go(url || NEWTAB);
    if (placed) this.onPlaced(t);
    // (A page that isn't on screen doesn't bring what it opens on screen.)
    else if (!this.active || (o.activate !== false && this.mayShow() && !(o.opener && !this.onScreen(o.opener)))) { if (o.adopt) this.along(o.opener, () => this.select(t.id)); else this.select(t.id); }
    else this.onActivate();
    this.changed(true);
    return t;
  }

  // The tabs of the last time, a few at once: all of them together held up what the user looks at for seconds.
  loadLater() { if (this.lateFrom) return; this.lateFrom = Date.now(); this.nextLater(); }
  nextLater() {
    if (!this.lateFrom || this.lateT) return;
    this.lateT = setImmediate(() => {
      this.lateT = null;
      const now = Date.now(), busy = this.list.filter((t) => t.lateAt && now - t.lateAt < LATE_MS && !t.wc.isDestroyed() && t.wc.isLoading()).length;
      for (const t of this.list.filter((x) => x.wake).slice(0, Math.max(0, LATE_AT_ONCE - busy))) {
        t.lateAt = now;
        t.wc.once('did-stop-loading', () => this.nextLater());
        setTimeout(() => this.nextLater(), LATE_MS); // (some never stop loading)
        t.wake(true);
      }
    });
  }
  // `force`: the one on show closed, so another must take its place.
  select(id, force) {
    const t = this.get(id);
    if (!t) return null;
    if (!force && this.active && this.activeId !== id && !this.mayShow(t)) return t;
    // In a window of its own: that window shows it; this one keeps what it shows.
    if (t.away) { this.onAway(t); return t; }
    if (t.wake) t.wake();
    this.onSelect(t, this.active);
    this.activeId = id;
    for (const x of this.list) if (!x.away) x.view.setVisible(x === t || this.stays(x));
    this.onActivate();
    this.changed(true);
    return t;
  }

  // `next` is the tab to show instead, when this one was showing.
  // A page of Pylon's with something typed and not saved yet saves it before it goes.
  async leave(t) {
    if (!t.unsaved || t.wc.isDestroyed()) return;
    this.leaving.add(t);
    try { await Promise.race([t.wc.executeJavaScript('window.pylonLeave && window.pylonLeave().then(() => 1)'), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { console.error('Saving a page on its way out:', e.message); }
    t.unsaved = false;
    this.leaving.delete(t);
  }

  close(id, next) {
    const i = this.list.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [t] = this.list.splice(i, 1);
    this.onClosed(t);
    try { this.win.contentView.removeChildView(t.view); } catch (e) { /* already gone */ }
    try { if (t.wc.debugger.isAttached()) t.wc.debugger.detach(); } catch (e) { /* ignore */ }
    this.leave(t).then(() => { try { t.wc.close(); } catch (e) { /* ignore */ } });
    if (!this.list.length) { this.activeId = null; this.onEmpty(); if (!this.list.length) this.open(); return; }
    if (this.activeId === id) this.select(next && this.get(next) ? next : this.list[Math.min(i, this.list.length - 1)].id, true);
    this.changed(true);
  }

  touch(t) {
    if (!t) return;
    t.touched = Date.now();
    this.changed();
    setTimeout(() => this.changed(), 2700);
  }

  state() {
    const now = Date.now();
    return {
      active: this.activeId,
      tabs: this.list.map((t) => {
        const h = t.history();
        return {
          id: t.id,
          title: t.isNewTab() ? 'New tab' : (t.title || t.url),
          url: t.url,
          favicon: t.favicon,
          loading: t.wc.isLoading(),
          back: h.canGoBack(),
          fwd: h.canGoForward(),
          busy: now - t.touched < 2500,
          error: !!t.error,
          internal: t.isInternal() && !t.isNewTab(),
          start: t.isNewTab(),
        };
      }),
    };
  }

  changed(navigated) {
    if (navigated) this.onNavigate();
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.onChange(this.state()); }, 30);
  }
}

module.exports = { TabManager, PARTITION, NEWTAB, sleep, passkeyScript };
