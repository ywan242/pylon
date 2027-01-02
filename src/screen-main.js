'use strict';
const path = require('path');
const SCREEN = require('./screen');
const { AREA_HELP } = require('./pylon');
const { server } = require('./where');
const fs = require('fs');
const { nativeImage } = require('electron');
const SHUT = require('./shut');
const SCR = require('./screens');
// Handed in (main.js, give):
//   comments-main: ownPage
//   ground: isTask kindOf param wsOfTask wsNow wsFor cap1
//   main: conns workspaces pylon
//   tabs-main: connOfTab
//   taskview-main: taskPages
//   voice-main: viewLine voicePhoneNow
//   window-main: usedThere
//   workspaces-main: pageWs seesEvery usable
let isTask, kindOf, conns, param, connOfTab, workspaces, pageWs, wsOfTask, wsNow, viewLine, ownPage, voicePhoneNow, seesEvery,
  usable, wsFor, usedThere, pylon, cap1, taskPages;
function take(o) {
  ({ isTask = isTask, kindOf = kindOf, conns = conns, param = param, connOfTab = connOfTab, workspaces = workspaces,
    pageWs = pageWs, wsOfTask = wsOfTask, wsNow = wsNow, viewLine = viewLine, ownPage = ownPage, voicePhoneNow = voicePhoneNow,
    seesEvery = seesEvery, usable = usable, wsFor = wsFor, usedThere = usedThere, pylon = pylon, cap1 = cap1,
    taskPages = taskPages } = o);
}

/* pyl screen: what the user has open and selected, for an agent that asks (src/screen.js). */
const screenSaw = new Map(); // task id → { at, said, pages }: when the user last wrote to it
const SEEN_KINDS = new Set(['task', 'notes', 'note', 'sheets', 'file', 'files', 'calendar', 'designs', 'design', 'dashboards', 'dashboard', 'videos', 'video', 'app', 'web']);
// The pages that count, first the likeliest: what's beside the conversation or in front, the last
// page before the conversation, and the conversation itself.
function screenTabs() {
  const live = (x) => x && !x.away && !x.wc.isDestroyed();
  const t = tabs && tabs.active;
  if (!live(t)) return [];
  if (!isTask(t)) return [{ t, at: 'in front' }];
  const side = pane && pane.open && pane.owner === t.id ? tabs.get(pane.tab) : null;
  const last = tabs.all().filter((x) => x !== side && live(x) && x.shownAt && SEEN_KINDS.has(kindOf(x)) && !isTask(x)).sort((a, b) => b.shownAt - a.shownAt)[0];
  return [live(side) && { t: side, at: 'beside the conversation' }, last && { t: last, at: 'open before the conversation' }, { t, at: 'the conversation in front' }].filter(Boolean);
}
// Whose a page is: its workspace; a website's connection. loose: a website that isn't a connection.
// every: it shows more than one workspace's things (Files over all of them, Assistant's conversation).
function screenWhose(t) {
  const k = kindOf(t), task = conns.task(isTask(t) ? param(t, 'id') : param(t, 'task') || param(t, 'for'));
  const c = SEEN_KINDS.has(k) && k !== 'web' ? null : connOfTab(t); // (a website's, or the one a connection's page is of)
  const loose = k === 'web' && !c, of = k === 'files' && conns.task(param(t, 'of'));
  // A sheet by its path: the workspace whose folder it's in. A website or an app: where the user last went to it.
  const f = k === 'file' || k === 'sheets' ? param(t, 'sheet') || param(t, 'file') : '';
  const at = f && workspaces.list().find((w) => f.startsWith(workspaces.dir(w.id) + path.sep));
  return { kind: k, conn: c ? c.id : '', loose, every: !!((of && of.assistant) || (isTask(t) && task && task.assistant)), mine: isTask(t) && task ? task.id : '',
    ws: at ? at.id : pageWs(t) || (loose ? t.shownWs || '' : task && k !== 'web' ? wsOfTask(task) : (k === 'app' && t.shownWs) || wsNow()) };
}
function screenLook() {
  return Promise.all(screenTabs().map(async ({ t, at }) => {
    const p = Object.assign({ tab: t.id, at, line: viewLine(t), sel: null }, screenWhose(t));
    // A website by its name and address: the site and path; only the site when it isn't a connection.
    // Never what follows (a ? or a #), nor a name and password in it.
    if (p.kind === 'web' && !t.private) {
      let u = null;
      try { u = new URL(t.wc.getURL()); } catch (e) { /* none yet */ }
      const c = conns.get(p.conn);
      p.line = `the web page “${String(t.title || '').slice(0, 120)}”${u && u.host ? ` (${u.host}${p.loose ? '' : u.pathname})` : ''}${c ? ` of the ${c.name} connection` : ''}`;
    }
    const P = ownPage(t, p.kind);
    if (P) {
      p.how = String(P.how || '').split(/ The (?:element|part) (?:is|names) /)[0]; // (how to change it; the rest is about comments)
      if (P.title) p.name = P.title;
      if (P.item && ['note', 'sheet', 'file', 'design', 'dashboard', 'video'].includes(P.kind)) p.line = `the ${P.kind} “${P.title}”`;
    }
    if (!SEEN_KINDS.has(p.kind) || t.manual || t.private) return p;
    p.sel = await SCREEN.read(t.wc, !['web', 'app'].includes(p.kind), t.vaultFilled);
    // Files, with a file open beside the list: what's selected in the file.
    const f = p.sel && p.sel.tab && tabs.get(p.sel.tab);
    if (f && f.filesOf === t.id && !f.wc.isDestroyed()) {
      const s = await SCREEN.read(f.wc, true);
      if (s) p.sel = Object.assign(s, { where: [s.where, `in ${p.sel.what.replace(/^the open file /, '')}`].filter(Boolean).join(', ') });
      p.file = f.id;
      p.fileWho = screenWhose(f);
    }
    return p;
  }));
}
// The user writes to an agent: what's selected now is kept for it, should it ask.
function screenKeep(task, text) {
  if (!task) return;
  if (voicePhoneNow()) { screenPhone(task); return; }
  const o = { at: Date.now(), said: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 80), pages: screenLook().catch(() => []) };
  screenSaw.delete(task.id); screenSaw.set(task.id, o);
  while (screenSaw.size > 8) screenSaw.delete(screenSaw.keys().next().value);
}
// They wrote from their phone: nothing is kept, as they weren't looking at the Mac.
function screenPhone(task) { screenSaw.set(task.id, { phone: true }); }
// Whether an agent may know what's on a page, judged as it asks. 'words': only what's selected (a
// website that isn't a connection: an agent has no other way to it); 'name': only which page it is
// (Settings, a connection's page).
function screenMay(p, ctx) {
  const all = seesEvery(conns.task(ctx.task || '')) && !ctx.ws;
  if (p.conn) { const c = conns.get(p.conn); return c && usable(c, ctx) ? (p.kind === 'web' ? 'all' : 'name') : ''; }
  if (!SEEN_KINDS.has(p.kind)) return ['home', 'settings'].includes(p.kind) ? 'name' : '';
  if (!all && ((p.every && p.mine !== ctx.task) || p.ws !== wsFor(ctx))) return '';
  if (p.fileWho && !screenMay(p.fileWho, ctx)) return ''; // the file open beside Files' list, by its own workspace
  return p.loose ? 'words' : 'all';
}
async function screenCmd(argv, who, ctx) {
  const a = argv.slice(), take = (k) => { const i = a.indexOf(k); if (i < 0) return false; a.splice(i, 1); return true; };
  const now = take('--now'), shot = take('--shot'), sel = take('selection');
  const n = a.length ? Number(a.shift()) : 0;
  if (a.length || !Number.isInteger(n) || n < 0 || (shot && sel) || (n && !shot && !sel)) return { out: AREA_HELP.screen, code: 64 };
  if (usedThere()) return { out: 'The user is on another device now, so what’s open there isn’t known here. Ask them (pyl ask).', code: 3 };
  const last = screenSaw.get(ctx.task || ''), saw = !now && last && !last.phone && last;
  const pages = await (saw ? saw.pages : screenLook());
  if (!pages.length) return { out: 'Nothing is open in Pylon.', code: 0 };
  const may = pages.map((p) => screenMay(p, ctx));
  const when = saw ? `When they wrote “${saw.said}” (${new Date(saw.at).toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', ...(new Date(saw.at).toDateString() === new Date().toDateString() ? {} : { month: 'short', day: 'numeric' }) })})` : last && last.phone ? `They wrote from their phone. On the ${server ? 'server' : 'Mac'}, now` : 'Now';
  if (n > pages.length) return { out: `There are ${pages.length} pages: pyl screen lists them.`, code: 64 };
  const no = 'That page isn’t one you can see: it’s of another workspace, or private. Ask the user about it.';
  const name = 'That’s a page of Pylon’s own: which one it is is all there is to see (pyl screen). Ask the user about it.';
  const why = (m) => (m === 'words' ? 'That website isn’t one of the connections here, so there’s only what’s selected on it (pyl screen selection).' : m === 'name' ? name : no);
  if (sel) {
    // One picked cell is where the grid's cursor stands, always there: a real selection goes first.
    const real = (p) => p.sel && !/^the cell /.test(p.sel.what);
    const has = pages.map((p, i) => i).filter((i) => may[i] && pages[i].sel);
    const i = n ? n - 1 : [...has.filter((x) => real(pages[x])), ...has][0];
    if (n && (!may[i] || may[i] === 'name')) return { out: why(may[i]), code: 77 };
    if (i === undefined || !pages[i].sel) return { out: `${when}, nothing was selected${n ? ' on that page' : ''}. pyl screen says what’s open; --shot takes a picture.`, code: 0 };
    const p = pages[i];
    return { out: `${when}, on ${p.line}:\n${SCREEN.give(p.sel, path.join(pylon.taskDir(ctx.task || ''), 'Selected'), p.name || 'Selection')}${p.how ? `\n\n${p.how}` : ''}`, code: 0 };
  }
  if (shot) {
    const ok = pages.map((p, i) => i).filter((i) => may[i] === 'all');
    const i = n ? n - 1 : ok.find((x) => pages[x].sel && pages[x].kind !== 'task') ?? ok[0];
    if (i === undefined || may[i] !== 'all') return { out: why(i === undefined ? may[0] : may[i]), code: 77 };
    const p = pages[i], t = tabs.get(p.tab);
    if (!t || t.wc.isDestroyed()) return { out: 'That page was closed. pyl screen --now says what’s open.', code: 3 };
    // The page may be another by now, and again once it's pictured: whose it is, as it is.
    const f = p.file && tabs.get(p.file), at = f && f.filesOf === t.id && !f.wc.isDestroyed() ? f : t;
    const shut = () => (t.wc.isDestroyed() || at.wc.isDestroyed() ? 'That page was closed.'
      : [t, at].some((x) => screenMay(screenWhose(x), ctx) !== 'all') ? no
        : t.private || at.private ? 'The user is signing in on that page, so there’s no picture of it.'
          : t.vaultFilled || t.manual ? 'Pylon filled in something private on that page, or the user took it over, so there’s no picture of it now.' : '');
    if (shut()) return { out: shut(), code: 77 };
    const keyed = async () => await pylon.keyOn(t) || (at !== t && await pylon.keyOn(at)); // (a key Pylon made: made-keys.js)
    const url = at.wc.getURL(), had = await keyed(), img = had ? null : await screenShot(at), key = had || await keyed();
    if (key) return { out: `That page ${key}, so there’s no picture of it.`, code: 77 };
    if (shut()) return { out: shut(), code: 77 };
    if (at.wc.getURL() !== url) return { out: 'The page changed while it was being pictured. Try again.', code: 4 };
    if (!img) return { out: 'The page couldn’t be pictured. Try again, or pyl screen selection for what’s selected.', code: 1 };
    const dir = path.join(pylon.taskDir(ctx.task || ''), 'Shots'), file = path.join(dir, `Screen ${Date.now().toString(36)}.png`);
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, img, { flag: 'wx' });
    return { out: `${cap1(p.line)}, as it is now: ${file}\nRead that file to see it.`, code: 0 };
  }
  const list = pages.map((p, i) => (may[i] ? `${i + 1}. ${cap1(p.at)}: ${p.line}.${may[i] === 'name' ? '' : `\n   ${SCREEN.summary(p.sel)}`}` : `${i + 1}. ${cap1(p.at)}: a page you can’t see (another workspace’s, or private).`));
  const any = pages.some((p, i) => may[i] && p.sel);
  return { out: `${when}:\n${list.join('\n')}\n\n${any ? 'pyl screen selection [<n>] gives what’s selected. ' : ''}${may.includes('all') ? 'pyl screen --shot [<n>] takes a picture of the page.' : ''}`.trim(), code: 0 };
}
// Other agents' cards in a conversation are for the user: painted over in an agent's picture of it, where
// they were before it was taken and after. (pyl screen selection leaves them out: screen.js.)
const cardsAt = (t) => (!t.isInternal() ? Promise.resolve([]) : t.wc.executeJavaScript('[...document.querySelectorAll(".needc, .needsaid")].map((x) => { const r = x.getBoundingClientRect(); return [r.left / innerWidth, r.top / innerHeight, r.right / innerWidth, r.bottom / innerHeight]; })'));
const GRAY = Buffer.from([0x80, 0x80, 0x80, 0xff]);
function cover(img, spots) {
  if (!spots.length) return img;
  const one = nativeImage.createFromBuffer(img.toPNG()), { width: w, height: h } = one.getSize(), b = Buffer.from(one.toBitmap());
  for (const [l, t, r, d] of spots) {
    const x = Math.max(0, Math.floor(l * w) - 2), n = Math.min(w, Math.ceil(r * w) + 2) - x;
    for (let y = Math.max(0, Math.floor(t * h) - 2); n > 0 && y < Math.min(h, Math.ceil(d * h) + 2); y++) b.fill(GRAY, (y * w + x) * 4, (y * w + x + n) * 4);
  }
  return nativeImage.createFromBitmap(b, { width: w, height: h });
}
// A page as it's drawn, at most 1600 wide; one that isn't on screen is drawn by the debugger.
async function screenShot(t) {
  const none = () => nativeImage.createEmpty(), late = (p, ms) => Promise.race([p.catch(none), new Promise((r) => setTimeout(r, ms, none()))]);
  const spots = await cardsAt(t);
  await SHUT.draws(SCR.here.win);
  let img = await late(t.wc.capturePage(), 3000);
  if (img.isEmpty()) {
    const r = await Promise.race([Promise.resolve().then(() => t.cdp('Page.captureScreenshot', { format: 'png' })).catch(() => null), new Promise((r2) => setTimeout(r2, 8000, null))]);
    if (r && r.data) img = nativeImage.createFromBuffer(Buffer.from(r.data, 'base64'));
  }
  if (img.isEmpty()) return null;
  img = cover(img, spots.concat(await cardsAt(t)));
  if (img.getSize().width > 1600) img = img.resize({ width: 1600, quality: 'good' });
  return img.toPNG();
}
// The page of a Pylon in the cloud can show its paper key: its words go to no AI, whatever it shows now.
const ownKeys = (t) => [t.url, t.wc.getURL()].some((u) => /^browser:\/\/cloud(?:[/?#]|$)/i.test(String(u || '')));
async function onScreen(text) {
  const t = tabs && tabs.active;
  if (!t) return 'Nothing is open in Pylon.';
  const w = workspaces.list().find((x) => x.id === wsNow());
  const lines = [`Workspace: ${w ? w.name : wsNow()}.`, `In front: ${viewLine(t)}.`];
  const side = isTask(t) && pane && pane.open && pane.owner === t.id ? tabs.get(pane.tab) : null;
  if (side && !side.wc.isDestroyed()) lines.push(`Beside it: ${viewLine(side)}.`);
  const ft = isTask(t) ? conns.task(param(t, 'id')) : null;
  const pgs = ft ? (({ pages, earlier }) => pages.concat(earlier.slice(0, 12)))(taskPages(ft)) : [];
  if (pgs.length) lines.push(`The task's pages (shown one at a time beside it${pane && pane.owner === t.id && !pane.open ? '; the panel is hidden now' : ''}): ${pgs.map((p) => `${p.name}${p.title ? ' – ' + p.title : ''}`).join('; ')}.`);
  if (!text) return lines.join('\n');
  // A task's own words come from task_show; any other page, from the page.
  for (const [label, x] of [['The page in front says', isTask(t) ? null : t], ['The page beside it says', side]]) {
    if (!x || x.wc.isDestroyed() || x.private || ownKeys(x)) continue;
    const s = await x.wc.executeJavaScript('document.body ? document.body.innerText : ""').catch(() => '');
    if (String(s).trim()) lines.push(`${label}:\n${String(s).replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000)}`);
  }
  return lines.join('\n');
}

module.exports = { take,
  screenSaw, SEEN_KINDS, screenWhose, screenKeep, screenPhone, screenMay, screenCmd, screenShot, onScreen };
