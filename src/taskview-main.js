'use strict';
const { ran } = require('./ran');
const { startAt } = require('../ui/pages/steps.js');
const { aheadOf } = require('../ui/pages/turns.js');
const KN = require('./kinds');
const SCR = require('./screens');
const NP = require('./note-page');
const { hostOf } = require('./vault');
const path = require('path');
const ORDER = require('./order');
// Handed in (main.js, give):
//   ai-main: AI_NAME aiView aiKey aiPaused
//   asks-main: needsIn signWaits askShown cardsOver frontOf placeOf waitShown openNow openKind
//   comments-main: commentsOfTask
//   farsign-main: farAi
//   ground: taskName AGENT_LABEL wsOfTask kindOf param isTask
//   guests-main: guestsWith waitsFor
//   instructions-main: firstOf
//   layout-main: paneFresh awayWins paneSaid paneHands paneMine PANE_DAY paneTab
//   made-main: notesConn designsConn appConn noteTab noteUrl designUrl designTab thingTab thingUrl
//   main: conns workspaces pylon apps setupAsks
//   messages-main: thingsNow
//   oldchanges-main: changesOfTask asksOfTask
//   paykey-main: keyWaits payWaits
//   projects-main: projectOf
//   run-main: taskRunners atRest taskLive leftOf shownFiles taskFiles viewerOf taskFilePath fileUrl
//   shelf-main: shelf shelfUrl
//   signin-main: signCards
//   sites-main: look
//   state-main: thereView forThem stOf
//   terminal-main: runsNow terms termTab localTermUrl
//   things-main: sheetsConn calConn filesConn dashboardsConn videosConn calTab calUrl sheetTab sheetUrl dashUrl dashTab videoUrl
//     videoTab
//   window-main: usedThere
//   workspaces-main: bundle assistantView sameWs pageWs
let notesConn, sheetsConn, calConn, filesConn, designsConn, dashboardsConn, videosConn, conns, look, workspaces, bundle, pylon,
  needsIn, taskRunners, atRest, signWaits, taskLive, leftOf, taskName, AI_NAME, AGENT_LABEL, askShown, cardsOver, frontOf,
  placeOf, waitShown, keyWaits, payWaits, runsNow, assistantView, firstOf, thingsNow, commentsOfTask, wsOfTask, shownFiles,
  taskFiles, changesOfTask, asksOfTask, paneFresh, awayWins, aiView, aiKey, thereView, guestsWith, forThem, appConn, usedThere,
  terms, signCards, termTab, localTermUrl, kindOf, sameWs, param, noteTab, noteUrl, calTab, calUrl, sheetTab, sheetUrl,
  designUrl, designTab, dashUrl, dashTab, videoUrl, videoTab, apps, thingTab, thingUrl, pageWs, viewerOf, paneSaid, paneHands,
  isTask, paneMine, PANE_DAY, paneTab, shelf, shelfUrl, taskFilePath, fileUrl, stOf, waitsFor, openNow, openKind, projectOf, aiPaused, setupAsks, farAi;
function take(o) {
  ({ notesConn = notesConn, sheetsConn = sheetsConn, calConn = calConn, filesConn = filesConn, designsConn = designsConn,
    dashboardsConn = dashboardsConn, videosConn = videosConn, conns = conns, look = look, workspaces = workspaces,
    bundle = bundle, pylon = pylon, needsIn = needsIn, taskRunners = taskRunners, atRest = atRest, signWaits = signWaits,
    taskLive = taskLive, leftOf = leftOf, taskName = taskName, AI_NAME = AI_NAME, AGENT_LABEL = AGENT_LABEL, askShown = askShown,
    cardsOver = cardsOver, frontOf = frontOf, placeOf = placeOf, waitShown = waitShown, keyWaits = keyWaits, payWaits = payWaits,
    runsNow = runsNow, assistantView = assistantView, firstOf = firstOf, thingsNow = thingsNow, commentsOfTask = commentsOfTask,
    wsOfTask = wsOfTask, shownFiles = shownFiles, taskFiles = taskFiles, changesOfTask = changesOfTask, asksOfTask = asksOfTask,
    paneFresh = paneFresh, awayWins = awayWins, aiView = aiView, aiKey = aiKey, thereView = thereView, guestsWith = guestsWith,
    forThem = forThem, appConn = appConn, usedThere = usedThere, terms = terms, signCards = signCards, termTab = termTab,
    localTermUrl = localTermUrl, kindOf = kindOf, sameWs = sameWs, param = param, noteTab = noteTab, noteUrl = noteUrl,
    calTab = calTab, calUrl = calUrl, sheetTab = sheetTab, sheetUrl = sheetUrl, designUrl = designUrl, designTab = designTab,
    dashUrl = dashUrl, dashTab = dashTab, videoUrl = videoUrl, videoTab = videoTab, apps = apps, thingTab = thingTab,
    thingUrl = thingUrl, pageWs = pageWs, viewerOf = viewerOf, paneSaid = paneSaid, paneHands = paneHands, isTask = isTask,
    paneMine = paneMine, PANE_DAY = PANE_DAY, paneTab = paneTab, shelf = shelf, shelfUrl = shelfUrl, taskFilePath = taskFilePath,
    fileUrl = fileUrl, stOf = stOf, waitsFor = waitsFor, openNow = openNow, openKind = openKind, projectOf = projectOf, aiPaused = aiPaused, farAi = farAi,
    setupAsks = setupAsks } = o);
}

// The connections a task uses: the one it was started from, the ones picked or @named, and the
// ones its pyl commands went to.
const PYL_CMD = /(?:^|[\s/])pyl (web|api|ssh|memo) (\S+)/;
const pylCmds = (cmd) => [...ran(cmd).matchAll(new RegExp(PYL_CMD, 'g'))]; // all of them: one line can run several
// What a step printed, to keep: its start and its end (what came of it is usually said last).
const bothEnds = (s) => { s = s.trim(); if (s.length <= 1700) return s; const mid = s.slice(1000, -700); return `${s.slice(0, 1000)}\n… ${mid.split('\n').length} lines more …\n${s.slice(-700)}`; };
// The apps and connections of each command (stepUses: step → ids), for the rows of steps on the
// task's page, and what each is (used). A step that's done never changes, so it's read once.
// A conversation's steps, for its page: only those it doesn't have yet. It begins with the last part alone (all of a
// long one is 25 MB), and asks for what's before when it's scrolled up to. a: { have: what it was given last (its
// number), from: the step it has them from, want: from where it wants them }.
// → its part: { from, before: the ones ahead of what it had, keep: how many still hold, counted from the first of all, steps: the
//     ones after, old: [place, step] of the few before from that what's going on is read from, have }.
// A step that changes is a new object, never the old one altered.
const PART = 150; // the page draws as many (task.js)
const stepsGiven = new Map(); // number → the list as it was
let stepsNo = 0;
function stepsSince(steps, a) {
  const was = stepsGiven.get(a.have), n = steps.length, had = Number.isInteger(a.from) && a.from >= 0 && a.from <= n ? a.from : null;
  let from = had === null ? startAt(steps, n - PART) : had;
  if (Number.isInteger(a.want) && a.want < from) from = startAt(steps, a.want);
  let keep = from, before = [];
  if (was && had !== null) {
    keep = had; before = steps.slice(from, had);
    while (keep < was.length && keep < n && was[keep] === steps[keep]) keep++;
  }
  const no = was && was === steps ? a.have : ++stepsNo;
  stepsGiven.delete(a.have); stepsGiven.set(no, steps);
  if (stepsGiven.size > 40) stepsGiven.delete(stepsGiven.keys().next().value); // (a page whose list went gets what it has again)
  return { from, before, keep, steps: steps.slice(keep), old: oldSteps(steps, from), have: no, ahead: aheadOf(steps, from) };
}
// Before the part a page has: what still runs (a helper with its last command), and the last plan and words, which its rows and its plan go by.
function oldSteps(steps, from) {
  const on = new Set(), last = {}, did = new Map(); // did: helper → its last command
  for (let i = 0; i < from; i++) {
    const s = steps[i];
    if (s.sub) { if (s.kind === 'cmd') did.set(s.sub, i); continue; }
    if (s.state === 'run') on.add(i);
    if (s.kind === 'plan' || s.kind === 'you' || s.kind === 'text') last[s.kind] = i;
  }
  for (const i of [...on]) if (steps[i].kind === 'agent' && did.has(steps[i].id)) on.add(did.get(steps[i].id));
  for (const i of Object.values(last)) on.add(i);
  return [...on].sort((x, y) => x - y).map((i) => [i, steps[i]]);
}
const usesOfStep = new WeakMap();
// has: the steps the page has (none: all).
function stepUses(task, has) {
  const apps = { notes: notesConn, sheet: sheetsConn, sheets: sheetsConn, cal: calConn, calendar: calConn, files: filesConn, designs: designsConn, dashboards: dashboardsConn, dashboard: dashboardsConn, videos: videosConn, video: videosConn };
  const at = {}, used = {};
  task.steps.forEach((s, i) => {
    if (s.kind !== 'cmd') return;
    let names = usesOfStep.get(s);
    if (!names) {
      names = [];
      // Every pyl call in it, in order (one shell line may run several).
      if (/pyl /.test(s.cmd)) for (const m of ran(s.cmd).matchAll(/(?:^|[\s/;&|(])pyl (?:(web|api|ssh|memo) (\S+)|(notes|sheets?|cal(?:endar)?|files|designs|dashboards?|videos?)\b)/g)) names.push(m[1] ? { conn: m[2] } : { app: m[3] });
      usesOfStep.set(s, names);
    }
    for (const n of names) {
      let c = null;
      try { c = n.conn ? conns.find(n.conn) : apps[n.app](); } catch (e) { /* no such app */ }
      if (!c) continue;
      if (!has || has(i)) at[i] = (at[i] || []).filter((id) => id !== c.id).concat(c.id);
      if (!used[c.id]) used[c.id] = Object.assign({ id: c.id, name: c.name, app: c.kind === 'app' }, look(c));
    }
  });
  return { stepUses: at, used };
}
// The connections a task uses. since: only its commands from then on (a running task's current
// turn, so a connection it touched hours ago doesn't show as in use now).
function taskUses(task, since) {
  const out = new Set([task.connId, ...(task.mentions || [])].filter((id) => id && conns.get(id)));
  const steps = since ? task.steps.filter((s) => (s.at || 0) >= since) : task.steps;
  for (const s of steps) if (s.kind === 'cmd') for (const m of pylCmds(s.cmd)) { const c = conns.find(m[2]); if (c) out.add(c.id); }
  const nc = notesConn();
  if (nc && steps.some((s) => s.kind === 'cmd' && /(?:^|[\s/])pyl notes\b/.test(ran(s.cmd)))) out.add(nc.id);
  return out;
}
// The pages a task works in, to show beside its conversation: a website's tab, an SSH host's
// terminal when one is open. In the order it first used them; `focus` is the one it used last.
// What a page's bar in the panel may show (docs/PANEL.md): plain words and a fixed set of icons, no markup.
const FRAME_ICONS = ['back', 'fwd', 'plus', 'search', 'history', 'more', 'reload', 'finder', 'today', 'pin', 'comment', 'clip'];
function cleanFrame(a) {
  if (!a || typeof a !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n || 120) : '');
  const id = (v) => str(v, 60);
  const item = (x) => (x && typeof x === 'object' ? {
    id: id(x.id), label: str(x.label, 40), title: str(x.title, 120), icon: FRAME_ICONS.includes(x.icon) ? x.icon : '',
    primary: !!x.primary, on: !!x.on, key: str(x.key, 6), disabled: !!x.disabled, group: str(x.group, 30),
    menu: Array.isArray(x.menu) ? x.menu.slice(0, 20).map((m) => (m && m.sep ? { sep: true } : { id: id(m && m.id), label: str(m && m.label, 60), disabled: !!(m && m.disabled) })) : undefined,
  } : null);
  return {
    back: !!a.back, title: str(a.title, 200), meta: str(a.meta, 120),
    crumbs: Array.isArray(a.crumbs) ? a.crumbs.slice(0, 12).map((c) => ({ id: id(c && c.id), text: str(c && c.text, 80) })) : [],
    actions: Array.isArray(a.actions) ? a.actions.slice(0, 12).map(item).filter((x) => x && x.id) : [],
  };
}
// The notes, sheets, designs and dashboards Assistant's commands named in workspaces other than its own.
const THING_CMD = /(?:^|[\s/;&|(])pyl (notes?|sheets?|designs?|dashboards?|videos?) (?!list|help|guide|files|move|remove|rm|delete)[a-z]+\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g;
function awayThings(task, own) {
  const out = new Map();
  for (const st of task.steps) {
    if (st.kind !== 'cmd' || !st.places) continue;
    for (const ws of st.places) {
      if (ws === own || !workspaces.list().some((w) => w.id === ws)) continue;
      const B = bundle(ws);
      for (const m of ran(st.cmd).matchAll(THING_CMD)) {
        const kind = m[1].replace(/s$/, ''), S = KN.kindOf(kind).of(B);
        const item = S && (kind === 'sheet' ? S.resolve(m[2] || m[3] || m[4], pylon.taskDir(task.id)) : S.resolve(m[2] || m[3] || m[4]));
        if (item && (!S.exists || S.exists(item))) out.set(kind + ws + item, { kind, ws, item, at: st.at || 0 });
      }
    }
  }
  return [...out.values()];
}
// What a step's command named, by kind, for the pages beside its task (null: nothing). Read once: a
// step that changes is a new object, never the old one altered.
const NAMED = KN.USES;
const namesOfStep = new WeakMap();
function namesOf(st) {
  if (st.kind !== 'cmd') return null;
  let x = namesOfStep.get(st);
  if (x !== undefined) return x;
  const cmd = ran(st.cmd);
  x = null;
  const has = (k, v) => { x = x || {}; x[k] = v; };
  if (cmd.includes('pyl ')) {
    for (const [k, re] of Object.entries(NAMED)) { const l = [...cmd.matchAll(re)].map((m) => m[1] || m[2] || m[3]); if (l.length) has(k, l); }
    const cs = pylCmds(st.cmd).filter((m) => m[1] === 'web' || m[1] === 'ssh').map((m) => [m[1], m[2]]);
    if (cs.length) has('conns', cs);
    if (/(?:^|[\s/])pyl cal(?:endar)?\b/.test(cmd)) has('cal', true);
  }
  if (/(?:^|[\s/])pyl files\b|--for files\b/.test(cmd)) has('files', true);
  namesOfStep.set(st, x);
  return x;
}
// A conversation, for its page. a: { have, from, want (what of its steps it has: stepsSince), pick (the tab the user just opened) }; t: the page's own tab
function taskGet(task, a, t) {
  const near = needsIn(task);
  const r = taskRunners.get(task.id);
  const { pages, earlier, hands, focus, usedAt } = taskPages(task, { tab: String(a.pick || '') });
  // What it's waiting on: the connection of the command still running.
  const run = task.status === 'needs' && task.steps.slice().reverse().find((x) => x.kind === 'cmd' && x.state === 'run');
  const m = run && ran(run.cmd).match(PYL_CMD);
  // (Or a card left open while it's at rest.)
  const manual = task.waiting === 'manual' && pylon && pylon.manualOf(task.id);
  const sw = !run && atRest(task) && signWaits.get(task.id), on = manual ? conns.get(manual) : sw && sw.key ? conns.get(sw.key.term || (sw.key.tab || {}).conn) : m && conns.find(m[2]);
  const some = stepsSince(task.steps || [], a), old = new Set(some.old.map(([i]) => i));
  return Object.assign({}, task, { steps: undefined, part: some }, { live: taskLive.get(task.id) || null, left: leftOf(task.id), name: taskName(task), agentName: AI_NAME[task.agent] || AGENT_LABEL[task.agent], working: !!(r && r.busy), compacting: (r && r.busy && r.compacting) || 0, ask: askShown(task.id), needsIn: near, setups: setupAsks.setupsIn(task), cards: cardsOver(task, near), front: frontOf(task.id), place: placeOf(task.id),
    key: waitShown(keyWaits, task) ? (({ id, fields, title, detail, create, left }) => ({ id, fields, title, detail, create, left }))(waitShown(keyWaits, task)) : null,
    pay: waitShown(payWaits, task) ? (({ id, fields, title, detail, note, left }) => ({ id, fields, title, detail, note, left }))(waitShown(payWaits, task)) : null,
    ran: ((of) => Object.fromEntries(Object.entries(runsNow(task)).map(([k, v]) => [k, { ...of(v), was: (v.was || []).map(of) }])))((v) => ({ state: v.state, code: v.code, stopped: v.stopped, asks: !!v.ask, at: v.at, ms: v.ms, said: v.said })),
    ...(task.assistant ? { assist: assistantView(task) } : {}), first: firstOf(task), ...stepUses(task, (i) => i >= some.from || old.has(i)), thingNow: thingsNow(task), comments: commentsOfTask(task), thingIcons: thingIcons(), hookCount: task.kind === 'agent' ? bundle(wsOfTask(task)).hooks.list('agent:' + task.id).length : 0, files: ((l) => l.concat(shownFiles(task).filter((f) => !l.some((x) => x.name === f.name))))(taskFiles(task)), changes: changesOfTask(task).concat(asksOfTask(task)).sort((x, y) => x.at - y.at),
    signin: (task.status === 'needs' || atRest(task)) && signWaits.get(task.id) ? (({ title, detail, rows, watching, buttons, plain, noPage }) => ({ title, detail, rows, watching, plain: !!plain, noPage: !!noPage, buttons: buttons.map((b) => ({ id: b.id, label: b.label, primary: !!b.primary })) }))(signWaits.get(task.id).card) : null,
    pages, earlier, hands, fresh: paneFresh(task, pages, earlier), focus, usedAt, away: pages.filter((p) => awayWins.has(p.tab)).map((p) => p.tab), paneTab: pane && pane.owner === t.id ? pane.tab : '', paneOpen: pane && pane.owner === t.id ? pane.open : null,
    waitingOn: on ? Object.assign({ id: on.id, name: on.name, kind: on.kind }, look(on)) : null,
    ai: task.there ? null : aiView().find((v) => v.agent === aiKey(task)) || null, paused: aiPaused(task) }, task.there ? thereView(task) : Object.assign({ guests: guestsWith(task) }, forThem(task)));
}
// Each kind's icon, for its cards. (An app's own comes with its card: thingsNow.)
function thingIcons() { const out = {}; for (const k of KN.KINDS) { const c = k.app && appConn(k.app); if (c) out[k.kind] = look(c); } return out; }
function taskPages(task, o) {
  o = o || {};
  // Its workspace's notes, sheets, designs and dashboards, whichever workspace is shown.
  const TB = bundle(wsOfTask(task)), tw = TB.id;
  // (Someone else's agent: what its commands name is on its Mac. Only what that Mac says is part of it, further on.)
  const steps = task.there ? [] : task.steps, order = [];
  let last = null;
  const all = []; // { key, at: last used by the agent, x: its tab, open(): its tab, made now, e: what's said of it, popups }
  const add = (key, at, x, open, e, more) => { if (!all.some((y) => y.key === key)) all.push(Object.assign({ key, at: at || 0, x: x || null, open, e }, more)); };
  const mine = (url, how) => () => { const x = tabs.open(url, { activate: false }); x.taskOf = task.id; if (how) how(x); return x; };
  const elsewhere = (st) => !!st.places && st.places.length > 0 && !st.places.includes(tw); // Assistant's, in another workspace (below)
  // What its commands named, of a kind, each thing looked up once: into seen (in the order first
  // named) and at (thing → when it was last).
  const named = (kind, find, seen, at) => {
    const names = new Map();
    for (const st of steps) {
      const x = namesOf(st);
      if (x && x[kind] && !elsewhere(st)) for (const q of x[kind]) names.set(q, Math.max(names.get(q) || 0, st.at || 0));
    }
    for (const [q, when] of names) { const it = find(q); if (it) { at[it] = Math.max(at[it] || 0, when); if (!seen.includes(it)) seen.push(it); } }
  };
  const used = {}, found = new Map();
  let calAt = 0;
  const fsteps = [];
  for (const s of steps) {
    const x = namesOf(s);
    if (!x) continue;
    if (x.cal) calAt = Math.max(calAt, s.at || 0);
    if (x.files) fsteps.push(s);
    for (const [kind, q] of x.conns || []) {
      if (!found.has(q)) found.set(q, conns.find(q));
      const c = found.get(q);
      if (!c || c.kind !== kind) continue;
      if (!order.includes(c)) order.push(c);
      used[c.id] = Math.max(used[c.id] || 0, s.at || 0);
      last = c;
    }
  }
  // A site it's waiting on the user for (a sign-in), even before its steps say so; of a setup it asked for, while that waits.
  const its = task.there ? new Set() : setupAsks.tabsFor(task), setups = task.there ? [] : setupAsks.setupsOf(task);
  for (const x of SCR.here.tabs.all()) {
    const c = (x.paneFor === task.id || its.has(x.id)) && !x.wc.isDestroyed() && x.conn && conns.get(x.conn);
    if (c && c.kind === 'web') { if (!order.includes(c)) order.push(c); used[c.id] = Math.max(used[c.id] || 0, x.paneAt || 0); }
  }
  // What the user opened from a card or a message stays known here, also when no command names it.
  const mineOf = (kind) => (task.there && kind !== 'file' ? [] : Object.keys((task.panel || {}).mine || {})).filter((k) => k.startsWith(kind + ':')).map((k) => k.slice(kind.length + 1));
  const asked = mineOf('conn').concat([task].concat(setups).flatMap((t) => signWaits.line(t.id)).flatMap((w) => (w.key || {}).term || []));
  for (const id of asked) { const c = conns.get(id); if (c && !order.includes(c)) order.push(c); }
  // Websites are this Mac's, whichever screen asks: a device's panel says where the page is (paneSite).
  const tabOf = (c) => {
    if (c.kind === 'web') return SCR.here.tabs.all().find((x) => x.conn === c.id && (x.agentTab || x.paneFor === task.id || its.has(x.id)) && !x.wc.isDestroyed());
    const url = `browser://term/?id=${encodeURIComponent(c.id)}`, at = (l) => l.find((x) => (x.wc.getURL() || x.wanted) === url);
    return at(tabs.all()) || (usedThere() && at(SCR.here.tabs.all()) ? tabs.open(url, { activate: false }) : undefined);
  };
  const page = (t, c, extra) => {
    const h = t.history();
    return Object.assign({ tab: t.id, kind: c.kind === 'web' ? 'web' : 'term', conn: c.id, name: c.name, url: t.url, title: t.title, favicon: t.favicon,
      back: h.canGoBack(), loading: t.wc.isLoading(), manual: !!t.manual, handBack: !!(t.manual && pylon && pylon.manualWaiting(c.id)) }, look(c), extra || {});
  };
  for (const c of order) {
    // A server's terminal is for signing in: signed in, what its agent runs there is in the conversation, and there's nothing to see.
    if (c.kind === 'ssh' && !asked.includes(c.id) && (c.state === 'ok' || !(terms.get(c.id) || {}).proc)) continue;
    const t = tabOf(c);
    if (t && signCards.has(t.id) && signCards.get(t.id).inChrome()) continue; // its sign-in is in Chrome: no form here to type in by mistake
    // Pages it opened (a sign-in popup, a new tab), named by their site.
    const popups = !t ? [] : t.mgr.all().filter((x) => x.paneOf === t.id && !x.wc.isDestroyed()).map((x) => {
      const host = hostOf(x.url).replace(/^www\./, '') || 'New tab';
      return page(x, { id: host, name: host, kind: 'web' }, { conn: '', parent: t.id, key: 'tab:' + x.id });
    });
    add('conn:' + c.id, used[c.id], t, c.kind === 'web' ? null : () => termTab(c), t ? page(t, c) : Object.assign({ kind: c.kind === 'web' ? 'web' : 'term', conn: c.id, name: c.name, title: '' }, look(c)), { popups });
  }
  // Google's sign-in, from its card about the user's email.
  for (const x of SCR.here.tabs.all()) if (x.signFor === task.id && !x.wc.isDestroyed()) add('tab:' + x.id, Date.now(), x, null, page(x, { id: 'google', name: 'Google', kind: 'web' }, { conn: '' }));
  // Its own terminal, where the person ran a command it suggested.
  {
    const x = tabs.all().find((y) => !y.wc.isDestroyed() && (y.wc.getURL() || y.wanted) === localTermUrl(task.id));
    const ran = Object.values(task.ran || {}).reduce((m, r) => Math.max(m, r.at || 0), 0);
    if (x) add('term', ran, x, null, { kind: 'term', conn: '', name: 'Terminal', title: 'Terminal' });
  }
  // Notes it wrote or opened, from its pyl notes commands (so they're found again after a restart).
  if (TB.notes) {
    const rels = [], at = {};
    named('note', (q) => TB.notes.resolve(q), rels, at);
    for (const x of tabs.all()) if (!x.wc.isDestroyed() && kindOf(x) === 'note' && !x.ownOf && x.taskOf === task.id && sameWs(x, tw) && !rels.includes(param(x, 'f'))) rels.push(param(x, 'f'));
    for (const rel of mineOf('note')) if (!rels.includes(rel) && TB.notes.resolve(rel) === rel) rels.push(rel);
    for (const rel of rels) {
      const x = noteTab(rel, tw);
      add('note:' + rel, at[rel], x, mine(noteUrl(rel, tw)), Object.assign({ kind: 'note', conn: '', name: x && x.title && !/^browser:/.test(x.title) ? x.title : rel.replace(/^.*\//, '').replace(/\.md$/, ''), title: (x && x.title) || '' }, look(notesConn())));
    }
  }
  // Calendar, when it used pyl calendar: a copy of Calendar's page of its own, beside it.
  const cc = calConn();
  if (cc && (calAt || calTab(task.id))) {
    const url = calUrl(cc, task.id, tw);
    add('cal', calAt || 0, calTab(task.id), mine(url), Object.assign({ kind: 'app', conn: cc.id, name: cc.name, title: cc.name }, look(cc)));
  }
  // Files, when it added to or used the user's files: a Files page of its own beside it, open at the
  // folder where what it added went (from the "… → Folder/name" lines pyl printed).
  // (Or the user opened a pinned folder there.)
  const fc = filesConn(), base = fc ? `browser://files/?id=${encodeURIComponent(fc.id)}&for=${encodeURIComponent(task.id)}` : '';
  const ft = fc && tabs.all().find((y) => !y.wc.isDestroyed() && !y.ownOf && (y.wc.getURL() || y.wanted || '').startsWith(base));
  if (fc && (fsteps.length || ft)) {
    const open = () => {
      const dests = [];
      for (const st of fsteps) for (const m of String(st.out || '').matchAll(/ → (.+?\/)[^/\n]+$/gm)) dests.push(m[1].replace(/\/$/, '').split('/'));
      let at = dests[0] || [];
      for (const d of dests) { let i = 0; while (i < at.length && at[i] === d[i]) i++; at = at.slice(0, i); }
      return mine(base + (at.length ? `&at=${encodeURIComponent(at.join('/'))}` : ''))();
    };
    add('files', Math.max(0, ...fsteps.map((st) => st.at || 0)), ft, open, Object.assign({ kind: 'files', conn: fc.id, name: fc.name, title: fc.name }, look(fc)));
  }
  // Sheets it made, read or changed (from its pyl sheet commands).
  if (TB.sheets) {
    const seen = [], at = {}, sc = sheetsConn();
    named('sheet', (q) => TB.sheets.resolve(q, pylon.taskDir(task.id)), seen, at);
    for (const x of tabs.all()) if (!x.wc.isDestroyed() && kindOf(x) === 'file' && x.taskOf === task.id && param(x, 'sheet') && sameWs(x, tw) && !seen.includes(param(x, 'sheet'))) seen.push(param(x, 'sheet'));
    for (const p of mineOf('sheet')) if (!seen.includes(p) && TB.sheets.resolve(p, pylon.taskDir(task.id))) seen.push(p);
    for (const p of seen) add('sheet:' + p, at[p], sheetTab(p, tw), mine(sheetUrl(p, tw)), Object.assign({ kind: 'sheet', conn: '', name: NP.bare(p).replace(/\.(xlsx|csv|tsv)$/i, ''), title: NP.bare(p) }, sc ? look(sc) : {}));
  }
  // Designs and videos it made or worked on, and dashboards it made tiles on.
  for (const [kind, S, url, tabFor, c] of [['design', TB.designs, designUrl, designTab, TB.designs && designsConn()], ['dashboard', TB.dashboards, dashUrl, dashTab, TB.dashboards && dashboardsConn()], ['video', TB.videos, videoUrl, videoTab, TB.videos && videosConn()]]) {
    if (!S) continue;
    const seen = [], at = {};
    named(kind, (q) => S.resolve(q), seen, at);
    for (const x of tabs.all()) if (!x.wc.isDestroyed() && kindOf(x) === kind && x.taskOf === task.id && sameWs(x, tw) && !seen.includes(param(x, 'd'))) seen.push(param(x, 'd'));
    for (const it of mineOf(kind)) if (!seen.includes(it)) seen.push(it);
    for (const it of seen) if (S.exists(it)) add(`${kind}:${it}`, at[it], tabFor(it, tw), mine(url(it, tw)), Object.assign({ kind, conn: '', name: (() => { try { return S.meta(it).title; } catch (e) { return it; } })(), title: it }, c ? look(c) : {}));
  }
  // Apps it made or opened (pyl apps new|open|check <cmd>, pyl <cmd> …), each in its tab: the app
  // running as it does anywhere in Pylon, where the person can comment on a part.
  if (apps) {
    const seen = [], at = {}, own = new Map();
    named('app', (q) => q, seen, at);
    for (const x of tabs.all()) { const c = !x.wc.isDestroyed() && x.taskOf === task.id && apps.hostOf(x.wc.getURL() || x.wanted || ''); if (c) { own.set(c, x); if (!seen.includes(c)) seen.push(c); } }
    for (const c of mineOf('app')) if (!seen.includes(c)) seen.push(c);
    for (const c of seen) {
      if (!apps.isUserApp(c, { ws: wsOfTask(task) })) continue;
      let name = c;
      try { name = bundle(wsOfTask(task)).apps.get(c).name; } catch (e) { /* has problems */ }
      add('app:' + c, at[c], own.get(c), () => { const x = apps.openApp(c, { quiet: true, task: task.id }); return x && x.taskOf === task.id ? x : null; /* else beside another task now */ }, Object.assign({ kind: 'userapp', conn: '', name, title: name }, look({ id: 'app:' + c, name })));
    }
  }
  // Things of another workspace: Assistant's, from its commands there, and those opened from a message's card.
  const awayName = (kind, ws, item) => { const k = KN.kindOf(kind); return KN.title(k, k.of(bundle(ws)), item) || path.basename(item).replace(/\.[^.]+$/, ''); };
  const awayAdd = (key, kind, ws, item, at, x, open) => {
    const c = appConn(KN.kindOf(kind).app), name = awayName(kind, ws, item);
    add(key, at, x, open, Object.assign({ kind, conn: '', name, title: `${name} · ${workspaces.of(ws).name}` }, c ? look(c) : {}));
  };
  const awayTab = (kind, ws, item) => thingTab(kind, item, ws), awayUrl = (kind, ws, item) => thingUrl(kind, item, ws);
  if (task.assistant) for (const { kind, ws, item, at } of awayThings(task, tw)) awayAdd(`away:${kind}:${ws}:${item}`, kind, ws, item, at, awayTab(kind, ws, item), mine(awayUrl(kind, ws, item)));
  for (const x of tabs.all()) {
    const k = !x.wc.isDestroyed() && !x.ownOf && x.taskOf === task.id && !sameWs(x, tw) && (['design', 'note', 'dashboard', 'video'].includes(kindOf(x)) ? kindOf(x) : kindOf(x) === 'file' && param(x, 'sheet') ? 'sheet' : '');
    if (!k) continue;
    const item = param(x, k === 'note' ? 'f' : k === 'sheet' ? 'sheet' : 'd');
    awayAdd(`away:${k}:${pageWs(x)}:${item}`, k, pageWs(x), item, 0, x, null);
  }
  for (const k of mineOf('away')) {
    const [kind, ws] = k.split(':'), item = k.slice(kind.length + ws.length + 2);
    if (workspaces.get(ws)) awayAdd('away:' + k, kind, ws, item, 0, null, mine(awayUrl(kind, ws, item))); // (open already: it's in, above)
  }
  // Someone else's agent: its things, by the user's own click only. One that's open to anyone is the website itself.
  for (const e of (task.there && task.there.things) || []) {
    const x = tabs.all().find((y) => !y.wc.isDestroyed() && (e.state === 'open' ? y.theirsOf === task.id + e.k : kindOf(y) === 'theirs' && param(y, 't') === task.id && param(y, 'k') === e.k));
    const own = KN.kindOf(e.kind), c = own && own.app && appConn(own.app);
    const site = e.kind === 'site', open = e.state === 'open' ? mine(e.url, (y) => { y.theirsOf = task.id + e.k; }) : mine(theirsUrl(task.id, e.k));
    add('there:' + e.k, 0, x, open, x && e.state === 'open' ? page(x, { id: e.k, name: e.name, kind: 'web' }, { conn: '', ...e.look }) : Object.assign({ kind: site ? 'web' : e.kind, conn: '', name: e.name, title: e.name, theirs: true }, site ? e.look : c ? look(c) : {}), { said: e.at });
  }
  // Its memory, hooks and files, opened from its header.
  for (const what of ['memory', 'hooks', 'made', 'access']) {
    const x = tabs.all().find((y) => !y.wc.isDestroyed() && y.ownOf === task.id && y.ownWhat === what);
    if (!x) continue;
    const name = { memory: 'Memory', hooks: 'Hooks', made: 'Files', access: 'Access' }[what], c = what === 'made' ? filesConn() : null;
    add('tab:' + x.id, 0, x, null, Object.assign({ kind: { memory: 'memo', hooks: 'hooks', made: 'files', access: 'access' }[what], conn: '', name, title: name, own: what }, c ? look(c) : {}));
  }
  // Files the user opened from its Files list.
  for (const x of tabs.all()) {
    if (x.wc.isDestroyed() || kindOf(x) !== 'file' || viewerOf(x) !== task.id) continue;
    const file = param(x, 'name') || '', name = path.basename(file);
    add(fileKey(x), 0, x, null, { kind: 'file', conn: '', name, title: name });
  }
  for (const k of mineOf('file')) {
    const url = fileAt('file:' + k, task.id), name = url && path.basename(new URL(url).searchParams.get('name') || '');
    if (url) add('file:' + k, 0, null, mine(url), { kind: 'file', conn: '', name, title: name });
  }
  // Which are tabs now.
  const K = task.panel || {}, closed = task.closedPanes || {}, now = Date.now(), since = paneSaid(task), hands = paneHands(task);
  const shown = pane && pane.open && tabs.active && pane.owner === tabs.active.id && isTask(tabs.active) && param(tabs.active, 'id') === task.id ? pane.tab : '';
  const front = (id, shut) => !!id && id === shown && shut < (pane.at || 0); // (closed since it came in front: no longer)
  const pages = [], earlier = [];
  for (const c of all) {
    const id = c.x ? c.x.id : '', opened = Math.max((K.mine || {})[c.key] || 0, (c.x && c.x.mineAt) || 0), shut = closed[c.key] || 0, when = Math.max(opened, c.at);
    if (id && id === o.tab && (!opened || now - opened > 60000 || shut >= opened)) paneMine(task, c.key, c.x);
    const stays = (id && (id === o.tab || front(id, shut) || (hands && id === hands.tab) || (c.popups || []).some((p) => front(p.tab, shut) || p.tab === o.tab))) || c.key === o.key || (K.open && c.key === K.key && shut < (K.at || 0));
    const on = stays || (now - when < PANE_DAY && (opened > shut || (c.at > shut && c.at >= since)));
    const x = on ? c.x || (c.open ? c.open() : null) : null;
    if (x) pages.push(Object.assign({}, c.e, { key: c.key, tab: x.id, at: Math.max(when, id === o.tab ? now : 0) }), ...(c.popups || []));
    else if (!c.e.own) earlier.push(Object.assign({}, c.e, { key: c.key, tab: '', at: when || c.said || (c.x && c.x.created) || 0 }));
  }
  earlier.sort((a, b) => b.at - a.at);
  // The one it used last: a note when its last pyl command was about notes.
  const lastCmd = [...steps].reverse().find((s) => s.kind === 'cmd' && /(?:^|[\s/])pyl (web|ssh|notes|calendar|cal|sheets?|files|designs|dashboards?|videos?|apps)\b/.test(ran(s.cmd)));
  const lastRan = lastCmd ? ran(lastCmd.cmd) : '';
  const appFocus = lastCmd && /pyl apps (open|new|check)\b/.test(lastRan) && [...pages].reverse().find((p) => p.kind === 'userapp');
  const designFocus = lastCmd && /pyl designs\b/.test(lastRan) && [...pages].reverse().find((p) => p.kind === 'design');
  const dashFocus = lastCmd && /pyl dashboards?\b/.test(lastRan) && [...pages].reverse().find((p) => p.kind === 'dashboard');
  const videoFocus = lastCmd && /pyl videos?\b/.test(lastRan) && [...pages].reverse().find((p) => p.kind === 'video');
  const sheetFocus = lastCmd && /pyl sheets?\b/.test(lastRan) && [...pages].reverse().find((p) => p.kind === 'sheet');
  const noteFocus = lastCmd && /pyl notes\b/.test(lastRan) && [...pages].reverse().find((p) => p.kind === 'note');
  const calFocus = lastCmd && /pyl cal(endar)?\b/.test(lastRan) && pages.find((p) => p.kind === 'app');
  const filesFocus = lastCmd && (/pyl files\b/.test(lastRan) || /--for files\b/.test(lastRan)) && pages.find((p) => p.kind === 'files');
  const f = appFocus || designFocus || dashFocus || videoFocus || sheetFocus || noteFocus || calFocus || filesFocus || (last && pages.find((p) => p.conn === last.id));
  for (const p of pages) { const x = tabs.get(p.tab); if (x && x.frame && (p.kind !== 'web' || p.theirs)) p.frame = x.frame; }
  // usedAt: when its agent last began something there; 0 while that still runs.
  return { pages, earlier, hands, focus: f ? f.tab : '', usedAt: lastCmd && lastCmd.state === 'run' && (lastCmd.at || 0) >= (task.turnAt || 0) ? 0 : (lastCmd && lastCmd.at) || 1 };
}
// Something of someone else's agent, beside the conversation. b: the artboard to show
const theirsUrl = (id, k, b) => `browser://theirs/?t=${encodeURIComponent(id)}&k=${k}${b ? `&b=${encodeURIComponent(b)}` : ''}`;
async function theirsOpen(task, k, b) {
  const key = 'there:' + k, had = taskPages(task).pages.find((x) => x.key === key);
  if ((task.closedPanes || {})[key]) { task.closedPanes = Object.assign({}, task.closedPanes); delete task.closedPanes[key]; conns.saveTasks(); }
  const id = await paneTab(task, key), x = id && tabs.get(id);
  if (x && b) { if (had && !x.wc.isLoading()) x.wc.send('page:theirs', { t: task.id, k, go: b }); else x.go(theirsUrl(task.id, k, b)); }
  return { tab: id || '' };
}
// A file in the panel: whose it is (a card's may be another agent's) and its name, or one kept in Files.
const docOf = (x) => (param(x, 'pj') ? `pj:${param(x, 'pj')}/` : '') + param(x, 'f');
const fileKey = (x) => (param(x, 'f') ? `file:doc:doc|${pageWs(x) || wsOfTask(conns.task(viewerOf(x)) || {})}|${docOf(x)}` : `file:${param(x, 'task')}:${param(x, 'name') || ''}`);
// → its page's address beside this conversation; '' once it's gone
function fileAt(key, id) {
  const [, own] = key.split(':'), name = key.slice(own.length + 6);
  if (own === 'doc') { const x = shelf().get(name); return x ? shelfUrl(x, id) : ''; }
  return taskFilePath(own, name) ? fileUrl(own, name) : '';
}
// One viewer per task: a file opened takes the place of the one shown, which goes under Earlier.
async function fileView(id, url) {
  const task = conns.task(String(id));
  let x = tabs.all().find((y) => !y.wc.isDestroyed() && kindOf(y) === 'file' && viewerOf(y) === String(id));
  if (!x) x = tabs.open(url, { activate: false });
  else if ((x.wc.getURL() || x.wanted) !== url) {
    if (task) { task.closedPanes = Object.assign({}, task.closedPanes, { [fileKey(x)]: Date.now() }); conns.saveTasks(); }
    await x.go(url);
  }
  x.taskOf = String(id);
  return x;
}
// The panel's Tasks: those that need you first, then the newest.
function taskList(keep) {
  const rank = (t) => (t.status === 'needs' || far.has(t.id) ? 1 : 0), far = new Map(conns.tasks.map((t) => [t.id, farAi.of(t)]).filter(([, id]) => id)); // (far: on a server it waits for the person to sign in to its AI)
  // A design's task is working while one of its changes is (they run as hidden tasks under it).
  const kids = new Map();
  for (const t of conns.tasks) if (t.under && (t.status === 'running' || t.status === 'needs')) kids.set(t.under, t.status === 'needs' || kids.get(t.under) === 'needs' ? 'needs' : 'running');
  // What one of them had set up waits for the user (setup: which): its dot is there too.
  const waits = setupAsks.waitingAt(), own = (t) => (t.there ? stOf(t) : waitsFor(t) ? 'running' : t.status === 'running' || t.status === 'needs' ? t.status : openNow(t) ? 'needs' : kids.get(t.id) || t.status), st = (t) => (waits.has(t.id) || far.has(t.id) ? 'needs' : own(t));
  // Every live workspace's: the left panel lists each under its workspace (agents as a tree).
  const live = new Set(workspaces.list().map((w) => w.id));
  return ORDER.number(conns.tasks.filter((t) => (!t.hidden || t.id === keep) && !t.improve && !t.archived && live.has(wsOfTask(t))).sort((a, b) => rank(b) - rank(a) || b.created - a.created)
    .map((t) => ({ id: t.id, title: taskName(t), prompt: t.prompt.split('\n')[0].slice(0, 200), status: st(t), ...(st(t) === 'waits' ? { paused: t.there ? thereView(t).paused : aiPaused(t) } : {}), waiting: t.there ? (stOf(t) === 'needs' ? 'question' : '') : far.has(t.id) ? 'a sign-in' : t.waiting || openKind(t), ...(far.has(t.id) ? { far: true } : {}), ...(waits.has(t.id) && own(t) !== 'needs' ? { setup: waits.get(t.id) } : {}), unseen: !!t.unseen, updated: t.updated, created: t.created, ws: wsOfTask(t),
      ...(t.kind === 'agent' ? { agent: true, ...(t.assistant ? { assistant: true } : {}), project: (projectOf(t) || { id: '' }).id, parent: t.parent || '', about: t.about || '' } : t.there ? { agent: true, there: true, project: t.there.v, parent: (conns.tasks.find((x) => x.there && x.there.v === t.there.v && x.there.agent === t.there.under) || { id: '' }).id, about: t.about || '' } : {}) })));
}

module.exports = { take,
  pylCmds, bothEnds, taskUses, cleanFrame, namesOf, taskGet, taskPages, theirsOpen, fileKey, fileAt, fileView, taskList };
