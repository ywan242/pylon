'use strict';
// Who a project's agents are shared with (docs/PROJECTS.md, Sharing), kept on the project (projects.json, out of every agent's reach):
//   share: { guests: [{ id, name, n, at, agents: [ids] }] }
// Agents are what's shared, nothing else: each comes as it is, with its conversation and all it may use. The agents under
// one go along, as a lead hands its work on. n: which color they are, the same on every screen. Only the user shares.
const uniq = (name, guests) => { const has = (n) => guests.some((g) => g.name.toLowerCase() === n.toLowerCase()); let n = name; for (let i = 2; has(n); i++) n = `${name} ${i}`; return n; };

const guestsOf = (p) => (((p && p.share) || {}).guests || []).filter((g) => Array.isArray(g.agents)); // (one kept by 0.1.27 before agents were shared one by one had none)
const guestOf = (p, id) => guestsOf(p).find((g) => g.id === id) || null;
// Theirs: it, or one over it on the same project. upOf(t) → the one over it there, or null.
function has(g, t, upOf) {
  for (const seen = new Set(); t && !seen.has(t.id); t = upOf(t)) { if ((g.agents || []).includes(t.id)) return true; seen.add(t.id); }
  return false;
}
// What they're called in a conversation: the first name, unless two have it.
const first = (name) => (/\s\d+$/.test(name) ? name : name.split(' ')[0]);
const short = (p, g) => (guestsOf(p).some((x) => x.id !== g.id && first(x.name) === first(g.name)) ? g.name : first(g.name));
// Each gives the share as it is after it; null: nobody any more.
const as = (guests) => (guests.length ? { guests } : null);
function join(p, g, agents, at) {
  const l = guestsOf(p), name = String(g.name || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim().slice(0, 60) || 'Guest';
  return as(l.concat([{ id: String(g.id), name: uniq(name, l), n: 1 + Math.max(0, ...l.map((x) => x.n || 0)), at, agents }]));
}
// (With none left, they're no guest any more.)
const give = (p, id, agents) => as(guestsOf(p).map((g) => (g.id === id ? Object.assign({}, g, { agents }) : g)).filter((g) => (g.agents || []).length));

module.exports = { guestsOf, guestOf, has, join, give, first, short };
