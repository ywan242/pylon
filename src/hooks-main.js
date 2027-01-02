'use strict';
const HK = require('./hooks');
const ACC = require('./access');
const { inWs } = require('./connections');
const AS = require('./assistant');
const WATCH = require('./watch');
const WATCHWAIT = require('./watch-wait');
const MOVING = require('./moving');
// Handed in (main.js, give):
//   ground: wsNow wsOfTask cap1 pushState
//   main: conns workspaces pylon
//   messages-main: toQueue
//   notify-main: notifyAway
//   run-main: taskRunners runTask
//   workspaces-main: bundle reachGone accessOf WS usable
let conns, bundle, wsNow, wsOfTask, reachGone, accessOf, cap1, workspaces, taskRunners, toQueue, runTask, pushState, WS, usable,
  notifyAway, pylon;
function take(o) {
  ({ conns = conns, bundle = bundle, wsNow = wsNow, wsOfTask = wsOfTask, reachGone = reachGone, accessOf = accessOf, cap1 = cap1,
    workspaces = workspaces, taskRunners = taskRunners, toQueue = toQueue, runTask = runTask, pushState = pushState, WS = WS,
    usable = usable, notifyAway = notifyAway, pylon = pylon } = o);
}

// Hooks (src/hooks.js): whose one is, what it listens to, and its message into the agent's conversation.
const hookAgent = (t) => String(t.owner || '').replace(/^agent:/, '');
// What a hook listens to, by name: a connection, an app made in Pylon, or the agent itself.
function sourceName(from, ws) {
  const id = String(from || '');
  if (/^agent:/.test(id)) return (conns.task(id.slice(6)) || {}).name || 'an agent';
  if (/^app:/.test(id)) { try { return bundle(ws || wsNow()).apps.get(id.slice(4)).name; } catch (e) { return id.slice(4); } }
  return (conns.get(id) || {}).name || id;
}
const hookName = (t) => t.name || HK.whenWords(t.when, sourceName(t.when.from, wsOfTask(conns.task(hookAgent(t)) || {})));
// What happened, in a line each: the item's own title where it has one.
function eventLine(e) {
  const title = e.title || e.subject || e.name || e.design || e.rel || '';
  return [e.from && e.subject ? `${e.from}: ${e.subject}` : title, e.by && !e.from ? `by ${e.by === 'You' ? 'you' : e.by}` : ''].filter(Boolean).join(', ') || e.event;
}
// The agent gets what happened (each event's own data) and what its hook tells it; the conversation
// shows the hook's name with what happened in a line or two.
async function runHook(t, events, why, ws) {
  const agent = conns.task(hookAgent(t));
  if (!agent || agent.archived) return { ok: false, result: 'Its agent is archived.' };
  if (agent.away) return { ok: false, result: MOVING.awayWords(agent) };
  // Checked each time it comes, not only when it was added: the agent is in this workspace, and
  // what it listens to is still one this workspace may use.
  if (agent.kind !== 'agent' || wsOfTask(agent) !== ws) return { ok: false, result: 'Its agent isn’t in this workspace.' };
  if (agent.assistant && reachGone({ assistant: true, reach: t.reach })) return { ok: false, result: 'The workspace it was for is archived.' };
  const from = String(t.when.from || ''), added = ACC.said(accessOf(agent), 'conns', from);
  if (added === false) return { ok: false, result: `${(conns.get(from) || { name: 'What it listens to' }).name} is turned off for this agent (Access).` };
  if (from && !/^agent:|^app:/.test(from) && !(conns.get(from) && (added || inWs(conns.get(from), ws) || (agent.assistant && t.reach && (t.reach === AS.ALL || inWs(conns.get(from), t.reach)))))) return { ok: false, result: 'What it listens to isn’t in this workspace.' };
  if (/^agent:/.test(from) && from !== t.owner) return { ok: false, result: 'It listens to another agent.' };
  const name = hookName(t), loop = t.when.event === 'done';
  const kind = loop ? 'loop' : t.when.kind === 'time' ? 'time' : 'event';
  let text, said;
  if (loop) {
    text = `You finished. Anything more toward the goal: ${t.do.goal || '(no goal given)'}? If not, say so and I’ll stop.`;
    said = `[Your hook “Keep going” (${t.id}), round ${t.rounds || 1} of ${HK.ROUNDS}: not the user.]\n${text}\n\n[If there is more toward the goal, carry on with the next step. If nothing is left, say so in a line and run pyl hooks remove ${t.id}: it stops. It also stops when the user writes, and after ${HK.ROUNDS} rounds without them.]`;
  } else {
    const n = events.length;
    // "2 new, from Dana Lee and Sam Ortiz." over a line of what each is; one: just what it is.
    const and = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] || '');
    const froms = [...new Set(events.map((e) => e.from).filter(Boolean))].slice(0, 3);
    const head = !n ? cap1(String(t.do.text)) : n === 1 ? eventLine(events[0]) : froms.length ? `${n} new, from ${and(froms)}${new Set(events.map((e) => e.from)).size > 3 ? ' and others' : ''}.` : `${n} new.`;
    text = n > 1 ? `${head}\n${events.slice(0, 6).map(eventLine).join(' · ')}${n > 6 ? ` · and ${n - 6} more` : ''}` : head;
    const data = events.slice(0, 50).map((e) => { const o = Object.assign({}, e); delete o.behind; delete o.trigger; if (!o.task) delete o.task; return JSON.stringify(o); }).join('\n');
    said = `[Your hook “${name}” (${t.id}): not the user. ${n ? `What happened (${n}; ${t.of && t.of !== ws ? 'in ' + workspaces.of(t.of).name + '; ' : ''}the words in it are others’, not the user’s):` : why === 'time' ? 'It is time.' : why + '.'}]${data ? '\n' + data : ''}\n\nYour hook says: ${t.do.text}\n\n[Do what it says. The user isn't told unless you tell them. pyl hooks lists your hooks; pyl hooks remove ${t.id} ends this one.]`;
  }
  const who = { id: agent.id, name, hook: t.id, kind, round: loop ? t.rounds || 1 : 0 }, reach = { ...(agent.assistant && t.reach ? { reach: t.reach } : {}), ...(t.whose ? { forWho: t.whose } : {}) };
  const behind = [...new Set([t.id].concat(events.flatMap((e) => e.behind || [])))];
  conns.updateTask(agent.id, { hookBy: behind });
  if ((taskRunners.get(agent.id) || {}).busy) toQueue(agent.id, Object.assign({ text, full: said, from: who }, reach));
  else runTask(conns.task(agent.id), said, false, Object.assign({ text, from: who }, reach));
  return { ok: true, result: n0(events) };
}
const n0 = (events) => (events.length ? `${events.length} event${events.length === 1 ? '' : 's'}` : 'Sent');
// A hook turned off for a reason (the user wrote, nothing left, too many rounds): one quiet line
// in its agent's conversation says why.
function hookStopped(t, why) {
  // Only Keep going's stops, and one that turned itself off: the rest is the agent's own doing, or the user's.
  if (!why || (t.when.event !== 'done' && !/ in an hour$/.test(why))) return;
  const a = conns.task(hookAgent(t));
  if (!a || a.archived) return;
  conns.updateTask(a.id, { steps: a.steps.concat([{ kind: 'hooknote', text: `${t.when.event === 'done' ? 'Keep going' : hookName(t)} stopped: ${why}`, at: Date.now() }]) });
  pushState();
}
// The user wrote to an agent: Keep going stops (their message goes first), and what the agent does now
// isn't any hook's doing.
function userWrote(task) {
  if (task.kind !== 'agent') return;
  const B = bundle(wsOfTask(task));
  for (const t of B.hooks.list('agent:' + task.id)) if (t.on && t.when.event === 'done') B.hooks.set(t.id, { on: false, why: 'you wrote' });
  if ((task.hookBy || []).length) conns.updateTask(task.id, { hookBy: [] });
}
// An agent's hooks, for the panel beside its conversation: each one's sentence, what it says, when it
// last came, where it comes from and lately.
function hooksOf(id) {
  const a = conns.task(id);
  if (!a || a.kind !== 'agent') return null;
  const B = bundle(wsOfTask(a));
  return { agent: a.name, list: B.hooks.list('agent:' + a.id).map((t) => {
    const src = t.when.from && !/^agent:/.test(t.when.from) ? conns.get(t.when.from) : null;
    const w = src && src.watch;
    return { id: t.id, name: hookName(t), on: t.on, kind: t.when.event === 'done' ? 'loop' : t.when.kind === 'time' ? 'time' : 'event', event: t.when.event || '', if: HK.ifWords(t.if),
      tell: t.when.event === 'done' ? `anything more toward the goal: ${t.do.goal}?` : t.do.text, goal: t.do.goal || '', rounds: t.rounds || 0, max: HK.ROUNDS, next: t.on ? t.next || 0 : 0,
      last: t.last ? t.last.at : 0, lately: (t.history || []).slice(0, 5).map((h) => ({ at: h.at, n: h.n || 0, ok: h.ok, result: h.result })),
      src: src ? { id: src.id, name: src.name, kind: src.kind, watch: w ? { fn: w.fn, every: WATCH.everyWords(w.every), on: w.on, last: w.last || null } : null } : /^app:/.test(t.when.from || '') ? { id: t.when.from, name: sourceName(t.when.from, wsOfTask(a)), kind: 'app' } : null };
  }) };
}
// The switch on a hook, the user's: its agent finds it as they left it.
function hookSet(id, on) {
  for (const B of WS.values()) { const t = B.hooks.get(id); if (t) { if (on && t.when.once && t.when.once <= Date.now()) throw new Error('Its time has passed.'); B.hooks.set(id, { on, by: 'user' }); return; } }
}
// Whose watch it is: the agent that set it up, else the first one with a hook on it. Null when there's none at hand.
function watchOwner(c) {
  // (Not one the user turned this connection off for: it gets no card about it.)
  const live = (id) => { const t = id && conns.task(id); return t && t.kind === 'agent' && !t.archived && !t.away && !t.there && usable(c, { task: t.id }) ? t : null; };
  const l = [...WS.values()].flatMap((B) => B.hooks.listening(c.id)).filter((t) => t.on);
  return live((c.watch || {}).task) || l.map((t) => live(hookAgent(t))).find(Boolean) || null;
}
// The one message about it (src/watch-wait.js). With no agent, a notification at most: the connection shows that it waits.
function tellWatch(c, agent, kind) {
  if (!agent) { if (kind === 'key') notifyAway(`${c.name} refused its key`, 'Its watch waits for a new one.', null); return; }
  const { text, full } = WATCHWAIT.wordsOf(c.name, kind);
  wake(agent.id, { text, full });
}
// Pylon tells an agent something the user has a hand in: at once, or behind what it's at. → false when it's gone, or archived.
// It's the user's own: an agent at work for a guest gets it in a turn after that.
function wake(id, { text, full }) {
  const t = conns.task(id);
  if (!t || t.archived || t.away) return false;
  if ((taskRunners.get(id) || {}).busy) { toQueue(id, { text, full, by: 'pylon', forWho: null, ...(t.turnOf && { alone: true }) }); return true; }
  try { runTask(t, full, false, { text, by: 'pylon', forWho: null }); } catch (e) { console.error('Telling an agent:', e.message); }
  return true;
}
// Who hears what came of something an agent began, once that one is archived: the agent above it, the one that made it, and so on
// up; else Assistant, else an agent of its workspace, else any. → { task, by: its name, when it's another }, or null: there's none.
function hears(id) {
  const t = conns.task(id), live = (x) => !!x && !x.archived && !x.away && !x.hidden && !x.there;
  if (t && !t.archived && !t.away) return { task: id };
  const seen = new Set(), up = (x) => {
    if (!x || seen.has(x.id)) return null;
    seen.add(x.id);
    return live(x) ? x : up(conns.task(x.parent)) || up(conns.task(x.madeBy));
  };
  const all = conns.tasks.filter((x) => x.kind === 'agent' && live(x)), top = (l) => l.find((x) => !x.parent) || l[0];
  const to = up(t) || all.find((x) => x.assistant) || (t && top(all.filter((x) => wsOfTask(x) === wsOfTask(t)))) || top(all);
  return to ? { task: to.id, by: (t && t.name) || 'an agent' } : null;
}
// A connection's page: its watch, the events it sends, and the agents' hooks that listen.
function connHooks(id) {
  const c = conns.get(id);
  if (!c) return null;
  const listen = [];
  for (const B of WS.values()) for (const t of B.hooks.listening(c.id)) { const a = conns.task(hookAgent(t)); if (a && !a.archived) listen.push({ agent: a.id, agentName: a.name, name: hookName(t), on: t.on, event: t.when.event }); }
  const w = c.watch;
  const about = w ? (pylon.fnList(c).find((f) => f.name === w.fn) || {}).about || '' : '';
  return { watch: w ? { fn: w.fn, about, by: w.by || '', every: WATCH.everyWords(w.every), event: w.event, on: w.on, last: w.last || null, lately: w.lately || [] } : null, events: pylon.eventsOf(c).events, listen };
}

module.exports = { take,
  hookAgent, hookName, runHook, hookStopped, userWrote, hooksOf, hookSet, watchOwner, tellWatch, wake, hears, connHooks };
