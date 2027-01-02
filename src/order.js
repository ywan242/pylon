'use strict';
// The order the user gave the agents, projects and workspaces of the left panel. Kept in order.json: a list's name → its
// ids. Lists: 'workspaces', 'projects:<workspace>' (others' shared with the user too: only in the user's own list), and
// 'in:<agent, project or workspace>' (the agents right under it). One that was never moved in has no list and stands as
// it did: by age, Assistant first. Once it has one, what's new comes last.
const KEEP = require('./keep');
let file = '', kept = {};
function open(f) { file = f; kept = KEEP.readJson(f, {}, KEEP.isMap); }
const all = () => kept;
const has = (key) => Array.isArray(all()[key]);

// list, as the user has it; as it's given where they moved nothing.
function sorted(key, list) {
  if (!has(key)) return list;
  const at = new Map(all()[key].map((id, i) => [id, i])), n = (x) => (at.has(x.id) ? at.get(x.id) : Infinity);
  return list.slice().sort((a, b) => (n(a) === n(b) ? 0 : n(a) - n(b)));
}
const workspaces = (list) => sorted('workspaces', list);
// Projects of all workspaces: { id, ws }.
const projects = (list) => [...new Set(list.map((p) => p.ws))].flatMap((ws) => sorted('projects:' + ws, list.filter((p) => p.ws === ws)));
// Agents right under one: byAge of them, then as moved.
const byAge = (a, b) => !!b.assistant - !!a.assistant || (a.created || 0) - (b.created || 0);
const under = (id, list) => sorted('in:' + id, list.slice().sort(byAge));
// Whom a row (taskList) stands under: the agent above it, else its project, else its workspace.
function placeOf(t, by) {
  const up = t.parent && by.get(t.parent);
  return up && up.agent && up.ws === t.ws && up.project === t.project ? up.id : t.project || t.ws;
}
// Each agent's row gets its number among those beside it (n): what every list of them goes by.
function number(rows) {
  const by = new Map(rows.map((t) => [t.id, t])), lists = new Map();
  for (const t of rows) if (t.agent) { const k = placeOf(t, by); if (!lists.has(k)) lists.set(k, []); lists.get(k).push(t); }
  for (const [k, l] of lists) under(k, l).forEach((t, i) => { t.n = i; });
  return rows;
}
// A project's agents in one row (its page): by age; once the user moved any of them, as the left panel has them.
function inProject(id, agents) {
  const ids = new Set(agents.map((t) => t.id)), out = [];
  if (![id, ...ids].some((x) => has('in:' + x))) return agents.slice().sort((a, b) => a.created - b.created);
  const walk = (k, l) => { for (const t of under(k, l)) { out.push(t); walk(t.id, agents.filter((x) => x.parent === t.id)); } };
  walk(id, agents.filter((t) => !ids.has(t.parent)));
  return out;
}

// id in a list (live: its ids as they stand now), before another or last. Those not on show (archived) keep their place.
function place(key, live, id, before) {
  const l = live.filter((x) => x !== id), i = l.indexOf(before), was = has(key) ? all()[key] : [];
  l.splice(i < 0 ? l.length : i, 0, id);
  was.forEach((x, j) => { if (!l.includes(x)) l.splice(j ? l.indexOf(was[j - 1]) + 1 : 0, 0, x); });
  const next = Object.assign({}, all(), { [key]: l });
  // An agent or a project is in one list only.
  const kind = key.split(':')[0] + ':';
  if (key.includes(':')) for (const k of Object.keys(next)) if (k !== key && k.startsWith(kind) && Array.isArray(next[k]) && next[k].includes(id)) next[k] = next[k].filter((x) => x !== id);
  KEEP.writeJson(file, next);
  kept = next;
}

// One drop: where it goes and its place there. a: { kind: agent | project | ws, id, before ('' : last), and where to:
// parent (an agent), project or ws }. The move itself is the one there always was, with what it refuses; refused, the
// order stays too; so it does when the one it should stand before has left that place meanwhile. o: { workspaces(), projects(), rows(), agentUnder, agentProject, agentMove, visitMove }. → whether it's done.
function put(a, o) {
  const id = String(a.id || ''), before = String(a.before || ''), one = (l, x) => l.find((y) => y.id === String(x || ''));
  if (a.kind === 'ws') {
    const l = o.workspaces();
    if (!one(l, id) || (before && !one(l, before))) return false;
    place('workspaces', l.map((w) => w.id), id, before);
    return true;
  }
  if (a.kind === 'project') {
    const p = one(o.projects(), id), ws = String(a.ws || (p || {}).ws || '');
    if (!p || !one(o.workspaces(), ws)) return false;
    if (before && (one(o.projects(), before) || {}).ws !== ws) return false;
    if (p.ws !== ws && !(p.there && o.visitMove(id, ws))) return false; // (the user's own stay in their workspace)
    place('projects:' + ws, o.projects().filter((x) => x.ws === ws).map((x) => x.id), id, before);
    return true;
  }
  const rows = o.rows(), by = new Map(rows.map((t) => [t.id, t])), t = by.get(id), up = a.parent && by.get(String(a.parent));
  if (a.kind !== 'agent' || !t || !t.agent || t.there || (a.parent && (!up || !up.agent || up.there))) return false;
  const pj = !a.parent && a.project && one(o.projects(), a.project), ws = !a.parent && !a.project && one(o.workspaces(), a.ws || t.ws), to = up || pj || ws;
  if (!to || to.there || (before && (!by.has(before) || placeOf(by.get(before), by) !== to.id))) return false;
  if (placeOf(t, by) !== to.id && !(up ? o.agentUnder(id, up.id) : pj ? o.agentProject(id, pj.id) : t.ws !== ws.id ? o.agentMove(id, ws.id) : o.agentUnder(id, ''))) return false;
  const now = o.rows(), then = new Map(now.map((x) => [x.id, x]));
  if (placeOf(then.get(id) || {}, then) !== to.id) return false;
  place('in:' + to.id, now.filter((x) => x.agent && placeOf(x, then) === to.id).sort((x, y) => x.n - y.n).map((x) => x.id), id, before);
  return true;
}

module.exports = { open, workspaces, projects, number, inProject, put };
