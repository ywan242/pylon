'use strict';
// A project's jobs: what its agents are doing and did. Nobody keeps this list: a message between agents carries a job's name,
// and all else is read from the messages and from who is at work (docs/PROJECTS.md, Jobs).
//
// Kept in project-jobs.json, by the project's id. A job: { id, project, name, auto: Pylon named it, by: who began it, at, end: when it
// was done, open: [who was asked and hasn't answered: { from, to, at, was }], answered, paused, done: { at, by } once it's said,
// ms, since, on: { agent: since when }, spent: { agent: ms }, names, n, msgs: [{ n, from, to, line, at }], state }.
const crypto = require('crypto');

/* ---------- Names ---------- */
const plain = (s) => String(s || '').replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*(?:#{1,6}|>|[-*]|\d+[.)])[ \t]+/gm, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '');
const lineOf = (s, n = 200) => { const l = (plain(s).split('\n').find((x) => x.trim()) || '').replace(/\s+/g, ' ').trim(); return l.length > n ? l.slice(0, n - 1).trimEnd() + '…' : l; };
const tidy = (s) => String(s || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim();
const key = (s) => tidy(s).toLowerCase().replace(/["“”'‘’`]/g, '').replace(/[\s.!?…:;,]+$/, '');
// Only thanks, or word of how something went: that's no job.
const THANKS = /^(?:many thanks|thanks|thank you|thx|ok|okay|great|good|nice|perfect|lovely|noted|got it|understood|well done|agreed|all good|no need|nothing to do)\b[^.!?:]{0,60}(?:[.!?]|$)/i;
const NEWS = /^(?:fyi|for your information|for information|just so you know|heads[- ]up|no answer needed)\b/i;
// (Only when the word stands by itself: "Update: it's in", not "Update the prices page".)
const REPORT = /^(?:status )?(?:(?:update|status|report|done|finished|merged)(?:\s*[:,.!–—](?=\s|$)|\s+-\s|\s*$)|update (?:on|from)\b)/i;
// "Done with A. Now please build B.": what's asked comes after it.
const DID = /^(?:done|finished|merged)\s/i, ASKS = /^(?:(?:and|so|then|also),? )?(?:(?:now|next|then|please|can you|could you|would you|will you)\b(?!,? (?:it|its|it's|it’s|the|they|there|this|that|these|all|we|i|everything)\b))/i;
const WENT = /\b(?:is|are|went|was|were) (?:in|live|done|merged|out|pushed|finished|ready|fixed|released)[.!]?$/i;
// What a message asks for, in its first sentence, or '' when it asks for nothing.
function gist(text) {
  let l = plain(text).split('\n').map(tidy).filter(Boolean);
  while (l.length) {
    const m = THANKS.exec(l[0]);
    if (!m) break;
    const rest = l[0].slice(m[0].length).trim();
    l = rest ? [rest, ...l.slice(1)] : l.slice(1);
  }
  if (!l.length || NEWS.test(l[0]) || REPORT.test(l[0])) return '';
  if (DID.test(l[0])) {
    const all = l.flatMap((x) => x.split(/(?<=[.!?])\s+/)), i = all.findIndex((x) => ASKS.test(x));
    if (i < 0) return '';
    l = all.slice(i);
  }
  const one = (/^.{12,}?[.!?](?=\s|$)/.exec(l[0]) || [l[0]])[0].replace(/[\s.:;,]+$/, '');
  if (WENT.test(one)) return '';
  return one.length > 120 ? one.slice(0, 120).replace(/\s+\S*$/, '') + '…' : one;
}
const words = (s) => new Set(key(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !/^(?:the|and|for|with|from|that|this|its|into)$/.test(w)));
function close(a, b) {
  const x = words(a), y = words(b), least = Math.min(x.size, y.size);
  return least > 1 && [...x].filter((w) => y.has(w)).length / least >= 0.6;
}

const RANK = { needs: 0, working: 1, open: 2, paused: 3, done: 4 };
const said = (j, n) => ({ id: j.id, project: j.project, name: j.name, n }); // what a message has of it (n: which of its messages)

class ProjectJobs {
  // o: { load() → [jobs], save([jobs]), tasks(), task(id), project(t) → the id of the one it works on, or '', under(a, b): agent a sits
  // under b, busy(t), cards(t): it waits for the user, name(id) → or '', changed(project), unmark([tasks], job): its name off their
  // messages, later(): look() in a moment, once the message is in both conversations }
  constructor(o) { this.o = o; this.items = o.load() || []; this.views = new Map(); this.dirty = false; }
  get(id) { return this.items.find((j) => j.id === id) || null; }
  of(project) { return this.items.filter((j) => j.project === project); }
  named(project, name) { const k = key(name), l = this.of(project).filter((j) => key(j.name) === k); return l.find((j) => j.state !== 'done') || l.pop() || null; }
  alike(a, b) { return close(a, b); }
  // An open one that may be the same under another name.
  near(j) { return this.of(j.project).find((x) => x !== j && x.state !== 'done' && close(x.name, j.name)) || null; }

  /* ---------- Whose message is on what ---------- */
  // The job an agent is on: that of the message its turn answers. (Its turn before, when Pylon or an answer to its card began this one.)
  now(t) {
    const steps = t.steps || [], project = this.o.project(t);
    const mine = (x) => { const j = x && this.get(x.id); return j && j.project === project ? j : null; };
    for (let end = steps.length, k = 0; k < 20; k++) {
      let i = end - 1;
      while (i >= 0 && !(steps[i].kind === 'you' && !steps[i].in)) i--;
      if (i < 0) return mine(t.job); // (a one-off job's first turn)
      const turn = steps.slice(i, end), got = turn.filter((s) => s.kind === 'you' && s.job && s.from);
      if (got.length) return mine((got.find((g) => !turn.some((s) => s.kind === 'sent' && s.job && s.job.id === g.job.id && s.to.id === g.from.id && s.at >= g.at)) || got[got.length - 1]).job);
      const s = steps[i];
      if (s.by === 'pylon' || s.re) { end = i; continue; }
      if (s.from || s.by || s.who) return null;
      // The user's own words to one that was asked for one thing: it's that, most likely. Of several, nobody can say.
      const l = this.items.filter((j) => j.project === project && !j.done && j.open.some((h) => h.to === t.id));
      return l.length === 1 ? l[0] : null;
    }
    return null;
  }
  // A message goes from one to the other: its job, put in the list. want: { name, paused, done } as given with it, intro: it only
  // introduces an agent. → { job: what the message has of it, or undefined, words: for whoever sent it }
  // (A fault in here never stops the message: it goes without a job.)
  carry(from, to, text, want = {}) {
    try { return this.carried(from, to, text, want); } catch (e) {
      console.error('A message’s job:', e);
      return { words: want.name ? ' It went without the job: something went wrong in Pylon’s list of jobs.' : '' };
    }
  }
  carried(from, to, text, want) {
    const p = this.o.project(from), at = Date.now();
    if (!p || p !== this.o.project(to)) return { words: want.name ? ' It went without the job: only those on one project share its jobs.' : '' };
    let j = null, fresh = false;
    const begin = (name, auto) => {
      const had = this.named(p, name);
      if (had) return had;
      fresh = true;
      const x = { id: 'j' + crypto.randomBytes(4).toString('hex'), project: p, name: tidy(name), ...(auto ? { auto: true } : {}), by: from.id, at, end: 0, open: [], answered: false, paused: false, done: null, ms: 0, since: 0, on: {}, spent: {}, names: {}, n: 0, msgs: [], state: 'open' };
      this.items.push(x);
      return x;
    };
    const asked = (a, b) => this.of(p).filter((x) => x.open.some((h) => h.from === a.id && h.to === b.id)).sort((x, y) => y.at - x.at)[0] || null;
    if (want.name) j = begin(want.name);
    else if (!want.intro) {
      j = this.now(from) || asked(to, from);
      if (!j && this.o.under(to, from)) { const name = gist(text); j = asked(from, to) || (name ? begin(name, true) : null); }
    }
    if (!j) return { words: '' };
    const was = !fresh && j.state;
    this.put(j, from, to, text, at);
    const note = [`${fresh ? 'New job' : was === 'done' && j.open.length && !want.done ? 'Its job, open again' : 'Its job'}: “${j.name}”.`];
    const near = fresh && this.near(j);
    if (near) note.push(`“${near.name}” is open too: if it's the same, go on with that name, and end this one (pyl agents jobs "${j.name}" --done).`);
    if (want.done) this.end(j, from.id);
    else if (want.paused) { j.paused = true; note.push('It’s paused now.'); }
    else if (j.paused) note.push(`Paused until the user says go. Once they do: pyl agents jobs "${j.name}" --go.`);
    if (j.state === 'done' && !j.done && j.open.length) j.state = 'open';
    this.now_();
    return { job: said(j, j.n), words: ' ' + note.join(' ') };
  }
  // On disk with the message itself; the list hears of it a moment later.
  now_() { this.o.save(this.items); this.dirty = true; this.o.later(); }
  put(j, from, to, text, at) {
    // Of two, the first that wrote about it is the one who asks; the other answers.
    const first = j.msgs.find((m) => (m.from === from.id && m.to === to.id) || (m.from === to.id && m.to === from.id)), back = !!first && first.from === to.id;
    for (const t of [from, to]) j.names[t.id] = this.o.name(t.id) || t.name || '';
    j.msgs.push({ n: ++j.n, from: from.id, to: to.id, line: lineOf(text), at });
    j.at = at;
    if (back) this.answered(j, to.id, from.id, true);
    else if (gist(text)) { j.open = j.open.filter((h) => h.from !== from.id || h.to !== to.id).concat({ from: from.id, to: to.id, at, was: j.done }); j.done = null; }
  }
  // It answered: what it had asked of others for this is over too, once it owes nobody.
  answered(j, asker, by, well) {
    j.open = j.open.filter((h) => h.from !== asker || h.to !== by);
    for (const l = [by]; l.length;) { const x = l.pop(); if (j.open.some((h) => h.to === x)) continue; l.push(...j.open.filter((h) => h.from === x).map((h) => h.to)); j.open = j.open.filter((h) => h.from !== x); }
    j.answered = well; j.did = by;
  }
  end(j, by) { j.done = { at: Date.now(), by }; j.paused = false; j.open = []; }
  // A turn is over and nothing was written back (messages-main.js, tellEnded). waits: whether something was asked at all; how: 'done',
  // 'failed' or 'stopped'. → what the note to the one who asked has of the job
  over(asker, by, how, waits) {
    try { return this.ended(asker, by, how, waits); } catch (e) { console.error('The end of a job:', e); return undefined; }
  }
  ended(asker, by, how, waits) {
    const l = this.items.filter((j) => j.open.some((h) => h.from === asker && h.to === by.id)).sort((a, b) => b.at - a.at), on = this.now(by), j = l.includes(on) ? on : l[0];
    if (!j) return undefined;
    // (All it was asked for by that one: the note is for all of it, and none comes after.)
    for (const x of l) {
      const h = x.open.find((y) => y.from === asker && y.to === by.id);
      if (waits) { this.answered(x, asker, by.id, how === 'done'); continue; }
      x.open = x.open.filter((y) => y !== h);
      if (h.was) x.done = h.was;
      if (x.auto && x.msgs.length === 1) { this.items = this.items.filter((y) => y !== x); this.o.unmark([asker, by.id], x.id); this.moved(x.project); }
    }
    this.now_();
    return waits ? said(j, 0) : undefined;
  }
  set(j, what, by) {
    if (what === 'done') this.end(j, by); else { j.paused = what === 'paused'; if (j.paused || j.done) j.done = null; }
    this.dirty = true;
    this.look();
  }

  /* ---------- How each stands ---------- */
  // Who is on what, and so each job's state and time. Only when something changed (projectjobs-main.js), never for each step.
  look(now = Date.now()) {
    const on = new Map(), at = (j) => on.get(j) || (on.set(j, { needs: [], works: [], holds: false }), on.get(j));
    if (!this.items.length) { if (this.dirty) this.save(); return; }
    for (const t of this.o.tasks()) {
      if (t.archived || t.there) continue;
      for (const m of t.queue || []) { const j = m.job && this.get(m.job.id); if (j) at(j).holds = true; } // (not read yet)
      const waits = this.o.cards(t), works = !waits && this.o.busy(t);
      if (!waits && !works && !t.interrupted && t.status !== 'waits') continue;
      const j = this.now(t);
      if (j) { const x = at(j); if (waits) x.needs.push(t.id); else if (works) x.works.push(t.id); else x.holds = true; }
    }
    for (const j of this.items) {
      const x = on.get(j) || { needs: [], works: [], holds: false }, works = j.done || j.paused ? [] : x.works, was = j.state;
      if (works.length || j.since) this.clock(j, works, now);
      j.state = j.done ? 'done' : j.paused ? 'paused' : x.needs.length ? 'needs' : works.length ? 'working' : !j.open.length && j.answered && !x.holds ? 'done' : 'open';
      if (j.state === 'done' && was !== 'done') j.end = now; else if (j.state !== 'done') j.end = 0;
      j.who = this.whose(j, x.needs, works);
      const v = JSON.stringify([j.name, j.who, this.o.name(j.who), j.state, j.since, j.at]);
      if (this.views.get(j.id) !== v) { this.views.set(j.id, v); this.moved(j.project); this.dirty = true; }
    }
    if (this.dirty) this.save();
  }
  clock(j, works, now) {
    for (const [id, since] of Object.entries(j.on)) if (!works.includes(id)) { j.spent[id] = (j.spent[id] || 0) + Math.max(0, now - since); delete j.on[id]; }
    for (const id of works) if (!j.on[id]) j.on[id] = now;
    if (works.length && !j.since) j.since = now;
    else if (!works.length && j.since) { j.ms += Math.max(0, now - j.since); j.since = 0; }
  }
  // Who has it. Done: who was at it longest, but for the one that began it.
  whose(j, needs, works) {
    const has = (l) => ([...j.open].reverse().find((h) => l.includes(h.to)) || { to: l[l.length - 1] }).to, last = j.msgs[j.msgs.length - 1];
    if (j.state === 'done') return (Object.entries(j.spent).filter(([id]) => id !== j.by).sort((a, b) => b[1] - a[1])[0] || [j.did || (last && last.to) || j.by])[0];
    return needs.length ? has(needs) : works.length ? has(works) : j.open.length ? j.open[j.open.length - 1].to : last ? last.to : j.by;
  }
  moved(project) { (this.told = this.told || new Set()).add(project); }
  save() {
    this.dirty = false;
    this.o.save(this.items);
    const l = [...(this.told || [])];
    this.told = null;
    for (const p of l) this.o.changed(p);
  }
  // Pylon closes: nothing is counted while it's gone.
  shut(now = Date.now()) { for (const j of this.items) if (j.since) this.clock(j, [], now); this.o.save(this.items); }
  // It didn't close, it was cut off: a stretch still running ends with the last thing those on it did.
  mend() {
    for (const j of this.items) {
      if (!j.since) continue;
      const end = Math.max(j.since, ...Object.keys(j.on).map((id) => { const s = (this.o.task(id) || {}).steps || []; return (s[s.length - 1] || {}).at || 0; }));
      this.clock(j, [], Math.min(end, Date.now()));
      this.dirty = true;
    }
  }

  /* ---------- What the pages get ---------- */
  person(j, id) { return { id, name: this.o.name(id) || j.names[id] || '' }; }
  row(j) { return { id: j.id, name: j.name, who: this.person(j, j.who || j.by), state: j.state, ms: j.ms, since: j.since, at: j.end || j.at }; }
  list(project) { return this.of(project).map((j) => this.row(j)).sort((a, b) => RANK[a.state] - RANK[b.state] || b.at - a.at); }
  one(project, id) {
    const j = this.get(id);
    if (!j || j.project !== project) return null;
    const at = new Map(), find = (task, kind, n) => {
      const k = task + kind;
      if (!at.has(k)) at.set(k, new Map(((this.o.task(task) || {}).steps || []).flatMap((s, i) => (s.kind === kind && s.job && s.job.id === j.id && s.job.n ? [[s.job.n, i]] : []))));
      return at.get(k).has(n) ? { task, step: at.get(k).get(n) } : null;
    };
    // (A one-off job's first message is what it began with: no step.)
    const place = (m) => find(m.to, 'you', m.n) || find(m.from, 'sent', m.n) || (this.o.task(m.to) ? { task: m.to, step: 0 } : { task: '', step: -1 });
    return Object.assign(this.row(j), { messages: j.msgs.map((m) => Object.assign({ from: this.person(j, m.from), to: this.person(j, m.to), line: m.line, at: m.at }, place(m))).reverse() });
  }
  // What a guest's Pylon has of a job on a message: nothing, unless they have every agent on it. ids: theirs
  forGuest(job, ids) { const j = job && this.get(job.id); return j && Object.keys(j.names).every((id) => ids.includes(id)) ? { id: j.id, name: j.name } : null; }
}

module.exports = { ProjectJobs, gist, lineOf, close };
