'use strict';
const SCR = require('./screens');
const { hostOf } = require('./vault');
const SHUT = require('./shut');
const PP = require('./phone-page');
const path = require('path');
const fs = require('fs');
const KEEP = require('./keep');
const { app } = require('electron');
const { PARTITION } = require('./tabs');
const crypto = require('crypto');
const KN = require('./kinds');
const PV = require('./phone-view');
const THEIRS = require('./theirs');
const { IS_SOUND } = require('../ui/pages/sounds');
const { limitsOf } = require('../ui/pages/limits');
const SHAPE = require('./sound-shape');
const { withCsp } = require('./ground');
const NP = require('./note-page');
const ACCOUNT = require('./account-main');
const { PhoneCloud } = require('./phone-cloud');
// Handed in (main.js, give):
//   agents-main: offMay agentMake
//   ai-main: aiView aiKey AI_NAME aiPaused
//   aiusage-main: usageAsk usageNow
//   asks-main: cardsOver needsIn askShown waitShown signWaits asks pastList needsPastNow answeredHere answer
//   attach-main: inAtt staged ATT_DIR IMG_EXT attachThumb attachMove attachPut
//   farsign-main: farAi
//   ground: wsOfTask taskName sendPages file trace
//   guests-main: stepsNow
//   instructions-main: firstOf
//   layout-main: paneNow behind
//   main: conns workspaces pylon devices apps improve setupAsks
//   messages-main: thingsNow THINGS linkedDesign replyTask answerTask stopTask sendNow takeWaiting
//   paykey-main: keyWaits payWaits
//   pins-main: pinRows
//   projectjobs-main: projectJobs projectJob
//   projects-main: projects projectView projectFile projectAdd projectBack
//   run-main: atRest taskRunners taskLive leftOf leftOut shownFiles taskFilePath
//   screen-main: screenPhone
//   share-main: theirsPic theirsLink theirsCopy
//   shelf-main: shelf
//   signin-main: signedInAt
//   sites-main: look
//   state-main: projectList thereView forThem
//   taskview-main: taskList
//   terminal-main: runsNow runAsk runOut runInTaskTerm runStop runAnswer
//   things-main: videoMain
//   talk-main: talkPhone talkSeen
//   voice-main: phoneVoice voiceScreen
//   workspaces-main: bundle ofPylon
let conns, workspaces, wsOfTask, look, cardsOver, firstOf, thingsNow, taskName, thereView, needsIn, atRest, taskRunners, taskLive,
  leftOf, leftOut, askShown, waitShown, keyWaits, payWaits, signWaits, signedInAt, runsNow, runAsk, runOut, pylon, forThem,
  paneNow, behind, sendPages, devices, shownFiles, taskFilePath, inAtt, staged, ATT_DIR, asks, THINGS, theirsPic, IMG_EXT,
  attachThumb, videoMain, apps, linkedDesign, file, shelf, bundle, projects, theirsLink, theirsCopy, pastList, needsPastNow,
  taskList, stepsNow, runInTaskTerm, runStop, runAnswer, offMay, screenPhone, replyTask, attachMove, answerTask, answeredHere,
  answer, stopTask, sendNow, takeWaiting, attachPut, phoneVoice, voiceScreen, trace, ofPylon, projectView, projectJobs, projectJob, projectFile, projectAdd, improve,
  projectBack, agentMake, talkPhone, talkSeen, aiView, aiKey, usageAsk, usageNow, AI_NAME, aiPaused, projectList, pinRows, setupAsks, farAi;
function take(o) {
  ({ conns = conns, workspaces = workspaces, wsOfTask = wsOfTask, look = look, cardsOver = cardsOver, firstOf = firstOf,
    thingsNow = thingsNow, taskName = taskName, thereView = thereView, needsIn = needsIn, atRest = atRest,
    taskRunners = taskRunners, taskLive = taskLive, leftOf = leftOf, leftOut = leftOut, askShown = askShown,
    waitShown = waitShown, keyWaits = keyWaits, payWaits = payWaits, signWaits = signWaits, signedInAt = signedInAt,
    runsNow = runsNow, runAsk = runAsk, runOut = runOut, pylon = pylon, forThem = forThem, paneNow = paneNow, behind = behind,
    sendPages = sendPages, devices = devices, shownFiles = shownFiles, taskFilePath = taskFilePath, inAtt = inAtt,
    staged = staged, ATT_DIR = ATT_DIR, asks = asks, THINGS = THINGS, theirsPic = theirsPic, IMG_EXT = IMG_EXT,
    attachThumb = attachThumb, videoMain = videoMain, apps = apps, linkedDesign = linkedDesign, file = file, shelf = shelf,
    bundle = bundle, projects = projects, theirsLink = theirsLink, theirsCopy = theirsCopy, pastList = pastList,
    needsPastNow = needsPastNow, taskList = taskList, stepsNow = stepsNow, runInTaskTerm = runInTaskTerm, runStop = runStop,
    runAnswer = runAnswer, offMay = offMay, screenPhone = screenPhone, replyTask = replyTask, attachMove = attachMove,
    answerTask = answerTask, answeredHere = answeredHere, answer = answer, stopTask = stopTask, sendNow = sendNow, takeWaiting = takeWaiting,
    attachPut = attachPut, phoneVoice = phoneVoice, voiceScreen = voiceScreen, trace = trace, ofPylon = ofPylon,
    projectView = projectView, projectJobs = projectJobs, projectJob = projectJob, projectFile = projectFile, projectAdd = projectAdd, improve = improve, projectBack = projectBack,
    agentMake = agentMake, talkPhone = talkPhone, talkSeen = talkSeen, aiView = aiView, aiKey = aiKey, usageAsk = usageAsk,
    usageNow = usageNow, AI_NAME = AI_NAME, aiPaused = aiPaused,
    projectList = projectList, pinRows = pinRows,
    setupAsks = setupAsks, farAi = farAi } = o);
}

/* What a phone may see and do (phone.js): conversations the left panel lists, and their cards. */
const phoneMay = (id) => { const t = conns.task(id); return t && !t.hidden && !t.archived && !t.improve && workspaces.list().some((w) => w.id === wsOfTask(t)) ? t : null; };
const phoneMark = (id) => { const c = conns.get(id), l = c && look(c); return l ? { letter: l.letter, color: l.color, fg: l.fg } : null; };
// (go: its row opens its conversation, when a phone may see that.)
const setupsGo = (t) => Object.fromEntries(Object.entries(setupAsks.setupsIn(t)).map(([id, x]) => [id, Object.assign(x, { go: !!phoneMay(id) })]));
function phoneTask(id) {
  { const t = phoneMay(id); if (t && t.there) return Object.assign({}, t, { cards: cardsOver(t), first: firstOf(t), live: null, left: null, leftOut: () => '', needsIn: null, thingNow: thingsNow(t), key: null, pay: null, signin: null, runs: {}, runAsk: null, outOf: () => '', guide: null, name: taskName(t) }, thereView(t)); }
  const t = phoneMay(id), near = t && needsIn(t), w = (W) => ((t.status === 'needs' || atRest(t)) && W.get(id)) || null;
  return t && Object.assign({}, t, { name: taskName(t), first: firstOf(t), working: !!(taskRunners.get(id) || {}).busy, compacting: ((r) => (r && r.busy && r.compacting) || 0)(taskRunners.get(id)), live: taskLive.get(id) || null, left: leftOf(id), leftOut: (x) => leftOut(id, x), ask: askShown(id), needsIn: near, setups: setupsGo(t), cards: cardsOver(t, near), key: waitShown(keyWaits, t), pay: waitShown(payWaits, t),
    signin: w(signWaits) && { id: w(signWaits).id, mac: w(signWaits).card.mac || '', title: w(signWaits).card.title, name: w(signWaits).key.name, code: w(signWaits).key.code, went: !!w(signWaits).key.went, page: !!signPage(w(signWaits)), acts: signActs(w(signWaits)), chrome: w(signWaits).card.buttons.some((b) => b.id === 'chrome' && b.primary), at: phoneMark(w(signWaits).key.conn), going: !!w(signWaits).key.going }, signedIn: signedInAt.get(id) || 0, thingNow: thingsNow(t), runs: runsNow(t), runAsk: runAsk(id), outOf: (cmd, said) => runOut(id, cmd, said), guide: t.status === 'needs' && pylon ? ((g) => g && Object.assign({}, g, { at: phoneMark(g.conn) }))(pylon.guideOf(id)) : null, site: phoneSite(t),
    ai: aiView().find((v) => v.agent === aiKey(t)) || null, paused: aiPaused(t) }, forThem(t));
}
// The page of a sign-in that waits: its tab, or the window it opened last ("Continue with Google").
function signPage(w) {
  let t = w && !w.card.noPage && w.key && w.key.tab;
  if (!t || t.wc.isDestroyed()) return null;
  for (let n = 0, x; n < 5 && (x = SCR.here.tabs.all().filter((y) => y.opener === t && !y.wc.isDestroyed()).pop()); n++) t = x;
  return t;
}
const signActs = (w) => (w && signPage(w) ? w.card.buttons.filter((b) => ['fill', 'google', 'page-done'].includes(b.id)).map((b) => ({ id: b.id, label: b.label })) : []);
// The website a conversation is on now: the one its agent used last in this turn, or the one it waits for the user on.
function phoneSite(t) {
  if (!['running', 'needs'].includes(t.status) || !pylon) return null;
  const g = pylon.guideOf(t.id), s = !g && t.status === 'needs' && signPage(signWaits.get(t.id));
  if (s) { const w = signWaits.get(t.id); return { tab: s, conn: w.key.conn, name: w.key.name }; }
  const l = g ? [g.tab] : SCR.here.tabs.all().filter((x) => x.conn && x.usedBy && x.usedBy.task === t.id && x.usedBy.at >= (t.turnAt || 0) && !x.wc.isDestroyed()).sort((a, b) => b.usedBy.at - a.usedBy.at);
  const c = l[0] && !l[0].wc.isDestroyed() && conns.get(l[0].conn);
  return c && c.kind === 'web' ? { tab: l[0], conn: c.id, name: c.name, host: hostOf(l[0].wc.getURL()).replace(/^www\./, '') } : null;
}
const drawnHere = (t) => (t.away || tabs.active === t || paneNow() === t ? SHUT.draws(SCR.here.win) : SCR.here.run(() => behind(t)));
const PAGES_SEEN = PP.pages({ tab: phoneSite, awake: drawnHere, guide: (id) => pylon.guideOf(id), signin: (id) => { const w = signWaits.get(id); return w ? { id: w.id, tab: w.key.tab, page: signPage(w), name: w.key.name, went: (on) => { w.key.went = on ? Date.now() : 0; sendPages('tasks', null); } } : null; }, said: (t) => { t.touched = Date.now(); }, mac: () => devices.name() });
// What's shown in a conversation, by where it is there (at: its step, a queued message's id, or the first message), never by a path.
const phoneAt = (t, at) => (at === 'p' ? { files: t.attached } : at[0] === 'q' ? (t.queue || []).concat(t.news || []).find((m) => 'q' + m.id === at) : (t.steps || [])[Number(at)]) || null;
// A file of it: { file, root: the folder it must really be in, below which nothing is a link }.
function phoneFile(t, s, n) {
  if (s.kind === 'files') { const p = shownFiles(t).some((f) => f.name === (s.names || [])[n]) ? taskFilePath(t.id, s.names[n]) : ''; return p ? { file: p, root: path.dirname(pylon.taskDir(t.id)) } : null; }
  const p = inAtt((s.files || [])[n]);
  return p ? { file: p, root: staged(p) ? ATT_DIR : path.dirname(path.dirname(path.dirname(p))) } : null;
}
// Opened for a phone. Pylon reads it, not the agent whose folder it's in: it must be the file itself, checked
// on the one that was opened, so one swapped for a link meanwhile isn't read. fn(fd, size); from here on only what was read is used.
function phoneOpen({ file, root }, fn) {
  const gone = () => { throw new Error('That isn’t there any more.'); };
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch (e) { gone(); }
  try {
    const st = fs.fstatSync(fd), at = path.join(KEEP.real(root), path.relative(root, file));
    if (!st.isFile() || KEEP.real(file) !== at) gone();
    const is = fs.lstatSync(at);
    if (is.ino !== st.ino || is.dev !== st.dev) gone();
    return fn(fd, st.size);
  } finally { fs.closeSync(fd); }
}
// A copy of it in a folder of Pylon's own, for what can only read a path (pictures, sheets); gone after.
async function phoneCopy(x, fn) {
  const dir = fs.mkdtempSync(path.join(app.getPath('userData'), 'phone-'));
  try {
    const to = path.join(dir, 'file' + path.extname(x.file).toLowerCase());
    phoneOpen(x, (fd, size) => { if (size > 50 * 1024 * 1024) throw new Error(`It’s over 50 MB. Open it on ${devices.name()}.`); fs.writeFileSync(to, fs.readFileSync(fd)); });
    return await fn(to);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// A picture on a card that waits there: an answer's (its number), or of what it's about. → its thing
function phoneCard(id, q, n, about) {
  const x = phoneMay(id) && asks.one(id, String(q)), o = x && !about && (x.options || [])[n];
  return !x ? null : about ? (x.things || [])[n] || ((x.files || [])[n] && { kind: 'path', path: x.files[n] }) || null : o && o.pic ? { kind: 'pic', pic: o.pic, title: o.label } : null;
}
async function phonePic(id, at, n, what, big) {
  if (what === 'answer' || what === 'about') { const x = phoneCard(id, at, n, what === 'about'); return (x && x.pic && THINGS.pic(x.pic, big)) || ''; }
  const t = phoneMay(id), s = t && phoneAt(t, at);
  if (!s) return '';
  if (what === 'thing') { const x = (s.things || [])[n]; return (x && x.pic && (t.there ? await theirsPic(t, x.pic) : THINGS.pic(x.pic))) || ''; }
  const x = phoneFile(t, s, n);
  return x && IMG_EXT.test(x.file) ? phoneCopy(x, (f) => attachThumb(f, big ? 2000 : 640, false)) : '';
}
// One of them, looked at (phone-view.js). what: a thing, a file, or a link to a design in the words there (to).
const lent = new Map(); // PDFs being drawn: their address → what's in them
const VIEW = { csp: withCsp, partition: PARTITION, picture: (f) => attachThumb(f, 2000, false), copy: phoneCopy, lend: (f) => { const k = crypto.randomBytes(16).toString('hex'); lent.set(k, f); return 'browser://file/lent/' + k; }, unlend: (u) => lent.delete(u.split('/').pop()),
  cover: (ws, item) => videoMain().cover(ws, item), app: async (ws, cmd, part) => { const { files } = await apps.shot(ws, cmd, 480, null), n = Math.min(part, files.length - 1); try { return { src: 'data:image/png;base64,' + fs.readFileSync(files[n]).toString('base64'), part: n, parts: files.length }; } finally { for (const f of files) fs.unlinkSync(f); } } };
// Pinned in the left panel: what a phone can open of it. A folder it can't yet, so that isn't listed there.
const phonePins = () => pinRows().filter((x) => x.look !== 'folder');
function pinSeen(key) {
  const p = phonePins().find((x) => x.key === key), [kind, ws, ...item] = key.split('|'), d = new Date();
  if (!p) throw new Error('That isn’t pinned any more.');
  return kind === 'calendar' ? { kind: 'event', ws, store: THINGS.store('event', ws), item: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, name: p.name, mac: devices.name() } : thingSeen({ kind, ws, item: item.join('|'), title: p.name });
}
// in: a picture or file in a note that's seen there (note-files.js).
function phoneSeen(id, a) {
  const x = phoneThing(id, a);
  if (!a.in) return x;
  const f = x.kind === 'note' && NP.fileIn(x.store, x.item, a.in);
  if (!f) throw new Error('That isn’t there any more.');
  return { kind: 'file', file: f, name: NP.nameIn(x.store, x.item, a.in), root: x.store.dir };
}
function phoneThing(id, a) {
  if (a.pin) return pinSeen(a.pin);
  const t = phoneMay(id), card = ['answer', 'about'].includes(a.what), s = t && !card && phoneAt(t, a.at), gone = () => { throw new Error('That isn’t there any more.'); };
  if (!s && !card) gone();
  if (t && t.there && ['link', 'thing'].includes(a.what)) gone(); // (phoneThere)
  if (a.what === 'link') {
    if (!(s.kind === 'text' || s.kind === 'sent' || s.from) || !String(s.text || '').includes(`](design:${a.to})`)) gone(); // (an agent's words, not the user's)
    const { D, d, b } = linkedDesign(t, a.to);
    return { kind: 'design', store: D, item: d.item, board: b && !a.turned ? b.id : '' };
  }
  const on = card && (phoneCard(id, a.at, a.n, a.what === 'about') || gone());
  if (on && on.kind === 'path') { const f = inAtt(on.path); return f ? { kind: 'file', file: f, name: path.basename(f), root: path.dirname(path.dirname(path.dirname(f))) } : gone(); }
  if (on && on.kind === 'pic') { const f = THINGS.kept(on.pic, true); return f ? { kind: 'file', file: f, name: on.title, root: file('sent') } : gone(); }
  if (!on && a.what !== 'thing') { const f = phoneFile(t, s, a.n); return f ? Object.assign({ kind: 'file', name: path.basename(f.file) }, f) : gone(); }
  return thingSeen(on || (s.things || [])[a.n]);
}
function thingSeen(x) {
  const gone = () => { throw new Error('That isn’t there any more.'); };
  if (!x || !workspaces.get(x.ws)) gone();
  if (x.kind === 'doc' || x.kind === 'shown') {
    const y = shelf().get(`${x.kind}|${x.ws}|${x.item}`), p = y && (x.kind === 'doc' ? KN.docFile(bundle(x.ws).files, x.item) : taskFilePath(y.task, y.item.slice(y.task.length + 1)));
    return p && fs.existsSync(p) ? { kind: 'file', file: p, name: path.basename(p), root: KN.inProject(x.item) ? projects().store(KN.inProject(x.item).id).dir : x.kind === 'doc' ? bundle(x.ws).files.dir : path.dirname(pylon.taskDir(y.task)) } : gone();
  }
  if (['arch', 'gone'].includes(THINGS.now(x).state)) throw new Error(THINGS.now(x).state === 'arch' ? `It’s in the archive. Bring it back on ${devices.name()}.` : 'That isn’t there any more.');
  return { kind: x.kind, ws: x.ws, store: THINGS.store(x.kind, x.ws), item: x.item, name: x.title, mac: devices.name() };
}
const phoneView = async (id, a) => { const t = phoneMay(id); return PV.view(t && t.there && ['link', 'thing'].includes(a.what) ? await phoneThere(t, a) : phoneSeen(id, a), a.part, a.want, VIEW); };
// Something of someone else's agent, on the phone: the same copy, or the same line why not.
async function phoneThere(t, a) {
  const s = phoneAt(t, a.at), on = s && a.what === 'link' && s.kind === 'text' && String(s.text || '').includes(`](design:${a.to})`) ? theirsLink(t, a.to) : null, k = on ? on.k : s && a.what === 'thing' && (s.things || [])[a.n] ? s.things[a.n].item : '';
  if (!k) throw new Error('That isn’t there any more.');
  const { x, c } = await theirsCopy(t, k);
  if (!c) throw new Error(THEIRS.line(x, x.from));
  if (a.in) { const y = c.kind === 'note' && c.files.get(a.in); if (!y || !y.data) throw new Error(y ? `It opens only on ${x.from}’s Mac.` : 'That isn’t there any more.'); return { kind: 'data', name: y.name, src: y.data }; }
  const store = THEIRS.store(c), b = on && on.board && !a.turned && c.kind === 'design' ? store.boardOf('', on.board) : null;
  return { kind: c.kind, store, item: `${t.id}|${k}|${x.at}`, name: c.title, board: b ? b.id : '' };
}
// A file that opens on the phone itself: a piece of it at a time.
function phoneBytes(id, a) {
  const x = phoneSeen(id, a);
  if (x.kind !== 'file') throw new Error('That isn’t there any more.');
  return phoneOpen(x, (fd, size) => phonePiece(fd, size, a.from));
}
function phonePiece(fd, size, from) {
  const b = Buffer.alloc(Math.max(0, Math.min(600 * 1024, size - from)));
  if (size > 50 * 1024 * 1024) throw new Error(`It’s over 50 MB. Open it on ${devices.name()}.`);
  fs.readSync(fd, b, 0, b.length, from);
  return { size, d: b.toString('base64') };
}
// A sound for a phone, which plays it in the conversation. from under 0: how long it is and its shape; else a piece
// of a small copy of it.
const soundFor = new Map(); // the last few small copies
async function phoneSound(id, a) {
  const x = phoneSeen(id, a);
  if (x.kind !== 'file' || !IS_SOUND.test(x.file)) throw new Error('That isn’t there any more.');
  const k = phoneOpen(x, (fd, size) => `${x.file}|${size}|${fs.fstatSync(fd).mtimeMs}`);
  if (a.from < 0) return phoneCopy(x, (f) => SHAPE.shapeOf(f, k));
  if (!soundFor.has(k)) { const p = phoneCopy(x, SHAPE.small); soundFor.set(k, p); p.catch(() => soundFor.delete(k)); if (soundFor.size > 4) soundFor.delete(soundFor.keys().next().value); }
  const { data, type } = await soundFor.get(k);
  return { size: data.length, type, d: data.subarray(a.from, a.from + 600 * 1024).toString('base64') };
}
// How much of each AI's plan is used, as Settings shows it, and no more of what's known. ask: its sheet opened, so they're asked
// again (it answers at once with what's known; the rest comes by itself).
const limitsPhone = (ask) => Object.entries(ask ? usageAsk() : usageNow()).map(([ai, x]) => ({ ai, name: AI_NAME[ai], rows: limitsOf(x) })).filter((x) => x.rows.length);
// (far: the AI it waits to be signed in to, on a server; its card only for the one on show.)
const withFar = (t, far = t && farAi.of(t), card) => (far ? Object.assign(t, { far: card ? farAi.card(far) : { ai: far, name: AI_NAME[far] } }) : t);
// The user's cloud on a phone, as this Mac's own pages show it.
const phoneCloud = () => new PhoneCloud({ page: ACCOUNT.cloudPage, pageDo: ACCOUNT.cloudPageDo, side: ACCOUNT.cloudSide, aiPage: ACCOUNT.cloudAiPage, mine: () => ACCOUNT.mine(), mineDo: (a) => ACCOUNT.mineDo(a),
  mac: () => devices.name(), project: ACCOUNT.projectOf, changed: () => devices.phones.cloud() });
const forPhones = () => ({
  cloud: phoneCloud(),
  ai: { needs: () => farAi.needs(phoneMay), opened: farAi.opened, code: farAi.code },
  name: () => devices.name(), spaces: () => workspaces.list().map((w) => ({ id: w.id, name: w.name })),
  past: (a) => pastList(a.before, a.n), pastNew: () => (needsPastNow() ? needsPastNow().newest() : ''),
  rows: () => taskList().map((r) => Object.assign(r, { name: r.title, task: withFar(phoneTask(r.id)) }, (r.status !== 'needs' || r.setup) && runAsk(r.id) ? { status: 'needs', waiting: 'command', setup: '' } : r.far && !r.setup ? { status: conns.task(r.id).status, paused: aiPaused(conns.task(r.id)) } : {})).filter((r) => r.task), task: (id, card) => withFar(phoneTask(id), undefined, card), steps: stepsNow,
  run: { start: (id, cmd, said) => runInTaskTerm(phoneMay(id), cmd, said, true), stop: runStop, answer: runAnswer, out: runOut },
  off: offMay, say: (id, text, files, mid) => { const t = phoneMay(id) || offMay(id); if (t) screenPhone(t); return replyTask(t, text, attachMove(t, files), mid ? { mid } : undefined); },
  answer: (id, a, phone) => answerTask(Object.assign({ id }, a), phone), asked: (id, q) => { const x = asks.one(id, q); return !!x && x.type === 'question'; },
  decline: (id, q, phone) => { for (const W of [keyWaits, payWaits, signWaits]) if (q && W.one(id, q)) { answeredHere(id, q, phone); answer(q, 'stop'); return true; } return true; },
  stop: (id) => stopTask(id), now: (id, qid) => sendNow(id, qid),
  seen: (id) => { const t = phoneMay(id); if (t && t.unseen) conns.updateTask(id, { unseen: false }); },
  save: (name, type, data) => attachPut({ name, type, data }), pic: phonePic, view: phoneView, bytes: phoneBytes, sound: phoneSound,
  voice: (who, a) => phoneVoice(who, a), limits: limitsPhone, talk: talkPhone, looked: () => { voiceScreen(); talkSeen(); }, noKeys: (tap) => trace('phone', tap ? `tap: ${tap}` : 'the message box was tapped and no keyboard came: a new box'),
  projects: projectList, pins: phonePins,
  project: {
    look: async (id, rel) => { const [v, jobs] = await Promise.all([projectView(id, rel), projectJobs(id)]); return v && Object.assign(v, { versions: v.versions.slice(0, 100), jobs }); },
    job: (id, job) => projectJob(id, job),
    bytes: (id, rel, from) => { const f = projectFile(id, rel); if (!f) throw new Error('That isn’t there any more.'); return phoneOpen({ file: f, root: projects().store(id).dir }, (fd, size) => phonePiece(fd, size, from)); },
    add: (id, paths, rel) => projectAdd(id, paths, rel),
    back: (id, to) => { const p = projects().get(id); if (!p || p.archived) throw new Error('That project isn’t there any more.'); if (ofPylon(p)) return improve.takeBack(to, { who: 'You' }); return projectBack(p, to, 'You'); },
    agent: (id, name, about) => { const p = projects().get(id); if (!p || p.archived) throw new Error('That project isn’t there any more.'); return { id: agentMake({ ws: p.ws, name, about, project: p.id, quiet: true }).id }; },
  },
  // Files written with here, for a message to another Mac that's off (there.js).
  files: { put: attachPut, mine: (f) => !!f && typeof f === 'string' && !!staged(f), thumb: attachThumb,
    save: async (a) => { const f = attachPut(a), image = IMG_EXT.test(f); return { path: f, name: path.basename(f), size: fs.statSync(f).size, image, thumb: image ? await attachThumb(f) : '' }; } },
  takeBack: async (id, mid) => { const t = phoneMay(id), m = t ? await takeWaiting(id, mid) : null; return m && Object.assign(m, { files: (m.files || []).map((f) => path.basename(f)) }); },
  livePage: (id) => { const t = phoneMay(id); return t && t.status === 'needs' ? PAGES_SEEN.live(id) : null; },
  far: () => devices.home.far, touched: (t) => { t.touched = t.phoneAt = Date.now(); },
  signAct: (id, q, act) => {
    const w = signWaits.one(id, q); if (!w || !signActs(w).some((b) => b.id === act)) return {};
    if (act === 'page-done') { answer(w.id, act); return {}; }
    if (w.key.going) return {};
    w.key.going = true; sendPages('tasks', null);
    return w.key[act === 'google' ? 'google' : 'signIn']().then((why) => (why ? { why } : {})).finally(() => { w.key.going = false; sendPages('tasks', null); });
  },
  page: (id, does, a) => (does === 'look' ? PAGES_SEEN.look(phoneMay(id), a) : PAGES_SEEN[does](id, a)),
});

module.exports = { take,
  phoneMay, phoneTask, drawnHere, PAGES_SEEN, phoneOpen, lent, phonePiece, forPhones };
