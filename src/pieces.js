'use strict';
// Agents made for one piece of work (pyl agents new … --under "<yourself>" --temporary; `piece` on the task) go off the
// list by themselves once that work is done and taken. One for a topic never does, nor one from before there was a mark.
// Off the list is archived: nothing is deleted, and a message from its lead brings it back.
//
// Looked at once a minute. It stays while anything still runs, waits or asks, while its lead hasn't read its result to the
// end of that turn, and while the user is in it. All of it is read from the two conversations, so it's the same after a restart.

// From its lead having taken the result. What still comes on it ("make it shorter") mostly comes while the user reads what
// the lead made of it: within the hour it's still in the list, where they saw it. Longer only fills the list, as a message
// brings it back at any time.
const QUIET = 60 * 60000;
// One the user wrote to is partly theirs, and they come back to it later than a lead does: a day after they last wrote or looked.
const THEIRS = 24 * 3600000;

const last = (steps, is) => { for (let i = (steps || []).length - 1; i >= 0; i--) if (is(steps[i])) return steps[i].at || 0; return 0; };
// The user's own words, or a guest's (as `talked` in agents-main.js).
const wrote = (t) => last(t.steps, (s) => s.kind === 'you' && !s.from && !s.by);

// When its lead read its result, or why that isn't so yet: { at } or { why }.
function taken(t, lead, busy) {
  const read = last(lead.steps, (s) => s.kind === 'you' && s.from && s.from.id === t.id);
  const said = last(t.steps, (s) => s.kind === 'sent' && s.to && s.to.id === lead.id);
  const asked = last(t.steps, (s) => s.kind === 'you' && s.from && s.from.id === lead.id && !s.over && !s.news);
  if (!read) return { why: 'no result yet' };
  if (read < said || (lead.queue || []).some((m) => m.from && m.from.id === t.id)) return { why: 'its lead hasn’t read it' };
  // (told: its turn on the lead's last words ended with nothing to say to them, as after "thanks": messages-main.js, tellEnded.)
  if (asked > Math.max(said, (t.told || {})[lead.id] || 0)) return { why: 'its lead asked for more' };
  // (What begins a turn is written down a moment before the turn's own time.)
  if (lead.turnAt - 1000 > read) return { at: read };
  return busy(lead) || lead.status !== 'done' ? { why: 'its lead is at it' } : { at: read };
}

class Pieces {
  // o: { tasks(): all, busy(t), asks(t): it waits for the user or left them a card, runs(t): a command it left running, hooks(t): one of
  // its hooks is on, waits(t): for another agent, held(t): work of its that isn't in the project yet, shared(t), open(t): in front of the
  // user now, looked(t): when they last did, draft(t): words to it not sent yet, set(id, what), off(t, lead) }
  constructor(o) { this.o = o; }
  // Why it stays, or '' when it may go. now: the time it is.
  why(t, now) {
    const o = this.o, all = o.tasks(), lead = all.find((x) => x.id === t.parent);
    // Moved by the user, or its lead is gone: how it stands now is theirs.
    if (!lead || lead.archived || t.parent !== t.madeBy || t.moveTo) return 'not under the one that made it';
    if (o.busy(t) || t.status !== 'done' || t.interrupted) return 'at work, or not done';
    if ((t.queue || []).length || (t.jobs || []).length) return 'a job of its is open';
    if (o.asks(t)) return 'it waits for the user';
    if (o.runs(t)) return 'a command of its runs';
    if (o.hooks(t)) return 'a hook of its is on';
    if (all.some((x) => x.kind === 'agent' && x.parent === t.id && !x.archived)) return 'it leads others';
    if (o.waits(t) || (t.asked || []).length) return 'it waits for another';
    if (o.held(t)) return 'its work isn’t in the project yet';
    if (o.shared(t)) return 'it’s shared';
    const got = taken(t, lead, o.busy);
    if (got.why) return got.why;
    // Since when its lead is through with it: noted as it's first seen, as that turn's end is written nowhere.
    if (!t.taken || t.taken.read !== got.at) o.set(t.id, { taken: { read: got.at, at: now } });
    const at = (all.find((x) => x.id === t.id) || t).taken.at, looked = Math.max(o.looked(t), t.seen || 0), own = wrote(t);
    if (o.open(t)) o.set(t.id, { seen: now }); // (looked() has when they opened it, not when they left)
    if (o.open(t) || o.draft(t)) return 'the user is in it';
    if (own && now - Math.max(own, looked) < THEIRS) return 'the user wrote to it';
    if (now - Math.max(at, looked, last(t.steps, () => true)) < QUIET) return 'not quiet for long enough';
    return '';
  }
  // → who went, and why the others stay.
  look(now = Date.now()) {
    const went = [], stay = {};
    for (const t of this.o.tasks().filter((x) => x.piece && x.kind === 'agent' && !x.archived)) {
      let why;
      try { why = this.why(t, now); } catch (e) { why = e.message; console.error('Whether', t.id, 'goes off the list:', e.message); }
      if (why) { stay[t.name] = why; continue; }
      this.o.off(t, this.o.tasks().find((x) => x.id === t.parent));
      went.push(t.name);
    }
    return { went, stay };
  }
}

// Its lead's next turn begins with who went since: no message of its own, which would cost a turn. gone: them. (By id too: another
// may have the name by the time it's written to.)
const note = (gone) => (gone.length ? `[Pylon: done, so off the list: ${gone.map((t) => `${t.name} (${t.id})`).join(', ')}. A message to one brings it back.]\n\n` : '');

// The one its lead writes to by its name or id, off the list since it was done (by Pylon, or by the lead itself: offBy). One the
// user archived isn't brought back by a message.
function back(tasks, lead, q) {
  const k = String(q || '').trim().replace(/^@/, '').toLowerCase();
  if (!k || !lead) return null;
  return tasks.filter((t) => t.kind === 'agent' && t.archived && t.offBy && t.parent === lead.id && (t.id === k || String(t.name || '').toLowerCase() === k)).sort((a, b) => b.archived - a.archived)[0] || null;
}

module.exports = { Pieces, note, back, QUIET, THEIRS };
