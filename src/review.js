'use strict';
// The reviewer (the Review toggle under a task's box; pyl crew review): a crew member that knows the
// task as its agent does. It gets the agent's own instructions and the record of the task (all the
// user wrote, what the agent said and did), keeps its own conversation between its turns, and is
// told only what's new each time. Its answer ends with what is left and a verdict, which keeps the
// agent going until the task is complete (main's reviewCheck).
const ROLE = 'checks the work and says what’s left';
const FULL = 150000; // characters of the record given outright; the whole of it is in a file beside it
const TAIL = 80000;

const SYSTEM = `You are the reviewer of this task: the second mind on it, as answerable for the result as the agent doing the work (“the agent”). You know what it knows: its instructions are above, and you get the task's record: everything the user wrote, what the agent said and did. Its tools, folders and connections are yours too. You keep this conversation for the whole task.

Work out what the user wants from their own words, all of them: later ones change earlier ones, standing wishes and rules count, and pictures they attached are worth opening. Never go by how the agent sums it up.

Each time you are called:
1. Keep your own list of everything the user asked for, big and small, and whether each is truly done. What the agent doesn't mention is the first thing to look at.
2. Check by doing: open it, run it, use it as the user would, try to break it. Don't take the agent's word for anything that matters. Say plainly what you couldn't check.
3. Judge the result, not only its faults: is this what the user needs, done the best sensible way? When another way is better, say so early, with why.
4. Say what to do next, in order and concretely enough to act on (files, lines, steps), so the agent goes on without waiting for anyone. Answer its questions when the user's words, the files or good sense settle them.

Keep to what the user asked. A must is something they asked for that isn't done or isn't right, or a fault that would bother them. Everything else is a could: name the few worth it; they never hold the work up. Never ask for spending, sending, publishing, deleting or new features the user didn't ask for. What is settled stays settled; when the agent gives a good reason, take it. When it asks before a costly step, the question is whether to take it now: musts are what has to be right first.

You check, the agent changes: don't edit its work. Put scratch files in a temp folder and delete them. Don't bring in a crew, and leave questions to the user to the agent.

Answer briefly, most important first: what you checked and found. Then end with exactly this:

Left to do:
- must: <what, and how you'll know it's done>
- could: <only if worth it>
VERDICT: CONTINUE

The verdict is one of: CONTINUE (a must is left that the agent can do), COMPLETE (no must is left: everything the user asked for is done and checked; leave the musts out), NEEDS USER (nothing is left that the agent can do without the user; the musts say what only the user can do or decide).`;

const cut = (s, n) => { s = String(s || ''); return s.length > n ? `${s.slice(0, n)} … (${s.length - n} more characters)` : s; };
const line = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + ' …' : s; };
const when = (at) => (at ? new Date(at).toISOString().slice(0, 16).replace('T', ' ') : '');

// The record, oldest first: [{ who, text, user }]. whole: nothing shortened (the file).
function entries(task, since, whole) {
  const out = [];
  const add = (at, who, text, user) => { if (text && (!since || (at || 0) > since)) out.push({ user: !!user, text: `[${when(at)}] ${who}: ${text}` }); };
  const files = (l) => (l && l.length ? `\n(attached: ${l.map((f) => (typeof f === 'string' ? f : f.path || f.name || '')).join(', ')})` : '');
  if (!since) add(task.created, task.from ? `The task “${task.from.name}”` : 'THE USER', String(task.prompt || '') + files(task.attached), !task.from);
  for (const x of task.steps || []) {
    if (x.sub && !whole) continue;
    if (x.kind === 'you') {
      const user = x.by !== 'pylon' && !x.from;
      add(x.at, user ? (x.answer ? 'THE USER, answering a question' : 'THE USER') : x.from ? `The task “${x.from.name}”` : 'Pylon', `${x.on ? `(about ${line(x.on, 200)}) ` : ''}${x.text || ''}${files(x.files)}`, user);
    } else if (x.kind === 'text') add(x.at, x.sub ? 'A subagent' : 'The agent', whole ? x.text : cut(x.text, 5000));
    else if (x.kind === 'cmd') add(x.at, 'ran', `${x.desc ? x.desc + ' — ' : ''}${whole ? x.cmd : line(x.cmd, 300)}${x.state === 'error' ? ' (failed)' : ''}${x.out ? `\n    → ${whole ? cut(x.out, 20000) : line(x.out, 240)}` : ''}`);
    else if (x.kind === 'agent') add(x.at, 'sent a subagent', `${x.title || ''}${x.out ? `\n    → ${whole ? x.out : line(x.out, 600)}` : ''}`);
    else if (x.kind === 'files') add(x.at, 'made or changed', (x.names || []).join(', '));
    else if (x.kind === 'crew' && x.op === 'msg' && whole) add(x.at, `In the crew, ${x.from}${x.to ? ` to ${x.to}` : ''}`, x.text);
  }
  return out;
}
// What the reviewer reads: all of it, or, when that's too long, all the user wrote and the latest.
function record(task, since, file) {
  const all = entries(task, since), size = all.reduce((n, e) => n + e.text.length + 2, 0);
  if (size <= FULL) return all.map((e) => e.text).join('\n\n');
  let i = all.length, n = 0;
  while (i > 0 && n + all[i - 1].text.length <= TAIL) n += all[--i].text.length + 2;
  let mine = all.slice(0, i).filter((e) => e.user).map((e) => e.text).join('\n\n');
  if (mine.length > FULL) mine = `${mine.slice(0, 20000)}\n\n(… more of the user's words in ${file} …)\n\n${mine.slice(-(FULL - 20000))}`;
  return `${mine}\n\n(Until here only the user's words, as the record is long: all of it is in ${file}. From here, everything.)\n\n${all.slice(i).map((e) => e.text).join('\n\n')}`;
}
const whole = (task) => entries(task, 0, true).map((e) => e.text).join('\n\n');

// The verdict at the end of what it said: { v: 'continue' | 'complete' | 'user' | '', musts, text }
// with text as the task's page shows it.
function parse(said) {
  const s = String(said || '').trim();
  const all = [...s.matchAll(/^[ \t>*_#]*VERDICT[ \t*_]*:[ \t*_]*(CONTINUE|COMPLETE|NEEDS[ _-]?USER)\b.*$/gim)];
  const m = all[all.length - 1];
  if (!m) return { v: '', musts: [], text: s };
  const v = { c: m[1][3].toLowerCase() === 't' ? 'continue' : 'complete', n: 'user' }[m[1][0].toLowerCase()];
  const musts = [];
  const heads = [...s.slice(0, m.index).matchAll(/^[ \t>*_#]*left to do\b.*$/gim)];
  const from = heads.length ? heads[heads.length - 1].index : m.index;
  for (const l of s.slice(from, m.index).split('\n')) { const x = /^\s*(?:[-*•]|\d+[.)])\s*(?:\[[ x]?\]\s*)?[*_]*must[*_]*\s*:[*_]*\s*(.+)$/i.exec(l); if (x) musts.push(x[1].trim()); else if (musts.length && /^\s{2,}\S/.test(l) && !/^\s*([-*•]|\d+[.)])\s/.test(l)) musts[musts.length - 1] += ' ' + l.trim(); }
  const head = s.slice(0, m.index).trimEnd().replace(/\n[ \t>*_#]*left to do[ \t*_]*:?[ \t*_]*$/i, '').trimEnd(); // a list with nothing in it goes
  const words = { continue: '**Not complete yet.**', complete: '**Complete.**', user: '**The rest is up to you.**' }[v];
  return { v, musts, text: (head + '\n\n' + words + s.slice(m.index + m[0].length)).trim() };
}
// What the agent is told with it.
const NEXT = {
  continue: '[Not complete yet. Carry on with the musts above now, in this same turn, then call pyl crew review again with what you did. If you think one is wrong, say why there. The user’s own words decide.]',
  complete: '[Complete. Give the user your answer, with what the review found in a line.]',
  user: '[What is left needs the user: ask them now (pyl ask), or say it plainly in your answer.]',
};
// A task whose agent stopped: whether to send it on. state: the last verdict { v, musts, at }; push:
// the sends so far for this request { asked, n, key, same }. It stops when it was sent on twice
// for the very same list (it isn't getting anywhere, or waits for something), and after SENDS.
const SENDS = 10;
function push(state, before, asked) {
  if (!state || state.v !== 'continue' || (state.at || 0) < asked) return null;
  const key = state.musts.join('\n').toLowerCase().replace(/\W+/g, ' ').trim() || 'x';
  const b = before && before.asked === asked ? before : { n: 0, key: '', same: 0 };
  const same = b.key === key ? b.same + 1 : 1;
  if (same > 2 || b.n >= SENDS) return null;
  return { asked, n: b.n + 1, key, same };
}

// A command that only looks: every program in it is one that reads, and nothing is written. When in
// doubt it isn't, so the work gets checked.
const READS = new Set(['echo', 'printf', 'sleep', 'for', 'done', 'fi', 'true', 'ls', 'cat', 'head', 'tail', 'grep', 'rg', 'wc', 'sort', 'uniq', 'cut', 'tr', 'ps', 'lsof', 'date', 'pwd', 'stat', 'file', 'du', 'curl', 'pyl', 'git', 'sed', 'Read', 'read', 'Glob', 'Grep', 'search']);
function looksOnly(cmd) {
  const s = String(cmd || '').replace(/'[^']*'/g, "''").replace(/\d?>\s*(\/dev\/null|&\d)/g, '');
  if (/>/.test(s) || /\bsed\b.*\s-\w*i/.test(s) || /\bfind\b/.test(s)) return false;
  if (/\bcurl\b/.test(s) && /\s(-\w*[XdFTOK]|--(request|data|form|upload|json|remote|config)\S*|-\w*o(?!\s*\/dev\/null)|--output)/.test(s)) return false;
  for (const m of s.matchAll(/\bgit\s+(\S+)/g)) if (!/^(status|log|diff|show)$/.test(m[1])) return false;
  for (const m of s.matchAll(/\bpyl\s+(\S+)(?:\s+(\S+))?/g)) if (!(/^(list|help)$/.test(m[1]) || (m[1] === 'tasks' && /^(show|status|list)$/.test(m[2] || 'list')) || (m[1] === 'pylon' && /^(state|errors|log|versions)$/.test(m[2] || '')))) return false;
  return [...s.matchAll(/(?<=^|[;&|\n(`]\s*|\b(?:if|while|until|do|then|else)\s+)([^\s;&|()`]+)/g)].every((m) => READS.has(m[1]) || /^(if|while|until|do|then|else)$/.test(m[1]));
}

module.exports = { ROLE, looksOnly, SYSTEM, NEXT, entries, record, whole, parse, push, SENDS };
