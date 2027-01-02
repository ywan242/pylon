'use strict';
const { session, nativeImage, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { shotFile } = require('./shots');
const { PAGE_LIB } = require('./page-lib');
const { PARTITION, sleep } = require('./tabs');
const MK = require('./made-keys');
const { guess, valueFor, sameSite, hostOf, KINDS } = require('./vault');


class ToolError extends Error {}

const txt = (s) => [{ type: 'text', text: String(s) }];
const kb = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
const clipText = (s, max) => (s.length > max ? s.slice(0, max) + `\n… (cut at ${max} characters of ${s.length})` : s);

// Key name → [key, code, keyCode, text]
const KEYS = {
  enter: ['Enter', 'Enter', 13, '\r'], return: ['Enter', 'Enter', 13, '\r'], tab: ['Tab', 'Tab', 9, ''],
  escape: ['Escape', 'Escape', 27, ''], esc: ['Escape', 'Escape', 27, ''], backspace: ['Backspace', 'Backspace', 8, ''],
  delete: ['Delete', 'Delete', 46, ''], space: [' ', 'Space', 32, ' '],
  arrowup: ['ArrowUp', 'ArrowUp', 38, ''], up: ['ArrowUp', 'ArrowUp', 38, ''],
  arrowdown: ['ArrowDown', 'ArrowDown', 40, ''], down: ['ArrowDown', 'ArrowDown', 40, ''],
  arrowleft: ['ArrowLeft', 'ArrowLeft', 37, ''], left: ['ArrowLeft', 'ArrowLeft', 37, ''],
  arrowright: ['ArrowRight', 'ArrowRight', 39, ''], right: ['ArrowRight', 'ArrowRight', 39, ''],
  home: ['Home', 'Home', 36, ''], end: ['End', 'End', 35, ''], pageup: ['PageUp', 'PageUp', 33, ''], pagedown: ['PageDown', 'PageDown', 34, ''],
};
const MODS = { alt: 1, option: 1, ctrl: 2, control: 2, cmd: 4, command: 4, meta: 4, shift: 8 };

function makeTools({ tabs, normalize, shotsDir, vault, memory, settings, approve, offerSave, onStage, mayRead }) {
  // Values the browser has put into pages from the vault this session. They are blanked out of
  // anything a tool sends back, whichever way an agent comes across them.
  const secrets = new Set();
  // Keys a site has just made (shown once, for the user to copy) look like these: hidden too, so an
  // agent never sees one, even before it's saved (pyl web <conn> save-secret keeps it unseen).
  // Not an AWS access key ID (AKIA…): it isn't secret, and it's needed as --user.
  const redact = (s) => {
    let out = MK.hide(vault, String(s));
    for (const v of secrets) if (out.includes(v)) out = out.split(v).join('•••• (from the vault)');
    return out.replace(KEYLIKE, (m) => `${m.slice(0, Math.min(6, m.length))}•••• (a key: save it with save-secret)`);
  };
  const internal = (u) => /^browser:/i.test(String(u || ''));
  const siteMemory = (t) => {
    if (!memory) return '';
    const host = hostOf(t.url);
    // A hint for the agent: never a reason for opening a page to fail.
    let site = [];
    try { site = memory.forHost(host).site || []; } catch (e) { console.error('Memory for', host, e.message); return ''; }
    return site.length ? `\n\nThe user's memory for ${host}:\n` + site.map((m) => '- ' + m.text).join('\n') : '';
  };
  const pick = (a) => {
    if (a && a.tab_id) {
      const t = tabs.get(a.tab_id);
      if (!t) throw new ToolError(`There is no tab ${a.tab_id}. Use tabs_list to see the open tabs.`);
      return t;
    }
    return tabs.active || tabs.open();
  };
  // Input and screenshots need the page drawn: beside its task when that's on screen, else behind
  // what the user is looking at (main's onStage). Never by changing what they look at.
  const show = async (t) => { if (tabs.activeId !== t.id) await onStage(t); };

  const wrap = (call, base) => (base ? `window.__cbBase = ${base};\n` : '') + PAGE_LIB + `\n(async () => { try { return { ok: await (${call}) }; } catch (e) { return { err: String(e && e.message || e) }; } })()`;
  const answer = (r) => {
    if (!r) throw new ToolError('The page did not answer. It may still be loading.');
    if (r.err) throw new ToolError(r.err);
    return r.ok;
  };
  // A page stuck in its own script never answers: say so, rather than wait for good.
  const inTime = (p) => { let t; return Promise.race([p, new Promise((res, rej) => { t = setTimeout(() => rej(new Error('it has been busy for 30 s and doesn’t answer. Try again, or reload it.')), 30000); })]).finally(() => clearTimeout(t)); };
  const pageMain = async (t, call) => {
    let r;
    try { r = await inTime(t.evalIsolated(wrap(call), 'pylon-tools')); }
    catch (e) { throw new ToolError('The page could not run that: ' + e.message); }
    return answer(r);
  };

  // Frames from another site (Shopify's admin shows each settings page in one) run apart from the
  // page, so its own scripts can't reach in: the tools run in each such frame themselves. A frame's
  // refs start at its number × FRAME_BASE (ref_200012 is in frame 2), so a ref says where it is.
  const FRAME_BASE = 100000;
  const inFrame = async (t, f, call) => {
    let r;
    try { r = await inTime(t.evalFrame(f, wrap(call, f.no * FRAME_BASE), 'pylon-tools')); }
    catch (e) { throw new ToolError('The frame could not run that: ' + e.message); }
    return answer(r);
  };
  // The frames, each told to its owner element, so the reader can say where each one sits.
  const framesOf = async (t) => {
    let fs = [];
    try { fs = await t.frames(); } catch (e) { return []; }
    for (const f of fs) await t.markOwner(f, 'pylon-tools').catch(() => {});
    // Only frames someone can see: not a tracker's 1×1 or a hidden one.
    for (const f of fs) { const b = await inOwner(t, fs, f, `__cb.frameBox(${f.no})`).catch(() => null); f.seen = !!b && b.w >= 30 && b.h >= 30; }
    return fs.filter((f) => f.seen || fs.some((k) => k.seen && k.owner === f.frameId));
  };
  const inOwner = (t, fs, f, call) => { const up = fs.find((x) => x.frameId === f.owner); return up ? inFrame(t, up, call) : pageMain(t, call); };
  // Where the frame's content starts in the tab's viewport: its box in each frame around it, added up.
  async function frameAt(t, fs, f) {
    let x = 0, y = 0;
    for (let cur = f; cur; cur = fs.find((u) => u.frameId === cur.owner)) {
      const b = await inOwner(t, fs, cur, `__cb.frameBox(${cur.no})`);
      if (!b) throw new ToolError('That frame is no longer on the page. Read the page again for fresh refs.');
      x += b.x; y += b.y;
    }
    return { x, y };
  }
  // What lies over the frame there (a cookie banner, say), a point in the tab's viewport: '' when nothing does.
  async function overFrames(t, fs, f, x, y) {
    for (let cur = f; cur; cur = fs.find((u) => u.frameId === cur.owner)) {
      const up = fs.find((u) => u.frameId === cur.owner), o = up ? await frameAt(t, fs, up) : { x: 0, y: 0 };
      const over = await inOwner(t, fs, cur, `__cb.overFrame(${cur.no}, ${x - o.x}, ${y - o.y})`).catch(() => '');
      if (over) return over;
    }
    return '';
  }
  const page = async (t, call) => {
    const m = /"ref_(\d+)"/.exec(call);
    const no = m ? Math.floor(Number(m[1]) / FRAME_BASE) : 0;
    if (!no) return pageMain(t, call);
    const fs = await framesOf(t);
    const f = fs.find((x) => x.no === no);
    if (!f) throw new ToolError(`ref_${m[1]} was in a frame that has gone from the page. Read the page again for fresh refs.`);
    for (let cur = f; cur; cur = fs.find((u) => u.frameId === cur.owner)) await inOwner(t, fs, cur, `__cb.frameShow(${cur.no})`).catch(() => {});
    // Points go in and out in the tab's viewport; inside, the frame has its own.
    const st = /^__cb\.stillOn\(("ref_\d+"), (-?[\d.]+), (-?[\d.]+)\)$/.exec(call);
    if (st) { const o = await frameAt(t, fs, f); if (await overFrames(t, fs, f, Number(st[2]), Number(st[3]))) return false; return inFrame(t, f, `__cb.stillOn(${st[1]}, ${Number(st[2]) - o.x}, ${Number(st[3]) - o.y})`); }
    const r = await inFrame(t, f, call);
    if (/^__cb\.point\(/.test(call) && r) { const o = await frameAt(t, fs, f); const x = Math.round(r.x + o.x), y = Math.round(r.y + o.y); return Object.assign({}, r, { x, y, covered: r.covered || await overFrames(t, fs, f, x, y) }); }
    if (/^__cb\.spotsOf\(/.test(call) && Array.isArray(r)) { const o = await frameAt(t, fs, f); return r.map(([x, y]) => [Math.round(x + o.x), Math.round(y + o.y)]); }
    return r;
  };
  // The page's outline with each frame from another site read in where it sits.
  async function treeAll(t, opts) {
    const fs = await framesOf(t);
    const call = `__cb.tree(${JSON.stringify(opts)})`;
    const fill = async (text, depth) => {
      const lines = String(text || '').split('\n');
      const out = [];
      for (const l of lines) {
        const m = /^(\s*)- @@frame:(\d+)@@$/.exec(l);
        if (!m) { out.push(l); continue; }
        const f = fs.find((x) => x.no === Number(m[2]));
        let sub = '';
        if (f && depth < 4) { try { sub = await fill(await inFrame(t, f, call), depth + 1); } catch (e) { sub = ''; } }
        if (!sub) { if (opts.filter !== 'interactive') out.push(m[1] + '- text: "(a frame from another site, still loading or empty)"'); continue; }
        for (const s of sub.split('\n')) out.push(opts.filter === 'interactive' ? s : m[1] + s);
      }
      return out.join('\n');
    };
    return fill(await pageMain(t, call), 0);
  }
  async function findAll(t, query, limit) {
    let found = await pageMain(t, `__cb.find(${JSON.stringify(query)}, ${limit})`);
    for (const f of await framesOf(t)) {
      if (found.length >= limit) break;
      try { found = found.concat(await inFrame(t, f, `__cb.find(${JSON.stringify(query)}, ${limit - found.length})`)); } catch (e) { /* loading */ }
    }
    return found;
  }
  async function textAll(t, max, all) {
    let s = await pageMain(t, `__cb.text(${max}, ${!!all})`);
    for (const f of await framesOf(t)) {
      if (s.length >= max) break;
      let sub = '';
      try { sub = await inFrame(t, f, `__cb.text(${max - s.length})`); } catch (e) { continue; }
      if (sub && sub.trim()) s += `\n\n[In a frame from ${(() => { try { return new URL(f.url).host || 'another site'; } catch (e) { return 'another site'; } })()}]\n` + sub;
    }
    return s;
  }

  const where = (t) => t.private ? `${t.id} · the user is signing in` : `${t.id} · ${t.isNewTab() ? 'New tab' : (t.title || '(no title)')} · ${t.url || 'new tab'}`;

  // Input waits for the page to acknowledge it. If the page is slow to, carry on: the event is already queued.
  const soon = (p, ms) => Promise.race([p.catch((e) => { throw new ToolError(e.message); }), sleep(ms || 2500)]);
  const POINTER = require('./agent-pointer');
  const mouse = (t, type, x, y, extra) => soon(t.cdp('Input.dispatchMouseEvent', Object.assign({ type, x, y }, extra || {})));
  const modsOf = (list) => (list || []).reduce((m, k) => m | (MODS[String(k).toLowerCase()] || 0), 0);

  /* Never on another page: an act is for the page its ref was read on (and the user said yes to). That page can
     go between the look and the press, and the next one has something else in the same spot. */
  const originOf = (t) => t.evalIsolated('performance.timeOrigin', 'pylon-tools').catch(() => 0); // one for each page loaded
  const originIn = async (t, no) => { const f = (await framesOf(t)).find((x) => x.no === no); return f ? inFrame(t, f, 'performance.timeOrigin').catch(() => 0) : 0; };
  // The page here now (for a ref in a frame from another site: that frame's page too), and the one a ref was read on.
  const docNow = async (t, ref) => { const no = ref ? frameOfRef(ref) : 0; return `${await originOf(t)}${no ? `|${await originIn(t, no)}` : ''}`; };
  const docRead = async (t, ref) => { const no = frameOfRef(ref); return t.refsOn ? `${t.refsOn}${no ? `|${(t.framesOn || {})[no] || 0}` : ''}` : docNow(t, ref); };
  // Before reading: which pages the refs it gives are on (should one go meanwhile, its refs are refused).
  async function reading(t) {
    t.refsOn = await originOf(t);
    const on = {};
    for (const f of await framesOf(t)) on[f.no] = await inFrame(t, f, 'performance.timeOrigin').catch(() => 0);
    t.framesOn = on;
  }
  const docFor = (t, a) => a.doc || (a.ref ? docRead(t, a.ref) : docNow(t));
  const sigOf = (t, ref) => page(t, `__cb.sig(${JSON.stringify(ref)})`);
  // Throws when it's no longer that page, or (sig) the control isn't what it was when it was asked about.
  const changed = (what, done) => new ToolError(`${what} changed on the page before ${done}. Read it again: it may be something else now.`);
  async function same(t, a, doc, done, sig, own) {
    for (let i = 0; ; i++) {
      if (await docNow(t, a.ref) !== doc) throw new ToolError(`The page changed before ${done}. Read it again: what you meant may be elsewhere now.`);
      if (!a.ref || !sig) return;
      const r = await page(t, `__cb.still(${JSON.stringify(a.ref)}, ${JSON.stringify(sig)}, ${!!own})`).catch(() => 'gone');
      if (!r) return;
      if (r !== 'ticks' || i) throw changed(a.ref, done);
      await sleep(1300); // a number by it changed: does it change by itself?
    }
  }
  // Only for a separate caption: check for handlers registered by script on the
  // hit path, stopping short of the shared wrapper that operates the control.
  async function passiveLayers(t, frame, layers) {
    const session = frame && frame.session;
    const contextId = frame ? t.fworlds[frame.frameId + '|pylon-tools'] : t.worlds['pylon-tools'];
    if (!contextId || layers.length > 32) return false;
    for (const ref of layers) {
      const expression = '__cb.el(' + JSON.stringify(ref) + ')';
      const { result, exceptionDetails } = await t.cdp('Runtime.evaluate', { expression, contextId }, session);
      if (exceptionDetails || !result.objectId) return false;
      const objectId = result.objectId;
      try {
        const { listeners } = await t.cdp('DOMDebugger.getEventListeners', { objectId, depth: 1, pierce: true }, session);
        if (listeners.some((l) => /^(click|dblclick|auxclick|contextmenu|(?:mouse|pointer)(?:down|up))$/.test(l.type))) return false;
      } finally { t.cdp('Runtime.releaseObject', { objectId }, session).catch(() => {}); }
    }
    return true;
  }
  // Clicks the control a.ref, with the pointer brought to p by aim: the page itself stops a press that would land on
  // anything else (page-lib's arm), so nothing can slip in between the look and the press. → p, where it was clicked.
  async function press(t, a, doc, done, p, sig, o) {
    if (!a.ref) { await clickAt(t, p.x, p.y, Object.assign({ check: () => same(t, a, doc, done) }, o)); return p; }
    const no = frameOfRef(a.ref), stopped = () => new ToolError(`Something else came where ${p.desc} was, before ${done}. Read the page again.`);
    for (let i = 0; ; i++) {
      await mouse(t, 'mouseMoved', p.x, p.y, { modifiers: (o || {}).modifiers || 0 });
      await same(t, a, doc, done);
      let x = p.x, y = p.y, f;
      if (no) { const fs = await framesOf(t); f = fs.find((q) => q.no === no); if (!f || await overFrames(t, fs, f, x, y)) throw stopped(); const at = await frameAt(t, fs, f); x -= at.x; y -= at.y; }
      const began = Date.now();
      const r = await page(t, `__cb.arm(${JSON.stringify(a.ref)}, ${JSON.stringify(sig)}, ${x}, ${y}, ${!!p.covered})`).catch(() => 'gone');
      if (!r) break;
      if (r.layers) {
        // Leave time for the guarded press before the page's five-second disarm.
        if (await passiveLayers(t, f, r.layers).catch(() => false) && Date.now() - began < 3000) break;
        await page(t, `__cb.disarm(${JSON.stringify(a.ref)})`).catch(() => {});
      }
      if (r === 'covered' || r.cover || r.layers) throw new ToolError(`${r.cover || p.covered || 'Something'} covers ${p.desc}, so nothing was clicked. Close or move that first, then click again.`);
      if (i > 2 || !['ticks', 'moved'].includes(r)) throw r === 'moved' ? stopped() : changed(p.desc, done);
      if (r === 'ticks') await sleep(1300);
      else p = await aim(t, a, await target(t, a)); // the page moved it: there
    }
    const inner = no; // (in a frame from another site, the page around it must not get the press)
    if (inner) await pageMain(t, '__cb.armFrame()').catch(() => {});
    let off = false;
    try { await clickAt(t, p.x, p.y, Object.assign({ there: true }, o)); } finally {
      if (!t.wc.isDestroyed()) { off = await page(t, `__cb.disarm(${JSON.stringify(a.ref)})`).catch(() => false); if (inner) off = await pageMain(t, '__cb.disarm()').catch(() => false) || off; }
    }
    if (off) throw stopped();
    // arm accepted this press even if a previous cover disappeared on hover.
    return Object.assign({}, p, { covered: '' });
  }
  // What Enter (or Space) presses can change too: the control seen before (a.asked), or one a.mayPress lets through.
  async function presses(t, a, moved) {
    if (!a.mayPress) return;
    for (let i = 0; ; i++) {
      const now = await page(t, `__cb.enter(${JSON.stringify(a.ref || '')})`).catch(() => null);
      const r = now && a.asked && now.ref === a.asked.ref ? await page(t, `__cb.still(${JSON.stringify(now.ref)}, ${JSON.stringify(a.asked.sig)}, ${!!now.form})`).catch(() => 'gone') : 'other';
      if (!now || !r || ((moved || !a.asked) && a.mayPress(now))) return;
      if (r !== 'ticks' || i) throw new ToolError(`${a.submit ? 'The text is in the field, but Enter' : 'It'} would press “${now.name}” now, which isn't what was asked about, so it wasn’t pressed. Read the page, then press that by itself.`);
      await sleep(1300);
    }
  }
  async function clickAt(t, x, y, o) {
    const button = o.button || 'left';
    const buttons = { left: 1, right: 2, middle: 4 }[button] || 1;
    const modifiers = o.modifiers || 0;
    if (!o.there) await mouse(t, 'mouseMoved', x, y, { modifiers });
    if (o.check) await o.check();
    for (let i = 1; i <= (o.count || 1); i++) {
      await mouse(t, 'mousePressed', x, y, { button, buttons, clickCount: i, modifiers });
      await mouse(t, 'mouseReleased', x, y, { button, buttons: 0, clickCount: i, modifiers });
    }
  }

  // The debugger session a ref's frame runs in (none: the page's own), and the frame itself.
  const frameOfRef = (ref) => Math.floor(Number(String(ref).replace(/^ref_/, '')) / FRAME_BASE) || 0;
  async function sessionOf(t, ref) {
    const no = frameOfRef(ref);
    if (!no) return undefined;
    const f = (await framesOf(t)).find((x) => x.no === no);
    return f && f.session;
  }
  async function target(t, a) {
    if (a.ref) return page(t, `__cb.point(${JSON.stringify(a.ref)})`);
    if (typeof a.x === 'number' && typeof a.y === 'number') {
      const desc = await page(t, `__cb.at(${a.x}, ${a.y})`).catch(() => 'the page');
      return { x: a.x, y: a.y, desc: `${desc} at (${a.x}, ${a.y})`, covered: '' };
    }
    throw new ToolError('Give a ref from read_page or find, or x and y from a screenshot.');
  }

  // Before pressing on a ref: with the pointer there, is it still on that element? A hover can put
  // something over it (a mail row's Archive button): then try its other places, and note if none.
  async function aim(t, a, p) {
    if (!a.ref) return p;
    const on = (x, y) => page(t, `__cb.stillOn(${JSON.stringify(a.ref)}, ${x}, ${y})`).catch(() => true);
    await mouse(t, 'mouseMoved', p.x, p.y); await sleep(160);
    if (await on(p.x, p.y)) return p;
    const alt = await page(t, `__cb.spotsOf(${JSON.stringify(a.ref)})`).catch(() => []);
    for (const [x, y] of alt || []) {
      await mouse(t, 'mouseMoved', x, y); await sleep(160);
      if (await on(x, y)) return Object.assign({}, p, { x, y });
    }
    const top = await page(t, `__cb.at(${p.x}, ${p.y})`).catch(() => 'something');
    return Object.assign({}, p, { covered: p.covered || top });
  }

  // Until what was done has had its effect: no page loading, no call of the page's own still out (those it
  // made since), and nothing on it changing for a moment. As short as the page lets it be, 1.5 s at most.
  const QUIET = `new Promise((y) => { let t = 0; const end = () => { m.disconnect(); clearTimeout(t); clearTimeout(top); y(1); }; const m = new MutationObserver(() => { clearTimeout(t); t = setTimeout(end, 80); }); m.observe(document, { subtree: true, childList: true, characterData: true, attributes: true }); t = setTimeout(end, 80); const top = setTimeout(end, 300); })`;
  async function settle(t, before) {
    const since = Date.now() - 60, until = since + 1500;
    await sleep(60);
    while (!t.wc.isDestroyed()) {
      if (t.wc.isLoading()) { await t.waitLoad(12000); if (!t.wc.isDestroyed() && Date.now() < until) await Promise.race([t.evalIsolated(QUIET, 'pylon-tools').catch(() => 0), sleep(400)]); break; }
      const out = () => [...t.reqs.values()].some((r) => !r.done && !(r.status >= 400) && r.time >= since && /^(fetch|xhr)$/i.test(r.type));
      if (!out()) { await Promise.race([t.evalIsolated(QUIET, 'pylon-tools').catch(() => 0), sleep(400)]); if (t.wc.isDestroyed() || (!t.wc.isLoading() && !out())) break; }
      if (Date.now() > until) break;
      await sleep(40);
    }
    return t.url !== before ? `\nThe page is now ${t.url}` : '';
  }

  async function pressKey(t, combo) {
    const parts = combo.split('+').map((s) => s.trim()).filter(Boolean);
    const name = parts.pop();
    if (!name) throw new ToolError(`Can't read the key "${combo}".`);
    const mods = modsOf(parts);
    const lower = name.toLowerCase();
    if ((mods & 4 || mods & 2) && !(mods & 1) && ['a', 'c', 'v', 'x', 'z'].includes(lower)) {
      const wc = t.wc;
      ({ a: () => wc.selectAll(), c: () => wc.copy(), v: () => wc.paste(), x: () => wc.cut(), z: () => (mods & 8 ? wc.redo() : wc.undo()) })[lower]();
      return;
    }
    let def = KEYS[lower];
    if (!def && /^f([1-9]|1[0-2])$/.test(lower)) { const n = +lower.slice(1); def = ['F' + n, 'F' + n, 111 + n, '']; }
    if (!def && name.length === 1) {
      const up = name.toUpperCase();
      const code = /[a-z]/i.test(name) ? 'Key' + up : /[0-9]/.test(name) ? 'Digit' + name : '';
      def = [name, code, up.charCodeAt(0), name];
    }
    if (!def) throw new ToolError(`Unknown key "${name}". Use names like Enter, Tab, Escape, ArrowDown, PageDown, or a single character.`);
    const [key, code, keyCode, text] = def;
    const typed = text && !(mods & 6);
    const base = { modifiers: mods, key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
    await soon(t.cdp('Input.dispatchKeyEvent', Object.assign({}, base, typed
      ? { type: 'keyDown', text: mods & 8 && text.length === 1 ? text.toUpperCase() : text, unmodifiedText: text }
      : { type: 'rawKeyDown' })));
    await soon(t.cdp('Input.dispatchKeyEvent', Object.assign({}, base, { type: 'keyUp' })));
  }

  async function capture(t, full) {
    if (t.vaultFilled) throw new ToolError('This page has fields filled from the vault, so it can’t be captured until it moves on to another page. Use read_page to see it; filled fields show as “filled from the vault”.');
    const none = async () => { const k = await MK.onPage(vault, t); if (k) throw new ToolError(`The page ${k}, so there’s no picture of it.${/^shows/.test(k) ? ' Use read_page: it’s hidden there.' : ''}`); };
    await none();
    await show(t);
    // The agent's pointer is for the user: out of the agent's screenshot.
    await POINTER.hide(t, true);
    try { const got = await captureNow(t, full); await none(); return got; } finally { POINTER.hide(t, false); }
  }
  async function captureNow(t, full) {
    const vp = await page(t, '__cb.viewport()').catch(() => ({ w: 0, h: 0 }));
    if (!full) {
      const grab = () => t.wc.capturePage().catch(() => nativeImage.createEmpty());
      let img = await grab();
      if (img.isEmpty()) { await sleep(250); img = await grab(); }
      if (img.isEmpty()) {
        // capturePage needs the window on screen; the debugger can still render the page.
        const r = await Promise.race([t.cdp('Page.captureScreenshot', { format: 'png' }), sleep(8000).then(() => null)]).catch(() => null);
        if (r && r.data) img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64'));
      }
      if (img.isEmpty()) throw new ToolError('Could not capture the tab. The window may be minimised, or the page still loading.');
      if (vp.w && img.getSize().width !== vp.w) img = img.resize({ width: vp.w, quality: 'good' });
      let buf = img.toPNG(), mime = 'image/png';
      if (buf.length > 3e6) { buf = img.toJPEG(80); mime = 'image/jpeg'; }
      return { buf, mime, size: img.getSize(), note: '' };
    }
    const m = await t.cdp('Page.getLayoutMetrics');
    const cs = m.cssContentSize || m.contentSize;
    const width = vp.w || Math.ceil(cs.width);
    const height = Math.min(Math.ceil(cs.height), 8000);
    const r = await t.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    let img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64'));
    if (img.getSize().width > width) img = img.resize({ width, quality: 'good' });
    return { buf: img.toJPEG(80), mime: 'image/jpeg', size: img.getSize(), note: cs.height > 8000 ? ` The page is ${Math.ceil(cs.height)} px tall; this shows the first 8000.` : '' };
  }

  const stays = (t) => new ToolError(`The page asks before it's left, as what was changed on it isn't saved: it's still ${where(t)}. Save it first, or leave it anyway with --leave.`);
  async function navigate(t, url) {
    let sent = '';
    t.stayed = false; // (what an earlier try said about staying isn't about this one)
    if (url === 'back') { if (!t.step(-1)) throw new ToolError('There is no page to go back to.'); }
    else if (url === 'forward') { if (!t.step(1)) throw new ToolError('There is no page to go forward to.'); }
    else if (url === 'reload') t.reload();
    else {
      const target = normalize(url);
      if (internal(target)) throw new ToolError('That is one of the browser’s own pages. Agents can’t open them; the user can, from the sidebar.');
      if (!/^(https?:|about:blank$)/i.test(target)) throw new ToolError('Only http and https addresses open here.');
      const at = Date.now(), wc = t.wc, address = new URL(target).href;
      // loadURL may settle at the first document, or abort on a script redirect.
      // Wait for the latest main document, with one deadline for the whole chain.
      let committed = false, ready = 0, finished = 0, failed, delay = 0;
      const start = (e, u, same, main) => {
        if ((e.isMainFrame ?? main) && !(e.isSameDocument ?? same)) {
          committed = false;
          ready = finished = 0;
        }
      };
      const events = {
        'did-start-navigation': start,
        'did-navigate': () => { committed = true; },
        'did-navigate-in-page': (e, u, main) => {
          if ((e.isMainFrame ?? main) && u === address && !committed) { committed = true; finished = Date.now(); delay = 0; }
        },
        'dom-ready': () => { if (committed) ready = Date.now(); },
        'did-finish-load': () => {
          if (!committed) return;
          const stamp = finished = Date.now();
          delay = 1200;
          // Keep the longer window for scripted interstitials and timed
          // redirects. A refresh without a destination just reloads this page.
          t.evalIsolated(`(() => {
            const meta = document.querySelector('meta[http-equiv="refresh" i]');
            if (meta && /url\\s*=/i.test(meta.content)) return true;
            if (!document.scripts.length) return false;
            if ((document.body?.innerText || '').trim().length < 160) return true;
            return Array.from(document.scripts).some(s => !s.src && s.textContent.length < 4096 &&
              /location\\s*(?:\\.\\s*(?:replace|assign|href)|=)/.test(s.textContent) && s.textContent.includes('setTimeout'));
          })()`, 'pylon-tools').then((slow) => {
            if (!slow && finished === stamp) delay = 150;
          }).catch(() => {});
        },
      };
      for (const [event, fn] of Object.entries(events)) wc.on(event, fn);
      try {
        t.go(target).then((err) => { failed = err; }, (err) => { failed = err; });
        const mine = t.navigation;
        for (;;) {
          if (wc.isDestroyed() || mine !== t.navigation) throw new ToolError('Another navigation interrupted this one. Check which page opened before going on.');
          if (t.stayed) throw stays(t);
          if (t.error) break;
          const now = Date.now();
          // Allow a short delayed redirect. Keep the two-second DOM-ready
          // fallback for pages whose frames never finish loading.
          if (committed && (finished ? now - finished >= delay : ready && now - ready >= 2000)) break;
          if (failed && !committed && !wc.isLoadingMainFrame() && now - at >= 300) {
            const d = t.got && t.got.at >= at ? t.got : null;
            if (!d) throw new ToolError('That address opened no page. The tab did not change.');
            return txt(`That address is a file, not a page: ${d.name} is downloading to the user's Downloads folder (${d.path}). The tab is still on ${where(t)}.`);
          }
          if (now - at >= 25000) throw new ToolError('The page is still loading after 25 s. Wait, then read it again.');
          await sleep(50);
        }
      } finally {
        for (const [event, fn] of Object.entries(events)) wc.off(event, fn);
      }
      if (!t.error && !t.private && t.url !== address) sent = ' (sent on from the requested address)';
    }
    if (['back', 'forward', 'reload'].includes(url)) { await sleep(150); await t.waitLoad(20000); if (t.stayed) throw stays(t); }
    if (t.error) throw new ToolError(`Could not open ${t.error.url}: ${t.error.desc} (${t.error.code}).`);
    return txt(`Loaded ${where(t)}${sent}${t.status ? `\nHTTP ${t.status}${t.statusText ? ' ' + t.statusText : ''}` : ''}${siteMemory(t)}`);
  }

  async function httpRequest(a) {
    if (!a.url) throw new ToolError('Give a url.');
    const method = (a.method || 'GET').toUpperCase();
    const headers = Object.assign({}, a.headers || {});
    let body = a.body;
    const hasType = () => Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
    if (a.json !== undefined) { body = JSON.stringify(a.json); if (!hasType()) headers['Content-Type'] = 'application/json'; }
    else if (typeof body === 'string' && /^\s*[[{]/.test(body) && !hasType()) { try { JSON.parse(body); headers['Content-Type'] = 'application/json'; } catch (e) { /* not JSON */ } }
    const useSession = a.use_browser_session !== false;
    // The cookies of the tab it's for (another account of a site keeps its own), else the shared ones.
    const forTab = a.tab_id ? tabs.get(a.tab_id) : null;
    const ses = session.fromPartition((forTab && forTab.partition) || PARTITION);
    const doFetch = useSession && typeof ses.fetch === 'function' ? ses.fetch.bind(ses) : fetch;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), (a.timeout || 30) * 1000);
    const t0 = Date.now();
    let res, buf;
    try {
      res = await doFetch(normalize(a.url), {
        method, headers, signal: ctl.signal,
        body: method === 'GET' || method === 'HEAD' ? undefined : body,
        redirect: a.follow_redirects === false ? 'manual' : 'follow',
        credentials: useSession ? 'include' : 'omit',
      });
      buf = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      throw new ToolError(`${method} ${a.url} failed: ${(e.cause && e.cause.message) || e.message}`);
    } finally { clearTimeout(timer); }
    const ms = Date.now() - t0;
    const ct = res.headers.get('content-type') || '';
    let out;
    if (!buf.length) out = '(empty body)';
    else if (!ct || /json|text|xml|javascript|html|csv|urlencoded|graphql/i.test(ct)) {
      let s = buf.toString('utf8');
      if (/json/i.test(ct) || /^\s*[[{]/.test(s)) { try { s = JSON.stringify(JSON.parse(s), null, 2); } catch (e) { /* leave as is */ } }
      out = clipText(s, a.max_chars || 20000);
    } else out = `(${ct} body, ${kb(buf.length)}, not shown)`;
    const hdrs = Array.from(res.headers).map(([k, v]) => `${k}: ${v}`).join('\n');
    return txt(`${method} ${res.url || a.url}\nHTTP ${res.status} ${res.statusText} · ${ms} ms · ${kb(buf.length)}${res.redirected ? ' · after a redirect' : ''}${useSession ? ' · with the browser’s cookies' : ''}\n\n${hdrs}\n\n${out}`);
  }

  const TAB = { tab_id: { type: 'string', description: 'Tab to act on, like "t2". Defaults to the tab the user is looking at.' } };
  const POINT = {
    ref: { type: 'string', description: 'Element ref from read_page or find, like "ref_12".' },
    x: { type: 'number', description: 'X in page pixels, from a screenshot (used when there is no ref).' },
    y: { type: 'number', description: 'Y in page pixels, from a screenshot.' },
  };

  const list = [];
  const def = (name, description, properties, required, run) =>
    list.push({ name, description, inputSchema: { type: 'object', properties, required: required || [] }, run });

  def('tabs_list', 'List the open tabs: id, title, address, and which one the user is looking at.', {}, [], async () => {
    const lines = tabs.all().map((t) => `${t.id === tabs.activeId ? '* ' : '  '}${where(t)}${t.wc.isLoading() ? ' (loading)' : ''}`);
    return txt(lines.join('\n') + '\n\n* = the tab the user is looking at');
  });

  def('tab_new', 'Open a new tab, optionally at an address, and show it.', {
    url: { type: 'string', description: 'Address to open. A bare word or phrase becomes a web search.' },
    background: { type: 'boolean', description: 'Open without switching to it.' },
  }, [], async (a) => {
    if (a.url && internal(normalize(a.url))) throw new ToolError('That is one of the browser’s own pages. Agents can’t open them.');
    const t = tabs.open(a.url ? normalize(a.url) : undefined, { activate: !a.background });
    if (a.url) { await sleep(200); await t.waitLoad(20000); }
    return txt(`Opened ${where(t)}${a.url ? siteMemory(t) : ''}`);
  });

  def('tab_select', 'Switch the browser to a tab.', { tab_id: TAB.tab_id }, ['tab_id'], async (a) => {
    const t = pick(a); tabs.select(t.id); return txt(`Now showing ${where(t)}`);
  });

  def('tab_close', 'Close a tab.', { tab_id: TAB.tab_id }, ['tab_id'], async (a) => {
    const t = pick(a); const w = where(t); tabs.close(t.id); return txt(`Closed ${w}`);
  });

  def('navigate', 'Go to an address in a tab, or pass "back", "forward" or "reload". Waits for the page to load, then gives its title, address and HTTP status.', Object.assign({
    url: { type: 'string', description: 'Address, or "back", "forward", "reload". A phrase becomes a web search.' },
    leave: { type: 'boolean', description: 'Leave the page even if it has changes that aren’t saved.' },
  }, TAB), ['url'], async (a) => {
    const t = pick(a); tabs.touch(t);
    t.leaveOk = !!a.leave;
    try { return await navigate(t, String(a.url).trim()); } finally { t.leaveOk = false; }
  });

  def('read_page', 'Read the page as an outline of headings, text, table rows, links, buttons and fields. Things you can act on carry a ref like ref_12 for click, type, hover, set_value and scroll. Use filter "interactive" for only the things you can click or fill. Prefer this to a screenshot for reading.', Object.assign({
    filter: { type: 'string', enum: ['all', 'interactive'], description: '"all" (default) or "interactive".' },
    max_chars: { type: 'number', description: 'Longest outline to return. Default 40000.' },
  }, TAB), [], async (a) => {
    const t = pick(a); tabs.touch(t);
    await t.waitLoad(10000);
    await reading(t);
    const vp = await page(t, '__cb.viewport()');
    const tree = await treeAll(t, { filter: a.filter || 'all', max: a.max_chars || 40000 });
    return txt(`${where(t)}\nViewport ${vp.w}×${vp.h}, scrolled to ${vp.y} of ${vp.H}\n\n${tree || '(the page is empty)'}`);
  });

  def('find', 'Find elements on the page whose role, name or text contains the words given (not case-sensitive). Returns up to 25 matches with refs.', Object.assign({
    query: { type: 'string', description: 'Words to look for, like "sign in" or "price".' },
  }, TAB), ['query'], async (a) => {
    const t = pick(a); tabs.touch(t);
    await reading(t);
    const found = await findAll(t, a.query, 25);
    return txt(found.length ? found.map((s) => '- ' + s).join('\n') : `Nothing on ${t.id} matches "${a.query}".`);
  });

  def('get_text', 'Get the visible text of the page, main content first.', Object.assign({
    max_chars: { type: 'number', description: 'Most characters to return. Default 50000.' },
    all: { type: 'boolean', description: 'The whole page, not only its main part.' },
  }, TAB), [], async (a) => {
    const t = pick(a); tabs.touch(t);
    await t.waitLoad(10000);
    const s = await textAll(t, a.max_chars || 50000, a.all);
    const left = a.all ? 0 : await pageMain(t, '__cb.left()').catch(() => 0);
    return Object.assign(txt(`${where(t)}\n\n${s}`), { left });
  });

  def('screenshot', 'Take a screenshot of what the tab shows. The image is in page pixels, so x and y read from it can go straight to click, hover or scroll. full_page captures the whole page instead (JPEG, up to 8000 px tall). The image comes back in the result and is also saved to a file, whose path is given.', Object.assign({
    full_page: { type: 'boolean', description: 'Capture the whole page, not just what is on screen.' },
    save_to: { type: 'string', description: 'Where to save the image, like ~/Desktop/page.png. Defaults to the browser’s screenshots folder.' },
  }, TAB), [], async (a) => {
    const t = pick(a); tabs.touch(t);
    const shot = await capture(t, !!a.full_page);
    // For pyl, which clicks by words and refs, never by a point read from the picture.
    if (a.max_width && shot.size.width > a.max_width) {
      const img = nativeImage.createFromBuffer(shot.buf).resize({ width: a.max_width, quality: 'good' });
      shot.buf = shot.mime === 'image/png' ? img.toPNG() : img.toJPEG(80); shot.size = img.getSize();
    }
    // Always on disk too, for agents that can't take images from a tool result.
    const ext = shot.mime === 'image/png' ? 'png' : 'jpg';
    const p = a.save_to
      ? path.resolve(String(a.save_to).replace(/^~(?=$|\/)/, os.homedir()))
      : shotFile(shotsDir, `${t.id}-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, shot.buf);
    const saved = ` Also saved to ${p}.`;
    return [
      { type: 'image', data: shot.buf.toString('base64'), mimeType: shot.mime },
      { type: 'text', text: `Screenshot of ${where(t)}, ${shot.size.width}×${shot.size.height}.${shot.note}${saved}` },
    ];
  });

  def('click', 'Click an element by ref, or a point by x and y from a screenshot. Waits for any page load it starts.', Object.assign({}, POINT, {
    button: { type: 'string', enum: ['left', 'right', 'middle'] },
    double: { type: 'boolean', description: 'Double-click.' },
    modifiers: { type: 'array', items: { type: 'string' }, description: 'Keys held while clicking: "cmd", "shift", "alt", "ctrl".' },
  }, TAB), [], async (a, c) => {
    const t = pick(a); tabs.touch(t); await show(t);
    const doc = await docFor(t, a), not = 'it was clicked, so nothing was clicked';
    await same(t, a, doc, not);
    const sig = a.sig || (a.ref && await sigOf(t, a.ref));
    let p = await target(t, a);
    const before = t.url;
    t.stayed = false;
    const was = a.ref ? await page(t, `__cb.state(${JSON.stringify(a.ref)})`) : {};
    if (was.off) throw new ToolError(`${p.desc} is disabled, so clicking it does nothing. Something else on the page has to be done first (a field to fill in, a box to tick).`);
    await same(t, a, doc, not, sig);
    const glide = POINTER.move(t, p.x, p.y, c.who);
    p = await aim(t, a, p); await glide;
    POINTER.click(t, p.x, p.y);
    // A file picker it opens is the user's Mac's, which an agent can't use: caught, and said.
    const chooser = await t.catchChooser(a.ref && await sessionOf(t, a.ref)).catch(() => null), began = Date.now();
    try { p = await press(t, a, doc, not, p, sig, { button: a.button, count: a.double ? 2 : 1, modifiers: modsOf(a.modifiers) }); }
    catch (e) { if (!t.wc.isDestroyed()) { if (chooser) await chooser.end().catch(() => {}); throw e; } }
    // It closed its own tab (a popup's Close): the click worked.
    const moved = await settle(t, before).catch((e) => { if (t.wc.isDestroyed()) return ''; throw e; });
    const picker = chooser ? await chooser.end() : null;
    if (t.wc.isDestroyed()) return txt(`Clicked ${p.desc}.`);
    if (picker) return txt(`${p.desc} asks for a file. Give it one with: upload ${a.ref || '<ref>'} <path>`);
    // Something over it took the click: not a click on it.
    if (p.covered) return txt(`The click landed on ${p.covered}, which covers ${p.desc}. Close or move that first, then click again.${moved}`);
    let note = was.says ? ' It’s marked as disabled, so it may have done nothing.' : '';
    if (typeof was.on === 'boolean' && !moved) {
      const now = await page(t, `__cb.state(${JSON.stringify(a.ref)})`).catch(() => null);
      if (now && typeof now.on === 'boolean') note += now.on !== was.on ? ` It’s ${now.on ? 'checked' : 'unchecked'} now.` : now.on ? ' It was checked already, and still is.' : ' It’s still unchecked: the page didn’t take the click.';
    }
    if (t.logs.some((l) => l.time >= began && /prompt\(\) is(?: and will)? not/.test(l.text))) note += ' The page asked for words in a pop-up box (prompt), which Pylon can’t show, so it got no answer. Look for another way to do this on the page.';
    if (t.stayed) note += ' It leads to another page, but this one asks before it’s left, as what was changed on it isn’t saved. Save it first, or open the other address with --leave.';
    return txt(`Clicked ${p.desc}.${note}${moved}`);
  });

  def('type', 'Type text into the field with this ref (clicked first), or into whatever has focus. clear replaces what is in the field; submit presses Enter afterwards.', Object.assign({
    text: { type: 'string', description: 'Text to type.' },
    ref: POINT.ref,
    clear: { type: 'boolean', description: 'Replace the field’s current contents.' },
    submit: { type: 'boolean', description: 'Press Enter after typing.' },
  }, TAB), ['text'], async (a, c) => {
    const t = pick(a); tabs.touch(t); await show(t);
    let desc = 'the focused element', held = null;
    if (c.made) t.vaultFilled = true; // a key Pylon made (made-keys.js): no picture from before its first letter
    const text = String(a.text), doc = await docFor(t, a), not = 'anything was typed, so nothing was';
    await same(t, a, doc, not);
    if (a.ref) {
      const sig = a.sig || await sigOf(t, a.ref);
      const kind = await page(t, `__cb.typable(${JSON.stringify(a.ref)})`);
      // A date, a time, a colour: the whole value at once, as its picker would put it.
      if (kind.set) await same(t, a, doc, not, sig);
      if (kind.set) return txt(await page(t, `__cb.setValue(${JSON.stringify(a.ref)}, ${JSON.stringify(text.trim())})`) + '.');
      let p = await target(t, a);
      const glide = POINTER.move(t, p.x, p.y, c.who);
      p = await aim(t, a, p); await glide;
      POINTER.click(t, p.x, p.y);
      p = await press(t, a, doc, not, p, sig, {});
      desc = p.desc;
      // Selected by the page and then by the keys themselves: code editors (Ace, Monaco, CodeMirror)
      // keep their text outside the field that has focus, so only ⌘A and Delete empty them.
      await same(t, a, doc, not);
      if (a.clear) { await page(t, `__cb.select(${JSON.stringify(a.ref)})`); await page(t, `__cb.ready(${JSON.stringify(a.ref)})`); await pressKey(t, 'cmd+a'); await pressKey(t, 'Backspace'); }
      held = (await page(t, `__cb.ready(${JSON.stringify(a.ref)})`)).held;
    } else if (a.clear) { await pressKey(t, 'cmd+a'); await pressKey(t, 'Backspace'); }
    // Typed a few letters at a time, so it can be watched (a third of a second, however long).
    await POINTER.field(t);
    await POINTER.typing(t, true);
    const step = Math.max(1, Math.ceil(text.length / 16));
    for (let i = 0; i < text.length; i += step) {
      try { await same(t, a, doc, i ? 'all of it was typed' : not); } catch (e) { POINTER.typing(t, false); throw e; }
      await soon(t.cdp('Input.insertText', { text: text.slice(i, i + step) }), 5000);
      if (i + step < text.length) await sleep(20);
    }
    POINTER.typing(t, false);
    const before = t.url;
    let moved = '';
    const took = a.ref ? await page(t, `__cb.typed(${JSON.stringify(a.ref)}, ${JSON.stringify(held)}, ${JSON.stringify(text.slice(0, 20000))})`).catch(() => '') : '';
    if (a.submit) { await same(t, a, doc, 'Enter was pressed, so it wasn’t'); await presses(t, a, true); await pressKey(t, 'Enter'); moved = await settle(t, before); }
    return txt(`Typed ${JSON.stringify(String(a.text).slice(0, 80))} into ${desc}${a.submit ? ' and pressed Enter' : ''}.${took}${moved}`);
  });

  def('key', 'Press keys: "Enter", "Tab", "Escape", "ArrowDown", "PageDown", "cmd+a", a single character, or several separated by spaces.', Object.assign({
    keys: { type: 'string', description: 'Keys to press, like "Tab Tab Enter" or "shift+Tab".' },
    repeat: { type: 'number', description: 'Times to press the whole sequence. Default 1.' },
  }, TAB), ['keys'], async (a, c) => {
    const t = pick(a); tabs.touch(t); await show(t);
    const before = t.url;
    const n = Math.max(1, Math.min(100, a.repeat || 1)), doc = await docFor(t, a);
    let moved = false;
    await POINTER.field(t);
    for (let i = 0; i < n; i++) for (const k of String(a.keys).split(/\s+/).filter(Boolean)) { await same(t, a, doc, `${k} was pressed, so it wasn’t`); if (/(^|\+)(enter|return|space)$/i.test(k)) await presses(t, a, moved); moved = true; POINTER.keys(t, k.replace(/^cmd\+/i, '⌘').replace(/^shift\+/i, '⇧')); await pressKey(t, k); }
    POINTER.field(t); // where the focus went (Tab moves it)
    return txt(`Pressed ${a.keys}${n > 1 ? ` ${n} times` : ''}.${await settle(t, before)}`);
  });

  def('scroll', 'Scroll the page, or the scrollable area under x and y. With ref, scroll that element into view instead.', Object.assign({
    direction: { type: 'string', enum: ['down', 'up', 'left', 'right'] },
    amount: { type: 'number', description: 'How far, in wheel steps of about 100 px. Default 5.' },
  }, POINT, TAB), [], async (a) => {
    const t = pick(a); tabs.touch(t); await show(t);
    if (a.ref) return txt(`Scrolled ${await page(t, `__cb.scrollTo(${JSON.stringify(a.ref)})`)} into view.`);
    const vp = await page(t, '__cb.viewport()');
    if (a.direction && !['down', 'up', 'left', 'right'].includes(a.direction)) throw new ToolError(`Scroll down, up, left or right, not “${a.direction}”.`);
    const dir = a.direction || 'down', step = (a.amount || 5) * 100;
    const x = typeof a.x === 'number' ? a.x : Math.round(vp.w / 2), y = typeof a.y === 'number' ? a.y : Math.round(vp.h / 2);
    const over = await page(t, `__cb.scrollMark(${x}, ${y})`);
    await mouse(t, 'mouseWheel', x, y, { deltaX: dir === 'left' ? -step : dir === 'right' ? step : 0, deltaY: dir === 'up' ? -step : dir === 'down' ? step : 0 });
    await sleep(250);
    const now = await page(t, '__cb.scrollSaid()');
    if (now) return txt(`Scrolled ${dir}. ${now}.`);
    if (over.frame) return txt(`Scrolled ${dir} over a frame in the page. Read it to see where it is.`);
    return txt(`Nothing scrolled: there's nothing more ${{ down: 'below', up: 'above', left: 'to the left', right: 'to the right' }[dir]} at that point. With a ref, that element is scrolled into view.`);
  });

  def('hover', 'Move the pointer over an element or point, to open menus or show tooltips.', Object.assign({}, POINT, TAB), [], async (a, c) => {
    const t = pick(a); tabs.touch(t); await show(t);
    const p = await target(t, a);
    await POINTER.move(t, p.x, p.y, c.who);
    await mouse(t, 'mouseMoved', p.x, p.y);
    await sleep(300);
    return txt(`Pointing at ${p.desc}.`);
  });

  def('set_value', 'Set a select, checkbox, radio, date, range or other field directly by ref. For ordinary text fields, prefer type.', Object.assign({
    ref: POINT.ref,
    value: { type: 'string', description: 'Option text or value for a select; "true" or "false" for a checkbox; text for anything else.' },
  }, TAB), ['ref', 'value'], async (a) => {
    const t = pick(a); tabs.touch(t);
    await same(t, a, await docFor(t, a), 'it was set, so nothing was', a.sig);
    return txt(await page(t, `__cb.setValue(${JSON.stringify(a.ref)}, ${JSON.stringify(a.value)})`) + '.');
  });

  // A file field by its ref, or whatever opens the Mac's file picker (an "Upload" button): the
  // files go in as if the user had picked them there.
  def('upload', 'Put files from disk into a file field, or into the file picker that an upload button opens, by ref.', Object.assign({
    ref: POINT.ref,
    files: { type: 'array', items: { type: 'string' }, description: 'Full paths of the files.' },
  }, TAB), ['ref', 'files'], async (a, c) => {
    const t = pick(a); tabs.touch(t); await show(t);
    const files = (a.files || []).map((f) => { try { return mayRead(path.resolve(String(f).replace(/^~(?=$|\/)/, os.homedir()))); } catch (e) { throw new ToolError(e.message); } }); // (never ~/.ssh or Pylon's own data, whoever calls)
    if (!files.length) throw new ToolError('Name the file to upload.');
    for (const f of files) { let s = null; try { s = fs.statSync(f); } catch (e) { /* none */ } if (!s || !s.isFile()) throw new ToolError(`${f} ${s ? 'is a folder, not a file' : 'isn’t there'}.`); }
    const names = files.map((f) => path.basename(f)).join(', '), doc = await docFor(t, a), not = 'the file was given, so it wasn’t';
    await same(t, a, doc, not);
    const sig = a.sig || await sigOf(t, a.ref);
    const was = await page(t, `__cb.state(${JSON.stringify(a.ref)})`);
    if (was.off) throw new ToolError('That field is disabled now. Something else on the page has to be done first.');
    const session = await sessionOf(t, a.ref);
    if (was.file) {
      if (files.length > 1 && !was.many) throw new ToolError('That field takes one file at a time.');
      const f = session && (await framesOf(t)).find((x) => x.no === frameOfRef(a.ref)), before = t.url;
      const desc = await page(t, `__cb.describe(${JSON.stringify(a.ref)})`);
      const { result } = await t.cdp('Runtime.evaluate', { expression: `window.__cb.el(${JSON.stringify(a.ref)})`, contextId: f ? t.fworlds[f.frameId + '|pylon-tools'] : t.worlds['pylon-tools'] }, session);
      await same(t, a, doc, not, sig);
      await t.cdp('DOM.setFileInputFiles', { files, objectId: result.objectId }, session);
      return txt(`Put ${names} in ${desc}.${await settle(t, before)}`);
    }
    const p = await target(t, a), before = t.url;
    await POINTER.move(t, p.x, p.y, c.who);
    const chooser = await t.catchChooser(session);
    let got = null;
    try { POINTER.click(t, p.x, p.y); await press(t, a, doc, not, p, sig, {}); got = await chooser.wait(4000); } finally { if (!got) await chooser.end(); }
    if (!got) throw new ToolError(`${p.desc} didn't ask for a file. Read the page: it may have opened a menu or a box with the upload button in it.`);
    if (files.length > 1 && got.mode !== 'selectMultiple') { await chooser.end(); throw new ToolError('It takes one file at a time.'); }
    await t.cdp('DOM.setFileInputFiles', { files, backendNodeId: got.backendNodeId }, got.session);
    await chooser.end();
    return txt(`Gave ${names} to ${p.desc}.${await settle(t, before)}`);
  });

  def('wait', 'Wait some seconds, or until text or a CSS selector appears on the page.', Object.assign({
    seconds: { type: 'number', description: 'Seconds to wait, when not waiting for something. Up to 30.' },
    text: { type: 'string', description: 'Wait until this text is on the page.' },
    selector: { type: 'string', description: 'Wait until this CSS selector matches.' },
    timeout: { type: 'number', description: 'Most seconds to wait for text or selector. Default 10.' },
  }, TAB), [], async (a) => {
    const t = pick(a);
    if (!a.text && !a.selector) { const s = Math.min(30, Math.max(0, a.seconds || 1)); await sleep(s * 1000); return txt(`Waited ${s} s.`); }
    const until = Date.now() + Math.min(60, a.timeout || 10) * 1000;
    const what = JSON.stringify({ text: a.text, selector: a.selector });
    while (Date.now() < until) {
      let here = await pageMain(t, `__cb.present(${what})`).catch(() => false);
      if (!here) for (const f of await framesOf(t)) if (await inFrame(t, f, `__cb.present(${what})`).catch(() => false)) { here = true; break; }
      if (here) return txt(`Found ${a.text ? JSON.stringify(a.text) : a.selector}.`);
      await sleep(300);
    }
    throw new ToolError(`${a.text ? JSON.stringify(a.text) : a.selector} did not appear within ${Math.min(60, a.timeout || 10)} s.`);
  });

  def('javascript', 'Run JavaScript in the page’s own context, where its variables are visible. Top-level await works, and the value of the last expression comes back as JSON. For inspecting and debugging.', Object.assign({
    code: { type: 'string', description: 'JavaScript to run.' },
  }, TAB), ['code'], async (a) => {
    const t = pick(a); tabs.touch(t);
    const r = await t.cdp('Runtime.evaluate', { expression: String(a.code), awaitPromise: true, returnByValue: true, replMode: true, userGesture: true, timeout: 30000 });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new ToolError('Error: ' + ((d.exception && d.exception.description) || d.text));
    }
    const v = r.result;
    let out;
    if (v.type === 'undefined') out = 'undefined';
    else if (v.value !== undefined) out = typeof v.value === 'string' ? v.value : JSON.stringify(v.value, null, 2);
    else out = v.unserializableValue || v.description || v.type;
    return txt(clipText(String(out), 30000));
  });

  def('console', 'Read the page’s console messages and uncaught errors since it loaded.', Object.assign({
    only_errors: { type: 'boolean', description: 'Only errors.' },
    pattern: { type: 'string', description: 'Only messages containing this text.' },
    limit: { type: 'number', description: 'Most messages to return, newest last. Default 50.' },
    clear: { type: 'boolean', description: 'Empty the list after reading.' },
  }, TAB), [], async (a) => {
    const t = pick(a); tabs.touch(t);
    let logs = t.logs;
    if (a.only_errors) logs = logs.filter((l) => l.level === 'error');
    if (a.pattern) logs = logs.filter((l) => l.text.toLowerCase().includes(String(a.pattern).toLowerCase()));
    logs = logs.slice(-(a.limit || 50));
    if (a.clear) t.logs = [];
    return txt(logs.length ? logs.map((l) => `[${l.level}] ${l.text}`).join('\n') : 'No console messages' + (a.only_errors ? ' that are errors.' : '.'));
  });

  def('network', 'List the requests the page has made since it loaded: method, status, type, size and address. Pass request_id to get that response’s body; a page’s own data usually arrives in Fetch or XHR requests.', Object.assign({
    url_pattern: { type: 'string', description: 'Only requests whose address contains this.' },
    type: { type: 'string', description: 'Only this resource type, like "Fetch", "XHR", "Document", "Script".' },
    request_id: { type: 'string', description: 'Get the body of this request instead of the list.' },
    limit: { type: 'number', description: 'Most requests to list, newest last. Default 60.' },
    max_chars: { type: 'number', description: 'Longest body to return. Default 30000.' },
  }, TAB), [], async (a) => {
    const t = pick(a); tabs.touch(t);
    if (a.request_id) {
      const x = t.reqs.get(a.request_id);
      if (x && x.kept) throw new ToolError('That request was part of the user’s sign-in, so it isn’t shown.');
      let r;
      try { r = await t.cdp('Network.getResponseBody', { requestId: a.request_id }); }
      catch (e) { throw new ToolError(`No body for ${a.request_id}: ${e.message}. Bodies are kept only for recent requests on the current page.`); }
      let body = r.base64Encoded ? Buffer.from(r.body, 'base64') : Buffer.from(r.body, 'utf8');
      let s;
      if (x && x.mime && !/json|text|xml|javascript|html|csv/i.test(x.mime)) s = `(${x.mime} body, ${kb(body.length)}, not shown)`;
      else {
        s = body.toString('utf8');
        if (/^\s*[[{]/.test(s)) { try { s = JSON.stringify(JSON.parse(s), null, 2); } catch (e) { /* as is */ } }
        s = clipText(s, a.max_chars || 30000);
      }
      return txt(`${x ? `${x.method} ${x.url}\nHTTP ${x.status} · ${x.mime}` : a.request_id}\n\n${s}`);
    }
    let reqs = Array.from(t.reqs.values());
    if (a.url_pattern) reqs = reqs.filter((r) => r.url.includes(a.url_pattern));
    if (a.type) reqs = reqs.filter((r) => r.type.toLowerCase() === String(a.type).toLowerCase());
    const total = reqs.length;
    reqs = reqs.slice(-(a.limit || 60));
    const fmt = (r) => `${r.id}  ${r.method} ${r.failed ? 'FAILED ' + r.failed : r.status || '…'}  ${r.type || '?'}  ${r.size ? kb(r.size) : ''}  ${r.url.length > 200 ? r.url.slice(0, 200) + '…' : r.url}${r.post ? `\n    body: ${r.post.slice(0, 300)}` : ''}`;
    return txt(reqs.length ? `${total} requests${total > reqs.length ? `, newest ${reqs.length} shown` : ''}:\n` + reqs.map(fmt).join('\n') : 'No requests recorded for this page yet.');
  });

  def('http_request', 'Send an HTTP request to test an API or endpoint, and get the status, headers, timing and body. By default it carries the browser’s cookies, so it is signed in wherever the user is signed in.', {
    url: { type: 'string', description: 'Full address, like https://api.example.com/v1/items or localhost:3000/health.' },
    method: { type: 'string', description: 'GET (default), POST, PUT, PATCH, DELETE, HEAD or OPTIONS.' },
    headers: { type: 'object', description: 'Request headers, like {"Authorization": "Bearer …"}.', additionalProperties: { type: 'string' } },
    body: { type: 'string', description: 'Request body. JSON text is sent as application/json unless headers say otherwise.' },
    use_browser_session: { type: 'boolean', description: 'Send the browser’s cookies. Default true.' },
    tab_id: { type: 'string', description: 'Send the cookies of this tab’s site sign-in, like "t2": for a second account of a site, which keeps its own. Default: the shared sign-ins.' },
    follow_redirects: { type: 'boolean', description: 'Default true.' },
    timeout: { type: 'number', description: 'Seconds. Default 30.' },
    max_chars: { type: 'number', description: 'Longest body to return. Default 20000.' },
  }, ['url'], httpRequest);

  /* ---------- The vault ---------- */
  const itemLine = (i) => `${i.id} · ${i.kindName} · ${i.title}${i.site ? ` (for ${i.site})` : ''} · has ${i.fields.join(', ') || 'nothing filled in'}`;

  def('vault_list', 'List what is in the user’s vault: sign-ins, cards, addresses, personal info and notes. You get names and which fields each item has, never the values. Items that fit the current page are marked.', Object.assign({}, TAB), [], async (a) => {
    if (!vault) throw new ToolError('The vault is not available.');
    const t = pick(a);
    const host = hostOf(t.url);
    let items;
    try { items = vault.forAgent(host); } catch (e) { throw new ToolError(e.message); }
    if (!items.length) return txt('The vault is empty. The user can add items in Settings › Vault, or you can offer to save what they type with vault_offer_save.');
    const fit = items.filter((i) => i.matches && i.kind === 'login');
    return txt(`${items.length} item${items.length === 1 ? '' : 's'} in the vault${host ? ` (this page is ${host})` : ''}:\n` + items.map((i) => itemLine(i) + (i.kind === 'login' && i.matches ? '  ← fits this page' : '')).join('\n')
      + (fit.length ? '' : host ? `\nNo saved sign-in for ${host}.` : '') + '\nFill one with vault_fill. Sign-ins only fill on their own site.');
  });

  def('vault_fill', 'Fill a vault item into the form on the page. The browser puts the values in itself, so you never see them; the user may be asked first. Without fields, it finds the right fields by itself; or map field names to refs from read_page, like {"username": "ref_4", "password": "ref_5"}. Afterwards submit the form as usual (click or key Enter).', Object.assign({
    item_id: { type: 'string', description: 'The item, from vault_list, like "v3a9f0c".' },
    fields: { type: 'object', description: 'Optional: which ref each field of the item goes into.', additionalProperties: { type: 'string' } },
  }, TAB), ['item_id'], async (a, ctx) => {
    if (!vault) throw new ToolError('The vault is not available.');
    const t = pick(a); tabs.touch(t);
    let item;
    try { item = vault.get(String(a.item_id)); } catch (e) { throw new ToolError(`No vault item ${a.item_id}. Use vault_list.`); }
    if (item.kind === 'note') throw new ToolError('Secure notes can’t be filled into pages.');
    const host = hostOf(t.url);
    if (item.kind === 'login' && !sameSite(host, item.site) && !(a.sister && a.made && ctx && ctx.user)) throw new ToolError(`That sign-in is for ${item.site}, and this page is ${host || 'not a website'}. Sign-ins only fill on their own site.`);
    // What goes where: fields named by the agent, or the browser's own reading of the form.
    const inputs = await page(t, '__cb.inputs()');
    const plan = [];
    const used = new Set();
    if (a.fields && typeof a.fields === 'object') {
      for (const [key, ref] of Object.entries(a.fields)) {
        const inp = inputs.find((x) => x.ref === ref);
        if (!inp) throw new ToolError(`${ref} isn’t a field that can be filled. Read the page again for fresh refs.`);
        const field = KINDS[item.kind].fields.find((f) => f[0] === key);
        if (!field) throw new ToolError(`A ${KINDS[item.kind].name.toLowerCase()} has no field “${key}”. It has ${KINDS[item.kind].fields.map((f) => f[0]).join(', ')}.`);
        const g = { username: 'username', password: 'password', number: 'cc-number', cvc: 'cc-csc', exp: 'cc-exp', phone: 'tel', first: 'given-name', last: 'family-name', birthday: 'bday', company: 'organization' }[key] || (item.kind === 'card' && key === 'name' ? 'cc-name' : key);
        plan.push({ inp, value: valueFor(item, g, inp) || item.fields[key], key });
      }
    } else {
      const splitPhone = inputs.some((x) => guess(x) === 'tel-cc');
      for (const inp of inputs) {
        let g = guess(inp);
        if (g === 'new-password' && a.made && ctx && ctx.user) g = 'password'; // a sign-up's own new password (pyl web new-password), both boxes
        if (!g || g === 'new-password' || g === 'otp') continue;
        const value = valueFor(item, g, Object.assign({}, inp, { splitPhone }));
        if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value[0])) continue;
        if (used.has(g) && g !== 'password') continue;
        used.add(g);
        plan.push({ inp, value, key: g });
      }
    }
    if (!plan.length) throw new ToolError('Couldn’t tell which fields on this page the item goes into. Read the page and pass fields, like {"username": "ref_4", "password": "ref_5"}.');
    if (settings && !(ctx && ctx.user)) { // filling in from the vault always asks; the user's own click needs no card
      const ok = await approve({ kind: 'vault', who: ctx.who, host: '', ask: `Fill in your ${KINDS[item.kind].name.toLowerCase()} “${item.title}”?`, what: `On ${host || 'this page'}`, yes: 'Fill in', no: 'Don’t fill' });
      if (!ok) throw new ToolError('The user said no to filling that. Ask them how they would like to go on.');
    }
    const done = [], shut = t.vaultFilled;
    // No picture of the page from before the first box is filled (one taken between two would show it).
    // ('login': only a password, which its box hides. The user's own phone may go on with that page: phone-page.js.)
    if (item.kind !== 'login' || plan.some((p) => p.key === 'password')) t.vaultFilled = item.kind === 'login' && (!shut || shut === 'login') ? 'login' : true;
    for (const p of plan) {
      const ok = await page(t, `__cb.fill(${JSON.stringify(p.inp.ref)}, ${JSON.stringify(p.value)})`);
      if (ok) {
        done.push(`${p.key} → ${p.inp.ref} (${p.inp.desc})`);
        // Blank it out of later tool output: secrets always, other details when long enough to be
        // unmistakable (not a month or a year).
        const secret = ['password', 'cc-number', 'cc-csc', 'number', 'cvc'].includes(p.key);
        if (!Array.isArray(p.value) && String(p.value).length >= (secret ? 3 : 6)) secrets.add(String(p.value));
      }
    }
    if (!done.length && !shut) t.vaultFilled = false;
    vault.touch(item.id);
    return txt(done.length ? `Filled ${done.length} field${done.length === 1 ? '' : 's'} from “${item.title}”:\n${done.join('\n')}\nThe values aren’t shown to you. Submit the form when you’re ready.` : 'Nothing could be filled: none of the fields took a value.');
  });

  def('vault_offer_save', 'Ask the user whether to save what they typed into the form on this page (a sign-in, card, address or personal details) to their vault. The browser reads the fields itself; you never see the values. Use it when the user has just filled in details worth keeping.', Object.assign({
    refs: { type: 'array', items: { type: 'string' }, description: 'Optional: only these fields, as refs from read_page.' },
  }, TAB), [], async (a, ctx) => {
    if (!vault || !offerSave) throw new ToolError('The vault is not available.');
    const t = pick(a); tabs.touch(t);
    const r = await offerSave(t, a.refs, ctx.who);
    return txt(r);
  });

  /* ---------- Memory ---------- */
  def('memory_read', 'Read what the user’s browser remembers: notes for everything, and notes for a site (the current page’s site unless given). Every agent the user uses shares this memory. Read it at the start of a task.', Object.assign({
    site: { type: 'string', description: 'A site like github.com. Defaults to the current page’s site.' },
  }, TAB), [], async (a) => {
    if (!memory) throw new ToolError('Memory is not available.');
    let host = a.site;
    if (!host) { const t = tabs.active; host = t ? hostOf(t.url) : ''; }
    const text = memory.text(host, true);
    const sites = memory.sites();
    return txt((text || `Nothing remembered yet${host ? ` for everything or for ${hostOf(host)}` : ''}.`)
      + (sites.length ? `\n\nSites with their own memory: ${sites.join(', ')}` : ''));
  });

  def('memory_add', 'Remember something for next time: a durable fact or preference that would help with later tasks, like where a report lives on a site or how the user likes results. One fact per call, in a plain sentence. Not for passwords or other secrets.', {
    text: { type: 'string', description: 'The fact, in a sentence.' },
    site: { type: 'string', description: 'A site like github.com if it only matters there; leave out for everything.' },
  }, ['text'], async (a, ctx) => {
    if (!memory) throw new ToolError('Memory is not available.');
    if (settings && !settings.get('memoryAgents')) throw new ToolError('The user has turned off agents adding to memory. Tell them what you would remember instead.');
    if (/password|passcode|\bcvv\b|\bcvc\b|card number|one-time code/i.test(a.text) && /\d{4,}|[:=]/.test(a.text)) throw new ToolError('That looks like a secret. Secrets belong in the vault, not in memory.');
    try {
      const m = memory.add(a.site || 'all', a.text, ctx.who || 'an agent');
      return txt(`Remembered (${m.id}) for ${m.scope === 'all' ? 'everything' : m.scope}: ${m.text}`);
    } catch (e) { throw new ToolError(e.message); }
  });

  def('memory_forget', 'Forget a memory that is wrong or out of date, by its id from memory_read.', {
    id: { type: 'string', description: 'Like "m3f9a1c".' },
  }, ['id'], async (a) => {
    if (!memory) throw new ToolError('Memory is not available.');
    try { memory.remove(String(a.id)); } catch (e) { throw new ToolError(e.message); }
    return txt(`Forgot ${a.id}.`);
  });

  // Standard MCP hints, so agents can let reading tools run without asking and ask before the rest.
  const READ = { readOnlyHint: true, openWorldHint: false };
  const MOVE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
  const ACT = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };
  const HINTS = {
    tabs_list: ['List tabs', READ], read_page: ['Read page', READ], find: ['Find on page', READ], get_text: ['Get page text', READ],
    screenshot: ['Screenshot', READ], wait: ['Wait', READ], console: ['Read console', READ], network: ['Read network', READ],
    navigate: ['Navigate', MOVE], tab_new: ['New tab', MOVE], tab_select: ['Switch tab', MOVE], tab_close: ['Close tab', MOVE],
    scroll: ['Scroll', MOVE], hover: ['Hover', MOVE],
    upload: ['Upload files', ACT], click: ['Click', ACT], type: ['Type', ACT], key: ['Press keys', ACT], set_value: ['Set field', ACT],
    javascript: ['Run JavaScript', ACT], http_request: ['HTTP request', ACT],
    vault_list: ['List vault', READ], vault_fill: ['Fill from vault', ACT], vault_offer_save: ['Offer to save', MOVE],
    memory_read: ['Read memory', READ], memory_add: ['Remember', MOVE], memory_forget: ['Forget memory', ACT],
  };
  // Tools that may be used while the browser's own page is showing: they don't touch it.
  const ANY_PAGE = new Set(['tabs_list', 'tab_new', 'tab_select', 'tab_close', 'navigate', 'http_request', 'wait', 'memory_read', 'memory_add', 'memory_forget', 'vault_list']);
  const byName = new Map(list.map((d) => [d.name, d]));
  return {
    list: list.map(({ name, description, inputSchema }) => {
      const [title, hints] = HINTS[name] || [name, ACT];
      return { name, title, description, inputSchema, annotations: Object.assign({ title }, hints) };
    }),
    async call(name, args, ctx) {
      const d = byName.get(name);
      const c = ctx || {};
      const a = args || {};
      if (!d) return { content: txt(`There is no tool called ${name}.`), isError: true };
      try {
        // (vault_fill by the user's own click on the card: c.user)
        if (!c.user && (!ANY_PAGE.has(name) || ['navigate', 'wait', 'tab_close'].includes(name))) {
          let t = null;
          try { t = a.tab_id ? tabs.get(a.tab_id) : tabs.active; } catch (e) { /* none */ }
          if (t && t.private) throw new ToolError('The user is signing in on this page. Nobody reads or uses it until they’re in.');
        }
        if (!ANY_PAGE.has(name)) {
          let t = null;
          try { t = a.tab_id ? tabs.get(a.tab_id) : tabs.active; } catch (e) { /* none */ }
          if (t && internal(t.wc.getURL()) && !t.isNewTab()) throw new ToolError(`${t.id} is the browser’s own ${t.title || 'settings'} page. Agents can’t read or use it. Open a website with navigate or tab_new.`);
          if (t && t.isNewTab() && name !== 'screenshot') throw new ToolError(`${t.id} is a new tab with nothing on it yet. Open a website with navigate first.`);
        }
        const content = await d.run(a, c);
        for (const p of content) if (p.type === 'text') p.text = redact(p.text);
        return { content };
      } catch (e) { return { content: txt(redact(e instanceof ToolError ? e.message : `${name} failed: ${e.message}`)), isError: true }; }
    },
    tabOf: (args) => { try { return pick(args || {}); } catch (e) { return null; } },
    // A secret on the page, read by Pylon to keep in the vault; from then on it's blanked out of
    // every tool's output, and the page can't be captured (as after filling from the vault).
    readSecret: async (t, ref) => {
      // A Copy button: Pylon presses it and takes the key from the clipboard (what it copies is
      // the key, even when the page shows it masked), then puts back what was there. Else (or
      // when nothing was copied), the field or text itself, or the one key beside the button.
      let v = '';
      const doc = await docFor(t, { ref }), not = 'the secret was read, so it wasn’t';
      await same(t, { ref }, doc, not);
      const sig = await sigOf(t, ref);
      const button = await page(t, `(() => { const e = __cb.el(${JSON.stringify(ref)}); return !!e && (/^(BUTTON|A)$/.test(e.tagName) || /^(button|link)$/.test(e.getAttribute('role') || '')); })()`);
      if (button) {
        const before = (await clipboard.readText()) || ''; // a promise in this Electron
        clipboard.clear();
        try {
          await show(t);
          try { t.wc.focus(); } catch (e) { /* copying may still work */ }
          const p = await target(t, { ref });
          await press(t, { ref }, doc, not, p, sig, {});
          let got = '';
          for (let i = 0; i < 20 && !got; i++) { await sleep(100); got = String((await clipboard.readText()) || '').trim(); }
          if (/^\S{12,}$/.test(got)) v = got;
        } finally { if (before) clipboard.writeText(before); else clipboard.clear(); }
      }
      if (!v) { await same(t, { ref }, doc, not); v = await page(t, `__cb.secret(${JSON.stringify(ref)})`); }
      if (v && String(v).length >= 4) secrets.add(String(v));
      t.vaultFilled = true;
      return v;
    },
    redact, // without what the vault filled in since Pylon started, and what looks like a key
    inPage: page,
    // A control's own words (asking the user about a click by ref), and what Enter would press.
    labelOf: (t, ref) => page(t, `__cb.label(${JSON.stringify(ref)})`).catch(() => null),
    docNow, docRead,
    enterPresses: (t, ref) => page(t, `__cb.enter(${JSON.stringify(ref || '')})`).catch(() => null),
  };
}

// What keys look like (used above, by redact).
const KEYLIKE = /\b(?:sbp_|sb_secret_|sk-(?:proj-|ant-)?|sk_live_|sk_test_|rk_live_|rk_test_|whsec_|ghp_|gho_|ghs_|ghu_|github_pat_|glpat-|xox[abposr]-|AIza|ya29\.|npm_|pypi-|shpat_|shpss_|dop_v1_|hf_|vercel_|lin_api_|pk_live_|key-)[A-Za-z0-9_\-.]{16,}|\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
module.exports = { makeTools, KEYLIKE };
