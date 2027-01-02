'use strict';
// How much of an AI's plan is used, as Settings (AI) and the phone (the Mac's name) show it: two windows, 5 hours and Week.
// What's known of an AI comes from src/aiusage-main.js.
//
// → [{ name, used: 0–100, resets: ms, 0 not said }], none when there's nothing to show. A week that's only for one of its models
// stands for Week when that's the fuller one: it's what stops first.
function limitsOf(x) {
  const l = (x && !x.why && x.windows) || [], five = l.find((w) => w.name === '5 hours' && !w.model);
  const week = l.filter((w) => w.name === 'week').reduce((a, w) => (!a || w.used > a.used || (w.used === a.used && a.model && !w.model) ? w : a), null);
  return [five && ['5 hours', five], week && ['Week', week]].filter(Boolean).map(([name, w]) => ({ name, used: w.used, resets: w.resets || 0 }));
}
// "Resets 3:00 PM", within a day; later than that the day: "Resets Mon". Nothing once it's past: the new number is on its way.
function resetsAt(ms, now) {
  if (!ms || ms <= now) return '';
  const d = new Date(ms);
  return 'Resets ' + (ms - now < 86400000 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { weekday: 'short' }));
}
const nearFull = (w) => w.used >= 90;
const limitBar = (w) => `<i class="ub${nearFull(w) ? ' lo' : ''}" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Number(w.used) || 0))}%"></i></i>`;
if (typeof module !== 'undefined') module.exports = { limitsOf, resetsAt, nearFull, limitBar };
