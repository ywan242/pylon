'use strict';
const SCR = require('./screens');
const crypto = require('crypto');
const NEEDS = require('./needs');
const path = require('path');
const os = require('os');
const fs = require('fs');
const PAST = require('./needs-past');
const { safely } = require('./typed-secret');
const { app, webContents, ipcMain } = require('electron');
const SHUT = require('./shut');
const { countdown } = require('./countdown');
const { Waits } = require('./ground');
// Handed in (main.js, give):
//   ai-main: agentName
//   ground: cmdScope prompts pushState sendNote kindOf param taskName wsOfTask isQuitting file sendPages wsNow AGENT_LABEL
//     isGoingAway calling allTabs trace
//   guests-main: guestsAsk
//   layout-main: paneNow signHeld awayWins
//   main: conns devices settingUp pylon workspaces tools settings voice guests DID setupAsks
//   messages-main: sendNowAt replyTask fileShown
//   notify-main: notifyAway awayNow allAway taskUp
//   paykey-main: keyWaits payWaits latePays lateMakes
//   phone-main: phoneMay
//   projects-main: productsNow
//   run-main: taskRunners atRest
//   sites-main: look
//   state-main: thereAsk thereOn
//   tabs-main: pagesHere connOfTab openTask
//   terminal-main: runAsk terms
//   things-main: videoWorkNow
//   voice-main: voicePhoneNow
//   workspaces-main: switchWs WS
let cmdScope, prompts, conns, pushState, notifyAway, sendNote, pagesHere, devices, paneNow, connOfTab, awayNow, kindOf, param,
  settingUp, keyWaits, payWaits, taskRunners, sendNowAt, latePays, lateMakes, replyTask, atRest, guestsAsk, thereAsk, pylon,
  runAsk, look, phoneMay, taskName, workspaces, wsOfTask, isQuitting, tools, file, signHeld, thereOn, sendPages, wsNow,
  switchWs, openTask, AGENT_LABEL, settings, agentName, fileShown, allAway, voice, voicePhoneNow, isGoingAway, guests, calling,
  DID, terms, productsNow, videoWorkNow, awayWins, allTabs, WS, taskUp, trace, setupAsks;
function take(o) {
  ({ cmdScope = cmdScope, prompts = prompts, conns = conns, pushState = pushState, notifyAway = notifyAway, sendNote = sendNote,
    pagesHere = pagesHere, devices = devices, paneNow = paneNow, connOfTab = connOfTab, awayNow = awayNow, kindOf = kindOf,
    param = param, settingUp = settingUp, keyWaits = keyWaits, payWaits = payWaits, taskRunners = taskRunners,
    sendNowAt = sendNowAt, latePays = latePays, lateMakes = lateMakes, replyTask = replyTask, atRest = atRest,
    guestsAsk = guestsAsk, thereAsk = thereAsk, pylon = pylon, runAsk = runAsk, look = look, phoneMay = phoneMay,
    taskName = taskName, workspaces = workspaces, wsOfTask = wsOfTask, isQuitting = isQuitting, tools = tools, file = file,
    signHeld = signHeld, thereOn = thereOn, sendPages = sendPages, wsNow = wsNow, switchWs = switchWs, openTask = openTask,
    AGENT_LABEL = AGENT_LABEL, settings = settings, agentName = agentName, fileShown = fileShown, allAway = allAway,
    voice = voice, voicePhoneNow = voicePhoneNow, isGoingAway = isGoingAway, guests = guests, calling = calling, DID = DID,
    terms = terms, productsNow = productsNow, videoWorkNow = videoWorkNow, awayWins = awayWins, allTabs = allTabs, WS = WS,
    taskUp = taskUp, trace = trace,
    setupAsks = setupAsks } = o);
}

const refusals = new Map(); // task → its latest pyl commands that ended on the user's own answer (NEEDS.theirs): no failed steps
// For what goes on by itself (an agent's run, a trigger, a watcher): no command's, and no screen's.
const outside = (fn) => cmdScope.exit(() => SCR.outside(fn));
function prompt(p, onAnswer, ms) {
  // One that only tells (nothing to choose but OK) is no box to click away: a slim line that fades by itself.
  if (!p.task && (p.buttons || []).length === 1 && p.buttons[0].id === 'ok' && !(p.fields || []).length) {
    p = Object.assign({}, p, { fade: true, tells: true });
    if (p.tone === 'needs') delete p.tab; // (what went wrong is said wherever they are, not only on that page)
  }
  const id = 'p' + crypto.randomBytes(4).toString('hex');
  const scope = cmdScope.getStore();
  // A sign-in outlives the command that asked for it (the agent's call ran out of time, or was
  // stopped): the user may be halfway through, and the next command joins the same wait.
  if (scope && p.type !== 'signin' && !p.lasts) scope.prompts.add(id);
  // Its command waits for the user, so it's asked again after a restart (did.js): not for a notice, nor a card a website raised.
  const waited = scope && scope.waits && p.task && p.type !== 'ack' ? scope : null;
  if (waited) waited.waits(true);
  if (p.task && p.type !== 'ack') cardLog(p.task, id, p.type, 'put up');
  // of: the screen it's on: the one that asked, or the one with its tab. None: every one, and the first answer counts.
  const entry = { onAnswer, p, waited, timer: null, of: p.tab ? SCR.all().find((s) => s.tabs && s.tabs.get(p.tab)) || SCR.here : SCR.asked() };
  prompts.set(id, entry);
  // A note that fades closes itself in the note's own time; this is the backstop for when the
  // note can't count (its layer off screen, the window hidden), so it never comes back later.
  if (!ms && p.fade) ms = 30000;
  if (ms) entry.timer = setTimeout(() => { if (p.task && needsPast) needsPast.went(p.task, id, 'time'); answer(id, p.type === 'question' ? 'timeout' : null); }, ms);
  // A task's own cards wait on its page (its dock), never over the window: the task gets an
  // orange dot in the left panel, and a notification when Pylon isn't in front.
  if (p.task && conns.task(p.task)) return id;
  // An app's own card (a website's "Save your password?", Sheets' "Saved"): shown in that app's
  // page, never over the window. One that only says how it went shows only if its page is on show.
  if (p.tab) {
    const t = entry.of.tabs.get(p.tab);
    if (!t || (p.fade && !entry.of.run(() => cardOnShow(t)))) { setImmediate(() => answer(id, null)); return id; }
    entry.card = Object.assign({ id }, p, { place: p.fade || p.tone === 'done' ? 'line' : 'corner' });
    entry.of.run(syncCards);
    pushState();
    if (!p.still && p.tone !== 'done' && p.type !== 'save') notifyAway(p.title || 'Pylon needs you', p.from || '', null);
    return id;
  }
  entry.said = Object.assign({ id }, p);
  SCR.each(() => sendNote('prompt', entry.said), entry.of && [entry.of]);
  // Not looking at Pylon: an app-level question gets a notification too.
  if (p.tone !== 'done' && p.type !== 'save') notifyAway(p.title || 'Pylon needs you', p.from || '', null);
  return id;
}
// A task's card (q), answered on this screen: the others that show it say where, for a moment.
// phone: the name of the phone it was answered on.
function answeredHere(task, q, phone) {
  const at = phone ? null : SCR.now(), by = phone || macOf(at);
  SCR.each((s) => { if (s !== at) pagesHere('answered', { task, q, by }); });
  if (devices) devices.phones.answered(task, q, by, phone);
}
const macOf = (s) => (s.seat ? s.seat.name : devices.name());
const KIND_OF = { key: 'key', pay: 'pay', signin: 'signin', question: 'question', approve: 'approve' };
function answer(id, choice, values) {
  const e = prompts.get(id);
  if (!e) return;
  prompts.delete(id);
  clearTimeout(e.timer);
  if (e.card) { e.of.inNote.delete(id); pushState(); }
  if (e.waited && !['timeout', 'gone', null, undefined].includes(choice)) e.waited.waits(false); // it does something with that now
  // (back: taken back by the agent that asked, or its lead. No line stays.)
  if (e.p.task && choice === 'back') tookBack(e.p.task, id, e.p.type);
  else if (e.p.task) closed(e.p.task, id, KIND_OF[e.p.type] || e.p.type, e.p.type === 'question' ? askedSaid(e.p.title, choice, values) : NEEDS.wordsOf(e.p, choice, values), saidOn(e.p.type, choice, values));
  // Answered on another screen: it says so there for a moment.
  const by = !e.of && choice !== null && choice !== undefined ? SCR.asked() : null;
  SCR.each((s) => sendNote('prompt-done', by && s !== by ? { id, by: macOf(by) } : id), e.of && [e.of]);
  SCR.each(() => { if (noteBox.was) noteBox.was.done = Date.now(); });
  try { e.onAnswer(choice, values); } catch (err) { console.error(err); }
}
/* An app's cards: in its page while that page is on show (the note view placed over it), waiting
   on its tab while it isn't. The tab's connection gets the orange dot meanwhile. Any app can raise
   one: prompt({ tab, … }). */
// On show: the tab in front, or the page beside the task in front (a site signed in to there).
const cardOnShow = (t) => !!t && (tabs.active === t || paneNow() === t);
function syncCards() {
  for (const [id, e] of prompts) {
    if (!e.card || e.of !== SCR.now()) continue;
    const t = tabs.get(e.card.tab);
    if (!t) { answer(id, e.card.type === 'approve' ? 'deny' : null); continue; }
    const on = cardOnShow(t);
    if (on && !inNote.has(id)) { inNote.add(id); sendNote('prompt', e.card); }
    else if (!on && inNote.has(id)) {
      inNote.delete(id);
      // Only saying how it went: gone with its page; one that needs you waits for it.
      if (e.card.place === 'line') answer(id, null); else sendNote('prompt-done', id);
    }
  }
}
// The tabs with an app card waiting on them, and the connections they belong to.
function cardsWaiting() {
  const tabsOn = new Set(), connsOn = new Set();
  for (const e of prompts.values()) {
    if (!e.card || e.card.place === 'line') continue;
    const t = e.of.tabs.get(e.card.tab);
    if (!t || e.of.run(() => cardOnShow(t))) continue;
    tabsOn.add(t.id);
    const c = connOfTab(t);
    if (c) connsOn.add(c.id);
  }
  return { tabsOn, connsOn };
}
// Opening a finished task's page (or coming back to Pylon on it) clears its blue dot.
function seenTask() {
  const t = tabs && tabs.active;
  if (!t || awayNow()) return;
  // A connection just set up: its page or the conversation is here, so its row in the left panel goes.
  const on = kindOf(t) === 'connection' ? param(t, 'id') : '', talk = kindOf(t) === 'task' ? param(t, 'id') : '';
  if ((on || talk) && settingUp && settingUp.seen((c) => c.id === on || c.setup.task === (talk || ((conns.get(on) || {}).setup || {}).task))) pushState();
  if (kindOf(t) !== 'task') return;
  const task = conns.task(param(t, 'id'));
  if (task && task.unseen) conns.updateTask(task.id, { unseen: false });
}

const WHY = {
  vault: 'The vault always asks',
  trigger: 'Triggers always ask',
  agent: 'It reaches another workspace, or puts away an agent of yours',
  add: 'Adding a connection always asks',
  remove: 'Removing a connection always asks',
  'vault-keep': 'The vault always asks',
  handover: 'Handing a key to a new place always asks',
};
// What a task still waits on, if anything: one wait ending doesn't end the others.
function stillWaiting(task) {
  if (signWaits.live(task)) return 'sign-in';
  const card = asks.line(task).find(x => !x.left);
  if (card) return card.type === 'question' ? 'question' : 'approval';
  if (keyWaits.live(task)) return 'key';
  if (payWaits.live(task)) return 'pay';
  const guide = pylon && pylon.guideOf(task);
  if (guide && !guide.end) return 'guide';
  return pylon && pylon.manualOf(task) ? 'manual' : '';
}
function waitDone(task, ran) {
  const now = task && conns.task(task);
  if (!now || now.status !== 'needs') return;
  const left = stillWaiting(task);
  if (left) { if (now.waiting !== left) conns.updateTask(task, { waiting: left }); }
  else if (['approval', 'question'].includes(now.waiting)) {
    // pyl ask calls onWait before the first card exists. Every overlapping card can therefore
    // have ran=false, even though the runner is still working when the last card closes.
    const running = ran || (taskRunners.get(task) || {}).busy;
    conns.updateTask(task, { status: running ? 'running' : 'done', waiting: '' });
  }
}
// Something is being written for it: on a page that's still there (a closed one took its words with it), or in the floating one.
// (Beside the question, not in it: a question goes to its pages whole.)
const writings = new WeakMap();
const writingOn = (q) => { const w = writings.get(q); return !!w && ((w.float && !!floatView) || [...w.on].some(([wc, url]) => !wc.isDestroyed() && wc.getURL() === url)); };
const asks = new Waits(); // task id → { id, title, ask, detail, why, kind, conn, always }
/* A question (pyl ask) and an approval outlive the command that asked: when that one runs out of
   time, is cut off, or Pylon restarts, the card stays (left) until the user answers it, or the
   agent takes it back. It's kept with the task (its `open`). With no command waiting, the answer
   goes to the agent as a message; a yes also lets that very thing through, once (see okd). It
   changes nothing about the agent, which is done, or at work on something else: only its card is
   there, in Needs you always, on its own page while it's at rest. A key and a payment stay too, but
   not past a restart. */
const openOf = (task) => (conns.task(task) || {}).open || [];
const sameAsk = (x, q) => x.id === q.id || (q.okey || x.okey ? x.okey === q.okey : x.ask === q.ask);
function keepAsk(task, q) {
  const its = q.okey ? Object.fromEntries(['type', 'okey', 'title', 'detail', 'mono', 'yes', 'no', 'why', 'kind', 'conn', 'always', 'alwaysFirst', 'risky', 'things'].map((k) => [k, q[k]])) : { options: q.options, multi: q.multi, things: q.things, files: q.files };
  conns.updateTask(task, { open: openOf(task).filter((x) => !sameAsk(x, q)).concat([{ id: q.id, ask: q.ask, ...its, ...(q.who ? { who: q.who } : {}), ...(q.for ? { for: q.for } : {}), from: q.from, at: q.at || Date.now() }]) });
}
// The user stopped the agent themself: they're done with what it asked.
// Its command was cut off because nobody wants it any more: the user pressed Stop, or the agent itself just stopped it
// (told no in a message, say). Its card goes then; one whose command only ran out of time stays.
const calledOff = (task) => userStopped(task) || Date.now() - ((taskRunners.get(task) || {}).tookBack || 0) < 5000;
const userStopped = (task) => !!(taskRunners.get(task) || {}).stopped && !sendNowAt.has(task);
/* What an approval is for, to the letter: the card's words, where it goes, and the whole command as it
   was typed, with what's in the files it names (`exact` instead, for a step on a page or a script's
   call; `also`: what else it is about, that the card can't show whole). A yes given after its command
   had gone counts for that alone, once, for OK_MS; Stop takes it back. With nothing to tell it by, never. */
const OK_MS = 2 * 3600000;
const HASHED = 32e6; // of all the files together; past that, one is told by which it is and when it was written
function stampOf(s) {
  if (!s || !s.argv) return '';
  let left = HASHED;
  const files = [...new Set(s.argv.flatMap((a) => [a].concat(a.length < 4000 ? a.split(/[\s=@]+/) : [])))].filter((a) => a && a.length < 1000).slice(0, 200).flatMap((a) => {
    try {
      const f = path.resolve(s.cwd || '/', a.replace(/^~(?=\/)/, os.homedir())), st = fs.statSync(f);
      if (!st.isFile()) return [];
      if (st.size > left) return [[f, st.size, [st.ino, st.mtimeMs, st.ctimeMs]]];
      left -= st.size;
      return [[f, st.size, crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')]];
    } catch (e) { return []; }
  });
  return JSON.stringify([s.argv, files]);
}
function okeyOf(words, conn, exact, also) {
  const by = exact || stampOf(cmdScope.getStore()) || also || crypto.randomBytes(16).toString('hex');
  const c = (conn && conns.get(conn)) || {};
  return crypto.createHash('sha256').update(JSON.stringify([exact ? words[0] : words, conn || '', c.url || '', c.baseUrl || '', c.host || '', c.user || '', c.port || '', by, also || ''])).digest('hex');
}
const oksOf = (task) => ((conns.task(task) || {}).oks || []).filter((x) => Date.now() - x.at < OK_MS);
function okd(task, okey) {
  const x = oksOf(task).find((y) => y.key === okey);
  if (x) conns.updateTask(task, { oks: oksOf(task).filter((y) => y.key !== okey) });
  return x ? x.choice : '';
}
const keepOk = (task, key, choice, words) => conns.updateTask(task, { oks: oksOf(task).filter((y) => y.key !== key).concat([{ key, choice, words: String(words || '').slice(0, 600), at: Date.now() }]).slice(-20) });
// What it was told yes to and hasn't used: taken back (words: only those). → what they were
function takeBack(task, words) {
  const w = String(words || '').toLowerCase(), its = (x) => !w || String(x).toLowerCase().includes(w), gone = [];
  const oks = oksOf(task);
  if ((conns.task(task) || {}).oks && oks.some((x) => its(x.words))) { gone.push(...oks.filter((x) => its(x.words)).map((x) => String(x.words).split('\n')[0])); conns.updateTask(task, { oks: oks.filter((x) => !its(x.words)) }); }
  for (const [k, x] of latePays) if (x.task === task && its(x.title)) { latePays.delete(k); gone.push(x.title); }
  if (!w) for (const k of lateMakes) if (k.startsWith(`${task} `)) lateMakes.delete(k);
  return gone;
}
// What came of a card after its command had gone, told to the agent: the user's click, as their message.
// re: what the card asked, shown above the answer: by now it can stand far from it.
function lateSaid(task, words, full, re) {
  const t = conns.task(task);
  if (t && !t.archived) replyTask(t, words, [], { full, late: true, ...(re ? { re } : {}) });
}
function dropAsk(task, id) {
  asks.drop(task, id);
  if (openOf(task).some((x) => x.id === id)) conns.updateTask(task, { open: openOf(task).filter((x) => x.id !== id) });
}
// Its agent is archived: a card of Pylon's own there (approve's `stays`) ends, so that what waits for it does too. Not a yes.
function staysOver(task) { for (const q of asks.line(task)) if (q.stays && !q.left) { answer(q.id, 'back'); dropAsk(task, q.id); } }
// (A sign-in goes on when its agent's turn has ended: pylon.js letGo.)
const openNow = (t) => atRest(t) && (signWaits.has(t.id) || myAsks(t).length > 0 || keyWaits.has(t.id) || payWaits.has(t.id));
const myAsks = (t) => asks.line(t.id).filter((q) => !guestsAsk(t, q)); // (one for a guest is answered over there)
const openKind = (t) => (!openNow(t) ? '' : myAsks(t).length ? (myAsks(t)[0].type === 'question' ? 'question' : 'approval') : keyWaits.has(t.id) ? 'key' : payWaits.has(t.id) ? 'pay' : 'sign-in');
// The key or payment card its own page shows (W): as askShown, below.
const waitShown = (W, t) => (t.status === 'needs' && W.live(t.id)) || (atRest(t) && W.get(t.id)) || null;
// The question or approval its own page shows: one a command waits for, else one left open while it's at rest.
const askShown = (id) => { const t = conns.task(id); return t && t.there ? thereAsk(t) : askHere(id); };
// A card a watch waits for (src/watch-wait.js), not what its agent was doing: its work is done all the same.
const restsOn = (task, q) => [signWaits, keyWaits].some((W) => W.line(task).some((w) => w.id === q && w.rests));
const askHere = (id) => { const t = conns.task(id), l = t ? myAsks(t) : asks.line(id); return l.find((x) => !x.left) || (atRest(t) && l[0]) || null; };
/* One left open and answered right after a restart, before the command that waited for it has asked again (did.js): the answer
   goes as a message, as always, and is kept a moment. The command asks: it gets it there, and no card goes up again.
   what: the question, or an approval's key; r: the answer; got(): the command has it. */
const SOON = 130000; // as long as pyl waits for Pylon to be back
const soon = new Map();
function keepSoon(task, what, r, got) {
  const t = conns.task(task);
  if (t && t.run && DID && DID.waited(t.run)) soon.set(`${task}\n${what}`, { r, at: Date.now(), got });
}
function answeredSoon(task, what) {
  const k = `${task}\n${what}`, x = soon.get(k);
  soon.delete(k);
  if (!x || Date.now() - x.at > SOON) return null;
  if (x.got) x.got();
  return x.r;
}
// As Pylon starts: the questions still open, back on their cards.
function openAsks() {
  for (const t of conns.tasks) for (const q of t.open || []) if (!asks.line(t.id).some((x) => x.id === q.id)) { asks.set(t.id, q.okey ? { ...q, left: true } : { ...q, type: 'question', options: q.options || [], why: '', left: true }); cardLog(t.id, q.id, q.okey ? 'approve' : 'question', 'put back'); }
}
/* Everything that waits for the user, newest first: every card of every agent, in every workspace. It's between the
   agent and the user: no other agent is told of it, not its lead either (the user, 28 Dec 2026). */
const openSince = new Map(); // what has no card of its own (steps on a page, a command): since when
function cardsWait(t) {
  if (t.there) { const q = thereAsk(t, true); return q ? NEEDS.cardsOf({ asks: [Object.assign({ at: t.updated }, q)], signs: [], keys: [], pays: [] }) : []; }
  const on = t.status === 'needs', l = (W) => W.line(t.id); // (a card there waits, whatever its agent is at)
  const g = on && pylon && pylon.guideOf(t.id);
  const c = NEEDS.cardsOf({ asks: myAsks(t), signs: l(signWaits), keys: l(keyWaits), pays: l(payWaits), guide: g && !g.end ? g : null, runAsk: runAsk(t.id),
    page: on && t.waiting === 'manual' && pylon && pylon.manualOf(t.id) ? 'Waits for you to hand the page back' : '' });
  for (const x of c) { const s = x.conn && conns.get(x.conn); if (s) x.site = Object.assign({ name: s.name }, look(s)); }
  if (t.setup) for (const x of c) x.for = setupAsks.lineFor(t); // (whom it's for, and what; '' when the user began it)
  for (const x of c) if (!x.at) { const k = `${t.id} ${x.q}`; if (!openSince.has(k)) openSince.set(k, Date.now()); x.at = openSince.get(k); }
  return c;
}
function needsList() {
  const out = conns.tasks.filter((t) => phoneMay(t.id)).flatMap((t) => cardsWait(t).map((c) => Object.assign(c, { task: t.id, name: taskName(t), ws: workspaces.of(wsOfTask(t)).name })));
  const there = new Set(out.map((c) => `${c.task} ${c.q}`));
  for (const k of openSince.keys()) if (!there.has(k)) openSince.delete(k);
  if (needsPast && !isQuitting()) try { needsPast.saw(out); } catch (e) { console.error('The history of Needs you:', e); }
  return out.sort((a, b) => b.at - a.at);
}
// What becomes of every card, for pyl pylon log: which one and of what kind, never a word of it.
const cardLog = (task, id, kind, what) => trace('card ' + task, id, kind, what);
// The history of it: what came of every card (needs-past.js). From when the open ones are back on their cards (openAsks).
let needsPast = null;
const needsPastNow = () => needsPast;
const hideKeys = (s) => tools.redact(s).replace(/•••• \((?:from the vault|a key: save it with save-secret|the key [\w-]+)\)/g, '••••');
function openPast() {
  needsPast = PAST.past({ file: file('needs-past.jsonl'),
    hide: hideKeys,
    // While Pylon fills a sign-in in, it has no card for a moment; another Pylon's is out of reach for a while.
    wait: (e) => { const t = conns.task(e.task); return !!t && ((e.k === 'signin' && signHeld.has(e.task)) || (!!t.there && !t.archived && !thereOn(t))); },
    why: (e) => { const t = conns.task(e.task); return t && t.archived ? 'archived' : userStopped(e.task) ? 'stopped' : ''; },
    rests: (id) => { const t = conns.task(id); return !t || t.archived || atRest(t); },
    before: () => PAST.fromSteps(conns.tasks.filter((t) => !t.hidden && !t.improve && !t.there)).map((e) => { const t = conns.task(e.task); return Object.assign(e, { name: taskName(t), ws: (workspaces.of(wsOfTask(t)) || {}).name || '' }); }),
    moved: () => setImmediate(() => { if (isQuitting()) return; sendPages('needs', null); if (devices) devices.phones.tell(); }) });
}
// The step a conversation was at then.
const stepBy = (t, at) => { let i = (t.steps || []).length - 1; while (i > 0 && !(t.steps[i].at <= at)) i--; return i; };
// Some of it, for the page (needs-past) and the phones (past): newest end first. before: the id of the last one it has.
// step: the one it came after in its conversation, -1: none (gone: that conversation is no more).
function pastList(before, n) {
  if (!needsPast) return { list: [], more: false };
  const r = needsPast.page(String(before || ''), Math.min(500, Math.max(1, n | 0 || 50)));
  return { more: r.more, list: r.list.map(({ q, before: old, ...e }) => {
    const t = conns.task(e.task), w = t && workspaces.of(wsOfTask(t)), step = t ? stepBy(t, e.at) : -1;
    return Object.assign(e, { q, name: t ? taskName(t) : e.name || '', ws: (w && w.name) || e.ws || '' }, old ? { before: true } : {}, t ? { step } : { gone: true }, t && t.archived ? { archived: true } : {});
  }) };
}
// Opened from there: its conversation, at the user's answer to it, else at the step it came after (task.js, goPlace; a moment long).
const places = new Map(); // task → { step, at }
function pastOpen(id) {
  const e = needsPast && needsPast.one(id), t = e && conns.task(e.task);
  if (!t) return false;
  if (wsOfTask(t) !== wsNow() && workspaces.get(wsOfTask(t))) switchWs(wsOfTask(t)); // (as from the left panel)
  openTask(t.id);
  const S = t.steps || [], end = (e.end || {}).at || 0;
  const said = end ? S.findIndex((s) => s.kind === 'you' && s.re && !s.from && s.at >= end - 1500 && (s.at < end + 3000 || s.re === e.title)) : -1;
  placeAt(t.id, said < 0 ? stepBy(t, e.at) : said);
  return true;
}
function placeAt(id, step) { places.set(id, { step, at: Date.now() }); sendPages('tasks', null); }
const placeOf = (id) => { const p = places.get(id); if (p && Date.now() - p.at > 15000) places.delete(id); return places.get(id) || null; };
// What the user did with a question (q: its words), as the line that stays. With a secret in what they typed: only that they answered.
function askedSaid(q, choice, v) {
  const own = choice === 'answer' && v && !v.auto ? (v.own === undefined ? v.text : v.own) : '';
  return safely(q, own, '', hideKeys) ? 'Answered' : NEEDS.wordsOf({ type: 'question' }, choice, v);
}
// What the user picked, or wrote on a question, whole. Nothing of what's typed for a key, a sign-in or a payment.
function saidOn(type, choice, v) {
  if (type === 'approve') return { choice, ...(v && v.wrote ? { how: 'wrote' } : {}) };
  if (type !== 'question') return v && v.wrote ? { how: 'wrote' } : {};
  if (choice !== 'answer' || !v) return { choice: 'skip' };
  const own = String(v.own === undefined ? v.text || '' : v.own).trim();
  if (v.by) return { choice, how: 'lead' };
  return { choice, picked: [].concat(v.picked || []).map(String), ...(own ? { wrote: own } : {}), ...(v.files ? { files: v.files } : {}), ...(v.auto ? { how: 'auto' } : {}) };
}
let needsTimer = null;
function needsMoved() { if (!needsTimer) needsTimer = setTimeout(() => { needsTimer = null; if (isQuitting()) return; pushState(); sendPages('needs', null); }, 60); }
// What came of a card, kept with its agent: the line that stays where it was shown in a conversation.
// more: what they picked or wrote, for the history (saidOn).
function closed(task, id, kind, said, more) {
  if (task) cardLog(task, id, kind, !said ? 'no answer now' : kind === 'question' && more && more.choice === 'skip' ? 'skipped' : 'answered');
  if (task && needsPast) needsPast.did(task, id, said, more);
  const t = task && said && conns.task(task);
  if (t) conns.updateTask(task, { closed: (t.closed || []).filter((x) => x.id !== id).concat([{ id, kind, said, at: Date.now() }]).slice(-40) });
}
/* An agent that names another one whose card waits: the card itself goes under its words, so nobody
   has to look for it. Kept in the step as { task, q, k, name }: how it stands is worked out as it's shown. */
function cardsNamed(task) {
  const at = task.steps.map((s) => s.kind === 'text' && !s.sub).lastIndexOf(true), s = task.steps[at];
  if (!s || s.at < (task.turnAt || 0)) return;
  const l = needsList().filter((c) => c.task !== task.id);
  // (Every agent there is, not only those that wait: a name may be another one's.)
  const ids = l.length ? NEEDS.named(s.text, conns.tasks.filter((x) => (x.kind === 'agent' || l.some((c) => c.task === x.id)) && phoneMay(x.id)).map((x) => ({ id: x.id, name: taskName(x), near: wsOfTask(x) === wsOfTask(task) }))) : [];
  const needs = ids.flatMap((id) => l.filter((c) => c.task === id)).slice(0, 4).map((c) => ({ task: c.task, q: c.q, k: c.k, name: c.name, at: Date.now() }));
  if (needs.length) conns.updateTask(task.id, { steps: task.steps.map((x, i) => (i === at ? Object.assign({}, x, { needs }) : x)) });
}
// How those of a conversation stand: by step, each { task, name, card } or { …, said }. A card named again
// further down is only there.
function needsIn(task) {
  const out = {}, seen = new Set(), key = (n) => `${n.task} ${n.k === 'question' || n.k === 'approve' ? n.q : n.k}`;
  for (let i = (task.steps || []).length - 1; i >= 0; i--) {
    const l = (task.steps[i].needs || []).filter((n) => !seen.has(key(n)));
    if (!l.length) continue;
    out[i] = l.map((n) => {
      seen.add(key(n));
      const t = phoneMay(n.task), one = n.k === 'question' || n.k === 'approve', x = { task: n.task, name: (t ? taskName(t) : n.name) + (t && wsOfTask(t) !== wsOfTask(task) ? ` in ${workspaces.of(wsOfTask(t)).name}` : '') };
      // (A sign-in, a key or a payment asked again is another card for the same thing.)
      const c = t && cardsWait(t).find((y) => (one ? y.q === n.q : y.k === n.k));
      if (c) return Object.assign(x, { card: c });
      const was = ((t || conns.task(n.task) || {}).closed || []).filter((y) => (one || n.k === 'open' ? y.id === n.q : y.kind === n.k && y.at >= n.at)).pop();
      return Object.assign(x, { said: was ? was.said : n.k === 'open' ? 'It went on' : 'No longer needed' });
    });
  }
  return out;
}
// The cards over the box of a conversation: its own, the oldest first, then those of what it has set up (setup-asks.js), and of
// the agents it speaks of (near: needsIn's).
function cardsOver(task, near) {
  const by = (l) => l.sort((a, b) => a.at - b.at), name = task.kind === 'agent' || task.there ? taskName(task) : AGENT_LABEL[task.agent] || taskName(task);
  const its = setupAsks.cardsFor(task);
  const left = (c) => [asks, keyWaits, payWaits].some((W) => W.line(task.id).some((x) => x.id === c.q && x.left));
  return by(cardsWait(task).map((c) => Object.assign(c, { task: task.id, name, ...(left(c) ? { left: true } : {}) })))
    .concat(by(its), by(Object.values(near || {}).flat().filter((n) => n.card && !its.some((c) => c.task === n.task && c.q === n.card.q)).map((n) => Object.assign({}, n.card, { task: n.task, name: n.name }))));
}
// Which card the user comes for, from Needs you or a notification: open there, whatever was (task.js, a moment long).
const fronts = new Map(); // task → { q, at }
function cardFront(id, q) {
  const t = conns.task(id), c = t && (q || (cardsWait(t).sort((a, b) => b.at - a.at)[0] || {}).q);
  if (!c) return;
  fronts.set(id, { q: String(c), at: Date.now() });
  sendPages('tasks', null);
}
const frontOf = (id) => { const f = fronts.get(id); if (f && Date.now() - f.at > 15000) fronts.delete(id); return fronts.get(id) || null; };
const tookBack = (task, id, kind) => { if (needsPast) needsPast.went(task, id, 'back'); cardLog(task, id, kind, 'taken back'); };
const cardBack = (task, q) => { tookBack(task, q.id, q.type); dropAsk(task, q.id); };
// Its question to the user that stands for another agent's, which that one (by) took back. → whether no command waited for it
function passedBack(task, q, by) {
  const left = !!q.left;
  if (left) cardBack(task, q); else answer(q.id, 'back', { by, went: true });
  sendPages('tasks', null);
  return left;
}
// pyl ask --cancel: the agent takes one back (its words), or all of its questions (an approval only by its words).
// live: also a question a command of its still waits for (in the background, say).
function cancelAsk(task, words, live) {
  const kept = (x) => live && x.type === 'question' && openOf(task).some((y) => y.id === x.id);
  const w = String(words || '').trim().toLowerCase(), l = asks.line(task).filter((x) => (x.left || kept(x)) && (w ? `${x.ask} ${x.detail || ''}`.toLowerCase().includes(w) : !x.okey));
  for (const q of l) if (q.left) cardBack(task, q); else answer(q.id, 'back', {});
  const cards = w ? [keyWaits, payWaits].flatMap((W) => W.line(task).filter((x) => x.left && x.title.toLowerCase().includes(w))) : [];
  for (const x of cards) { if (needsPast) needsPast.went(task, x.id, 'back'); answer(x.id, null); }
  if (l.length || cards.length) sendPages('tasks', null);
  return l.map((q) => q.ask).concat(cards.map((x) => x.title), w ? takeBack(task, w) : []);
}
// A task waiting for a sign-in: its card, answered from the task's page instead.
const signWaits = new Waits(); // task id → { id: the card's prompt id, card: its words and buttons }
// Why a card asks: the vault, a trigger… always do; an action asks only on a production server.
function whyOf(kind, task, conn) {
  if (WHY[kind]) return WHY[kind];
  const c = conn && conns.get(conn);
  if (c && c.production) return `${c.name} is a production server`;
  return '';
}
// An approval card: `ask` is the question in a few words ("Run on prod-web-1?"), `what` the one
// thing it's about (a command, a file, an address; `mono` shows it as code), `yes`/`no` the
// buttons' words ("Run it" / "Don't run"). Older callers give a title ("run a command on …").
// approveWhy says how it went: 'allow', 'deny', or 'none' (no answer in time: not a no).
// approve is the yes/no of it. A task's approval also puts the task in "needs you", so its page
// shows the question (the card in the corner stays out of the way while that page is open), and
// it waits as long as Settings › Approval says.
function approve(o) { return approveWhy(o).then((r) => r === 'allow'); }
const approvalWait = () => { const m = (settings.get('gate') || {}).wait; return m > 0 ? m * 60000 : 7 * 24 * 3600000; };
// `always`: a third answer, first and primary ("Always allow Runpod"), resolving to 'always'.
// `stays`: no command of the agent's waits for it, so a message to the agent isn't a no; it ends as the agent is archived (staysOver).
function approveWhy({ kind, who, host, title, detail, ms, task, conn, ask, what, mono, yes, no, always: alwaysLabel, exact, also, shows, stays }) {
  const scope = cmdScope.getStore() || {};
  const okey = task && conns.task(task) ? okeyOf([kind, host || '', ask || title || '', what !== undefined ? what : detail || ''], conn, exact, also) : '';
  // Said yes to after its last command had gone.
  const had = okey && okd(task, okey), late = okey && task && answeredSoon(task, okey);
  const say = (r) => { if (r === 'deny') scope.no = true; else if (r !== 'none' && okey && !exact) (scope.oks = scope.oks || []).push([task, okey, r, `${ask || title || ''}\n${what !== undefined ? what : detail || ''}`]); return r; };
  if (had) return Promise.resolve(say(had));
  if (late) return Promise.resolve(say(late.choice === 'deny' ? 'deny' : 'allow'));
  return new Promise((resolve) => {
    const name = agentName(who);
    const risky = kind === 'danger' || kind === 'sudo';
    const q = ask || (title ? title[0].toUpperCase() + title.slice(1).replace(/[.?]*$/, '?') : 'Allow this?');
    const p = { task: task || '',
      type: 'approve', tone: risky ? 'needs risky' : 'needs', from: `${name} asks${host && host !== 'Pylon' ? ' · ' + host : ''}`, state: risky ? 'Risky' : '',
      title: q, detail: what !== undefined ? what : detail || '', mono: !!mono,
      buttons: (alwaysLabel ? [{ id: 'always', label: alwaysLabel, primary: true }, { id: 'allow', label: yes || 'Allow' }] : [{ id: 'allow', label: yes || 'Allow', primary: true }]).concat([{ id: 'deny', label: no || 'Don’t allow' }]),
      why: whyOf(kind, task, conn),
    };
    const t0 = task && conns.task(task);
    const wasRunning = t0 && t0.status === 'running';
    const ran = wasRunning || (!!task && asks.line(task).some((x) => x.ran));
    if (wasRunning) conns.updateTask(task, { status: 'needs', waiting: 'approval' });
    const id = prompt(p, (c) => {
      const x = okey && asks.line(task).find((y) => y.id === id);
      // No answer (out of time, or its command was cut off): the card stays.
      if (x && !['always', 'allow', 'deny'].includes(c) && !calledOff(task)) { x.left = true; x.ran = false; scope.kept = true; sendPages('tasks', null); } else if (x && !isQuitting()) { dropAsk(task, id); sendPages('tasks', null); }
      waitDone(task, ran);
      resolve(say(c === 'always' && alwaysLabel ? 'always' : c === 'allow' || c === 'always' ? 'allow' : c === 'deny' ? 'deny' : 'none'));
    }, ms || approvalWait());
    if (task && conns.task(task)) {
      // On the task's page, a question: "Run a command on prod-web-1?"
      const always = alwaysLabel || '';
      const x = { id, ran, type: 'approve', okey, title: p.title, ask: q, detail: p.detail, mono: p.mono, yes: yes || '', no: no || '', why: p.why, kind, conn: conn || '', always, alwaysFirst: !!alwaysLabel, from: p.from, risky, things: (shows || []).slice(0, 3).map(fileShown).filter(Boolean), ...(stays ? { stays: true } : {}) };
      // Asked again (or the same to the user's eye: its script or file has changed since): the new card takes the old one's place.
      const asSeen = (y) => y.okey && y.conn === x.conn && y.ask === q && y.detail === p.detail && !/… \(cut at \d+/.test(p.detail);
      for (const y of asks.line(task)) if (y.left && (y.okey === okey || asSeen(y))) { x.at = y.at; dropAsk(task, y.id); }
      asks.set(task, x);
      keepAsk(task, x);
      sendPages('tasks', null);
    }
  });
}

// An agent's question (pyl ask): one plain question and a few answers to pick from, as Claude Code
// asks; the user can always type their own instead. It shows on the task's page while that page is
// open, else as the card in the corner, and puts the task in "needs you" until it's answered. The
// same question asked again (the agent's command ran out of time) joins the same wait.
// Resolves to { picked: [labels], text } or null (skipped, or no answer in time: { none: true }).
const questions = new Map(); // task id (or who) + question → the promise
// `auto` ({ ms, pick, waits }): nobody answering picks `pick` after a countdown on the card
// (countdown.js), once nothing is in its way: `waits` says what is ("RunPod"), and the card too. Only Pylon's own questions have one (Update Pylon):
// pyl ask has no way to ask for it.
const counting = new Set(); // the countdowns there are now
const TYPING_MS = 2 * 60 * 1000; // writing goes on this long after a letter; Pylon untouched this long is left alone
const touched = () => { for (const c of [...counting]) c.touch(); };
let touchedAt = Date.now(); // the last key, click or scroll anywhere in Pylon
const setTouchedAt = (v) => { touchedAt = v; };
let typedAt = 0; // a letter typed in any page of Pylon's: a pause in writing isn't leaving it alone
// Any key, click or scroll in Pylon's window, whichever page it's on (⌘ and the like alone don't count).
app.on('web-contents-created', (e, wc) => wc.on('input-event', (ev, input) => {
  if (!input) return;
  if ((input.type === 'rawKeyDown' || input.type === 'keyDown') && String(input.key || '').length === 1) {
    if (!input.meta && !input.control) { typedAt = Date.now(); written.set(wc, typedAt); }
    else if (input.meta && /^v$/i.test(input.key)) written.set(wc, Date.now()); // pasted: in it as if typed
  }
  if (/^(mouseDown|mouseWheel|keyDown|rawKeyDown)$/.test(input.type)) touchedAt = Date.now();
  if (!counting.size) return;
  if (input.type === 'mouseDown' || input.type === 'mouseWheel' || ((input.type === 'rawKeyDown' || input.type === 'keyDown') && !/^(Meta|Control|Alt|Shift|CapsLock|Fn)/.test(String(input.key || input.keyCode || input.code || '')))) touched();
}));
// Nobody is at Pylon: untouched, with another app in front; or in front, with the whole Mac untouched.
function leftAlone() {
  if (Date.now() - touchedAt < TYPING_MS) return false;
  if (allAway()) return true;
  try { return require('electron').powerMonitor.getSystemIdleTime() > 300; } catch (e) { return false; }
}
// (After an error it's neither: that call is over.)
const inCall = () => !!voice && ['starting', 'live'].includes(voice.state());
// Other tasks at work, a crew member answering the user on a task's page too. And a call: its voice would go on
// without Pylon behind it. (A task whose agent goes on by itself loses nothing: src/holder.js.)
const cutOff = (t) => ((t.status === 'running' || t.status === 'needs') && !t.run) || (t.crew && (t.crew.members || []).some((m) => m.now));
function othersBusy(task) {
  if (inCall()) return 'your call';
  const l = conns.tasks.filter((t) => cutOff(t) && (t.id !== task || t.crew));
  return !l.length ? '' : l.length > 1 ? `${l.length} tasks` : taskName(l[0]).slice(0, 28);
}
// Nobody would notice a restart: the window is closed, no agent at work, and nobody uses this Pylon from elsewhere. (An agent
// that waits for the user isn't at work: it goes on under its holder, and asks again.)
async function quiet() {
  if (!SHUT.long() || inCall() || voicePhoneNow() || isGoingAway()) return false;
  if (devices.home.using().length || devices.phones.using().length || guests.using().length) return false;
  if (conns.tasks.some((t) => t.status === 'running' || cutOff(t)) || [...taskRunners.values()].some((r) => r.busy && !r.proc) || calling.size || (DID && DID.busy())) return false;
  // What a restart would end: a server's session, a command in a conversation's terminal, a project's page being run, a download, a video being made.
  if ([...terms.values()].some((tm) => tm.proc && (tm.running !== false || tm.pending)) || (productsNow() && productsNow().live.size) || loading.size || (videoWorkNow() && videoWorkNow().making.size)) return false;
  if (awayWins.size) return false; // a page in a window of its own is still there to use
  if (allTabs().some((t) => t.unsaved) || [...WS.values()].some((B) => B.sheets && B.sheets.unsaved().length)) return false;
  // What's written and not sent: a website's form comes back empty, and so do Pylon's own boxes (a comment, a question's
  // own words, a form in Settings), except a conversation's, which is kept (DRAFTS).
  const own = [];
  for (const wc of webContents.getAllWebContents()) if (!wc.isDestroyed() && halfWritten(wc)) { if (/^https?:/.test(wc.getURL())) return false; own.push(wc); }
  const said = await Promise.all(own.map((wc) => Promise.race([wc.executeJavaScript(IN_BOXES).catch(() => false), new Promise((r) => setTimeout(r, 3000, false))]))); // (one that doesn't answer can't be written in either)
  return !said.some(Boolean) && SHUT.long();
}
const IN_BOXES = `[...document.querySelectorAll('textarea, input:not([type]), input[type=text], input[type=email], input[type=url], input[type=password], input[type=number]')]
  .some((b) => b.id !== 'replyText' && b.value.trim() && b.value !== b.defaultValue && b.getClientRects().length)`;
const loading = new Set(); // downloads on their way
const written = new WeakMap(); // a page → when a letter was last typed or something pasted in it, until it moves on
ipcMain.on('pasted', (e) => written.set(e.sender, Date.now())); // (from a menu there's no key)
const halfWritten = (wc) => Date.now() - (written.get(wc) || 0) < 12 * 3600000; // (some never move on: not for ever)
app.on('web-contents-created', (e, wc) => { for (const ev of ['did-navigate', 'did-navigate-in-page']) wc.on(ev, (x, url, a, b) => { if (ev === 'did-navigate' || a) written.delete(wc); }); });
function asksLive(id) { return [...asks.m.values()].some((l) => l.some((x) => x.id === id && x.type === 'question')); }
// keep: it stays open when the command stops waiting (see keepAsk).
// own: Pylon's question, never answered by one of the same words that an agent asked.
// for: the question of another agent it stands for (messages-main.js, askStands).
function askUser({ task, who, question, options, multi, ms, auto, keep, things, files, own, for: stands }) {
  const key = own ? Symbol('own') : (task || who || '') + '\n' + question;
  if (questions.has(key)) return questions.get(key);
  const had = !own && task && keep && answeredSoon(task, question);
  if (had) return Promise.resolve(had);
  const opts = (options || []).slice(0, 6);
  const w = new Promise((resolve) => {
    const t0 = task && conns.task(task);
    const wasRunning = t0 && t0.status === 'running';
    const ran = wasRunning || (!!task && asks.line(task).some((x) => x.ran));
    if (wasRunning) conns.updateTask(task, { status: 'needs', waiting: 'question' });
    const p = { task: task || '', type: 'question', tone: 'needs', from: `${agentName(who)} asks`, state: '', title: question, options: opts, multi: !!multi,
      why: '', buttons: [] };
    let count = null;
    const id = prompt(p, (c, values) => {
      questions.delete(key);
      if (count) { count.stop(); counting.delete(count); }
      const q = task && asks.line(task).find((x) => x.id === id);
      // Stopped by the user themself: they're done with it.
      const stays = q && keep && (c === 'timeout' || (c === 'gone' && !calledOff(task)));
      // (Cut off as Pylon quits, it comes back; answered or skipped just then, it doesn't.)
      if (stays) { q.left = true; q.ran = false; sendPages('tasks', null); } else if (q && (!isQuitting() || c !== 'gone')) { dropAsk(task, id); sendPages('tasks', null); }
      waitDone(task, ran);
      // Who answered, when it's a guest.
      if (c === 'back') return resolve({ back: true, by: values.by, went: values.went });
      const g = q && guestsAsk(conns.task(task), q), by = values && values.by ? { by: values.by } : g ? { by: q.who.name } : {};
      if (c !== 'answer' || !values) return resolve(c === 'timeout' || c === 'gone' ? { none: true } : g ? { skipped: true, picked: [], ...by } : null);
      const names = new Set(opts.map((o) => o.label));
      const picked = (Array.isArray(values.picked) ? values.picked : []).map(String).filter((l) => names.has(l));
      resolve({ picked: multi ? picked : picked.slice(0, 1), text: String(values.text || '').trim(), auto: !!values.auto, ...by }); // (whole, as any message: its files' lines come last)
    }, ms || approvalWait());
    if (task && conns.task(task)) {
      const ask = { id, ran, type: 'question', ...(!own && (conns.task(task).turnOf) ? { who: conns.task(task).turnOf } : {}), ask: question, ...(stands ? { for: stands } : {}), options: opts, multi: !!multi, from: p.from, why: p.why, things: things || [], files: files || [] };
      for (const x of asks.line(task)) if (x.left && !x.okey && x.ask === question) { ask.at = x.at; if (x.for) ask.for = x.for; asks.drop(task, x.id); } // asked again: still the same question, since then
      asks.set(task, ask);
      if (keep) keepAsk(task, ask);
      if (auto) {
        let until = 0, waits = '';
        const show = () => { ask.auto = until || waits ? { until, waits, ms: auto.ms, pick: auto.pick } : null; sendPages('tasks', null); };
        count = countdown({ ms: auto.ms, canCount: () => {
          const w = writingOn(ask) ? 'your message' : Date.now() - typedAt < TYPING_MS ? 'your typing' : auto.waits();
          if (w !== waits) { waits = w; show(); }
          return !w && askShown(task) === ask && (conns.task(task) || {}).status === 'needs' && (auto.seen ? auto.seen() : taskUp(task) || leftAlone());
        },
          changed: (u) => { if (!!u !== !!until) trace('countdown ' + task, u ? 'counting' : `not counting: ${waits ? 'waits for ' + waits : 'not on show'}`); until = u; show(); },
          fire: () => {
            const t = conns.task(task);
            if (t) conns.updateTask(task, { steps: t.steps.concat([{ kind: 'you', by: 'pylon', in: true, text: `Pylon: no answer in ${Math.round(auto.ms / 1000)} seconds. Went with “${auto.pick}”.`, at: Date.now() }]) });
            answer(id, 'answer', { picked: [auto.pick], text: '', auto: true });
          } });
        counting.add(count);
      }
      sendPages('tasks', null);
    }
  });
  questions.set(key, w);
  return w;
}

module.exports = { take,
  refusals, outside, prompt, answeredHere, answer, syncCards, cardsWaiting, seenTask, stillWaiting, writings, asks, keepAsk,
  calledOff, keepOk, takeBack, lateSaid, dropAsk, staysOver, openNow, openKind, waitShown, askShown, restsOn, openAsks, cardsWait,
  needsList, needsPastNow, hideKeys, openPast, pastList, pastOpen, placeAt, placeOf, askedSaid, saidOn, needsMoved, closed, cardsNamed,
  needsIn, cardsOver, cardFront, frontOf, cancelAsk, cardBack, passedBack, keepSoon, signWaits, approve, approvalWait, approveWhy, touched, setTouchedAt,
  inCall, cutOff, othersBusy, quiet, loading, asksLive, askUser };
