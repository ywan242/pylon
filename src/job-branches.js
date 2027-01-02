'use strict';
// How far a job's work is, read from git (docs/PROJECTS.md, Jobs): the branches that begin with its name, and whether they're in the
// project's main branch. Only read: Pylon makes, renames and deletes none.

// A branch's name from a job's or an agent's: "AI usage and limits" → ai-usage-and-limits.
function slug(name, n = 32) {
  let s = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f'’`]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  if (s.length > n) s = s.slice(0, n + 1).replace(/-[^-]*$/, '').slice(0, n);
  return s;
}
// One nobody has. (Git can't have both x and x/engine, so a branch x takes the name too.) heads: the branches there are.
function free(name, heads, used) {
  const s = slug(name) || 'job', has = (x) => used.includes(x) || heads.some((h) => { const l = h.toLowerCase(); return l === x || l.startsWith(x + '/'); });
  for (let k = 1; ; k++) { const x = k > 1 ? `${s}-${k}` : s; if (!has(x)) return x; }
}

const HEAD = 'refs/heads/', FAR = 'refs/remotes/origin/';
const under = (branch, tops) => tops.some((t) => branch === t || branch.startsWith(t + '/'));
// git(args) → what it says; fails when git does. → { heads: Map(branch → its commit), main: [commits of the main branch, here and on origin] }
async function refs(git) {
  const all = new Map((await git(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', `${FAR}main`, `${FAR}master`])).split('\n').filter(Boolean).map((l) => l.split(' ')));
  const main = ['main', 'master'].find((n) => all.has(HEAD + n) || all.has(FAR + n));
  return { heads: new Map([...all].filter(([r]) => r.startsWith(HEAD)).map(([r, at]) => [r.slice(HEAD.length), at])), main: main ? [...new Set([HEAD, FAR].map((x) => all.get(x + main)).filter(Boolean))] : [] };
}
// The branches of a job, as they stand. was: as they stood the last time; agent(name): the branch of its maker's copy, or ''. Each:
// { name, tip, own: it has work of its own, state }. new: nothing on it that main doesn't have, and nothing was. building: something
// is. merged. gone: deleted, and it wasn't in main. Fails when git can't say: then all stays as it was.
async function stand(git, { heads, main }, tops, was, agent = () => '') {
  const inMain = async (tip) => { for (const m of main) if (tip === m || await git(['merge-base', '--is-ancestor', tip, m]).then(() => true, (e) => { if (e.code === 1) return false; throw e; })) return true; return false; };
  // Made after the work, moved or fetched, its log says nothing of it. Then it's its own when no other agent's branch has it.
  const alone = async (name, tip) => (await git(['for-each-ref', '--format=%(refname)', '--contains', tip, 'refs/heads'])).split('\n').every((r) => !r || [name, agent(name)].includes(r.slice(HEAD.length)));
  const out = [];
  for (const [name, tip] of heads) {
    if (!under(name, tops)) continue;
    const had = was.find((b) => b.name === name && b.state !== 'gone' && !b.off) || {}, merged = await inMain(tip);
    // A new one is in main already, and so is one brought up to date: what was done on it, its log says.
    let own = !!had.own;
    if (!own) own = /^(?:commit|cherry-pick|revert|am)\b|: Merge made\b/m.test(await git(['-c', 'log.showSignature=false', 'reflog', 'show', '--format=%gs', HEAD + name, '--'])) || (!merged && await alone(name, tip));
    out.push({ name, tip, own, state: !merged ? 'building' : own ? 'merged' : 'new' });
  }
  for (const b of was) {
    if (heads.has(b.name) || b.state === 'new') continue; // (one nothing was on: as if it never was)
    const merged = b.state === 'merged' || await inMain(b.tip);
    if (!merged || b.own) out.push(Object.assign({}, b, { off: true, state: merged ? 'merged' : 'gone' }));
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { slug, free, refs, stand };
