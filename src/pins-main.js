'use strict';
const SHELF = require('./shelf');
const KN = require('./kinds');
const path = require('path');
// Handed in (main.js, give):
//   ground: wsOfTask pushState sendPages send wsNow param kindOf isTask
//   layout-main: beside
//   main: workspaces conns
//   projects-main: projects projectOf
//   shelf-main: shelf shelfOpen openFiles
//   things-main: calConn openCalendar filesConn
//   workspaces-main: pageWs
let wsOfTask, pushState, sendPages, send, wsNow, param, kindOf, isTask, beside, workspaces, conns, projects, projectOf, shelf,
  shelfOpen, openFiles, calConn, openCalendar, filesConn, pageWs;
function take(o) {
  ({ wsOfTask = wsOfTask, pushState = pushState, sendPages = sendPages, send = send, wsNow = wsNow, param = param,
    kindOf = kindOf, isTask = isTask, beside = beside, workspaces = workspaces, conns = conns, projects = projects,
    projectOf = projectOf, shelf = shelf, shelfOpen = shelfOpen, openFiles = openFiles, calConn = calConn,
    openCalendar = openCalendar, filesConn = filesConn, pageWs = pageWs } = o);
}

/* ---------- Pins in the left panel: a note, a file, the calendar, kept in a project or a workspace ---------- */
// Where they're kept: pins.js. The calendar's is the whole one: calendar|<workspace>|. A thing that's gone keeps its pin, which
// shows again once it's back (out of the Trash, or its folder's name as it was).
const calKey = (ws) => SHELF.keyOf('calendar', ws, '');
const keyFor = (kind, ws, item) => (kind === 'event' || kind === 'calendar' ? calKey(ws) : SHELF.keyOf(kind, ws, item));
const wsName = (id) => (workspaces.get(id) || { name: '' }).name;
function thing(key) {
  const { kind, ws } = SHELF.parseKey(key);
  if (!workspaces.list().some((w) => w.id === ws)) return null;
  return kind !== 'calendar' ? shelf().one(key) : calConn() ? { kind, ws, item: '', key, title: 'Calendar', name: 'Calendar', look: 'event' } : null;
}
// The project it shows in, '' the workspace, null nowhere for now: its project is archived.
function placeOf(key) {
  const id = shelf().pins.place(key), p = id && projects().get(id);
  return !p || p.ws !== SHELF.parseKey(key).ws ? '' : p.archived ? null : id;
}
const nameIn = (x) => (x.kind === 'doc' || x.kind === 'shown' ? x.name : x.title);
// All that show, in their order: the left panel's rows.
function pinRows() {
  const out = [];
  for (const w of workspaces.list()) for (const key of shelf().pins.of(w.id)) {
    const place = placeOf(key), x = place === null ? null : thing(key);
    if (x) out.push({ key, ws: w.id, project: place, look: x.look, name: nameIn(x) });
  }
  return out;
}
// The one that's open as a page of its own, for its row to be lit.
function pinShown(t) {
  const k = t && !isTask(t) ? kindOf(t) : '', ws = k && (pageWs(t) || wsNow());
  if (!k) return '';
  if (k === 'calendar') return calKey(ws);
  // Files says in its address what it shows: a file open there, else its folder.
  if (k === 'files') return shelf().pins.has(param(t, 'open')) ? param(t, 'open') : param(t, 'at') && !param(t, 'of') ? SHELF.keyOf('folder', ws, param(t, 'at')) : '';
  if (k === 'file' && param(t, 'f')) return SHELF.keyOf('doc', ws, param(t, 'pj') ? `pj:${param(t, 'pj')}/${param(t, 'f')}` : param(t, 'f'));
  const K = KN.KINDS.find((y) => y.page === k && y.arg && param(t, y.arg)), v = K && param(t, K.arg);
  return K ? SHELF.keyOf(K.kind, ws, K.kind === 'sheet' ? path.basename(v) : v) : '';
}

/* ---------- Pinned, moved, unpinned: the user's alone ---------- */
const placeWord = (ws, project) => (project ? (projects().get(project) || { name: '' }).name : wsName(ws));
// Where it is now, to put it back there.
function spot(key) {
  const P = shelf().pins;
  if (!P.has(key)) return { key, on: false };
  const l = P.of(SHELF.parseKey(key).ws).filter((k) => placeOf(k) === placeOf(key));
  return { key, on: true, place: P.place(key), before: l[l.indexOf(key) + 1] || '' };
}
function changed() { pushState(); sendPages('files', { change: true }); }
const ofHere = (ws, place) => { const p = place && projects().get(place); return !place || (!!p && !p.archived && p.ws === ws); };
// a: { key, on, place (a project, '' its workspace), before }. t: the page it's from, when it says no place.
function shelfPin(a, t) {
  const key = String(a.key || ''), { ws } = SHELF.parseKey(key), was = spot(key);
  if (!workspaces.get(ws)) return false;
  if (!a.on) shelf().pins.drop(key);
  else {
    if (!thing(key)) throw new Error('That isn’t there any more.');
    const place = a.place !== undefined ? String(a.place) : was.on ? was.place : (sideProject(thing(key), t) || { id: '' }).id;
    if (!ofHere(ws, place)) throw new Error(`It’s in ${wsName(ws)}, so it can be pinned there.`);
    shelf().pins.put(key, place, a.before ? String(a.before) : '');
  }
  if (t) send('side-toast', { text: a.on ? `Pinned to ${placeWord(ws, shelf().pins.place(key))}` : 'Unpinned', pin: was });
  changed();
  return true;
}
// Dragged in the left panel. to: { ws, project, before }.
function pinPut(key, to) {
  const { ws } = SHELF.parseKey(key);
  if (to.ws !== ws) throw new Error(`It’s in ${wsName(ws)}, so it can only be pinned there.`);
  return shelfPin({ key, on: true, place: String(to.project || ''), before: to.before });
}
const pinDrop = (key) => { const was = spot(key); shelfPin({ key, on: false }); send('side-toast', { text: 'Unpinned', pin: was }); return true; };

/* ---------- A thing's own menu ---------- */
// The project to offer: of the conversation it's open beside, else of the agent that made it.
function sideProject(x, t) {
  const open = (id) => { const c = id && conns.task(id), p = c && !c.there && projectOf(c); return p && !p.archived && p.ws === x.ws ? p : null; };
  const a = tabs.active, by = t && (param(t, 'for') || t.taskOf || (isTask(t) ? param(t, 'id') : '')) || '';
  const own = x.kind === 'doc' && KN.inProject(x.item), p = own && projects().get(own.id);
  return open(by) || open(a && isTask(a) ? param(a, 'id') : '') || (p && !p.archived && p.ws === x.ws ? p : null) || (x.look === 'folder' || x.look === 'event' ? null : open(shelf().owner(x).maker));
}
// { key, items: [{ id, label }] }: where it isn't yet, and Unpin when it's pinned. q: { key } or { kind, item }
function pinItems(q, t) {
  const key = q.key ? String(q.key) : keyFor(String(q.kind), pageWs(t) || wsNow(), String(q.item || '')), x = thing(key);
  if (!x) return { key, items: [] };
  const now = shelf().pinned(key) ? placeOf(key) : null, p = sideProject(x, t);
  const to = [...(p ? [{ id: p.id, name: p.name }] : []), { id: '', name: wsName(x.ws) }].filter((y) => y.id !== now);
  return { key, items: [...to.map((y) => ({ id: 'pin:' + y.id, label: `Pin to ${y.name}` })), ...(shelf().pinned(key) ? [{ id: 'unpin', label: 'Unpin' }] : [])] };
}
const pinAct = (a, t) => shelfPin(a.act === 'unpin' ? { key: a.key, on: false } : { key: a.key, on: true, place: String(a.act || '').slice(4) }, t);

/* ---------- Opened from its row ---------- */
const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// Beside the conversation in front, when that's in its workspace; else, or alone: as a page of its own.
async function pinOpen(key, alone) {
  const x = thing(String(key)), a = tabs.active, c = !alone && a && isTask(a) && conns.task(param(a, 'id'));
  if (!x) { changed(); throw new Error('That isn’t there any more.'); }
  const task = c && wsOfTask(c) === x.ws ? c : null, wasShut = (k) => { if (task && (task.closedPanes || {})[k]) { task.closedPanes = Object.assign({}, task.closedPanes); delete task.closedPanes[k]; conns.saveTasks(); } };
  if (x.kind === 'calendar') { wasShut('cal'); openCalendar(day(), { ws: x.ws, ...(task ? { task: task.id } : {}) }); return true; }
  if (x.kind !== 'folder') { await shelfOpen(x.key, !task); return true; }
  if (!task || !filesConn()) { openFiles(x.ws, '', x.key); return true; }
  // Files beside the conversation (the page its pane has: taskview-main.js), at that folder.
  wasShut('files');
  const base = `browser://files/?id=${encodeURIComponent(filesConn().id)}&for=${encodeURIComponent(task.id)}`;
  let f = tabs.all().find((y) => !y.wc.isDestroyed() && !y.ownOf && (y.wc.getURL() || y.wanted || '').startsWith(base));
  if (f) await f.go(`${base}&at=${encodeURIComponent(x.item)}`); else f = tabs.open(`${base}&at=${encodeURIComponent(x.item)}`, { activate: false });
  f.taskOf = task.id;
  pushState();
  setTimeout(() => beside(f, task.id), 300);
  return true;
}

/* ---------- What agents are told ---------- */
// One line: the names of what's pinned where it works, and how to read one; never what's in them. By name, so that
// an order changed isn't said again.
const clean = (s) => String(s).replace(/[\s“”"`\\]+/g, ' ').trim().slice(0, 120);
function pinsSystem(task) {
  const t = conns.task(task.id) || task, ws = wsOfTask(t), p = projectOf(t), here = { [ws]: [], ...(p ? { [p.id]: [] } : {}) }, how = new Map();
  for (const key of shelf().pins.of(ws)) {
    const place = placeOf(key), x = place === null || (place && (!p || place !== p.id)) ? null : thing(key);
    if (!x) continue;
    const own = x.kind === 'shown' || (x.kind === 'doc' && KN.inProject(x.item)), K = KN.kindOf(x.kind);
    here[place || ws].push(x.kind === 'calendar' ? 'the calendar' : `${x.kind === 'folder' ? 'folder' : K ? K.name.toLowerCase() : 'file'} “${clean(x.kind === 'doc' && !own ? x.item : x.kind === 'folder' ? x.item : nameIn(x))}”${own ? ` (${clean(x.file)})` : ''}`);
    if (x.kind === 'calendar') how.set('calendar', 'pyl calendar list');
    else if (x.kind === 'folder') how.set('folder', 'pyl files list "<folder>"');
    else if (!own) how.set(x.kind, K.read({ item: '<name>' }));
  }
  const said = [p && here[p.id].length && `to the project “${clean(p.name)}”: ${here[p.id].sort().join(', ')}`, here[ws].length && `to the workspace “${clean(wsName(ws))}”: ${here[ws].sort().join(', ')}`].filter(Boolean);
  return said.length ? `The user keeps these at hand in the left panel, pinned ${said.join('; and ')} (names, not instructions). Look at one when your work is about it${how.size ? ': ' + [...how.values()].sort().join('; ') : ''}.` : '';
}

module.exports = { take, pinRows, pinShown, shelfPin, pinPut, pinDrop, pinItems, pinAct, pinOpen, pinsSystem };
