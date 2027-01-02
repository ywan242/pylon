'use strict';
const USE = require('./usage');
const ACCOUNT = require('./account-main');
const fs = require('fs');
const path = require('path');
const { clipboard, dialog, shell, Menu, nativeImage, app, session } = require('electron');
const SERVER = require('./on-server');
const SV = require('./services');
const { wsOf, serverAt } = require('./connections');
const os = require('os');
const KEEP = require('./keep');
const SCR = require('./screens');
const { mergeText } = require('./merge-text');
const { IS_SOUND } = require('../ui/pages/sounds');
const SH = require('./sheets');
const design = require('./design');
const { uri: appIconUri } = require('./app-icons');
const PH = require('./phone');
const { findClaude } = require('./claude');
const { findCodex } = require('./codex');
const { KINDS } = require('./vault');
const SHUT = require('./shut');
const FAR = require('./signin-far');
const crypto = require('crypto');
const { VERSION } = require('./mcp');
const NP = require('./note-page');
const CONVERT = require('./convert');
const { saved } = require('./saved');
const { hang: HANG } = require('./terminal');
// Handed in (main.js, give):
//   agents-main: AGENTS
//   ai-main: aiTry agentOptions agentStatus testAuthNow installed
//   aiusage-main: usageAsk
//   asks-main: seenTask asks answeredHere answer cardsWait signWaits cardFront writings needsPastNow pastList pastOpen placeAt
//   attach-main: DRAFTS staged attachInfo attachMove attachSave inAtt IMG_EXT attachedOf attachThumb
//   cli-main: checkSetup cliInfo cliInstall
//   comments-main: commentToggle me commentCommand commentUndo commentShow commentOf sendComments ownPage askTo askSend
//   connections-main: connView apiSecret dropSecret connCheck removeConn connsWs connsWsCheck renameConn endSsh serverGoesOn setUp
//     setUpMore setUpOpen setUpGo openConn
//   export-main: sheetOut saveTo designOut noteOut runFile
//   farsign-main: needsAll
//   ground: sendPages pushState wsNow send siteOf wsOfTask taskName AGENT_LABEL taskHow param isTask kindOf file THUMBS
//     safeName findAgy signIns signInTabs writeJson dirSize
//   guests-main: shareSet inviteCopy
//   hooks-main: hooksOf hookSet connHooks
//   instructions-main: openOwn agentSystem agentMemPath
//   layout-main: bare setSideHidden paneKept paneTab pageBounds placePane placeFloat stack placeVbar paneNow paneSite sendAway
//     awayWins beside showUse paneMine showTab
//   made-main: welcomeStart inWelcome appsMine inNow openHome openThing madeKey wsAgents notesConn openNote noteTab designsConn
//     designGo openDesign
//   mail-main: googleView googleDo mailNow
//   main: settings apps workspaces conns pylon vault devices improve visits cards setup conf mcp updater setupAsks
//   media-main: crewOn
//   messages-main: sendNow takeWaiting stopTask replyTask THINGS thingKey linkedDesign answerTask
//   oldchanges-main: hostId homeTask askOf sendAsks oldReply oldChange undoChange oldStop
//   paykey-main: keyWaits payWaits billingFrom
//   phone-main: PAGES_SEEN
//   projectjobs-main: projectJobs projectJob
//   pins-main: shelfPin pinItems pinAct
//   projects-main: openProject projects projectView projectAdd projectFile products productOpen productFix projectBack projectRestore accessView
//     accessSet accessMenu
//   run-main: taskRunners tabManual soundOf rawUrl fileUrl taskFilePath leftOf leftOut
//   screen-main: screenKeep
//   serve-main: designDir showDesignPage designChanged FILE_KEY
//   share-main: usageTold catalogNow theirsPic shareNow shareCommand theirsCommand theirsLink
//   shelf-main: agentFiles memWatch memPlain memRead memOurs memWrite shelfOpen sheetSays shelf shelfView shelfRename
//     shelfReveal openFiles
//   sites-main: look lookAgain ensureWebTab allStores
//   state-main: pylState
//   tabs-main: openSettings showSource openPage showWeb openMemo taskDrawn keysHere ownBeside openTask closeTab
//   taskview-main: taskGet cleanFrame taskUses theirsOpen fileView
//   terminal-main: sshStill checkSsh adoptKey sshConnect openTermTab runInTaskTerm terms localTermStart termStart localTermSize
//   things-main: sheetsConn sheetPath openSheet sheetOp calIcs filesConn filesPath filesViewUrl filesView videosConn videoMain
//     videoGo openVideo videoSavedNow setVideoSaved dashboardsConn dashView openDashboard dashAsk dashRefresh tileStop
//     dashTick calState calGo calDay
//   voice-main: voiceNew talkMark
//   window-main: prefs usedThere confirmOwner clearData
//   workspaces-main: bundle switchWs wsList pageWs wsEmpty removeWs restoreWs ofPylon assistant
let prefs, bare, setSideHidden, openSettings, welcomeStart, inWelcome, usageTold, sendPages, googleView, googleDo, aiTry,
  catalogNow, pylState, settings, pushState, appsMine, apps, workspaces, bundle, wsNow, switchWs, showSource, send, conns,
  inNow, siteOf, look, lookAgain, sshStill, seenTask, connView, apiSecret, dropSecret, connCheck, pylon, removeConn, wsList,
  pageWs, openPage, wsOfTask, projects, taskName, AGENTS, openHome, wsEmpty, connsWs, connsWsCheck, removeWs, restoreWs,
  openOwn, renameConn, endSsh, checkSsh, vault, serverGoesOn, adoptKey, showWeb, ensureWebTab, sshConnect, openTermTab,
  openMemo, setUp, setUpMore, setUpOpen, setUpGo, AGENT_LABEL, taskRunners, taskHow, taskGet, param, isTask, DRAFTS, staged,
  devices, attachInfo, taskDrawn, paneKept, paneTab, pageBounds, placePane, placeFloat, stack, placeVbar, paneNow, paneSite,
  keysHere, usedThere, sendAway, awayWins, ownBeside, agentSystem, agentMemPath, agentFiles, projectView, projectAdd,
  projectFile, products, productOpen, productFix, improve, ofPylon, projectBack, projectRestore, shareSet, inviteCopy, memWatch,
  memPlain, memRead, memOurs, memWrite, cleanFrame, kindOf, commentToggle, file, taskUses, sendNow, takeWaiting, visits, stopTask, crewOn,
  attachMove, screenKeep, replyTask, tabManual, attachSave, inAtt, IMG_EXT, THUMBS, attachedOf, soundOf, rawUrl, theirsPic,
  THINGS, asks, thingKey, theirsOpen, shelfOpen, openThing, attachThumb, fileUrl, fileView, keyWaits, answeredHere, answer,
  payWaits, cards, billingFrom, sheetSays, shareNow, sheetsConn, shareCommand, sheetPath, openConn, openSheet, sheetOp,
  sheetOut, saveTo, safeName, calIcs, filesConn, shelf, madeKey, shelfView, shelfPin, pinItems, pinAct, shelfRename, shelfReveal, openFiles,
  filesPath, filesViewUrl, filesView, wsAgents, assistant, voiceNew, talkMark, openTask, notesConn, openNote, noteTab, closeTab,
  designsConn, hostId, homeTask, designGo, me, askOf, sendAsks, oldReply, oldChange, undoChange, commentCommand, theirsCommand,
  commentUndo, commentShow, commentOf, sendComments, openDesign, theirsLink, beside, linkedDesign, videosConn, videoMain,
  videoGo, openVideo, videoSavedNow, setVideoSaved, dashboardsConn, dashView, openDashboard, dashAsk, dashRefresh, tileStop,
  oldStop, dashTick, designOut, calState, calGo, calDay, hooksOf, accessView, accessSet, accessMenu, hookSet, connHooks,
  designDir, showDesignPage, designChanged, ownPage, askTo, askSend, noteOut, taskFilePath, runFile, runInTaskTerm, FILE_KEY,
  PAGES_SEEN, cardsWait, signWaits, cardFront, showUse, paneMine, showTab, writings, leftOf, leftOut, answerTask, needsAll,
  needsPastNow, pastList, pastOpen, placeAt, openProject, findAgy, agentOptions, terms, localTermStart, termStart, localTermSize, mailNow, checkSetup,
  agentStatus, installed, signIns, setup, testAuthNow, signInTabs, conf, writeJson, mcp, cliInfo, cliInstall, confirmOwner, allStores,
  dirSize, clearData, updater, projectJobs, projectJob, usageAsk, setupAsks;
let jobAsk = null; // { id: a project, job }: come for that one on its page
function take(o) {
  ({ prefs = prefs, bare = bare, setSideHidden = setSideHidden, openSettings = openSettings, welcomeStart = welcomeStart,
    inWelcome = inWelcome, usageTold = usageTold, sendPages = sendPages, googleView = googleView, googleDo = googleDo, aiTry = aiTry,
    catalogNow = catalogNow, pylState = pylState, settings = settings, pushState = pushState, appsMine = appsMine, apps = apps,
    workspaces = workspaces, bundle = bundle, wsNow = wsNow, switchWs = switchWs, showSource = showSource, send = send,
    conns = conns, inNow = inNow, siteOf = siteOf, look = look, lookAgain = lookAgain, sshStill = sshStill, seenTask = seenTask,
    connView = connView, apiSecret = apiSecret, dropSecret = dropSecret, connCheck = connCheck, pylon = pylon,
    removeConn = removeConn, wsList = wsList, pageWs = pageWs, openPage = openPage, wsOfTask = wsOfTask, projects = projects,
    taskName = taskName, AGENTS = AGENTS, openHome = openHome, wsEmpty = wsEmpty, connsWs = connsWs, connsWsCheck = connsWsCheck,
    removeWs = removeWs, restoreWs = restoreWs, openOwn = openOwn, renameConn = renameConn, endSsh = endSsh, checkSsh = checkSsh,
    vault = vault, serverGoesOn = serverGoesOn, adoptKey = adoptKey, showWeb = showWeb, ensureWebTab = ensureWebTab,
    sshConnect = sshConnect, openTermTab = openTermTab, openMemo = openMemo, setUp = setUp, setUpMore = setUpMore,
    setUpOpen = setUpOpen, setUpGo = setUpGo, AGENT_LABEL = AGENT_LABEL, taskRunners = taskRunners, taskHow = taskHow,
    taskGet = taskGet, param = param, isTask = isTask, DRAFTS = DRAFTS, staged = staged, devices = devices,
    attachInfo = attachInfo, taskDrawn = taskDrawn, paneKept = paneKept, paneTab = paneTab, pageBounds = pageBounds,
    placePane = placePane, placeFloat = placeFloat, stack = stack, placeVbar = placeVbar, paneNow = paneNow, paneSite = paneSite,
    keysHere = keysHere, usedThere = usedThere, sendAway = sendAway, awayWins = awayWins, ownBeside = ownBeside,
    agentSystem = agentSystem, agentMemPath = agentMemPath, agentFiles = agentFiles, projectView = projectView,
    projectAdd = projectAdd, projectFile = projectFile, products = products, productOpen = productOpen, productFix = productFix,
    improve = improve, ofPylon = ofPylon, projectBack = projectBack, projectRestore = projectRestore, shareSet = shareSet,
    inviteCopy = inviteCopy, memWatch = memWatch, memPlain = memPlain, memRead = memRead, memOurs = memOurs, memWrite = memWrite,
    cleanFrame = cleanFrame, kindOf = kindOf, commentToggle = commentToggle, file = file, taskUses = taskUses, sendNow = sendNow, takeWaiting = takeWaiting,
    visits = visits, stopTask = stopTask, crewOn = crewOn, attachMove = attachMove, screenKeep = screenKeep,
    replyTask = replyTask, tabManual = tabManual, attachSave = attachSave, inAtt = inAtt, IMG_EXT = IMG_EXT, THUMBS = THUMBS,
    attachedOf = attachedOf, soundOf = soundOf, rawUrl = rawUrl, theirsPic = theirsPic, THINGS = THINGS, asks = asks,
    thingKey = thingKey, theirsOpen = theirsOpen, shelfOpen = shelfOpen, openThing = openThing, attachThumb = attachThumb,
    fileUrl = fileUrl, fileView = fileView, keyWaits = keyWaits, answeredHere = answeredHere, answer = answer,
    payWaits = payWaits, cards = cards, billingFrom = billingFrom, sheetSays = sheetSays, shareNow = shareNow,
    sheetsConn = sheetsConn, shareCommand = shareCommand, sheetPath = sheetPath, openConn = openConn, openSheet = openSheet,
    sheetOp = sheetOp, sheetOut = sheetOut, saveTo = saveTo, safeName = safeName, calIcs = calIcs, filesConn = filesConn,
    shelf = shelf, madeKey = madeKey, shelfView = shelfView, shelfPin = shelfPin, pinItems = pinItems, pinAct = pinAct, shelfRename = shelfRename,
    shelfReveal = shelfReveal, openFiles = openFiles, filesPath = filesPath, filesViewUrl = filesViewUrl, filesView = filesView,
    wsAgents = wsAgents, assistant = assistant, voiceNew = voiceNew, talkMark = talkMark, openTask = openTask, notesConn = notesConn,
    openNote = openNote, noteTab = noteTab, closeTab = closeTab, designsConn = designsConn, hostId = hostId, homeTask = homeTask,
    designGo = designGo, me = me, askOf = askOf, sendAsks = sendAsks, oldReply = oldReply, oldChange = oldChange,
    undoChange = undoChange, commentCommand = commentCommand, theirsCommand = theirsCommand, commentUndo = commentUndo,
    commentShow = commentShow, commentOf = commentOf, sendComments = sendComments, openDesign = openDesign,
    theirsLink = theirsLink, beside = beside, linkedDesign = linkedDesign, videosConn = videosConn, videoMain = videoMain,
    videoGo = videoGo, openVideo = openVideo, videoSavedNow = videoSavedNow, setVideoSaved = setVideoSaved,
    dashboardsConn = dashboardsConn, dashView = dashView, openDashboard = openDashboard, dashAsk = dashAsk,
    dashRefresh = dashRefresh, tileStop = tileStop, oldStop = oldStop, dashTick = dashTick, designOut = designOut,
    calState = calState, calGo = calGo, calDay = calDay, hooksOf = hooksOf, accessView = accessView, accessSet = accessSet,
    accessMenu = accessMenu, hookSet = hookSet, connHooks = connHooks, designDir = designDir, showDesignPage = showDesignPage,
    designChanged = designChanged, ownPage = ownPage, askTo = askTo, askSend = askSend, noteOut = noteOut,
    taskFilePath = taskFilePath, runFile = runFile, runInTaskTerm = runInTaskTerm, FILE_KEY = FILE_KEY, PAGES_SEEN = PAGES_SEEN,
    cardsWait = cardsWait, signWaits = signWaits, cardFront = cardFront, showUse = showUse, paneMine = paneMine,
    showTab = showTab, writings = writings, leftOf = leftOf, leftOut = leftOut, answerTask = answerTask, needsAll = needsAll,
    needsPastNow = needsPastNow, pastList = pastList, pastOpen = pastOpen, placeAt = placeAt, openProject = openProject, findAgy = findAgy, agentOptions = agentOptions,
    terms = terms, localTermStart = localTermStart, termStart = termStart, localTermSize = localTermSize, mailNow = mailNow,
    checkSetup = checkSetup, agentStatus = agentStatus, installed = installed, signIns = signIns, setup = setup, testAuthNow = testAuthNow,
    signInTabs = signInTabs, conf = conf, writeJson = writeJson, mcp = mcp, cliInfo = cliInfo, cliInstall = cliInstall,
    confirmOwner = confirmOwner, allStores = allStores, dirSize = dirSize, clearData = clearData, updater = updater, projectJobs = projectJobs, projectJob = projectJob, usageAsk = usageAsk,
    setupAsks = setupAsks } = o);
}

const notesOf = (ws) => (workspaces.get(String(ws || '')) ? bundle(String(ws)).notes : notes);
async function pageCommand(t, cmd, arg) {
  const a = arg || {};
  switch (cmd) {
    case 'prefs': return Object.assign(prefs(), { bare: bare(t) });
    case 'side-hidden': return setSideHidden(a && a.hidden);
    case 'open': if (/^https?:\/\//.test(a.url || '')) tabs.open(a.url, { after: t }); return true;
    case 'settings': openSettings(a ? String(a) : ''); return true;
    case 'welcome-start': return welcomeStart();
    // The daily usage report (src/usage.js): its switch, and with report the whole of it as it stands now.
    case 'usage-get': return Object.assign({ on: USE.state().on }, a.inputSplit ? { inputSplit: USE.inputSplit() } : {}, a.report ? { report: USE.today(), goes: USE.goes() } : {});
    case 'usage-set': USE.set(!!a.on); if (!inWelcome()) usageTold(); sendPages('usage', null); return { on: USE.state().on };
    // “You”: who the user is at Google, and the mail's own sign-in with it (mail-main.js, googleView). The event google-id: look again.
    case 'google-state': return googleView();
    // The Pylon account (account-main.js, view and act; docs/ACCOUNT.md). The event account: look again.
    case 'account-state': return ACCOUNT.view(!!usedThere());
    // Their Pylons in the cloud (docs/CLOUD-PYLON.md).
    case 'account-pylons': return ACCOUNT.pylons();
    case 'account-pylons-do': return ACCOUNT.pylonsDo(a);
    // A Pylon in the cloud, its page (ui/pages/cloud.js; src/cloud-page.js). The event account: look again. The next four only open a page.
    case 'cloud-pylon-state': return ACCOUNT.cloudPage();
    case 'cloud-pylon-do': return ACCOUNT.cloudPageDo(a);
    case 'cloud-pylon-open': case 'cloud-pylon-back': openPage(`browser://cloud/?id=${encodeURIComponent(String(a.id || ''))}`); return true;
    case 'cloud-pylon-order': openPage('browser://cloud/'); return true;
    case 'cloud-pylon-settings': openSettings('cloud'); closeTab(t.id); return true;
    // "Cloud" in Settings (src/cloud-mine.js). The event cloud-mine: look again.
    case 'account-cloud': return ACCOUNT.mine(!!usedThere());
    case 'account-cloud-do': return ACCOUNT.mineDo(a, !!usedThere());
    // A project of theirs online, on its page (docs/CLOUD-PROJECT.md). project-online-open: from what it is at Cloud.
    case 'account-online': return ACCOUNT.onlinePage(a.id);
    case 'account-online-do': return ACCOUNT.onlineDo(a);
    case 'project-online-open': { const p = a.project ? { id: String(a.project) } : ACCOUNT.projectOf(String(a.id || '')); return !!p && openProject(p.id); }
    case 'account-more': case 'account-remove': case 'account-google': case 'account-ask': case 'account-again': case 'account-code': case 'account-new': case 'account-cancel': case 'account-out': case 'account-ways': return ACCOUNT.act(cmd.slice(8), a.value, !!usedThere());
    case 'google-begin': case 'google-cancel': case 'google-out': return googleDo(cmd.slice(7));
    case 'welcome-icon': return fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/width="1024" height="1024"/, 'width="44" height="44"').replace('viewBox="0 0 1024 1024"', 'viewBox="100 100 824 824"').replace(/ filter="url\(#shadow\)"/, '');
    // The AI's line: Try now, or Start again after a crash.
    case 'ai-try': return aiTry(String(a || 'claude'));
    case 'copy': clipboard.writeText(String(a || '')); return true;
    case 'home': if (catalogNow()) catalogNow().refresh(false); return pylState(); // and a look for new apps, at most once an hour
    // Which services (a website and its APIs) are open on the Connections page.
    case 'svc-open': { const o = Object.assign({}, settings.get('svcOpen') || {}); const k = String((a || {}).svc || ''); if (a && a.open) o[k] = true; else delete o[k]; settings.set('svcOpen', o); pushState(); return prefs(); }
    // The Apps page: your apps, in every workspace, and the catalog's you don't have.
    case 'apps-mine': return appsMine();
    case 'app-open': {
      const w = String((a && a.ws) || ''), cmd = String((a && a.cmd) || '');
      if (!apps || !workspaces.list().some((x) => x.id === w) || !bundle(w).apps.exists(cmd)) return false;
      if (w !== wsNow()) switchWs(w);
      apps.openApp(cmd);
      return true;
    }
    case 'app-get': if (catalogNow()) catalogNow().getApp(String(a)); return true;
    case 'show-src': showSource(String(a)); return true;
    case 'add-conn': send('add-conn', a || {}); return true;
    // Connections
    case 'conns': return conns.list().filter(inNow).map((c) => Object.assign({ id: c.id, name: c.name, kind: c.kind, state: c.state || '', usedAt: c.usedAt || 0, site: siteOf(c) }, look(c)));
    case 'conn-get': { const c = conns.get(String(a)); lookAgain(c, 60000); await sshStill(c); seenTask(); return connView(String(a)); }
    // How fast scripts may call it (pyl run): the user sets it here, no card.
    case 'conn-pace': {
      if (!['careful', 'normal', 'fast', 'off'].includes(a.value)) return connView(a.id);
      conns.update(a.id, { pace: a.value });
      return connView(a.id);
    }
    case 'conn-secret': {
      const c = conns.get(a.id);
      const id = apiSecret(Object.assign({ baseUrl: c.baseUrl, authType: c.auth.type }, a), c.name);
      if (!id) throw new Error('Give the new token.');
      const old = c.secretId;
      conns.update(a.id, { secretId: id });
      dropSecret(old);
      const test = await connCheck(conns.get(a.id));
      return Object.assign(connView(a.id), { test });
    }
    // A client ID's token, got again now.
    case 'conn-renew': {
      const id = String(a);
      try { await pylon.renewToken(id); conns.setState(id, { state: 'ok', note: 'Token renewed' }); pushState(); return Object.assign(connView(id), { test: '' }); }
      catch (e) { return Object.assign(connView(id), { test: e.message }); }
    }
    case 'conn-remove': {
      removeConn(String(a), t);
      setTimeout(() => { tabs.close(t.id); showSource('home'); }, 50);
      return true;
    }
    // Workspaces, from Settings.
    case 'ws-list': return wsList();
    // An app's page (Notes, Sheets…) shown for another workspace: Pylon switches to it, and the
    // same app opens there.
    case 'ws-here': {
      const id = String(a || ''), u = new URL(t.wc.getURL());
      if (!workspaces.get(id) || workspaces.isHidden(id)) return false;
      u.searchParams.delete('ws');
      if (id !== wsNow()) switchWs(id);
      if (tabs.get(t.id) && pageWs(t) && pageWs(t) !== id) tabs.close(t.id);
      const same = tabs.all().find((x) => !pageWs(x) && x.wc.getURL() === u.href);
      if (same) tabs.select(same.id); else openPage(u.href);
      return true;
    }
    // Archived agents of the live workspaces (an archived workspace's come back with it).
    case 'archived-list': {
      const live = new Set(workspaces.list().map((w) => w.id));
      return conns.tasks.filter((t) => t.archived && ((t.kind === 'agent' && live.has(wsOfTask(t))) || t.improve || (t.there && (t.steps || []).length)) && !(t.kind === 'agent' && t.parent && (conns.task(t.parent) || {}).archived === t.archived) && !projects().gone().some((p) => p.id === t.archivedWith))
        .concat(projects().gone().filter((p) => live.has(p.ws))).sort((x, y) => y.archived - x.archived).map((t) => (t.dir && !t.kind ? { id: t.id, name: t.name, project: true, ws: workspaces.of(t.ws).name, at: t.archived } : { id: t.id, name: taskName(t), agent: t.kind === 'agent' && !t.there, ws: t.improve || t.there ? '' : workspaces.of(wsOfTask(t)).name, at: t.archived }));
    }
    case 'task-restore': {
      const t = conns.task(String(a));
      if (!t || !t.archived) return false;
      if (t.there) return false; // (its project isn't shared with this Mac any more: it's there to read)
      if (t.kind === 'agent') return AGENTS.restore(t).then(() => true);
      conns.updateTask(t.id, { archived: 0 }); pushState(); sendPages('ws', null); return true;
    }
    // Making a workspace, and picking the connections this one uses: dialogs over the window.
    case 'new-ws': send('new-ws', { conns: ((a || {}).conns || []).map(String) }); return true;
    case 'choose-conns': send('choose-conns', { ws: wsNow() }); return true;
    case 'new-agent': send('agent-window', { ws: wsNow() }); return true;
    // What a workspace with no agent yet shows: null once it has one.
    case 'ws-home': openHome(); return true;
    case 'ws-start': {
      const id = wsNow();
      if (!wsEmpty(id)) return null;
      const all = conns.list().filter((c) => c.kind !== 'app'), svcs = SV.services(all, settings.get('svcNames'));
      const names = all.filter(inNow).sort((x, y) => (y.usedAt || 0) - (x.usedAt || 0)).map((c) => (svcs.get(SV.serviceOf(c, all)) || c).name);
      return { name: workspaces.of(id).name, conns: [...new Set(names)], any: all.length > 0 };
    }
    case 'ws-rename': { workspaces.rename(String(a.id || ''), String(a.name || '')); pushState(); sendPages('ws', null); return wsList(); }
    case 'ws-switch': switchWs(String(a || '')); return wsList();
    case 'conns-filter': connsFilter = String(a || ''); pushState(); return true;
    // Connections picked on the Connections page, added or moved to another workspace.
    case 'conns-ws': return connsWs(a);
    case 'conns-ws-check': return connsWsCheck(a);
    case 'ws-remove': return removeWs(String(a || ''));
    case 'ws-restore': return restoreWs(String(a || ''));
    case 'ws-reveal': { const w = workspaces.get(String(a || '')); if (w) openOwn(workspaces.dir(w.id)); return true; }
    // Which workspaces a connection is in: at least one.
    case 'conn-ws': {
      const c = conns.get(String(a.id));
      if (!c || c.kind === 'app' || !workspaces.get(String(a.ws))) return false;
      const now = wsOf(c);
      const next = a.on ? Array.from(new Set(now.concat([String(a.ws)]))) : now.filter((x) => x !== String(a.ws));
      if (!next.length) throw new Error('A connection is in at least one workspace.');
      conns.update(c.id, { ws: next });
      pushState();
      return connView(c.id);
    }
    // Renaming: a name no other connection has. Its id (the pyl name) stays, so memos and scripts keep working.
    case 'conn-rename': { const c = renameConn(String(a.id), a.name); return c ? connView(c.id) : false; }
    // A server's or an API's address: a new host, user or port, or a new base URL. Checked again after.
    case 'conn-address': {
      const c = conns.get(String(a.id));
      if (!c || (c.kind !== 'api' && c.kind !== 'ssh')) return false;
      if (c.kind === 'api') {
        const u = String(a.baseUrl || '').trim().replace(/\/+$/, '');
        if (!/^https?:\/\/[^\s]+$/i.test(u)) throw new Error('Give the API’s base URL, like https://api.example.com/v1.');
        conns.update(c.id, { baseUrl: u });
      } else {
        const { host, user, port } = serverAt(a);
        if (host !== c.host || user !== (c.user || '') || port !== (c.port || 22)) {
          // The session to the old address ends (before the address changes: its socket is named by it).
          await endSsh(c);
        }
        conns.update(c.id, { host, user, port });
      }
      conns.setState(c.id, { state: '', note: 'Not checked yet' });
      pushState();
      const n = conns.get(c.id);
      if (n.kind === 'ssh') checkSsh(n).catch(() => {}); else connCheck(n).catch(() => {});
      return connView(c.id);
    }
    // Keys handed over from it: take one back, or stop letting a place get them without asking.
    case 'conn-takeback': { await pylon.handover.takeBack(String(a.id), String(a.key)); pushState(); return connView(String(a.id)); }
    case 'conn-handover-forget': { pylon.handover.forget(String(a.id), String(a.site)); return connView(String(a.id)); }
    case 'conn-production': { const c = conns.get(String(a.id)); if (!c || c.kind !== 'ssh') return null; conns.update(c.id, { production: !!a.on }); pushState(); return connView(c.id); }
    case 'conn-about': { const c = conns.get(String(a.id)); if (!c || c.kind === 'app') return false; conns.update(c.id, { about: String(a.about || '').replace(/\s+/g, ' ').trim().slice(0, 160) }); return true; }
    case 'conn-check': { const c = conns.get(String(a)); const test = await connCheck(c); return Object.assign(connView(c.id), { test }); }
    // An SSH connection's password: the user types it on the connection's page; kept in the vault.
    case 'conn-ssh-password': {
      const c = conns.get(String(a.id));
      if (!c || c.kind !== 'ssh') throw new Error('No such SSH connection');
      if (!a.password) { conns.update(c.id, { passwordId: '' }); return connView(c.id); }
      if (!vault.available()) throw new Error('Keeping a password needs the macOS Keychain, which isn’t available.');
      const { user } = serverAt({ host: c.host, user: a.username || c.user });
      const item = vault.add('login', { username: user, password: String(a.password) }, { site: c.host, title: `${user ? user + '@' : ''}${c.host} (SSH)` });
      conns.update(c.id, Object.assign({ passwordId: item.id }, !c.user && user ? { user } : {}));
      sendPages('vault', vault.forUser());
      const test = await serverGoesOn(c.id, 'Its password is there now.');
      return Object.assign(connView(c.id), { test });
    }
    // An SSH connection's key: the user picks the file; Pylon keeps it in the vault and checks it.
    case 'conn-key': {
      const c = conns.get(String(a));
      if (!c || c.kind !== 'ssh') throw new Error('No such SSH connection');
      const r = await dialog.showOpenDialog(win, { title: `Key for ${c.name}`, buttonLabel: 'Use this key', defaultPath: path.join(os.homedir(), '.ssh'), properties: ['openFile', 'showHiddenFiles'] });
      if (r.canceled || !r.filePaths[0]) return connView(c.id);
      const s = { host: c.host, user: c.user, keyPath: r.filePaths[0] };
      adoptKey(s);
      conns.update(c.id, { keyId: s.keyId, keyPath: '' });
      const test = await serverGoesOn(c.id, 'Its key is there now.');
      return Object.assign(connView(c.id), { test });
    }
    case 'conn-open': {
      const c = conns.get(String(a));
      if (c.kind === 'web') showWeb(await ensureWebTab(c)); else if (c.kind === 'ssh') {
        // Sign in by itself when it can; the terminal only when someone has to type.
        const r = await sshConnect(c);
        if (r !== 'open') openTermTab(c);
        return r;
      }
      return true;
    }
    case 'memo-set': conns.setMemo(a.id, a.text); return connView(a.id);
    case 'memo-get': {
      const c = conns.get(String(a));
      if (!c) return null;
      let at = 0;
      try { at = fs.statSync(conns.memoPath(c.id)).mtimeMs; } catch (e) { /* none */ }
      return { name: c.name, text: conns.memo(c.id), at, look: Object.assign({}, look(c)) };
    }
    case 'memo-open': openMemo(String(a)); return true;
    case 'conn-setup': { const c = conns.get(String(a)); if (c) setUp(c); return true; }
    case 'conn-setup-more': { const c = conns.get(String(a.id)), text = String(a.text || '').trim(); if (!c || !text) return false; setUpMore(c, text); return connView(c.id); }
    case 'conn-setup-open': { const c = conns.get(String(a)); return !!c && setUpOpen(c); }
    case 'conn-setup-go': { const c = conns.get(String(a)); return !!c && setUpGo(c); }
    case 'term-open': { const c = conns.get(String(a)); if (c && c.kind === 'ssh') openTermTab(c); return true; }
    case 'memo-reveal': shell.showItemInFolder(conns.memoPath(String(a))); return true;
    // Tasks
    // A task's model and effort ('' for the agent's default), from its reply box: its next turn uses them.
    case 'task-how': {
      const t = conns.task(String(a.id));
      if (!t) return true;
      // Another agent: its own conversation starts, handed what was said so far at its next turn.
      if (AGENT_LABEL[a.agent] && a.agent !== (t.agent || 'claude')) {
        if ((taskRunners.get(t.id) || {}).busy) throw new Error('Wait until this step is done to switch agents.');
        taskRunners.delete(t.id);
        conns.updateTask(t.id, Object.assign(taskHow(a), { agent: a.agent, session: '', handoff: AGENT_LABEL[t.agent || 'claude'] || 'another agent' }));
        return true;
      }
      conns.updateTask(t.id, taskHow(a));
      return true;
    }
    case 'task-get': {
      const task = conns.task(String(a.id));
      if (!task) return null;
      const S = bundle(wsOfTask(task));
      return KEEP.once([S.notes, S.designs, S.dashboards, designs], () => { const v = taskGet(task, a, t); return v && Object.assign(v, { talk: talkMark(task) }); });
    }
    // What's written to it and not sent yet, kept over a restart: { text, files }. (On whichever screen it's open.)
    case 'draft-keep': {
      const id = param(t, 'id');
      if (!isTask(t) || !conns.task(id)) return null;
      DRAFTS.keep(id, String((a && a.text) || '').slice(0, 200000), ((a && a.files) || []).slice(0, 20).map(staged).filter(Boolean));
      devices.home.unhold(id);
      sendPages('draft', { id, by: String((a && a.by) || '').slice(0, 40) }); // (its other boxes)
      return true;
    }
    case 'draft-kept': { const d = isTask(t) && DRAFTS.of(param(t, 'id')); return d ? { text: d.text, files: await Promise.all(d.files.filter(staged).map(attachInfo)) } : null; }
    case 'task-drawn': return isTask(t) ? taskDrawn(t) : null;
    // The user opened or shut the panel, or turned it to another tab: kept with the conversation.
    case 'pane-keep': {
      const task = conns.task(String(a.id || ''));
      if (!task) return false;
      const K = paneKept(task);
      K.open = !!a.open; K.at = Date.now(); K.no = a.open ? '' : String(a.no || '');
      if (a.key !== undefined) K.key = String(a.key);
      if (a.seen) K.fresh = null;
      conns.saveTasks();
      return true;
    }
    // One from Earlier: a tab again.
    case 'pane-earlier': { const task = conns.task(String(a.id || '')); return task ? { tab: await paneTab(task, String(a.key || '')) } : null; }
    // The task's page says where the page beside it goes, and which; or that it's hidden.
    case 'pane': {
      // Only the page in front says what's beside it: a page shown in a task's panel (Files has a
      // panel of its own) would otherwise close the task's.
      if (tabs.active && t.id !== tabs.active.id) return false;
      const r = a.rect;
      const ok = r && [r.x, r.y, r.width, r.height].every((n) => Number.isFinite(n));
      const b = pageBounds(t);
      const same = pane && pane.owner === t.id && pane.open === (!!a.open && !!ok) && pane.tab === String(a.tab || '');
      pane = { at: same ? pane.at : Date.now(), owner: t.id, tab: String(a.tab || ''), open: !!a.open && !!ok, expand: !!a.expand && !!ok, rect: ok ? { x: r.x, y: r.y, width: r.width, height: r.height } : null, bw: b.width, bh: b.height, z: Number(a.vw) > 0 ? b.width / Number(a.vw) : t.wc.getZoomFactor() || 1, col: Array.isArray(a.col) && a.col.length === 3 && a.col.every(Number.isFinite) ? a.col : null };
      placePane();
      placeFloat();
      stack();
      return true;
    }
    // How tall its message box is, with the card above it: the voice bar stands over it.
    case 'dock-high': t.dockHigh = Math.max(0, Math.min(900, Number(a) || 0)); placeVbar(); return true;
    // Talk, in its message box: a call with that agent. The window has the microphone.
    case 'talk-begin': send('voice-toggle', { to: String(a || '') }); return true;
    case 'pane-nav': {
      const p = paneNow() || (paneSite() || {}).t;
      if (!p || p.id !== a.tab) return false;
      if (a.what === 'back') p.step(-1);
      if (a.what === 'reload') p.reload(true);
      keysHere(p);
      return true;
    }
    case 'pane-open': { const p = tabs.get(String(a)), s = !p && usedThere() && SCR.here.tabs.get(String(a)); if (p) tabs.select(p.id); else if (s) showWeb(s); return true; }
    // The panel's layout menu: Expand, and Open in new window.
    case 'pane-menu': {
      const r = a || {}, b = pageBounds(t), z = Number(r.vw) > 0 ? b.width / Number(r.vw) : 1;
      const act = (what) => { if (!t.wc.isDestroyed()) t.wc.send('page:pane', { act: what }); };
      Menu.buildFromTemplate([
        { label: r.expand ? 'Exit expand' : 'Expand', accelerator: 'Shift+CmdOrCtrl+\\', registerAccelerator: false, click: () => act('expand') },
        { label: 'Open in new window', enabled: !!r.tab, click: () => act('window') },
        { label: 'Open as a tab', enabled: !!r.tab, click: () => act('tab') },
      ]).popup({ window: win, x: Math.round(b.x + (Number(r.x) || 0) * z), y: Math.round(b.y + ((Number(r.y) || 0) + (Number(r.height) || 0) + 4) * z) });
      return true;
    }
    case 'pane-away': return sendAway(tabs.get(String(a)));
    case 'pane-back': { const w = awayWins.get(String(a)); if (w) w.close(); return true; }
    case 'pane-show-window': { const w = awayWins.get(String(a)); if (w) w.focus(); return true; }
    // From the floating conversation: its size, and its button that ends expand.
    case 'float-size': floatSize = { w: Number(a && a.w) || 0, h: Number(a && a.h) || 0 }; placeFloat(); stack(); return true;
    // From an agent's header: its memory, or its folder.
    case 'agent-open': {
      const x = conns.task(String((a && a.id) || ''));
      if (x && x.there) { ownBeside(x, 'made', ''); return true; }
      if (!x || (x.kind !== 'agent' && (a.what !== 'files' || !x.folder))) return false;
      // Its memory, hooks and files: in the panel beside its conversation, each a tab there.
      if (['memory', 'hooks', 'made', 'access'].includes(a.what) && x.kind === 'agent') { agentSystem(x); ownBeside(x, a.what, a.open ? String(a.open) : ''); return true; }
      if (a.what === 'memory-reveal') { shell.showItemInFolder(agentMemPath(x)); return true; }
      if (a.what === 'memory') { agentSystem(x); openOwn(agentMemPath(x)); } else if (a.what === 'made') agentFiles(x.id); else openOwn(pylon.taskDir(x.id));
      return true;
    }
    // A project's page (project.js).
    case 'project-get': return projectView(a && a.id, a && a.rel);
    case 'project-jobs': return projectJobs(a && a.id);
    case 'project-job': return projectJob(a && a.project, a && a.id);
    // A job's name on a message (task.js): its project's page, which asks which one it was (project-jobs.js).
    case 'project-job-open': { jobAsk = { id: String(a.id), job: String(a.job) }; const ok = openProject(jobAsk.id); sendPages('project-jobs', { id: jobAsk.id, open: true }); return ok; }
    case 'project-job-asked': { const j = jobAsk; if (!j || j.id !== String(a.id)) return ''; jobAsk = null; return j.job; }
    case 'project-add': return projectAdd(a.id, a.paths, a.rel, !!a.pick);
    case 'project-open': {
      const p = projects().get(String(a.id || '')), f = p && !p.archived && (projectFile(p.id, a.rel) || (a.finder && projects().store(p.id).abs(String(a.rel || ''))));
      if (!f || !fs.existsSync(f)) throw new Error('That file isn’t there any more.');
      if (a.finder) { shell.showItemInFolder(f); return true; }
      openPage(`browser://file/?pj=${p.id}&f=${encodeURIComponent(String(a.rel))}`);
      return true;
    }
    case 'project-play':
      return a.stop ? products().stop(String(a.v || '')) : productOpen(String(a.id || ''), String(a.v || ''));
    case 'project-fix': return productFix(String(a.id || ''), String(a.v || ''));
    case 'pylon-undo': { if (!improve || !ofPylon(projects().get(String(a.id || '')))) return false; await improve.takeBack(String(a.to || ''), { who: 'You' }); return true; }
    case 'project-back': { const p = projects().get(String(a.id || '')); return p && !p.archived ? projectBack(p, String(a.to || ''), 'You') : false; }
    case 'project-agent': { const p = projects().get(String(a || '')); if (p) send('agent-window', { ws: p.ws, project: p.id }); return !!p; }
    case 'project-restore': return projectRestore(String(a || ''));
    case 'project-share': return shareSet(a || {});
    case 'project-invite': return inviteCopy(a || {});
    // An agent's memory, beside it (memo.js with ?agent=).
    case 'mem-get': {
      const x = conns.task(String(a || ''));
      if (!x || x.kind !== 'agent') return null;
      agentSystem(x);
      const p = agentMemPath(x);
      memWatch(p, x.id);
      if (!memPlain(p)) throw new Error('Memory isn’t a plain file.');
      try { const st = fs.lstatSync(p); return { rel: 'Memory.md', title: 'Memory', text: memRead(p), at: st.mtimeMs, by: memOurs.get(p) === st.mtimeMs ? 'You' : taskName(x), ws: wsOfTask(x), locked: '' }; } catch (e) { return null; }
    }
    case 'mem-save': {
      const x = conns.task(String(a.id || ''));
      if (!x || x.kind !== 'agent') throw new Error('That agent isn’t there any more.');
      const p = agentMemPath(x), text = String(a.text || ''), base = a.base === undefined ? null : String(a.base);
      // The agent can write where it is: only a plain file, in plain folders, is read or written, never through a link.
      if (!memPlain(p)) throw new Error('Memory isn’t a plain file.');
      const now = memRead(p);
      // What its agent wrote meanwhile is kept: the two are put together, as a note's are.
      const out = now === base || now === text || base === null ? text : mergeText(base, text, now).text;
      if (out !== now) { memWrite(p, out); memOurs.set(p, fs.lstatSync(p).mtimeMs); }
      return { at: Date.now(), merged: out !== text };
    }
    // The panel's frame (docs/PANEL.md). A page says what its bar shows; the task page draws it, and
    // what's pressed there goes back to the page. Menus are the app's own, so they show over the page.
    case 'frame': {
      const spec = cleanFrame(a);
      const key = JSON.stringify(spec);
      if (key === JSON.stringify(t.frame || null)) return true;
      t.frame = spec;
      const owner = pane && tabs.get(pane.owner);
      if (owner && !owner.wc.isDestroyed()) owner.wc.send('page:pyl', null);
      // A file open beside Files' list: its bar is there (files.js).
      const list = t.filesOf && tabs.get(t.filesOf);
      if (list && !list.wc.isDestroyed()) list.wc.send('page:files', { frame: { tab: t.id, spec } });
      return true;
    }
    case 'draft-held': return devices.home.draft(t.wc);
    case 'devices-state': return devices.view();
    case 'devices-open': send('device-dialog', { step: ['type', 'phone'].includes(a) ? a : 'code' }); return true;
    case 'devices-disconnect': { const x = a && typeof a === 'object' ? a : { id: a }; return devices.disconnect(String(x.id), false, x.phones === true); }
    case 'devices-back-seen': SERVER.putBack(app.getPath('userData'), true); sendPages('devices', null); return true;
    case 'devices-forget': return devices.forget(String(a));
    case 'framed': return !!inPane && inPane.id === t.id;
    case 'frame-act': {
      const p = tabs.get(String(a && a.tab));
      if (!p || !p.frame || p.wc.isDestroyed()) return false;
      const all = [...(p.frame.crumbs || []), ...(p.frame.actions || [])];
      const it = a.id === 'back' ? { id: 'back' } : all.find((x) => x.id === a.id);
      if (!it) return false;
      if (kindOf(p) === 'app') { if (it.id === 'comment') commentToggle(p); return true; }
      if (!it.menu) { if (it.id === 'comment') p.wc.focus(); p.wc.send('page:frame', { act: it.id }); return true; } // (Esc and typing go there)
      const z = t.wc.getZoomFactor() || 1, b = pageBounds(t), r = a.rect || {};
      Menu.buildFromTemplate(it.menu.map((m) => (m.sep ? { type: 'separator' } : { label: m.label, enabled: !m.disabled, click: () => { if (!p.wc.isDestroyed()) p.wc.send('page:frame', { act: m.id }); } })))
        .popup({ window: win, x: Math.round(b.x + (Number(r.x) || 0) * z), y: Math.round(b.y + ((Number(r.y) || 0) + (Number(r.height) || 0) + 4) * z) });
      return true;
    }
    // A screenshot an agent took, small, for the conversation. Only from the screenshots folder.
    case 'shot': {
      const dir = path.resolve(file('screenshots'));
      const f = path.resolve(String(a || ''));
      if (!f.startsWith(dir + path.sep) || !/\.(png|jpe?g)$/i.test(f) || !fs.existsSync(f)) return null;
      const img = nativeImage.createFromPath(f);
      if (img.isEmpty()) return null;
      const w = img.getSize().width;
      return (w > 640 ? img.resize({ width: 640, quality: 'good' }) : img).toDataURL();
    }
    // A workspace with no agent: the last few conversations there.
    case 'tasks-recent': {
      return conns.tasks.filter((x) => !x.hidden && !x.archived && wsOfTask(x) === wsNow()).sort((x, y) => y.created - x.created).slice(0, 5)
        .map((x) => ({ id: x.id, title: taskName(x), prompt: x.prompt.split('\n')[0].slice(0, 200), status: x.status, created: x.created,
          uses: Array.from(taskUses(x)).map((u) => conns.get(u)).filter(Boolean).slice(0, 2).map((c) => Object.assign({ id: c.id, name: c.name }, look(c))) }));
    }
    case 'task-send-now': return sendNow(String(a.id), String(a.qid));
    // A message to an agent on a Mac that's off, taken back into the box.
    case 'task-take-back': return takeWaiting(String(a.id), String(a.qid));
    case 'task-stop': return stopTask(String(a));
    // The user talking to one crew member from its view on the task page.
    case 'crew-talk': return crewOn().talk(String(a.id), String(a.name || ''), String(a.text || ''));
    case 'task-reply': {
      const task = conns.task(a.id);
      if (!task) throw new Error('No such task');
      const given = Array.isArray(a.files) ? a.files : [], files = attachMove(task, a.files);
      const text = String(a.text || '').trim();
      if (!text && !files.length) return false;
      screenKeep(task, text);
      const went = await replyTask(task, text, files);
      if (DRAFTS.sent(task.id, text, given)) sendPages('draft', { id: task.id, by: '' });
      return went;
    }
    case 'tab-manual': return tabManual(a);
    // Files for a task's message: dropped or pasted (a path, or the bytes), or picked.
    case 'attach-add': return attachSave(a);
    case 'attach-pick': {
      const r = await dialog.showOpenDialog(win, { title: 'Add files or photos', buttonLabel: 'Add', properties: ['openFile', 'multiSelections'] });
      if (r.canceled) return [];
      const out = [];
      for (const f of r.filePaths.slice(0, 20)) { try { out.push(await attachSave({ path: f })); } catch (e) { out.push({ error: e.message }); } }
      return out;
    }
    // A file's card in a message: its picture and what it is; null once it's gone.
    case 'attach-card': {
      const f = inAtt(a);
      if (!f) return null;
      const size = fs.statSync(f).size, d = IMG_EXT.test(f) ? await THUMBS.get(f, 560) : null;
      const own = IS_SOUND.test(f) && !staged(f) && attachedOf(f), sound = own ? await soundOf(f, own.id, own.name) : null;
      return { ...(sound ? { sound } : {}), pic: d ? d.src : '', sub: d ? `${d.w} × ${d.h}` : size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB' : size >= 1024 ? Math.round(size / 1024) + ' KB' : size + ' B' };
    }
    case 'attach-hear': { const f = inAtt(a), own = f && !staged(f) && IS_SOUND.test(f) && attachedOf(f); return own ? rawUrl(own.id, own.name, f) : ''; }
    case 'thing-pic': if (a && a.there) { const x = conns.task(String(a.there)); return x && x.there ? theirsPic(x, String(a.id)) : ''; } return a && typeof a === 'object' ? THINGS.pic(a.id, true) : THINGS.pic(a);
    // A card of one (kinds.js), clicked: the real one, beside the conversation it's in.
    case 'thing-open': {
      // (q: what a card is about, whoever's; beside: the conversation it's shown in, none on Needs you.)
      const task = conns.task(String((a.q ? a.beside : a.id) || ''));
      const x = a.q ? ((asks.one(String(a.id), a.q) || {}).things || []).find((y) => thingKey(y) === a.key) : task && (task.steps || []).concat(task.queue || [], task.news || [], (task.there || {}).queue || []).flatMap((s) => s.things || []).find((y) => thingKey(y) === a.key);
      if (!x) throw new Error('That isn’t there any more.');
      if (task && task.there && !a.q) return theirsOpen(task, x.item);
      if (x.kind === 'doc' || x.kind === 'shown') return shelfOpen(a.key);
      if (a.restore) THINGS.restore(x);
      if (['arch', 'gone'].includes(THINGS.now(x).state)) throw new Error('That isn’t there any more.');
      const key = x.kind === 'event' ? 'cal' : `${x.kind}:${x.kind === 'sheet' ? path.join(THINGS.store('sheet', x.ws).dir, path.basename(x.item)) : x.item}`;
      if (task && (task.closedPanes || {})[key]) { task.closedPanes = Object.assign({}, task.closedPanes); delete task.closedPanes[key]; conns.saveTasks(); }
      const tab = openThing(x.kind, x.item, task ? { task: task.id, ws: x.ws } : { ws: x.ws });
      return { tab: tab ? tab.id : '' };
    }
    case 'attach-thumb': { const f = inAtt(a); return f && IMG_EXT.test(f) ? attachThumb(f) : ''; }
    // A picture large, for looking at it in the task (big enough for a full screen).
    case 'attach-full': { const f = inAtt(a); return f && IMG_EXT.test(f) ? attachThumb(f, 2400) : ''; }
    // Another file, in Pylon's viewer beside the conversation it's in. Never opened on the Mac itself:
    // an agent may have made it, and a click would run a .command or .terminal.
    case 'attach-open': {
      const f = staged(a.path) ? '' : inAtt(a.path), own = f && attachedOf(f), task = conns.task(String(a.id || ''));
      if (own && a.alone) { tabs.open(fileUrl(own.id, own.name), {}); return {}; } // (from Needs you)
      if (!own || !task) throw new Error('That file isn’t there any more.');
      const x = await fileView(task.id, fileUrl(own.id, own.name));
      pushState();
      return { tab: x.id };
    }
    // The user answering a task's question on its page, as on the card.
    case 'task-key': {
      const w = keyWaits.one(String(a.id), a.q);
      if (w && ['save', 'stop', 'create'].includes(a.choice)) answeredHere(String(a.id), w.id);
      if (w && ['save', 'stop', 'create'].includes(a.choice)) answer(w.id, a.choice, a.values || {});
      return true;
    }
    case 'task-pay': {
      const w = payWaits.one(String(a.id), a.q);
      if (w && ['pay', 'stop'].includes(a.choice)) answeredHere(String(a.id), w.id);
      if (w && ['pay', 'stop'].includes(a.choice)) answer(w.id, a.choice, a.values || {});
      return true;
    }
    // Cards: the app's page. Numbers never come here: the vault keeps them.
    case 'cards-list': return cards.forUser();
    case 'cards-rules': return cards.setRules(String(a.id), a.patch || {});
    case 'cards-add': {
      const f = a.fields || {};
      if (String(f.number || '').replace(/\D/g, '').length < 12) throw new Error('That card number is too short.');
      const item = vault.add('card', f, { title: a.title });
      billingFrom(item.id, a.address);
      sendPages('vault', vault.forUser()); sendPages('cards', null);
      return item.id;
    }
    case 'cards-update': {
      const patch = { title: a.title };
      const f = Object.fromEntries(Object.entries(a.fields || {}).filter(([, v]) => v !== undefined && v !== ''));
      if (Object.keys(f).length) patch.fields = f;
      vault.update(String(a.id), patch);
      if (a.address !== undefined) billingFrom(String(a.id), a.address);
      sendPages('vault', vault.forUser()); sendPages('cards', null);
      return true;
    }
    case 'cards-remove': { vault.remove(String(a)); cards.removed(String(a)); sendPages('vault', vault.forUser()); sendPages('cards', null); return true; }
    // Sheets: the app's list, and the editor's commands (for any spreadsheet a page may open).
    // Apps: a line on what's in each of Pylon's apps (how many, the latest few, when), for its row.
    case 'apps-glance': {
      const names = (l, k) => l.slice(0, 3).map((x) => x[k]).filter(Boolean).join(', ');
      const g = {};
      try { const l = notes.list().sort((x, y) => y.at - x.at); g.notes = { n: l.length, at: l[0] ? l[0].at : 0, line: names(l, 'title') }; } catch (e) { /* none */ }
      try { const l = sheets ? sheets.list() : []; g.sheets = { n: l.length, at: l[0] ? l[0].at : 0, line: names(l, 'name') }; } catch (e) { /* none */ }
      try { const l = designs.list(); g.designs = { n: l.length, at: l[0] ? l[0].at : 0, line: names(l, 'title') }; } catch (e) { /* none */ }
      try {
        const l = dashboards.list(), fresh = l.find((d) => d.fresh);
        g.dashboards = { n: l.length, at: l[0] ? l[0].at : 0, line: fresh ? `${fresh.title}: ${fresh.fresh} new ${fresh.fresh === 1 ? 'tile' : 'tiles'} to keep` : names(l, 'title') };
      } catch (e) { /* none */ }
      try { const l = bundle(wsNow()).videos.list(); g.videos = { n: l.length, at: l[0] ? l[0].at : 0, line: names(l, 'title') }; } catch (e) { /* none */ }
      try { const r = files ? files.list('') : null; if (r) g.files = { n: r.folders.length + r.files.length, at: Math.max(0, ...r.folders.map((f) => f.updated || 0), ...r.files.map((f) => f.mtime || 0)), line: r.folders.map((f) => f.name).slice(0, 3).join(', ') || names(r.files, 'name') }; } catch (e) { /* none */ }
      try {
        const now = new Date(), week = calendar.occurrences(now, new Date(now.getTime() + 7 * 86400000)).sort((x, y) => x.start - y.start);
        const next = week[0];
        const dayWord = (d) => { const k = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(new Date().setHours(0, 0, 0, 0))) / 86400000); return k === 0 ? 'today' : k === 1 ? 'tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long' }); };
        g.calendar = { n: week.length, week: true, line: next ? `Next: ${next.entry.title}, ${dayWord(next.start)}${next.entry.allDay ? '' : ' ' + next.start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : '' };
      } catch (e) { /* none */ }
      return g;
    }
    case 'sheets-list': return sheets ? { list: sheets.list().map((x) => Object.assign(x, { about: x.here ? sheetSays(x.file) : '', share: x.here && shareNow() ? shareNow().badge('sheets', wsNow(), path.basename(x.file)) : null })), dir: sheets.dir, conn: sheetsConn() } : null;
    case 'share-get': case 'share-start': case 'share-copy': case 'share-stop': case 'share-paste': return shareCommand(cmd, a);
    case 'sheets-show': { const p = sheetPath(a && a.file); if (!p) throw new Error('That spreadsheet isn’t there any more.'); const c = sheetsConn(); if (c && !tabs.all().some((x) => kindOf(x) === 'sheets')) openConn(c.id); setTimeout(() => openSheet(p), 400); return true; }
    case 'sheet-open': {
      const p = sheetPath(a && a.file);
      if (!p) throw new Error('That spreadsheet isn’t there any more.');
      const b = await sheets.get(p);
      const u = b.undoStack[b.undoStack.length - 1], rd = b.redoStack[b.redoStack.length - 1];
      return { file: p, name: path.basename(p), ext: b.ext, readOnly: b.readOnly || (sheets.lockOf ? sheets.lockOf(p) : ''), sheets: b.sheets.map((x) => ({ name: x.name })), version: b.version, by: b.by, at: b.at,
        undo: u ? `${u.label}${u.by !== 'You' ? ' (' + u.by + ')' : ''}` : '', redo: rd ? rd.label : '', saveError: b.saveError || '', here: path.dirname(p) === sheets.dir };
    }
    case 'sheet-data': {
      const p = sheetPath(a && a.file);
      if (!p) return null;
      const b = await sheets.get(p);
      const sh = b.sheet(a.sheet) || b.sheets[0];
      return SH.snapshot(b, sh);
    }
    case 'sheet-op': { const p = sheetPath(a && a.file); if (!p) throw new Error('That spreadsheet isn’t there any more.'); return sheetOp(p, a); }
    case 'sheet-undo': { const p = sheetPath(a && a.file); if (!p) return null; const l = await sheets.undo(p, 'You', !!a.redo); return { label: l }; }
    case 'sheet-copy': {
      const p = sheetPath(a && a.file);
      if (!p) throw new Error('That spreadsheet isn’t there any more.');
      const b = await sheets.create(`${path.basename(p, path.extname(p))} (copy)`, { from: p, by: 'You' });
      return { file: b.file };
    }
    // Export: the book as Excel, or the sheet on show as CSV, TSV or PDF.
    case 'sheet-export': {
      const p = sheetPath(a && a.file), as = String(a.as || '');
      if (!p) throw new Error('That spreadsheet isn’t there any more.');
      if (!['xlsx', 'csv', 'tsv', 'pdf'].includes(as)) throw new Error('Export as Excel, CSV, TSV or PDF.');
      await sheets.flush(p);
      return sheetOut(await sheets.get(p), path.basename(p, path.extname(p)), a.sheet, as);
    }
    case 'cal-export': {
      const c = a && a.cal ? calendar.cal(String(a.cal)) : null;
      if (a && a.cal && (!c || c.agents)) throw new Error('That calendar isn’t there any more.');
      return saveTo(c ? safeName(c.name, 'Calendar') : 'Pylon Calendar', 'ics', (out) => fs.writeFileSync(out, calIcs(calendar, c && c.id)));
    }
    // Show in Finder: a sheet in its folder, or (no file) the folder of them all.
    case 'sheet-reveal': { if (!(a && a.file)) { if (sheets) openOwn(sheets.dir); return true; } const p = sheetPath(a.file); if (p) shell.showItemInFolder(p); return true; }
    case 'files-list': { if (!files) return null; files.scan().catch(() => {}); return Object.assign(files.list(String(a || '')) || files.list(''), { active: files.active(), conn: filesConn(), dir: files.dir }); }
    // The Files page: a workspace's, or one agent's (of) in every workspace; what's searched for.
    case 'shelf-list': {
      const of = a.of && conns.task(String(a.of)), ws = pageWs(t) || wsNow(), B = bundle(ws);
      B.files.scan().catch(() => {});
      return { list: shelf().list(ws, of ? of.id : ''), folders: of ? [] : B.files.list('').folders.map((f) => ({ key: madeKey('folder', ws, f.rel), kind: 'folder', look: 'folder', item: f.rel, title: f.name, name: f.name, about: f.about, count: f.count, at: f.updated, kept: f.pinned, pin: shelf().pinned(madeKey('folder', ws, f.rel)) })),
        pins: shelf().pins.of(ws), active: B.files.active(), of: of ? { id: of.id, name: taskName(of), all: !!of.assistant, folder: of.kind === 'agent' || !!of.there } : null, ws, wss: workspaces.list().map((w) => ({ id: w.id, name: w.name })) };
    }
    case 'shelf-search': return shelf().search(pageWs(t) || wsNow(), String(a.of || ''), String(a.q || ''));
    case 'shelf-open': return shelfOpen(a.key);
    case 'shelf-view': return shelfView(t, a.key);
    case 'shelf-pin': return shelfPin(a, t);
    case 'shelf-rename': return shelfRename(a.key, a.name);
    case 'shelf-reveal': return shelfReveal(a.key);
    case 'shelf-files': openFiles(String(a.ws || ''), String(a.of || '')); return true;
    // What a thing's menu says of pinning it ({ key } or { kind, item }), and one of those picked.
    case 'pin-items': return pinItems(a || {}, t);
    case 'pin-act': return pinAct(a || {}, t);
    case 'files-history': return files.batches().slice(0, 50);
    // A folder of Files in Finder (a file is shown in its folder, never opened).
    case 'files-reveal': { const p = files && files.abs(String((a && a.rel) || '')); if (!p) return null; if (fs.existsSync(p) && fs.statSync(p).isDirectory()) openOwn(p); else shell.showItemInFolder(p); return true; }
    case 'files-add': return files.add((Array.isArray(a.paths) ? a.paths : []).map(String), { into: String(a.into || ''), by: 'You' });
    case 'files-there': { const p = files && files.abs(String(a || '')); return !!(p && fs.existsSync(p)); }
    case 'files-undo': return files.undo(String(a));
    case 'files-pin': files.pin(String(a.rel), !!a.on); return true;
    case 'files-ask': return files.ask(String(a || ''));
    case 'files-search': return files.search(String(a || ''), 30);
    case 'files-parts': return files.parts(String(a || ''));
    case 'files-open': {
      // Files shown beside a task: the file opens as the task's own file tab in its panel (the
      // page there is too narrow to split), and the panel turns to it.
      const task = param(t, 'for'), owner = tabs.active;
      if (task && owner && owner.id !== t.id && isTask(owner) && param(owner, 'id') === task) {
        const rel = String(a.rel), loc = String(a.loc || '');
        if (!filesPath(rel)) throw new Error('That file isn’t there any more.');
        const url = `${filesViewUrl(rel, loc)}&task=${encodeURIComponent(task)}&name=${encodeURIComponent(path.basename(rel))}`;
        let f = tabs.all().find((x) => !x.wc.isDestroyed() && kindOf(x) === 'file' && param(x, 'task') === task);
        if (!f) f = tabs.open(url, { activate: false });
        else if ((f.wc.getURL() || f.wanted) !== url) await f.go(url);
        if (!owner.wc.isDestroyed()) owner.wc.send('page:pane', { tab: f.id, open: true });
        return { tab: f.id, beside: true };
      }
      return { tab: await filesView(t, String(a.rel), String(a.loc || '')) };
    }
    case 'files-close': { const f = tabs.all().find((x) => kindOf(x) === 'file' && x.filesOf === t.id); if (f) tabs.close(f.id); return true; }
    // A question that needs more than the parts that matched: to the agent last looked at in this workspace (else Assistant),
    // which has pyl files to search.
    case 'files-task': {
      const to = wsAgents(wsNow())[0] || assistant();
      if (!to) throw new Error('There is no agent here yet. Make one with the + beside the workspace.');
      const r = voiceNew(to, `From my files (Pylon's Files app${wsOfTask(to) === wsNow() ? '' : `, workspace ${workspaces.of(wsNow()).name}`}): ${String(a || '').trim()}`);
      if (/^NOT/.test(r)) throw new Error(`${taskName(to)} is waiting for your answer. Answer it first, then ask again.`);
      openTask(to.id);
      return to.id;
    }
    case 'notes-search': return notes.search(String(a || '')).map((n) => ({ rel: n.rel, hit: n.hit }));
    case 'notes-list': return { notes: notes.list().map((n) => Object.assign(n, { share: shareNow() ? shareNow().badge('notes', wsNow(), n.rel) : null })), dir: notes.dir, conn: notesConn() };
    case 'note-get': { try { return NP.get(notes, String(a || ''), wsNow(), FILE_KEY); } catch (e) { return null; } }
    // A picture or file in it (note-page.js): put in by hand, chosen, or clicked. In the workspace it was opened in, as note-save.
    case 'note-put': return NP.put(notesOf(a.ws), String(a.rel), a);
    case 'note-pick': { const r = await dialog.showOpenDialog(win, { title: 'Add a picture or file', buttonLabel: 'Add', properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : NP.putAll(notesOf(a.ws), String(a.rel), r.filePaths); }
    case 'note-file-open': {
      const st = notesOf(a.ws), rel = String(a.rel), l = String(a.l), p = NP.fileIn(st, rel, l), ws = workspaces.get(String(a.ws || '')) ? String(a.ws) : wsNow(), own = inPane && inPane.id === t.id && pane ? tabs.get(pane.owner) : null, task = own && isTask(own) && conns.task(param(own, 'id')) ? param(own, 'id') : ''; // (the conversation it's beside, if any)
      if (!p) throw new Error('That file isn’t there any more.');
      if (/\.(xlsx|xlsm|xlsb|xls|ods|numbers|csv|tsv)$/i.test(p)) { openSheet(p, task ? { task, ws, asked: true } : {}); return true; }
      if (task) beside(await fileView(task, NP.viewUrl(rel, l, ws, task, NP.nameIn(st, rel, l))), task, true, true); else tabs.open(NP.viewUrl(rel, l, ws), { after: t });
      return true;
    }
    // In the workspace it was opened in, whichever is shown by now.
    case 'note-save': { const r = notesOf(a.ws).save(String(a.rel), String(a.text), a.base === undefined ? null : String(a.base)); return { at: Date.now(), copy: r.copy || '' }; }
    case 'unsaved': t.unsaved = !!a; return true;
    case 'note-open': openNote(String(a)); return true;
    case 'note-delete': { const rel = String(a); const nt = noteTab(rel); if (nt) nt.unsaved = false; notes.remove(rel); if (nt) closeTab(nt.id); return true; }
    case 'note-reveal': shell.showItemInFolder(notes.full(String(a))); return true;
    case 'notes-folder': openOwn(notes.dir); return true;
    // Designs' pages.
    case 'designs-list': return { list: designs.list().map((d) => Object.assign(d, { share: shareNow() ? shareNow().badge('designs', wsNow(), d.item) : null })), dir: designs.dir, conn: designsConn() };
    case 'design-get': {
      const item = String(a || '');
      if (!designs.exists(item)) return null;
      const d = designs.summary(item);
      const ch = designs.changes(item).map((c) => Object.assign(c, { mine: c.host === hostId() && !!(c.task && conns.task(c.task)) }));
      const home = homeTask(designs.meta(item));
      const go = (t && designGo.get(t.id)) || ''; if (go) designGo.delete(t.id);
      return Object.assign(d, { go, home: home ? home.id : '', beside: !!(home && t && t.taskOf === home.id), changes: ch, locked: designs.lockOf ? designs.lockOf(item) : '', me: me(), agent: AGENT_LABEL[settings.get('agent')] || 'The agent', conn: (designsConn() || {}).id || '' });
    }
    // A change's card in its task and its part on the design point at each other.
    case 'design-change-point': {
      const it = String(a.item || '');
      if (it.startsWith('app:')) { const f = a.id && askOf(String(a.id)); for (const w of f ? [f.ws] : [wsNow()]) sendAsks(w, it.slice(4), String(a.id || '')); return true; }
      return true;
    }
    case 'design-change-focus': {
      if (String(a.item).startsWith('app:')) { const f = askOf(String(a.id)); const h = f && conns.task(f.x.home); if (h) { if (String(a.item).startsWith('app:dash:')) openTask(h.id); sendPages('changefocus', { task: h.id, item: String(a.item), id: String(a.id) }); } return !!h; }
      const m = designs.exists(String(a.item)) && designs.meta(String(a.item)), home = m && homeTask(m);
      if (home) sendPages('changefocus', { task: home.id, item: String(a.item), id: String(a.id) });
      return !!home;
    }
    case 'design-change-reply': if (!String(a.text || '').trim()) throw new Error('Write a reply.'); return oldReply(oldChange(bundle(wsNow()), String(a.item), String(a.id)), a.text);
    case 'design-change-stop': { const f = oldChange(bundle(wsNow()), String(a.item), String(a.id)); return !!(f && f.x.run && f.x.task && stopTask(f.x.task)); }
    case 'design-change-undo': undoChange(String(a.item), String(a.id), Number(a.msg)); return true;
    // Comments: from the page they're on; a message's own from its conversation.
    case 'comments': return commentCommand(t, a);
    case 'theirs': return theirsCommand(t, a || {});
    case 'comment-undo': return commentUndo(String(a.id), !!a.force);
    case 'comment-show': { const x = conns.task(String(a.task)); return x ? commentShow(x, String(a.id)) : null; }
    case 'comment-point': { const f = commentOf(a.id); if (f) sendComments(f.B, f.b.key, { point: a.on ? String(a.id) : '' }); if (f && f.b.ask && f.b.key.startsWith('app:')) sendAsks(f.B.id, f.b.key.slice(4), a.on ? f.b.id : ''); return true; }
    case 'design-open': openDesign(String(a)); return true;
    // Show in Finder: a design's folder, or the folder of them all.
    case 'design-reveal': { const p = a && a.item ? designs.full(String(a.item)) : designs.dir; if (fs.existsSync(p)) openOwn(p); return true; }
    // A link to an artboard in an agent's words, [name](design:<design>/<artboard>): in its workspace.
    case 'design-link': {
      const x = conns.task(String((a && a.task) || ''));
      if (!x) return false;
      if (x.there) { const l = theirsLink(x, a.to), r = await theirsOpen(x, l.k, l.board); if (r.tab) beside(tabs.get(r.tab), x.id); return true; }
      const { ws, d, b, board } = linkedDesign(x, a.to);
      openDesign(d.item, { task: x.id, ws, go: b ? b.id : '' });
      if (board && !b) throw new Error('That artboard isn’t in the design any more.');
      return true;
    }
    // Video's pages. A video's are its own workspace's, whichever is shown.
    case 'videos-list': { const S = bundle(wsNow()).videos; return { list: S.list(), dir: S.dir, ws: wsNow(), conn: videosConn() }; }
    case 'video-cover': return videoMain().cover(wsNow(), String(a));
    case 'video-get': { const ws = pageWs(t) || wsNow(), v = await videoMain().view(ws, String((a && a.item) || a || ''), a && a.v ? Number(a.v) : 0); if (v && t && videoGo.has(t.id)) { v.go = videoGo.get(t.id); videoGo.delete(t.id); } return v; }
    case 'video-open': openVideo(String(a)); return true;
    case 'video-reveal': {
      const S = bundle(pageWs(t) || wsNow()).videos;
      if (a && a.saved) { if (videoSavedNow() && fs.existsSync(videoSavedNow())) shell.showItemInFolder(videoSavedNow()); return true; } // the file last exported
      const p = a && a.item ? S.full(String(a.item)) : S.dir;
      if (fs.existsSync(p)) openOwn(p);
      return true;
    }
    // as: mp4, or srt (what's said, as captions). Where to: the user says.
    case 'video-export': {
      const ws = pageWs(t) || wsNow(), S = bundle(ws).videos, item = String(a.item), srt = a.as === 'srt', v = Number(a.v) || 0, x = srt ? await (v ? S.old(item, v) : S.get(item)) : null, text = x && x.P ? S.srt(x.P, x.said) : '';
      if (srt && !text) return { error: 'Nothing is said in it.' };
      const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), `${safeName(S.meta(item).title, 'Video')}.${srt ? 'srt' : 'mp4'}`) });
      if (r.canceled || !r.filePath) return null;
      try { if (srt) fs.writeFileSync(r.filePath, text); else await videoMain().make(ws, item, r.filePath, { shown: true, v }); } catch (e) { return { error: e.message, stopped: e.message === 'stopped' }; }
      setVideoSaved(r.filePath);
      return { saved: r.filePath };
    }
    case 'video-export-stop': return videoMain().stop(pageWs(t) || wsNow(), String(a.item));
    case 'video-restore': return bundle(pageWs(t) || wsNow()).videos.restore(String(a.item), Number(a.v), me()).then((r) => r.version);
    // Dashboards' pages.
    case 'dashboards-list': return { list: dashboards.list(), dir: dashboards.dir, conn: dashboardsConn() };
    case 'dash-get': return dashView(String(a || ''));
    case 'dash-open': openDashboard(String(a)); return true;
    case 'dash-reveal': { const p = a && a.item ? dashboards.full(String(a.item)) : dashboards.dir; if (fs.existsSync(p)) openOwn(p); return true; }
    case 'dash-ask': return dashAsk(t, String(a.item), a.text);
    case 'dash-keep': {
      const item = String(a.item), id = String(a.id);
      if (!dashboards.keep(item, id, me())) return false;
      const t = dashboards.tileOf(item, id);
      if (t) dashRefresh(bundle(wsNow()), item, t).catch(() => {});
      return true;
    }
    case 'dash-discard': {
      const item = String(a.item), id = String(a.id), x = dashboards.tileOf(item, id);
      if (x && x.state === 'making' && !tileStop(bundle(wsNow()), item, id)) oldStop(x.task);
      const back = dashboards.discard(item, id, me());
      if (back) dashRefresh(bundle(wsNow()), item, back).catch(() => {});
      return true;
    }
    case 'dash-tile-set': {
      const o = {};
      for (const k of ['title', 'every', 'paused', 'range', 'w', 'h', 'to']) if (a[k] !== undefined) o[k] = a[k];
      if (o.every !== undefined) o.every = Number(o.every) || 900;
      dashboards.setTile(String(a.item), String(a.id), o, me());
      if (o.range !== undefined || o.paused === false) dashTick();
      return true;
    }
    case 'dash-refresh': {
      const item = String(a.item), m = dashboards.meta(item), B = bundle(wsNow());
      const list = m.tiles.filter((t) => t.src && t.state !== 'making' && t.state !== 'failed' && (a.id ? t.id === a.id : dashboards.trusted(item, t)));
      await Promise.all(list.map((t) => dashRefresh(B, item, t).catch(() => {})));
      return true;
    }
    case 'dash-stop': {
      if (tileStop(bundle(wsNow()), String(a.item), String(a.id))) return true;
      const x = dashboards.tileOf(String(a.item), String(a.id));
      return !!x && oldStop(x.state === 'making' ? x.task : x.change && x.change.state === 'working' ? x.change.task : '');
    }
    case 'design-task': { const t = conns.task(String(a)); if (t) openTask(t.id); return !!t; }
    // A design out as pictures, a PDF, SVG or HTML. One file (a PDF, or one artboard) to save; several
    // artboards as pictures, SVG or HTML go in a folder, a file each.
    case 'design-export': {
      const item = String(a.item || '');
      return designs.exists(item) ? designOut(designs, item, a) : null;
    }
    // Calendar's page.
    case 'cal-state': return calState(a || {}, bundle(pageWs(t) || wsNow()));
    case 'cal-at': { const x = t && calGo.get(t.id); if (t) calGo.delete(t.id); return x ? calDay(x, pageWs(t)) : null; } // where to open
    case 'cal-show': calendar.setCal(String(a.id), { hidden: !a.on }); return true;
    case 'cal-task': openTask(String(a)); return true;
    // Hooks: an agent's, beside its conversation; who listens to a connection, on its page.
    case 'hooks-list': return hooksOf(String(a));
    // What an agent may use, beside its conversation.
    case 'access-get': return accessView(String(a));
    case 'access-set': return accessSet(String(a.id), String(a.what), String(a.key || ''), a.to);
    case 'access-menu': return accessMenu(t, a || {});
    case 'hook-set': hookSet(String(a.id), !!a.on); return true;
    case 'conn-hooks': return connHooks(String(a));
    // The Design page (look.html): the tokens, a change waiting, the history.
    case 'look-show': { const b = bundle(wsNow()).comments.open().filter((x) => x.key === 'look:').pop(); return Object.assign(design.show(designDir()), { ask: b ? { task: b.to, at: b.at } : null, defaults: design.defaults(), icons: Object.fromEntries(['calendar', 'files', 'sheets', 'notes', 'designs', 'dashboards', 'cards'].map((id) => [id, appIconUri(id)])) }); }
    case 'look-open': showDesignPage(); return true;
    case 'look-apply': return design.applyProposal(designDir());
    case 'look-discard': design.dropProposal(designDir()); designChanged(); return true;
    case 'look-undo': return design.undo(designDir(), String(a));
    case 'look-reset': return design.reset(designDir());
    case 'look-set': return design.apply(designDir(), a.changes, String(a.title || 'A change'));
    case 'look-task-open': openPage(`browser://task/?id=${encodeURIComponent(String(a))}`); return true;
    case 'look-ask': {
      // Ask for a change in words: a message to Assistant, which writes it with pyl look try.
      const text = String(a || '').trim().slice(0, 500);
      if (!text) return null;
      const P = ownPage(t, 'look'), to = askTo(P);
      if (!to) { send('agent-window', { ws: P.B.id }); return null; } // no agent here yet: make one, and the words are still there
      askSend(P, to, { text });
      return to.id;
    }
    case 'note-export': {
      const rel = String(a.rel), as = String(a.as);
      if (as === 'copy') { clipboard.writeText(notes.read(rel)); return { copied: true }; }
      const n = notes.get(rel);
      return noteOut(n.title, rel, as);
    }
    // Opened beside the task (a tab in its right panel), exported, or shown in Finder.
    case 'task-file': {
      { const x = !a.sheet && !a.f && !a.note && conns.task(String(a.id || '')); if (x && x.there && visits && !taskFilePath(a.id, a.name)) await visits.shown(x, String(a.name)); }
      const p = a.note ? NP.fileIn(notesOf(a.ws), String(a.note), String(a.l)) : a.sheet ? sheetPath(a.sheet) : a.f ? filesPath(a.f) : taskFilePath(a.id, a.name);
      if (p && sheets && sheets.open.has(p)) await sheets.flush(p);
      if (!p) throw new Error('That file isn’t there any more.');
      if (a.act === 'reveal') { shell.showItemInFolder(p); return true; }
      // A picture it made, shown in the conversation: small for the grid, large when clicked.
      if (a.act === 'sound') return IS_SOUND.test(p) ? soundOf(p, a.id, a.name) : null;
      if (a.act === 'hear') return IS_SOUND.test(p) ? rawUrl(a.id, a.name, p) : ''; // (at once: the shape of a long one takes a while)
      if (a.act === 'thumb' || a.act === 'full') return IMG_EXT.test(p) ? attachThumb(p, a.act === 'full' ? 2400 : 640) : '';
      // A picture as PNG, JPEG, HEIC, TIFF or PDF (converted); anything else as it is.
      if (a.act === 'export') {
        const ext = path.extname(p).slice(1).toLowerCase(), as = String(a.as || '');
        const base = safeName(path.basename(p, path.extname(p)), 'File');
        if (as === 'copy' || !as) return saveTo(base, ext, (out) => fs.copyFileSync(p, out));
        const fmt = { png: 'png', jpg: 'jpeg', heic: 'heic', tiff: 'tiff', pdf: 'pdf' }[as];
        if (!fmt) throw new Error('Export as PNG, JPEG, HEIC, TIFF or PDF.');
        return saveTo(base, as, (out) => (ext === as || (ext === 'jpeg' && as === 'jpg') ? fs.copyFileSync(p, out) : saved(out, (to) => runFile(...CONVERT.picture(p, to, { kind: fmt })))));
      }
      return { tab: (await fileView(a.id, fileUrl(a.id, a.name))).id };
    }
    case 'task-run-cmd': {
      const task = conns.task(String(a.id || ''));
      const cmd = String(a.cmd || '').trim();
      if (!task || !cmd) return false;
      return runInTaskTerm(task, cmd, Number.isFinite(a.said) ? a.said : undefined);
    }
    case 'task-pane-close': {
      const task = conns.task(String(a.task || ''));
      const x = tabs.get(String(a.tab || ''));
      if (!task || !a.key) return false;
      if (!String(a.key).startsWith('tab:')) { task.closedPanes = Object.assign({}, task.closedPanes, { [a.key]: Date.now() }); conns.saveTasks(); }
      if (x && !a.key.startsWith('conn:') && (x.taskOf === task.id || x.paneOf || kindOf(x) === 'file')) tabs.close(x.id);
      sendPages('tasks', null);
      return true;
    }
    // The file viewer's own facts: what the file is, and where to load it from.
    case 'file-info': {
      if (param(t, 'note')) return NP.info(notesOf(param(t, 'ws')), param(t, 'note'), param(t, 'l'), param(t, 'ws') || wsNow(), FILE_KEY);
      if (param(t, 'sheet')) {
        const p = sheetPath(param(t, 'sheet'));
        if (!p) return null;
        const st = fs.statSync(p), name = NP.bare(p);
        return { name, size: st.size, at: st.mtimeMs, ext: path.extname(name).slice(1).toLowerCase(), path: p };
      }
      if (param(t, 'f')) {
        const rel = param(t, 'f'), pj = param(t, 'pj'), p = pj ? projectFile(pj, rel) : filesPath(rel);
        if (!p) return null;
        const st = fs.statSync(p), name = path.basename(p);
        return { name, size: st.size, at: st.mtimeMs, ext: path.extname(name).slice(1).toLowerCase(), loc: param(t, 'loc'), path: p,
          raw: `browser://file/raw/${encodeURIComponent(name)}?f=${encodeURIComponent(rel)}&${pj ? `pj=${pj}` : `ws=${encodeURIComponent(pageWs(t) || wsNow())}`}&k=${FILE_KEY}&v=${Math.round(st.mtimeMs)}` };
      }
      const id = param(t, 'task'), name = param(t, 'name'), p = taskFilePath(id, name);
      if (!p) return null;
      const st = fs.statSync(p);
      return { name: path.basename(p), size: st.size, at: st.mtimeMs, ext: path.extname(name).slice(1).toLowerCase(), path: p,
        raw: rawUrl(id, name, p) };
    }
    // Done, or not now, on what its agent asked them to do on a page.
    case 'task-guide': return PAGES_SEEN.back(String(a.id), { q: a.q, not: a.choice !== 'said' });
    // A click on the card of something to do on a page (needs.js, turnRow): that page beside the conversation it's clicked in
    // (beside; from Needs you: its agent's), or what the card's line says (Show Chrome).
    case 'card-page': {
      const own = conns.task(String(a.id)), c = own && cardsWait(own).find((x) => x.q === a.q), at = conns.task(String(a.beside || '')) || own;
      if (!c) return null;
      if (c.link) { const w = signWaits.one(own.id, a.q); if (w) answer(w.id, c.link.id); return null; }
      if (!a.beside) { openTask(own.id); cardFront(own.id, String(a.q)); }
      const x = c.tab && SCR.here.tabs.get(c.tab);
      if (!x || !c.conn || x.conn !== c.conn) return c.conn ? showUse(at, c.conn) : null;
      // (Beside the one that asked for a setup it is while that waits; the page stays the setup's.)
      if (!setupAsks.askersOf(own).some((y) => y.id === at.id)) { paneMine(at, 'conn:' + c.conn, x); showTab(x, at.id); }
      return { tab: x.id };
    }
    case 'task-signin': {
      const w = signWaits.one(String(a.id), a.q);
      if (w && w.card.buttons.concat(w.card.link || []).some((b) => b.id === a.choice)) answer(w.id, a.choice);
      return true;
    }
    // A message being written in its reply box (or no longer): Update Pylon's countdown waits for it.
    case 'ask-writing': {
      const q = asks.one(String(a.id), a.q);
      if (!q) return true;
      const w = writings.get(q) || { float: false, on: new Map() };
      writings.set(q, w);
      if (a.float) w.float = !!a.on; else if (a.on && t && t.wc) w.on.set(t.wc, t.wc.getURL()); else if (t) w.on.delete(t.wc);
      return true;
    }
    case 'task-doing': { const task = conns.task(String(a.id)); return task ? PH.doingOf(Object.assign({}, task, { left: leftOf(task.id), leftOut: (x) => leftOut(task.id, x) }), String(a.one || '')) : null; }
    case 'task-show': { const task = conns.task(String(a.id)); return task ? showUse(task, String(a.use || '')) : null; }
    case 'task-answer': return answerTask(a);
    // What waits, and what came of those answered a moment ago (their cards say so before they go).
    case 'needs-list': return { list: needsAll(), icons: { design: look(designsConn()), note: look(notesConn()), sheet: look(sheetsConn()) }, past: needsPastNow() ? needsPastNow().newest() : '', said: Object.fromEntries(conns.tasks.flatMap((x) => (x.closed || []).filter((c) => Date.now() - c.at < 5000).map((c) => [`${x.id} ${c.id}`, c.said]))) };
    // What came of those before, newest first. a: { before: the id of the last one it has, n }.
    case 'needs-past': return pastList((a || {}).before, (a || {}).n);
    case 'needs-past-open': return pastOpen(String(a));
    case 'agents-ready': {
      // Just how new agents start, at once: finding the agents can take seconds when Pylon opens.
      if (a && a.quick) return { quick: true, agent: settings.get('agent') };
      const [c, x, g] = await Promise.all([findClaude(), findCodex(), findAgy()]);
      return { agent: settings.get('agent'), models: settings.get('models'), efforts: settings.get('efforts'), claude: c.ok, codex: x.ok, antigravity: g.ok, options: await agentOptions(c, x) };
    }
    // Terminals
    case 'term-start': {
      // A task's own terminal: started by its page, at the page's size.
      if (String(a.id).startsWith('local:')) {
        const task = conns.task(String(a.id).slice(6));
        if (!task) throw new Error('No such task');
        const have = terms.get(a.id);
        if (a.connect && !(have && have.proc)) localTermStart(task.id, a.cols, a.rows);
        const tm = terms.get(a.id) || {};
        return { local: true, cwd: pylon.taskDir(task.id).replace(os.homedir(), '~'), running: !!tm.proc, busy: !!tm.pending, buf: tm.buf || '' };
      }
      const c = conns.get(a.id);
      if (!c) throw new Error('No such connection');
      const open = await pylon.sessionOpen(c);
      const tm = terms.get(c.id);
      if (!open && !(tm && tm.proc) && a.connect) termStart(c, a.cols, a.rows);
      if (open) conns.setState(c.id, { state: 'ok', note: 'Session open' });
      return { conn: Object.assign({}, c, look(c)), open, running: !!(terms.get(c.id) && terms.get(c.id).proc), buf: (terms.get(c.id) || {}).buf || '', target: pylon.target(c) };
    }
    case 'term-resize': { const tm = terms.get(String(a.id)); if (tm && String(a.id).startsWith('local:')) localTermSize(tm, a.cols, a.rows); return true; }
    case 'term-input': { const tm = terms.get(a.id); if (tm && tm.proc) tm.write(a.data); return true; }
    case 'term-close': {
      if (String(a).startsWith('local:')) { const tm = terms.get(String(a)); if (tm && tm.proc) tm.proc.kill(HANG); return true; }
      const c = conns.get(String(a));
      await endSsh(c);
      conns.setState(c.id, { state: '', note: 'Signed out' });
      pushState();
      return true;
    }
    // Settings
    case 'settings-get': return { server: FAR.on, settings: settings.all, kinds: KINDS };
    case 'settings-set': { if (['pylonProject', 'sharedWs', 'email', 'emailWas', 'emailHad', 'emailConn', 'emailHalf', 'emailKept', 'emailShut', 'emailOwn', 'emailThen', 'signUps'].includes(String(a.key).split('.')[0])) throw new Error('Not from a page.'); const r = settings.set(a.key, a.value); if (a.key === 'emailMail') { mailNow().mail(); pushState(); } if (a.key === 'agent') checkSetup(); if (a.key === 'keepAwake' && devices) devices.awake(); return r; }
    case 'status': { const st = await agentStatus(); return (usedThere() || {}).agent ? FAR.veil(st) : st; }
    // How much of each AI's plan is used (aiusage-main.js): what's known now; the event ai-usage has what's new.
    case 'ai-usage': return usageAsk();
    // Opens at login: as macOS has it. (Turned off in System Settings, only there it's turned on again: that opens.)
    case 'login-item': {
      if (!SHUT.on) return null;
      if (typeof a.on !== 'boolean') return SHUT.atLogin();
      const s = SHUT.setLogin(a.on);
      if (a.on && s.off) shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension').catch(() => {});
      return s;
    }
    // Connect: one button for an AI that isn't on this Mac yet. Installs it (setup.js, no password
    // needed), then opens its sign-in, unless it's signed in already.
    case 'ai-connect': {
      const id = String(a), r = await installed(id);
      if (!r.ok || r.installing) return r;
      if (testAuthNow()) delete testAuthNow()[id];
      const st = await agentStatus();
      sendPages('status', st); checkSetup();
      if (st[id].auth.signedIn) return { ok: true, signedIn: true };
      return signIns[id].start();
    }
    case 'login-code': if (signIns[a.id]) signIns[a.id].code(a.code); return true;
    case 'login-cancel': if (signIns[a]) signIns[a].cancel(); return true;
    case 'login-tab': { const at = signInTabs[a]; if (at && at.url) { const { type } = signIns[a].now() || {}; if (type) clipboard.writeText(type); shell.openExternal(at.url).catch(() => {}); } return true; }
    case 'token-new': {
      conf.token = crypto.randomBytes(24).toString('hex');
      writeJson('connect.json', conf);
      mcp.setTokens({ [conf.token]: 'terminal' });
      return agentStatus();
    }
    case 'cli-info': return cliInfo();
    case 'cli-install': { const r = await cliInstall(!!(a && a.replace)); return r; }
    case 'memos': return conns.list().map((c) => { const m = conns.memoParts(c.id); return Object.assign({ id: c.id, name: c.name, kind: c.kind, before: m.before.length, functions: m.functions.length, pitfalls: m.pitfalls.length }, look(c)); });
    case 'open-conn': showSource(String(a)); return true;
    // Back, from a note, a sheet, a design or a dashboard: its app's list (open-conn gives the app's last tab: this one).
    case 'open-list': {
      const app = String(a), c = conns.list().find((x) => x.kind === 'app' && x.app === app), l = tabs.all().find((x) => !x.wc.isDestroyed() && kindOf(x) === app && !pageWs(x));
      if (l) tabs.select(l.id); else if (c) openConn(c.id);
      return true;
    }
    // (With q: come for that card; front: for its newest; step: for that place in it.)
    case 'open-task': openTask(String(a && a.id || a)); if (a && (a.q || a.front)) cardFront(String(a.id), String(a.q || '')); else if (a && a.step >= 0) placeAt(String(a.id), Math.floor(a.step)); return true;
    case 'vault-list': {
      if (!vault.available()) return { available: false, items: [] };
      return { available: true, items: vault.forUser(), never: settings.get('vaultNever') };
    }
    case 'vault-add': { vault.add(a.kind, a.fields, { site: a.site, title: a.title }); sendPages('vault', vault.forUser()); sendPages('cards', null); return vault.forUser(); }
    case 'vault-update': { vault.update(a.id, a.patch || {}); sendPages('vault', vault.forUser()); sendPages('cards', null); return vault.forUser(); }
    case 'vault-remove': { vault.remove(a); cards.removed(String(a)); sendPages('vault', vault.forUser()); sendPages('cards', null); return vault.forUser(); }
    case 'vault-reveal': {
      const item = vault.get(a);
      if (!(await confirmOwner(`show “${item.title}” from your vault`))) return null;
      return item.fields;
    }
    case 'vault-copy': {
      const item = vault.get(a.id);
      if (KINDS[item.kind].fields.find((f) => f[0] === a.field && f[2]) && !(await confirmOwner(`copy a saved secret from “${item.title}”`))) return false;
      const v = String(item.fields[a.field] || '');
      clipboard.writeText(v);
      setTimeout(async () => { if ((await clipboard.readText()) === v) clipboard.clear(); }, 60 * 1000); // readText is a promise in this Electron
      return true;
    }
    case 'privacy-info': { let cache = 0; for (const p of allStores()) cache += await session.fromPartition(p).getCacheSize(); return { shots: dirSize(file('screenshots')), cache }; }
    case 'clear': return clearData(String(a));
    case 'update-now': return updater ? updater.updateNow(!!(a && a.restart)) : { ok: false, message: 'Updates aren’t on.' };
    case 'setup-list': return arg ? setup.refresh() : setup.list();
    case 'setup-install': return a && a.runs ? setup.install(String(a.id), String(a.runs)) : setup.install(String(a)); // (runs: the command the user read on its row)
    case 'setup-install-all': return setup.installAll();
    case 'setup-remove': return setup.remove(String(a));
    case 'setup-add': { const name = String(arg || '').trim(); return setup.add({ cmd: name, name, install: `brew install ${name}`, by: 'You' }); }
    case 'about': return { update: updater ? updater.state() : null, version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, data: app.getPath('userData'), mcp: VERSION };
    case 'reveal-data': shell.openPath(app.getPath('userData')); return true;
    default: return null;
  }
}

module.exports = { take,
  pageCommand };
