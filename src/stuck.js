'use strict';
// An agent waiting on the user, in a conversation they may not be looking at: whoever gave it the
// job hears of it, so it can tell them (main.js, tellStuck). This says who that is.

// Those whose job this task is on: they wrote to it more often than it wrote back, or what they wrote
// came in this turn. Not an answer to something it asked them, and never the agents under it: they
// work for it, not the other way round. Once one has given it a job, what it sends them is taken for
// a report (there can be several for a job), never a question: better told once too often than not.
// task: { id, from, steps, turnAt }; parentOf: an agent's id → the id of the one it sits under, or ''.
// startedBy: a task's id → who started it: what a task this one started writes is its result, no job.
function askers(task, parentOf, startedBy = () => '') {
  const at = new Map(); // id → { jobs: how many not answered; gave: gave one, ever; asked: this task waits on an answer from it; now: wrote in this turn }
  const of = (id) => { if (!at.has(id)) at.set(id, { jobs: 0, gave: false, asked: false, now: false }); return at.get(id); };
  // Who started it (pyl tasks new, pyl connect): that message is its prompt, not a step.
  if (task.from) Object.assign(of(task.from.id), { jobs: 1, gave: true });
  for (const s of task.steps || []) {
    if (s.kind === 'you' && s.hand) continue; // the handover it was made with: no job
    if (s.kind === 'you' && s.from && !s.wait) {
      const x = of(s.from.id);
      if (x.asked) x.asked = false;
      else { x.jobs++; x.gave = true; if (task.turnAt && s.at >= task.turnAt - 1000) x.now = true; }
    } else if (s.kind === 'sent' && s.to) {
      const x = of(s.to.id);
      if (x.gave) x.jobs = Math.max(0, x.jobs - 1); else x.asked = true;
    }
  }
  const under = (id) => { for (let p = parentOf(id), n = 0; p && n < 50; p = parentOf(p), n++) if (p === task.id) return true; return false; };
  return [...at].filter(([id, x]) => (x.jobs || x.now) && id !== task.id && startedBy(id) !== task.id && !under(id)).map(([id]) => id);
}

module.exports = { askers };
