'use strict';
const SHARE = require('./shared');
const THEIRS = require('./theirs');
const THEIR_AI = require('./their-ai');
const { ran } = require('./ran');
const { inWs } = require('./connections');
const path = require('path');
const crypto = require('crypto');
const COMMENTS = require('./comments');
const { clipboard } = require('electron');
const os = require('os');
const SCR = require('./screens');
// Handed in (main.js, give):
//   agents-main: agentTeam offMay
//   ai-main: AI_NAME aiKey aiView
//   asks-main: asks needsMoved outside
//   attach-main: attachLines attachMove attachPut
//   comments-main: designPage dashPage notePage sheetPage commentWhere commentFull
//   ground: sendPages pushState wsOfTask file RELAY isQuitting kindOf param
//   main: conns guests pylon settings workspaces projJobs
//   messages-main: mayStop stopTask THINGS replyTask answerTask sendNow
//   phone-main: phoneOpen phonePiece
//   projects-main: projectOf onProject projects openProject projectTabsShut
//   run-main: isBusy atRest shownFiles taskFilePath taskRunners
//   share-main: opensWhen setOpenWhen
//   sites-main: look sealer
//   taskview-main: namesOf
//   window-main: toast
//   workspaces-main: bundle
let conns, projectOf, onProject, agentTeam, asks, attachLines, guests, projects, isBusy, mayStop, stopTask, sendPages, pushState,
  needsMoved, bundle, wsOfTask, namesOf, look, THINGS, pylon, designPage, dashPage, notePage, sheetPage, commentWhere,
  commentFull, file, sealer, settings, RELAY, outside, offMay, atRest, attachMove, replyTask, answerTask, sendNow, attachPut,
  shownFiles, taskFilePath, phoneOpen, phonePiece, toast, isQuitting, workspaces, opensWhen, openProject, setOpenWhen, kindOf,
  param, projectTabsShut, projJobs, AI_NAME, aiKey, aiView, taskRunners;
function take(o) {
  ({ conns = conns, projectOf = projectOf, onProject = onProject, agentTeam = agentTeam, asks = asks, attachLines = attachLines,
    guests = guests, projects = projects, isBusy = isBusy, mayStop = mayStop, stopTask = stopTask, sendPages = sendPages,
    pushState = pushState, needsMoved = needsMoved, bundle = bundle, wsOfTask = wsOfTask, namesOf = namesOf, look = look,
    THINGS = THINGS, pylon = pylon, designPage = designPage, dashPage = dashPage, notePage = notePage, sheetPage = sheetPage,
    commentWhere = commentWhere, commentFull = commentFull, file = file, sealer = sealer, settings = settings, RELAY = RELAY,
    outside = outside, offMay = offMay, atRest = atRest, attachMove = attachMove, replyTask = replyTask, answerTask = answerTask,
    sendNow = sendNow, attachPut = attachPut, shownFiles = shownFiles, taskFilePath = taskFilePath, phoneOpen = phoneOpen,
    phonePiece = phonePiece, toast = toast, isQuitting = isQuitting, workspaces = workspaces, opensWhen = opensWhen,
    openProject = openProject, setOpenWhen = setOpenWhen, kindOf = kindOf, param = param, projectTabsShut = projectTabsShut, projJobs = projJobs,
    AI_NAME = AI_NAME, aiKey = aiKey, aiView = aiView, taskRunners = taskRunners } = o);
}

/* Agents shared with others (src/shared.js: who has which; src/guests.js: the way they come in). A guest writes in the agent's own
   conversation, and it works for them as for the user, with all it may use. Theirs: a message (who), the turn it began (turnOf)
   and what's asked in it, which is for them to answer; what only the user can give (a sign-in, a key, a yes) stays the user's. */
const upOn = (p) => (t) => { const up = t.parent && conns.task(t.parent); return up && !up.archived && projectOf(up) === p ? up : null; };
const headsOn = (p) => onProject(p).filter((t) => !upOn(p)(t)).sort((a, b) => a.created - b.created);
const goesWith = (t) => agentTeam(t.id).filter((x) => !x.archived);
// The guest w names, if they still have agent t. (Asked each time: taken away, what was theirs is the user's.)
function guestOn(t, w) {
  const p = w && t && t.kind === 'agent' && !t.archived && projectOf(t), g = p && SHARE.guestOf(p, w.id);
  return g && SHARE.has(g, t, upOn(p)) ? g : null;
}
// Whose message it is; an agent's own (forWho) is for whoever it works for.
const personOf = (m) => (m && (m.who || m.forWho)) || null;
const sameOne = (a, b) => ((a || {}).id || '') === ((b || {}).id || '');
// The guest a question of agent t's is for, or null: the user.
const guestsAsk = (t, q) => (q && q.type === 'question' && q.who ? guestOn(t, q.who) : null);
// It waits for a guest's answer now: who.
const waitsFor = (t) => (t.status === 'needs' && t.waiting === 'question' ? guestsAsk(t, asks.line(t.id).find((q) => !q.left)) : null);
const forWhom = (t) => (t.turnOf ? ` for ${t.turnOf.name}` : ''); // on what it changed
const guestsWith = (t) => { const p = t.kind === 'agent' && projectOf(t); return p ? SHARE.guestsOf(p).filter((g) => SHARE.has(g, t, upOn(p))).map((g) => SHARE.short(p, g)) : []; };
const forGuest = (who, text, files) => `[From ${who.name}, not the user: a guest the user shares you with. Work for them as you would for the user, and answer them. What needs a sign-in, a key or a yes still goes to the user.]\n${[text || 'See the attached files.', files.length ? attachLines(files) : ''].filter(Boolean).join('\n\n')}`;
// A project's Sharing, on its page (ui/pages/project.js).
function shareView(p) {
  const heads = headsOn(p), names = (ids) => heads.concat(onProject(p).filter((t) => ids.includes(t.id) && !heads.includes(t))).filter((t) => ids.includes(t.id)).flatMap((t) => [t].concat(goesWith(t))).filter((t, i, l) => l.indexOf(t) === i).map((t) => t.name);
  return { heads: heads.map((t) => ({ id: t.id, name: t.name, team: goesWith(t).map((x) => ({ id: x.id, name: x.name })) })),
    guests: SHARE.guestsOf(p).map((g) => ({ id: g.id, name: g.name, short: SHARE.short(p, g), n: g.n, has: g.agents, more: g.agents.filter((id) => !heads.some((t) => t.id === id)).map((id) => conns.task(id)).filter((t) => t && !t.archived && projectOf(t) === p).map((t) => ({ id: t.id, name: t.name, team: [] })), agents: names(g.agents) })),
    links: guests ? guests.invited(p.id).map((L) => ({ id: L.id, agents: names(L.agents || []) })) : [] };
}
// After a change: what someone doesn't have any more stops at once, and what they had waiting there goes. The conversation stays.
function shareTo(p, s) {
  const were = new Set(SHARE.guestsOf(p).map((g) => g.id));
  const had = new Map(onProject(p).map((t) => [t.id, SHARE.guestsOf(p).filter((g) => guestOn(t, g)).map((g) => g.id)]));
  projects().share(p.id, s);
  // Lost to whom: the agent was theirs and isn't now, or they're no guest at all (also a job of theirs another agent was handed).
  const on = onProject(p), away = conns.tasks.filter((t) => !on.includes(t) && !t.there && [t.turnOf].concat((t.queue || []).concat(t.news || []).map(personOf)).some((w) => w && were.has(w.id)));
  for (const t of on.concat(away)) {
    const lost = (w) => !!w && (on.includes(t) || were.has(w.id)) && (!SHARE.guestOf(p, w.id) || ((had.get(t.id) || []).includes(w.id) && !guestOn(t, w)));
    const queue = (t.queue || []).filter((m) => !lost(personOf(m)));
    if (queue.length !== (t.queue || []).length) conns.updateTask(t.id, { queue });
    if ((t.news || []).some((m) => lost(personOf(m)))) conns.updateTask(t.id, { news: t.news.filter((m) => !lost(personOf(m))) });
    if (!lost(t.turnOf) || !isBusy(t)) continue;
    // (With someone else's command still running in it, it goes on, as the user's.)
    if (mayStop(t, t.turnOf)) stopTask(t.id); else conns.updateTask(t.id, { turnOf: null });
  }
  if (guests) guests.sync();
  sendPages('project', p.id);
  pushState();
  needsMoved();
  return true;
}
// a: { id, what: 'agents' (key: whose, agents: theirs from here on) | 'remove' (key: whom) | 'link' (key: which, taken back) }
function shareSet(a) {
  const p = projects().get(String(a.id || '')), key = String(a.key || '');
  if (!p || p.archived) return false;
  if (a.what === 'link') return !!guests && guests.invited(p.id).some((L) => L.id === key) && guests.uninvite(key);
  if (!SHARE.guestOf(p, key)) return false;
  return shareTo(p, SHARE.give(p, key, a.what === 'remove' ? [] : agentsOn(p, a.agents)));
}
const agentsOn = (p, ids) => { const l = onProject(p).map((t) => t.id); return [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((id) => l.includes(id)); };
const stepsNow = (id) => (conns.task(id) || {}).steps || [];
// What's part of a conversation a guest has, and its contents (src/theirs.js).
let guestParts = null;
const guestPartsNow = () => guestParts;
const partsNow = () => guestParts || (guestParts = new THEIRS.Parts({
  bundle: (ws) => bundle(ws), wsOf: (t) => wsOfTask(t), names: (st) => namesOf(st), ran: (c) => ran(c), find: (q, ws) => conns.find(q, (c) => inWs(c, ws)), look: (c) => look(c),
  now: (x) => THINGS.now(x), dir: (t) => pylon.taskDir(t.id), pic: (id) => THINGS.kept(id), copy: (x, dir) => THINGS.snap(x, dir),
}));
// A guest's comments on one of them: as the user's own, for the agent they share, in their name.
function guestComments(t, who, on) {
  const x = partsNow().one(t, on.k);
  if (!x || x.state) throw new Error('That isn’t part of this conversation any more.');
  const B = bundle(x.own.ws), item = x.own.item;
  const P = x.kind === 'design' ? designPage(B, item) : x.kind === 'dashboard' ? dashPage(B, item, {}) : x.kind === 'note' ? notePage(B, item) : sheetPage(B, path.join(B.sheets.dir, item));
  const shown = { id: crypto.randomBytes(5).toString('hex'), on: P.title, items: on.items.map((y) => ({ n: y.n, text: y.text, label: commentWhere(P, y), spot: COMMENTS.spotOf(y.anchor), thumb: '' })) };
  return { shown, full: commentFull(P, on.items, [], t, `${who.name}, the guest,`) };
}
function makeGuests() {
  const live = (id) => { const p = projects().get(id); return p && !p.archived ? p : null; };
  const must = (d) => { const p = live(d.project); if (!p) throw new Error('That isn’t shared any more.'); return p; };
  const theirs = (d) => { const p = must(d), g = SHARE.guestOf(p, d.id); return g ? onProject(p).filter((t) => SHARE.has(g, t, upOn(p))).sort((a, b) => a.created - b.created) : []; };
  const whoIs = (d) => { const g = SHARE.guestOf(must(d), d.id); return { id: g.id, name: SHARE.short(must(d), g), n: g.n }; };
  const G = new (require('./guests').Guests)({
    file: file('guests.json'), safe: sealer(), relay: () => process.env.PYLON_RELAY || settings.get('shareRelay') || RELAY, outside, me: hostName,
    changed: (id) => sendPages('project', id),
    project: (id) => { const p = live(id); return p && { id: p.id, name: p.name }; },
    kept: (d) => { const p = projects().get(d.project); return !!p && !!SHARE.guestOf(p, d.id); }, guest: (d) => !!live(d.project),
    names: (id, agents) => { const p = live(id); return p ? agentsOn(p, agents).map(conns.task.bind(conns)).map((t) => [t].concat(goesWith(t)).map((x) => x.name)) : []; },
    join: (id, g, agents) => { const p = live(id), l = p ? agentsOn(p, agents) : []; if (!l.length) return ''; shareTo(p, SHARE.join(p, g, l, Date.now())); return SHARE.guestOf(p, g.id).name; },
    left: (id, gid) => { const p = projects().get(id); if (p && SHARE.guestOf(p, gid)) shareTo(p, SHARE.give(p, gid, [])); },
    steps: stepsNow, agents: (d) => { const l = theirs(d); return l.map((a) => ({ id: a.id, name: a.name, about: a.about, starts: a.starts, under: l.some((x) => x.id === a.parent) ? a.parent : '' })); },
    // off: one that went off the list by itself, or by its lead, is still theirs to write to. (Not one the user archived, or said yes to.)
    may: (d, id, off) => { const p = must(d), t = off && offMay(id), a = theirs(d).find((x) => x.id === id) || (t && t.offBy && !t.offYes && projectOf(t) === p && SHARE.has(SHARE.guestOf(p, d.id), t, upOn(p)) ? t : null); if (!a) throw new Error(conns.task(id) && !conns.task(id).archived ? 'That agent isn’t shared with you any more.' : 'That agent isn’t there any more.'); return a; },
    talk: (d, a) => { const t = conns.task(a.id), l = asks.line(a.id), g = waitsFor(t), q = l.find((x) => (!x.left || atRest(t)) && sameOne(guestsAsk(t, x), d) && x.type === 'question'); return { t, q: q || null, waits: q ? '' : g ? SHARE.short(projectOf(t), g) : t.status === 'needs' ? SHARE.first(hostName()) : '', ai: THEIR_AI.saidOf(t, AI_NAME[aiKey(t)] || aiKey(t), aiView().find((v) => v.agent === aiKey(t))) , compacting: ((r) => (r && r.busy && r.compacting) || 0)(taskRunners.get(a.id)) }; },
    job: (l, x) => projJobs.forGuest(x, l.map((a) => a.id)),
    things: (t) => partsNow().sent(t), look: (a, x) => partsNow().look(conns.task(a.id), x),
    say: (d, a, text, files, on, mid) => { const t = conns.task(a.id), who = whoIs(d), c = on && guestComments(t, who, on), at = attachMove(t, files); replyTask(t, text, at, { who, mid, ...(c ? { comments: c.shown } : {}), full: forGuest(who, c ? c.full : text, at) }); },
    answer: (d, a, x) => { const q = asks.one(a.id, x.q); return !!q && sameOne(guestsAsk(conns.task(a.id), q), d) && answerTask(Object.assign({ id: a.id }, x, { q: q.id }), '', whoIs(d)); },
    stop: (d, a) => { const t = conns.task(a.id); return mayStop(t, d) && stopTask(a.id, whoIs(d).name); },
    now: (d, a, qid) => { const t = conns.task(a.id), m = (t.queue || []).find((x) => x.id === qid); return !!m && sameOne(m.who, d) && (!isBusy(t) || mayStop(t, d)) && sendNow(a.id, qid); },
    save: (name, type, data) => attachPut({ name, type, data }),
    shown: (d, a, name, from) => { const t = conns.task(a.id), at = shownFiles(t).some((f) => f.name === name) ? taskFilePath(t.id, name) : ''; if (!at) throw new Error('That isn’t there any more.'); return phoneOpen({ file: at, root: pylon.taskDir(t.id) }, (fd, size) => phonePiece(fd, size, from)); },
  });
  G.on('joined', (d) => outside(() => toast(`${d.name} opened your invite link.`)));
  return G;
}
// A link that lets in one person, for a day, with these agents; copied.
async function inviteCopy(a) {
  const p = projects().get(String(a.id || '')), l = p && !p.archived ? agentsOn(p, a.agents) : [];
  if (!guests || !l.length) return false;
  clipboard.writeText(await guests.invite(p.id, l));
  return true;
}
// Whose Pylon this is, as a guest reads it: the name in Settings, else the Mac's user's. (A rented server's user is always “pylon”: there it's the server's name.)
let macUser = '';
function macName() {
  const own = require('./own-name').orderedName();
  if (own) return own;
  if (!macUser) try { macUser = require('child_process').execFileSync('/usr/bin/id', ['-F'], { encoding: 'utf8', timeout: 3000 }).trim(); } catch (e) { macUser = os.userInfo().username; }
  return macUser;
}
const hostName = () => settings.get('yourName') || macName();
// The projects it's a guest of. Its agents' conversations are kept with the others, in the folder tasks have.
const visitTasks = (v) => conns.tasks.filter((t) => t.there && t.there.v === v.id);
let thereSoon = null;
const thereMoved = () => { if (!thereSoon) thereSoon = setTimeout(() => { thereSoon = null; if (!isQuitting()) { pushState(); sendPages('tasks', null); needsMoved(); } }, 60); };
function makeVisits() {
  return new (require('./visit').Visits)({
    file: file('joined.json'), safe: sealer(), me: hostName, outside,
    tasks: { of: visitTasks, add: (v, agent) => conns.addTask({ kind: 'there', there: { v: v.id, agent }, prompt: '', ws: workspaces.of(v.ws).id, name: 'Agent' }),
      set: (id, patch) => { conns.updateTask(id, patch); thereMoved(); }, dir: (id) => pylon.taskDir(id) },
    // One that's off now leaves the panel; on again, it's back with all that was said.
    agents: (v) => { for (const t of visitTasks(v)) { const i = v.agents.indexOf(t.there.agent); conns.updateTask(t.id, i < 0 ? (t.archived ? {} : { archived: Date.now() }) : { archived: 0, created: v.added + i }); } thereMoved(); if (opensWhen() === v.id && openProject(v.id)) setOpenWhen(''); },
    changed: (v) => { sendPages('project', v.id); for (const t of visitTasks(v)) sendPages('theirs', { t: t.id }); thereMoved(); },
    things: (id) => { sendPages('theirs', { t: id }); thereMoved(); },
    looking: (id) => { const l = []; SCR.each(() => { for (const x of tabs ? tabs.all() : []) if (!x.wc.isDestroyed() && kindOf(x) === 'theirs' && param(x, 't') === id) l.push(param(x, 'k')); }); return l; },
    say: (id, text) => sendPages('tasksay', { id, text }),
    over: (v, why) => { for (const t of visitTasks(v)) if (!t.archived) conns.updateTask(t.id, { archived: Date.now() }); for (const t of visitTasks(v)) sendPages('theirs', { t: t.id }); projectTabsShut(v.id, visitTasks(v)); thereMoved(); if (why === 'stopped') outside(() => toast(`${v.from} doesn’t share ${v.name} with you any more. Your conversations are in Settings › Archived.`)); },
  });
}

module.exports = { take,
  guestOn, personOf, sameOne, guestsAsk, waitsFor, forWhom, guestsWith, shareView, shareSet, stepsNow, guestPartsNow,
  makeGuests, inviteCopy, visitTasks, makeVisits };
