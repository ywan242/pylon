'use strict';
const USE = require('./usage');
const BEGUN = require('./begun');
const NEEDS = require('./needs');
const { clipboard, systemPreferences } = require('electron');
const SCR = require('./screens');
const ORDER = require('./order');
const { fileWords } = require('./file-words');
// Handed in (main.js, give):
//   agents-main: agentsLive renameTask deleteTask agentMake agentMove agentUnder
//   asks-main: answer asksLive refusals keepOk stillWaiting
//   comments-main: commentToggle commentPage commentPick showBeside paneKey
//   connections-main: connsWs connsWsCheck openConn setUpGo connAdd
//   ground: cmdScope taskName TEST_COPY send trace wsOfTask kindOf pushState wsNow sendPages wsView
//   instructions-main: openOwn agentSystem agentMemPath memOf memPath
//   layout-main: placeNote stack farSite sendVbar sideHidden setSideHidden
//   mail-main: mailNow
//   messages-main: toQueue
//   main: conns pylon devices settings voice workspaces settingUp visits
//   notify-main: awayNow
//   pins-main: shelfPin pinOpen pinPut pinDrop
//   projects-main: agentProject openProject projectNew projects projectArchive projectAdd
//   run-main: taskRunners runTask tabManual
//   screen-main: onScreen
//   share-main: linkJoin visitMove
//   shelf-main: agentFiles openFiles
//   signin-main: accountsOf
//   sites-main: siteSuggest
//   state-main: pylState projectList
//   tabs-main: keysBack openSettings pagesHere goneTo normalize keysHere newTab showSource selectTab closeTab openTask along
//     giveKeys dialogShut
//   talk-main: talkOk talkAsk
//   taskview-main: taskList
//   test-main: testCommand
//   voice-main: voicePhoneNow voiceAtNow call setVoiceLast setVoicePhone setVoiceAt setVoiceSent frontTask voiceSoon voiceTurn voiceMay
//     voiceHome voiceToNow setVoiceSeen setVoiceView voiceSide voiceTalks voiceToLine
//   window-main: prefs usedThere
//   workspaces-main: turnKeys switchWs bundle removeWs
let conns, answer, asksLive, refusals, cmdScope, pylon, keepOk, taskName, turnKeys, taskRunners, stillWaiting, runTask, placeNote,
  stack, keysBack, prefs, TEST_COPY, testCommand, farSite, pylState, devices, send, settings, linkJoin, openSettings,
  voicePhoneNow, voiceAtNow, voiceSoon, sendVbar, call, setVoiceLast, usedThere, pagesHere, voice, setVoicePhone, setVoiceAt, setVoiceSent,
  frontTask, voiceTurn, voiceMay, voiceHome, voiceToNow, setVoiceSeen, onScreen, setVoiceView, trace, agentsLive, workspaces,
  wsOfTask, voiceSide, voiceTalks, voiceToLine, kindOf, goneTo, normalize, keysHere, newTab, showSource, connsWs, tabManual,
  commentToggle, connsWsCheck, selectTab, closeTab, openConn, setUpGo, settingUp, pushState, awayNow, sideHidden, wsNow,
  switchWs, openTask, setSideHidden, renameTask, agentFiles, openFiles, shelfPin, pinOpen, pinPut, pinDrop, bundle, deleteTask, along, giveKeys,
  agentMake, commentPage, commentPick, showBeside, paneKey, agentMove, agentUnder, agentProject, openProject, projectNew,
  projects, sendPages, openOwn, visits, projectArchive, projectAdd, agentSystem, agentMemPath, memOf, memPath, removeWs,
  siteSuggest, mailNow, toQueue, wsView, dialogShut, connAdd, accountsOf, talkOk, talkAsk, visitMove, projectList, taskList;
function take(o) {
  ({ conns = conns, answer = answer, asksLive = asksLive, refusals = refusals, cmdScope = cmdScope, pylon = pylon, keepOk = keepOk,
    taskName = taskName, turnKeys = turnKeys, taskRunners = taskRunners, stillWaiting = stillWaiting, runTask = runTask,
    placeNote = placeNote, stack = stack, keysBack = keysBack, prefs = prefs, TEST_COPY = TEST_COPY, testCommand = testCommand,
    farSite = farSite, pylState = pylState, devices = devices, send = send, settings = settings, linkJoin = linkJoin,
    openSettings = openSettings, voicePhoneNow = voicePhoneNow, voiceAtNow = voiceAtNow, sendVbar = sendVbar, call = call,
    setVoiceLast = setVoiceLast, voiceSoon = voiceSoon, usedThere = usedThere, pagesHere = pagesHere, voice = voice, setVoicePhone = setVoicePhone,
    setVoiceAt = setVoiceAt, setVoiceSent = setVoiceSent, frontTask = frontTask, voiceTurn = voiceTurn, voiceMay = voiceMay,
    voiceHome = voiceHome, voiceToNow = voiceToNow, setVoiceSeen = setVoiceSeen, onScreen = onScreen, setVoiceView = setVoiceView,
    trace = trace, agentsLive = agentsLive, workspaces = workspaces, wsOfTask = wsOfTask, voiceSide = voiceSide,
    voiceTalks = voiceTalks, voiceToLine = voiceToLine, kindOf = kindOf, goneTo = goneTo, normalize = normalize,
    keysHere = keysHere, newTab = newTab, showSource = showSource, connsWs = connsWs, tabManual = tabManual,
    commentToggle = commentToggle, connsWsCheck = connsWsCheck, selectTab = selectTab, closeTab = closeTab, openConn = openConn,
    setUpGo = setUpGo, settingUp = settingUp, pushState = pushState, awayNow = awayNow, sideHidden = sideHidden, wsNow = wsNow,
    switchWs = switchWs, openTask = openTask, setSideHidden = setSideHidden, renameTask = renameTask, agentFiles = agentFiles,
    openFiles = openFiles, shelfPin = shelfPin, pinOpen = pinOpen, pinPut = pinPut, pinDrop = pinDrop, bundle = bundle, deleteTask = deleteTask, along = along, giveKeys = giveKeys,
    agentMake = agentMake, commentPage = commentPage, commentPick = commentPick, showBeside = showBeside, paneKey = paneKey,
    agentMove = agentMove, agentUnder = agentUnder, agentProject = agentProject, openProject = openProject,
    projectNew = projectNew, projects = projects, sendPages = sendPages, openOwn = openOwn, visits = visits,
    projectArchive = projectArchive, projectAdd = projectAdd, agentSystem = agentSystem, agentMemPath = agentMemPath,
    memOf = memOf, memPath = memPath, removeWs = removeWs, siteSuggest = siteSuggest, mailNow = mailNow, toQueue = toQueue, wsView = wsView,
    dialogShut = dialogShut, connAdd = connAdd, accountsOf = accountsOf, talkOk = talkOk, talkAsk = talkAsk,
    visitMove = visitMove, projectList = projectList, taskList = taskList } = o);
}

// What a command says is done is on the disk before it says so, whatever happens to Pylon next. Only what the command itself
// changed in the tasks (an agent made, moved, renamed…): the rest of them is written within a second (connections.js).
let listening = false;
function listen() { if (listening) return; listening = true; conns.on('tasks', () => { const s = cmdScope.getStore(); if (s) s.changed = true; }); }
function onDisk(scope, r) {
  if (!scope.changed || !r) return r;
  try { conns.flushTasks(); return r; } catch (e) {
    console.error('Saving tasks:', e.message); conns.saveTasks();
    return Object.assign({}, r, { out: `${r.out || ''}\nBut it couldn’t be saved: ${fileWords(e.message)} Don’t do it again: Pylon keeps trying to save it. If Pylon closes before that works, it’s gone. Tell the user.`.trim(), code: r.code || 1 });
  }
}
// One pyl command, in a scope of its own. waits: told as it begins and ends to wait for the user (did.js).
function pylDo(body, signal, note, waits) {
  const scope = { prompts: new Set(), task: body.task && conns.task(body.task) ? String(body.task) : '', trigger: typeof body.trigger === 'string' ? body.trigger.slice(0, 40) : '', argv: Array.isArray(body.argv) ? body.argv.map(String) : [], cwd: typeof body.cwd === 'string' ? body.cwd : '', signal, waits };
  if (signal) signal.addEventListener('abort', () => { for (const id of scope.prompts) answer(id, asksLive(id) ? 'gone' : null); });
  listen();
  const began = Date.now(), ended = (x) => {
    const r = onDisk(scope, x);
    USE.command(scope.task, scope.argv, r, scope.threw, scope.waited ? undefined : Date.now() - began);
    if (scope.task && NEEDS.theirs(r, scope.argv[0], scope.no || scope.kept)) refusals.set(scope.task, (refusals.get(scope.task) || []).slice(-19).concat([{ out: r.out, code: r.code, at: Date.now() }]));
    return r;
  };
  return cmdScope.run(scope, () => pylon.command(scope.argv, Object.assign(pylContext(body, note), { signal }))).then((r) => {
    if (!scope.kept) return ended(r);
    // (One it did get a yes for on the way counts for the next try: nothing was done with it yet.)
    for (const x of scope.oks || []) { keepOk(...x); scope.changed = true; }
    return ended(!scope.no && r && r.code ? NEEDS.late(r) : r);
  }, (e) => { USE.command(scope.task, scope.argv, { code: 1 }, e, Date.now() - began); throw e; });
}
function pylContext(body, note) {
  const task = body.task ? conns.task(body.task) : null, begun = task ? BEGUN.by(body.key, task, taskRunners.get(task.id)) : {}, guest = task && (begun.guest || task.turnOf), scope = cmdScope.getStore();
  if (scope) scope.begun = begun.mixed ? null : begun.guest; // (for what it hands on: BEGUN.whose)
  return {
    // An agent's commands are its own, by its name (Assistant, Design), not its AI's (Codex): what it
    // makes says so, and comments on it go back to it.
    who: String((task && task.kind === 'agent' && taskName(task)) || body.agent || 'An agent').slice(0, 60), task: task ? task.id : '', stray: !!(task && task.assistant && body.turn !== turnKeys.get(task.id)),
    // A task the user started (not a trigger): what they asked for there needs no second OK.
    userTask: !!(task && !task.byTrigger), trigger: typeof body.trigger === 'string' ? body.trigger.slice(0, 40) : '', setup: task && task.setup ? task.connId : '', taskTitle: task && task.setup && task.name ? task.name : task ? task.prompt.split('\n')[0].slice(0, 60) : '',
    guest: (guest && (guest.name || 'someone')) || '', // whose job this is, when it isn't the user's: this turn's, or that of the turn it was begun in
    begun: (!begun.mixed && begun.guest) || null,
    // The user's turn, in the program a guest's began: what's only the user's works in the next one, which this asks for.
    ...(begun.mixed && !task.turnOf ? { ownTurn: () => { if (!(task.queue || []).some((m) => m.alone)) toQueue(task.id, { text: 'Pylon: a turn of your own begins.', full: '[From Pylon, not the user] This turn is the user’s alone: pyl cloud works in it. Go on with what you needed it for.', by: 'pylon', alone: true, forWho: null }); } } : {}),
    cwd: typeof body.cwd === 'string' ? body.cwd : '',
    files: Array.isArray(body.files) ? body.files : [], // a message's (--file), read by pyl
    attach: (Array.isArray(body.attach) ? body.attach : []).map(String), // and the designs, notes and sheets it names (--attach)
    pics: (Array.isArray(body.pics) ? body.pics : []).filter((f) => f && typeof f.data === 'string').slice(0, 4).map((f) => ({ name: String(f.name || ''), data: f.data })), // each answer's (pyl ask)
    // A crew member of that task (pyl crew, --can work): pyl keeps the outward commands from it.
    crew: task && typeof body.crew === 'string' ? body.crew.slice(0, 24) : '', quiet: !!body.quiet,
    onWait: (why, conn) => {
      { const s = cmdScope.getStore(); if (s) s.waited = true; if (s && s.waits) s.waits(true); }
      if (task) conns.updateTask(task.id, { status: 'needs', waiting: why });
      if (note) note(why === 'check' ? 'Checking that it connects…' : why === 'sign-in' ? `Waiting for the user to sign in…${conn ? ` (Not needed after all: pyl web ${conn} needs-sign-in --stop)` : ''}` : why === 'manual' ? 'Waiting for you: you’re driving the page in Pylon…' : why === 'guide' ? 'Waiting for you to do your part on the page, in Pylon…' : 'Waiting for your OK in Pylon…');
    },
    onResume: (signedIn) => {
      { const s = cmdScope.getStore(); if (s && s.waits) s.waits(false); }
      const now = task && conns.task(task.id);
      if (!now) return;
      const r = taskRunners.get(task.id);
      const was = now.waiting;
      const left = stillWaiting(task.id);
      if (now.status === 'needs') conns.updateTask(task.id, left ? { waiting: left } : { status: r && r.busy ? 'running' : 'done', waiting: '' });
      // A sign-in that outlived its turn (the command ran out of time): it hears it can carry on.
      if (signedIn === true && (was === 'sign-in' || was === 'manual') && !(r && r.busy) && ['needs', 'done'].includes(now.status)) {
        const m = was === 'manual';
        setTimeout(() => { try { runTask(conns.task(task.id), `[From Pylon, not the user] The user ${m ? 'handed the page back' : 'signed in'}, and the command you were waiting on carried on. Run it again if you need its output, then carry on with the task.`, false, { text: m ? 'Pylon: you handed the page back. Carrying on.' : 'Pylon: you signed in. Carrying on.', by: 'pylon' }); } catch (e) { /* busy */ } }, 1500);
      }
    },
  };
}

/* ---------- The window's own layer, and the note ---------- */
async function noteCommand(cmd, arg) {
  switch (cmd) {
    case 'note-layout': {
      const asked = noteBox.visible && noteBox.mode === 'modal' && note && !note.webContents.isDestroyed() && note.webContents.isFocused();
      const from = { tab: (tabs && tabs.active || {}).id, wc: null, done: Infinity, ...(noteBox.visible && noteBox.mode === 'modal' && noteBox.was) };
      if (lastFocus && !(note && lastFocus === note.webContents)) from.wc = lastFocus;
      noteBox = { was: from, visible: !!(arg && arg.visible), height: Math.max(0, Number(arg && arg.height) || 0), mode: arg && ['toast', 'corner', 'line'].includes(arg.mode) ? arg.mode : 'modal' };
      placeNote();
      stack();
      // A popup takes the keys (its numbers, return, esc) while it's up.
      if (noteBox.visible && noteBox.mode === 'modal' && note && !note.webContents.isDestroyed()) note.webContents.focus();
      else if (asked) keysBack(from);
      return true;
    }
    case 'prompt-answer': answer(arg && arg.id, arg && arg.choice, arg && arg.values); return true;
    case 'prefs': return prefs();
    default: return null;
  }
}
async function command(cmd, arg) {
  if (/^test-/.test(cmd)) return TEST_COPY ? testCommand(cmd, arg) : null;
  const t = farSite(tabs.active) || tabs.active;
  switch (cmd) {
    case 'state': return pylState();
    case 'device-offer': return devices.offerStart((x) => send('devices', x)).catch((e) => ({ error: e.message }));
    case 'device-phone': return devices.phoneStart((x) => send('devices', x)).catch((e) => ({ error: e.message }));
    case 'device-answer': return devices.offerAnswer(!!arg);
    case 'device-offer-end': return devices.offerEnd();
    case 'keep-awake': settings.set('keepAwake', !!arg); if (devices) devices.awake(); return true;
    case 'device-join': return devices.join(String(arg || ''), () => send('devices', { wait: true }));
    case 'device-join-end': return devices.joinEnd();
    case 'device-link': return devices.link().then((r) => { if (r.made) clipboard.writeText(r.url); return r; }).catch((e) => ({ error: e.message }));
    case 'device-link-copy': return devices.link().then((r) => { clipboard.writeText(r.url); return true; });
    case 'device-link-cancel': return devices.linkCancel();
    case 'device-link-join': return linkJoin(arg);
    case 'devices-menu': return devices.menu({ x: Number(arg && arg.x) || 0, y: Number(arg && arg.y) || 0 }, () => openSettings('devices'));
    // Voice: the window's WebRTC offer in, Codex's answer out (src/voice.js).
    case 'voice-level': if (voicePhoneNow() || voiceAtNow() !== SCR.now()) return true; sendVbar('voice-level', arg); if (arg && arg.me > 0.1) call.heard(); if (arg && (arg.me > 0.04 || arg.it > 0.04)) setVoiceLast(Date.now()); return true;
    case 'voice-start': {
      if (usedThere() && !usedThere().on) throw new Error('This device isn’t connected any more.');
      await talkOk(); // (before anything is asked for or stopped)
      if (!usedThere() && systemPreferences.getMediaAccessStatus && systemPreferences.getMediaAccessStatus('microphone') !== 'granted' && !(arg && arg.test)) await systemPreferences.askForMediaAccess('microphone').catch(() => false);
      pagesHere('quiet');
      // On one Mac at a time: started here, it ends there.
      if (voicePhoneNow()) { await voice.stop('taken'); setVoicePhone(null); }
      if (voiceAtNow() !== SCR.now() && voice.state() !== 'off') { voiceAtNow().run(() => send('voice-toggle', { stop: true })); await voice.stop(); }
      setVoiceAt(SCR.now()); setVoiceSent({});
      // Started at an agent's conversation (to: by its Talk), it's that agent they talk to.
      { const f = (arg && arg.to && conns.task(String(arg.to))) || frontTask(); voiceTurn(f && f.kind === 'agent' && voiceMay(f.id) ? f.id : voiceHome()); call.begin(voiceToNow()); }
      setVoiceSeen(new Map(conns.tasks.map((x) => [x.id, x.status])));
      // What the voice knows from the start, gathered while Codex starts the call (it's needed only at the end).
      const t0 = Date.now();
      const now = Promise.all([
        pylon.command(['agents', '--recent'], { who: 'Pylon voice', onWait() {}, onResume() {} }).catch(() => ({ out: '' })),
        onScreen(false).catch(() => ''),
      ]).then(([r, view]) => {
        setVoiceView(view);
        trace('voice', `context gathered in ${Date.now() - t0} ms`);
        return `Where the user's tasks are now:\n${r.out}\n\nTheir agents: ${agentsLive().map((x) => `${taskName(x)} (${workspaces.of(wsOfTask(x)).name}, ${x.id})`).join('; ')}.\n\nWhat they are looking at in Pylon:\n${view}\n${voiceSide(voiceTalks())}`;
      });
      return voice.start(String((arg || {}).sdp || ''), now, voiceToLine(voiceTalks()));
    }
    // Is ChatGPT connected for it (talk-main.js)?
    case 'talk-ready': return talkAsk();
    // It begins, or couldn't: said before the voice itself has anything to say.
    case 'voice-soon': voiceSoon(arg || {}); return true;
    case 'voice-stop': voiceSoon({ state: 'off' }); return !voicePhoneNow() && voiceAtNow() === SCR.now() ? voice.stop() : true;
    // How long each part of a start took, from the click (ui/voice.js): for pyl pylon log.
    case 'voice-times': { const m = arg || {}; trace('voice', `start: microphone ${m.mic} ms, call answered ${m.answer} ms, sound through ${m.connected} ms, listening ${m.ready} ms`); return true; }
    case 'navigate': if (!String(arg || '').trim()) return false; if (t && kindOf(t) === 'web' && !tabs.elsewhere(t, normalize(arg))) { goneTo(t); t.go(normalize(arg)); keysHere(t); } else tabs.open(normalize(arg)); return true;
    case 'back': if (t && t.step(-1)) keysHere(t); return true;
    case 'forward': if (t && t.step(1)) keysHere(t); return true;
    case 'reload': if (t && t.reload(true)) keysHere(t); return true;
    case 'strip-plus': newTab(); return true;
    case 'show-src': showSource(String(arg)); return true;
    // Several connections into (or out of) workspaces at once, from the sidebar. One is never left in none.
    case 'conns-ws': return connsWs(arg || {});
    case 'tab-manual': return tabManual(arg);
    case 'app-comment': { const t = tabs.get(String(arg)); if (t && kindOf(t) === 'app') commentToggle(t); return !!t; }
    case 'conns-ws-check': return connsWsCheck(arg || {});
    case 'tab-select': selectTab(arg); return true;
    case 'tab-close': closeTab(arg); return true;
    case 'open-conn': openConn(String(arg)); return true;
    case 'conn-setup-go': { const c = conns.get(String(arg)); return !!c && setUpGo(c); }
    // Its row put away (×), or ready and on show for a while: every part of the service that row stood for.
    case 'conn-setup-aside': for (const id of [].concat(arg)) { const c = conns.get(String(id)); if (c && c.setup) settingUp.putAway(c); } pushState(); return true;
    case 'conn-setup-seen': { const l = [].concat(arg).map(String); if (!awayNow() && !sideHidden() && settingUp.seen((c) => l.includes(c.id) && settingUp.stateOf(c) === 'ready')) pushState(); return true; }
    case 'open-task': { // from the left panel: a task or agent of another workspace shows that workspace
      const id = String((arg && arg.id) || arg), t = conns.task(id), w = t && wsOfTask(t), at = Number(arg && arg.at) || 0;
      if (w && w !== wsNow() && workspaces.list().some((x) => x.id === w)) switchWs(w);
      if (at && Math.abs(Date.now() - at) < 20000) SCR.now().clickAt = at; // (when it was clicked, by this Mac's clock)
      openTask(id); SCR.now().clickAt = 0; return true;
    }
    case 'side-hidden': return setSideHidden(arg && arg.hidden);
    case 'row-task-rename': renameTask(String(arg.id), arg.name); return true;
    case 'row-task-files': return agentFiles(arg);
    // An agent's files in the side panel, and each workspace's Files row.
    case 'shelf-files': openFiles(String((arg || {}).ws || ''), ''); return true;
    case 'shelf-pin': return shelfPin(arg || {});
    // A pin in the left panel: opened (alone: as a page of its own), dragged to its place, taken off.
    case 'pin-open': return pinOpen(String((arg || {}).key || ''), !!(arg || {}).alone);
    case 'pin-put': return pinPut(String((arg || {}).key || ''), arg || {});
    case 'pin-drop': return pinDrop(String((arg || {}).key || ''));
    case 'shelf-drop': { const w = workspaces.get(String((arg || {}).ws || '')), l = ((arg || {}).paths || []).map(String).filter(Boolean); if (!w || !l.length) return 0; return bundle(w.id).files.add(l, { by: 'You' }).items.length; }
    case 'row-task-delete': return deleteTask(String(arg));
    // A field in the left panel (a name being typed): the keys come here, then go back to the page.
    case 'side-keys': if (arg === false) along({ wc: ui.webContents, wcId: ui.webContents.id, byAgent: () => false }, () => giveKeys(tabs.active)); else { keysTo = 'side'; ui.webContents.focus(); } return true;
    case 'agent-new': {
      const r = agentMake(arg || {});
      // Made from a comment's picker: it's the one that page's comments go to, with the page beside it.
      const pt = arg && arg.page && tabs.get(String(arg.page)), P = pt && commentPage(pt), x = P && conns.task(r.id);
      if (P && wsOfTask(x) === P.B.id) { commentPick(P, x.id); showBeside(pt, x, paneKey(P)); }
      return r;
    }
    case 'agent-move': return agentMove(arg.id, arg.ws);
    case 'agent-under': return agentUnder(arg.id, arg.parent || '');
    case 'agent-project': return agentProject(arg.id, arg.project || '');
    // One drop in the left panel: where it goes and its place there.
    case 'order-put': {
      const ok = ORDER.put(arg || {}, { workspaces: () => workspaces.list(), projects: projectList, rows: taskList, agentUnder, agentProject, agentMove, visitMove });
      if (ok) { pushState(); sendPages((arg || {}).kind === 'ws' ? 'ws' : 'tasks', null); }
      return ok;
    }
    case 'project-open': return openProject(String(arg));
    case 'project-new': { const p = projectNew((arg || {}).ws, (arg || {}).name); openProject(p.id); return { id: p.id }; }
    case 'project-rename': { const ok = projects().rename(String(arg.id), arg.name); pushState(); sendPages('project', arg.id); return ok; }
    case 'project-reveal': { const p = projects().get(String(arg)); if (p) openOwn(projects().dir(p.id)); return !!p; }
    case 'project-archive': { const V = visits && visits.get(String(arg)); return V ? visits.leave(V).then(() => true) : projectArchive(String(arg)); }
    case 'project-move': return visitMove((arg || {}).id, (arg || {}).ws);
    case 'project-drop': return projectAdd((arg || {}).id, (arg || {}).paths);
    case 'agent-memory': { const t = conns.task(String(arg)); if (!t || t.kind !== 'agent') return false; agentSystem(t); openOwn(agentMemPath(t)); return true; }
    case 'ws-memory': { const w = workspaces.get(String(arg)); if (!w) return false; memOf(w.id).ensure(); openOwn(memPath(w.id)); return true; }
    case 'ws-reveal': { const w = workspaces.get(String(arg || '')); if (w) openOwn(workspaces.dir(w.id)); return true; }
    case 'ws-rename': { workspaces.rename(String(arg.id || ''), String(arg.name || '')); pushState(); sendPages('ws', null); return true; }
    case 'ws-archive': return removeWs(String(arg || '')).then(() => true);
    case 'site-suggest': return siteSuggest(String(arg || ''));
    case 'conns-filter': connsFilter = String(arg || ''); pushState(); return true;
    case 'ws-new': {
      const w = workspaces.add(String((arg || {}).name || ''));
      bundle(w.id); mailNow().mail(w.id);
      connsWs({ ids: (arg || {}).conns, add: [w.id] });
      switchWs(w.id); sendPages('ws', null); return wsView();
    }
    case 'overlay': {
      const on = arg && typeof arg === 'object' ? !!arg.on : !!arg;
      if (on && !overlay) overFrom = { wc: lastPage, tab: (tabs.active || {}).id };
      overlay = on; stack();
      if (on && arg && arg.keys) ui.webContents.focus(); // a dialog over the window: typing goes in it
      if (!on && arg && arg.keep) giveKeys(tabs.active); else if (!on) dialogShut();
      return true;
    }
    case 'conn-add': return connAdd(arg || {});
    case 'google-accounts': return accountsOf().choices(String(arg || ''), wsNow());
    case 'connect-tab': { // a page that isn't connected yet: start adding it
      const tab = tabs.get(arg);
      send('add-conn', { kind: 'web', url: tab ? tab.url : '' });
      return true;
    }
    default: return null;
  }
}

module.exports = { take,
  pylDo, pylContext, noteCommand, command };
