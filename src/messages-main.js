'use strict';
const os = require('os');
const OUT = require('./ai-out');
const SV = require('./services');
const { inWs } = require('./connections');
const crypto = require('crypto');
const AS = require('./assistant');
const LEAN = require('./lean');
const BEGUN = require('./begun');
const TH = require('./things');
const { ran } = require('./ran');
const fs = require('fs');
const KEEP = require('./keep');
const { nativeImage } = require('electron');
const path = require('path');
const KN = require('./kinds');
const JOBS = require('./jobs');
const SHARE = require('./shared');
const { small } = require('./small');
const { safely } = require('./typed-secret');
const NEEDS = require('./needs');
const MOVING = require('./moving');
const { News } = require('./news');
const { file } = require('./ground');
const { mayTake } = require('../ui/pages/offline');
const { picture } = require('./convert');
// Handed in (main.js, give):
//   agents-main: offMay AGENTS
//   ai-main: aiOf
//   asks-main: takeBack cardsWait restsOn signWaits answer asks closed askedSaid saidOn askShown answeredHere hideKeys dropAsk
//     keepOk lateSaid cardBack passedBack keepSoon
//   attach-main: attachLines ATT_DIR IMG_EXT attachSent attachedDir attachMove
//   ground: cmdScope AGENT_LABEL wsNow pushState trace wsOfTask taskName isQuitting sendPages
//   guests-main: sameOne personOf guestOn
//   hooks-main: userWrote
//   instructions-main: setupPrompt shortNote sysAgain sysGiven
//   made-main: liveCards
//   main: conns workspaces settings visits pylon projJobs setupAsks
//   paykey-main: keyWaits payWaits
//   projects-main: projects
//   run-main: taskRunners runTask isBusy busyTask
//   shelf-main: shelf
//   sites-main: look
//   state-main: thereOn thereFrom thereAsk
//   things-main: shotDesign videoMain
//   workspaces-main: bundle sourcesShut seesEvery wsHome reachFrom jobEnded
let conns, cmdScope, AGENT_LABEL, setupPrompt, workspaces, wsNow, settings, attachLines, pushState, taskRunners, sameOne, personOf, trace,
  visits, thereOn, takeBack, wsOfTask, runTask, shortNote, sysAgain, sysGiven, isBusy, taskName, bundle, ATT_DIR, shotDesign,
  pylon, sourcesShut, videoMain, IMG_EXT, attachSent, attachedDir, thereFrom, seesEvery, wsHome, reachFrom, jobEnded, projects,
  guestOn, busyTask, cardsWait, restsOn, isQuitting, liveCards, shelf, look, offMay, AGENTS, userWrote, signWaits,
  keyWaits, payWaits, answer, asks, aiOf, thereAsk, closed, askedSaid, saidOn, attachMove, askShown, answeredHere, hideKeys,
  dropAsk, sendPages, keepOk, lateSaid, projJobs, cardBack, passedBack, keepSoon, setupAsks;
function take(o) {
  ({ conns = conns, cmdScope = cmdScope, AGENT_LABEL = AGENT_LABEL, setupPrompt = setupPrompt, workspaces = workspaces, wsNow = wsNow,
    settings = settings, attachLines = attachLines, pushState = pushState, taskRunners = taskRunners, sameOne = sameOne,
    personOf = personOf, trace = trace, visits = visits, thereOn = thereOn, takeBack = takeBack, wsOfTask = wsOfTask,
    runTask = runTask, shortNote = shortNote, sysAgain = sysAgain, sysGiven = sysGiven, isBusy = isBusy, taskName = taskName,
    bundle = bundle, ATT_DIR = ATT_DIR, shotDesign = shotDesign, pylon = pylon, sourcesShut = sourcesShut, videoMain = videoMain,
    IMG_EXT = IMG_EXT, attachSent = attachSent, attachedDir = attachedDir, thereFrom = thereFrom, seesEvery = seesEvery,
    wsHome = wsHome, reachFrom = reachFrom, jobEnded = jobEnded, projects = projects, guestOn = guestOn, busyTask = busyTask,
    cardsWait = cardsWait, restsOn = restsOn, isQuitting = isQuitting, liveCards = liveCards,
    shelf = shelf, look = look, offMay = offMay, AGENTS = AGENTS, userWrote = userWrote, signWaits = signWaits,
    keyWaits = keyWaits, payWaits = payWaits, answer = answer, asks = asks, aiOf = aiOf, thereAsk = thereAsk, closed = closed,
    askedSaid = askedSaid, saidOn = saidOn, attachMove = attachMove, askShown = askShown, answeredHere = answeredHere,
    hideKeys = hideKeys, dropAsk = dropAsk, sendPages = sendPages, keepOk = keepOk, lateSaid = lateSaid, projJobs = projJobs,
    cardBack = cardBack, passedBack = passedBack, keepSoon = keepSoon,
    setupAsks = setupAsks } = o);
}

function taskPrompt(task, text, first, shown) {
  // Switched to another agent: the new one starts its own conversation, with the old one's in brief.
  // Or its own conversation is gone (cleared by the agent after a while, or it never started): the same.
  const now = conns.task(task.id) || task;
  const ho = !first && !(now.kind === 'agent' && !now.steps.some((x) => x.kind === 'text')) && (now.handoff || (!now.session && AGENT_LABEL[now.agent || 'claude'])); // a new agent's first message isn't a hand-over
  if (ho) {
    // sendQueued appends the whole batch to steps before this call. Plain user
    // messages are already in the current prompt. Keep attributed or rewritten
    // messages in history as before, and never infer a batch from text alone.
    const history = now.steps.filter((x) => (x.kind === 'you' || x.kind === 'text') && x.text);
    const batch = Array.isArray(shown) && shown.length > 1 && shown.every((m) =>
      m.text && !m.from && !m.who && !m.by && !m.full && !m.files?.length) &&
      text.endsWith(shown.map((m) => m.text).join('\n\n')) &&
      shown.every((m, i) => {
        const step = history[history.length - shown.length + i];
        return step?.kind === 'you' && step.text === m.text && !step.from && !step.who;
      });
    // Keep the original 60-message window start. Backfilling older messages can cost more than the duplicates.
    const said = history.slice(-61, batch ? -shown.length : -1)
      .map((x) => `${x.kind === 'you' ? (x.from ? 'From ' + x.from.name : x.who ? `${x.who.name} (a guest)` : 'User') : ho}: ${String(x.text).slice(0, 3000)}`).join('\n\n');
    return taskPrompt(task, `${now.handoff ? `[The user switched this task to you from ${ho}.` : '[Your earlier conversation of this task is gone, so you begin a new one.'} What was said so far (its files are in your working folder):]\nUser: ${String(task.prompt || '').slice(0, 20000)}\n\n${said.length > 60000 ? '…' + said.slice(-60000) : said}\n\n${now.turnOf ? '[Now:]' : '[Now the user says:]'}\n${text}`, true);
  }
  if (!first) return text;
  const sc = task.setup && conns.get(task.connId);
  if (sc) return setupPrompt(sc) + '\n\n' + text;
  const kind = (c) => (c.kind === 'web' ? 'a website' : c.kind === 'api' ? 'an API' : 'an SSH host');
  const picked = [task.connId].concat(task.mentions).filter((id, i, all) => id && all.indexOf(id) === i).map((id) => conns.get(id)).filter(Boolean);
  const lines = [];
  if (workspaces.list().length > 1 && !task.assistant) { const w = workspaces.of(task.ws); lines.push(`[This task is in the workspace “${w.name}” (its folder: ${workspaces.dir(w.id).replace(os.homedir(), '~')}). It uses that workspace's connections and apps only.]`); }
  if (picked.length) lines.push(`[The user named ${picked.length === 1 ? 'this connection' : 'these connections'} for the task: ${picked.map((c) => `“${c.name}” (pyl name: ${c.id}, ${kind(c)})`).join(', ')}. Start with: ${picked.map((c) => `pyl memo ${c.id}`).join(', ')}]`);
  // A website the user named whose service has an API: the API is said too, to use first.
  const svcs = SV.services(conns.list().filter((c) => inWs(c, task.ws || wsNow())), settings.get('svcNames'));
  for (const c of picked.filter((x) => x.kind === 'web')) {
    const g = svcs.get(SV.serviceOf(c));
    const extra = g ? g.members.filter((m) => m.kind === 'api' && !picked.includes(m)) : [];
    if (extra.length) lines.push(`[${g.name} has ${extra.length === 1 ? 'an API' : 'APIs'} too: ${extra.map((m) => `${m.id} (pyl memo ${m.id})`).join(', ')}. Use ${extra.length === 1 ? 'it' : 'them'} for what ${extra.length === 1 ? 'it covers' : 'they cover'}, and the website for the rest.]`);
  }
  lines.push(picked.length ? '[Any other connection or app can be used too: pyl list]' : '[Find the connections and apps this needs: pyl list, or pyl list <words>]');
  return lines.join('\n') + '\n\n' + text;
}
// shown: what the person's message shows, when the agent gets more than they wrote (a pointed-at
// part of an app: { text, on }).
// Messages the person sends while the task works wait on the task (its queue), shown under the
// conversation with Send now. When the turn ends they go together, as one message; Send now stops
// the turn and sends that one (and those before it) at once.
const sendNowAt = new Map(); // task id → the queued message Send now was pressed on, while it stops
// What the agent gets for a queued message: in full when it's more than it shows (who sent it, a
// command's output), else the words and the files with it.
const queuedText = (m) => m.full || (m.files && m.files.length ? (m.text || 'See the attached files.') + '\n\n' + attachLines(m.files) : m.text);
// /compact and the like: only a command with nothing before it, so it has a turn of its own.
const isCommand = (m) => /^\/[\w:-]+(\s|$)/.test(queuedText(m));
// What was written after one waits for it: "/compact", then "now do X".
const beforeCommand = (l) => { const i = l.findIndex(isCommand); return i < 0 ? l : l.slice(0, i); };
function queueReply(task, text, files, more) {
  toQueue(task.id, Object.assign({ text, files }, more));
  return true;
}
// A message taken in is on disk before whoever sent it hears so: it isn't lost, whatever happens to Pylon next.
function saveNow() { try { conns.flushTasks(); } catch (e) { console.error('Saving tasks:', e.message); conns.saveTasks(); } }
// Those between agents that only inform (news.js).
const NEWS = new News({ tasks: () => conns.tasks, task: (id) => conns.task(id), set: (id, what) => conns.updateTask(id, what), save: () => { saveNow(); pushState(); }, busy: (id) => busyTask(id),
  person: (m) => personOf(m), same: (a, b) => sameOne(a, b), think: small, watch: (f) => conns.on('tasks', f), beside: (a, b) => !!conns.task(a) && wsOfTask(conns.task(a)) === wsOfTask(conns.task(b)), queue: (id, m) => toQueue(id, m), send: (id) => sendQueued(id), near: (id) => queueNow(id), first: (id) => sendNowAt.get(id),
  only: (m, id) => { if (m.job) projJobs.informs(m.job, m.from.id, id); }, closing: () => isQuitting(), trace: (...a) => trace(...a) });
// Every message that waits for an agent at work goes in here.
function toQueue(id, m) {
  conns.updateTask(id, { queue: ((conns.task(id) || {}).queue || []).concat([Object.assign({ id: crypto.randomBytes(4).toString('hex'), at: Date.now() }, m)]) });
  saveNow();
  pushState();
  queueNow(id);
  stepAside(id);
}
// The user's message doesn't wait for a command that's running: that goes to the background, and the
// agent reads the message now (takeInbox). One that waits for the user too: its card stays open. So does a word from
// whoever's question this turn is on, which may be that it needs no answer.
const asideT = new Map();
function stepAside(id) {
  const r = taskRunners.get(id), t = conns.task(id);
  if (!t || !r || !r.busy || !r.aside || !beforeCommand((t.queue || []).filter((m) => goesIn(m, t.turnOf))).some((m) => (m.from ? t.status === 'needs' && (t.steps || []).some((s) => s.asks && s.kind === 'you' && s.from.id === m.from.id && s.at >= t.turnAt - 1000) : !m.by && sameOne(personOf(m), t.turnOf)))) return;
  if (r.aside()) trace('aside ' + id, 'a command went to the background for a message');
  clearTimeout(asideT.get(id)); asideT.set(id, setTimeout(() => stepAside(id), 2000));
}
// Its agent only waits for a command of its own in the background, which may take hours: what's queued
// goes now: straight in, or (an agent that can't be told) by stopping it, which it hears.
function queueNow(id) {
  const r = taskRunners.get(id), q = ((conns.task(id) || {}).queue || []).filter((m) => !NEWS.still(m)); // (what only informs waits for its next step)
  if (!r || !(r.idle || r.hears) || r.stopped || !q.length) return;
  // (One that isn't for this turn, an Assistant's from another workspace, waits for its end.)
  if (r.hears) { const text = takeInbox(id, true); if (text) r.tell(text); return; }
  // (Stopping it ends what runs in the background: for the user, or whoever's it all is.)
  const t = conns.task(id), m = q.filter((x) => !x.alone && (!personOf(x) || mayStop(t, personOf(x)))).pop();
  if (!m) return;
  sendNowAt.set(id, m.id);
  r.stop(true);
}
function sendNow(id, qid) {
  { const t = conns.task(id); if (t && t.there) return visits.now(t, qid); }
  NEWS.now(id, qid);
  if (!((conns.task(id) || {}).queue || []).some((m) => m.id === qid)) return false; // it went already (a second tap)
  const r = taskRunners.get(id);
  if (r && r.busy) { const t = conns.task(id); if (!sameOne(personOf(t.queue.find((m) => m.id === qid)), t.turnOf)) return false; sendNowAt.set(id, qid); r.stop(true); return true; } // (never into someone else's turn: nobody's work is cut into)
  return sendQueued(id, qid);
}
// One that waits, taken back → { text, files }; null: it went, or its agent has it already.
function takeWaiting(id, qid) {
  const t = conns.task(id);
  if (t && t.there) return visits.takeBack(t, qid);
  const m = ((t && t.queue) || []).find((x) => x.id === qid), has = handedOf(id), h = has[qid];
  if (!m || !mayTake(m) || sendNowAt.get(id) === qid || (h && (h.got || h.from || Date.now() - h.at <= HOOK_MS))) return null;
  delete has[qid];
  const queue = t.queue.filter((x) => x !== m), ai = aiOf(t), over = ai && !queue.length && ai.tasks.get(id) === 'queue';
  if (over) ai.tasks.delete(id); // (only this waited for its AI)
  conns.updateTask(id, Object.assign({ queue }, over && t.status === 'waits' ? { status: 'done', waiting: '' } : {}));
  saveNow();
  pushState();
  return { text: m.text, files: m.files || [] };
}
// (Its yeses not used yet go with it: the user wants it to stop.)
// by: who stopped it, when it's a guest.
function stopTask(id, by) { const th = conns.task(id); if (th && !th.there) conns.updateTask(id, { stopBy: by || '' }); if (th && th.there) return thereOn(th) ? visits.stop(th) : false; takeBack(id); const r = taskRunners.get(id); if (r && r.busy) r.stop(); else { const was = (conns.task(id) || {}).status; conns.updateTask(id, { status: 'stopped' }); asksOver(id); if (['needs', 'waits', 'running'].includes(was)) { tellConnected(conns.task(id)); jobOver(id); } } return true; }
// Whose turn a message may be in: its own person's. (Pylon's own notes go with anyone's.)
const anyones = (m) => m.by === 'pylon' && m.forWho === undefined; // (Pylon's own word, unless it says whose: null is the user's)
const goesIn = (m, who) => anyones(m) || sameOne(personOf(m), who);
const firstOne = (l) => personOf(l.find((m) => !anyones(m)));
// The next turn's messages, of the first n that wait: one person's, whose stand together; the others' have a turn of their own after.
function oneAtATime(q, n, upTo) {
  const who = upTo ? personOf(q[n - 1]) : firstOne(q), from = q.findIndex((m) => goesIn(m, who));
  let end = from;
  while (end < n && goesIn(q[end], who)) end++;
  return [q.slice(from, end), q.slice(0, from).concat(q.slice(end))];
}
// A message as its step in the conversation: every way one comes in makes it here. safe: what may be shown of it when what
// was typed is secret; re: the question it answers. read: it came into a turn that was already on.
// (mid: its number where it was written, on a phone, a guest's Pylon or another Mac: there it stands as one that waits till this comes.)
const youStep = (x, read) => ({ kind: 'you', text: x.text, on: x.on, in: !!read, ...(x.mid ? { mid: x.mid } : {}), ...(x.re ? { re: x.re } : {}), ...(x.safe ? { safe: x.safe } : {}), ...(x.files && x.files.length ? { files: x.files } : {}), ...(x.things ? { things: x.things } : {}), ...(x.comments ? { comments: x.comments } : {}), ...(x.from ? { from: x.from } : {}), ...(x.from && x.forWho ? { whose: x.forWho.id } : {}), ...(x.over ? { over: true } : {}), ...(x.news ? { news: true } : {}), ...(x.asks ? { asks: x.asks } : {}), ...(x.back ? { back: true } : {}), ...(x.ans === undefined ? {} : { ans: x.ans }), ...(x.by ? { by: x.by } : {}), ...(x.wait ? { wait: x.wait } : {}), ...(x.job ? { job: x.job } : {}), ...(x.hand ? { hand: true } : {}), ...(x.fresh ? { fresh: true } : {}), ...(x.ran ? { ran: true } : {}), ...(x.who ? { who: x.who } : {}), at: Date.now() });
function sendQueued(id, upTo) {
  if (!upTo && !(taskRunners.get(id) || {}).busy) NEWS.rest(id);
  const t = conns.task(id);
  const q = (t && t.queue) || [];
  const n = upTo ? q.findIndex((x) => x.id === upTo) + 1 : q.length;
  if (!t || n <= 0) return false;
  // Assistant: what the user wrote and what an agent did go in turns of their own (their reach).
  const [may] = t.assistant ? AS.together(q, (m) => AS.reachOf(m, t.reach, wsOfTask(t)), upTo) : oneAtATime(q, n, upTo);
  if ((taskRunners.get(id) || {}).busy) return false; // it goes when that turn ends
  const at = may.findIndex(isCommand), take = at < 0 ? may : may.slice(0, at || 1);
  conns.updateTask(id, { queue: q.filter((m) => !take.includes(m)) });
  const text = take.map(queuedText).join('\n\n');
  runTask(t, text, false, upTo ? take.map((m) => Object.assign({}, m, { now: true })) : take); // (now: it waits for nothing)
  return true;
}
// Queued messages handed to the agent mid-turn (pyl tasks inbox). They stay in the queue until it goes on with
// them (inboxRead), and only then stand in the conversation, as read. A turn that ends before (stopped, or its hook
// ran out of time) leaves them where they were: they go again. So now and then one comes twice, but none is lost.
// Only while its agent is working. idle: its turn only waits for a command in the background, so it may be anyone's now.
// before: they come with a step that's still to be done, so what it does next isn't about them yet.
// Claude Code shows an agent only the start of what a hook hands it over about 10,000 letters: a longer one comes in parts,
// one with each step (from, to: which part), and is read once the last one is.
// Kept with the task (its `handed`: queued message → { n: which handing over, at, told: straight, not by pyl, got: it arrived,
// before, from, to }), for a turn that goes on through a restart of Pylon.
const handedOf = (id) => (conns.task(id) || {}).handed || {};
let handings = Date.now();
const handingsNow = () => handings;
const HOOK_MS = 12000; // (pyl takes no longer than 9 s to hand it over)
const HOOK_MAX = 9000;
const GOES_ON = '\n[It goes on: the rest comes with your next step.]';
// The next part of it that fits, up to the end of a line where there's one near. → its end
function partOf(text, from, room) {
  if (text.length - from <= room) return text.length;
  const most = from + room - GOES_ON.length, nl = text.lastIndexOf('\n', most);
  return nl > most - 2000 && nl > from ? nl + 1 : /[\uD800-\uDBFF]/.test(text[most - 1]) ? most - 1 : most;
}
// A command to an agent that only waits for something in the background: by itself, and what's in the background goes on.
// No step of the agent's says it has read one, so it's off the queue as it's told; the rest goes once it's done (queueNow).
function tellCommand(t, m) {
  const has = handedOf(t.id), q = t.queue, was = t.turnOf || null, now = personOf(m);
  if (q.slice(0, q.indexOf(m)).some((x) => has[x.id])) return ''; // (one before it is still on its way)
  if (!sameOne(now, was)) conns.updateTask(t.id, { jobs: jobOn(t, { said: t.answer || '', status: 'done' }), turnOf: now, alsoOf: [...new Set((t.alsoOf || []).concat((was || {}).id || ''))] });
  conns.updateTask(t.id, { queue: q.filter((x) => x !== m), steps: t.steps.concat([youStep(m, true)]) });
  saveNow();
  trace('inbox ' + t.id, { command: true });
  pushState();
  return queuedText(m);
}
function takeInbox(id, idle, before) {
  const t = conns.task(id), has = handedOf(id);
  const all = ((t && t.queue) || []).filter((m) => { const h = has[m.id]; return !m.alone && !(idle && NEWS.still(m)) && (!h || (!h.got && (!idle || !h.at) && Date.now() - h.at > HOOK_MS)); });
  const ready = mayGo(t, all, idle), may = beforeCommand(ready);
  if (!(taskRunners.get(id) || {}).busy) return '';
  if (idle && ready.length && !may.length) return tellCommand(t, ready[0]);
  const q = [], words = [];
  let room = idle ? Infinity : HOOK_MAX;
  for (const m of may) {
    const text = queuedText(m), from = (has[m.id] || {}).from || 0;
    if (room < Math.min(1000, text.length - from)) break; // (with its next step)
    const to = partOf(text, from, room);
    room -= to - from + 100;
    q.push(m); words.push((from ? '[The message goes on:]\n' : '') + text.slice(from, to) + (to < text.length ? GOES_ON : ''));
    has[m.id] = { n: handings + 1, at: Date.now(), told: !!idle, got: false, before: !!before, from, to };
  }
  const short = idle ? '' : shortNote(id);
  // (Shortened in the middle of a turn: the jobs' names are gone too. No room: with its next turn.)
  const jobs = short ? projJobs.tell(conns.task(id), true, room - 400) : '';
  if (jobs) projJobs.heard(id);
  const say = idle ? '' : short + jobs + sysAgain(id, handings + 1, room - 200 - jobs.length);
  if (!q.length && !say) return '';
  handings++;
  if (!q.length) return say;
  // Asked for in the middle of a turn: this process can't get the tools any more.
  const tools = t.agent === 'claude' && !t.allTools && LEAN.asksForTools(q) ? `\n\n[Pylon: ${LEAN.PUT_AWAY}]` : '';
  conns.updateTask(id, { handed: has });
  saveNow();
  trace('inbox ' + id, { messages: q.length });
  const now = firstOne(q), was = t.turnOf || null, mine = q.some((m) => !m.from && !m.by);
  const moved = idle && q.some((m) => m.by !== 'pylon') && !sameOne(now, was);
  if (moved) conns.updateTask(id, { jobs: jobOn(t, { said: t.answer || '', status: 'done' }), turnOf: now, alsoOf: [...new Set((t.alsoOf || []).concat((was || {}).id || ''))] });
  return say + (moved && mine ? again(was, now) : '') + words.join('\n\n') + tools;
}
// The agent asked for the tools that are put away (pyl tools workflow): they come with a turn of their own, right after this one.
function agentTools(id) {
  const t = conns.task(id);
  if (!t || t.agent !== 'claude') return 'Only an agent on Claude Code has these tools.';
  const r = taskRunners.get(id);
  if (r && r.pyl && !(r.pyl.deny || []).includes('Workflow')) return 'You have them already.';
  if (!(t.queue || []).some((m) => m.alone)) {
    conns.updateTask(id, { allTools: Date.now() });
    toQueue(id, { text: 'Pylon: its other tools are there now.', full: '[From Pylon, not the user] You have all of Claude Code\'s tools now: Workflow, Skill, Agent (its subagents), SendMessage (to those only: Pylon\'s agents get pyl agents message), WebFetch, ReportFindings and the rest. Go on with what you needed them for.', by: 'pylon', alone: true });
  }
  return 'They come with your next turn. End this one now, in a line: the next begins by itself.';
}
// They arrived: pyl says so once it has printed them, and Claude Code of what it was told (n: which handing over).
function inboxGot(id, n) {
  let some = false;
  for (const h of Object.values(handedOf(id))) if (!h.got && (n ? h.n === n : h.told)) h.got = some = true;
  if (some) { conns.saveTasks(); saveNow(); }
  const g = sysGiven.get(id);
  if (g && n && g.n === n) g.got = true;
}
// The agent goes on: what had arrived by then, it has read. (open: since when its commands in the background run. What was handed
// over just before one of those may be held with it, src/codex.js: that waits for the next time.)
function inboxRead(id, open = []) {
  const t = conns.task(id), has = t && t.handed;
  if (!has) return;
  const q = (t.queue || []).filter((m) => { const h = has[m.id]; return h && h.got && !h.before && !open.some((at) => at >= h.at && at - h.at < 3000); });
  for (const m of q.slice()) { const h = has[m.id]; if (h.to < queuedText(m).length) { Object.assign(h, { from: h.to, at: 0, got: false }); q.splice(q.indexOf(m), 1); } }
  if (!q.length) return;
  for (const m of q) delete has[m.id];
  conns.updateTask(id, { queue: t.queue.filter((m) => !q.includes(m)), steps: t.steps.concat(q.map((m) => youStep(m, true))) });
  trace('inbox read ' + id, { messages: q.length });
}
// What waits that may go into the turn that's on. (An agent's message is of the one it works for.)
function inTurn(t, all, idle) {
  const l = all.filter((m) => goesIn(m, t.turnOf));
  return l.length || !idle ? l : all.length ? oneAtATime(all, all.length)[0] : [];
}
// (Assistant: only what reaches as far as the turn going on; the rest waits for one of its own.)
const mayGo = (t, all, idle) => (t && t.assistant ? all.filter((m) => AS.reachOf(m, t.reach, wsOfTask(t)) === t.reach) : inTurn(t, all, idle));
const forTurn = (id) => { const t = conns.task(id); return beforeCommand(mayGo(t, ((t && t.queue) || []).filter((m) => !m.alone))).map((m) => m.id); };
// Whose background commands still run in this turn, besides the one's it is ('': the user's). It went on for another while they ran, so
// only the user may stop it now: that would end them too.
const mayStop = (t, d) => isBusy(t) && sameOne(t.turnOf, d) && !(t.alsoOf || []).some((id) => id !== d.id);
const again = (was, now) => (was && !now ? `[This is the user again, not ${was.name}.]\n` : '');
// A message from one task to another (pyl agents message): the job asked of it, or the result
// sent back. The agent gets it with who sent it and how to answer; the conversation shows it under
// the sender's name. While the task works it waits, as the person's messages do, and a task that
// is done starts again with it. The user's cards (a sign-in, an approval) are left as they are.
const fromOf = (t) => ({ id: t.id, name: taskName(t) });
const messageFor = (from, text) => `[A message from “${from.name}” (${from.id}), not from the user:]\n${text}\n\n[Answer it with: pyl agents message ${from.id} "<your answer>" (--attach "<name>" or --attach <path> sends a design, note, sheet, video, picture or file with it; put the outcome in the first line). It goes to that agent, not to the user. When it asked for a job, send the result once it's done. When it only informs or thanks you, write nothing: not to confirm, nor to pass it on to who has it. Each message costs the other a turn.]`;
// A question of an agent (pyl ask) to the one whose job it's on.
const askFor = (from, text) => `[“${from.name}” (${from.id}) asks you this, on what you gave it. It goes on with the rest meanwhile:]\n${text}\n\n[Answer from what you know: pyl agents message ${from.id} "<your answer>". Only the user can say? Ask them yourself with pyl ask, in your own words and with what they need to know to choose, then pass on what they say.]`;
// The first message an agent gets, from the one that made it. Its answer is for the user.
const handoverFor = (from, text) => `[You were just made, by “${from.name}” (${from.id}). This is its handover to you, not a message from the user:]\n${text}\n\n[Now write your first message to the user, who finds it when they open this conversation: a few short lines, plain and friendly. What you look after; what you already know and have; what you need from them, if anything; and one or two good first jobs they could give you. Only say what's above or what you were told of your workspace. Don't start on a job, change anything or ask for a sign-in yet. Whether any of this belongs in your memory is up to you. “${from.name}” needs no answer.]`;
// What's attached to one: a design, a note, a video, any of the kinds (things.js, kinds.js).
const THINGS = TH.things({
  bundle: (ws) => bundle(ws), ran: (c) => ran(c), dir: file('sent'),
  staging: () => { fs.mkdirSync(ATT_DIR, { recursive: true }); return ATT_DIR; },
  shot: (item, board, store) => shotDesign(item, board, store),
  may: (p, ws) => {
    try { pylon.mayTouch(p); } catch (e) { return false; }
    return !sourcesShut(null).concat(workspaces.folders().filter((d) => d !== workspaces.dir(ws))).some((d) => KEEP.within(p, KEEP.real(d)));
  },
  // (JPEG has no see-through: a logo stays a PNG.)
  sizes: (f) => {
    const img = nativeImage.createFromPath(f);
    if (img.isEmpty()) return null;
    const { width: w, height: h } = img.getSize(), b = img.resize({ width: 48, height: 48 }).toBitmap();
    let clear = false;
    for (let i = 3; i < b.length && !clear; i += 4) clear = b[i] < 250;
    const at = (side) => { const k = side / Math.max(w, h), x = k < 1 ? img.resize({ width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)), quality: 'best' }) : img; return clear ? x.toPNG() : x.toJPEG(85); };
    return { small: at(900), big: at(2400), ext: clear ? 'png' : 'jpg', w, h };
  },
  look: (x) => videoMain().cover(x.ws, x.item),
  shrink: (f, side) => { const img = nativeImage.createFromPath(f), { width } = img.getSize(); return (width > side ? img.resize({ width: side, quality: 'best' }) : img).toJPEG(82); },
});
// Those an agent attaches: not from a folder that's off for it (Access).
function openTo(t, list) { for (const x of list) pylon.mayReach(x.file, { task: t.id }); return list; }
// What a question shows (pyl ask): each answer's picture, and the one thing it's about. pics, c.files: read by pyl,
// as the agent; c.attach: the name of a design, a note or a sheet. A picture is kept by Pylon (THINGS.keep); another
// file goes in the agent's Attached folder, to open from there. → { pics: their ids, things, files }
async function askShow(c, pics) {
  const t = c.task && conns.task(c.task), out = { pics: [], things: [], files: [] };
  if (!t) return out;
  const no = (m) => Object.assign(new Error(`${m} The user wasn't asked.`), { code: 64 });
  // (An iPhone's HEIC, a WebP or a GIF: made a PNG first.)
  const keep = (f) => keptFrom(f.name, Buffer.from(f.data, 'base64'), async (from, dir) => {
    const png = path.join(dir, 'as.png');
    await new Promise((res) => require('child_process').execFile(...picture(from, png, { kind: 'png' }), { timeout: 30000 }, () => res()));
    return fs.existsSync(png) ? THINGS.keep(png, String(f.name).slice(0, 120)) : null;
  });
  for (const f of pics) { const x = await keep(f); if (!x) throw no(`${f.name} can't be read as a picture: make it a PNG or a JPEG.`); out.pics.push(x.pic); }
  for (const f of c.files || []) { const x = IMG_EXT.test(f.name) ? await keep(f) : null; if (x) out.things.push(x); else out.files.push(...attachSent(t, [f])); }
  if ((c.attach || []).length) {
    const ws = (t.assistant && c.ws) || wsOfTask(t);
    try { out.things.push(...(await THINGS.ready(openTo(t, c.attach.map((n) => THINGS.find(n, ws))), false)).map((x) => x.thing)); } catch (e) { throw no(String(e.message).replace(/\s*Nothing was sent\./, '')); }
  }
  return out;
}
// A picture kept from what's in it, not from a path that may hold another by then. else: tried when it can't be read as it is.
function keptFrom(name, data, other) {
  fs.mkdirSync(ATT_DIR, { recursive: true });
  const dir = fs.mkdtempSync(path.join(ATT_DIR, 'ask-')), to = path.join(dir, 'p' + path.extname(name).toLowerCase()), gone = () => fs.rmSync(dir, { recursive: true, force: true });
  let x = null;
  try { fs.writeFileSync(to, data); x = THINGS.keep(to, String(name).slice(0, 120)); } catch (e) { gone(); throw e; }
  if (x || !other) { gone(); return x; }
  return other(to, dir).finally(gone);
}
// A file an approval is about, on its card: put there by Pylon, not by the agent. f: its path, or { name, data } when
// what goes out was read already.
function fileShown(f, i) {
  try {
    const name = f.data ? f.name : path.basename(f), x = !IMG_EXT.test(name) ? null : f.data ? keptFrom(name, f.data) : THINGS.keep(f, name), size = f.data ? f.data.length : fs.statSync(f).size;
    return x || { kind: 'pic', ws: '', item: `f${i}`, title: name, sub: size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB' : size >= 1024 ? Math.round(size / 1024) + ' KB' : size + ' B', at: Date.now() };
  } catch (e) { return null; }
}
// What the receiver is told of each: how to read it here, or where its copy is.
function thingLines(list, by) {
  if (!list.length) return '';
  return `[“${by}” attached:\n${list.map((x) => `- the ${KN.kindOf(x.thing.kind).name.toLowerCase()} “${x.thing.title}”: ${x.at ? `it's in the workspace ${workspaces.of(x.thing.ws).name}, so here is a copy of it as it is now: ${x.at}` : KN.kindOf(x.thing.kind).read(x.thing)}`).join('\n')}]`;
}
// A thing's copy, put in the receiver's Attached folder under a name not taken there.
function copyIn(task, from) {
  const dir = attachedDir(task), ext = fs.statSync(from).isDirectory() ? '' : path.extname(from), base = path.basename(from, ext);
  let to = path.join(dir, base + ext);
  for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${base} ${n}${ext}`);
  fs.renameSync(from, to);
  return to;
}
// sent: files with it (pyl read them): copies go in the receiver's folder. attach: the names of
// designs, notes and sheets; one the sender made and names in quotes goes with it by itself, inside
// one workspace only. Both conversations show the message and all that came with it. Gives the things.
// hand: it's the handover to an agent just made, so no job, and no answer to wait for. named: the project's job it's on, as
// given with it ({ name, paused, done }: src/project-jobs.js); what its sender is told of that is put in its words.
async function messageTask(fromTask, task, text, sent, attach, chosen, hand, named = {}) {
  if (task.there) throw Object.assign(new Error(`${taskName(task)} works on ${thereFrom(task)}’s Mac, for the user: its answer would come to them, not to you. Nothing was sent.`), { code: 1 });
  if ((conns.task(task.id) || {}).away) throw Object.assign(new Error(`${MOVING.awayWords(conns.task(task.id))} Nothing was sent.`), { code: 1 });
  const from = fromOf(fromTask);
  let ws = wsOfTask(fromTask);
  const reply = !!fromTask.assistant && AS.isReply((conns.task(fromTask.id) || fromTask).steps, task.id, fromTask.reach);
  const gives = !!fromTask.assistant && !reply && !hand; // (a job of Assistant's: its row in the conversation says how it goes)
  if (fromTask.assistant) {
    // Its things may be in any workspace it reaches: the one it said, the receiver's, its own, the rest.
    const has = (w) => { try { const l = THINGS.all(w); (attach || []).forEach((n) => THINGS.find(n, w, l)); return true; } catch (e) { return false; } };
    if (reply && chosen && chosen !== wsOfTask(task)) throw Object.assign(new Error(`This answers ${taskName(task)}, which works in ${workspaces.of(wsOfTask(task)).name}: it can only get things from there. Anything else is for the user to ask. Nothing was sent.`), { code: 77 });
    const at = chosen ? [chosen] : reply ? [wsOfTask(task)] : seesEvery(fromTask) ? [...new Set([wsOfTask(task), ws].concat(workspaces.list().map((w) => w.id)))] : [wsHome(fromTask)];
    ws = (attach && attach.length && at.find(has)) || at[0];
  }
  const away = ws !== wsOfTask(task);
  const all = (attach && attach.length) || (!away && /["“]/.test(text)) ? THINGS.all(ws) : [];
  const found = [];
  openTo(fromTask, (attach || []).map((n) => THINGS.find(n, ws, all)));
  for (const x of (attach || []).map((n) => THINGS.find(n, ws, all)).concat(away ? [] : THINGS.named(fromTask, text, all).filter((x) => { try { openTo(fromTask, [x]); return true; } catch (e) { return false; } }))) if (!found.includes(x)) found.push(x);
  if (found.length > TH.MOST) throw Object.assign(new Error(`At most ${TH.MOST} things in a message. Nothing was sent.`), { code: 64 });
  if (found.length && away) attachedDir(task);
  const list = found.length ? await THINGS.ready(found, away) : [];
  task = conns.task(task.id);
  // (A connection task is put away once it's ready: a message brings it back, runTask.)
  if (!task || (task.archived && !(task.setup && conns.get(task.connId)))) { for (const x of list) fs.rmSync(x.dir, { recursive: true, force: true }); throw new Error('That conversation was archived meanwhile. Nothing was sent.'); }
  let files;
  try {
    files = attachSent(task, sent);
    for (const x of list) if (x.copy) x.at = copyIn(task, x.copy);
  } finally { for (const x of list) fs.rmSync(x.dir, { recursive: true, force: true }); }
  const got = list.map((x) => x.thing);
  const forWho = forWhom(conns.task(fromTask.id) || fromTask); // (a guest's job, handed on, is still theirs: also what's asked in it)
  const was = conns.task(fromTask.id) || fromTask; // (before this one is written down)
  const carried = projJobs.carry(conns.task(fromTask.id) || fromTask, task, text, Object.assign({ intro: hand }, named));
  named.words = carried.words;
  const branch = carried.branch ? `[Pylon: this job is “${carried.job.name}”. If you change code for it: git switch -c ${carried.branch}, from what you build on. Once all its branches are in the main one, it's done.]` : '';
  const body = [text, thingLines(list, from.name), attachLines(files, from.name), branch].filter(Boolean).join('\n\n'), full = (hand ? handoverFor : named.asks ? askFor : messageFor)(from, body);
  const way = NEWS.look(was, task, text, { hand, asks: !!named.asks, begins: !!branch || !!carried.begins, more: !!(files.length || got.length), away: wsOfTask(was) !== wsOfTask(task) });
  const withIt = Object.assign(carried.job ? { job: carried.job } : {}, { ans: JOBS.answers(conns.task(fromTask.id) || fromTask, task.id) }, forWho ? { forWho } : {}, files.length ? { files } : {}, got.length ? { things: got } : {}, named.asks ? { asks: named.asks.id } : {});
  asked(fromTask.id, task.id, named.asks);
  conns.updateTask(fromTask.id, { steps: (conns.task(fromTask.id) || fromTask).steps.concat([Object.assign({ kind: 'sent', to: fromOf(task), text, at: Date.now() }, withIt, { forWho: undefined, ans: undefined }, gives ? { gives: true } : {})]) });
  if (fromTask.assistant) { const g = (conns.task(fromTask.id) || fromTask).gave; conns.updateTask(fromTask.id, { gave: reply ? AS.goesOn(task.id, fromTask.reach || wsOfTask(fromTask), g) : gives ? AS.giveTo(task.id, fromTask.reach || wsOfTask(fromTask), g) : g }); }
  if (task.assistant) { Object.assign(withIt, { reach: reachFrom(fromTask, task) }); if (!named.asks) jobEnded(task, fromTask.id, 'done'); }
  if (NEWS.in(task.id, Object.assign({ text, full, body, from }, withIt), way, fromTask.agent)) return got; // (it only informs, or may)
  if ((taskRunners.get(task.id) || {}).busy) {
    toQueue(task.id, Object.assign({ text, full, from }, withIt));
  } else runTask(task, full, false, Object.assign({ text, from }, withIt, hand ? { hand: true } : {}));
  return got;
}
/* An agent's question (pyl ask) goes to whoever's job it's on, as a message: the user gets one only from the agent they talk
   to, which knows what it's about. Kept with both: asked: [{ id, to, ask, at }] on the one that asks, whose job stays open;
   owes: [{ id, from, ask, at, via, told }] on the other. Anything it writes to the one that asked is its answer. via: who it
   came through, so that it never goes round; told: it was reminded; who, with both: the guest whose job it's on. */
const parentIs = (a) => (conns.task(a) || {}).parent || '', starterIs = (a) => ((conns.task(a) || {}).from || {}).id;
const viaOf = (t) => [...new Set((t.owes || []).flatMap((o) => [o.from, ...(o.via || [])]))];
// Nobody answers there: off the list, stopped or failed. (Nothing starts it again but whoever writes to it.)
const askOff = (a) => !a || a.archived || (['stopped', 'failed'].includes(a.status) && !a.interrupted && !busyTask(a.id));
// Who a question of it goes to: an agent's id, or '' for the user. (A connection's own agent asks them: it's about their accounts.)
function askWhom(id) {
  const t = conns.task(id);
  if (!t || t.setup || t.assistant || t.there || t.hidden) return '';
  const to = JOBS.whom(t, parentIs, starterIs), a = to && conns.task(to);
  return !askOff(a) && !a.there && !viaOf(t).includes(to) ? to : '';
}
// q: { question, options, multi, pics, files, attach, ws } → { name: who has it, had: it had it already }
async function askLead(id, to, q) {
  const t = conns.task(id), a = conns.task(to), name = taskName(a);
  if ((t.asked || []).some((x) => x.to === to && x.ask === q.question)) return { name, had: true };
  const pics = (q.pics || []).map((f, i) => ({ name: `${String((q.options[i] || {}).label || i + 1).replace(/[/\\:]/g, ' ').slice(0, 60)}${path.extname(f.name || '') || '.png'}`, data: f.data }));
  const text = [q.question, q.options.map((o) => `- ${o.label}${o.desc ? `: ${o.desc}` : ''}`).join('\n'), q.multi ? 'It can be several of them.' : ''].filter(Boolean).join('\n\n');
  await messageTask(t, a, text, pics.concat(q.files || []), q.attach, q.ws, false, { asks: { id: 'q' + crypto.randomBytes(4).toString('hex'), ask: q.question, via: viaOf(t), for: q.for } });
  trace('asked ' + id, { of: to });
  return { name };
}
// Whose job what t hands on is: its turn's, or that of the turn the command was begun in.
const forWhom = (t) => BEGUN.whose(t, cmdScope.getStore());
// Written from one to another: its question, or its answer to what that one had asked.
function asked(from, to, q) {
  const f = conns.task(from), t = conns.task(to), own = forWhom(f), who = own ? { who: own } : {};
  if (q) {
    conns.updateTask(from, { asked: (f.asked || []).concat([{ id: q.id, to, ask: q.ask, at: Date.now(), ...(q.for ? { for: q.for } : {}), ...who }]) });
    conns.updateTask(to, { owes: (t.owes || []).concat([{ id: q.id, from, ask: q.ask, at: Date.now(), via: q.via, ...who }]) });
  } else askOver((f.owes || []).filter((o) => o.from === to), from, to);
}
function askOver(l, from, to) {
  const f = conns.task(from), t = conns.task(to), is = (x) => l.some((y) => y.id === x.id);
  if (!l.length) return;
  if (f) conns.updateTask(from, { owes: (f.owes || []).filter((x) => !is(x)) });
  if (t) conns.updateTask(to, { asked: (t.asked || []).filter((x) => !is(x)) });
}
// What it asks now stands for a question it was asked, when its turn is on that alone and it owes no other answer: → { id: that one's,
// back: whoever asked took it back since (said once: asked again, it's about something else) }, or null: it can't be told.
function askStands(id) {
  const t = conns.task(id) || {}, owes = t.owes || [], now = (at) => !!t.turnAt && at >= t.turnAt - 1000;
  const l = (t.steps || []).filter((s) => s.kind === 'you' && !s.news && !s.wait && !s.answer && s.by !== 'pylon' && now(s.at)), q = l[0];
  if (l.length > 1 || (q && !q.asks)) return null;
  if (q && q.back === true && !owes.length) {
    conns.updateTask(id, { steps: t.steps.map((s) => (s === q ? Object.assign({}, s, { back: 'said' }) : s)) });
    return { id: q.asks, back: q.from.name };
  }
  return owes.length === 1 && (q ? owes[0].id === q.asks : now(owes[0].told || 0)) ? { id: owes[0].id } : null; // (none: Pylon reminded it)
}
// pyl ask --cancel, of one that went to an agent: not read yet, it never comes. Passed on to the user or another agent: that one
// goes too, and the agent hears which. It asked more than one thing in that turn: which is which can't be told, so all stay. → [{ ask, read: by whom, when it was, card: what it had made of it went }]
function askBack(id, words, one) {
  const w = String(words || '').trim().toLowerCase(), l = ((conns.task(id) || {}).asked || []).filter((x) => (one ? x.id === one : x.ask.toLowerCase().includes(w)));
  return l.map((x) => {
    const a = conns.task(x.to), m = a && (a.queue || []).find((y) => y.asks === x.id), gone = !!m && !handedOf(x.to)[m.id];
    if (gone) conns.updateTask(x.to, { queue: a.queue.filter((y) => y !== m) });
    askOver([x], x.to, id);
    if (!a || gone) return { ask: x.ask, read: '' };
    const b = conns.task(x.to), its = (s) => (s.asks === x.id && s.kind !== 'sent' ? Object.assign({}, s, { back: true }) : s);
    conns.updateTask(x.to, { steps: (b.steps || []).map(its), queue: (b.queue || []).map(its) });
    const on = (a.asked || []).concat(asks.line(x.to)).filter((y) => y.for === x.id), y = on.length === 1 && on[0];
    if (y) {
      if (y.to) askBack(x.to, '', y.id);
      if (y.to || passedBack(x.to, y, taskName(conns.task(id)))) wentToo(x, y, id);
    }
    return { ask: x.ask, read: taskName(a), card: !!y };
  });
}
// No command of its waited for that one, so it's told: it may have been about something of its own.
function wentToo(x, y, by) {
  const a = conns.task(x.to), name = taskName(conns.task(by)), text = `Pylon: ${name} took its question back, so “${y.ask}” went too.`;
  if (askOff(a) || guestGone(y.who, a)) return;
  const full = `[From Pylon, not the user] “${name}” took back its question “${x.ask}”. Yours, “${y.ask}”, was taken for the same one, so it's gone too, without an answer.\n\n[Was it about something else? Ask it again. If not, there's nothing to do: say so in a few words.]`, m = { text, by: 'pylon', forWho: y.who || null };
  try { if (busyTask(a.id)) toQueue(a.id, Object.assign({ full }, m)); else runTask(a, full, false, Object.assign(m, a.assistant ? { reach: a.reach } : {})); } catch (e) { console.error('A question that went with another:', e.message); }
}
// Its turn is over and a question to it has no answer: it's reminded, once. Still none: the one that asked goes on without. Not
// while it finds out: its own question to the user or another agent is open, or one it wrote to is at it.
function owesOver(id) {
  const x = conns.task(id), l = x.owes || [];
  if (!l.length || x.status !== 'done' || x.archived || busyTask(id) || (x.queue || []).length || (x.asked || []).length || cardsWait(x).length) return;
  if (awaits(x, Math.min(...l.map((o) => o.at)), l.map((o) => ({ id: o.from })))) return;
  // (One guest's, or the user's, at a time: the turn it begins is theirs. The others at the end of that one.)
  const gone = (o) => askOff(conns.task(o.from)) || guestGone(o.who, x), no = l.filter((o) => o.told || gone(o)), rest = l.filter((o) => !no.includes(o)), now = rest.filter((o) => sameOne(o.who, rest[0].who));
  for (const o of no) { askOver([o], id, o.from); noAnswer(o, x, 'It ended its turn without one.'); }
  if (!now.length) return;
  conns.updateTask(id, { owes: rest.map((o) => (now.includes(o) ? Object.assign({}, o, { told: Date.now() }) : o)) });
  trace('owes ' + id, { reminded: now.length });
  const one = now.length === 1, who = (o) => `“${taskName(conns.task(o.from))}” (${o.from})`;
  runTask(x, `[From Pylon, not the user] Still waiting for your answer:\n${now.map((o) => `- ${who(o)}: “${o.ask}”`).join('\n')}\n\n[Answer ${one ? 'it' : 'each'} now, as you were told with ${one ? 'it' : 'them'}. Without one, ${one ? 'it goes' : 'they go'} on by ${one ? 'its' : 'their'} own judgment.]`, false, Object.assign({ text: `Pylon: ${now.map((o) => taskName(conns.task(o.from))).join(', ')} still waits for an answer.`, by: 'pylon', forWho: now[0].who || null }, x.assistant ? { reach: x.reach } : {}));
}
// off: it's stopped, failed or gone, so the same question now goes to the person the job is for (askWhom).
function noAnswer(q, of, why, off) {
  const t = conns.task(q.from), from = of ? fromOf(of) : { id: q.to || '', name: 'The agent you asked' };
  if (askOff(t) || guestGone(q.who, t)) return; // (stopped or failed: nothing starts it again)
  const next = off ? 'Go on with what doesn\'t depend on it. Need it still? Ask again with pyl ask: it goes to the person the job is for now, who hasn\'t seen this, so say what it\'s about.' : 'Don\'t ask it again. Go on with your best judgment, and say in your result what you assumed.';
  const text = `No answer to “${q.ask}”. ${why}`, full = `[From Pylon, not the user:] No answer from “${from.name}” to your question “${q.ask}”. ${why}\n\n[${next}]`, m = Object.assign({ text, from, over: true }, q.who ? { forWho: q.who } : {});
  try { if (busyTask(t.id)) toQueue(t.id, Object.assign({ full }, m)); else runTask(t, full, false, m); } catch (e) { console.error('A question without an answer:', e.message); }
}
// Questions of one at rest that no answer comes to. Stopped or failed itself: they go with it, and nothing starts it again.
const askGone = (t) => (t.asked || []).filter((q) => ['stopped', 'failed'].includes(t.status) || askOff(conns.task(q.to)));
function askEnds(t, q) {
  const a = conns.task(q.to), by = (a && a.stopBy) || 'The user';
  askBack(t.id, '', q.id);
  if (t.status === 'done') noAnswer(Object.assign({ from: t.id }, q), a, !a || a.archived ? 'It’s off the list.' : a.status === 'failed' ? 'It failed.' : `${by} stopped it.`, true);
}
// It was stopped, or failed: its questions go at once, so that no answer to one starts it again. (Not with a message that goes to
// it now: it goes on.)
function asksOver(id) {
  const t = conns.task(id);
  if (t && ['stopped', 'failed'].includes(t.status) && !t.interrupted && !(t.queue || []).length) askBack(id, '');
}
/* A lead's own way with a question of an agent under it that's on a card (the user began that turn): answered or taken back, in
   the lead's name. Only what an agent asked: an approval, a sign-in, a key, a payment and Pylon's own questions are the user's.
   And only one for the person whose turn the lead is on: a guest never answers for the user, nor the user for them.
   say: the answer, or null to take it back. → { l: the questions the words fit, left: of those done, how many no command waited for } */
async function leadCard(lead, id, words, say) {
  const w = String(words || '').trim().toLowerCase(), t = conns.task(id), kept = new Set((t.open || []).filter((x) => !x.okey).map((x) => x.id)), who = forWhom(conns.task(lead.id) || lead);
  const l = asks.line(id).filter((q) => q.type === 'question' && kept.has(q.id) && sameOne(q.who, who) && q.ask.toLowerCase().includes(w)), left = l.filter((q) => q.left).length;
  if (!l.length || (say !== null && l.length > 1)) return { l: l.map((q) => q.ask), left };
  const by = taskName(lead);
  for (const q of l) {
    const o = say === null ? null : (q.options || []).find((x) => x.label.toLowerCase() === say.toLowerCase()), v = { picked: o ? [o.label] : [], text: o ? '' : say || '', by }, text = `Answer to “${q.ask}”: ${say}`;
    if (say === null) { if (q.left) cardBack(id, q); else answer(q.id, 'back', { by }); continue; }
    if (q.left) {
      const kept = (t.open || []).find((x) => x.id === q.id);
      dropAsk(id, q.id);
      try { await messageTask(lead, conns.task(id), text); } catch (e) { // (not sent: it's there as before)
        if (conns.task(id)) { asks.set(id, q); conns.updateTask(id, { open: (conns.task(id).open || []).concat([kept]) }); }
        throw e;
      }
      closed(id, q.id, 'question', askedSaid(q.ask, 'answer', v), saidOn('question', 'answer', v));
    } else {
      conns.updateTask(id, { steps: conns.task(id).steps.concat([{ kind: 'you', text, from: fromOf(lead), over: true, in: true, at: Date.now() }]) });
      answer(q.id, 'answer', v);
    }
  }
  saveNow();
  sendPages('tasks', null);
  return { l: l.map((q) => q.ask), left };
}
// An agent's turn on a job another gave it is over, and that one didn't hear from it: it failed, was stopped, or ended without
// writing back. The one that gave the job is told, once, with its last words. Not yet while the job goes on (its `jobs`):
// a card it left open (that's between it and the user: no agent is told of it), its AI's limit (status 'waits'), messages that go
// to it now, or another agent whose answer it waits for in turn.
// jobs: one for each person it worked for (the user, a guest), as an agent can have turns of several while one is held:
// { at: since when, who, and how their last turn ended: said (its last words), status, error, by (who stopped it) }.
const telling = new Set(); // whose end is being told
const upOf = (id) => (conns.task(id) || {}).parent || '', startedBy = (id) => ((conns.task(id) || {}).from || {}).id;
const jobOn = (t, how) => { const l = t.jobs || [], was = l.find((j) => sameOne(j.who, t.turnOf)); return l.filter((j) => j !== was).concat([Object.assign({ at: (was && was.at) || t.turnAt || 0, who: t.turnOf || null }, how)]); };
const sameJob = (a, b) => a.at === b.at && sameOne(a.who, b.who);
// Someone whose agent `t` was and isn't now, or who is no guest at all any more: nothing goes on in their name.
const guestGone = (who, t) => !!who && (!projects().live().some((p) => SHARE.guestOf(p, who.id)) || (!guestOn(t, who) && (t.steps || []).some((s) => s.who && s.who.id === who.id)));
function toHear(x, j) {
  const all = JOBS.givers(x, j.at - 1000, upOf, startedBy, (j.who || {}).id || '');
  return { all, to: all.filter((g) => {
    const a = conns.task(g.id);
    if (!a || a.archived || a.there || (j.status === 'done' && g.said.length) || guestGone(j.who, a)) return false;
    return !a.assistant || (a.steps || []).some((s) => s.kind === 'sent' && (s.gives || s.job === true) && s.to.id === x.id && (!s.end || s.end.state !== 'done')) || g.started;
  }) };
}
// held: no turn of its ended, what held a job may be gone (heldEnds).
function jobOver(id, held) {
  asksOver(id);
  const x = conns.task(id);
  if (!x || x.setup) return;
  const l = (held ? x.jobs || [] : jobOn(x, { said: x.answer || '', status: x.status, error: x.error || '', by: x.stopBy || '' })).map((j) => Object.assign({ j }, toHear(x, j))).filter((y) => y.to.length);
  const jobs = l.map((y) => y.j);
  if (JSON.stringify(jobs) !== JSON.stringify(x.jobs || [])) conns.updateTask(id, { jobs });
  if (telling.has(id) || busyTask(id) || (x.queue || []).length) return; // heldEnds looks again
  const now = l.filter(({ j, all }) => j.status !== 'done' || !(cardsWait(x).some((c) => !restsOn(x.id, c.q)) || awaits(x, j.at - 1000, all) || (x.asked || []).length));
  if (!now.length) return;
  telling.add(id);
  Promise.all(now.map(({ j, to }) => tellEnded(id, j, to))).catch((e) => console.error('Telling of a job’s end:', e.message)).finally(() => { telling.delete(id); heldEnds(); }); // (what waited for that)
}
// Whether it waits for another agent, or a task it started: one it wrote to that's still on it.
function awaits(x, since, givers) {
  const on = (b) => !!b && !b.archived && (isBusy(b) || b.status === 'waits' || !!(b.jobs || []).length || !!b.interrupted || (b.queue || []).some((m) => m.from && m.from.id === x.id));
  const heard = (id, at) => (x.steps || []).some((s) => s.kind === 'you' && s.from && s.from.id === id && !s.news && s.at >= at);
  return (x.steps || []).some((s) => s.kind === 'sent' && s.to && s.at >= since && !givers.some((g) => g.id === s.to.id) && !heard(s.to.id, s.at) && on(conns.task(s.to.id)))
    || conns.tasks.some((b) => b.from && b.from.id === x.id && (b.created || 0) >= since && !heard(b.id, b.created) && on(b));
}
async function tellEnded(id, j, to) {
  const x = conns.task(id), last = String(j.said || '').trim(), by = j.by || 'The user', how = { failed: 'It failed', stopped: `${by} stopped it` }[j.status] || 'It ended by itself';
  const [tell] = await Promise.all([Promise.all(to.map(async (g) => {
    if (g.started || conns.task(g.id).assistant) return true;
    const input = `<written>\n${g.asked.join('\n\n').slice(-6000)}\n</written>\n<back>\n${g.said.join('\n\n').slice(-3000)}\n</back>\n<ended>${how}</ended>\n<last>\n${last.slice(-2000)}\n</last>`;
    try { return JOBS.waits(await small(x.agent, JOBS.RULES, input)); } catch (e) { return true; }
  })), new Promise((ok) => setTimeout(ok, 1500))]);
  // It went on meanwhile (a check of its work, a hook, a message): how that ends is told then.
  const now = conns.task(id);
  if (isQuitting() || !now || now.archived || busyTask(id) || (now.queue || []).length || !(now.jobs || []).some((y) => sameJob(y, j))) return;
  conns.updateTask(id, { jobs: now.jobs.filter((y) => !sameJob(y, j)), told: Object.assign({}, now.told, ...to.map((g) => ({ [g.id]: Date.now() }))) });
  to.forEach((g, i) => {
    const a = conns.task(g.id);
    trace('job over ' + id, { status: j.status, from: g.id, told: tell[i] });
    const job = projJobs.over(g.id, x, j.status, tell[i]);
    if (!tell[i] || !a || a.archived || guestGone(j.who, a)) return;
    const from = fromOf(x), near = a.assistant || wsOfTask(a) === wsOfTask(x); // (its last words stay in its workspace)
    const said = `${{ failed: `It failed on this job${j.error ? ': ' + String(j.error).trim().slice(0, 600) : '.'}`, stopped: `${by} stopped it before the job was done.` }[j.status] || 'It ended its turn on this job without writing back.'}`;
    const text = [said, near && last ? last.slice(-4000) : ''].filter(Boolean).join('\n\n');
    const next = j.status === 'stopped' ? by + ' stopped it: don\'t start it again by yourself, nor do the same another way. Go on with what doesn\'t need it, and tell whoever the job was for what\'s missing.'
      : j.status === 'failed' ? `See what the job needs now: give it again (pyl agents message ${id} "…"), do it another way, or tell whoever it was for what's missing.`
        : `It may be done or not.${near ? ` What it did: pyl agents show ${id} --steps.` : ''} Go on with that, or ask it for what you need; and whoever the job was for hears what came of it.`;
    const full = `[From Pylon, not the user, on the job you gave “${from.name}” (${from.id}):]\n${said}${near && last ? `\nIts last words, not written to you:\n${last.slice(-4000)}` : ''}\n\n[${next}]`;
    const m = Object.assign({ text, from, over: true }, job ? { job } : {}, j.who ? { forWho: j.who } : {}, a.assistant ? { reach: reachFrom(x, a) } : {});
    if (a.assistant && j.status === 'done') jobEnded(a, id, 'done');
    try {
      if (busyTask(a.id)) toQueue(a.id, Object.assign({ full }, m));
      else runTask(conns.task(a.id), full, false, m);
    } catch (e) { console.error('Telling of a job’s end:', e.message); }
  });
}
// Jobs held open whose hold may be gone without a turn of theirs (a card skipped or closed, another agent done without an
// answer, one that doesn't outlive a restart). Looked at a moment later, as an answer begins a turn, which tells it.
let endsT = null;
function heldEnds() {
  const held = () => conns.tasks.filter((t) => ((t.jobs || []).length || (t.owes || []).length || askGone(t).length) && ['done', 'failed', 'stopped'].includes(t.status) && !t.interrupted && !t.setup && !t.archived && !telling.has(t.id));
  if (endsT || !held().length) return;
  endsT = setTimeout(() => {
    endsT = null;
    if (isQuitting()) return;
    for (const t of held()) {
      if (busyTask(t.id)) continue;
      const q = askGone(t)[0];
      if (q) { askEnds(t, q); continue; }
      if ((t.jobs || []).length) jobOver(t.id, true);
      owesOver(t.id);
    }
  }, 1500);
}
// A connection task others asked for (pyl connect), its turn over however it ended: each waits for
// it, so when it wasn't written to, Pylon tells it. Once it's connected and told, that's the end of it: what
// the user asks for later on the connection's page is theirs.
function tellConnected(x) {
  const by = setupAsks.askedBy(x);
  if (!by.length || x.interrupted || x.toldFrom || !['done', 'failed', 'stopped'].includes(x.status)) return;
  if (x.status === 'done' && cardsWait(x).length) return; // a card it left open: it goes on once that's answered
  if (((conns.get(x.connId) || {}).setup || {}).task === x.id && conns.get(x.connId).setup.doneAt) conns.updateTask(x.id, { toldFrom: true });
  for (const a of by) tellAsker(x, a.id);
}
function tellAsker(x, id) {
  const to = conns.task(id), c = conns.get(x.connId), s = (c && c.setup && c.setup.task === x.id && c.setup) || {};
  const wrote = (x.steps || []).some((y) => y.kind === 'sent' && y.to && y.to.id === id && y.at >= (s.doneAt ? s.at || 0 : (((x.jobs || [])[0] || {}).at || x.turnAt || 0) - 1000));
  if (!to || to.archived || (wrote && (s.doneAt || x.status === 'done'))) return;
  const from = fromOf(x), name = c ? c.name : from.name;
  const how = s.doneAt ? `${name} is connected.` : !c ? `${name} was removed: it isn't connected.` : x.status === 'stopped' ? `The user stopped connecting ${name}.` : x.status === 'failed' ? `Connecting ${name} failed.` : `Connecting ${name} ended before it was ready.`;
  const why = s.problem || x.error || '', last = String(x.answer || '').trim().slice(-2000);
  const text = [how, why].filter(Boolean).join(' ');
  const full = `[From Pylon, not the user, on the connection you asked for (set up by “${from.name}”, ${from.id}):]\n${text}${last ? `\nIts last words: ${last}` : ''}\n\n[${s.doneAt ? 'Go on with what you needed it for.' : `Don't start it again by yourself${x.status === 'stopped' ? ': the user stopped it' : ''}. Do what you can without it, and say what's missing and why.`}]`;
  const m = Object.assign({ text, from }, to.assistant ? { reach: reachFrom(x, to) } : {});
  if (to.assistant && s.doneAt) jobEnded(to, x.id, 'done');
  trace('connected ' + x.id, { status: x.status, ready: !!s.doneAt, told: to.id });
  try {
    if ((taskRunners.get(to.id) || {}).busy) toQueue(to.id, Object.assign({ full }, m));
    else runTask(conns.task(to.id), full, false, m);
  } catch (e) { console.error('Telling of a connection:', e.message); }
}
// How the things in a conversation are now, for its cards: by kind, workspace and name.
const thingKey = (x) => `${x.kind}|${x.ws}|${x.item}`;
function thingsNow(task) {
  const out = {};
  if (task.there) {
    const by = new Map((task.there.things || []).map((x) => [x.k, x]));
    for (const s of (task.steps || []).concat(task.queue || [], task.there.queue || [])) for (const x of s.things || []) {
      const y = by.get(x.item);
      out[thingKey(x) + '|' + x.at] = { title: (y && y.name) || x.title, state: y && y.v > x.at + 2000 && !y.state ? 'changed' : '', away: { gone: 'deleted', arch: 'archived' }[y && y.state] || '' };
    }
    return out;
  }
  const work = new Set([...liveCards].filter(([id]) => (taskRunners.get(id) || {}).busy).flatMap(([, l]) => [...l]));
  for (const s of (task.steps || []).concat(task.queue || [], task.news || [])) for (const x of s.things || []) {
    const k = thingKey(x) + '|' + x.at;
    if (!out[k] && (x.kind === 'doc' || x.kind === 'shown')) { const y = shelf().get(`${x.kind}|${x.ws}|${x.item}`); out[k] = { title: (y || x).title, state: y ? '' : 'gone', away: '', pinned: !!y && y.pin }; }
    if (!out[k]) { try { out[k] = Object.assign(THINGS.now(x), { pinned: shelf().pinned(`${x.kind}|${x.ws}|${x.item}`) }, { away: x.ws === wsOfTask(task) && !task.assistant ? '' : workspaces.of(x.ws).name }, work.has(thingKey(x)) ? { work: true } : {}, KN.long(x, THINGS), x.kind === 'app' ? { icon: look({ id: 'app:' + x.item, name: x.title }) } : {}); } catch (e) { out[k] = { title: x.title, state: 'gone', away: '' }; } }
  }
  return out;
}
// A message to a task, from its page or a script (pyl agents message). Written while a card waits (a
// sign-in, a key, a payment, an approval): the card is answered Not now (No for an approval), and
// the message goes once the agent has that; while it works, once this step is done.
// more: comments on a page with it ({ comments, full: what the agent gets }).
function replyTask(task, text, files, more) {
  files = files || [];
  if (task.there) { if (task.archived) throw new Error(`${thereFrom(task)} doesn’t share this with you any more.`); return visits.say(task, text, files, more && more.on); }
  if ((conns.task(task.id) || {}).away) throw new Error(`${MOVING.awayWords(conns.task(task.id))} Write to it there.`);
  const who = (more && more.who) || null;
  if (offMay(task.id)) AGENTS.restore(task, '', null, true).catch((e) => console.error('Back in the list:', e.message)); // (done by the next line: nothing in it waits)
  if (!who) userWrote(task);
  // In someone else's turn it only waits: what that turn waits for is nothing this message says no to.
  if ((taskRunners.get(task.id) || {}).busy && !sameOne(who, (conns.task(task.id) || task).turnOf)) return queueReply(task, text, files, more);
  // (An answer to a card it left open is only that: what it waits for now stays. And those left stay as well.)
  // An agent that can read this while its command waits (stepAside) keeps its cards: a message isn't a no.
  // The others are stuck on the card until it's gone.
  const at = taskRunners.get(task.id), reads = !!(at && at.busy && at.aside && !at.stopped);
  if (!(more && more.late) && !reads) {
    // A website's sign-in goes on: only its command ends, so that the agent reads this (pylon.js letGo).
    const goesOn = pylon ? pylon.letGo(task.id) : new Set();
    for (const W of [signWaits, keyWaits, payWaits]) for (const w of W.line(task.id)) if (!w.left && !(W === signWaits && w.key && w.key.tab && goesOn.has(w.key.tab))) answer(w.id, 'stop', { wrote: true });
    for (const q of asks.line(task.id)) if (q.type !== 'question' && !q.left && !q.stays) answer(q.id, 'deny', { wrote: true });
    const g = pylon && pylon.guideOf(task.id);
    if (g) g.end = 'wrote';
  }
  if (more) delete more.late;
  if (task.improve) throw new Error('This conversation is archived, to read. Write to an agent in the workspace that changes Pylon.');
  if ((taskRunners.get(task.id) || {}).busy) return queueReply(task, text, files, more);
  // Its AI has trouble: the message waits, and goes once it's over.
  const ai = aiOf(task);
  if (ai) {
    if (!ai.tasks.has(task.id)) ai.tasks.set(task.id, task.status === 'waits' ? 'turn' : 'queue');
    if (task.status !== 'waits') conns.updateTask(task.id, Object.assign({ status: 'waits', waiting: 'ai' }, OUT.only(true)));
    toQueue(task.id, Object.assign({ text, files }, more));
    return true;
  }
  if (more && more.full) { runTask(task, more.full, false, { text, mid: more.mid, re: more.re, safe: more.safe, comments: more.comments, who: more.who, ...(files.length ? { files } : {}) }); return true; }
  if (more) { runTask(task, files.length ? (text || 'See the attached files.') + '\n\n' + attachLines(files) : text, false, Object.assign({ text, files }, more)); return true; }
  if (files.length) runTask(task, (text || 'See the attached files.') + '\n\n' + attachLines(files), false, { text, files });
  else runTask(task, text, false);
  return true;
}
// A card answered as its command is about to ask again (keepSoon): the message with the answer comes off the queue when the agent
// hasn't had it yet, as that command gets it.
const soonOf = (task) => { const q = ((conns.task(task) || {}).queue || []).slice(-1)[0]; return () => {
  const t = conns.task(task), m = q && t && (t.queue || []).find((y) => y.id === q.id);
  if (m && !handedOf(task)[m.id]) { conns.updateTask(task, { queue: t.queue.filter((y) => y !== m), steps: t.steps.concat([youStep(m, true)]) }); saveNow(); }
}; };
// The card of a task, answered: on its page, or on a phone (its name).
// who: the guest who answers, when it's not the user.
function answerTask(a, phone, who) {
    { const t = conns.task(String(a.id)); if (t && t.there) { const v = { picked: [].concat(a.picked || []).map(String), own: String(a.text || ''), files: (a.files || []).length }, on = ['answer', 'skip'].includes(a.choice) && thereAsk(t); if (on && (!a.q || a.q === on.id)) closed(t.id, on.id, 'question', askedSaid(on.ask, a.choice === 'skip' ? null : 'answer', v), saidOn('question', a.choice, v)); return on ? visits.answer(t, { q: a.q, choice: a.choice, picked: (Array.isArray(a.picked) ? a.picked : []).map(String), text: String(a.text || '') }, attachMove(t, a.files)) : true; } }
    const q = a.q ? asks.one(String(a.id), a.q) : askShown(String(a.id));
    const them = who ? who.name : 'The user';
    // A card that was answered on another screen meanwhile: what's there now isn't what was clicked.
    if (!q || (a.q && a.q !== q.id)) return true;
    if (!(q.type === 'question' ? ['answer', 'skip'] : ['allow', 'deny', 'always']).includes(a.choice)) return true;
    answeredHere(String(a.id), q.id, phone);
    if (q && q.type === 'question') {
      if (a.choice === 'answer') {
        // The answer shows in the conversation as the user's message, as anything they write does.
        const said = [].concat(Array.isArray(a.picked) ? a.picked : [], String(a.text || '').trim() ? [String(a.text).trim()] : []).join('\n');
        const t = conns.task(String(a.id)), safe = safely(q.ask, a.text, said, hideKeys); // (safe: what's shown of it, when a secret is in it)
        // Files sent with the answer: kept with the task, as a message's are, and named in the answer.
        const files = t ? attachMove(t, a.files) : [];
        if (q.left) {
          dropAsk(t.id, q.id);
          const names = new Set(q.options.map((o) => o.label)), picked = [].concat(a.picked || []).map(String).filter((l) => names.has(l)), own = String(a.text || '').trim();
          const full = [`[${them} answered your question “${q.ask}”]`, picked.length ? `They ${q.multi ? 'picked' : 'chose'}: ${picked.join('; ')}` : '', own ? `${picked.length ? 'And wrote' : 'They wrote'}: ${own}` : '', files.length ? attachLines(files) : ''].filter(Boolean).join('\n');
          closed(t.id, q.id, 'question', askedSaid(q.ask, 'answer', { picked, text: own, files: files.length }), saidOn('question', 'answer', { picked, own, files: files.length }));
          if (picked.length || own || files.length) {
            replyTask(conns.task(t.id), said, files, { full, late: true, mid: a.mid, re: q.ask, ...(safe ? { safe } : {}), ...(who ? { who } : {}) });
            keepSoon(t.id, q.ask, { picked, text: [own, files.length ? attachLines(files) : ''].filter(Boolean).join('\n\n'), ...(who ? { by: who.name } : {}) }, soonOf(t.id));
          }
          saveNow();
          return true;
        }
        if (t && (said || files.length)) conns.updateTask(t.id, { steps: t.steps.concat([{ kind: 'you', text: said, answer: true, in: true, ...(a.mid ? { mid: a.mid } : {}), re: q.ask, ...(safe ? { safe } : {}), ...(who ? { who } : {}), ...(files.length ? { files } : {}), at: Date.now() }]) });
        const text = [String(a.text || '').trim(), files.length ? attachLines(files) : ''].filter(Boolean).join('\n\n');
        answer(q.id, 'answer', { picked: a.picked, text, own: String(a.text || ''), files: files.length });
        saveNow(); // (Pylon gone in the next moment: the card stays away)
      }
      else if (a.choice === 'skip') { if (q.left) { closed(String(a.id), q.id, 'question', who ? `${who.name} skipped it` : 'You skipped it', saidOn('question', 'skip')); dropAsk(String(a.id), q.id); keepSoon(String(a.id), q.ask, { skipped: true, picked: [], ...(who ? { by: who.name } : {}) }); sendPages('tasks', null); } else answer(q.id, null); saveNow(); }
      return true;
    }
    // Its command has gone: the agent hears it, and after a yes its next try goes through.
    if (q.left) {
      const id = String(a.id), opts = NEEDS.optsOf(q).map((o) => ({ id: o.v, label: o.label })), on = [q.ask, q.detail].filter(Boolean).join('\n').slice(0, 1500), yes = a.choice !== 'deny';
      closed(id, q.id, 'approve', NEEDS.wordsOf({ type: 'approve', buttons: opts }, a.choice), saidOn('approve', a.choice));
      dropAsk(id, q.id);
      if (yes) keepOk(id, q.okey, a.choice === 'always' && q.alwaysFirst ? 'always' : 'allow', on);
      lateSaid(id, (opts.find((o) => o.id === a.choice) || opts[0]).label, yes
        ? `[The user said yes to the card you left open:]\n${on}\n\n[From Pylon: do it now, just as it was (the same command, or the same step on the same page): it goes through without asking, once. Anything else asks again. Then carry on with what waited for it.]`
        : `[The user said no to the card you left open:]\n${on}\n\n[From Pylon: don't do it, nor another way. Say so in a line, and carry on with what doesn't need it.]`, q.ask);
      keepSoon(id, q.okey, { choice: a.choice }, soonOf(id));
      saveNow();
      return true;
    }
    // Its own third answer (Always allow Runpod) is the caller's to keep.
    if (q.alwaysFirst) { answer(q.id, a.choice); saveNow(); return true; }
    answer(q.id, a.choice === 'deny' ? 'deny' : 'allow');
    saveNow();
    return true;
}
// A design, or an artboard of it, as a link in an agent's words says it: [words](design:<design>/<artboard>).
function linkedDesign(task, to) {
  const [name, board] = String(to || '').split('/').map((y) => { try { return decodeURIComponent(y); } catch (e) { return y; } });
  const ws = wsOfTask(task), D = bundle(ws).designs;
  const d = D.list().find((y) => y.item.toLowerCase() === name.trim().toLowerCase() || String(y.title).toLowerCase() === name.trim().toLowerCase());
  if (!d) throw new Error(`The design “${name.trim()}” isn’t there any more.`);
  return { ws, D, d, board, b: board ? D.boardOf(d.item, board.trim()) : null };
}

module.exports = { take,
  taskPrompt, sendNowAt, queueReply, saveNow, toQueue, queueNow, sendNow, takeWaiting, stopTask, youStep, sendQueued, handedOf, handingsNow,
  HOOK_MS, HOOK_MAX, GOES_ON, partOf, takeInbox, agentTools, inboxGot, inboxRead, forTurn, mayStop, again, fromOf, messageFor, THINGS,
  openTo, askShow, fileShown, messageTask, jobOn, jobOver, awaits, heldEnds, tellConnected, thingKey, thingsNow, replyTask,
  answerTask, linkedDesign, askWhom, askStands, askLead, askBack, leadCard, NEWS };
