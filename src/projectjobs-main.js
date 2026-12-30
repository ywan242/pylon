'use strict';
const { ProjectJobs, tidy, LONG } = require('./project-jobs');
const SHARE = require('./shared');
const { readJson, writeJson } = require('./ground');
// Handed in (main.js, give):
//   ai-main: aiPaused
//   asks-main: cardsWait
//   ground: sendPages taskName wsFor isQuitting
//   main: conns devices
//   projects-main: projects projectOf workOf onProject
//   run-main: isBusy atRest
let cardsWait, sendPages, taskName, wsFor, isQuitting, conns, devices, projects, projectOf, workOf, isBusy, atRest, aiPaused, onProject;
function take(o) {
  ({ cardsWait = cardsWait, sendPages = sendPages, taskName = taskName, wsFor = wsFor, isQuitting = isQuitting, conns = conns,
    devices = devices, projects = projects, projectOf = projectOf, workOf = workOf, isBusy = isBusy, atRest = atRest, aiPaused = aiPaused,
    onProject = onProject } = o);
}

/* ---------- A project's jobs (src/project-jobs.js) ---------- */
let J = null;
const FILE = 'project-jobs.json';
const projectFor = (t) => (projectOf(workOf(t)) || { id: '' }).id;
function makeJobs() {
  const mark = (s, f) => { const job = s.job && f(s.job); if (!s.job || job === s.job) return s; const x = Object.assign({}, s, { job }); if (!job) delete x.job; return x; };
  J = new ProjectJobs({
    load: () => readJson(FILE, []), save: (l) => writeJson(FILE, l),
    tasks: () => conns.tasks, task: (id) => conns.task(id), project: projectFor, busy: isBusy,
    under: (a, b) => { for (let t = a, n = 0; t && t.kind === 'agent' && t.parent && n < 50; t = conns.task(t.parent), n++) if (t.parent === b.id) return true; return false; },
    // (A card left open is looked at only once its agent is at rest: while it works, it works.)
    cards: (t) => t.status === 'needs' || (atRest(t) && cardsWait(t).length > 0),
    name: (id) => { const t = conns.task(id); return t ? taskName(t) : ''; },
    changed: (id) => { sendPages('project-jobs', { id }); if (devices) devices.phones.project(id); },
    later: () => setImmediate(() => { if (!isQuitting()) look(); }),
mark: (ids, f) => { for (const t of ids.map((x) => conns.task(x)).filter(Boolean)) conns.updateTask(t.id, { steps: (t.steps || []).map((x) => mark(x, f)), queue: (t.queue || []).map((x) => mark(x, f)), ...(t.job ? { job: f(t.job) || undefined } : {}) }); },
  });
  Object.assign(J, { tell: jobsNote, heard: jobsTold }); // (what a turn begins with: run-main.js)
  try { J.mend(); } catch (e) { console.error('The jobs after a crash:', e); }
  process.on('exit', () => { try { J.shut(); } catch (e) { console.error('Saving the jobs:', e.message); } });
  conns.on('tasks', soon);
  soon();
  return J;
}
const look = () => { try { J.look(); } catch (e) { console.error('Looking at the jobs:', e); } };
// Something in a conversation changed, which is mostly a step of a turn: only when who works, waits or has mail is new are they looked at.
let soonT = null, stood = '';
function soon() {
  if (soonT || !J.items.length) return;
  soonT = setTimeout(() => {
    soonT = null;
    if (isQuitting()) return;
    const now = conns.tasks.filter((t) => !t.archived && !t.there).map((t) => [t.id, t.status, isBusy(t), atRest(t), (t.queue || []).length, t.turnAt, (t.open || []).length, t.interrupted, t.name].join()).join('|');
    if (now === stood) return;
    stood = now;
    look();
  }, 400);
}
const live = (id) => { const p = projects().get(String(id || '')); return p && !p.archived ? p : null; };
// (One nobody is at work on, with an agent that's paused among those who have it: its mark, and what that says.)
const withPause = (j) => { const p = j && j.state === 'open' && (j.whos || [j.who]).map((w) => aiPaused(conns.task(w.id))).find(Boolean); return p ? Object.assign({}, j, { pause: p }) : j; };
const projectJobs = (id) => (live(id) ? J.list(String(id)).map(withPause) : []);
const projectJob = (id, job) => (live(id) ? withPause(J.one(String(id), String(job || ''))) : null);

/* ---------- What an agent is told ---------- */
// With its turn: the open jobs by name, so what it gives out goes on under the one that's there. Only when there's one it hasn't
// heard of (each line is read again at every step), and all of them again when its conversation is new or was shortened (whole).
// It counts as told once it has done something with the turn (jobsTold). In a guest's turn: only what they see too.
const toldNow = new Map(); // task id → { who, names }
function jobsNote(t, whole, room = Infinity) { // (longer than room: nothing, and it isn't told)
  toldNow.delete(t.id);
  if (whole && t.jobsTold) conns.updateTask(t.id, { jobsTold: null });
  const p = t.kind === 'agent' && !t.there && projectOf(t), lead = (x) => { const up = x.parent && conns.task(x.parent); return up && !up.archived ? up.id : ''; };
  if (!p || !J || !J.items.length) return '';
  try {
    const all = onProject(p), mates = all.filter((x) => x.id !== t.id && (lead(x) === t.id || lead(t) === x.id || lead(x) === lead(t)));
    if (!mates.length) return ''; // (nobody to give work to)
    const who = t.turnOf ? t.turnOf.id : '', g = who && SHARE.guestOf(p, who), ids = g ? all.filter((x) => SHARE.has(g, x, (y) => { const up = y.parent && conns.task(y.parent); return up && !up.archived && projectOf(up) === p ? up : null; })).map((x) => x.id) : [];
    const l = J.names(t, all.filter((x) => lead(x) === t.id).map((x) => x.id), who ? (j) => !!J.forGuest(j, ids) : undefined);
    const cut = (j) => (j.name.length > 120 ? j.name.slice(0, 120).replace(/\s+\S*$/, '') + '…' : j.name), had = ((t.jobsTold || {})[who] || []);
    const names = l.open.concat(l.done).map(cut), list = (x) => x.map((j) => `“${cut(j)}”`).join(', ');
    if (!l.open.concat(l.done).some((j) => !had.includes(cut(j)) && (whole || !had.length || j.by !== t.id))) return ''; // (what it named itself it knows)
    const line = `[Pylon: ${[l.open.length ? `Open jobs: ${list(l.open)}${l.more ? ` and ${l.more} more` : ''}.` : '', l.done.length ? `Done lately: ${list(l.done)}.` : ''].filter(Boolean).join(' ')}]\n\n`;
    if (line.length > room) return '';
    toldNow.set(t.id, { who, names: [...new Set(had.concat(names))].slice(-60) });
    return line;
  } catch (e) { console.error('The jobs an agent is told:', e); return ''; }
}
function jobsTold(id) {
  const n = toldNow.get(id), t = n && conns.task(id);
  toldNow.delete(id);
  if (t) conns.updateTask(id, { jobsTold: Object.assign({}, t.jobsTold, { [n.who]: n.names }) });
}

/* ---------- pyl agents jobs ---------- */
const STATE = { needs: 'waits for the user', working: 'working', open: 'open', paused: 'paused until the user says go', done: 'done' };
const long = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const when = (at) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const lineFor = (j) => [`“${j.name}”`, j.who.name, STATE[j.state], long(j.ms + (j.since ? Date.now() - j.since : 0))].filter(Boolean).join(' · ');
function jobsCmd(argv, ctx) {
  const val = (f) => { const at = argv.findIndex((a) => a === f || a.startsWith(f + '=')), eq = at >= 0 && argv[at] !== f; if (at < 0) return null; const v = tidy(eq ? argv[at].slice(f.length + 1) : argv[at + 1]); argv = argv.filter((a, i) => i !== at && (eq || i !== at + 1)); return v; };
  const into = val('--into'), call = val('--name');
  const me = ctx.task && conns.task(ctx.task), mine = me && projectOf(workOf(me)), flags = argv.filter((a) => /^--/.test(a)), name = argv.filter((a) => !/^--/.test(a)).join(' ').trim();
  const odd = flags.find((f) => !/^--(paused|done|go|new)$/.test(f)), what = flags.length ? flags[0].slice(2) : '';
  if (odd || flags.length + (into !== null) + (call !== null) > 1) return { out: `${odd ? `pyl agents jobs takes no ${odd}` : 'One at a time'}: pyl agents jobs ["<name>" [--paused|--go|--done|--new|--name "<shorter>"|--into "<another>"]]`, code: 64 };
  const l = mine ? [mine] : me && !me.assistant ? [] : projects().live(wsFor(ctx));
  if (!l.length) return { out: 'Jobs are a project’s, and you’re on none.', code: 64 };
  if (into !== null && (!name || !into || /^--/.test(into))) return { out: 'Say which job goes into which: pyl agents jobs "<name>" --into "<the one that stays>"', code: 64 };
  if (call !== null && (!name || !call || /^--/.test(call))) return { out: 'Say which job, and its new name: pyl agents jobs "<name>" --name "<3 to 6 words>"', code: 64 };
  if (!name) {
    if (what) return { out: `Say which job: pyl agents jobs "<name>" --${what}`, code: 64 };
    const out = l.map((p) => {
      const all = J.list(p.id), open = all.filter((j) => j.state !== 'done'), done = all.filter((j) => j.state === 'done');
      return [`${p.name}: ${open.length ? '' : 'no open jobs'}`.trim(), ...open.map((j) => '  ' + lineFor(j)), ...(done.length ? [`  Done, the last of ${done.length}:`, ...done.slice(0, 10).map((j) => '  ' + lineFor(j))] : [])].join('\n');
    });
    return { out: out.join('\n\n'), code: 0 };
  }
  const j = l.map((p) => J.named(p.id, name)).find(Boolean);
  if (!j) { const near = l.flatMap((p) => J.of(p.id)).filter((x) => J.alike(x.name, name)).slice(-3); return { out: `No job “${name}”.${near.length ? ` Close to it: ${near.map((x) => `“${x.name}”`).join(', ')}.` : ' pyl agents jobs lists them.'}`, code: 64 }; }
  if (into !== null) {
    if (ctx.crew) return { out: 'Only the agent itself puts jobs together.', code: 3 };
    const to = J.named(j.project, into);
    if (!to) return { out: `No job “${into}” on that project. pyl agents jobs lists them.`, code: 64 };
    if (to === j) return { out: `“${name}” is in “${j.name}” already.`, code: 64 };
    J.into(to, j);
    return { out: `“${j.name}” is in “${to.name}” now, with its messages and its time. ${lineFor(J.row(to))}. To take it out again: pyl agents jobs "${j.name}" --new`, code: 0 };
  }
  if (call !== null) {
    if (ctx.crew) return { out: 'Only the agent itself names a job.', code: 3 };
    const has = J.named(j.project, call), was = j.name;
    if (has && has !== j) return { out: `“${has.name}” is another job there. If it’s the same: pyl agents jobs "${j.name}" --into "${has.name}"`, code: 64 };
    J.call(j, call);
    return { out: `“${was}” is called “${j.name}” now; the old name still finds it.${j.name.length > LONG ? ' Still long for the list: 3 to 6 words are enough.' : ''}`, code: 0 };
  }
  if (what === 'new') {
    if (ctx.crew) return { out: 'Only the agent itself takes jobs apart.', code: 3 };
    const x = J.apart(j, name);
    return x ? { out: `“${x.name}” is a job of its own again. ${lineFor(J.row(x))}. The time so far stays with “${j.name}”.`, code: 0 } : { out: `“${j.name}” is one job already: nothing in it was given as “${name}” beside something else.`, code: 64 };
  }
  if (what) {
    if (ctx.crew) return { out: 'Only the agent itself says how a job stands.', code: 3 };
    J.set(j, what, me ? me.id : '');
    return { out: `${lineFor(J.row(j))}.`, code: 0 };
  }
  const x = J.one(j.project, j.id);
  return { out: [lineFor(x), ...x.messages.map((m) => `  ${when(m.at)} · ${m.from.name} to ${m.to.name}: ${m.line}`), ...(x.messages.some((m) => m.task) ? ['', `A message in full: pyl agents show "<agent>", or pyl agents find "<words>" --in "<agent>"`] : [])].join('\n'), code: 0 };
}

module.exports = { take,
  makeJobs, projectJobs, projectJob, jobsCmd };
