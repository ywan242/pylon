'use strict';
// Jobs on a project's page (project.js): who has each now, how it stands, how long it was worked on. Opened, the messages it went
// by. They come from the messages between the agents by themselves, so there's nothing to add or change here.
// l: the jobs (null: not here yet); open: the one that's opened; msgs: what was said in it; done: those that are done show too.
const J = { l: null, open: '', msgs: null, done: false, was: '', n: 0 };
const jobClock = (at) => (isToday(at) ? new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : dayOf(at));
const pauseMark = (said) => `<span class="ui-pause" role="img" aria-label="${esc(said || 'Paused')}" title="${esc(said || 'Paused')}"></span>`;
// How it stands, beside who has it. Nobody at work on it, and not done: no word, but for code that's being looked at.
const jobState = (j) => (j.state === 'working' ? '<span class="ui-caret" role="img" aria-label="Working"></span>'
  : j.state === 'needs' ? `<span class="st need" role="button" tabindex="0" data-jneeds="${esc(j.who.id)}">Needs you</span>` : j.state === 'paused' || j.pause ? pauseMark(j.pause) : '') + (jobReview(j) ? '<span class="st">In review</span>' : '');
// Opened, a line for each part of its code: whose it is, its branch, how far it is.
const jobPart = (b) => `<button class="jm" ${b.who ? `data-jwho="${esc(b.who.id)}"` : 'disabled'}><span class="fr">${esc(b.who ? b.who.name : '')}</span><span class="ab" title="${esc(b.name)}">${esc(b.name)}</span><span class="bs">${b.said}</span></button>`;
// (Its conversation may be gone: nowhere to go then.)
const jobMsg = (m) => `<button class="jm" ${m.task && m.step >= 0 ? `data-jstep="${esc(`${m.task}:${m.step}`)}"` : 'disabled'}><span class="fr">${esc(m.from.name)} to ${esc(m.to.name)}</span><span class="ab">${esc(m.line)}</span><time>${esc(jobClock(m.at))}</time></button>`;
function jobRow(j) {
  const on = J.open === j.id && !!J.msgs, parts = on ? jobParts(j) : [];
  return `<div><button class="pjrow pln${isDone(j) ? ' dn' : ''}" data-job="${esc(j.id)}" aria-expanded="${on}"><span class="nm" title="${esc(j.name)}">${esc(j.name)}</span><span class="by"><span class="ui-mark">${letter(j.who.name)}</span><span class="wn" title="${esc(jobWhos(j).join(', '))}">${esc(jobWho(j))}</span>${jobState(j)}</span>${jobTimer('span', 'tm', j, Date.now())}</button>${on ? `<div class="jms">${parts.length ? `<div class="jbs">${parts.map(jobPart).join('')}</div>` : ''}${J.msgs.map(jobMsg).join('')}</div>` : ''}</div>`;
}
function jobsSection() {
  if (!J.l) return '';
  const open = J.l.filter((j) => !isDone(j)), done = J.l.filter(isDone);
  return section('pjjobs', 'Jobs', 0, '', rowsOr(open.map(jobRow).concat(J.done ? done.map(jobRow)
    : done.length ? [`<button class="pjrow" data-jdone="1"><span class="pjall">Show ${done.length} done</span><span class="wh"></span><span class="lico">${svg(I.right, 12)}</span></button>`] : []), 'No jobs yet.'));
}
async function loadJobs() {
  const n = ++J.n, id = J.open;
  const [l, one] = await Promise.all([api.invoke('project-jobs', { id: ID }), id ? api.invoke('project-job', { project: ID, id }).catch(() => null) : null]).catch(() => [null, null]);
  if (n !== J.n || !l) return; // (asked again since; or it couldn't be got: what's there stays)
  J.l = l;
  if (id) J.open = one ? one.id : ''; // (put into another meanwhile: that one)
  J.msgs = one && one.messages;
  const s = JSON.stringify([l, J.msgs, J.done]);
  if (s === J.was) return;
  J.was = s; show();
}
async function openJob(id) {
  J.open = J.open === id ? '' : id; J.msgs = null;
  if (J.open) await loadJobs(); else { J.was = ''; draw(); }
}
// Come from a job's name on a message: with that one open, in view.
async function jobAsked() {
  const id = await api.invoke('project-job-asked', { id: ID }).catch(() => '');
  if (!id) return;
  J.open = id; J.msgs = null;
  await Promise.all([loadJobs(), first]);
  if (J.l && J.l.some((j) => j.id === id && isDone(j))) { J.done = true; draw(); }
  const b = [...document.querySelectorAll('[data-job]')].find((x) => x.dataset.job === id);
  if (b) { b.focus({ preventScroll: true }); b.parentElement.scrollIntoView({ block: 'nearest' }); }
}
// A click here. → whether it was for one of these.
async function jobClick(e) {
  const q = (s) => e.target.closest(s);
  let b;
  if ((b = q('[data-jneeds]'))) { await call('open-task', { id: b.dataset.jneeds, front: true }); return true; }
  if ((b = q('[data-jwho]'))) { await call('open-task', { id: b.dataset.jwho }); return true; }
  if ((b = q('[data-jstep]'))) { const [id, step] = b.dataset.jstep.split(':'); await call('open-task', { id, step: Number(step) }); return true; }
  if ((b = q('[data-job]'))) { await openJob(b.dataset.job); return true; }
  if (q('[data-jdone]')) { J.done = true; draw(); return true; }
  return false;
}
document.addEventListener('keydown', (e) => { const b = (e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-jneeds]'); if (b) { e.preventDefault(); b.click(); } });
const jobsLater = settle(loadJobs, 150, true);
// (Behind another page it hears of it once it's on screen again.)
api.on('project-jobs', (d) => { if (!d || d.id !== ID) return; if (d.open) jobAsked(); else if (api.seen()) jobsLater(); });
every(10000, () => jobsTick(Date.now()));
