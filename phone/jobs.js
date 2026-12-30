'use strict';
// A project's jobs on the phone: their rows on its page, one opened as a sheet, and from a message in it to its place in the
// conversation. The Mac's: ui/pages/project-jobs.js; what both share: ui/pages/jobs.js.
const { jobTimer, jobsTick, isDone, jobWho, jobReview, jobParts } = require('../ui/pages/jobs.js');
const { esc } = require('../ui/pages/md.js');

// o: { $, S (app.js), say(words) (over the page), pjCall, upSheet, inPj, go, draw() (its page again), timeOf, folds() (fold.js), right: the arrow, pauseMark(said) }
function jobber({ $, S, say, pjCall, upSheet, inPj, go, draw, timeOf, folds, right, pauseMark }) {
  // open: the job on the sheet; want: the one to open once its project is here; all: the project whose done ones show; to: the place to go to in a conversation.
  const J = { open: '', want: '', all: '', to: null, n: 0 };
  const now = () => Date.now() - S.skew;
  const state = (j) => (j.state === 'working' ? '<i class="jcur" role="img" aria-label="Working"></i>' : j.state === 'needs' ? '<span class="ndy">Needs you</span>' : j.state === 'paused' || j.pause ? pauseMark(j.pause) : '') + (jobReview(j) ? '<span>In review</span>' : '');
  const line = (j, needs) => `<span class="jw">${esc(jobWho(j))}</span>${needs || state(j)}${jobTimer('em', '', j, now())}`;
  const row = (j) => `<button class="r jr" data-job="${esc(j.id)}"><span class="c"><b class="jb${isDone(j) ? ' dn' : ''}">${esc(j.name)}</b><small class="jl">${line(j)}</small></span></button>`;
  function rows(d) {
    if (!d.jobs) return ''; // (a Mac with an older Pylon)
    const open = d.jobs.filter((j) => !isDone(j)), done = d.jobs.filter(isDone);
    return '<h2 class="g fpg"><span>Jobs</span></h2>' + (open.map(row).join('') + (J.all === d.id ? done.map(row).join('') : done.length ? `<button class="r" data-jdone="1"><span class="c"><span class="all">Show ${done.length} done</span></span>${right}</button>` : '') || '<p class="empty">No jobs yet.</p>');
  }
  const sheet = () => $('.sh .dgs[data-jobon]');
  const msg = (m) => `<button class="r jr" ${m.task && m.step >= 0 ? `data-jstep="${esc(`${m.task}:${m.step}`)}"` : 'disabled'}><span class="c"><span class="t"><b>${esc(m.from.name)} to ${esc(m.to.name)}</b><em>${esc(timeOf(m.at))}</em></span><small>${esc(m.line)}</small></span></button>`;
  // A part of its code: whose it is, its branch, how far it is.
  const part = (b) => `<button class="r jr" ${b.who ? `data-jwho="${esc(b.who.id)}"` : 'disabled'}><span class="c"><span class="t"><b>${esc(b.who ? b.who.name : b.name)}</b><em>${b.said}</em></span>${b.who ? `<small>${esc(b.name)}</small>` : ''}</span></button>`;
  // A job as a sheet; one that's open is brought up to date. fresh: it was tapped.
  async function open(id, fresh) {
    const n = ++J.n, p = inPj();
    let j = null;
    try { j = await pjCall('job', { job: id }); } catch (e) { if (!fresh) return; }
    if (n !== J.n || p !== inPj() || (!fresh && !sheet())) return;
    if (!j) { if (fresh) say('That job isn’t there any more.'); return; }
    J.open = id;
    const parts = jobParts(j);
    const was = sheet() ? sheet().scrollTop : 0;
    upSheet(`<div class="dgs" data-jobon="${esc(id)}"><h3>${esc(j.name)}</h3><p class="wh jl">${line(j, j.state === 'needs' ? `<button class="ndy" data-jneeds="${esc(j.who.id)}">Needs you</button>` : '')}</p>${parts.length ? `<div class="ms">${parts.map(part).join('')}</div>` : ''}<div class="ms">${j.messages.map(msg).join('')}</div></div>`);
    if (!fresh) sheet().scrollTop = was;
  }
  // Its project came, or changed.
  function came() {
    J.to = null; // (back here before that conversation came: it opens at its end again)
    if (J.want) { const id = J.want; J.want = ''; open(id, true); } else if (sheet()) open(J.open, false);
  }
  // A tap. → whether it was for one of these.
  function tap(q) {
    let b;
    if ((b = q('[data-jneeds]'))) { S.front = { id: b.dataset.jneeds, q: '' }; go(b.dataset.jneeds); return true; }
    if ((b = q('[data-jwho]'))) { go(b.dataset.jwho); return true; }
    if ((b = q('[data-jstep]'))) { const [id, step] = b.dataset.jstep.split(':'); J.to = { id, step: Number(step) }; go(id); return true; }
    if ((b = q('[data-job]'))) { open(b.dataset.job, true); return true; }
    if (q('[data-jdone]')) { J.all = inPj(); draw(); return true; }
    return false;
  }
  // The conversation it went to is here, as far back as that place (look asks for it: to): the message, open, in the middle.
  const wants = (id) => (J.to && J.to.id === id ? J.to.step : undefined);
  async function place() {
    const t = J.to, T = S.talk;
    if (!t || !T || T.id !== t.id) { if (T) J.to = null; return; }
    J.to = null;
    const k = String(t.step), at = () => { const e = $(`#items [data-open="${CSS.escape(k)}"]`); return e && (e.closest('.fm-msg') || e); };
    S.end = false; S.open.add(k);
    if (!T.items.some((x) => x.k === k)) {
      // It's in the line of its turn: the last one that begins before it.
      const x = T.items.filter((y) => y.t === 'fold' && Number(y.k.slice(1)) <= t.step).pop();
      if (x) await folds().show(x.k, (l) => { const e = l.find((y) => (y.in || []).some((z) => z.k === k)); if (e) S.open.add(e.k); });
    }
    if (!S.talk || S.talk.id !== t.id) return;
    S.end = false; draw();
    const e = at(), sc = $('.scroll');
    if (e) e.scrollIntoView({ block: e.offsetHeight > sc.clientHeight / 2 ? 'start' : 'center' });
  }
  const tick = () => { if (!document.hidden) jobsTick(now()); };
  setInterval(tick, 10000); document.addEventListener('visibilitychange', tick);
  return { rows, came, tap, wants, place, ask: (id) => { J.want = id; } };
}
module.exports = { jobber };
