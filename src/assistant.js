'use strict';
// Assistant: the agent Pylon comes with (a task with assistant: true). It's an agent as any other,
// in a workspace, but it works in all of them: itself, or through the agent whose topic it is. How
// far a turn of it reaches depends on who asked (messages-main.js keeps it on the task, as reach):
//   'all'  the user did, or what came is the result of a job it gave for the user;
//   <id>   an agent did: only that agent's workspace, so no agent gets through it what it couldn't
//          see itself.
// This file has only the rules; nothing here touches Pylon.
const ALL = 'all';

// What one message that begins (or joins) a turn reaches. was: the reach of the turn before, which
// a note of Pylon's own goes on with; own: the workspace Assistant is in.
function reachOf(m, was, own) {
  if (m && m.reach) return m.reach; // from another task, or a terminal: worked out when it came
  if (m && m.by === 'pylon') return was || own;
  if (m && (m.from || m.wait)) return own; // one from before reach was kept
  return ALL;
}

// A message of task x to Assistant. gave: x's id → { reach, turn }, the jobs Assistant gave and for
// whom; they're worked on with that reach when the result comes, so what the user asked for can go
// on. It holds for the one turn of x that answers: a later word of x's is x's own. waiting: the job
// is still in x's queue, so this isn't about it. Gives { reach, gave }.
function fromTask(x, ws, gave, waiting) {
  const g = (gave || {})[x.id];
  if (!g || waiting) return { reach: ws, gave };
  if (g.turn && g.turn !== x.turnAt) { const left = Object.assign({}, gave); delete left[x.id]; return { reach: ws, gave: left }; }
  return { reach: g.reach, gave: g.turn ? gave : Object.assign({}, gave, { [x.id]: { reach: g.reach, turn: x.turnAt || 1 } }) };
}
// Assistant gives x a job, in a turn that reaches `reach`. One given for the user and not answered
// yet stays the user's.
function giveTo(id, reach, gave) {
  const g = (gave || {})[id];
  if (g && g.reach === ALL && !g.turn) return gave;
  return Object.assign({}, gave, { [id]: { reach } });
}

// Whether what Assistant writes to x goes to one that wrote to it: no job then, and x gets only what
// its own workspace has. In a turn that reaches everything: whatever it sends x since x wrote, until
// the user says something. In one for an agent: the answer to what x last wrote.
function isReply(steps, x, reach) {
  for (const s of (steps || []).slice().reverse()) {
    if (s.kind === 'sent' && s.to && s.to.id === x && reach !== ALL) return false;
    if (s.kind !== 'you' || s.wait || s.by === 'pylon') continue;
    if (!s.from) { if (reach === ALL) return false; continue; }
    if (s.from.id === x) return true;
  }
  return false;
}
// A word back to x, on a job that's still going on (x asked something, say): the job stays open, so
// x's next answer is worked on with the same reach. One of x's own asking opens nothing.
function goesOn(id, reach, gave) {
  const g = (gave || {})[id];
  return g && g.turn && g.reach === reach ? Object.assign({}, gave, { [id]: { reach } }) : gave;
}

// Queued messages that can go together: one turn has one reach. upTo: the one Send now was pressed
// on, else the first. Gives [those that go, those that stay].
function together(queue, reach, upTo) {
  const k = upTo ? queue.findIndex((m) => m.id === upTo) : 0;
  if (k < 0 || !queue.length) return [[], queue];
  let a = k, b = k + 1;
  while (a > 0 && reach(queue[a - 1]) === reach(queue[k])) a--;
  if (!upTo) while (b < queue.length && reach(queue[b]) === reach(queue[k])) b++;
  return [queue.slice(a, b), queue.slice(0, a).concat(queue.slice(b))];
}

// --ws "<workspace>" in a pyl command, wherever it is: [its value (undefined: none), the rest].
function takeWs(argv) {
  const i = argv.findIndex((a) => a === '--ws' || /^--ws=/.test(a));
  if (i < 0) return [undefined, argv];
  const eq = argv[i] !== '--ws';
  return [eq ? argv[i].slice(5) : String(argv[i + 1] || ''), argv.slice(0, i).concat(argv.slice(i + (eq ? 1 : 2)))];
}

// The workspaces a shell line worked in, in order. at(name) → a workspace's id or ''; home: where a
// command goes that doesn't say; connIn(name) → the one workspace a connection is in, or ''.
const APPS = /^(notes?|sheets?|files|cal|calendar|designs|dashboards?|videos?|apps|hooks)$/;
const WS = /(?:^|\s)--ws(?:=|\s+)(?:"([^"]*)"|'([^']*)'|(\S+))/;
function placesOf(line, { at, home, connIn }) {
  const out = [];
  const add = (id) => { if (id && !out.includes(id)) out.push(id); };
  // Its parts, split where the shell does: not inside quotes.
  for (const part of String(line || '').match(/(?:"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]|[^;&|\n"'])+/g) || []) {
    const m = /(?:^|[\s/(])pyl ([a-z]+)(?:\s+(?!--)(\S+))?/.exec(part), said = m && WS.exec(part);
    if (!m) continue;
    if (said) add(at(said[1] || said[2] || said[3] || ''));
    else if (APPS.test(m[1])) { if (!/^(help|guide)$/.test(m[2] || '')) add(home); } else if (/^(web|api|ssh|run)$/.test(m[1]) && m[2]) add(connIn(m[2]));
  }
  return out;
}

// How a job it handed over is going, from the agent that has it (x) and the step that sent it (s).
// s.end: how it ended, kept once it has. Gives { state, at }: at, when it began (or ended).
function jobNow(s, x, me) {
  if (s.end) return { state: s.end.state, ms: Math.max(0, s.end.at - s.at) };
  if (!x || x.archived) return { state: 'stopped', ms: 0 };
  if ((x.queue || []).some((m) => m.from && m.from.id === me && m.text === s.text)) return { state: 'queued' };
  if (x.status === 'needs') return { state: 'needs' };
  if (x.status === 'running') return { state: 'running', since: Math.max(s.at, x.turnAt || 0) };
  // Its turn is over and it hasn't written back: not done, as far as anyone knows.
  return x.status === 'failed' || x.status === 'stopped' ? { state: x.status, ms: 0 } : { state: 'quiet' };
}

module.exports = { ALL, reachOf, fromTask, giveTo, isReply, goesOn, together, takeWs, placesOf, jobNow };
