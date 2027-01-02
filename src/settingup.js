'use strict';
// Who is setting up a connection, how far it is, and what it can do once it's ready. Kept with the
// connection (c.setup), so its page, the list and the left panel say the same. Whoever sets it up (a
// task Pylon started for it, or an agent in its own conversation) reports with pyl setup.
//   { task, at, now, said, works, untested, problem, doneAt, more, short, over, unseen, aside }  over: its turn
//   ended before it was ready; whatever an agent does after that is something else, until it says so.
const MOST = 6; // lines in "What it can do now" and "Not tested"
const line = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n || 160);

const few = (s) => { const t = line(s); return t.length <= 24 ? t : t.slice(0, 25).replace(/\s+\S*$/, '').slice(0, 24); }; // whole words
// The start of what an agent wrote, in whole words.
const startOf = (s, n) => { const t = line(s, 1e6); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '').replace(/[\s.,;:(–-]+$/, '') + '…'; };
// What a setup is called when the agent that asked for it gave it no name: its first sentence, or the start of that.
const titleOf = (use) => { const t = startOf(String(use || '').trim().split(/\n|[.;:!?](?=\s|$)/)[0], 48); return t ? t[0].toUpperCase() + t.slice(1) : 'New connection'; };

module.exports = ({ conns, who, asks }) => {
  const set = (c, patch) => conns.update(c.id, { setup: patch && Object.assign({}, c.setup, patch) });
  const of = (task) => conns.list().filter((c) => c.setup && c.setup.task === task);
  const working = (t) => t.status === 'running' || (t.queue || []).length > 0 || (!!t.interrupted && !!t.cut && Date.now() - t.cut.at < 10 * 60000); // cut off by a restart: it carries on (resumeInterrupted, run-main.js)

  // Where it is: ready, running, needs (the user), or stopped (it ended and never said it's ready).
  function stateOf(c) {
    const s = c.setup;
    if (!s) return '';
    if (s.doneAt) return 'ready';
    const t = conns.task(s.task);
    if (!t || s.over) return 'stopped';
    return t.status === 'needs' ? 'needs' : working(t) ? 'running' : 'stopped';
  }
  // What it asks of the user now, to tell a new question from one they put away.
  const asked = (c) => { const a = asks(conns.task(c.setup.task)) || {}; return [a.why, a.question, a.text, a.at].join('|'); };
  function view(c) {
    const s = c.setup, state = stateOf(c);
    if (!state) return null;
    const t = conns.task(s.task);
    return { state, task: s.task, who: t ? who(t) : 'An agent', agent: !!t && t.kind === 'agent', title: t && t.titled ? t.name : '', open: !!t, unseen: !!s.unseen, askers: ((t && t.setup && (t.askers || (t.from && [t.from]))) || []).map((a) => a.id), was: (s.works || []).length > 0, at: s.at, doneAt: s.doneAt || 0, now: s.now || '', more: s.more || '',
      ask: state === 'needs' ? asks(t) : null, short: state === 'stopped' ? s.short || '' : '',
      aside: state === 'needs' && !!s.aside && s.aside === asked(c), // put away in the left panel
      list: ['running', 'needs'].includes(state) || (state === 'stopped' && !!s.unseen), // under Being set up on the Connections page (one that stopped: until it's opened or put away)
      works: s.works || [], untested: s.untested || [],
      problem: state === 'stopped' ? s.problem || (t && t.error) || (t && t.status === 'stopped' ? 'It was stopped.' : '') : '' };
  }
  return {
    view, stateOf,
    // What it could do before stays until this one reports.
    begin(c, task) { const had = c.setup || {}; conns.update(c.id, { setup: { task, at: Date.now(), now: '', works: had.works || [], untested: had.untested || [], problem: '', short: '', doneAt: 0, over: false, unseen: false, aside: '' } }); return conns.get(c.id); },
    // pyl setup <conn> now | done | problem. From another conversation than the one that has it: that
    // one takes over, unless the first is still at it.
    say(c, task, what, words) {
      if (!c.setup || c.setup.task !== task) {
        if (['running', 'needs'].includes(stateOf(c))) { const t = conns.task(c.setup.task); throw new Error(`${t ? who(t) : 'Another agent'} is setting up ${c.name} already.`); }
        this.begin(c, task);
      }
      if (what === 'now') set(c, { said: true, over: false, now: line(words.text), problem: '', short: '', ...(c.setup.doneAt ? { doneAt: 0, at: Date.now() } : {}) });
      else if (what === 'problem') set(c, { said: true, over: false, problem: line(words.text, 240), short: few(words.short), doneAt: 0 });
      else set(c, { said: true, works: words.works.map((x) => line(x)).slice(0, MOST), untested: words.untested.map((x) => line(x)).slice(0, MOST), over: false, problem: '', short: '', now: '', more: '', doneAt: Date.now(), unseen: true });
      return conns.get(c.id);
    },
    // Asked for more on its page: the same conversation goes on, and the lists stay until it's done.
    again(c, text) { set(c, { said: true, over: false, doneAt: 0, now: '', problem: '', short: '', more: line(text, 240), at: Date.now(), unseen: false, aside: '' }); },
    // Its own conversation goes on (a reply there, or Pylon carrying on after a restart).
    goesOn(task) { for (const c of of(task)) if (c.setup.over) set(c, { over: false, problem: '', short: '', unseen: false, aside: '' }); },
    // A turn ended, with nothing queued. An agent that only added a connection, and never said it was
    // setting it up, isn't setting it up any more. True when the task's own job is done with no
    // problem, so its conversation can be archived.
    ended(task) {
      const t = conns.task(task), mine = of(task);
      if (!t || t.interrupted) return false;
      for (const c of mine) {
        if (c.setup.doneAt || c.setup.over) continue; // (over: it stopped in an earlier turn; this one was about something else)
        if (!t.setup && !c.setup.said) set(c, null);
        else set(c, { over: true, unseen: true, aside: '' });
      }
      const own = t.setup && conns.get(t.connId);
      return !!own && t.status === 'done' && !t.error && own.state !== 'needs' && mine.some((c) => c.id === own.id) && mine.every((c) => c.setup && c.setup.doneAt);
    },
    // Its page, or the conversation, is on the user's screen: the row in the left panel can go.
    // Put away by the user (× on its row): a question until it's another one, one that stopped until it stops again.
    putAway(c) { if (stateOf(c) === 'needs') set(c, { aside: asked(c) }); else if (c.setup.unseen) set(c, { unseen: false }); },
    seen(is) { let n = 0; for (const c of conns.list()) if (c.setup && c.setup.unseen && is(c)) { set(c, { unseen: false }); n++; } return n; },
  };
};
Object.assign(module.exports, { MOST, startOf, titleOf });
