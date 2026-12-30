'use strict';
// A conversation, turn by turn: once a turn is over, what led to its answer is one line, "Worked 4 minutes, with Design", that opens
// (drawn in "A conversation, easier to read"). Which steps that line stands for, and its words: for the conversation's page
// (task.js) and the phone (src/phone.js). What's for the user is never in it: their own messages, cards, files, and the answer.
const TURNS = typeof require === 'function' && typeof module !== 'undefined' ? require('./steps.js') : { shells };
const theirs = (s) => s.kind === 'you' && !s.from && s.by !== 'pylon'; // the user's own words (or a guest's)
const WORK = new Set(['cmd', 'sent', 'agent', 'crew', 'changed', 'signup']);
const cutOff = (s) => s.kind === 'cmd' && s.state === 'error' && String(s.out || '').trim() === 'Stopped.';
// A turn begins with what the user says; with an agent's message, or an answer to a card, only when the one before it was over
// (s.in: it came in while the agent worked). The cards of what it made come after its answer: last is the step before those.
function begins(s, last) {
  if (s.kind !== 'you' || s.sub) return false;
  if (!last || (theirs(s) && !s.answer)) return true;
  return !s.in && (last.kind === 'text' || last.kind === 'files' || last.kind === 'hooknote' || cutOff(last));
}
// The names, each once: "Design", "Design and Screens", "Design, Screens and 2 others".
function names(l) {
  const a = [...new Set(l.filter(Boolean))], n = a.length;
  return n < 2 ? a.join('') : n < 4 ? `${a.slice(0, -1).join(', ')} and ${a[n - 1]}` : `${a[0]}, ${a[1]} and ${n - 2} others`;
}
function lasted(ms) {
  const s = Math.max(1, Math.round(ms / 1000)), of = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (s < 60) return of(s, 'second');
  const m = Math.round(s / 60), h = Math.floor(m / 60);
  return !h ? of(m, 'minute') : m % 60 && h < 10 ? `${of(h, 'hour')} ${of(m % 60, 'minute')}` : of(h, 'hour');
}
const hookSays = (w) => (w.kind === 'loop' ? 'Keep going' : w.name);
/* The turns of steps[from…], in order.
   o: { on: its last turn goes on, stopped: it was stopped, ahead: when the turn at `from` began before it (aheadOf) }
   → [{ key: its first step, from, to: the steps it has here, on, head: how many of the first it's an answer to (the user's words),
        fold: the steps that go in its line, line: its words, '' for none, at: when it ended }] */
function turnsOf(t, from, o = {}) {
  const S = t.steps, out = [];
  let k = null, last = null;
  for (let i = from; i < S.length; i++) {
    const s = S[i];
    if (s.sub) continue;
    if (!k || begins(s, last)) { if (k) k.to = i; out.push(k = { key: i, from: i, to: S.length }); }
    if (s.kind !== 'made') last = s;
  }
  if (out.length && o.ahead) Object.assign(out[0], { key: o.ahead.i, ahead: o.ahead });
  // What the user said meanwhile is a turn of its own here, but all of it goes on until the last one is over.
  for (let j = out.length - 1, on = !!o.on; j >= 0; j--) { out[j].on = on; on = on && !!S[out[j].from].in; }
  out.forEach((x, j) => tell(t, x, !out[j + 1] && o, out[j + 1] && S[out[j + 1].from]));
  return out;
}
function tell(t, x, end, next) {
  const S = t.steps, ahead = x.ahead || {}, fold = x.fold = new Set(), who = [...(ahead.who || [])], heard = [], hooks = [];
  let at = ahead.at || 0, over = 0, worked = !!ahead.work, last = -1, said = -1, waited = ahead.waited || 0;
  x.head = !x.ahead && theirs(S[x.from]) ? 1 : 0;
  for (let i = x.from; i < x.to; i++) {
    const s = S[i];
    if (s.sub) continue;
    if (s.at) { at = at || s.at; over = Math.max(over, s.at + (s.kind === 'cmd' || s.kind === 'agent' ? s.ms || 0 : 0)); }
    if (WORK.has(s.kind)) { worked = true; last = i; }
    if (s.kind === 'text') said = i;
    waited += waits(s);
    if (s.kind === 'sent' && s.to) who.push(s.to.name);
    if (s.kind === 'you' && s.from) { if (s.from.hook) hooks.push(hookSays(s.from)); else { who.push(s.from.name); heard.push(s.from.name); } }
  }
  x.at = over;
  if (x.on) return;
  const stopped = (end && end.stopped) || (last > said && cutOff(S[last]));
  // Its answer: the words after all it did. Did it something after them still, they're its last words all the same, unless it was
  // stopped there, or goes on after what the user said.
  const from = said > last ? last : stopped || (next && next.in) ? x.to : said - 1;
  for (let i = x.from + x.head; i < x.to; i++) if (!S[i].sub && goesIn(t, i) && !(S[i].kind === 'text' && (said > last ? i > from : i === from + 1))) fold.add(i);
  const ms = at && over > at ? Math.max(0, over - at - waited) : 0, by = names(who);
  if (!worked && !heard.length && !hooks.length) { fold.clear(); x.line = ''; return; }
  x.line = !worked ? (heard.length ? `Heard from ${names(heard)}` : `Started by ${names(hooks)}`)
    : stopped ? (ms ? `Stopped after ${lasted(ms)}` : 'Stopped') : `Worked${ms ? ` ${lasted(ms)}` : ''}${by ? `${ms ? ',' : ''} with ${by}` : ''}`;
  x.stopped = worked && stopped;
}
// (Waiting for the user is no work.)
const waits = (s) => (s.kind === 'cmd' && /^\s*pyl ask\b/.test(s.cmd || '') ? s.ms || 0 : 0);
// Whether a step may be in the line at all. Not a job Assistant handed over (it says how that's going), nor words with a command to run,
// nor a change to Pylon or a sign-up: those say what was done, and can be undone.
function goesIn(t, i) {
  const s = t.steps[i];
  if (s.kind === 'sent') return !((t.assist && t.assist.jobs) || {})[i];
  if (s.kind === 'you') return !!s.from && !s.comments;
  if (s.kind === 'text') return !/```/.test(s.text) || !TURNS.shells(s.text).some((x) => x.cmd);
  return ['cmd', 'agent', 'crew', 'plan'].includes(s.kind);
}
// The part of a turn before step n, for who has only the rest: { i: where it begins, at, who, work, waited }, or null.
// had: the first step that's here at all; more: this same for that one, from who has them all.
function aheadOf(steps, n, had = 0, more = null) {
  const prev = (i) => { while (--i >= had && (steps[i].sub || steps[i].kind === 'made')); return i; };
  if (n <= 0 || n >= steps.length) return null;
  let i = n, p = prev(i);
  if (p < had) return more;
  if (begins(steps[i], steps[p])) return null;
  while (p >= had) { i = p; p = prev(i); if (p >= had && begins(steps[i], steps[p])) break; }
  const m = p < had ? more : null, x = m ? { ...m, who: m.who.slice() } : { i, at: 0, who: [], work: false, waited: 0 };
  for (let j = i; j < n; j++) {
    const s = steps[j];
    if (s.sub) continue;
    x.at = x.at || s.at || 0; x.work = x.work || WORK.has(s.kind); x.waited += waits(s);
    const w = s.kind === 'sent' ? s.to : s.kind === 'you' && s.from && !s.from.hook ? s.from : null;
    if (w && !x.who.includes(w.name)) x.who.push(w.name);
  }
  return x;
}
if (typeof module !== 'undefined') module.exports = { turnsOf, aheadOf, names, lasted };
