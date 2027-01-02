'use strict';
// A conversation, turn by turn: what an agent says and does on the way is one line, "Working, with Design" and once it's over "Worked
// 4 minutes, with Design", that opens (drawn in "A conversation at work", "1. In one place"). At work only its newest words stand under
// it. Which steps that line stands for, and its words: for the conversation's page (fold.js) and the phone (src/phone.js). What's for the
// user is never in it: their own messages, cards, files, and the answer.
const TURNS = typeof require === 'function' && typeof module !== 'undefined' ? require('./steps.js') : { shells };
const theirs = (s) => s.kind === 'you' && !s.from && s.by !== 'pylon'; // the user's own words (or a guest's)
const WORK = new Set(['cmd', 'sent', 'agent', 'crew', 'changed', 'signup', 'online']);
const cutOff = (s) => s.kind === 'cmd' && s.state === 'error' && String(s.out || '').trim() === 'Stopped.';
// A turn begins with what the user says; with an agent's message, or an answer to a card, only when the one before it was over
// (s.in: whether it came in while the agent worked). The cards of what it made come after its answer: last is the step before those.
// One from before that was kept: by what it came after, or that nothing had happened for long (a turn may end on a command, as it failed).
const LONGAGO = 600000;
function begins(s, last) {
  if (s.kind !== 'you' || s.sub) return false;
  if (!last || (theirs(s) && !s.answer)) return true;
  if (typeof s.in === 'boolean') return !s.in;
  return ['text', 'files', 'hooknote', 'note'].includes(last.kind) || cutOff(last) || (!s.answer && !!s.at && !!last.at && s.at - last.at - (last.ms || 0) > LONGAGO);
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
const stepOver = (s) => (s.at ? s.at + (s.kind === 'cmd' || s.kind === 'agent' ? s.ms || 0 : 0) : 0);
const hookSays = (w) => (w.kind === 'loop' ? 'Keep going' : w.name);
/* The turns of steps[from…], in order.
   o: { on: its last turn goes on, say: words after all of them are being written, stopped: it was stopped, ahead: when the turn at `from`
        began before it (aheadOf) }
   → [{ key: its first step, from, to: the steps it has here, on, head: how many of the first it's an answer to (the user's words, or Pylon's),
        fold: the steps that go in its line, line: its words, '' for none, at: when it ended;
        at work: now: its newest words' step, -1: none; keeps: they stay when more words come; did: something was done after them }] */
function turnsOf(t, from, o = {}) {
  const S = t.steps, out = [];
  let k = null, last = (o.ahead || {}).last || null;
  for (let i = from; i < S.length; i++) {
    const s = S[i];
    if (s.sub) continue;
    if (!k || begins(s, last)) { if (k) k.to = i; out.push(k = { key: i, from: i, to: S.length }); }
    if (!['made', 'setup', 'compacted'].includes(s.kind)) last = s;
  }
  if (out.length && o.ahead) Object.assign(out[0], { key: o.ahead.i, ahead: o.ahead });
  // Not a step yet, its first message is all there is: it's at work all the same.
  if (!S.length && o.on) out.push({ key: 0, from: 0, to: 0 });
  // (What the user says meanwhile begins a turn of its own, and the one before it is over there.)
  out.forEach((x, j) => { x.on = !!o.on && j === out.length - 1; tell(t, x, !out[j + 1] && o); });
  return out;
}
function tell(t, x, end) {
  const S = t.steps, ahead = x.ahead || {}, fold = x.fold = new Set(), who = [...(ahead.who || [])], heard = [...(ahead.heard || [])], hooks = [...(ahead.hooks || [])];
  let at = ahead.at || 0, over = ahead.over || 0, worked = !!ahead.work, last = -1, said = -1, waited = ahead.waited || 0;
  x.head = !x.ahead && x.to > x.from && S[x.from].kind === 'you' && !goesIn(t, x.from) ? 1 : 0; // (what Pylon told it too: its line comes under that)
  for (let i = x.from; i < x.to; i++) {
    const s = S[i];
    if (s.sub) continue;
    if (s.kind === 'compacted') { if (inWork(S, x, i)) worked = true; else continue; } // (between two jobs: no part of this one's time)
    if (s.at) { at = at || s.at; over = Math.max(over, stepOver(s)); }
    if (WORK.has(s.kind)) { worked = true; last = i; }
    if (s.kind === 'text') said = i;
    waited += waits(s);
    if (s.kind === 'sent' && s.to) who.push(s.to.name);
    if (s.kind === 'you' && s.from) { if (s.from.hook) hooks.push(hookSays(s.from)); else { who.push(s.from.name); heard.push(s.from.name); } }
  }
  x.at = over; x.now = -1;
  if (x.on) {
    const may = said >= 0 && goesIn(t, said), kept = (n) => answered(S, x, n, SAYS);
    x.keeps = may && (kept(x.to).includes(said) || isFull(S[said].text)); x.did = last > said;
    if (may && !end.say) x.now = said;
    for (let i = x.from + x.head; i < x.to; i++) if (!S[i].sub && i !== x.now && goesIn(t, i)) fold.add(i);
    for (const i of kept(end.say ? x.to : said)) fold.delete(i);
    for (const i of [...fold]) if (S[i].kind === 'text' && isFull(S[i].text)) fold.delete(i);
    compactedIn(S, x, true);
    x.line = `Working${who.length ? `, with ${names(who)}` : ''}`;
    return;
  }
  const stopped = (end && end.stopped) || (last > said ? cutOff(S[last]) : said < 0 && !!ahead.cut);
  // Its answer: the words after all it did. Did it something after them still, they're its last words all the same, unless it was
  // stopped there.
  const from = said > last ? last : stopped ? x.to : said - 1;
  for (let i = x.from + x.head; i < x.to; i++) if (!S[i].sub && goesIn(t, i) && !(S[i].kind === 'text' && (said > last ? i > from : i === from + 1))) fold.add(i);
  for (const i of answered(S, x, said > last ? said : -1)) fold.delete(i);
  // It ended on a short word ("Saved."): the last words that say as much as an answer stay as they stood.
  if (said >= 0 && !fold.has(said) && !isFull(S[said].text)) {
    const i = [...fold].filter((n) => n < said && S[n].kind === 'text' && isFull(S[n].text) && S[n].text.length >= 2 * S[said].text.length).pop();
    if (i !== undefined) fold.delete(i);
  }
  compactedIn(S, x);
  const ms = at && over > at ? Math.max(0, over - at - waited) : 0, by = names(who);
  if (!worked && !heard.length && !hooks.length) { fold.clear(); x.line = ''; return; }
  x.line = !worked ? (heard.length ? `Heard from ${names(heard)}` : `Started by ${names(hooks)}`)
    : stopped ? (ms ? `Stopped after ${lasted(ms)}` : 'Stopped') : `Worked${ms ? ` ${lasted(ms)}` : ''}${by ? `${ms ? ',' : ''} with ${by}` : ''}`;
  x.stopped = worked && stopped;
}
// Its answer may have come before its last words: it ended there and went on by itself, as something of its own finished (s.end), or put
// something away after it ("Saved to memory."). Words that say more than all that came after them, so. said: its last words, -1: none, x.to:
// they're being written. low: how much those count for at least (at work, a few words that come don't make an answer of the ones before).
const SAYS = 120;
function answered(S, x, said, low = 0) {
  const out = [], least = Math.max(low, said < 0 || said >= x.to ? 0 : S[said].text.length);
  let most = least, work = 0;
  for (let i = (said < 0 ? x.to : said) - 1; i >= x.from; i--) {
    const s = S[i];
    if (s.sub) continue;
    if (WORK.has(s.kind)) work++;
    if (s.kind !== 'text') continue;
    const n = s.text.length;
    if (n > most && (s.end || (said >= 0 && work <= 3 && n >= 80 && n >= 2 * least))) out.push(i);
    most = Math.max(most, n);
  }
  return out;
}
/* The conversation was shortened ({ kind: 'compacted', at }): between two jobs a line of its own, in the middle of one a step in its
   line. Of several with nothing between them the last one shows. */
const compactSays = (at, clock) => `Conversation compacted${at ? ` · ${clock(at)}` : ''}`;
// A connection it asked for ({ kind: 'setup' }, family.js setRow) stands under the answer of its turn. l: what a turn shows; is(x): whether x is one.
const setsLast = (l, is) => (l.some(is) ? l.filter((x) => !is(x)).concat(l.filter(is)) : l);
const inWork = (S, x, i) => { for (let j = i + 1; j < x.to; j++) if (!S[j].sub && (WORK.has(S[j].kind) || S[j].kind === 'text' || S[j].kind === 'you')) return true; return false; };
const compactedOnce = (S, i) => { let j = i + 1; while (j < S.length && (S[j].sub || S[j].kind === 'made' || S[j].kind === 'setup')) j++; return !S[j] || S[j].kind !== 'compacted'; };
function compactedIn(S, x, on) { for (let i = x.from; i < x.to; i++) if (S[i].kind === 'compacted') { if (on || inWork(S, x, i)) x.fold.add(i); else x.fold.delete(i); } }
// What a line opens, step by step: a step is what the agent said (or was told), and what it did then is in it. Did it something before it
// said anything, that is a step itself. head(x): whether that one begins a step; alone(x): it's one by itself, and what's done after it is
// still in the one before. → [{ x, in: [x…] }]
function listOf(l, head, alone) {
  const out = [];
  let at = null;
  for (const x of l) if (alone(x)) out.push({ x, in: [] }); else if (head(x)) out.push(at = { x, in: [] }); else if (at) at.in.push(x); else out.push({ x, in: [] });
  return out;
}
// Words that are an answer by how much they say: in full color as they're written, before it's sure (at work the others are gray).
const isFull = (text) => text.length > 280 || /\S\s*\n\s*\n\s*\S/.test(text);
// (A commit's hash says nothing to who reads.)
const noHash = (s) => s.replace(/\s?[([]?\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b[)\]]?/g, '').replace(/\s+([.,:;])/g, '$1').trim();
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
// The part of a turn before step n, for who has only the rest: { i: where it begins, at, over, who, heard, hooks, work, waited, cut: it ends on a command
// that was cut off, last: its last step, in short }, or null.
// had: the first step that's here at all; more: this same for that one, from who has them all.
function aheadOf(steps, n, had = 0, more = null) {
  const prev = (i) => { while (--i >= had && (steps[i].sub || steps[i].kind === 'made' || steps[i].kind === 'compacted')); return i; };
  while (n > 0 && n < steps.length && steps[n].sub) n++;
  if (n <= 0 || n >= steps.length) return null;
  const news = (i, p) => begins(steps[i], p >= had ? steps[p] : more && more.last);
  let i = n, p = prev(i), first = had; // (first: where it begins when nothing before it does)
  while (first < n && steps[first].sub) first++;
  if (news(i, p)) return null;
  if (p < had && (more || first === n)) return more;
  while (p >= had) { i = p; p = prev(i); if (news(i, p)) break; }
  const whole = p < had && !news(i, p); // (it goes back to before the first that's here)
  if (whole) i = first;
  const m = whole ? more : null, x = m ? { ...m, who: m.who.slice(), heard: (m.heard || []).slice(), hooks: (m.hooks || []).slice() } : { i, at: 0, over: 0, who: [], heard: [], hooks: [], work: false, waited: 0 };
  for (let j = i; j < n; j++) {
    const s = steps[j];
    if (s.sub || s.kind === 'compacted') continue;
    x.at = x.at || s.at || 0; x.work = x.work || WORK.has(s.kind); x.waited += waits(s);
    if (WORK.has(s.kind)) x.cut = cutOff(s); else if (s.kind === 'text') x.cut = false;
    if (s.kind !== 'made') x.last = { kind: s.kind, at: s.at, ms: s.ms, ...(cutOff(s) ? { state: 'error', out: 'Stopped.' } : {}) };
    const w = s.kind === 'sent' ? s.to : s.kind === 'you' && s.from && !s.from.hook ? s.from : null;
    if (w && !x.who.includes(w.name)) x.who.push(w.name);
    if (s.kind === 'you' && s.from) { const l = s.from.hook ? x.hooks : x.heard, n = s.from.hook ? hookSays(s.from) : s.from.name; if (!l.includes(n)) l.push(n); }
    x.over = Math.max(x.over, stepOver(s));
  }
  return x;
}
if (typeof module !== 'undefined') module.exports = { turnsOf, aheadOf, names, lasted, listOf, isFull, noHash, compactSays, compactedOnce, setsLast };
