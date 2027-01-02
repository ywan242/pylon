'use strict';
const path = require('path');
const { Share, parseLink } = require('./share');
const { app, clipboard } = require('electron');
const fs = require('fs');
const SHS = require('./sheet-share');
const { mergeText } = require('./merge-text');
const NF = require('./note-files');
const { makeAppShare } = require('./app-share');
const { makeCatalog } = require('./catalog');
const SHUT = require('./shut');
const { parseInvite, OLD_RELAY } = require('./link');
const SHARE = require('./shared');
const SCR = require('./screens');
const USE = require('./usage');
const GID = require('./google-id');
const ACCOUNT = require('./account-main');
const THEIRS = require('./theirs');
const PLACE = require('./visit-place');
const PV = require('./phone-view');
const crypto = require('crypto');
// Handed in (main.js, give):
//   asks-main: prompt answer
//   attach-main: attachedMoved
//   connections-main: openConn
//   export-main: designOut noteOut theirSheetOut
//   ground: RELAY wsNow pushState sendPages kindOf send param taskName
//   layout-main: paneNow
//   made-main: appOpened openNote openDesign inWelcome
//   mail-main: mailNow
//   main: settings conns workspaces apps devices visits guests
//   messages-main: replyTask
//   projects-main: openProject
//   state-main: thereFrom
//   tabs-main: openSettings
//   things-main: sheetsConn openSheet
//   window-main: usedThere openAgain toast bringUp
//   workspaces-main: bundle switchWs
let settings, RELAY, bundle, conns, prompt, wsNow, switchWs, workspaces, apps, pushState, appOpened, sendPages, usedThere,
  sheetsConn, kindOf, openConn, openSheet, openNote, openDesign, openAgain, devices, toast, bringUp, send, visits, paneNow,
  guests, openProject, answer, inWelcome, openSettings, thereFrom, param, designOut, noteOut, theirSheetOut, taskName,
  replyTask, mailNow, attachedMoved;
function take(o) {
  ({ settings = settings, RELAY = RELAY, bundle = bundle, conns = conns, prompt = prompt, wsNow = wsNow, switchWs = switchWs,
    workspaces = workspaces, apps = apps, pushState = pushState, appOpened = appOpened, sendPages = sendPages,
    usedThere = usedThere, sheetsConn = sheetsConn, kindOf = kindOf, openConn = openConn, openSheet = openSheet,
    openNote = openNote, openDesign = openDesign, openAgain = openAgain, devices = devices, toast = toast, bringUp = bringUp,
    send = send, visits = visits, paneNow = paneNow, guests = guests, openProject = openProject, answer = answer,
    inWelcome = inWelcome, openSettings = openSettings, thereFrom = thereFrom, param = param, designOut = designOut,
    noteOut = noteOut, theirSheetOut = theirSheetOut, taskName = taskName, replyTask = replyTask, mailNow = mailNow,
    attachedMoved = attachedMoved } = o);
}

/* ---------- Sharing (share.js): Sheets and Notes say what they share; the rest is here ---------- */
let share = null;
const shareNow = () => share;
let appShare, catalog = null; // apps shared over the relay (app-share.js)
const appShareNow = () => appShare;
const catalogNow = () => catalog;
// An app made in this Pylon, and nobody else's: not shared with the user, nor by them, nor from the catalog. Not known yet: no.
const madeHere = (ws, cmd) => !!(share && appShare && catalog) && !appShare.isGuest(ws, cmd) && !catalog.mark(ws, cmd) && !share.find('apps', ws, cmd);
const shareBy = (by) => (!by || by === 'You' ? '' : by);
// A sheet is shared by its name in its workspace's Sheets.
function sheetItem(B, file) { const rel = path.relative(B.sheets.dir, String(file || '')); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.includes(path.sep) ? rel : ''; }
function startSharing() {
  // Pylon's own relay unless you name another (Settings › Sharing).
  share = new Share(path.join(app.getPath('userData'), 'share'), { relay: () => process.env.PYLON_RELAY || settings.get('shareRelay') || RELAY, me: () => ({ name: settings.get('yourName') }) });
  share.register('sheets', {
    label: 'Sheet',
    title: (ws, item) => item.replace(/\.[^.]+$/, ''),
    exists: (ws, item) => fs.existsSync(path.join(bundle(ws).sheets.dir, item)),
    read: async (ws, item) => SHS.values(await bundle(ws).sheets.get(path.join(bundle(ws).sheets.dir, item))),
    norm: SHS.norm,
    // On disk; a .csv keeps neither styles nor formulas, so its file can't say what was edited.
    saved: async (ws, item) => { const S = bundle(ws).sheets, p = path.join(S.dir, item), b = S.open.get(p); await S.flush(p); return !(b && (b.saveError || b.pending)); },
    loose: (ws, item) => !/\.xlsx$/i.test(item),
    write: async (ws, item, v, by, keys) => { const S = bundle(ws).sheets; await S.change(path.join(S.dir, item), by, `Changes from ${by.split(' · ')[0]}`, (b) => { SHS.put(b, v, keys); return { full: true }; }, { shared: true }); },
    create: async (ws, title, v, by) => { const S = bundle(ws).sheets; const b = await S.create(title, { by }); const item = path.basename(b.file); await S.change(b.file, by, 'Added', (bk) => { SHS.put(bk, v); return { full: true }; }, { shared: true }); b.undoStack = []; return item; },
  });
  share.register('notes', {
    label: 'Note',
    title: (ws, item) => { try { return bundle(ws).notes.get(item).title; } catch (e) { return path.basename(item, '.md'); } },
    exists: (ws, item) => { try { bundle(ws).notes.full(item); return fs.existsSync(path.join(bundle(ws).notes.dir, item)); } catch (e) { return false; } },
    // (Its pictures and files: note-files.js.)
    read: (ws, item) => { const N = bundle(ws).notes, s = share.find('notes', ws, item); return NF.values(N, item, N.read(item), (s && s.state) || {}); },
    norm: NF.norm, light: NF.light, late: NF.isKey, weigh: (k, v) => (NF.isKey(k) && v && !v.big ? v.n * 1.34 : 0),
    merge: mergeText,
    keep: (ws, item, k, text, by) => { bundle(ws).notes.other(item, text, by); },
    write: (ws, item, v, by) => {
      const N = bundle(ws).notes, was = N.read(item), text = String(v.text || ''), got = NF.receive(N, item, v, was, text);
      if (text !== was) N.write(item, text, by, null, true); else if (got) N.emit('change', item);
    },
    create: (ws, title, v, by) => { const N = bundle(ws).notes, rel = N.create(title, '', '', by); NF.receive(N, rel, v, '', String(v.text || '')); N.write(rel, String(v.text || ''), by, null, true); return rel; },
  });
  share.register('designs', {
    label: 'Design',
    title: (ws, item) => { try { return bundle(ws).designs.meta(item).title; } catch (e) { return item; } },
    exists: (ws, item) => bundle(ws).designs.exists(item),
    read: (ws, item) => bundle(ws).designs.values(item),
    write: (ws, item, v, by) => { bundle(ws).designs.setValues(item, v, by); },
    create: (ws, title, v, by) => { const D = bundle(ws).designs; const item = D.create(title, by); D.setValues(item, v, by); return item; },
  });
  appShare = makeAppShare({
    bundle, conns: () => conns, share: () => share, prompt, wsNow, switchWs, version: () => app.getVersion(),
    workspaces: () => workspaces.list(), openApp: (cmd) => apps && apps.openApp(cmd),
    changed: () => pushState(),
    toast: (text) => prompt({ type: 'ack', tone: 'done', from: '', state: '', title: text, detail: '', buttons: [{ id: 'ok', label: 'OK', primary: true }], fade: true }, () => {}),
  });
  share.register('apps', appShare.adapter);
  catalog = makeCatalog({
    dataDir: app.getPath('userData'), bundle, wsNow, switchWs, prompt, workspaces: () => workspaces.list(),
    openApp: (cmd) => apps && apps.openApp(cmd), appShare: () => appShare,
    changed: () => pushState(), got: (ws, cmd) => appOpened(ws, cmd, 0),
    toast: (text) => prompt({ type: 'ack', tone: 'done', from: '', state: '', title: text, detail: '', buttons: [{ id: 'ok', label: 'OK', primary: true }], fade: true }, () => {}),
  });
  catalog.start();
  // x: { app, item, list }. The apps' lists and the thing's own page only when what they show of it changed (list).
  share.on('change', (id, x) => {
    sendPages('share', x);
    if (x.list && ['sheets', 'notes', 'designs'].includes(x.app)) sendPages(x.app, x.app === 'sheets' ? { list: true } : x.app === 'designs' ? { item: x.item } : {});
  });
  share.on('gone', (v) => {
    if (v.app === 'apps') { appShare.stopped(v.ws, v.item); prompt({ from: v.from, title: `${v.from} stopped sharing ${v.title}`, detail: 'You keep it, without updates.', tone: 'done', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); return; }
    prompt({ from: v.from, title: `${v.from} stopped sharing “${v.title}”`, detail: 'You keep your copy.', tone: 'done', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {});
  });
  share.startAll();
}
// A shared note deleted here stops being shared. One gone from its place outside Pylon was most likely
// moved or renamed (its text is in another note now): that's the one shared from now on.
function noteGone(B, data) {
  if (!data.outside) { share.removed('notes', B.id, data.rel); return; }
  const s = share.find('notes', B.id, data.rel), text = s && s.state.text && s.state.text.v;
  const to = s && B.notes.list().find((n) => { try { return B.notes.read(n.rel) === text && !share.find('notes', B.id, n.rel); } catch (e) { return false; } });
  if (to) { NF.follow(B.notes, data.rel, to.rel); share.moved('notes', B.id, data.rel, to.rel); }
}
// An app that shows what only the seller may see (docs/APPS.md): kept from sharing.
const sells = (B, cmd) => { try { return B.apps.get(cmd).needs.includes('seller'); } catch (e) { return false; } };
// What a share's page shows: who has it, its link. ref: a sheet's file or a note's path.
function shareRef(appName, ref) {
  const B = bundle(wsNow());
  if (appName === 'sheets') return sheetItem(B, ref);
  if (appName === 'notes') { try { B.notes.full(ref); return String(ref); } catch (e) { return ''; } }
  if (appName === 'designs') return B.designs.exists(ref) ? String(ref) : '';
  // An app: one of yours that's live (not one someone shared with you).
  if (appName === 'apps') return B.apps.exists(ref) && !appShare.isGuest(B.id, ref) && !sells(B, ref) ? String(ref) : '';
  return '';
}
async function shareCommand(cmd, a) {
  a = a || {};
  if (cmd === 'share-get') {
    const item = shareRef(a.app, a.ref);
    const s = item && share.find(a.app, wsNow(), item);
    return s ? share.view(s) : { none: true, can: !!item, why: item ? '' : 'This can’t be shared.', me: share.name() };
  }
  if (cmd === 'share-start') {
    const item = shareRef(a.app, a.ref);
    if (!item) throw new Error('This can’t be shared.');
    if (a.app === 'sheets') { const b = await sheets.get(path.join(sheets.dir, item)); if (b.readOnly) throw new Error(b.readOnly); }
    return share.start(a.app, wsNow(), item);
  }
  if (cmd === 'share-copy') { const s = share.S.get(String(a.id)); if (!s) throw new Error('Not shared any more.'); clipboard.writeText(share.link(s, a.as === 'edit' && share.canEdit(s))); return true; }
  if (cmd === 'share-stop') return share.stop(String(a.id));
  if (cmd === 'share-paste') { const link = String(a.link || (await clipboard.readText()) || '').trim(); linksOffered.delete(link); if (offerVisit(link) || offerConnect(link, !!usedThere())) return true; if (!parseLink(link)) throw new Error('Copy a share link first, then paste it here.'); linksOffered.delete(link); await offerShare(link); return true; }
  return null;
}
function openShared(v) {
  const s = share.S.get(v.id);
  if (!s) return;
  if (s.ws !== wsNow()) switchWs(s.ws);
  if (s.app === 'sheets') { const c = sheetsConn(); if (c && !tabs.all().some((x) => kindOf(x) === 'sheets')) openConn(c.id); setTimeout(() => openSheet(path.join(bundle(s.ws).sheets.dir, s.item)), 400); }
  if (s.app === 'notes') openNote(s.item);
  if (s.app === 'designs') openDesign(s.item);
  if (s.app === 'apps' && apps) apps.openApp(s.item);
}
// Someone's link (opened in Pylon, from another app, or pasted): one card, then it's here.
const linksOffered = new Map();
async function offerShare(link) {
  if (!parseLink(link) || Date.now() - (linksOffered.get(link) || 0) < 5000) return;
  linksOffered.set(link, Date.now());
  let info;
  try { info = await share.peek(link); } catch (e) { prompt({ title: 'That link doesn’t open', detail: e.message, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); return; }
  if (info.have) { openShared(info); return; }
  if (info.app === 'apps' && info.can) {
    try { const p = await share.preview(link); appShare.offerInstall(link, info, p.values); }
    catch (e) { prompt({ title: 'That link doesn’t open', detail: e.message, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); }
    return;
  }
  if (!info.can) { prompt({ from: info.from, title: `This Pylon can’t open a ${info.label} yet`, detail: 'Update Pylon, then open the link again.', tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); return; }
  const wl = workspaces.list();
  prompt({ from: info.from, title: `Add “${info.title}”?`, plainRows: true, rows: [{ label: 'You can', value: info.role === 'edit' ? 'Edit' : 'View' }],
    fields: wl.length > 1 ? [{ name: 'ws', label: 'Into', options: wl.map((w) => ({ value: w.id, label: w.name })), value: wsNow() }] : [],
    buttons: [{ id: 'add', label: 'Add', primary: true }, { id: 'no', label: 'Not now' }] }, async (choice, values) => {
    if (choice !== 'add') return;
    try {
      const v = await share.accept(link, workspaces.get(values && values.ws) ? values.ws : wsNow());
      // The link's own page, if it was opened here, has done its job.
      for (const t of tabs.all().slice()) { const L = parseLink(t.wc.getURL()); if (L && L.id === v.id) tabs.close(t.id); }
      openShared(v);
    }
    catch (e) { prompt({ title: 'Couldn’t add it', detail: e.message, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); }
  });
}
// pylon://share?u=… from the relay's page in another browser.
const linksEarly = [];
const linkOpened = (url) => { if (SHUT.is) openAgain(); if (!offerVisit(url) && !offerConnect(url)) offerShare(url); };
app.on('open-url', (e, url) => { e.preventDefault(); if (GID.took(url) || ACCOUNT.took(url)) return; if (share && devices && devices.began) linkOpened(url); else linksEarly.push(url); });
// A link that connects this Mac to another one's Pylon (src/devices.js): the window asks once. Only
// Connect there uses the link up, never a page that opens or a preview. → true: it was one
// page: from a page shown here, so Pylon isn't brought to the front for it.
function offerConnect(link, page) {
  const r = devices && devices.linkOpened(link);
  if (!r) return false;
  if (Date.now() - (linksOffered.get(link) || 0) < 5000) return true;
  linksOffered.set(link, Date.now());
  (async () => {
    // Another Mac's Pylon is shown: asked in its window, if that Pylon knows how; else in this one's own.
    const T = devices.there, wc = T && T.state === 'on' ? T.shell('index.html') : null;
    const there = wc && await wc.executeJavaScript("typeof dvLinkOpened === 'function'").catch(() => false);
    if (T && !there) await devices.showHere();
    const x = { step: 'open', id: devices.linkAsk(r.L), name: r.name, until: r.until, fault: r.fault };
    if (there) { if (!page) { T.win.show(); T.win.focus(); } wc.send('device-dialog', x); return; }
    if (usedThere()) {
      // In this Pylon's own pages, on another Mac.
      toast('Open that link outside this Pylon: it connects the Mac it’s opened on.');
      return;
    }
    if (!page) bringUp();
    send('device-dialog', x);
  })().catch((e) => console.error('Devices:', e.message));
  return true;
}
// A page here that is such a link, or its “Open in Pylon” (clicked): only what's in front of the user may ask,
// never a page behind, or beside a conversation they're typing in. By its address alone, only on a relay Pylon uses.
function connectPage(t, url, clicked) {
  if (visits && parseInvite(url)) { if (tabs.active === t || (clicked && paneNow() === t && t.wc.isFocused())) offerVisit(url, !clicked); return; }
  const r = t && tabs && devices && devices.linkOpened(url);
  if (!r || devices.there || !(tabs.active === t || (clicked && paneNow() === t && t.wc.isFocused()))) return;
  const own = process.env.PYLON_RELAY || settings.get('shareRelay') || RELAY;
  if (!clicked && ![RELAY, OLD_RELAY, own].some((x) => x.replace(/\/+$/, '') === r.L.relay)) return;
  offerConnect(url, true);
}
// An invitation to someone's project (src/visit.js), opened: asked once, and only Add uses it up. page: a page here has that
// address by itself, so only one on a relay Pylon uses. → true: it was one
const JOIN_NO = { old: 'That link has run out', used: 'That link has been used', offline: (L) => `${L.from}’s Mac is off`, net: 'Pylon can’t reach the internet' };
const JOIN_WHY = { old: (L) => `Ask ${L.from} for a new one.`, used: (L) => `It lets in one person. Ask ${L.from} for a new one.`, offline: () => 'Open the link again when it’s on.', net: () => 'Check the connection and open the link again.' };
let openWhen = ''; // one just joined: its first agent opens once it has come
const opensWhen = () => openWhen;
const setOpenWhen = (v) => { openWhen = v; };
// The workspace it goes into. One can't be made: it's in the one shown.
const sharedPlace = () => { try { return PLACE.sharedWs({ workspaces, settings, made: (w) => { bundle(w.id); mailNow().mail(w.id); sendPages('ws', null); } }); } catch (e) { console.error('The workspace Shared:', e.message); return wsNow(); } };
// Moved to another workspace by the user, with its agents and all that was said.
function visitMove(id, ws) {
  const v = visits && visits.get(String(id)), w = workspaces.list().find((x) => x.id === String(ws || ''));
  if (!v || !w || !PLACE.moveVisit(v, w.id, { visits, name: w.name, wsDir: (x) => workspaces.dir(x), moved: attachedMoved })) return false;
  try { conns.flushTasks(); } catch (e) { console.error('Saving tasks:', e.message); conns.saveTasks(); } // (joined.json has it by now: the two agree)
  pushState(); sendPages('tasks', null);
  return true;
}
function offerVisit(link, page) {
  const L = visits && parseInvite(link), own = String(process.env.PYLON_RELAY || settings.get('shareRelay') || RELAY).replace(/\/+$/, '');
  if (!L) return false;
  L.from = SHARE.first(L.from);
  if ((!/^https:/.test(L.relay) || page) && ![RELAY, OLD_RELAY, own].includes(L.relay)) return false;
  if (Date.now() - (linksOffered.get(link) || 0) < 5000) return true;
  linksOffered.set(link, Date.now());
  if (!page) bringUp();
  const no = (title, detail) => prompt({ title, detail, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {});
  if (guests && Object.values(guests.data.invites).some((x) => x.room === L.room)) { no('That’s your own link', 'Send it to the person it’s for.'); return true; }
  const one = L.agents.length === 1 && L.agents[0].length === 1;
  prompt({ title: `${L.from} shares ${one ? 'an agent' : 'agents'} with you`, agents: L.agents.map(([name, ...team]) => ({ name, team })), detail: `${one ? 'It joins' : 'They join'} your left panel, under ${PLACE.sharedName({ workspaces, settings })}. You and ${L.from} write in the same ${one ? 'conversation, and see all of it' : 'conversations, and see all of them'}.`,
    buttons: [{ id: 'add', label: 'Add', primary: true }, { id: 'no', label: 'Not now' }] }, async (choice) => {
    if (choice !== 'add') return;
    try {
      const v = await visits.join(L, sharedPlace);
      // The link's own page, if it was opened here, has done its job.
      for (const t of tabs.all().slice()) if (t.wc.getURL().includes(`/g/${L.room}`)) tabs.close(t.id);
      if (!openProject(v.id)) openWhen = v.id;
    } catch (e) { const t = JOIN_NO[e.code]; if (t) no(typeof t === 'function' ? t(L) : t, JOIN_WHY[e.code](L)); else no('Couldn’t add it', e.message); }
  });
  return true;
}
async function linkJoin(id) {
  const r = await devices.linkJoin(String(id || '')), at = r.room && `/c/${r.room}`;
  // The link's own page, if it was opened here, has done its job.
  if (r.name && at) for (const t of tabs.all().slice()) if (t.wc.getURL().includes(at)) tabs.close(t.id);
  return r;
}
// Who connected with this Mac's link, as a card here.
let connectedCard = null;
function connectedNotice() {
  const n = devices.notice();
  if (connectedCard && (!n || connectedCard.of !== n.id)) { const c = connectedCard; connectedCard = null; answer(c.id, 'moved'); }
  if (!n || connectedCard) return;
  const c = connectedCard = { of: n.id };
  c.id = SCR.here.run(() => prompt({ tone: 'done', place: 'corner', title: `${n.name} connected with your link`, detail: 'It can use this whole Pylon.', buttons: [{ id: 'off', label: 'Disconnect' }] }, (choice) => { if (choice === 'moved') return; connectedCard = null; devices.noticeDone(choice === 'off'); }));
}

// The daily usage report goes on by itself: said once to a Pylon already in use, before its first one (nothing goes until
// USE.tell()). It stays until it's closed; quit before that, it's there again at the next start.
let usageCard = null;
function usageNotice() {
  const u = USE.state();
  if (usageCard || inWelcome() || u.told || !u.on) return;
  usageCard = SCR.here.run(() => prompt({ tone: 'done', place: 'corner', title: 'Pylon now sends a daily usage report', buttons: [{ id: 'see', label: 'See what’s sent' }] }, (choice) => {
    usageCard = null; USE.tell();
    if (choice === 'see') openSettings('usage');
  }));
}
// The switch used in Settings: they know. Its note goes.
function usageTold() { if (usageCard) answer(usageCard, null); else USE.tell(); }

/* ---------- Something of someone else's agent, looked at here (src/theirs.js, ui/pages/theirs.js) ---------- */
// → { x: what's said of it (src/visit.js, look), c: its copy, or null when there's a line instead }
async function theirsCopy(task, k) {
  if (!THEIRS.isKey(k)) throw new Error('That isn’t there any more.');
  const x = await visits.look(task, k);
  return { x, c: x.state ? null : Object.assign(THEIRS.open(fs.readFileSync(visits.copyAt(conns.task(task.id), k))), { at: x.at }) };
}
async function theirsPic(task, id) { const f = await visits.pic(task, id); return f ? 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64') : ''; }
// A link to a design in its agent's words: which of its things that is, on its own Mac.
function theirsLink(task, to) {
  const { name, board } = THEIRS.linkTo(to), n = name.trim().toLowerCase(), l = (task.there.things || []).filter((x) => x.kind === 'design');
  const x = l.find((y) => y.as === n) || l.find((y) => y.name.toLowerCase() === n);
  if (!x) throw new Error(THEIRS.line({ state: task.archived ? 'over' : visits.older(task.there.v) ? 'older' : 'not', name: name.trim() }, thereFrom(task)));
  return { k: x.k, board };
}
const theirsDrafts = new Map(); // conversation and thing → its comments not sent yet: { next, list }
// Its page's commands. The page says which it is by its address.
async function theirsCommand(t, a) {
  const task = conns.task(param(t, 't')), k = param(t, 'k'), op = String(a.op || 'get');
  if (!task || !task.there || kindOf(t) !== 'theirs') throw new Error('That isn’t there any more.');
  const key = task.id + k, D = theirsDrafts.get(key) || { next: 1, list: [] }, name = (visits.thing(task, k) || {}).name || '';
  if (op === 'get') {
    const { x, c } = await theirsCopy(task, k), r = Object.assign({ line: x.state ? THEIRS.line(x, x.from) : '' }, x);
    if (!c) return r;
    r.name = c.title;
    if (c.kind === 'design') r.boards = c.boards.map(({ html, ...b }) => b);
    else if (c.kind === 'note') r.html = PV.reading(c.text, c.files, true);
    else if (c.kind === 'sheet') r.table = await THEIRS.store(c).table(Math.max(0, a.tab | 0), a.want | 0);
    else { r.tiles = c.tiles; r.range = c.range; }
    return r;
  }
  if (op === 'export') {
    const { x, c } = await theirsCopy(task, k), as = String(a.as || '');
    if (!c) throw new Error(THEIRS.line(x, x.from));
    if (c.kind === 'design') return designOut(THEIRS.store(c), '', { as, board: a.board });
    if (c.kind === 'note') return noteOut(c.title, '', as, THEIRS.store(c));
    if (c.kind === 'sheet') return theirSheetOut(c, a.sheet, as);
    return null;
  }
  if (op === 'comments') return { drafts: D.list, pins: [], to: { id: task.id, name: taskName(task) }, agents: [], only: true, next: D.next, locked: !!task.archived };
  if (op === 'draft') {
    const text = String(a.text || '').slice(0, 4000).trim(), i = D.list.findIndex((x) => x.id === a.id);
    if (!text) { if (i >= 0) D.list.splice(i, 1); if (!D.list.length) theirsDrafts.delete(key); return null; }
    if (i < 0 && D.list.length >= 20) throw new Error('20 comments go in one message. Send these first.');
    const d = Object.assign(i < 0 ? { id: crypto.randomBytes(6).toString('hex'), n: D.next++ } : D.list[i], { text, board: a.board || '', boardTitle: a.boardTitle || '', anchor: a.anchor || null, label: a.label || '' });
    if (i < 0) D.list.push(d);
    theirsDrafts.set(key, D);
    return { id: d.id, n: d.n };
  }
  if (op === 'send') {
    if (!D.list.length) return null;
    replyTask(task, '', [], { on: { k, name, items: D.list } });
    theirsDrafts.delete(key);
    return { said: '' };
  }
  return null;
}

module.exports = { take,
  shareNow, appShareNow, catalogNow, madeHere, shareBy, sheetItem, startSharing, noteGone, shareCommand, offerShare, linksEarly,
  linkOpened, connectPage, opensWhen, setOpenWhen, linkJoin, visitMove, connectedNotice, usageNotice, usageTold, theirsCopy, theirsPic,
  theirsLink, theirsCommand };
