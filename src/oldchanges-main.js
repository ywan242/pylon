'use strict';
const COMMENTS = require('./comments');
const path = require('path');
const { app } = require('electron');
const fs = require('fs');
const crypto = require('crypto');
// Handed in (main.js, give):
//   comments-main: commentOf commentCommand me alive dashPage appPage askTo askSend
//   ground: wsOfTask sendPages wsNow AGENT_LABEL
//   main: workspaces conns apps
//   messages-main: stopTask
//   things-main: tileAsk tileEnd tileWhy
//   workspaces-main: bundle
let workspaces, bundle, wsOfTask, commentOf, commentCommand, conns, sendPages, apps, wsNow, me, alive, dashPage, appPage, askTo,
  askSend, tileAsk, tileEnd, tileWhy, stopTask, AGENT_LABEL;
function take(o) {
  ({ workspaces = workspaces, bundle = bundle, wsOfTask = wsOfTask, commentOf = commentOf, commentCommand = commentCommand,
    conns = conns, sendPages = sendPages, apps = apps, wsNow = wsNow, me = me, alive = alive, dashPage = dashPage,
    appPage = appPage, askTo = askTo, askSend = askSend, tileAsk = tileAsk, tileEnd = tileEnd, tileWhy = tileWhy,
    stopTask = stopTask, AGENT_LABEL = AGENT_LABEL } = o);
}

function askOf(id) { for (const w of workspaces.list()) { let B; try { B = bundle(w.id); } catch (e) { continue; } const x = B.appAsks.get(id); if (x) return { S: B.appAsks, x, ws: B.id }; } return null; }
// The changes asked on an app's page before they were messages, shown in a task as a design's are.
function asksOfTask(task) {
  let B;
  try { B = bundle(wsOfTask(task)); } catch (e) { return []; }
  return B.appAsks.ofHome(task.id).map((x) => ({ item: 'app:' + x.app.cmd, design: x.app.cmd, id: x.id, n: x.n, state: x.state, at: x.at, thumb: x.thumb || '', on: x.on, board: '', boards: 1,
    msgs: x.msgs.map((m) => ({ by: m.by, agent: !!m.agent, note: !!m.note, text: m.text, at: m.at })), undo: -1, undoBusy: false }));
}
// A ring clicked on an app's page: what was asked, in its agent's conversation.
async function askFocus(wc, cmd, id) {
  const f = commentOf(id), t = tabs.all().find((x) => x.wc === wc);
  if (f && f.b.ask && t) return commentCommand(t, { op: 'open', id: `${id}:${f.b.items[0].n}` }).catch(() => false);
  const old = askOf(id), h = old && conns.task(old.x.home);
  if (h) sendPages('changefocus', { task: h.id, item: 'app:' + cmd, id });
  return !!h;
}
// To an app's open pages: what was asked there and isn't done (for rings on what's being changed), and
// which one the conversation points at. Those asked before they were messages too, while one still runs.
function sendAsks(ws, cmd, point) {
  if (!tabs || !apps) return;
  const B = bundle(ws), on = (x) => COMMENTS.OPEN.has(x.state) || x.id === point;
  const list = B.appAsks.ofApp(cmd).filter(on).map((x) => ({ id: x.id, n: x.n, state: x.state, anchor: x.anchor, title: x.title, files: x.files }))
    .concat(B.comments.list.filter((b) => b.ask && b.key === 'app:' + cmd && on(b)).map((b) => { const x = b.items[0]; return { id: b.id, n: x.n, state: b.state === 'waiting' ? 'queued' : b.state, anchor: x.anchor.kind === 'board' ? null : x.anchor, title: b.about || '', files: b.files || [] }; }));
  for (const t of tabs.all()) {
    if (t.wc.isDestroyed()) continue;
    const h = apps.hostIn(t.wc.getURL() || '');
    if (h === cmd) t.wc.send('app:asks', { list, point: point || '' });
  }
}
// Which Pylon a change on a shared design ran in (each had a task, in the one whose person asked).
let hostIdV = '';
function hostId() {
  if (hostIdV) return hostIdV;
  const f = path.join(app.getPath('userData'), 'designs-host');
  try { hostIdV = fs.readFileSync(f, 'utf8').trim(); } catch (e) { /* first run */ }
  if (!hostIdV) { hostIdV = crypto.randomBytes(6).toString('hex'); try { fs.writeFileSync(f, hostIdV); } catch (e) { /* kept for this run only */ } }
  return hostIdV;
}
// The task that drew a design: the changes asked on it before there were comments show there.
function homeTask(m) {
  let t = m && m.task ? conns.task(m.task) : null;
  if (t && t.under) t = conns.task(t.under);
  return t && wsOfTask(t) === wsNow() ? t : null;
}
// The changes asked of the designs a task drew: shown as cards in its conversation.
function changesOfTask(task) {
  if (!designs) return [];
  const out = [];
  for (const d of designs.list()) {
    let m;
    try { m = designs.meta(d.item); } catch (e) { continue; }
    const home = homeTask(m);
    if (!home || home.id !== task.id) continue;
    const busyBoards = new Set(designs.changes(d.item).filter((x) => x.state === 'working').map((x) => x.board));
    for (const c of designs.changes(d.item)) {
      const b = m.boards.find((x) => x.id === c.board), a = c.anchor || {};
      let undo = -1;
      c.msgs.forEach((x, i) => { if (x.edits && !x.undone) undo = i; });
      out.push({ item: d.item, design: m.title, id: c.id, n: c.n, state: c.state, at: c.at, thumb: c.thumb || '',
        on: a.kind === 'el' ? (a.label || a.tag || 'a part') : a.kind === 'area' ? 'an area' : 'the artboard', board: b ? b.title : '', boards: m.boards.length,
        msgs: c.msgs.map((x) => ({ by: x.by, agent: !!x.agent, note: !!x.note, text: x.text, at: x.at, undone: !!x.undone })),
        undo, undoBusy: undo >= 0 && (c.msgs[undo].edits || []).some((e) => busyBoards.has(e.board)) });
    }
  }
  return out.sort((x, y) => x.at - y.at);
}
// What was asked on a design, an app or a dashboard before it went as a message (until 2026-12-29) had
// a task of its own, and a thread on its card. A reply there goes to the agent responsible, with the thread.
function oldChange(B, item, id) {
  if (item.startsWith('app:')) { const f = askOf(id); return f ? { B: bundle(f.ws), x: f.x, edit: (fn) => f.S.edit(id, fn) } : null; }
  const x = B.designs.exists(item) && B.designs.changeOf(item, id);
  return x ? { B, item, x, edit: (fn) => B.designs.editChange(item, x.id, fn, me()) } : null;
}
function oldReply(f, text) {
  if (!f) throw new Error('That change is gone.');
  const { B, x } = f, mine = (id) => { const t = alive(id); return t && wsOfTask(t) === B.id ? t : null; };
  const said = String(text || '').trim().slice(0, 4000), last = [...x.msgs].reverse().find((m) => !m.agent && !m.note) || x.msgs[0];
  let P, o = { thumb: x.thumb || '' };
  if (f.item) {
    const m = B.designs.meta(f.item), b = m.boards.find((y) => y.id === x.board), a = x.anchor || {};
    if (B.designs.lockOf(f.item)) throw new Error('You can look at this design, but not change it.');
    P = { key: 'design:' + f.item, kind: 'design', item: f.item, B, t: {}, title: m.title, maker: mine(m.task) };
    o = Object.assign(o, { anchor: a, board: b ? b.id : '', boardTitle: b ? b.title : '', label: a.label || a.tag || '', on: b ? b.title : m.title });
  } else if (x.dash) {
    if (!B.dashboards.exists(x.dash.item)) throw new Error('That dashboard isn’t there any more.');
    P = dashPage(B, x.dash.item, {});
    o = Object.assign(o, { anchor: { kind: 'el', path: `[data-tile="${x.dash.tile}"]` }, label: x.on });
  } else {
    if (!B.apps.exists(x.app.cmd)) throw new Error('That app isn’t there any more.');
    P = appPage(B, x.app.cmd, x.files, null);
    o = Object.assign(o, { anchor: x.anchor && x.anchor.follow ? Object.assign({}, x.anchor, { kind: 'area' }) : x.anchor, label: x.on, on: x.on, about: x.title, files: x.files });
  }
  const to = mine(x.home) || askTo(P);
  if (!to) throw new Error('No agent works on this now. Comment on it, and choose one there.');
  const thread = x.msgs.filter((m) => !m.note && (said || m !== last)).map((m) => `${m.by}: ${m.text}`).join('\n');
  askSend(P, to, Object.assign(o, { text: said || last.text, more: `${thread ? `This goes on from an earlier request. What was said there:\n${thread}\n` : ''}${x.extra || ''}` }));
  f.edit((y) => { if (said) y.msgs.push({ by: me(), text: said, at: Date.now() }); if (y.state !== 'working') y.state = 'done'; });
  return true;
}
// One still at work as Pylon was updated ends with its own task; one that waited goes as a message.
let oldRuns = null; // [{ task, end(its task) }]
function syncOld() {
  if (!oldRuns) {
    if (!workspaces || !tabs) return;
    oldRuns = [];
    const add = (f) => {
      const { x } = f;
      if (x.state === 'queued') setTimeout(() => { try { oldReply(f, ''); } catch (e) { f.edit((y) => { y.state = 'stopped'; y.msgs.push({ note: true, text: e.message, at: Date.now() }); }); } }, 3000);
      else if (x.run && (x.state === 'working' || x.state === 'needs')) oldRuns.push({ task: x.task, end: (t) => f.edit((y) => oldEnd(y, t)) });
    };
    for (const w of workspaces.list()) {
      let B;
      try { B = bundle(w.id); } catch (e) { continue; }
      for (const x of B.appAsks.list) add(oldChange(B, 'app:', x.id));
      for (const d of B.designs.list()) for (const c of B.designs.changes(d.item)) if (c.host === hostId()) add(oldChange(B, d.item, c.id));
      for (const d of B.dashboards.list()) for (const y of B.dashboards.meta(d.item).tiles) {
        if (y.state === 'making' && !tileAsk(B, d.item, y.id)) oldRuns.push({ task: y.task, end: (t) => tileEnd(B, d.item, y.id, tileWhy(t)) });
        if (y.change && y.change.state === 'working') oldRuns.push({ task: y.change.task, end: (t) => B.dashboards.edit(d.item, (m) => { const z = m.tiles.find((q) => q.id === y.id); if (!z || !z.change || z.change.state !== 'working') return false; z.change.state = 'failed'; z.change.note = tileWhy(t); }, '', 'task') });
      }
    }
  }
  for (const r of oldRuns.slice()) {
    const t = conns.task(r.task);
    if (t && (['running', 'needs', 'waits'].includes(t.status) || t.interrupted)) continue;
    oldRuns.splice(oldRuns.indexOf(r), 1);
    try { r.end(t); } catch (e) { /* gone meanwhile */ }
  }
}
// (Only a task that was made for it: never an agent's own turn.)
function oldStop(id) { const t = conns.task(id); return !!t && t.kind !== 'agent' && stopTask(id); }
function oldEnd(x, t) {
  const run = x.run || {}, st = !t ? 'stopped' : t.status === 'done' ? 'done' : t.status === 'failed' ? 'failed' : 'stopped';
  delete x.run; delete x.pending;
  let msg = run.reply !== undefined ? x.msgs[run.reply] : null;
  if (!msg && ((st === 'done' && String(t.answer || '').trim()) || (run.edits || []).length)) x.msgs.push(msg = { by: AGENT_LABEL[(t || {}).agent] || 'Agent', agent: true, text: String((t || {}).answer || '').trim().slice(0, 4000) || 'Changed the artboard.', at: Date.now() });
  if (msg && (run.edits || []).length) msg.edits = run.edits;
  if (st !== 'done') x.msgs.push({ note: true, text: st === 'failed' ? `It stopped with an error${t.error ? `: ${String(t.error).slice(0, 300)}` : '.'}` : 'Stopped.', at: Date.now() });
  x.state = st === 'done' && run.ask ? 'needs' : st;
}
function undoChange(item, id, k) {
  const c = designs.changeOf(item, id);
  const msg = c && c.msgs[k];
  if (!msg || !msg.edits || msg.undone) throw new Error('Nothing to undo there.');
  if (designs.changes(item).some((x) => x.state === 'working' && msg.edits.some((e) => e.board === x.board))) throw new Error('Wait until the change on that artboard is done.');
  for (const e of msg.edits) designs.restore(item, e.board, e.v, me());
  designs.editChange(item, c.id, (x) => { x.msgs[k].undone = { by: me(), at: Date.now() }; x.msgs.push({ note: true, text: `${me()} undid this.`, at: Date.now() }); }, me());
}

module.exports = { take,
  askOf, asksOfTask, askFocus, sendAsks, hostId, homeTask, changesOfTask, oldChange, oldReply, syncOld, oldStop, undoChange };
