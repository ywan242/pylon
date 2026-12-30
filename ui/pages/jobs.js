'use strict';
// A project's jobs, what the Mac's page and the phone share: how long one was worked on, and that this counts on by itself.
// A job: { id, name, who: { id, name }, state: 'working' | 'needs' | 'paused' | 'open' | 'done', ms, since, at }. ms: worked so
// far, without the stretch that runs now; since: when that began, 0 while nobody works on it.
const jobTime = (ms) => {
  const n = Math.max(1, Math.floor((ms || 0) / 60000)), h = Math.floor(n / 60), m = n % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${n} min`;
};
const jobMs = (j, now) => (j.ms || 0) + (j.since ? Math.max(0, now - j.since) : 0);
// Its time, in whole minutes. now: the clock of the Mac it's worked on.
const jobTimer = (tag, cls, j, now) => `<${tag}${cls ? ` class="${cls}"` : ''}${j.since ? ` data-jms="${Number(j.ms) || 0}" data-jsince="${Number(j.since) || 0}"` : ''}>${jobTime(jobMs(j, now))}</${tag}>`;
// Those that run, as they stand now. The page calls it while it's on screen.
function jobsTick(now) {
  for (const e of document.querySelectorAll('[data-jsince]')) {
    const t = jobTime(jobMs({ ms: Number(e.dataset.jms), since: Number(e.dataset.jsince) }, now));
    if (e.textContent !== t) e.textContent = t;
  }
}
const isDone = (j) => j.state === 'done';
if (typeof module !== 'undefined') module.exports = { jobTime, jobMs, jobTimer, jobsTick, isDone };
