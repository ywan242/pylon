'use strict';
// What a project shares with its guests (docs/PROJECTS.md, Sharing), kept on the project (projects.json, out of every agent's reach):
//   share: { at, agents: { <id>: false }, conns: { <id>: true }, guests: [{ id, name, at }] }
// Agents are on unless turned off, also those that come later: the project is what's shared, and they do its work. Of the
// connections, those its agents have worked with are on from the start (used), or they couldn't do that work for a guest; any
// other is off until the user turns it on: it reaches accounts of theirs the project hasn't needed. Only the user turns either.
const uniq = (name, guests) => { const has = (n) => guests.some((g) => g.name.toLowerCase() === n.toLowerCase()); let n = name; for (let i = 2; has(n); i++) n = `${name} ${i}`; return n; };

const of = (p) => (p && p.share) || null;
const guestOf = (p, id) => ((of(p) || {}).guests || []).find((g) => g.id === id) || null;
// The one whose switch counts for an agent: the topmost over it that's on the same project. A team goes as one, as
// a lead hands its work on.
function headOf(t, upOf) { const seen = new Set([t.id]); for (let up = upOf(t); up && !seen.has(up.id); up = upOf(t)) { seen.add(up.id); t = up; } return t; }
const agentOn = (p, t, upOf) => ((of(p) || {}).agents || {})[headOf(t, upOf).id] !== false;
const connOn = (p, id) => ((of(p) || {}).conns || {})[id] === true;

// Each gives the share as it is after it.
const begin = (s, at, used = []) => s || { at, agents: {}, conns: Object.fromEntries(used.map((id) => [id, true])), guests: [] };
function set(s, what, id, on, at) {
  const n = begin(s, at), m = Object.assign({}, n[what]);
  if (on === (what === 'agents')) delete m[id]; else m[id] = !!on; // (as it is by itself: nothing kept)
  return Object.assign({}, n, { [what]: m });
}
function join(s, g, at) {
  const n = begin(s, at), name = String(g.name || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim().slice(0, 60) || 'Guest', was = n.guests.find((x) => x.id === g.id);
  return was ? n : Object.assign({}, n, { guests: n.guests.concat([{ id: String(g.id), name: uniq(name, n.guests), at }]) });
}
const leave = (s, id) => (s ? Object.assign({}, s, { guests: s.guests.filter((g) => g.id !== id) }) : s);

module.exports = { of, begin, guestOf, headOf, agentOn, connOn, set, join, leave };
