'use strict';
const { ProjectJobs, tidy } = require('./project-jobs');
const { readJson, writeJson } = require('./ground');
// Handed in (main.js, give):
//   ai-main: aiPaused
//   asks-main: cardsWait
//   ground: sendPages taskName wsFor isQuitting
//   main: conns devices
//   projects-main: projects projectOf workOf
//   run-main: isBusy atRest
let cardsWait, sendPages, taskName, wsFor, isQuitting, conns, devices, projects, projectOf, workOf, isBusy, atRest, aiPaused;
function take(o) {
  ({ cardsWait = cardsWait, sendPages = sendPages, taskName = taskName, wsFor = wsFor, isQuitting = isQuitting, conns = conns,
    devices = devices, projects = projects, projectOf = projectOf, workOf = workOf, isBusy = isBusy, atRest = atRest, aiPaused = aiPaused } = o);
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
// (One nobody is at work on, with an agent that's paused: its mark, and what that says.)
const withPause = (j) => { const p = j && j.state === 'open' && aiPaused(conns.task(j.who.id)); return p ? Object.assign({}, j, { pause: p }) : j; };
const projectJobs = (id) => (live(id) ? J.list(String(id)).map(withPause) : []);
const projectJob = (id, job) => (live(id) ? withPause(J.one(String(id), String(job || ''))) : null);

/* ---------- pyl agents jobs ---------- */
const STATE = { needs: 'waits for the user', working: 'working', open: 'open', paused: 'paused until the user says go', done: 'done' };
const long = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const when = (at) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const lineFor = (j) => [`“${j.name}”`, j.who.name, STATE[j.state], long(j.ms + (j.since ? Date.now() - j.since : 0))].filter(Boolean).join(' · ');
function jobsCmd(argv, ctx) {
  const at = argv.findIndex((a) => /^--into(=|$)/.test(a)), into = at < 0 ? null : tidy(argv[at].includes('=') ? argv[at].slice(7) : argv[at + 1]);
  if (at >= 0) argv = argv.filter((a, i) => i !== at && (i !== at + 1 || argv[at].includes('=')));
  const me = ctx.task && conns.task(ctx.task), mine = me && projectOf(workOf(me)), flags = argv.filter((a) => /^--/.test(a)), name = argv.filter((a) => !/^--/.test(a)).join(' ').trim();
  const odd = flags.find((f) => !/^--(paused|done|go|new)$/.test(f)), what = flags.length ? flags[0].slice(2) : '';
  if (odd || flags.length > 1 || (flags.length && into !== null)) return { out: `${odd ? `pyl agents jobs takes no ${odd}` : 'One at a time'}: pyl agents jobs ["<name>" [--paused|--go|--done|--new|--into "<another>"]]`, code: 64 };
  const l = mine ? [mine] : me && !me.assistant ? [] : projects().live(wsFor(ctx));
  if (!l.length) return { out: 'Jobs are a project’s, and you’re on none.', code: 64 };
  if (into !== null && (!name || !into || /^--/.test(into))) return { out: 'Say which job goes into which: pyl agents jobs "<name>" --into "<the one that stays>"', code: 64 };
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
