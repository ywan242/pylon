'use strict';
const SCR = require('./screens');
const NOTICE = require('./notice');
const OUT = require('./ai-out');
const { app } = require('electron');
// Handed in (main.js, give):
//   agents-main: agentsLive
//   asks-main: cardFront openNow askShown
//   ground: inFront kindOf param wsNow taskName
//   guests-main: waitsFor guestOn
//   main: devices conns workspaces
//   phone-main: phoneTask
//   projects-main: projectOf
//   state-main: thereAsk thereRaw
//   tabs-main: openTask
//   terminal-main: runAsk
//   window-main: usedThere bringUp
//   workspaces-main: switchWs
let usedThere, inFront, kindOf, param, devices, bringUp, conns, wsNow, workspaces, switchWs, openTask, cardFront, phoneTask,
  taskName, agentsLive, projectOf, thereAsk, waitsFor, runAsk, openNow, thereRaw, guestOn, askShown;
function take(o) {
  ({ usedThere = usedThere, inFront = inFront, kindOf = kindOf, param = param, devices = devices, bringUp = bringUp, conns = conns,
    wsNow = wsNow, workspaces = workspaces, switchWs = switchWs, openTask = openTask, cardFront = cardFront,
    phoneTask = phoneTask, taskName = taskName, agentsLive = agentsLive, projectOf = projectOf, thereAsk = thereAsk,
    waitsFor = waitsFor, runAsk = runAsk, openNow = openNow, thereRaw = thereRaw, guestOn = guestOn, askShown = askShown } = o);
}

/* ---------- Telling you about tasks: dots, the Dock, notifications ---------- */
// A task that needs you (a question, an approval, a sign-in, a key) has an orange dot in the left
// panel; one that finished while you weren't on its page, a blue dot until you open it. When Pylon
// isn't in front, a notification says so (a click opens the task), and the Dock's badge counts the
// tasks that need you.
const taskWas = new Map(); // task id → its status when last seen here
const awayNow = () => !win || win.isDestroyed() || (!usedThere() && (!win.isVisible() || win.isMinimized())) || !inFront(); // destroyed: Pylon is quitting while a task still talks
// Nobody is looking at Pylon, on any screen. With several, one left alone for a while doesn't count.
const allAway = () => SCR.open().every((s) => (s.seat ? !s.seat.inUse() : SCR.open().length > 1 && macIdle() > IDLE_MS) || s.run(awayNow));
const IDLE_MS = 5 * 60000, macIdle = () => require('electron').powerMonitor.getSystemIdleTime() * 1000;
const taskOnShow = (id) => SCR.open().some((s) => s.run(() => {
  const t = tabs && tabs.active;
  return !!(t && !awayNow() && kindOf(t) === 'task' && param(t, 'id') === id);
}));
// The same, with another app in front too: its window is open, and this is what it shows.
const taskUp = (id) => SCR.open().some((s) => s.run(() => { const t = tabs && tabs.active; return !!(t && win && !win.isDestroyed() && (usedThere() ? usedThere().link.isOpen : win.isVisible() && !win.isMinimized()) && kindOf(t) === 'task' && param(t, 'id') === id); }));
// On the Mac in use: the device touched last, when this one isn't being used; on every one when none is.
// click: in the screen of the Mac it was clicked on. → { close }
function tellAway(title, body, click) {
  const { Notification } = require('electron');
  if (!Notification.isSupported()) return null;
  const idle = macIdle(), last = devices.home.using().sort((a, b) => b.used - a.used)[0], on = devices.home.seated().filter((s) => s.link.isOpen);
  const to = last && Date.now() - last.used < idle ? [last] : idle > IDLE_MS ? [null, ...on] : [null];
  const l = to.map((seat) => (seat ? seat.screen : SCR.here).run(() => {
    const n = devices.home.note({ title: String(title).slice(0, 120), body: String(body || '').slice(0, 240) }, seat);
    n.on('click', () => (seat ? seat.screen : SCR.here).run(() => { if (!win) return; bringUp(); click(); }));
    n.show();
    return n;
  }));
  return { close: () => { for (const n of l) n.close(); } };
}
function notifyAway(title, body, taskId) {
  if (!allAway()) return;
  try {
    tellAway(title, body, () => {
      const t = taskId && conns.task(taskId);
      if (t) { if (t.ws && t.ws !== wsNow() && workspaces.get(t.ws)) switchWs(t.ws); openTask(t.id); cardFront(t.id); }
    });
  } catch (e) { /* no notifications */ }
}
/* On the phone, when nobody is at a Mac: a task that needs the user, and one they asked for that finished.
   What needs them while they're there is said once they've left, if it still does. The words: src/notice.js. */
const PING_IDLE = 60000, pings = new Map(); // task id → { done, at }
const macLeft = () => Math.min(macIdle(), ...devices.home.using().map((s) => Date.now() - s.used)) >= PING_IDLE;
const owed = new Set(); // tasks that ended while an agent they gave the job to was still at it: the answer comes later
function pingLater(t, done) {
  if (!devices || !devices.phones.wants() || t.hidden || t.improve || t.archived) return;
  if (!done) { pingSoon(t.id); return; }
  const steps = t.steps || [], i = steps.map((s) => s.kind).lastIndexOf('you');
  if (steps.slice(i + 1).some((s) => s.kind === 'sent' && s.to && ['running', 'needs'].includes((conns.task(s.to.id) || {}).status)) && (owed.has(t.id) || !(steps[i] || {}).from)) { owed.add(t.id); return; }
  const asked = owed.delete(t.id) || !(steps[i] || {}).from;
  // Said at once or not at all: at the Mac, or with Pylon open on a phone, they see it there.
  if (asked && macLeft() && !devices.phones.using().length) pingOut([t], true);
}
// list: the tasks it's about. The project is said when another agent has the same name.
function pingOut(list, done) {
  const n = conns.tasks.filter((x) => needsNow(x) && !x.hidden && !x.archived).length, l = list.map((t) => Object.assign({}, t, phoneTask(t.id) || {}, { name: taskName(t) }));
  const t = list[0], twin = t.kind === 'agent' && agentsLive().some((x) => x.id !== t.id && taskName(x).toLowerCase() === taskName(t).toLowerCase());
  devices.phones.ping(Object.assign({ id: list.length > 1 ? '' : t.id, n }, list.length > 1 ? NOTICE.severalOf(l) : NOTICE.noticeOf(l[0], { done, project: twin ? (projectOf(t) || {}).name : '' })));
}
// (In a moment: its card, with the words, comes just after it says it waits.)
function pingSoon(id) { pings.set(id, Date.now()); setTimeout(pingNow, 1500).unref(); }
const needsNow = (t) => (t.there ? !!thereAsk(t, true) : (t.status === 'needs' && !waitsFor(t)) || !!runAsk(t.id) || openNow(t)); // (or a command it suggested waits for them, or a question it left open)
// An AI is signed out on a server (farsign-main.js says it, each time it's looked at): told once here, and once on the phone, however
// many wait and however often they start anew. Never with an address or a code.
const outs = new Map();
OUT.on('tell', (x) => {
  if (allAway() && OUT.tell(x.ai, 'mac')) notifyAway(x.title, x.say, x.id);
  if (!OUT.toldOf(x.ai).phone) { outs.set(x.ai, x); pingOuts(); }
});
OUT.on('over', (id) => outs.delete(id));
function pingOuts() {
  if (!devices || !devices.phones.wants() || !macLeft() || devices.phones.using().length) return;
  for (const [id, x] of outs) {
    outs.delete(id);
    if (OUT.tell(id, 'phone')) devices.phones.ping({ id: x.id, n: conns.tasks.filter((t) => needsNow(t) && !t.hidden && !t.archived).length + 1, name: x.title, text: x.say });
  }
}
function pingNow() {
  if (!devices) return;
  const due = [];
  for (const [id, at] of pings) {
    const t = conns.task(id);
    if (!t || !needsNow(t)) { pings.delete(id); continue; }
    // (A sign-in is tried without them first. And a phone in use shows it itself.)
    if (!macLeft() || devices.phones.using().length || (/sign-in/.test(t.waiting) && Date.now() - at < 30000)) continue;
    if (Date.now() - at < 1000) continue;
    pings.delete(id);
    due.push(t);
  }
  if (due.length) pingOut(due);
}
setInterval(() => { if (pings.size && devices) pingNow(); if (outs.size) pingOuts(); }, 5000).unref();
function watchTasks() {
  const list = conns.tasks || [];
  const first = !taskWas.size;
  for (const t of list) {
    const was = taskWas.get(t.id);
    const is = t.there ? thereRaw(t) : t.status;
    taskWas.set(t.id, is);
    if (first || was === is || was === undefined || t.archived) continue;
    if (t.there ? is !== 'needs' && !t.there.mine : is === 'needs' ? waitsFor(t) : guestOn(t, t.turnOf)) continue; // (whose turn it is hears that)
    const name = taskName(t);
    if (is === 'needs' && t.there && !t.there.ask) continue; // (what it waits for is its owner's to give)
    if (is === 'needs') pingLater(t, false);
    if (is === 'needs' && t.waiting !== 'sign-in') {
      const q = askShown(t.id);
      notifyAway(`${name} needs you`, q ? q.ask || q.title || '' : t.key ? t.key.title || '' : 'Open the task to answer.', t.id);
      if (app.dock && allAway()) app.dock.bounce('informational');
    } else if ((is === 'done' || is === 'failed') && (was === 'running' || was === 'needs')) {
      if (!taskOnShow(t.id) && !devices.phones.shows(t.id)) conns.updateTask(t.id, { unseen: true });
      pingLater(conns.task(t.id), true);
      notifyAway(is === 'done' ? `${name} is done` : `${name} failed`, String(t.answer || t.error || '').replace(/\s+/g, ' ').slice(0, 200), t.id);
    }
  }
}

module.exports = { take,
  awayNow, allAway, macIdle, taskUp, tellAway, notifyAway, pingLater, pingSoon, needsNow, watchTasks };
