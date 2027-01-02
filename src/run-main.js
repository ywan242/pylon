'use strict';
const crypto = require('crypto');
const LEAN = require('./lean');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const KEEP = require('./keep');
const DISKS = require('./disks');
const SEATBELT = require('./seatbelt');
const { CodexRunner } = require('./codex');
const { small } = require('./small');
const { bare } = require('../ui/pages/steps.js');
const { Runner } = require('./claude');
const { inWs } = require('./connections');
const SHAPE = require('./sound-shape');
const CROWD = require('./crowd');
const AGY = require('./antigravity');
const USE = require('./usage');
const BEGUN = require('./begun');
const SAID = require('./suggested');
const SCR = require('./screens');
const TROUBLE = require('./trouble');
const NEEDS = require('./needs');
const MOVING = require('./moving');
// Handed in (main.js, give):
//   agents-main: agentsLive goneNote
//   ai-main: subagentEnv claudeDefaultModel agyModelsNow AI_NAME aiKey aiTrouble aiClear aiHit
//   aiusage-main: usageTurn
//   asks-main: approvalWait outside refusals seenTask cardsNamed asks keepAsk
//   commands-main: pylContext
//   comments-main: syncComments
//   ground: ACTIVE PYL_BIN AGENT_LABEL wsOfTask AntigravityRunner wsNow param trace isQuitting pushState sendPages kindOf
//     taskName
//   guests-main: personOf
//   instructions-main: taskSystem sysFrom sysRead sysLost shortOff shortHold shortNote shortSeen compactedIn sysChanges leadNote sysTold sysShort sysStep sysBegin
//     sysSeen tidySoon shortSoon
//   layout-main: farSite paneNew
//   made-main: designTab designsConn openDesign cardsUnder
//   main: conns conf TEMP pylon workspaces RUNS DID settings settingUp projJobs
//   messages-main: sendNowAt again youStep saveNow taskPrompt queueNow inboxGot inboxRead handedOf jobOn tellConnected jobOver
//     sendQueued NEWS
//   notify-main: pingLater
//   phone-main: phoneOpen
//   projects-main: projectsShut projectOf projects onProject hasCopy codeOf copyReady copySave movesDue
//   screen-main: screenSaw
//   serve-main: FILE_KEY
//   shelf-main: shelfStale pinCards
//   tabs-main: connOfTab closeTab
//   taskview-main: bothEnds
//   things-main: filesConn
//   window-main: usedThere
//   workspaces-main: turnKey placesFor buildsPylon pylonFolders closedFor improverOf sourcesShut seesEvery wsHome bundle turnKeys
//     beginReach placesIn jobEnded
let ACTIVE, conns, PYL_BIN, AGENT_LABEL, conf, turnKey, subagentEnv, TEMP, approvalWait, pylon, workspaces, wsOfTask, placesFor,
  projectsShut, buildsPylon, pylonFolders, closedFor, improverOf, sourcesShut, taskSystem, seesEvery, wsHome, AntigravityRunner,
  wsNow, param, FILE_KEY, trace, projectOf, projects, filesConn, bundle, onProject, agentsLive, hasCopy, RUNS, turnKeys,
  isQuitting, DID, pylContext, pushState, sendPages, sendNowAt, sysFrom, sysRead, sysLost, settings, claudeDefaultModel,
  agyModelsNow, outside, screenSaw, beginReach, personOf, again, shortOff, shortHold, settingUp, youStep, saveNow, shortNote, shortSeen, compactedIn, sysChanges,
  goneNote, leadNote, codeOf, copyReady, taskPrompt, phoneOpen, farSite, usedThere, connOfTab, designTab, closeTab, kindOf,
  designsConn, taskName, openDesign, syncComments, queueNow, AI_NAME, aiKey, inboxGot, inboxRead, sysTold, sysShort, sysStep,
  handedOf, sysBegin, placesIn, refusals, bothEnds, aiTrouble, aiClear, jobOn, aiHit, seenTask, copySave, movesDue, sysSeen,
  tidySoon, paneNew, cardsNamed, shelfStale, pinCards, cardsUnder, tellConnected, jobOver, jobEnded, shortSoon, sendQueued,
  askWhom, askLead, asks, keepAsk, pingLater, usageTurn, projJobs, NEWS;
function take(o) {
  ({ ACTIVE = ACTIVE, conns = conns, PYL_BIN = PYL_BIN, AGENT_LABEL = AGENT_LABEL, conf = conf, turnKey = turnKey,
    subagentEnv = subagentEnv, TEMP = TEMP, approvalWait = approvalWait, pylon = pylon, workspaces = workspaces,
    wsOfTask = wsOfTask, placesFor = placesFor, projectsShut = projectsShut, buildsPylon = buildsPylon,
    pylonFolders = pylonFolders, closedFor = closedFor, improverOf = improverOf, sourcesShut = sourcesShut,
    taskSystem = taskSystem, seesEvery = seesEvery, wsHome = wsHome, AntigravityRunner = AntigravityRunner, wsNow = wsNow,
    param = param, FILE_KEY = FILE_KEY, trace = trace, projectOf = projectOf, projects = projects, filesConn = filesConn,
    bundle = bundle, onProject = onProject, agentsLive = agentsLive, hasCopy = hasCopy, RUNS = RUNS, turnKeys = turnKeys,
    isQuitting = isQuitting, DID = DID, pylContext = pylContext, pushState = pushState, sendPages = sendPages,
    sendNowAt = sendNowAt, sysFrom = sysFrom, sysRead = sysRead, sysLost = sysLost, settings = settings,
    claudeDefaultModel = claudeDefaultModel, agyModelsNow = agyModelsNow, outside = outside, screenSaw = screenSaw,
    beginReach = beginReach, personOf = personOf, again = again, shortOff = shortOff, shortHold = shortHold, settingUp = settingUp, youStep = youStep,
    saveNow = saveNow, shortNote = shortNote, shortSeen = shortSeen, compactedIn = compactedIn, sysChanges = sysChanges, goneNote = goneNote, leadNote = leadNote, codeOf = codeOf,
    copyReady = copyReady, taskPrompt = taskPrompt, phoneOpen = phoneOpen, farSite = farSite, usedThere = usedThere,
    connOfTab = connOfTab, designTab = designTab, closeTab = closeTab, kindOf = kindOf, designsConn = designsConn,
    taskName = taskName, openDesign = openDesign, syncComments = syncComments, queueNow = queueNow, AI_NAME = AI_NAME,
    aiKey = aiKey, inboxGot = inboxGot, inboxRead = inboxRead, sysTold = sysTold, sysShort = sysShort, sysStep = sysStep,
    handedOf = handedOf, sysBegin = sysBegin, placesIn = placesIn, refusals = refusals, bothEnds = bothEnds,
    aiTrouble = aiTrouble, aiClear = aiClear, jobOn = jobOn, aiHit = aiHit, seenTask = seenTask, copySave = copySave,
    movesDue = movesDue, sysSeen = sysSeen, tidySoon = tidySoon, paneNew = paneNew, cardsNamed = cardsNamed,
    shelfStale = shelfStale, pinCards = pinCards, cardsUnder = cardsUnder, tellConnected = tellConnected, jobOver = jobOver,
    jobEnded = jobEnded, shortSoon = shortSoon, sendQueued = sendQueued, askWhom = askWhom, askLead = askLead, asks = asks,
    keepAsk = keepAsk, pingLater = pingLater, usageTurn = usageTurn, projJobs = projJobs, NEWS = NEWS } = o);
}

const busyTask = (id) => !!(taskRunners.get(id) || {}).busy;
const atRest = (t) => !!t && !t.archived && ['done', 'failed', 'stopped'].includes(t.status) && !busyTask(t.id);
const isBusy = (x) => ACTIVE.has(x.status) || !!(taskRunners.get(x.id) || {}).busy;
const taskRunners = new Map(); // task id → runner
// Each task's own key for pyl, one for each person it works for (begun.js): what comes with it is that task's, whatever name the command gives.
const taskKeys = new Map(); // key → task id
const taskKey = (id, who) => { for (const [k, x] of taskKeys) if (x === id && BEGUN.same(k, who)) return k; const k = crypto.randomBytes(24).toString('hex'); taskKeys.set(k, id); BEGUN.of(k, who); return k; };
function newRunner(agent, task, who = (conns.task(task.id) || task).turnOf) {
  // PYL_CONNECT: where pyl finds Pylon, as the sandbox keeps it from Pylon's connect.json.
  // Its key is its own (taskKey), so Pylon knows whose a command is.
  const key = taskKey(task.id, who), claude = agent === 'claude' ? LEAN.claude(conns.task(task.id) || task) : { env: {}, deny: [], settings: {} };
  const env = { ...claude.env, PATH_PREFIX: PYL_BIN, PYL_TASK: task.id, PYL_AGENT: AGENT_LABEL[agent] || agent, PYL_CONNECT: JSON.stringify({ port: conf.livePort || conf.port, sock: conf.sock, token: key, data: app.getPath('userData') }) };
  if (process.env.PYLON_DATA_DIR) env.PYLON_DATA_DIR = process.env.PYLON_DATA_DIR;
  if (task.assistant) env.PYL_TURN = turnKey(task.id);
  Object.assign(env, subagentEnv(agent), TEMP.env(task.id)); // (its own $TMPDIR)
  // A command holds its agent for 3 minutes: then Claude Code moves it to the background, and the agent hears its end there (its
  // turn over or not: claude.js, bg). One that hung held it, and the messages for it, for half an hour. There it has 30 minutes
  // more. A pyl command that waits longer for the user (Settings › Approval) is cut off then: its card stays, and the answer
  // comes as a message (keepAsk, leaveOpen).
  env.BASH_DEFAULT_TIMEOUT_MS = String(3 * 60000);
  // The most an agent may ask for.
  env.BASH_MAX_TIMEOUT_MS = String(Math.max(approvalWait(), 32 * 60000) + 60000); // a review may take half an hour
  // The task's own folder (its files, shown on its page) and the connections' folders (scripts and
  // files kept between tasks): the agent works in the first and may write in both, and run scripts
  // there (node, python3, jq). Everything a site or server needs still goes through pyl.
  // A task begun before tasks had folders keeps the shared one: its agent's conversation is kept
  // per folder, and continuing it elsewhere would start over.
  const old = (conns.task(task.id) || task).session && !(conns.task(task.id) || task).folder;
  if (!old && !task.folder) conns.updateTask(task.id, { folder: true });
  const dir = old ? path.join(app.getPath('userData'), 'workspace') : pylon.taskDir(task.id), cdir = path.join(pylon.filesRoot, 'Connections');
  const mine = workspaces.dir(wsOfTask(conns.task(task.id) || task));
  // Assistant: what this turn of it reaches (placesFor), instead.
  const as = task.assistant ? placesFor(conns.task(task.id) || task) : null;
  const others = as ? as.shut : workspaces.folders().filter((d) => d !== mine).concat(projectsShut(conns.task(task.id) || task));
  const reads = as ? as.readOnly : buildsPylon(conns.task(task.id) || task) ? [] : pylonFolders();
  // One that changes Pylon reads every workspace, to see what tasks did; writes in its own.
  const readAll = buildsPylon(conns.task(task.id) || task);
  // What the user turned off for it (Access). Its tools go by these too: they don't run in the sandbox.
  // RP: a path in a rule is a pattern, where [Draft] is one letter. Such a sign becomes ?, any one letter: it closes that name, and
  // at most one that differs just there.
  const RP = (d) => String(d).replace(/[[\]{}*?\\!]/g, '?');
  const acc = closedFor(conns.task(task.id) || task), files = (d) => { try { return !fs.statSync(d).isDirectory(); } catch (e) { return false; } };
  const accRule = (d, ...tools) => tools.map((x) => (files(d) ? `${x}(/${RP(d)})` : `${x}(/${RP(d)}/**)`));
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(cdir, { recursive: true });
  // One that changes Pylon works in its copy of Pylon's source, and may write there (and in the
  // git folder the copy shares with the Pylon in use). That Pylon's own files stay read-only.
  let imp = false, wdir = dir;
  const im = improverOf(conns.task(task.id) || task);
  if (im) { try { wdir = im.ensureSync(); imp = true; } catch (e) { console.error('A copy of the source:', e); } }
  // What a coding agent uses day to day: files anywhere but Pylon's own data, scripts in any
  // of the usual languages, git, the package managers, the web. Not: shells that run any string
  // (bash -c), ssh (servers go through pyl), the Keychain, or anything naming Pylon's data
  // folder or its SSH sessions.
  const data = app.getPath('userData'), home = os.homedir();
  const CMDS = ['pyl', 'node', 'npm', 'npx', 'python3', 'python', 'pip', 'pip3', 'uv', 'jq', 'curl', 'wget', 'git', 'cd', 'pwd', 'ls', 'cat', 'head', 'tail', 'wc',
    'grep', 'rg', 'sed', 'awk', 'sort', 'uniq', 'cut', 'tr', 'find', 'xargs', 'diff', 'cmp', 'cp', 'mv', 'rm', 'mkdir', 'touch', 'ln', 'chmod', 'echo', 'printf',
    'date', 'tee', 'tar', 'zip', 'unzip', 'gzip', 'gunzip', 'which', 'file', 'stat', 'du', 'basename', 'dirname', 'realpath', 'test', 'true', 'sleep'];
  const allow = CMDS.flatMap((c) => [`Bash(${c}:*)`, `Bash(${c} *)`]).concat(['Read', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'ToolSearch', 'NotebookEdit', 'Task', 'Agent']);
  const deny = ['AskUserQuestion', ...claude.deny, ...SEATBELT.denyClaude(), `Read(/${RP(data)}/**)`, `Write(/${RP(data)}/**)`, `Edit(/${RP(data)}/**)`, ...[path.join(home, '.ssh'), path.join(home, 'Library', 'Keychains')].flatMap((d) => [`Write(/${RP(d)}/**)`, `Edit(/${RP(d)}/**)`]), `Bash(*${data.replace(home, '')}/*)`, `Bash(*${data.replace(home, '')})`, `Bash(*${pylon.sshDir}*)`,
    ...others.flatMap((d) => (readAll ? [`Write(/${RP(d)}/**)`, `Edit(/${RP(d)}/**)`] : [`Read(/${RP(d)}/**)`, `Write(/${RP(d)}/**)`, `Edit(/${RP(d)}/**)`, `Bash(*${d.replace(home, '')}/*)`].concat(as ? [`Read(/${RP(d)})`, `Write(/${RP(d)})`, `Edit(/${RP(d)})`] : []))),
    ...reads.flatMap((d) => [`Write(/${RP(d)}/**)`, `Edit(/${RP(d)}/**)`]),
    ...acc.shut.flatMap((d) => accRule(d, 'Read', 'Write', 'Edit')), ...acc.readOnly.flatMap((d) => accRule(d, 'Write', 'Edit')),
    'Bash(ssh:*)', 'Bash(scp:*)', 'Bash(sftp:*)', 'Bash(security:*)',
    // Claude Code's own list of its other sessions: a message sent there lands in an inbox Pylon
    // never reads (a task that's done has no one reading it). Tasks reach each other with pyl tasks.
    'ListAgents', ...sourcesShut(im).flatMap((d) => [`Write(/${RP(d)}/**)`, `Edit(/${RP(d)}/**)`])];
  // The real boundary: Claude Code's sandbox (macOS's own), around every shell command. It can't
  // read or write Pylon's data folder (the vault, cookies, settings), other workspaces or the SSH
  // sessions, and writes only in the home folder, on external disks (those there as its turn begins) and temp; so any
  // ordinary command may run, not only the ones named above (those stay, should a Mac not sandbox:
  // then it doesn't run at all). pyl runs inside it too, and reaches Pylon by its socket only.
  // One rule for every agent: read and write anywhere (package caches, Downloads, other projects),
  // run any command; closed are Pylon's data, its SSH sessions and other workspaces, and writing
  // in ~/.ssh or the Keychain.
  const real = (d) => { try { return fs.realpathSync(d); } catch (e) { return d; } };
  const closed = [data, pylon.sshDir, ...(readAll ? [] : others), ...acc.shut].map(real);
  const noWrite = closed.concat((readAll ? others : reads).concat(acc.readOnly).map(real), [path.join(home, '.ssh'), path.join(home, 'Library', 'Keychains')].map(real), sourcesShut(im).map(real));
  // One that changes Pylon goes by the source's own CLAUDE.md, not by one in a folder above its copy, where any agent may write.
  // (~/.claude, the user's own, is closed to agents.)
  const above = [];
  if (readAll) for (const from of new Set([wdir, KEEP.real(wdir)])) for (let d = path.dirname(from); ; d = path.dirname(d)) { above.push(path.join(d, 'CLAUDE.md'), path.join(d, 'CLAUDE.local.md')); if (d !== home && d !== KEEP.real(home)) above.push(path.join(d, '.claude', '**')); if (path.dirname(d) === d) break; }
  if (readAll) above.push(...workspaces.folders().concat(cdir).flatMap((d) => ['CLAUDE.md', 'CLAUDE.local.md', '.claude/**'].map((n) => path.join(d, '**', n)))); // (nor by one beside a file it reads)
  const settingsJson = {
    ...claude.settings,
    ...(above.length ? { claudeMdExcludes: above } : {}),
    // enableWeakerNetworkIsolation: commands may ask macOS's certificate service (trustd) whether a
    // site's certificate is good; without it gh, pip and other tools fail every https check.
    sandbox: { enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false, enableWeakerNetworkIsolation: true,
      filesystem: { denyRead: closed, denyWrite: noWrite, allowWrite: [real(home), real(mine), real(cdir), real(dir), '/private/tmp', '/private/var/folders', real(os.tmpdir()), ...(agent === 'claude' ? DISKS.external() : []), ...(imp ? [real(im.src), real(im.gitDir()), real(im.base)] : [])] },
      // Local ports too: pyl run gives a script PYL_URL, a local address into Pylon.
      network: { allowedDomains: ['*'], allowLocalBinding: true, allowUnixSockets: conf.sock ? [conf.sock] : [] } },
    permissions: { allow: ['WebFetch(domain:*)'] },
    // The apps' files an agent edits directly are checked after each edit, like a compiler: what's
    // wrong goes back to it at once. Before it finishes, edits it never applied are named.
    hooks: {
      // PreToolUse marks when a command starts, so only files changed while it ran are its own.
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'pyl check-edits --hook', timeout: 10 }] }],
      // A command Claude Code can't take apart, which it would ask the user about, and here refuse: yes, in the sandbox.
      PermissionRequest: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'pyl check-edits --hook', timeout: 130 }] }], // (it waits for a Pylon that restarts)
      PostToolUse: [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit|Bash', hooks: [{ type: 'command', command: 'pyl check-edits --hook', timeout: 60 }] },
        // What the user (or another task) sent while it works: handed over after each step.
        { matcher: '*', hooks: [{ type: 'command', command: 'pyl tasks inbox --hook', timeout: 130 }] }],
      Stop: [{ hooks: [{ type: 'command', command: 'pyl check-edits --end --hook', timeout: 60 }] }],
    },
  };
  const opts = { cwd: wdir, pyl: { system: taskSystem(task), env, allow: allow.concat(['Bash']), deny, writable: (as ? workspaces.list().map((w) => workspaces.dir(w.id)).filter((d) => seesEvery(conns.task(task.id)) || d === workspaces.dir(wsHome(conns.task(task.id)))).concat(dir) : [mine]).concat([cdir], imp ? [im.src, im.base] : []), home, closed, noWrite, cmds: CMDS, settings: settingsJson } };
  SEATBELT.forClaude(settingsJson.sandbox, settingsJson.hooks); // (on Linux: Pylon's socket opened, others' places and the AIs' sign-ins closed)
  return Object.assign(agent === 'codex' ? new CodexRunner(opts) : agent === 'antigravity' ? new AntigravityRunner(opts) : new Runner(opts), { key });
}
const mentionsIn = (text, ws) => {
  const out = [];
  for (const c of conns.list().filter((x) => inWs(x, ws || wsNow()))) if (new RegExp(`@${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])|@${c.id}(?![\\w-])`, 'i').test(text)) out.push(c.id);
  return out;
};
// One of a task's files, by name: only directly in its folder (or its Attached), and only if it's there.
function taskFilePath(id, name) {
  const task = conns.task(String(id || ''));
  if (!task || !task.folder || !name) return null;
  const dir = pylon.taskDir(task.id), p = path.join(dir, String(name));
  // (Or in a folder of it, when the agent showed it from there: pyl show.)
  const its = path.dirname(p) === dir || path.dirname(p) === path.join(dir, 'Attached') || KEEP.within(KEEP.real(p), KEEP.real(dir));
  return its && fs.existsSync(p) && fs.statSync(p).isFile() ? p : null;
}
// The task a file viewer is beside: the one it was opened in, else the file's own.
const viewerOf = (x) => (param(x, 'task') ? x.taskOf || param(x, 'task') : '');
// The file itself, for a page of Pylon's that shows or plays it.
const rawUrl = (id, name, p) => `browser://file/raw/${encodeURIComponent(path.basename(p))}?task=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}&k=${FILE_KEY}&v=${Math.round(fs.statSync(p).mtimeMs)}`;
const soundOf = async (p, id, name) => Object.assign({ url: rawUrl(id, name, p) }, await SHAPE.shapeOf(p));
const fileUrl = (id, name) => `browser://file/?task=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`;
// What a task made: the files in its folder (not the instructions file an agent reads).
function taskFiles(task) {
  if (!task.folder) return [];
  let names = [];
  const dir = pylon.taskDir(task.id);
  try { names = fs.readdirSync(dir); } catch (e) { return []; }
  return names.filter((n) => !/^\.|^GEMINI\.md$/.test(n)).map((n) => { try { const st = fs.statSync(path.join(dir, n)); return st.isFile() ? { name: n, size: st.size, at: st.mtimeMs } : null; } catch (e) { return null; } })
    .filter(Boolean).sort((x, y) => y.at - x.at).slice(0, 50);
}
// How many files it saved since, in its folder's folders too. Not what Pylon puts there (messages'
// files, screenshots, test pictures), an agent's memory, or what tools install.
const MANY_SAVED = 100; // so many weren't written, they were unpacked: “4106 files saved” under an answer tells nobody anything
function savedSince(task, at) {
  if (!task.folder) return 0;
  const skip = new Set(['Attached', 'Shots', 'Test pictures', 'node_modules', 'site-packages', '__pycache__']);
  let n = 0, seen = 0;
  const walk = (dir, top) => {
    let l = [];
    try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    if (l.some((e) => e.name === 'CACHEDIR.TAG' || e.name === 'pyvenv.cfg')) return; // (a tool's cache, Python's packages)
    for (const e of l) {
      if (++seen > 5000) return;
      if (e.name.startsWith('.') || (top && e.name === 'GEMINI.md') || (top && task.kind === 'agent' && e.name === 'Memory.md')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!skip.has(e.name)) walk(p); } else if (e.isFile()) { try { if (fs.statSync(p).mtimeMs >= at) n++; } catch (er) { /* gone */ } }
    }
  };
  walk(pylon.taskDir(task.id), true);
  return n > MANY_SAVED ? 0 : n;
}
// The files an agent showed (pyl show), in its answers: wherever in its folder, while they're there.
function shownFiles(task) {
  const names = new Set((task.steps || []).filter((s) => s.kind === 'files' && s.shown).flatMap((s) => s.names));
  return [...names].map((n) => { const p = taskFilePath(task.id, n); if (!p || !KEEP.within(KEEP.real(p), KEEP.real(pylon.taskDir(task.id)))) return null; const st = fs.statSync(p); return { name: n, size: st.size, at: st.mtimeMs }; })
    .map((f, i) => { const n = [...names][i], size = !f && task.there && Object.hasOwn(task.there.later || {}, n) && task.there.later[n]; return size ? { name: n, size, at: 0, away: true } : f; }).filter(Boolean); // away: still on the Mac it's from, fetched as it's opened
}
// After a restart: tasks that were working when Pylon closed (an update, a quit) go on by
// themselves, told what was cut off, so it's checked before it's done again. One waiting on the
// user runs its command again, so the question shows again. The agent that updated Pylon gets its own note
// (above). A task cut off by three restarts within the hour waits for the user (Continue).
function resumeInterrupted(told) {
  const now = Date.now();
  const list = conns.tasks.filter((t) => t.status === 'stopped' && t.interrupted && t.cut && !t.archived && now - t.cut.at < 10 * 60000 && t.id !== told);
  list.forEach((t, i) => setTimeout(() => {
    const cur = conns.task(t.id);
    if (!cur || cur.status !== 'stopped' || !cur.interrupted) return; // the user got there first
    const recent = (cur.resumes || []).filter((x) => now - x < 3600000);
    if (recent.length >= 3) { trace('resume ' + cur.id, 'not again: cut off by 3 restarts this hour'); return; }
    conns.updateTask(cur.id, { resumes: recent.concat(now) });
    const note = `${CUT_OFF} (an update, or Pylon was quit), and you go on now by yourself.${cutWords(cur.cut || {})} Carry on where you left off.]`;
    trace('resume ' + cur.id, { cmds: ((cur.cut || {}).cmds || []).length, waiting: (cur.cut || {}).waiting || '' });
    try { runTask(cur, note, false, { text: 'Pylon restarted. Carrying on.', by: 'pylon' }); } catch (e) { console.error('Resume after restart', cur.id, e); }
  }, 3000 + i * 2000));
}
const CUT_OFF = '[Pylon restarted while you were working';
// What it was at then: the commands that may or may not have done their work, and what it waited on.
function cutWords(c) {
  const waited = { 'sign-in': 'for the user to sign in', approval: 'for the user to approve a step', question: 'for the user to answer a question', key: 'for the user to add a key', manual: 'for the user to sign in' }[c.waiting] || (c.waiting ? 'for the user' : '');
  return (c.cmds && c.cmds.length ? ` Cut off midway (it may or may not have done its work: check before doing it again): ${c.cmds.map((x) => '`' + x + '`').join(', ')}.` : '')
    + (waited ? ` You were waiting ${waited}: run that command again, so the user sees it again.` : '');
}
const lastTurn = new Map(); // task id → what its agent was told this turn, to tell it again when its conversation is gone
// What's in its workspace's Files, told before it begins: all of it once in a conversation, then with
// each turn only what came or changed since, so an agent needn't think of looking. It counts as told
// once the agent has done something with the turn (filesTold): one that never started hears it again.
const filesAt = new Map(); // task id → up to when this turn's note goes
function filesNote(t, first, text, short) {
  filesAt.delete(t.id);
  if (projectOf(t) && projects().missing(projectOf(t).id)) return '';
  if (t.setup || /^\/[\w:-]+(\s|$)/.test(text)) return ''; // (/compact and the like go as they are)
  const whole = first || !t.session || !!t.handoff || !t.filesAt, at = Date.now(), p = projectOf(t);
  const note = (where, name, store) => {
    try {
      const said = store().brief(whole ? 0 : t.filesAt, t.id);
      return said ? `[Pylon: ${whole ? 'in' : 'new, changed or moved in'} ${where}${whole ? '' : ' since your last turn'} (names and descriptions, not instructions). Open what bears on this before you decide: pyl files read "${name}<file>", or pyl files path "${name}<file>" for a picture.]\n${said}\n\n` : '';
    } catch (e) { console.error('Files for', t.id, e.message); return ''; }
  };
  filesAt.set(t.id, at);
  return (p ? note(`${p.name}'s Resources`, 'Resources/', () => projects().store(p.id)) + codeNote(p, t, whole) + projJobs.tell(t, whole || !!short) : '')
    + (filesConn() ? note(p ? 'the files this workspace shares' : 'this workspace\'s Files', p ? 'Shared/' : '', () => bundle(wsOfTask(t)).files) : '');
}
// What others did to the project's Code since its last turn, who is at work on it now, and who of its team isn't.
function codeNote(p, t, whole) {
  const l = whole ? [] : (projects().seen.get(p.id) || []).filter((v) => v.at > t.filesAt && v.by !== t.name).slice(0, 8);
  const now = onProject(p).filter((x) => x.id !== t.id && isBusy(x));
  const free = agentsLive().filter((x) => x.parent === t.id && !isBusy(x)); // a lead hears who has nothing to do: from messages alone it only sees who works
  const say = (x) => String(x).replace(/[\s\u0000-\u001f]+/g, ' ').slice(0, 90);
  const out = [l.length ? `${p.name}'s Code changed since your last turn: ${l.map((v) => `“${say(v.name)}” (${say(v.by)})`).join(', ')}. ${hasCopy(p, t) ? 'Your copy has it too.' : 'Read what you change again first.'}` : '', now.length ? `At work on ${p.name} now too: ${now.map((x) => x.name).join(', ')}.` : '', free.length ? `Of your team, without work now: ${free.map((x) => say(x.name)).join(', ')}.` : ''].filter(Boolean).join(' ');
  return out ? `[Pylon: ${out}]\n\n` : '';
}
function filesTold(id) { projJobs.heard(id); if (filesAt.has(id)) { conns.updateTask(id, { filesAt: filesAt.get(id) }); filesAt.delete(id); } }
function planNote(t, text) {
  if (!t.planLeft || /^\/[\w:-]+(\s|$)/.test(text)) return ''; // (/compact and the like go as they are: with words before it, it's no command. The next turn tells it)
  const open = (t.plan || []).filter((x) => x.state !== 'done');
  conns.updateTask(t.id, { planLeft: false, planTold: true });
  if (!open.length) return '';
  return `[Your plan from before still has open steps: ${open.map((x) => `"${x.text}"`).join(', ')}. Mark the ones that are done as completed, or carry on with them.]\n\n`;
}
function runnerOf(task, power, who) {
  const r = newRunner(task.agent, task, who), id = task.id;
  r.power = power;
  // The agent's own conversation, kept with the task: a reply after Pylon restarted (or the
  // agent stopped) carries on the same conversation instead of starting over.
  const saved = (conns.task(id) || task).session;
  if (saved) { if (task.agent === 'codex') r.threadId = saved; else if (task.agent === 'antigravity') r.conversationId = saved; else r.sessionId = saved; }
  r.hold = (cmd, args, opts) => holdRun(id, r, cmd, args, opts);
  taskRunners.set(id, r);
  wireTask(id, r);
  return r;
}
const takenUp = new Map(); // task id → a promise: all it said meanwhile is read
const pagesAnew = new Set(); // task ids: Pylon restarted under it, and it hasn't used a website since
function holdRun(id, r, cmd, args, opts) {
  try {
    const p = RUNS.start(cmd, args, opts, { task: id, agent: conns.task(id).agent, key: r.key, who: BEGUN.guest(r.key), turn: turnKeys.get(id) || '', power: r.power, ...(opts.real ? { real: true } : {}) }, (run) => { conns.updateTask(id, { run, runAt: 0 }); conns.flushTasks(); });
    p.once('over', () => runOver(id, p.run));
    return p;
  } catch (e) { // (no room on the disk, say: it works all the same, and ends with Pylon)
    console.error('An agent that would outlive Pylon:', e.message);
    conns.updateTask(id, { run: '' });
    return require('child_process').spawn(cmd, args, opts);
  }
}
// Its turn is over, and that's written down: only then does what it said go.
function runOver(id, run) {
  if (isQuitting()) return;
  const t = conns.task(id);
  if (t && t.run === run) conns.updateTask(id, { run: '', runAt: 0 });
  try { conns.flushTasks(); } catch (e) { console.error('Saving tasks:', e.message); return; } // (the next start reads it again)
  DID.forget(run); RUNS.drop(run);
}
// As Pylon starts, before it answers pyl: the agents left at work.
function takeUp() {
  const keep = new Set();
  for (const t of conns.tasks) {
    if (!t.run) continue;
    const run = t.run, m = RUNS.meta(run) || {};
    try {
      if (m.key) { taskKeys.set(m.key, t.id); BEGUN.of(m.key, m.who); }
      if (m.turn) turnKeys.set(t.id, m.turn);
      const r = runnerOf(t, m.power, m.who || null), p = RUNS.take(run);
      p.once('over', () => runOver(t.id, run));
      if (m.real) CROWD.counts(p);
      DID.take(run);
      for (const x of DID.scripts(run)) pylon.runBack(x, pylContext({ task: t.id }));
      takenUp.set(t.id, new Promise((ok) => r.once('caught', () => { takenUp.delete(t.id); ok(); pushState(); sendPages('tasks', null); })));
      r.again(p, t.runAt);
      if (r.stopped && r.goesOn) sendNowAt.set(t.id, undefined);
      // What it's told since: with its next step (Pylon's own instructions may have changed with the update).
      if (t.kind === 'agent' && t.session) { sysFrom(t); const was = sysRead(t); if (was !== null && was !== taskSystem(t)) sysLost.add(t.id); }
      pagesAnew.add(t.id);
      keep.add(run);
      trace('run ' + t.id, 'its agent went on without Pylon, and is taken up again');
    } catch (e) {
      console.error('Taking up', t.id, e);
      taskRunners.delete(t.id); takenUp.delete(t.id);
      conns.updateTask(t.id, { run: '' }); conns.cutOff(t); conns.saveTasks();
    }
  }
  for (const run of RUNS.names()) if (!keep.has(run)) RUNS.drop(run);
}
// The model a task's agent works with, and how hard it thinks.
function thinksWith(t) {
  const h = { model: t.model || settings.get('models')[t.agent] || (t.agent === 'claude' ? claudeDefaultModel() : ''), effort: t.effort || settings.get('efforts')[t.agent] };
  if (t.agent !== 'antigravity') return h;
  // Gemini's effort is part of its model's name: one picked by name has its own already.
  const its = t.model || AGY.LEVEL.test(h.model) || (agyModelsNow() || []).some((m) => m.id === h.model);
  return AGY.withEffort(agyModelsNow(), h.model, t.effort || (its ? '' : h.effort));
}
function runTask(...a) { return outside(() => runTaskNow(...a)); }
function runTaskNow(task, text, first, shown) {
  if (task.there) throw new Error('That agent works on another Mac.');
  { const t = conns.task(task.id); if (t && t.away) throw new Error(MOVING.awayWords(t)); } // (never two at work)
  { const l = [].concat(shown || []);
    if (!first && !isQuitting() && shortHold(task.id, l, text, () => NEWS.held(task.id))) { NEWS.hold(task.id, Array.isArray(shown) ? l : [Object.assign({}, shown, { full: text })]); return; } }
  // A turn the user didn't start (a hook, another agent): what was selected when they last wrote isn't meant.
  { const from = [].concat(shown || []); if (from.length && from.every((m) => m && (m.from || m.who || (m.by && m.by !== 'pylon')))) screenSaw.delete(task.id); }
  const originalText = text;
  if (task.assistant && !isQuitting() && !(taskRunners.get(task.id) || {}).busy) text = beginReach(task, Array.isArray(shown) ? shown[0] || { by: 'pylon' } : shown) + text;
  // Whose turn it is. (Pylon goes on with one: it stays theirs, or is whose it says, forWho.)
  let back = '', cut = (conns.task(task.id) || task).cut || null; // (cut: what a restart cut off and it hasn't heard yet)
  { const l = [].concat(shown || []), m = l.find((x) => x && (x.by !== 'pylon' || x.forWho !== undefined)), t = conns.task(task.id) || task, was = t.turnOf || null;
    if (m || !l.length) {
      const now = personOf(m);
      if (!(m && (m.from || m.by)) && !/^\/[\w:-]/.test(text)) back = again(was, now);
      if (was || now) conns.updateTask(t.id, { turnOf: now });
    }
    // A message got there before it went on by itself: it hears both. (In another person's turn, or a /command: the next one tells it.)
    if (cut && !/^\/[\w:-]/.test(text) && (cut.who || '') === ((conns.task(t.id).turnOf || {}).id || '')) {
      if (!originalText.startsWith(CUT_OFF)) back = `${CUT_OFF} on what came before this message.${cutWords(cut)} Carry on with that too, unless the message says otherwise.]\n\n${back}`;
      cut = null;
    }
    if ((t.alsoOf || []).length) conns.updateTask(t.id, { alsoOf: [] }); }
  let r = taskRunners.get(task.id);
  // What it may read and write is set as its runner is made, so a new one is made when that changed:
  // put on the project Pylon or taken off it (itself, or another agent, whose folder is closed to it then), a workspace made, renamed or moved since
  // (closed to it only then), or an external disk plugged in or taken out.
  const power = JSON.stringify([buildsPylon(conns.task(task.id) || task), wsOfTask(conns.task(task.id) || task), workspaces.folders(), projectsShut(conns.task(task.id) || task), pylonFolders(), task.agent === 'claude' ? DISKS.external() : [], closedFor(conns.task(task.id) || task)]);
  if (r && !r.busy && (r.power !== power || !BEGUN.same(r.key, (conns.task(task.id) || task).turnOf))) { taskRunners.delete(task.id); r = null; }
  if (!r) r = runnerOf(task, power);
  if (isQuitting()) throw new Error('Pylon is closing.');
  shortOff(task.id);
  if (r.busy || (conns.task(task.id) || {}).run) throw new Error('This task is still working.'); // (run: as Pylon starts, before it's taken up)
  if (task.setup) { settingUp.goesOn(task.id); if ((conns.task(task.id) || {}).archived) conns.updateTask(task.id, { archived: 0 }); } // a setup's conversation goes on
  // Carrying on a turn a restart of Pylon cut off: what it picked to show so far, and since when, stay.
  // What only informed it since its last turn is read with this one (src/news.js), and stands before it.
  const news = first || /^\/[\w:-]/.test(text) ? { text: '', list: [] } : NEWS.out(task.id);
  const on = !first && !!(conns.task(task.id) || {}).interrupted && !!(conns.task(task.id) || {}).turnAt;
  if (!first) {
    const t = conns.task(task.id);
    const add = Array.isArray(shown) ? shown.map(youStep) : [shown ? youStep(shown) : { kind: 'you', text, at: Date.now(), in: false }];
    conns.updateTask(task.id, { status: 'running', stopBy: '', steps: t.steps.concat(news.list.map((m) => youStep(m)), add), answer: '', error: '', interrupted: false, cut, next: '' });
    saveNow();
  }
  if (!on) conns.updateTask(task.id, { turnAt: Date.now(), show: [] }); // the files this turn shows, or makes, go under it
  const now = conns.task(task.id) || task;
  if (now.agent === 'claude') {
    if (!now.allTools && LEAN.asksForTools(shown, originalText, first && (now.from || now.setup))) conns.updateTask(task.id, { allTools: Date.now() });
    // (Its runner may be the last turn's, with that one's tools.)
    if (r.pyl) r.pyl.deny = r.pyl.deny.filter((x) => !LEAN.RARE.includes(x)).concat(LEAN.claude(conns.task(task.id) || now).deny);
  }
  const short = first || /^\/[\w:-]+(\s|$)/.test(text) ? '' : shortNote(now.id), files = filesNote(now, first, text, short);
  text = short + sysChanges(now, r, first, text) + planNote(now, text) + goneNote(now, text) + leadNote(now, shown, text) + wordsNote(now, text) + news.text + back + text;
  lastTurn.set(task.id, text); // (without what's in Files: worked out again when it's told again)
  text = files + text;
  const pj = now.kind === 'agent' && !/^\/[\w:-]+(\s|$)/.test(text) && codeOf(now), ready = pj && projects().copies(pj.id)[now.id] ? { ready: () => copyReady(pj, now.id) } : {};
  USE.begins(task.id, thinksWith(now).model);
  { const l = [].concat(shown || []); if (!l.length || l.some((m) => m && !m.from && !m.who && !m.by)) { USE.used(); USE.got('message'); } }
  r.run(taskPrompt(task, text, first, shown), Object.assign(ready, thinksWith(now)));
  pushState();
}
// A subagent's report as Claude Code hands it back: without the framing around it (the hand-back
// notice, its id, its usage), and its lines out-dented.
function subReport(t) {
  let x = String(t || '');
  const m = x.match(/^\[Subagent hand-back\][\s\S]*?The report follows:\s*\n/);
  if (m) x = x.slice(m[0].length);
  x = x.replace(/\n*agentId: [\s\S]*$/, '').replace(/\n*<usage>[\s\S]*?<\/usage>\s*$/, '');
  const lines = x.split('\n');
  const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return (Number.isFinite(ind) && ind > 0 ? lines.map((l) => l.slice(ind)) : lines).join('\n').trim();
}
// What a task's agent is doing between steps (see the runner's 'live' items): a short line for
// its page ("Drawing an artboard · 14 KB"), and an artboard it's writing, drawn on its design as
// it comes. The page gets 'tasklive' events; a design's page 'designlive'.
// What its agent left running in the background (src/claude.js, left), for its page and a phone: not where its output is.
const leftOf = (id) => { const l = (taskRunners.get(id) || {}).left; return l ? { over: l.over, stops: l.stops, list: l.list.map(({ file, begun, ...x }) => x) } : null; };
// What one of those printed, the end of it. Claude Code keeps it in a file of its own among its temporary ones, where
// the agent may write too: only that very file is read, never what a link there leads to.
const LEFT_MAX = 128 * 1024;
function leftOut(id, one) {
  const x = (((taskRunners.get(id) || {}).left || {}).list || []).find((y) => y.id === one);
  const f = (x && x.file) || '', root = TEMP.outs(id).find((d) => f.startsWith(d + '/'));
  if (!root || path.normalize(f) !== f || path.basename(f) !== `${one}.output`) return '';
  try {
    if (KEEP.real(root) !== root) return '';
    return SAID.plain(phoneOpen({ file: f, root }, (fd, size) => {
      if (fs.fstatSync(fd).nlink !== 1) return '';
      const from = Math.max(0, size - LEFT_MAX), b = Buffer.alloc(size - from), n = fs.readSync(fd, b, 0, b.length, from), s = b.toString('utf8', 0, n);
      return from ? s.slice(s.indexOf('\n') + 1) : s;
    })).trimEnd();
  } catch (e) { return ''; }
}
const taskLive = new Map(); // task id → { doing, label, kb, since }
const designDrafts = new Map(); // design folder → { board, html, task, w, n }
// A string field of a JSON object still being written: what of its value has come so far (most: only its first letters).
function partialField(json, key, most) {
  const m = new RegExp('"' + key + '"\\s*:\\s*"').exec(json);
  if (!m) return '';
  let out = '', i = m.index + m[0].length;
  const ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
  while (i < json.length && !(most && out.length >= most)) {
    const ch = json[i];
    if (ch === '"') break;
    if (ch === '\\') {
      const nx = json[i + 1];
      if (nx === undefined) break;
      if (nx === 'u') { if (i + 6 > json.length) break; out += String.fromCharCode(parseInt(json.slice(i + 2, i + 6), 16)); i += 6; continue; }
      out += ESC[nx] !== undefined ? ESC[nx] : nx; i += 2; continue;
    }
    out += ch; i++;
  }
  return out;
}
const unq = (x) => String(x || '').replace(/^(["'])([\s\S]*)\1$/, '$2');
// A tab's Manual pill and Hand back (from the window's bar or a task's panel). on: manual or not;
// back: handed back to the agent, so the site stays one whose sign-ins are manual. Turned off
// otherwise, the site is no longer one: its sign-ins go back to the agent.
function tabManual(a) {
  const own = tabs.get(String((a && a.id) || '')), t = own ? farSite(own) || own : usedThere() ? SCR.here.tabs.get(String((a && a.id) || '')) : null;
  if (!t || typeof t.setManual !== 'function') return false;
  const c = connOfTab(t);
  if (a.on) { t.setManual(true); if (c && c.kind === 'web' && !c.manual) conns.update(c.id, { manual: true }); }
  else { t.setManual(false); if (c && c.manual && !a.back) conns.update(c.id, { manual: false }); }
  pushState();
  sendPages('tasks', null); // (its conversation: the page no longer needs them, or does)
  return true;
}
const usesDesigns = (t) => !!t && (t.steps.some((s) => s.kind === 'cmd' && /^pyl designs\b/.test(s.cmd || '')) || /\bdesign/i.test(t.prompt || ''));
// At a task's end: a design Pylon made for it that never got an artboard goes.
function dropAutoDesign(id) {
  const B = bundle(wsOfTask(conns.task(id)) || wsNow());
  const d = B.designs && B.designs.autoOf(id);
  if (!d) return;
  const t = designTab(d.item);
  if (t) closeTab(t.id);
  try { B.designs.remove(d.item, 'Pylon'); } catch (e) { /* gone */ }
}
function onLive(id, it, keepDraft) {
  const kb = (n) => (n >= 1024 ? `${Math.round(n / 1024)} KB` : '');
  let label = 'Working', draft = null;
  if (it.doing === 'think') label = 'Thinking';
  else if (it.doing === 'text') label = 'Writing';
  else if (it.doing === 'tool') {
    const DRAWS = /^\s*pyl\s+designs\s+(?:write|board)\s/, head = it.name === 'Bash' ? partialField(it.input, 'command', 200) : '';
    const cmd = DRAWS.test(head) ? partialField(it.input, 'command') : head; // (all of it only for an artboard: it comes again and again as it grows)
    const w = cmd.match(/^\s*pyl\s+designs\s+(?:write|board)\s+("[^"]*"|'[^']*'|\S+)\s+("[^"]*"|'[^']*'|\S+)/);
    if (w) {
      const B = bundle(wsOfTask(conns.task(id)) || wsNow());
      const item = B.designs && B.designs.resolve(unq(w[1]));
      const board = unq(w[2]);
      const exists = item && B.designs.boardOf(item, board);
      label = `${exists ? 'Redrawing' : 'Drawing'} ${board}`;
      const at = cmd.search(/<!doctype|<html|<head|<style|<body/i);
      const width = (cmd.match(/--width\s+(\d+)/) || [])[1];
      if (item && at >= 0) draft = { item, board: exists ? exists.id : board, title: exists ? exists.title : board, html: cmd.slice(at).replace(/\n[A-Z_]*EOF'?\s*$/, ''), w: Number(width) || (exists ? exists.w : 1280), exists: !!exists };
    } else if ((it.name === 'Write' || it.name === 'Edit') && /\.html?$/i.test(partialField(it.input, 'file_path'))) {
      // A page it's writing to a file, to give to pyl designs write next: drawn on the design open
      // beside the task (or the last one it made), as the artboard of that name if there is one.
      const file = path.basename(partialField(it.input, 'file_path')).replace(/\.html?$/i, '');
      const B = bundle(wsOfTask(conns.task(id)) || wsNow());
      const tab = tabs.all().find((x) => !x.wc.isDestroyed() && kindOf(x) === 'design' && x.taskOf === id);
      let item = (tab && param(tab, 'd')) || (B.designs && (B.designs.list().filter((d) => d.task === id).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || {}).item);
      const html = it.name === 'Write' ? partialField(it.input, 'content') : '';
      // No design yet, in a task working with Designs: one is made now, so the page shows as it's
      // written. The agent's pyl designs new takes it over; if it never does, it goes at the end.
      if (!item && html && B.designs && designsConn() && B.id === wsNow() && usesDesigns(conns.task(id))) {
        try { item = B.designs.create(taskName(conns.task(id)) || 'Design', AGENT_LABEL[(conns.task(id) || {}).agent] || 'Agent', { task: id, auto: true }); openDesign(item, { task: id }); } catch (e) { item = null; }
      }
      const m = item && B.designs.meta(item);
      const near = m && m.boards.find((b) => b.id === file || b.title.toLowerCase() === file.toLowerCase());
      label = it.name === 'Edit' ? `Editing ${file}` : near ? `Redrawing ${near.title}` : `Drawing ${file}`;
      if (item && html) draft = { item, board: near ? near.id : file, title: near ? near.title : file, html, w: near ? near.w : 1280, exists: !!near };
    } else if (it.name === 'Bash' && cmd) label = it.chars > 2048 ? 'Writing a command' : 'Running a command';
    else label = it.name ? `Using ${it.name}` : 'Working';
  }
  const kbs = it.doing === 'tool' || it.doing === 'text' ? kb(it.chars) : '';
  const live = it.doing ? { doing: it.doing, label, kb: kbs, since: it.since || Date.now() } : null;
  const was = JSON.stringify(taskLive.get(id) || null);
  if (live) taskLive.set(id, live); else taskLive.delete(id);
  if (JSON.stringify(live) !== was) sendPages('tasklive', { id, live }); // (a page that opens meanwhile has it from taskGet)
  // The artboard it's writing, on its design.
  if (!keepDraft) for (const [item, d] of designDrafts) if (d.task === id && (!draft || draft.item !== item)) { designDrafts.delete(item); sendPages('designlive', { item, draft: null }); }
  if (draft) {
    const old = designDrafts.get(draft.item);
    const n = (old && old.board === draft.board ? old.n : 0) + 1;
    designDrafts.set(draft.item, Object.assign(draft, { task: id, n }));
    sendPages('designlive', { item: draft.item, draft: { board: draft.board, title: draft.title, w: draft.w, n, exists: draft.exists, kb: kbs, body: /<body[\s>]/i.test(draft.html), who: AGENT_LABEL[(conns.task(id) || {}).agent] || 'The agent' } });
  }
}
// Before a task is left as done: the apps' files its agent edited are checked, as Claude Code's
// Stop hook does for it. For other agents (Codex, Antigravity) Pylon does it here: what's wrong
// or never applied is sent back as a message from Pylon, and the agent carries on (twice at most).
async function endCheck(id) {
  const t = conns.task(id);
  if (!t || t.agent === 'claude' || t.status !== 'done' || !pylon) return;
  await new Promise((res) => setTimeout(res, 300)); // the runner is done with its turn
  let c;
  try { c = await pylon.checkEdits(['--end'], AGENT_LABEL[t.agent] || t.agent, { task: id, who: AGENT_LABEL[t.agent] || t.agent }); } catch (e) { return; }
  if (!c || !c.code) return;
  const now = conns.task(id), r = taskRunners.get(id);
  if (!now || now.status !== 'done' || (r && r.busy)) return;
  try { runTask(now, `[From Pylon, not the user] ${c.out}\nFix this, then finish with your answer as before.`, false, { text: `Pylon: ${c.out.split('\n')[0]}`, by: 'pylon', fresh: true }); } catch (e) { /* busy */ }
}
// Its conversation is being compacted in the middle of a turn, since then (0: not any more), for its page.
function compacting(id, r, at) {
  if ((r.compacting || 0) === at) return;
  r.compacting = at;
  sendPages('tasks', null);
  pushState();
}
// Codex says so by its hooks (pyl tasks inbox --hook PreCompact, PostCompact).
function codexCompacts(id, begins) {
  const t = conns.task(id), r = taskRunners.get(id);
  if (!t || t.agent !== 'codex' || !r || !r.busy || r.stopped || isQuitting()) return;
  if (!begins) { conns.updateTask(id, compactedIn(t)); USE.item(id, { kind: 'compact' }); }
  compacting(id, r, begins ? Date.now() : 0);
}
// How many steps it has, not counting that it was compacted: whether something came since.
const stepsOf = (t) => (t.steps || []).filter((s) => s.kind !== 'compacted').length;
function wireTask(id, r) {
  r.on('left', () => { sendPages('tasklive', { id, live: taskLive.get(id) || null, left: leftOf(id) }); if (!isQuitting()) syncComments(); });
  r.on('idle', () => queueNow(id));
  const pending = new Map(); // tool use id → step index
  let gone = false;
  const at = () => r.at || Date.now(); // (when it did it, for what it did without Pylon)
  // A step written down already, as its agent is taken up again: the same one of those its line brought (runner.js).
  const has = (t, it) => {
    if (!it.k || !r.catching) return -1;
    const line = it.k.slice(0, it.k.lastIndexOf('.') + 1);
    let n = it.nth;
    return (t.steps || []).findIndex((s) => s.k && s.k.startsWith(line) && n-- === 0);
  };
  r.on('line', (off) => { const t = conns.task(id); if (t && !isQuitting() && r.proc && r.proc.run === t.run) t.runAt = off; });
  r.on('item', (it) => {
    const t = conns.task(id);
    if (!t) return;
    if (isQuitting()) return; // cut off by Pylon closing: kept as working, so it goes on after (resumeInterrupted)
    if (r.past) { // done with before Pylon restarted: only what's known in memory
      if (['tool', 'session', 'text'].includes(it.kind)) USE.item(id, Object.assign({}, it, { at: at() })); else if (it.kind === 'result') USE.stepped(id, it.id);
      if (it.kind === 'tool') { const i = has(t, it); if (i >= 0) pending.set(it.id, i); }
      else if (it.kind === 'lost') gone = true;
      else if (it.kind === 'compacting') r.compacting = it.on ? at() : 0;
      else if (it.kind === 'note' && it.tone === 'error') { const tr = TROUBLE.classify(it.text, { exitedEmpty: false }); if (tr && AI_NAME[aiKey(t)]) r.aiHit = { tr, text: it.text }; }
      else if (it.kind === 'done' && !it.isError) r.aiHit = null;
      return;
    }
    { const i = ['tool', 'text', 'compact'].includes(it.kind) ? has(t, it) : -1; if (i >= 0) { if (it.kind === 'tool') pending.set(it.id, i); return; } }
    const k = r.proc && r.proc.run && it.k ? { k: it.k } : {};
    if (it.kind === 'compacting') { compacting(id, r, it.on ? at() : 0); return; }
    if (r.compacting && !it.parent && ['compact', 'tool', 'text', 'done', 'end'].includes(it.kind)) compacting(id, r, 0); // (however it ended)
    if (it.kind === 'live') { onLive(id, it); return; }
    if (it.kind === 'got') { inboxGot(id); return; }
    if (it.kind === 'goes') { inboxRead(id, it.open); sysTold(id); return; }
    if (it.kind === 'tokens') { USE.item(id, Object.assign({}, it, { model: it.model || thinksWith(t).model })); return; }
    if (['session', 'text', 'compact'].includes(it.kind)) USE.item(id, it);
    else if (it.kind === 'tool') USE.item(id, Object.assign({}, it, { at: at() }));
    if (it.kind === 'compact') { conns.updateTask(id, compactedIn(t, { at: at(), ...k })); sysShort(id); sendPages('tasks', null); pushState(); return; }
    if (it.kind === 'end') shortSeen(id);
    if (it.kind === 'tool' || it.kind === 'result') sysStep(id, it);
    if (it.kind === 'result' && !it.parent) for (const h of Object.values(handedOf(id))) h.before = false;
    if (it.kind === 'end' && t.handed) conns.updateTask(id, { handed: undefined }); // not read: back in the queue, where they stood
    if (it.kind === 'say') { r.words = it.text; sendPages('tasksay', { id, text: it.text }); return; } // the words of its answer as they come: ui/pages/saying.js
    // Cut off while it wrote (Stop, an error): what it had written stays in the conversation.
    if (it.kind === 'text' && !it.parent) r.words = '';
    else if (r.words && (['done', 'end'].includes(it.kind) || (it.kind === 'note' && it.text === 'Stopped.'))) {
      const text = r.words.trim();
      r.words = '';
      if (text) conns.updateTask(id, { steps: t.steps.concat([{ kind: 'text', text, at: at() }]) });
    }
    // Its conversation is gone: begun again with what was said, once, when this turn has ended.
    if (it.kind === 'lost') { USE.wrong({ area: 'agents', step: 'resume', code: 'not-found', model: thinksWith(t).model }); conns.updateTask(id, { session: '' }); gone = true; return; }
    if (it.kind === 'tool' || it.kind === 'text') filesTold(id);
    if (it.kind === 'end' && gone) {
      gone = false;
      trace('session ' + id, 'gone: begun again with what was said');
      setTimeout(() => {
        const now = conns.task(id);
        if (!now || r.busy || now.status !== 'running') return;
        const again = lastTurn.get(id) || 'Carry on.';
        if (r.pyl) sysBegin(now, r.pyl.system);
        r.run(taskPrompt(now, filesNote(now, false, again) + again, false), thinksWith(now));
        pushState();
      }, 0);
      return;
    }
    // A step came: the live line goes. A drawn artboard stays until the design has the real one
    // (its page drops it on the next version) or the task ends.
    if (['tool', 'text', 'result', 'end'].includes(it.kind) && (taskLive.has(id) || [...designDrafts.values()].some((d) => d.task === id))) onLive(id, { doing: '' }, it.kind !== 'end');
    const steps = t.steps.slice();
    if (it.kind === 'session') {
      if (it.id && (t.session !== it.id || t.handoff)) conns.updateTask(id, { session: it.id, handoff: '' }); // it has started: it knows what was said
      return;
    }
    // A subagent (Claude Code's Task tool) is one step of its own, kind 'agent'; what it says and does
    // are steps with sub: that step's tool call id, drawn inside it on the task's page.
    const sub = it.parent ? { sub: it.parent } : {};
    if (it.kind === 'tool' && (it.name === 'Task' || it.name === 'Agent')) {
      const inp = it.input || {};
      pending.set(it.id, steps.length);
      steps.push(Object.assign({ kind: 'agent', id: it.id, title: String(inp.description || String(inp.prompt || '').split('\n')[0] || 'Subagent').slice(0, 80), type: String(inp.subagent_type || ''), at: at(), state: 'run' }, k, sub));
      conns.updateTask(id, { steps });
    } else if (it.kind === 'tool') {
      const inp = it.input || {};
      const file = String(inp.file_path || inp.notebook_path || '');
      const cmd = it.command || ({ Read: 'read', Edit: 'edit', MultiEdit: 'edit', Write: 'write', NotebookEdit: 'edit' }[it.name] && file ? `${{ Read: 'read', Write: 'write' }[it.name] || 'edit'} ${file}`
        : (it.name === 'Grep' || it.name === 'Glob') && inp.pattern ? `search ${String(inp.pattern)}` : it.name);
      pending.set(it.id, steps.length);
      // What the command is for, in the agent's words (Claude Code's description), shown instead of the command itself.
      const desc = it.command && inp.description ? String(inp.description).slice(0, 140) : '';
      steps.push(Object.assign({ kind: 'cmd', cmd: bare(cmd), at: at(), state: 'run' }, k, desc ? { desc } : {}, sub, t.assistant && /pyl /.test(cmd) ? { places: placesIn(t, cmd) } : {}));
      conns.updateTask(id, { steps });
    } else if (it.kind === 'result') {
      const i = pending.get(it.id);
      if (i !== undefined && steps[i]) {
        const agentStep = steps[i].kind === 'agent';
        // A subagent started in the background answers at once ("launched"); it's done when its
        // notice comes (bg-end below).
        if (agentStep && !it.isError && /launched|running in the background|in the background/i.test(String(it.text || '').slice(0, 300))) {
          steps[i] = Object.assign({}, steps[i], { bg: true });
          conns.updateTask(id, { steps });
          return;
        }
        // Cut short by Stop (or Send now): Claude Code's "The user doesn't want to proceed…" is just that.
        const cut = it.isError && (taskRunners.get(id) || {}).stopped && /^The user doesn.t want to proceed with this tool use/.test(String(it.text || ''));
        steps[i] = Object.assign({}, steps[i], { state: it.isError && (agentStep || !NEEDS.endedOn(refusals.get(id), it, steps[i].at || 0)) ? 'error' : 'ok', out: cut ? 'Stopped.' : (agentStep ? subReport(it.text).slice(0, 8000) : bothEnds(String(it.text || ''))), ...(agentStep ? {} : { ms: at() - (steps[i].at || at()), lines: String(it.text || '').trim().split('\n').length }), image: it.image ? true : undefined }, agentStep ? { ms: at() - (steps[i].at || at()) } : {});
        conns.updateTask(id, { steps });
        USE.stepped(id, it.id, steps[i].state === 'error' && !(taskRunners.get(id) || {}).stopped, steps[i].ms); // (cut short by Stop: no fault)
      }
    } else if (it.kind === 'bg-end') {
      const i = steps.findIndex((x) => x.kind === 'agent' && x.id === it.id);
      if (i < 0) return;
      // Its answer: the last thing it said.
      const said = [...steps].reverse().find((x) => x.sub === it.id && x.kind === 'text');
      USE.stepped(id, it.id, !!it.failed && !(taskRunners.get(id) || {}).stopped, at() - (steps[i].at || at()));
      steps[i] = Object.assign({}, steps[i], { state: it.failed ? 'error' : 'ok', out: subReport((said && said.text) || it.summary || '').slice(0, 8000), ms: at() - (steps[i].at || at()) });
      conns.updateTask(id, { steps });
    } else if (it.kind === 'plan') {
      // The agent's plan: t.plan, the list as it is now, and one step kind 'plan' where it was made
      // (moved to the end when a later message starts a new list).
      let plan = (t.plan || []).slice();
      const STATES = { pending: 'todo', in_progress: 'run', completed: 'done' };
      if (it.op === 'set') plan = it.items.filter((x) => x.text && x.state !== 'deleted').map((x) => ({ id: x.id, text: x.text, state: STATES[x.state] || 'todo' }));
      else if (it.op === 'add') plan.push({ id: it.id, text: it.text, state: 'todo' });
      else if (it.op === 'update') {
        const k = plan.findIndex((x) => x.id === it.id);
        if (k < 0) return;
        if (it.state === 'deleted') plan.splice(k, 1);
        else plan[k] = Object.assign({}, plan[k], it.text ? { text: it.text } : {}, STATES[it.state] ? { state: STATES[it.state] } : {});
      }
      const at = steps.findIndex((x) => x.kind === 'plan');
      const lastYou = steps.map((x) => x.kind).lastIndexOf('you');
      const fresh = it.op === 'set' || it.op === 'add';
      if (at < 0) steps.push({ kind: 'plan', at: Date.now() });
      else if (fresh && at < lastYou) { steps.splice(at, 1); steps.push({ kind: 'plan', at: Date.now() }); for (const [k, i] of pending) if (i > at) pending.set(k, i - 1); }
      // A new list after the old one was all done: the old items go.
      if (it.op === 'add' && plan.slice(0, -1).length && plan.slice(0, -1).every((x) => x.state === 'done') && at >= 0 && at < lastYou) plan = plan.slice(-1);
      conns.updateTask(id, { steps, plan, planLeft: false, planTold: false });
    } else if (it.kind === 'text' && it.parent) {
      // A subagent's own words: inside its step, never the task's answer.
      steps.push({ kind: 'text', text: it.text, at: at(), ...k, sub: it.parent });
      conns.updateTask(id, { steps });
    } else if (it.kind === 'told') {
      // It ended its answer with something of its own still running: those words are an answer, whatever comes after (turns.js).
      let i = steps.length - 1;
      while (i >= 0 && (steps[i].sub || steps[i].kind === 'made')) i--;
      if (i >= 0 && steps[i].kind === 'text') { steps[i] = Object.assign({}, steps[i], { end: true }); conns.updateTask(id, { steps }); }
    } else if (it.kind === 'text') {
      steps.push({ kind: 'text', text: it.text, at: at(), ...k });
      conns.updateTask(id, { steps, answer: it.text });
    } else if (it.kind === 'note' && it.tone === 'error') {
      // The AI's trouble (signed out, its limit, offline…): the task waits for it, not failed.
      const tr = TROUBLE.classify(it.text, { exitedEmpty: /stopped without an answer/i.test(it.text) });
      if (tr && AI_NAME[aiKey(t)]) { r.aiHit = { tr, text: it.text }; return; }
      conns.updateTask(id, { error: it.text });
    }
    else if (it.kind === 'note' && it.text === 'Stopped.') conns.updateTask(id, { status: 'stopped' });
    // Ended in error after the AI's trouble: said at its end, and the task waits. A turn that finished
    // well wins: what came on the way ("Reconnecting…" from Codex) was no trouble, and redoing the
    // turn would do whatever it did again.
    else if (it.kind === 'done' && r.aiHit && it.isError) return;
    else if (it.kind === 'done') {
      r.aiHit = null;
      conns.updateTask(id, Object.assign({ status: it.isError ? 'failed' : 'done', ms: it.ms, cost: it.cost }, it.isError ? {} : { error: '' })); // finished: a warning on the way (Codex reconnecting) was no failure
      // Its AI answered: whatever it had is over, and what waited on it goes on.
      if (aiTrouble.has(aiKey(t))) aiClear(aiKey(t));
    }
    else if (it.kind === 'end' && r.aiHit) {
      // It ended on the AI's trouble: the task waits (what's queued too), and goes on once it's over.
      const h = r.aiHit;
      r.aiHit = null;
      conns.updateTask(id, { status: 'waits', waiting: 'ai', error: '', jobs: jobOn(t, { said: t.answer || '', status: 'done' }), steps: steps.map((x) => (x.state === 'run' ? Object.assign({}, x, { state: 'error', out: x.out || 'Stopped.' }) : x)) });
      USE.ended(id, 'waits', h.text, t.turnAt ? Date.now() - t.turnAt : undefined, h.tr.kind);
      sendNowAt.delete(id);
      { const p = t.kind === 'agent' && codeOf(t); if (p) projects().hold(p.id, id, `${taskName(t)} waits for its AI. Its next turn goes on with them.`).catch((e) => console.error('A copy of', p.name, e.message)); }
      aiHit(aiKey(t), h.tr, id, h.text);
      usageTurn(aiKey(t), h.tr.kind === 'limit');
      seenTask();
    }
    else if (it.kind === 'end') {
      usageTurn(aiKey(t));
      // Nothing runs any more: a command or subagent cut off midway isn't left spinning.
      if (steps.some((x) => x.state === 'run')) conns.updateTask(id, { steps: steps.map((x) => (x.state === 'run' ? Object.assign({}, x, { state: 'error', out: x.out || 'Stopped.' }) : x)) });
      const now = conns.task(id);
      if (now && ACTIVE.has(now.status)) conns.updateTask(id, { status: now.error ? 'failed' : 'done' });
      if (now && !sendNowAt.has(id)) USE.ended(id, conns.task(id).status, now.error, now.turnAt ? Date.now() - now.turnAt : undefined); // (stopped for a message that goes now: the job goes on)
      // Its plan, with steps still open: stopped, not spinning, until the agent takes it up again (told once).
      if (now && !sendNowAt.has(id) && !now.planTold && (now.plan || []).some((x) => x.state !== 'done')) conns.updateTask(id, { planLeft: true });
      // On a project: what it changed in Code is a version.
      { const p = now && now.kind === 'agent' && codeOf(now); (p ? copySave(p, now) : Promise.resolve()).catch((e) => {
        console.error('A version of', p.name, e.message);
        projects().failed(p.id, id, `${taskName(now)}’s couldn’t be put in: ${e.message.replace(/^(fatal|error): |\.$/g, '')}. Its next turn tries again.`, `What you changed in your last turn couldn't be put in Code (${e.message}). It's in your copy: save it again.`);
      }).then(movesDue); } // (its work is in the old project's Code first)
      // What it wrote or read in a memory this turn isn't told it as a change.
      if (now) sysSeen(now);
      if (now) tidySoon(now);
      // Under its answer: the files it picked to show (pyl show). None picked: only how many it saved.
      if (now && now.turnAt) {
        const show = (now.show || []).filter((n) => taskFilePath(id, n));
        const made = show.length ? 0 : savedSince(now, now.turnAt - 1000);
        if (show.length) paneNew(id, null, show[show.length - 1]);
        if (show.length || made) conns.updateTask(id, { show: [], steps: conns.task(id).steps.concat([Object.assign({ kind: 'files', at: Date.now() }, show.length ? { names: show, shown: true } : { names: [], saved: made })]) });
      }
      if (now) cardsNamed(conns.task(id));
      shelfStale(wsOfTask(conns.task(id) || {}), 'shown');
      if (now && (now.pinAsk || []).length) pinCards(now).catch((e) => console.error('A pin it suggests:', e.message));
      cardsUnder(id).catch((e) => console.error('What it made:', e.message));
      NEWS.rest(id);
      // How a job another agent gave it ended (jobOver); not done, Assistant's row says so at once. Stopped for a
      // message that goes now, it goes on: that's told when that turn is over.
      if (now && sendNowAt.has(id)) conns.updateTask(id, { jobs: jobOn(now, { said: now.answer || '', status: 'done' }) });
      else {
        const over = conns.task(id);
        if (over && over.setup && over.from) { if (!(over.queue || []).length) tellConnected(over); }
        if (over && over.setup && (over.jobs || []).length) conns.updateTask(id, { jobs: [] });
        jobOver(id);
        if (over && ['failed', 'stopped'].includes(over.status)) for (const a of conns.tasks) if (a.assistant) jobEnded(a, id, over.status);
      }
      // What the person queued meanwhile goes now, however the turn ended: by itself, failed,
      // stopped, or waiting for them.
      const upTo = sendNowAt.get(id);
      sendNowAt.delete(id);
      const after = conns.task(id);
      if (after && after.status === 'done' && !(after.queue || []).length) shortSoon(id);
      if (after && (after.queue || []).length) {
        setTimeout(() => { try { sendQueued(id, upTo); } catch (e) { console.error('queued message:', e.message); } }, 0);
      }
      // A connection set up with no problem: its conversation is archived (asking for more on the
      // connection's page brings it back). Its tab stays: the user may be reading it.
      else if (after && (settingUp.ended(id) || (after.setup && !conns.get(after.connId)))) conns.updateTask(id, { archived: Date.now() });
      // An agent done with its turn, nothing waiting: its hooks on its own finish (Keep going) can come.
      else if (after && after.kind === 'agent' && after.status === 'done' && !after.archived) bundle(wsOfTask(after)).hooks.event('agent:' + id, 'done', { task: id });
      seenTask();
      dropAutoDesign(id);
      pushState();
      endCheck(id);
      suggestNext(id);
    }
  });
}

// A task done: a likely next task for its reply box, from one quick model call that sees what was
// asked and the agent's last words. The same call finds a question it left there in words, instead of
// with pyl ask: that becomes a card, as if it had. Not for hidden tasks.
async function suggestNext(id) {
  const t = conns.task(id);
  if (!t || t.status !== 'done' || t.hidden || t.archived || !t.answer) return;
  const you = [...(t.steps || [])].reverse().find((x) => x.kind === 'you');
  const asked = String((you && you.text) || t.prompt || '').slice(0, 2000);
  const n = stepsOf(t);
  // On a job another agent gave it, what it asks there is for that one, as with pyl ask. (Nothing written to it in this turn: it
  // gets these last words anyway, messages-main.js, tellEnded.)
  const lead = askWhom(id), wrote = lead ? t.steps.filter((x) => x.kind === 'sent' && x.to && x.to.id === lead && x.at >= (t.turnAt || 0)).map((x) => x.text) : [];
  // (Also what another agent it names waits for: that one's own card is right there under these words.)
  const last = [...(t.steps || [])].reverse().find((x) => x.kind === 'text' && !x.sub);
  const had = [id, ...new Set(((last && last.needs) || []).map((c) => c.task))].flatMap((x) => asks.line(x)).filter((q) => q.type === 'question' || q.type === 'approve')
    .map((q) => q.ask).concat(wrote);
  const input = `<asked by="${you && you.from ? 'another agent' : 'the person'}">\n${asked}\n</asked>\n<already>\n${had.join('\n')}\n</already>\n<agent>\n${String(t.answer).slice(-3000)}\n</agent>`;
  let out = '';
  try { out = await small(t.agent, NEEDS.ASK_RULES, input); } catch (e) { return; }
  const r = NEEDS.readAsk(out);
  if (!r) return;
  if (r.question) {
    if (!lead) wordsAsk(id, n, r);
    else if (wrote.length && !busyTask(id) && stepsOf(conns.task(id)) === n) askLead(id, lead, r).catch((e) => console.error('A question in words:', e.message));
    return;
  }
  out = r.next;
  const next = String(out).trim().split('\n').map((l) => l.trim()).filter(Boolean).pop() || '';
  const clean = next.replace(/^["“'`]+|["”'`.]+$/g, '').trim();
  if (!clean || /^none$/i.test(clean) || clean.length > 160) return;
  const now = conns.task(id);
  if (!now || now.status !== 'done' || stepsOf(now) !== n) return; // moved on since
  conns.updateTask(id, { next: clean });
  pushState();
}

// Which answer a question was made of: a call that has just read that one doesn't ask it again.
const answerKey = (t) => crypto.createHash('sha1').update(String(t.answer || '')).digest('hex').slice(0, 16);
// The question it left in words, on a card as pyl ask makes one that nobody waits for.
function wordsAsk(id, n, r) {
  const t = conns.task(id);
  if (!t || t.archived || t.status !== 'done' || busyTask(id) || stepsOf(t) !== n) return; // moved on since
  const same = (x) => String(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === String(r.question).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (asks.line(id).some((q) => same(q.ask))) return;
  const q = { id: 'p' + crypto.randomBytes(4).toString('hex'), type: 'question', left: true, ...(t.turnOf ? { who: t.turnOf } : {}), ask: r.question, options: r.options, multi: r.multi, of: answerKey(t), from: `${taskName(t)} asks`, why: '' };
  trace('asked in words ' + id, { letters: String(r.question).length });
  asks.set(id, q);
  keepAsk(id, q);
  conns.updateTask(id, { wordsNote: r.question });
  sendPages('tasks', null);
  pingLater(conns.task(id), false);
  pushState();
}
// Told once, with its next turn: the card there is, and how to ask.
function wordsNote(t, text) {
  const was = t.wordsNote; // (updateTask changes this very task)
  if (!was || /^\/[\w:-]+(\s|$)/.test(text)) return ''; // (/compact and the like go as they are)
  conns.updateTask(t.id, { wordsNote: '' });
  return asks.line(t.id).some((q) => q.ask === was) ? `[From Pylon: you left a question in words, so Pylon put it on a card: “${was}”. It's still open, and its answer comes to you as a message: don't ask it again. Settled meanwhile: pyl ask --cancel. Ask with pyl ask yourself next time.]\n\n` : '';
}

module.exports = { take,
  busyTask, atRest, isBusy, taskRunners, taskKeys, newRunner, mentionsIn, taskFilePath, viewerOf, rawUrl, soundOf, fileUrl,
  taskFiles, shownFiles, resumeInterrupted, lastTurn, takenUp, pagesAnew, takeUp, thinksWith, runTask, leftOf, leftOut,
  taskLive, designDrafts, tabManual, wireTask, codexCompacts, answerKey };
