'use strict';
// A project's jobs: what its agents are doing and did. Nobody keeps this list: a message between agents carries a job's name,
// and all else is read from the messages and from who is at work (docs/PROJECTS.md, Jobs).
//
// Kept in project-jobs.json, by the project's id. A job: { id, project, name, auto: Pylon named it, by: who began it, at, end: when it
// was done, open: [who was asked and hasn't answered: { from, to, at, was }], answered, paused, done: { at, by } once it's said,
// ms, since, on: { agent: since when }, spent: { agent: ms }, names, n, msgs: [{ n, from, to, line, at, by: 'name' when --job was given with it,
// 'auto' when Pylon named it, as: the name it was given under, when that isn't the job's }], old: [names it had], full: what Pylon's name for
// it was cut from, cuts: [those of its old names that were cut], was: [ids of jobs put into it], state,
// branch: what its branches begin with, also: [those of jobs put into it], told: { agent: its branch }, branches: [as git says:
// job-branches.js], parts, has, build: as the pages show them, in: when all were found merged { tips, at: when that wasn't so yet }, landed: the tips it was done with }.
const crypto = require('crypto');
const { slug, free } = require('./job-branches');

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
const gist = (text) => short(asksFor(text));
function asksFor(text) {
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
  while (l.length && !(l[0] = l[0].replace(OPENS, ''))) l.shift();
  if (!l.length) return '';
  const one = (/^.{12,}?[.!?](?=\s|$)/.exec(l[0]) || [l[0]])[0].replace(/[\s.:;,]+$/, '');
  if (WENT.test(one)) return '';
  return one[0].toUpperCase() + one.slice(1);
}
// A name is a title: what comes after its first part goes ("…, so screens can show it"), and small words left at its end.
const OPENS = /^(?:(?:your |the )?(?:job|task)(?:\s*[:–—]\s*| is (?:to )?)|please[,.!]?(?:\s+|$)(?:(?:can|could|would|will) you )?)/i;
const LONG = 50, SMALL = /\s+(?:an?|the|of|to|and|or|but|so|in|on|at|by|for|from|with|when|how|what|why|which|who|where|that|this|is|are|was|be|it|its|as|if|into|than|not|can|will|their|your|my|our|each|every)$/i;
function short(s, n = 40) {
  if (s.length <= n) return s;
  const at = [...s.slice(0, n + 1).matchAll(/[,;:(–—]| - | so /g)].map((m) => m.index).filter((i) => i >= 12).pop();
  s = at ? s.slice(0, at) : s.slice(0, n + 1).replace(/\s+\S*$/, '');
  for (let was = ''; was !== s;) { was = s; s = s.replace(/[\s,;:(–—-]+$/, '').replace(SMALL, ''); }
  return s;
}
const words = (s) => new Set(key(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !/^(?:the|and|for|with|from|that|this|its|into)$/.test(w)));
function close(a, b) {
  const x = words(a), y = words(b), least = Math.min(x.size, y.size);
  return least > 1 && [...x].filter((w) => y.has(w)).length / least >= 0.6;
}

// Two names of one job: one goes on where the other ends ("Talk without ChatGPT", "Talk without ChatGPT: the look"), or is the check of it.
// When each has words the other lacks ("… on the phone", "… on the Mac") nobody can tell from the names: those are only `close`.
const ARTICLE = /^(?:the|an?)$/;
const parts = (s) => [...tidy(s).toLowerCase().replace(/["“”'‘’`]/g, '').matchAll(/([^\p{L}\p{N}]*)([\p{L}\p{N}]+)/gu)].map((m) => ({ cut: /[:;(–—]| - /.test(m[1]) ? 2 : /,/.test(m[1]) ? 3 : 4, w: m[2].length > 3 ? m[2].replace(/s$/, '') : m[2] }))
  // (An article goes; what cut it off cuts off the word after it: "X: the look".)
  .map((x, i, l) => { if (i && ARTICLE.test(l[i - 1].w)) x.cut = Math.min(x.cut, l[i - 1].cut); return x; }).filter((x) => !ARTICLE.test(x.w));
const PART = /^(?:part|step|phase|round|version|v|no)?\d+$/;
function same(a, b) {
  const [x, y] = [parts(a), parts(b)].sort((m, n) => m.length - n.length), next = y[x.length], big = x.filter((t) => t.w.length > 2).length;
  if (!x.length || x.some((t, i) => t.w !== y[i].w)) return false;
  return !next || (big >= next.cut && !PART.test(next.w) && !PART.test(next.w + ((y[x.length + 1] || {}).w || '')));
}
const CHECK = /^(?:please )?(?:review|check|test)(?: of)?:? /i;
const one_ = (a, b) => same(a, b) || (CHECK.test(a) && same(a.replace(CHECK, ''), b)) || (CHECK.test(b) && same(b.replace(CHECK, ''), a));
// Whether what one hands on, under a name of its own, is clearly something else than the job it's on: no word of it is the job's, and
// most of it is in none of the job's messages.
const ANY = new Set('pylon agent user page phone mac app work job make show build fix check review test add new please when what how why not all each'.split(' '));
function apart(name, j) {
  const w = (s) => [...words(s)].map((x) => (x.length > 3 ? x.replace(/s$/, '') : x)).filter((x) => !ANY.has(x)), its = w(name), mine = new Set(w(called(j).join(' '))), told = new Set(j.msgs.flatMap((m) => w(m.line)));
  return its.length > 0 && !its.some((x) => mine.has(x)) && its.filter((x) => told.has(x)).length < its.length / 2;
}

const called = (j) => [j.name, j.full, ...(j.old || [])].filter(Boolean);
// Only the beginning of what it's about, as Pylon cut it: another may begin the same. (A name it was given since says it whole.)
const cut = (j, name) => ((j.auto && j.full && name === j.name) || (j.cuts || []).includes(name));
const tops = (j) => [j.branch, ...(j.also || [])].filter(Boolean);
const RANK = { needs: 0, working: 1, open: 2, paused: 3, done: 4 };
const said = (j, n) => ({ id: j.id, project: j.project, name: j.name, n }); // what a message has of it (n: which of its messages)

class ProjectJobs {
  // o: { load() → [jobs], save([jobs]), tasks(), task(id), project(t) → the id of the one it works on, or '', under(a, b): agent a sits
  // under b, busy(t), cards(t): it waits for the user, name(id) → or '', changed(project), mark([tasks], f): what their messages have of
  // a job becomes f(it), nothing: it goes, later(): look() in a moment, once the message is in both conversations, heads(project): the
  // branches in its git, or null, inGit(t): that agent works in it }
  constructor(o) { this.o = o; this.items = o.load() || []; this.began = Date.now(); this.views = new Map(); this.dirty = false; }
  get(id) { return this.items.find((j) => j.id === id) || this.items.find((j) => (j.was || []).includes(id)) || null; }
  of(project) { return this.items.filter((j) => j.project === project); }
  // By its name, or by one that what's in it was given under.
  named(project, name) {
    const k = key(name), l = this.of(project), own = l.filter((j) => key(j.name) === k), in_ = l.filter((j) => (j.old || []).some((x) => key(x) === k) || j.msgs.some((m) => m.as && key(m.as) === k)), open = (j) => j.state !== 'done';
    return own.find(open) || in_.find(open) || own.pop() || in_.pop() || null;
  }
  // What Pylon named, asked again in the same words.
  whole(project, full) { const k = key(full), l = this.of(project).filter((j) => called(j).some((x) => key(x) === k)); return l.find((j) => j.state !== 'done') || l.pop() || null; }
  alike(a, b) { return close(a, b); }
  // An open one that may be the same under another name.
  near(j) { return this.of(j.project).find((x) => x !== j && x.state !== 'done' && close(x.name, j.name)) || null; }

  // What an agent gave out since the words its turn is about: on one job by name, or on one Pylon named. Of several, nobody can say.
  gave(t, by) {
    const steps = t.steps || [];
    let i = steps.length - 1;
    while (i > 0 && !(steps[i].kind === 'you' && steps[i].by !== 'pylon' && !steps[i].re && (!steps[i].in || !steps[i].from))) i--;
    const since = (steps[i] || {}).at || 0, l = this.of(this.o.project(t)).filter((j) => j.msgs.some((m) => m.from === t.id && m.by === by && m.at >= since));
    return l.length === 1 ? l[0] : null;
  }

  /* ---------- Whose message is on what ---------- */
  // The job an agent is on: that of the message its turn answers. (Its turn before, when Pylon or an answer to its card began this one.)
  // sure: null when that's only a guess: the user said something since, which may be about anything.
  now(t, sure = false) {
    const steps = t.steps || [], project = this.o.project(t);
    const mine = (x) => { const j = x && this.get(x.id); return j && j.project === project ? j : null; };
    for (let end = steps.length, k = 0; k < 20; k++) {
      let i = end - 1;
      while (i >= 0 && !(steps[i].kind === 'you' && !steps[i].in)) i--;
      if (i < 0) return mine(t.job); // (a one-off job's first turn)
      const turn = steps.slice(i, end), got = turn.filter((s) => s.kind === 'you' && s.job && s.from);
      if (got.length) {
        const g = got.find((g) => !turn.some((s) => s.kind === 'sent' && s.job && s.job.id === g.job.id && s.to.id === g.from.id && s.at >= g.at)) || got[got.length - 1];
        if (sure && turn.slice(turn.indexOf(g) + 1).some((s) => s.kind === 'you' && !s.from && s.by !== 'pylon' && !s.re)) return null;
        return mine(g.job);
      }
      const s = steps[i];
      if (s.by === 'pylon' || s.re) { end = i; continue; }
      if (sure || s.from || s.by || s.who) return null;
      // The user's own words to one that was asked for one thing: it's that, most likely. Of several, nobody can say.
      const l = this.items.filter((j) => j.project === project && !j.done && j.open.some((h) => h.to === t.id));
      return l.length === 1 ? l[0] : null;
    }
    return null;
  }
  // Of the jobs an answer may be on: the one its first line clearly fits best, by words only one of them has (its name, and what
  // `to` asked of `from` for it: a branch, a version, a page). null: that's not clear.
  fits(l, from, to, text) {
    const has = l.map((j) => words([...called(j), ...j.msgs.filter((m) => m.from === to.id && m.to === from.id).map((m) => m.line)].join(' '))), its = [...words(lineOf(text))];
    const n = has.map((x) => its.filter((w) => x.has(w) && has.filter((y) => y.has(w)).length === 1).length), top = Math.max(...n), i = n.indexOf(top);
    return top > 1 && n.every((k, m) => m === i || k * 2 <= top) ? l[i] : null;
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
    let j = null, fresh = false, why = '', as = '', by = '', beside = null, owes = []; // (beside: what it may be a part of; owes: what else it may answer)
    const begin = (name, auto) => {
      fresh = true;
      by = auto ? 'auto' : 'name';
      const x = { id: 'j' + crypto.randomBytes(4).toString('hex'), project: p, name: tidy(name), ...(auto ? { auto: true } : {}), by: from.id, at, end: 0, open: [], answered: false, paused: false, done: null, ms: 0, since: 0, on: {}, spent: {}, names: {}, n: 0, msgs: [], state: 'open' };
      this.items.push(x);
      this.branch(x);
      return x;
    };
    const asked = (a, b) => this.of(p).filter((x) => x.open.some((h) => h.from === a.id && h.to === b.id)).sort((x, y) => y.at - x.at)[0] || null;
    const on = this.now(from), like = (name, whole) => { const l = this.of(p).filter((x) => x.state !== 'done' && called(x).some((y) => (whole && cut(x, y) ? false : one_(name, y)))); return l.includes(on) ? on : l.sort((x, y) => y.at - x.at)[0] || null; };
    const under = (x, name, because) => { as = tidy(name); why = because; return x; };
    if (want.name) {
      // (own: it's a job of its own, whatever it's like)
      const had = want.own ? this.of(p).find((x) => key(x.name) === key(want.name) && x.state !== 'done') : this.named(p, want.name), auto = !had && !want.own && this.gave(from, 'auto');
      by = 'name';
      if (had) { j = had; if (key(had.name) !== key(want.name)) as = tidy(want.name); }
      else if (!want.own && (j = like(want.name))) under(j, want.name, 'the names say it’s the same');
      else if (!want.own && on && on.by !== from.id && this.now(from, true) === on && !apart(want.name, on)) j = under(on, want.name, 'you’re on that, so it’s a part of it');
      // Pylon named what it gave out a moment ago, for the same: that's this one, now it has a name.
      else if (auto && auto.by === from.id && !apart(want.name, auto)) { j = auto; under(j, auto.name, 'you gave that out in this turn too'); this.rename(j, tidy(want.name)); }
      else { beside = on && on.by !== from.id ? on : auto; j = begin(want.name); }
    } else if (!want.intro) {
      const one = this.gave(from, 'name'), knows = on && on.msgs.some((m) => m.from === to.id || m.to === to.id), full = this.o.under(to, from) ? asksFor(text) : '', name = short(full);
      const with_ = one && one !== on && !knows && name ? one : null;
      if (with_ && !apart(name, with_)) j = under(one, name, 'you gave that out in this turn too');
      else {
        // It was asked for several things and doesn't say which this is on. (What it hasn't read yet isn't one of them.)
        const mail = (from.queue || []).map((m) => m.job && m.job.id), due = this.of(p).filter((x) => x.open.some((h) => h.from === to.id && h.to === from.id) && !mail.includes(x.id)), may = due.length && on && !due.includes(on) ? [on, ...due] : due;
        j = may.length > 1 ? this.fits(may, from, to, text) : null;
        if (!j && may.length > 1) owes = due;
      }
      if (!j) j = on || asked(to, from) || (this.o.under(to, from) && asked(from, to)) || null;
      if (!j && name) j = this.whole(p, full) || (like(full, true) && under(like(full, true), name, 'the names say it’s the same')) || begin(this.named(p, name) ? (full.length > 120 ? full.slice(0, 120).replace(/\s+\S*$/, '') + '…' : full) : name, true);
      // (Two that begin alike: cut, they'd have one name.)
      if (fresh && j.name !== full) j.full = full;
      if (fresh) beside = with_;
    }
    if (!j) return { words: '' };
    const was = !fresh && j.state;
    const own = why && as; // (what it would be called as a job of its own)
    const asks = this.put(j, from, to, text, at, by, why && key(j.name) === key(want.name) ? '' : as, want.asks);
    const mine = (t) => `${j.branch}/${slug(t.name) || t.id}`, tells = (t) => { if (!j.branch || (j.told || {})[t.id] || !this.o.inGit(t)) return false; j.told = Object.assign({}, j.told, { [t.id]: 1 }); return true; };
    const branch = asks && !want.done && !want.paused && tells(to) ? mine(to) : '';
    const note = [`${fresh ? 'New job' : was === 'done' && j.open.length && !want.done ? 'Its job, open again' : 'Its job'}: “${j.name}”.`];
    if (branch && tells(from)) note.push(`Your own code for it: branch ${mine(from)}.`);
    if (want.name && j.name.length > LONG && key(j.name) === key(want.name) && (fresh || j.msgs.length === 1 || why)) note.push(`That’s long for a name in the list, 3 to 6 words are enough: pyl agents jobs "${j.name}" --name "<shorter>".`);
    const more = owes.filter((x) => x !== j);
    if (more.length) note.push(`You owe ${this.o.name(to.id) || 'it'} an answer on ${more.map((x) => `“${x.name}”`).join(' and ')} too: give that one with --job "${more[0].name}".`);
    const near = fresh && !want.own && this.near(j);
    if (near) note.push(`“${near.name}” is open too: if it’s the same, pyl agents jobs "${j.name}" --into "${near.name}" makes them one.`);
    else if (fresh && beside && !want.own) note.push(`If it’s a part of “${beside.name}”: pyl agents jobs "${j.name}" --into "${beside.name}".`);
    if (own) note.push(`“${own}” is in it, as ${why}. If it’s another job after all: pyl agents jobs "${own}" --new.`);
    if (want.done) this.end(j, from.id);
    else if (want.paused) { j.paused = true; note.push('It’s paused now.'); }
    else if (j.paused) note.push(`Paused until the user says go. Once they do: pyl agents jobs "${j.name}" --go.`);
    if (j.state === 'done' && !j.done && j.open.length) j.state = 'open';
    this.now_();
    // (given: it asks for a job its sender named, and is the one of the two who gives it: src/jobs.js)
    return { job: Object.assign(said(j, j.n), asks && by === 'name' && !want.done && !want.paused ? { given: true } : {}), words: ' ' + note.join(' '), branch, begins: fresh && !j.auto };
  }
  // On disk with the message itself; the list hears of it a moment later.
  now_() { this.o.save(this.items); this.dirty = true; this.o.later(); }
  // What its branches begin with. (Not for one from before Pylon opened this time: it stays as it is.)
  branch(j) {
    const heads = this.o.heads(j.project);
    if (heads && !j.branch && j.msgs.every((m) => m.at >= this.began)) { j.branch = free(j.name, heads, this.of(j.project).flatMap(tops)); this.dirty = true; }
  }
  // → whether it asks for something
  // asks: a question on it (pyl ask): it's answered no more than before.
  put(j, from, to, text, at, by = '', as = '', asks) {
    // Of two, the first that wrote about it is the one who asks; the other answers.
    const first = j.msgs.find((m) => (m.from === from.id && m.to === to.id) || (m.from === to.id && m.to === from.id)), back = !!first && first.from === to.id;
    for (const t of [from, to]) j.names[t.id] = this.o.name(t.id) || t.name || '';
    j.msgs.push({ n: ++j.n, from: from.id, to: to.id, line: lineOf(text), at, ...(by ? { by } : {}), ...(as ? { as } : {}) });
    j.at = at;
    if (asks) return false;
    if (back) this.answered(j, to.id, from.id, true);
    const had = j.open.find((h) => h.from === from.id && h.to === to.id);
    if (!back && gist(text)) { j.open = j.open.filter((h) => h.from !== from.id || h.to !== to.id).concat({ from: from.id, to: to.id, at, was: j.done, ...(had ? { had } : {}) }); j.done = null; return true; }
    return false;
  }
  // It answered: what it had asked of others for this is over too, once it owes nobody.
  answered(j, asker, by, well) {
    j.open = j.open.filter((h) => h.from !== asker || h.to !== by);
    for (const l = [by]; l.length;) { const x = l.pop(); if (j.open.some((h) => h.to === x)) continue; l.push(...j.open.filter((h) => h.from === x).map((h) => h.to)); j.open = j.open.filter((h) => h.from !== x); }
    j.answered = well; j.did = by;
  }
  end(j, by) { j.done = { at: Date.now(), by }; j.paused = false; j.open = []; }
  // A message only informs after all (news-main.js): nobody waits for an answer to it. m: its job as the message has it.
  informs(m, asker, by) {
    const j = this.get(m.id), at = ((j && j.msgs.find((x) => x.n === m.n)) || {}).at, h = j && j.open.find((x) => x.from === asker && x.to === by && x.at === at);
    if (!h) return;
    j.open = j.open.filter((x) => x !== h).concat(h.had ? [h.had] : []);
    if (h.was && !j.open.length) j.done = h.was;
    this.now_();
  }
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
      if (x.auto && x.msgs.length === 1) { this.items = this.items.filter((y) => y !== x); this.o.mark([asker, by.id], (m) => (m.id === x.id ? null : m)); this.moved(x.project); }
    }
    this.now_();
    return waits ? said(j, 0) : undefined;
  }
  /* ---------- One of two, two of one ---------- */
  // Another name for the same: the ones before still find it.
  call(j, name) {
    const cuts = (j.cuts || []).concat(j.auto && j.full ? [j.name] : []).filter((x) => key(x) !== key(name));
    if (cuts.length) j.cuts = cuts; else delete j.cuts;
    j.old = (j.old || []).filter((x) => key(x) !== key(name)).concat(key(j.name) === key(name) ? [] : [j.name]);
    j.name = tidy(name);
    delete j.auto;
    for (const m of j.msgs) if (m.as && key(m.as) === key(name)) delete m.as;
    this.label(j);
    this.dirty = true;
    this.look();
  }
  rename(j, name) {
    for (const m of j.msgs) if (!m.as) m.as = j.name;
    j.name = name;
    delete j.auto;
    this.label(j);
  }
  // What the messages in the conversations say of it, as it is now.
  label(j, was = j.id, more = 0, only = null) {
    this.o.mark(Object.keys(j.names), (m) => (m.id === was && (!only || only.has(m.n)) ? Object.assign({}, m, said(j, m.n ? m.n + more : m.n)) : m));
    this.moved(j.project);
  }
  // b goes into a: its messages, who's on it, what's asked and its time. Its name still finds it, and --new takes it out again.
  into(a, b, now = Date.now()) {
    for (const j of [a, b]) this.clock(j, [], now);
    const ends = (j) => (j.state === 'done' ? j.end || j.at : now), wall = Math.max(ends(a), ends(b)) - Math.min(...[a, b].map((j) => (j.msgs[0] || j).at)), more = a.n;
    a.msgs = a.msgs.concat(b.msgs.map((m) => Object.assign({}, m, { n: m.n + more }, m.as ? {} : { as: b.name }))).sort((x, y) => x.at - y.at || x.n - y.n);
    a.n += b.n;
    // (Both may have been worked on at once, which counts once: never more than the time that passed.)
    a.ms = Math.max(a.ms, b.ms, Math.min(a.ms + b.ms, wall));
    for (const [id, ms] of Object.entries(b.spent)) a.spent[id] = (a.spent[id] || 0) + ms;
    a.names = Object.assign({}, b.names, a.names);
    if (a.state === 'done' && b.state === 'done') { a.end = Math.max(a.end, b.end); a.did = a.end === b.end ? b.did || a.did : a.did; }
    else { if (a.done || b.done) a.answered = true; a.done = null; }
    a.open = a.open.filter((h) => !b.open.some((x) => x.from === h.from && x.to === h.to)).concat(b.open);
    a.answered = a.answered || b.answered;
    a.paused = a.paused || b.paused;
    a.by = (a.msgs[0] || { from: a.by }).from;
    a.at = Math.max(a.at, b.at);
    a.old = [...(a.old || []), ...(b.old || [])];
    if (b.cuts) a.cuts = [...(a.cuts || []), ...b.cuts];
    if (tops(b).length) { a.also = [...(a.also || []), ...tops(b)]; a.branches = [...(a.branches || []), ...(b.branches || [])]; delete a.in; }
    a.was = [...(a.was || []), b.id, ...(b.was || [])];
    this.items = this.items.filter((j) => j !== b);
    this.label(a, b.id, more);
    this.dirty = true;
    this.look(now);
  }
  // What was given under a name of its own is a job of its own after all, with what those two wrote about it since. The time stays. → it, or null
  apart(j, name) {
    const k = key(name), first = j.msgs.find((m) => m.as && key(m.as) === k), pair = (m) => [m.from, m.to].sort().join();
    if (!first) return null;
    const mine = j.msgs.filter((m) => m.as && key(m.as) === k), fresh = new Set(mine.map(pair).filter((x) => !j.msgs.some((m) => pair(m) === x && !mine.includes(m) && m.at < first.at)));
    const go = j.msgs.filter((m) => mine.includes(m) || (!m.as && m.at >= first.at && fresh.has(pair(m)))), ns = new Set(go.map((m) => m.n)), pairs = new Set(go.map((m) => m.from + '>' + m.to));
    if (go.length === j.msgs.length) return null;
    this.clock(j, [], Date.now());
    const theirs = (h) => pairs.has(h.from + '>' + h.to) && go.some((m) => m.at === h.at);
    const x = { id: 'j' + crypto.randomBytes(4).toString('hex'), project: j.project, name: first.as, by: first.from, at: go[go.length - 1].at, end: 0, open: j.open.filter(theirs), answered: false, paused: false, done: null, ms: 0, since: 0, on: {}, spent: {}, names: {}, n: j.n, msgs: go.map((m) => { const y = Object.assign({}, m); delete y.as; return y; }), state: 'open' };
    x.answered = !x.open.length;
    for (const m of go) for (const id of [m.from, m.to]) x.names[id] = j.names[id];
    j.open = j.open.filter((h) => !theirs(h));
    j.msgs = j.msgs.filter((m) => !go.includes(m));
    if (!j.open.length) j.answered = true;
    this.items.push(x);
    this.label(x, j.id, 0, ns);
    this.dirty = true;
    this.look();
    return x;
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
      const x = on.get(j) || { needs: [], works: [], holds: false }, was = j.state;
      // Its branches are all in main: that's done, once for each time, when nobody is at it and nothing was asked for since.
      const idle = !x.works.length && !x.needs.length && !x.holds, in_ = j.in && j.in.tips !== j.landed;
      if (in_ && !j.done && !j.paused && idle && !j.open.some((h) => h.at > j.in.at)) this.end(j, '');
      const works = j.done || j.paused ? [] : x.works, left = (j.branches || []).some((b) => b.state === 'building');
      if (works.length || j.since) this.clock(j, works, now);
      j.state = j.done ? 'done' : j.paused ? 'paused' : x.needs.length ? 'needs' : works.length ? 'working' : !j.open.length && j.answered && !x.holds && !left ? 'done' : 'open';
      if (in_ && j.state === 'done') j.landed = j.in.tips;
      if (j.state === 'done' && was !== 'done') j.end = now; else if (j.state !== 'done') j.end = 0;
      const p = this.parts(j, x), who = this.whose(j, x.needs, works), has = j.state === 'done' || j.state === 'paused' ? [] : p.has;
      j.who = has.length && !has.includes(who) ? has[0] : who;
      Object.assign(j, { build: p.build, parts: p.l, has: [...new Set([j.who, ...has])] });
      const v = JSON.stringify([j.name, j.who, this.o.name(j.who), j.state, j.since, j.at, p]);
      if (this.views.get(j.id) !== v) { this.views.set(j.id, v); this.moved(j.project); this.dirty = true; }
    }
    if (this.dirty) this.save();
  }
  // Who made a branch, by its name's end, or ''.
  maker(j, name) {
    const t = tops(j).find((y) => name.startsWith(y + '/')), n = t && name.slice(t.length + 1);
    if (!n) return '';
    return (Object.keys(j.names).map((id) => ({ id, s: slug(this.o.name(id) || j.names[id]) })).filter(({ s }) => s && (n === s || n.startsWith(s + '-') || n.startsWith(s + '/'))).sort((p, q) => q.s.length - p.s.length)[0] || { id: '' }).id;
  }
  // Its branches as a page shows them: { name, who: who made it (it ends in their name), state }. In review: they're at rest and asked
  // for nothing more, and what's still asked for is with one that has no branch in it. Nobody found for a branch: building.
  parts(j, x) {
    const own = (b) => this.maker(j, b.name);
    const all = (j.branches || []).filter((b) => b.state !== 'gone'), l = all.filter((b) => b.state !== 'new').map((b) => ({ name: b.name, who: own(b), state: b.state })), left = l.filter((b) => b.state !== 'merged');
    const asks = j.open.filter((h) => !j.open.some((y) => y.from === h.to)).map((h) => h.to), looks = asks.filter((id) => !all.some((b) => own(b) === id));
    for (const b of left) if (b.who && looks.length && ![...asks, ...x.works, ...x.needs].includes(b.who)) b.state = 'review';
    // Who has it now: those at work on it or waiting, and those who look at what's in review.
    const has = [...new Set([...x.needs, ...x.works, ...(left.some((b) => b.state === 'review') ? looks : [])])];
    return { l, has, build: !l.length ? '' : all.every((b) => b.state === 'merged') ? 'merged' : left.length && l.length === all.length && left.every((b) => b.state === 'review') ? 'review' : 'building' };
  }
  // What git says of them. now: when it was asked.
  read(j, branches, now = Date.now()) {
    const l = branches.filter((b) => b.state !== 'new'), tips = l.length && branches.every((b) => b.state === 'merged') ? l.map((b) => `${b.name} ${b.tip}`).join() : '';
    if (tips && (j.in || {}).tips !== tips) j.in = { tips, at: j.asked || 0 }; else if (!tips) delete j.in;
    j.asked = now;
    if (JSON.stringify(branches) !== JSON.stringify(j.branches || [])) { j.branches = branches; this.dirty = true; }
  }
  // The ones whose branches may still change, or that ended after git was asked last.
  coded(project) { return this.of(project).filter((j) => tops(j).length && !(j.state === 'done' && j.asked > j.end && (j.branches || []).every((b) => b.state === 'merged' || b.state === 'gone'))).map((j) => ({ j, tops: tops(j) })); }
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

  /* ---------- What an agent is told ---------- */
  // The jobs an agent should know by name before it gives out work: those it's on, its team's, the rest; the newest first. Done
  // ones for an hour, as a follow-up goes on under their name. team: ids; sees: (job) → it may (a guest's turn).
  names(t, team, sees = () => true, now = Date.now()) {
    const near = (j) => (j.open.some((h) => h.from === t.id || h.to === t.id) ? 0 : j.names[t.id] !== undefined ? 1 : Object.keys(j.names).some((id) => team.includes(id)) ? 2 : 3);
    const l = this.of(this.o.project(t)).filter(sees).map((j) => ({ j, k: near(j) })).sort((a, b) => a.k - b.k || b.j.at - a.j.at).map((x) => x.j);
    const open = l.filter((j) => j.state !== 'done'), done = l.filter((j) => j.state === 'done' && now - (j.end || j.at) < 3600000).sort((a, b) => b.end - a.end);
    return { open: open.slice(0, 10), more: Math.max(0, open.length - 10), done: done.slice(0, 4) };
  }

  /* ---------- What the pages get ---------- */
  person(j, id) { return { id, name: this.o.name(id) || j.names[id] || '' }; }
  row(j) { return { id: j.id, name: j.name, who: this.person(j, j.who || j.by), state: j.state, ms: j.ms, since: j.since, at: j.end || j.at, whos: (j.has || [j.who || j.by]).map((id) => this.person(j, id)), build: j.build || '', branches: (j.parts || []).map((b) => ({ name: b.name, who: b.who ? this.person(j, b.who) : null, state: b.state })) }; }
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

module.exports = { ProjectJobs, gist, tidy, lineOf, close, same: one_, apart, LONG };
