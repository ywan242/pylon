'use strict';
// An agent waiting on the user, in a conversation they may not be looking at: whoever gave it the
// job hears of it, so it can tell them (main.js, tellStuck). This says who that is.

// Whoever started it, and the agents it sits under: they wrote to it more often than it wrote back, or
// what they wrote came in this turn. Told once too often is better than not.
// Any other agent: only the last one that wrote, as long as it's that job which goes on. A report looks
// just like a job here, so it ends early: with an answer to it, or with the user's own next message
// (counted on, one report had its sender told of every later card, about ten of them). What came into a
// turn begun by something else isn't what that turn is on.
// Never the agents under it (they work for it), nor an answer to something it asked.
// task: { id, from, steps, turnAt }; parentOf: an agent's id → the id of the one it sits under, or ''.
// startedBy: a task's id → who started it: what a task this one started writes is its result, no job.
// till: since when it waits: what came later can't be what the card is for.
function askers(task, parentOf, startedBy = () => '', till = Infinity) {
  const sits = (id, top) => { for (let p = parentOf(id), n = 0; p && n < 50; p = parentOf(p), n++) if (p === top) return true; return false; };
  const lead = (id) => (task.from && task.from.id === id) || sits(task.id, id);
  const mine = (id) => id === task.id || startedBy(id) === task.id || sits(id, task.id);
  const at = new Map(); // id → { jobs: how many not answered; gave: gave one, ever; asked: this task waits on an answer from it; now: wrote in this turn }
  const of = (id) => { if (!at.has(id)) at.set(id, { jobs: 0, gave: false, asked: false, now: false }); return at.get(id); };
  // Who started it (pyl tasks new, pyl connect): that message is its prompt, not a step.
  if (task.from) Object.assign(of(task.from.id), { jobs: 1, gave: true });
  const steps = (task.steps || []).filter((s) => !(s.at > till));
  const inTurn = (s) => !!task.turnAt && s.at >= task.turnAt - 1000;
  const first = steps.find((s) => s.kind === 'you' && inTurn(s)); // what began this turn
  let last = ''; // the other agent whose job goes on
  for (const s of steps) {
    if (s.kind === 'you' && s.hand) continue; // the handover it was made with: no job
    if (s.kind === 'you' && s.from && !s.wait) {
      const x = of(s.from.id);
      if (x.asked) { x.asked = false; continue; }
      x.jobs++; x.gave = true;
      if (inTurn(s)) x.now = true;
      if (!lead(s.from.id) && !mine(s.from.id) && (!inTurn(s) || s === first)) last = s.from.id;
    } else if (s.kind === 'you' && !s.from && !s.wait && !s.by && !s.answer) last = ''; // the user's own
    else if (s.kind === 'sent' && s.to) {
      const x = of(s.to.id);
      if (x.gave) x.jobs = Math.max(0, x.jobs - 1); else x.asked = true;
      // ("On it", and then a card, in the turn its message began: still its job.)
      if (s.to.id === last && !(inTurn(s) && first && first.from && first.from.id === last)) last = '';
    }
  }
  return [...at].filter(([id, x]) => !mine(id) && (lead(id) ? x.jobs || x.now : id === last)).map(([id]) => id);
}

module.exports = { askers };
