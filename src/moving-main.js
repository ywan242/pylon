'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('./moving-files');
const G = require('./moving-git');
const T = require('./moving-things');
const SAID = require('./moving-comments');
const { Side, Trips, VERSION, awayWords } = require('./moving');
const { Wants } = require('./moving-ws');
const FIND = require('./find');
const KEEP = require('./keep');
const ACC = require('./access');
const { hostOf } = require('./connections');
const { findClaude } = require('./claude');
const { codexEnv } = require('./codex');
const { file, trace } = require('./ground');
// Handed in (main.js, give):
//   agents-main: agentsLive agentTeam
//   ai-main: agentStatus
//   asks-main: approve cardsWait outside
//   ground: wsOfTask wsFor pushState isQuitting sendPages
//   instructions-main: agentMemPath sysFile
//   made-main: madeBy
//   main: conns workspaces pylon devices
//   messages-main: stopTask
//   projectjobs-main: jobsOut jobsIn
//   projects-main: projects projectOf onProject accessConns directBy clashed
//   run-main: isBusy taskRunners
//   share-main: shareNow
//   shelf-main: shelf
//   window-main: toast
//   workspaces-main: bundle ofPylon buildsPylon onPylon seesEvery
let agentsLive, agentTeam, agentStatus, approve, cardsWait, outside, wsOfTask, wsFor, pushState, isQuitting, sendPages, agentMemPath, sysFile,
  conns, workspaces, pylon, devices, stopTask, jobsOut, jobsIn, projects, projectOf, onProject, accessConns, directBy, clashed, isBusy, taskRunners,
  toast, bundle, ofPylon, buildsPylon, onPylon, seesEvery, madeBy, shareNow, shelf;
function take(o) {
  ({ agentsLive = agentsLive, agentTeam = agentTeam, agentStatus = agentStatus, approve = approve, cardsWait = cardsWait, outside = outside,
    wsOfTask = wsOfTask, wsFor = wsFor, pushState = pushState, isQuitting = isQuitting, sendPages = sendPages,
    agentMemPath = agentMemPath, sysFile = sysFile, conns = conns, workspaces = workspaces, pylon = pylon, devices = devices,
    stopTask = stopTask, jobsOut = jobsOut, jobsIn = jobsIn, projects = projects, projectOf = projectOf, onProject = onProject,
    accessConns = accessConns, directBy = directBy, clashed = clashed, isBusy = isBusy, taskRunners = taskRunners, toast = toast,
    bundle = bundle, ofPylon = ofPylon, buildsPylon = buildsPylon, onPylon = onPylon, seesEvery = seesEvery,
    madeBy = madeBy, shareNow = shareNow, shelf = shelf } = o);
}

// Agents and projects that go to another Pylon of the user's, and back (docs/MOVING.md): what belongs to each, and where it
// goes here. The steps of a move are src/moving.js's. An agent that's elsewhere: task.away = { move, to: that Pylon's name,
// home: its id, hand, at, sure: it's at work there }. Its number (hand) goes up each time it changes hands: of two that
// say they're at work, the higher one is.
let side = null, trips = null, wants = null;
const list = (l) => l.slice(0, 12).join(', ') + (l.length > 12 ? ` and ${l.length - 12} more` : '');
const quoted = (l) => l.map((x) => `“${x}”`).join(', ');
const agentOf = (id) => { const t = conns.task(String(id)); return t && t.kind === 'agent' ? t : null; };
const live = (t) => !!t && !t.archived && !t.away;
// An archived agent goes with its workspace, and arrives archived. Not one that changes this Pylon, or is someone else's.
const putAway = (t) => t.kind === 'agent' && !!t.archived && !t.away && !t.assistant && !t.hidden && !t.there && !t.improve && !onPylon(t);

/* ---------- Which go together ---------- */
// An agent takes its team along, and its project's files; a project takes its agents.
function whole({ agents = [], projects: ps = [] }) {
  const a = new Set(), p = new Set(ps);
  for (const id of ps) { const x = projects().get(id); if (x) for (const t of onProject(x)) if (!t.away) a.add(t.id); }
  for (const id of agents) { const t = agentOf(id); if (t) for (const x of [t].concat(agentTeam(id))) if (live(x)) a.add(x.id); }
  for (const id of a) { const x = projectOf(agentOf(id)); if (x) p.add(x.id); }
  return { agents: [...a], projects: [...p] };
}
function busy(what) {
  if (what.off) return offBusy(what);
  const now = whole(what), more = now.agents.concat(now.projects).filter((id) => !what.agents.concat(what.projects).includes(id));
  if (!now.agents.length && !now.projects.length && !(what.things || []).some(wsNamed)) return 'There’s nothing of that here to move.';
  if (more.length) return 'Who belongs to it changed just now. Try again.';
  for (const id of what.projects) {
    const p = projects().get(id);
    if (!p || p.archived) return 'That project isn’t here any more.';
    if (ofPylon(p)) return `${p.name} changes this Pylon itself, so it stays here.`;
    if (projects().missing(id)) return `The folder of ${p.name} isn’t where it was: ${projects().dir(id)}.`;
    const by = directBy(p, '');
    if (by) return `${by} works in ${p.name} right now. Try again once it’s done.`;
  }
  for (const id of what.agents) {
    const t = agentOf(id);
    if (!t || t.archived) return 'One of those agents isn’t here any more.';
    if (t.away) return awayWords(t);
    if (t.assistant || t.hidden) return `${t.name} belongs to this Pylon, so it stays here.`;
    if (buildsPylon(t)) return `${t.name} changes this Pylon itself, so it stays here.`;
    if (isBusy(t) || t.status === 'needs') return `${t.name} is at work. Try again once it’s done.`;
    if ((t.queue || []).length) return `A message to ${t.name} still waits. Try again once it’s answered.`;
    if (cardsWait(t).length) return `${t.name} waits for an answer from the user. Answer it first.`;
  }
  return '';
}

// Archived ones, and archived projects (what.off): nobody works there.
function offBusy(what) {
  for (const id of what.projects) { const p = projects().get(id); if (!p || !p.archived) return 'An archived project was restored just now. Try again.'; if (projects().missing(id)) return `The folder of ${p.name} isn’t where it was: ${projects().dir(id)}.`; }
  for (const id of what.agents) { const t = agentOf(id); if (!t || !putAway(t) || atWork(t)) return 'An archived agent was restored just now. Try again.'; }
  return '';
}

/* ---------- At rest, and at work again ---------- */
function rest(what, r) {
  for (const id of what.agents) { const t = agentOf(id); if (t && !(t.away && t.away.sure)) conns.updateTask(id, { away: { move: r.id, to: r.peer.name, home: r.peer.id || '', hand: (t.hand || 0) + 1, at: r.began } }); }
  conns.flushTasks();
  pushState(); sendPages('tasks', null);
}
function wake(r) {
  for (const t of conns.tasks) if (t.away && t.away.move === r.id && !t.away.sure) conns.updateTask(t.id, { away: undefined });
  conns.flushTasks();
  pushState(); sendPages('tasks', null);
}
const noteIn = (id, text) => { const t = agentOf(id); return t.steps.concat([{ kind: 'hooknote', text, at: Date.now() }]); };
// Paused by the move, and the user's to turn on: no agent does it by itself (userOff).
function pauseHooks(id) {
  const t = agentOf(id), H = bundle(wsOfTask(t)).hooks, on = H.list('agent:' + id).filter((h) => h.on || h.waiting);
  for (const h of on) { H.set(h.id, { on: false, by: 'user', why: 'moved' }); if (!h.userOff) { h.userOff = true; H.save(h); } }
  return on.length;
}
function left(r, man) {
  for (const { id } of man.tasks) {
    const t = agentOf(id);
    if (!t || (t.away && t.away.sure) || (t.hand || 0) > (man.hands[id] || 0)) continue;
    const n = pauseHooks(id);
    taskRunners.delete(id);
    conns.updateTask(id, { away: Object.assign({}, t.away, { move: r.id, to: r.peer.name, home: r.peer.id || '', hand: man.hands[id], sure: true, at: Date.now() }, t.archived ? { off: true } : {}),
      steps: noteIn(id, `${t.archived ? `Is on ${r.peer.name} now, archived` : `Works on ${r.peer.name} now`}${n ? `. ${n === 1 ? 'Its hook is' : `Its ${n} hooks are`} paused here` : ''}`) });
  }
  conns.flushTasks();
  pushState(); sendPages('tasks', null);
}

/* ---------- Giving: what belongs to them ---------- */
const TASK = ['name', 'about', 'agent', 'model', 'effort', 'prompt', 'answer', 'status', 'created', 'updated', 'session', 'sessions', 'shortened', 'handoff', 'piece', 'allTools', 'access', 'archived', 'archivedWith', 'offBy', 'offYes'];
const ROOTS = { agent: (id) => pylon.taskDir(id), proj: (id) => projects().dir(id) };
const NOTED = /^Connections from [^/]+(\/|$)/; // (written by a move: not part of the agent's own)
// A website by its address, an API or server by its host: how it's known on another Pylon.
const hostIn = (c) => { const a = c.url || c.base || c.baseUrl || c.host || ''; return hostOf(String(a).replace(/^[^@/\s]+@/, '')) || String(a).replace(/^[^@]*@/, '').toLowerCase(); };
const sameConn = (c, x) => c.kind === x.kind && (x.kind === 'app' ? c.app === x.app : !!x.host && hostIn(c) === x.host);
const connHere = (x) => { const l = conns.list().filter((c) => sameConn(c, x)); return l.find((c) => c.name.toLowerCase() === x.name.toLowerCase()) || (x.kind === 'app' ? l[0] : l.length === 1 && l[0]) || null; };
// Those an agent names: turned on for it, listened to, or in what it said, ran and noted.
function connsOf(t, text) {
  const low = text.toLowerCase(), from = new Set(bundle(wsOfTask(t)).hooks.list('agent:' + t.id).map((h) => h.when.from));
  return accessConns(t).filter((c) => from.has(c.id) || ACC.said(t.access, 'conns', c.id) === true || (t.mentions || []).includes(c.id) || (c.name.length > 2 && low.includes(c.name.toLowerCase())) || (c.id.length > 3 && low.includes(c.id.toLowerCase())));
}
// Where each AI program keeps its conversations.
const talkTop = async (agent) => (agent === 'codex' ? codexEnv().CODEX_HOME || path.join(os.homedir(), '.codex') : path.join((((await findClaude()) || {}).env || process.env).CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'));
const talkEnv = async (agent) => (agent === 'codex' ? codexEnv() : ((await findClaude()) || {}).env || process.env);
const sessions = (t) => [...new Set([...(t.sessions || []), t.session].filter(Boolean))];
async function talks(t) {
  const out = [];
  if (t.agent !== 'claude' && t.agent !== 'codex') return out; // (the others begin again with what was said)
  const env = await talkEnv(t.agent), top = await talkTop(t.agent);
  for (const s of sessions(t)) {
    const p = FIND.fileOf(t.agent, s, env);
    if (!p) continue;
    out.push({ s, p, rel: t.agent === 'codex' ? path.relative(top, p) : `${s}.jsonl` });
    const beside = p.replace(/\.jsonl$/, '');
    if (t.agent === 'claude' && fs.existsSync(beside)) out.push({ s, p: beside, rel: s, folder: true });
  }
  return out;
}
const builtKept = async (id) => { if (!fs.existsSync(path.join(projects().gitDir(id), 'HEAD'))) return () => false; const s = await projects().inLine(id, () => G.tracked(projects(), id)); return (rel) => rel.startsWith('Code/') && s.has(rel.slice(5)); };
const projSkip = (rel) => rel === 'Copies' || rel === 'Set aside' || /^Resources\/\.pylon\/index\.sqlite/.test(rel); // (the last: what its search reads, made again there)
const copyFile = (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true, mode: 0o700 }); return fs.promises.copyFile(a, b, fs.constants.COPYFILE_FICLONE); };

async function gather(what, out, r) {
  const P = projects(), parts = {}, tasks = [], ps = [], wss = {}, cs = new Map(), hooks = {}, repos = [], hands = {}, heads = {}, since = {};
  const things = {};
  const wsIn = (id) => { if (!wss[id]) wss[id] = { name: workspaces.of(id).name, dir: workspaces.dir(id) }; return id; };
  for (const id of what.projects) {
    const p = P.get(id);
    if (!what.off) for (const t of what.agents.map(agentOf).filter((x) => x && projectOf(x) === p)) { // (what each made in a copy of its own is in Code first)
      const s = await P.save(id, { task: t.id, by: t.name, answer: '' });
      if (clashed(s)) throw new Error(`${t.name} changed the same lines in ${p.name} as another agent, and hasn’t put them together yet. Ask it to, then move it.`);
      const c = P.copyOf(id, t.id);
      if (c && c.held) throw new Error(`What ${t.name} made in its copy of ${p.name} isn’t joined yet: ${c.held} Ask it to save it, then move it.`);
    }
    const v = await P.inLine(id, () => G.pack(P, id, path.join(out, `${id}.bundle`), r.whole ? '' : side.heads(r.peer)[id]));
    heads[id] = v.head; if (v.since) since[id] = v.since;
    parts['proj:' + id] = await F.list(P.dir(id), { skip: projSkip, kept: await builtKept(id), look: () => true });
    parts['hist:' + id] = await F.list(out, { only: [`${id}.bundle`] });
    repos.push({ dir: P.gitDir(id), at: `the changes of ${p.name}`, part: 'proj:' + id, under: 'Code/' });
    ps.push({ id, name: p.name, ws: wsIn(p.ws), dir: P.dir(id), jobs: jobsOut(id), archived: p.archived || 0 });
  }
  for (const id of what.agents) {
    const t = agentOf(id), dir = pylon.taskDir(id), told = path.join(out, 'told', id);
    // (its memory goes whatever is in it, as what was said with it does: without it, it's another agent)
    parts['agent:' + id] = await F.list(dir, { skip: (rel) => NOTED.test(rel), look: (rel) => !/^Memory[^/]*\.md$/.test(rel) });
    fs.mkdirSync(told, { recursive: true, mode: 0o700 });
    const steps = JSON.stringify(t.steps || []);
    fs.writeFileSync(path.join(told, 'steps.json'), steps, { mode: 0o600 });
    for (const s of [false, true]) { try { fs.copyFileSync(sysFile(t, s), path.join(told, s ? 'sys1.txt' : 'sys.txt')); } catch (e) { /* not told yet */ } }
    for (const x of await talks(t)) { if (x.folder) fs.cpSync(x.p, path.join(told, 'talk', x.rel), { recursive: true }); else await copyFile(x.p, path.join(told, 'talk', x.rel)); }
    parts['told:' + id] = Object.assign(await F.list(told), { private: true });
    let mem = ''; try { mem = fs.readFileSync(agentMemPath(t), 'utf8'); } catch (e) { /* none */ }
    const named = connsOf(t, steps + mem);
    for (const c of named) if (!cs.has(c.id)) cs.set(c.id, { id: c.id, name: c.name, kind: c.kind, app: c.app || '', host: c.kind === 'app' ? '' : hostIn(c), about: c.usedFor || c.about || '', memo: c.kind === 'app' ? '' : memoOf(c.id) });
    const H = bundle(wsOfTask(t)).hooks;
    hooks[id] = [...H.items.values()].filter((h) => h.owner === 'agent:' + id);
    for (const h of hooks[id]) { const c = conns.get(h.when.from); if (c && !cs.has(c.id)) cs.set(c.id, { id: c.id, name: c.name, kind: c.kind, app: c.app || '', host: c.kind === 'app' ? '' : hostIn(c), about: '', memo: '' }); }
    const up = t.parent && agentOf(t.parent), x = { id, ws: wsIn(wsOfTask(t)), dir, folder: path.basename(dir), parent: up ? up.id : '', project: t.project || '', conns: named.map((c) => c.id) };
    for (const k of TASK) if (t[k] !== undefined) x[k] = t[k];
    tasks.push(x);
    hands[id] = t.away ? t.away.hand : (t.hand || 0) + 1;
  }
  // A whole workspace: what its apps keep. Nothing of it rests here: it's there too, from then on.
  for (const w of (what.things || []).map(wsNamed).filter(Boolean)) {
    wsIn(w.id);
    const k = w.name.toLowerCase(), B = bundle(w.id), at = path.join(out, 'cal', k.replace(/[/\\]/g, ' '));
    await T.settled(B);
    const held = new Set(B.files.db.prepare('select rel from files where secret > 0').all().map((f) => 'Files/' + f.rel));
    parts['have:' + k] = await T.list(B.dir, { held, more: othersIn(B) });
    const c = T.calendar(B.calendar);
    fs.mkdirSync(at, { recursive: true, mode: 0o700 });
    for (const [n, s] of Object.entries(c.text)) fs.writeFileSync(path.join(at, n), s, { mode: 0o600 });
    parts['cal:' + k] = { files: c.files, left: [], private: true };
    const said = await SAID.list(B, namesAt(k, r.peer)), by = path.join(out, 'said', path.basename(at));
    fs.mkdirSync(by, { recursive: true, mode: 0o700 });
    for (const [n, s] of Object.entries(said.text)) fs.writeFileSync(path.join(by, n), s, { mode: 0o600 });
    for (const [n, p] of Object.entries(said.pics)) await copyFile(p, path.join(by, n));
    parts['said:' + k] = { files: said.files, left: [], private: true };
    const o = Object.assign(knows(w.id), { share: shareNow(), pins: shelf().pins.of(w.id).length, tasks: conns.tasks.filter((t) => t.kind !== 'agent' && !t.improve && !t.there && !t.setup && wsOfTask(t) === w.id).length, more: SAID.stays(B).concat(staysOf(w.id)) });
    things[k] = Object.assign({ stays: T.stays(B, o), said: { yours: said.yours, pages: said.pages } }, T.about(B, knows(w.id)));
  }
  for (const w of Object.values(wss)) parts['ws:' + w.name.toLowerCase()] = await F.list(w.dir, { only: ['Memory.md'] });
  const roots = rootsOf({ tasks, projects: ps, wss, things });
  for (const [k, p] of Object.entries(parts)) for (const f of Object.keys(p.files)) if (/(^|\/)\.git\/HEAD$/.test(f) && roots[k]) repos.push({ dir: path.join(roots[k], path.dirname(f)), at: path.join(nameOfPart(k, tasks, ps), path.dirname(path.dirname(f))), part: k, under: f.slice(0, -'.git/HEAD'.length) });
  // A file that holds a key stays by its name. In a repository's history it can't be left out: that's for the user to say.
  // (What the other Pylon has already isn't asked about again.)
  for (const x of repos) x.also = new Set(parts[x.part].left.filter((l) => l.why === 'key' && l.p.startsWith(x.under)).map((l) => l.p.slice(x.under.length)));
  const saved = await G.keysIn(P, repos, path.join(out, 'look'));
  if (!what.keysSeen) {
    const known = side.known(r.peer), l = saved.map((x) => ({ at: x.at, names: [...new Set(Object.entries(x.files).filter(([h]) => !known.has(h)).map(([h, n]) => n))] })).filter((x) => x.names.length);
    if (l.length) throw Object.assign(new Error(`There may be keys or passwords in files that were saved earlier: ${l.map((x) => `${list(x.names)} (in ${x.at})`).join('; ')}. Look at them first. If they may go, move again with --keys-seen.`), { code: 'keys' });
  }
  fs.rmSync(path.join(out, 'look'), { recursive: true, force: true });
  await G.withHistory(parts, repos, saved, roots);
  const files = Object.values(parts).reduce((n, p) => n + Object.keys(p.files).length, 0), bytes = Object.values(parts).reduce((n, p) => n + F.bytes(p.files), 0);
  return { parts, things, keys: [...new Set(saved.flatMap((x) => Object.keys(x.files)))], heads, since, tasks, projects: ps, wss, conns: [...cs.values()], hooks, hands,
    from: { name: devices.name(), platform: process.platform, home: os.homedir(), root: workspaces.root },
    sum: { agents: tasks.map((t) => t.name), projects: ps.map((p) => p.name), files, bytes, left: leftOf(parts, tasks, ps), stays: Object.values(things).flatMap((x) => x.stays) } };
}
const knows = (id) => ({ id, made: madeBy() });
// What else is in a workspace's folder (moving-things.js), and the names its things have here when that Pylon has another by theirs.
const othersIn = (B) => T.others(B.dir, conns.tasks.filter((t) => t.kind === 'agent' && t.dir && wsOfTask(t) === B.id).map((t) => `Agents/${t.dir}`).concat(projects().items.filter((p) => p.ws === B.id).map((p) => `Projects/${p.dir}`)));
const namesFile = (k, peer) => side.baseFile('names have:' + k, peer);
const namesAt = (k, peer) => KEEP.readJson(namesFile(k, peer), {}, KEEP.isMap);
// Of its agents and projects, what doesn't go: archived ones (here: they changed this Pylon itself; wait: with a message that
// waits), and the projects with something set aside, or with changes of an agent that's off it.
function unmoved(ws) {
  const P = projects(), ps = P.items.filter((p) => p.ws === ws && !p.arriving && !ofPylon(p)), off = conns.tasks.filter((t) => t.kind === 'agent' && t.archived && !t.away && wsOfTask(t) === ws);
  return { here: off.filter((t) => onPylon(t) && !t.hidden && !t.improve).length, wait: off.filter((t) => putAway(t) && atWork(t)).map((t) => t.name), aside: ps.filter((p) => T.filled(path.join(P.dir(p.id), 'Set aside'))).map((p) => p.name),
    held: ps.filter((p) => Object.entries(P.copies(p.id)).some(([id, c]) => c.held && !(projectOf(agentOf(id) || {}) === p))).map((p) => p.name) };
}
// The same in words.
function staysOf(ws) {
  const { here, wait, aside, held } = unmoved(ws);
  return [here ? `${here === 1 ? 'An archived agent' : `${here} archived agents`} that changed this Pylon itself` : '', wait.length ? `Archived, with a message that still waits: ${list(wait)}` : '',
    aside.length ? `What was set aside in ${list(aside)}` : '', held.length ? `Changes of agents that left, never joined, in ${list(held)}` : ''].filter(Boolean);
}
const wsPart = (kind) => ['ws', 'have', 'cal', 'said'].includes(kind);
// (One with only its headings says nothing.)
const memoOf = (id) => { try { const s = fs.readFileSync(conns.memoPath(id), 'utf8'); return s.split('\n').some((l) => l.trim() && !/^#/.test(l)) ? s : ''; } catch (e) { return ''; } };
const nameOfPart = (k, ts, ps) => { const [kind, id] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)]; return (wsPart(kind) ? (wsNamed(id) || { name: id }).name : ((kind === 'agent' || kind === 'told' ? ts : ps).find((x) => x.id === id) || { name: id }).name); };
const WHY = { again: 'fetched or built again there', key: 'may hold a key or password', link: 'a link to somewhere else', other: 'not a file', unread: 'couldn’t be read' };
const leftOf = (parts, ts, ps) => Object.entries(parts).flatMap(([k, p]) => p.left.map((x) => ({ in: nameOfPart(k, ts, ps), p: x.p, b: x.b, why: x.why }))).sort((a, b) => (a.why === 'key' ? -1 : 0) - (b.why === 'key' ? -1 : 0) || b.b - a.b).slice(0, 200);
function rootsOf(man, out) {
  const o = {};
  for (const t of man.tasks) { o['agent:' + t.id] = ROOTS.agent(t.id); if (out) o['told:' + t.id] = path.join(out, 'told', t.id); }
  for (const p of man.projects) { o['proj:' + p.id] = ROOTS.proj(p.id); if (out) o['hist:' + p.id] = out; }
  for (const [id, w] of Object.entries(man.wss)) if (workspaces.get(id)) { const k = w.name.toLowerCase(); o['ws:' + k] = workspaces.dir(id); if ((man.things || {})[k]) { o['have:' + k] = workspaces.dir(id); if (out) for (const x of ['cal', 'said']) o[`${x}:${k}`] = path.join(out, x, k.replace(/[/\\]/g, ' ')); } }
  return o;
}

/* ---------- Taking: their place here ---------- */
const wsNamed = (name) => workspaces.list().find((w) => w.name.toLowerCase() === name.toLowerCase()) || null;
function fits(man, r) {
  if (!Array.isArray(man.tasks) || !Array.isArray(man.projects)) return 'That isn’t a move.';
  for (const t of man.tasks) {
    if (!/^t[0-9a-f]{8}$/.test(t.id)) return 'That isn’t an agent.';
    const h = conns.task(t.id);
    if (h && h.kind !== 'agent') return `${t.name} can’t come here: something else here has its number.`;
    if (live(h) && h.came !== r.id) return `${t.name} is at work here already.`;
    if (h && Math.max(h.hand || 0, (h.away || {}).hand || 0) > man.hands[t.id]) return `${t.name} went on since, here or elsewhere, so this one is older.`;
  }
  for (const w of Object.values(man.wss)) if (!wsNamed(w.name)) { try { workspaces.fresh(w.name); } catch (e) { return e.message; } }
  for (const x of man.projects) {
    if (!/^p[0-9a-f]{8}$/.test(x.id)) return 'That isn’t a project.';
    const p = projects().get(x.id);
    if (!p || p.arriving) continue;
    if (ofPylon(p)) return `${p.name} changes this Pylon itself.`;
    if (projects().missing(x.id)) return `The folder of ${p.name} isn’t where it was there: ${projects().dir(x.id)}.`;
    const by = p.archived ? '' : directBy(p, '');
    if (by) return `${by} works in ${p.name} there right now. Try again once it’s done.`;
  }
  return '';
}
// One it has already stays where it is here; a new one goes in the workspace of that name. Said again, it's the same.
function places(man, r) {
  const to = {}, ws = {}, seat = r.seat = { ws: {}, tasks: {} }, taken = new Set();
  for (const [id, w] of Object.entries(man.wss)) { ws[id] = wsNamed(w.name) || workspaces.add(w.name); bundle(ws[id].id); seat.ws[id] = ws[id].id; const k = w.name.toLowerCase(); to['ws:' + k] = workspaces.dir(ws[id].id); if ((man.things || {})[k]) to['have:' + k] = to['ws:' + k]; }
  for (const p of man.projects) { projects().take(p.id, ws[p.ws].id, p.name); to['proj:' + p.id] = projects().dir(p.id); }
  for (const t of man.tasks) {
    const had = agentOf(t.id);
    if (had) { to['agent:' + t.id] = pylon.taskDir(t.id); continue; }
    const base = path.join(workspaces.dir(ws[t.ws].id), 'Agents'), want = path.basename(String(t.folder)).replace(/^\.+/, '') || 'Agent';
    let dir = want;
    for (let n = 2; taken.has(path.join(base, dir).toLowerCase()) || fs.existsSync(path.join(base, dir)); n++) dir = `${want} ${n}`;
    taken.add(path.join(base, dir).toLowerCase());
    seat.tasks[t.id] = { ws: ws[t.ws].id, dir };
    to['agent:' + t.id] = path.join(base, dir);
  }
  return to;
}
const lacks = async (man) => { for (const [id, c] of Object.entries(man.since)) if (!projects().get(id) || !await G.has(projects(), id, c)) return true; return false; };
const here = (man) => Object.fromEntries([...man.projects.filter((p) => projects().get(p.id)).map((p) => ['proj:' + p.id, projects().dir(p.id)]), ...man.tasks.filter((t) => agentOf(t.id)).map((t) => ['agent:' + t.id, pylon.taskDir(t.id)]), ...Object.keys(man.things || {}).filter(wsNamed).map((k) => ['have:' + k, workspaces.dir(wsNamed(k).id)])]);
// A workspace's own things here (moving-things.js).
const bundleNamed = (k) => { const w = wsNamed(k); return w && bundle(w.id); };
const looks = (k) => (k.startsWith('have:') ? { list: (root) => T.list(root, { more: othersIn(bundleNamed(k.slice(5))) }), unit: T.unit, loose: T.loose, main: T.main } : null);
const now = async (man, r, k) => { const [, kind, name] = /^(cal|said):(.*)$/s.exec(k) || [], B = kind && bundleNamed(name); return !B ? null : kind === 'cal' ? T.calendar(B.calendar).files : (await SAID.list(B, namesAt(name, r.peer))).files; };
const placing = (man, r, plan) => { for (const k of Object.keys(man.things || {})) { const B = bundleNamed(k); if (B) T.expect(B, plan['have:' + k] || []); } };
// Nobody else at a project's Code while it's put together.
async function hold(man, fn) {
  for (const k of Object.keys(man.things || {})) { const B = bundleNamed(k); if (B) await T.settled(B); } // (a sheet that's still being saved)
  return man.projects.reduceRight((f, p) => () => projects().inLine(p.id, f), fn)();
}
const encoded = (dir) => dir.replace(/[^a-zA-Z0-9]/g, '-'); // (as Claude Code names a folder's)
// Where a conversation goes: over the one that's here (an older one of the same), else where its program looks for it.
async function talkTo(man, r) {
  const out = [];
  for (const t of man.tasks) {
    const files = man.parts['told:' + t.id].files, top = t.agent === 'codex' || t.agent === 'claude' ? await talkTop(t.agent) : '', env = top && await talkEnv(t.agent);
    for (const [f, x] of Object.entries(files)) {
      if (!f.startsWith('talk/') || !top || x.l !== undefined) continue;
      const rel = f.slice(5), s = sessions(t).find((id) => rel.includes(id)), had = s && FIND.fileOf(t.agent, s, env);
      if (!s) continue;
      const to = t.agent === 'codex' ? had || path.join(top, rel) : path.join(had ? path.dirname(had) : path.join(top, encoded(r.to['agent:' + t.id])), rel);
      if (KEEP.within(path.resolve(to), top)) out.push({ h: x.h, to });
    }
  }
  return out;
}
async function place(man, r, blob) {
  const both = [];
  for (const p of man.projects) {
    const f = Object.values(man.parts['hist:' + p.id].files)[0];
    if ((await G.unpack(projects(), p.id, f ? blob(f.h) : '', r.peer.name, r.id, man.heads[p.id])).both) both.push(p.name);
  }
  // Beside where they go; the older one is kept with the move. Named in one go once the agents are here (live).
  r.talks = [];
  for (const x of await talkTo(man, r)) {
    if (await F.sumAt(x.to) === x.h) continue;
    fs.mkdirSync(path.dirname(x.to), { recursive: true, mode: 0o700 });
    if (fs.existsSync(x.to)) await copyFile(x.to, path.join(side.in(r.id, 'was', 'talk'), path.basename(x.to)));
    await fs.promises.copyFile(blob(x.h), x.to + '.moving', fs.constants.COPYFILE_FICLONE);
    fs.chmodSync(x.to + '.moving', 0o600);
    r.talks.push(x.to);
  }
  // Connections: found here by what they are, or said to be missing. Nothing of a sign-in came.
  const map = {}, missing = [];
  for (const x of man.conns) { const c = connHere(x); if (c) map[x.id] = c.id; else if (x.kind !== 'app') missing.push({ id: x.id, name: x.name, kind: x.kind, host: x.host }); }
  const ais = [...new Set(man.tasks.map((t) => t.agent))], st = ais.length ? await agentStatus().catch(() => ({})) : {};
  const ai = ais.filter((k) => st[k]).map((k) => ({ agent: k, found: !!st[k].found, signedIn: !!(st[k].auth && st[k].auth.signedIn) })).filter((x) => !x.found || !x.signedIn);
  const hooks = man.tasks.flatMap((t) => (man.hooks[t.id] || []).filter((h) => !h.archived && (h.on || h.waiting)).map((h) => ({ agent: t.name, name: h.name || (h.do || {}).text || 'Keep going', lost: !!h.when.from && !map[h.when.from] && !/^agent:/.test(h.when.from) && !conns.get(h.when.from) })));
  const again = man.tasks.filter((t) => t.session && !Object.keys(man.parts['told:' + t.id].files).some((f) => f.startsWith('talk/') && f.includes(t.session))).map((t) => t.name);
  return { both, map, missing, ai, hooks, again, left: man.sum.left, stays: man.sum.stays || [] };
}
// Their folders' names there and here, longest first, so that one in another goes first.
function pathsFrom(man, r) {
  const l = [];
  for (const t of man.tasks) l.push([t.dir, r.to['agent:' + t.id]]);
  for (const p of man.projects) l.push([p.dir, r.to['proj:' + p.id]]);
  for (const [id, w] of Object.entries(man.wss)) l.push([w.dir, workspaces.dir(r.seat.ws[id])]);
  return l.filter(([a, b]) => a && b && a !== b).sort((a, b) => b[0].length - a[0].length);
}
const inJson = (s) => JSON.stringify(s).slice(1, -1);
function pathsOver(json, l) {
  if (!l.length) return json;
  const to = new Map(l.map(([a, b]) => [inJson(a), inJson(b)]));
  return json.replace(new RegExp(`(?:${[...to.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=[/"\\\\])`, 'g'), (m) => to.get(m));
}
const lives = (r) => { const l = (side.man(r.id).tasks || []); return l.length > 0 && l.every((t) => (agentOf(t.id) || {}).came === r.id); };
// At work here, from now on: what goes before is the same when it's done again, and the agents come all at once, with the
// one file that has them (tasks.json).
function begin(man, r, rep, blob, plan) {
  if (lives(r)) return;
  for (const [k, came] of Object.entries(man.things || {})) {
    const B = bundleNamed(k), files = (man.parts['cal:' + k] || { files: {} }).files;
    if (!B) continue;
    for (const title of T.calendarIn(B.calendar, plan['cal:' + k] || [], (p) => fs.readFileSync(blob(files[p].h), 'utf8'), r.peer.name)) if (!rep.beside.some((x) => x.to === `Calendar: ${title}`)) rep.beside.push({ part: 'cal:' + k, p: title, to: `Calendar: ${title}` });
    T.tell(B, knows(B.id), plan['have:' + k] || [], came, r.peer.name);
    const as = SAID.names(namesAt(k, r.peer), plan['have:' + k] || [], (p) => T.unit(p) || p), said = (man.parts['said:' + k] || { files: {} }).files;
    KEEP.writeJson(namesFile(k, r.peer), as, { mode: 0o600 });
    for (const text of SAID.put(B, plan['said:' + k] || [], came.said || {}, as, (p) => fs.readFileSync(blob(said[p].h), 'utf8'), (p) => blob(said[p].h))) rep.beside.push({ part: 'said:' + k, p: text, to: `Comment: ${text}` });
  }
  const told = (t, f) => { const x = man.parts['told:' + t.id].files[f]; return x ? fs.readFileSync(blob(x.h), 'utf8') : null; };
  for (const to of r.talks || []) if (fs.existsSync(to + '.moving')) fs.renameSync(to + '.moving', to);
  for (const p of man.projects) { projects().landed(p.id, p.archived); jobsIn(p.id, p.jobs || []); }
  const over = pathsFrom(man, r), names = new Set(agentsLive().filter((t) => !man.tasks.some((x) => x.id === t.id)).map((t) => t.name.toLowerCase()));
  rep.renamed = []; rep.limits = [];
  for (const t of man.tasks) {
    const had = agentOf(t.id), seat = r.seat.tasks[t.id] || {}, H = bundle(had ? wsOfTask(had) : seat.ws).hooks;
    for (const h of man.hooks[t.id] || []) {
      if (!/^hk_[a-z0-9]+$/.test(h.id)) continue;
      const mine = H.items.get(h.id), from = h.when.from && (rep.map[h.when.from] || (mine && mine.when.from) || h.when.from);
      const x = Object.assign({}, h, { owner: 'agent:' + t.id, when: Object.assign({}, h.when, from ? { from } : {}), on: false, userOff: true, waiting: null });
      H.items.set(x.id, x); H.save(x);
    }
    for (const s of [false, true]) { const text = told(t, s ? 'sys1.txt' : 'sys.txt'); if (text !== null) { fs.mkdirSync(conns.stepsDir, { recursive: true }); fs.writeFileSync(sysFile(t, s), text, { mode: 0o600 }); } }
    memos(man, r, rep, t);
  }
  for (const t of man.tasks) {
    const had = agentOf(t.id), seat = r.seat.tasks[t.id] || {}, patch = {};
    for (const k of TASK) if (k !== 'access') patch[k] = t[k];
    patch.steps = JSON.parse(pathsOver(told(t, 'steps.json') || '[]', over));
    let name = had ? had.name : t.name;
    if (!t.archived) { for (let n = 2; names.has(name.toLowerCase()); n++) name = `${had ? had.name : t.name} ${n}`; names.add(name.toLowerCase()); } // (one that's archived gets a free one when it's restored)
    if (name !== t.name && !had) rep.renamed.push({ from: t.name, to: name });
    const hooks = rep.hooks.filter((h) => h.agent === t.name), missing = rep.missing.filter((c) => t.conns.includes(c.id)).map((c) => c.name);
    patch.steps.push({ kind: 'hooknote', text: [`Came from ${r.peer.name}`, hooks.length ? `${hooks.length === 1 ? 'Its hook is' : `Its ${hooks.length} hooks are`} paused until you turn ${hooks.length === 1 ? 'it' : 'them'} on: ${quoted(hooks.map((h) => String(h.name).slice(0, 60)))}` : '', missing.length ? `Not connected here: ${list(missing)}` : ''].filter(Boolean).join('. '), at: Date.now() });
    Object.assign(patch, { name, came: r.id, hand: man.hands[t.id], away: undefined, archived: t.archived || 0, archivedWith: man.projects.some((p) => p.id === t.archivedWith) ? t.archivedWith : '', queue: [], run: '', waiting: undefined,
      movedIn: { from: r.peer.name, at: Date.now(), dir: t.dir, project: (man.projects.find((p) => p.id === t.project) || {}).dir || '', home: man.from.home, platform: man.from.platform, missing, paused: hooks.length } });
    if (!had) {
      Object.assign(patch, { access: accessIn(t, rep), parent: t.parent && (man.tasks.some((x) => x.id === t.parent) || live(agentOf(t.parent))) ? t.parent : '', project: t.project && (man.projects.some((p) => p.id === t.project) || (t.archived && projects().get(t.project))) ? t.project : '' });
      conns.tasks.push(Object.assign({ id: t.id, connId: '', mentions: [], kind: 'agent', folder: true, ws: seat.ws, dir: seat.dir, steps: [] }, patch));
      fs.mkdirSync(path.join(workspaces.dir(seat.ws), 'Agents', seat.dir), { recursive: true });
    }
    conns.updateTask(t.id, patch);
    taskRunners.delete(t.id);
  }
  conns.saveTasks(); conns.flushTasks();
  trace('move', `${man.sum.agents.length} agents and ${man.sum.projects.length} projects came from ${r.peer.name}`);
  pushState(); sendPages('ws', null); sendPages('tasks', null);
}
// What was turned off for it stays off, by the connection's name here. Folders of that Mac aren't here.
function accessIn(t, rep) {
  if (!t.access) return undefined;
  const a = Object.assign({}, t.access), off = [];
  if (a.conns) a.conns = Object.fromEntries(Object.entries(a.conns).flatMap(([id, on]) => (rep.map[id] ? [[rep.map[id], on]] : on === false ? (off.push(id), []) : [])));
  if (a.folders && a.folders.length) { off.push(...a.folders.map((f) => f.path)); a.folders = []; }
  if (off.length) rep.limits.push({ agent: t.name, off });
  return a;
}
// A connection's memo: where that connection is and has none yet, its own; else in the agent's folder, to read.
function memos(man, r, rep, t) {
  const dir = path.join(r.to['agent:' + t.id], `Connections from ${String(r.peer.name).replace(/[/\\:]/g, ' ')}`);
  for (const c of man.conns.filter((x) => x.memo && t.conns.includes(x.id))) {
    const here = rep.map[c.id], mine = here ? memoOf(here) : '';
    if (mine.trim() === c.memo.trim()) continue;
    if (here && !mine.trim()) { conns.setMemo(here, c.memo); continue; }
    const f = path.join(dir, `${c.name.replace(/[/\\:]/g, ' ').replace(/^\.+/, '') || c.id}.md`);
    try { if (KEEP.real(path.dirname(dir)) === KEEP.real(r.to['agent:' + t.id]) && !(fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink())) { fs.mkdirSync(dir, { recursive: true }); fs.rmSync(f, { force: true }); fs.writeFileSync(f, c.memo, { flag: 'wx' }); } } catch (e) { console.error('A memo that came:', e.message); }
  }
}
async function undone(r) {
  for (const to of r.talks || []) fs.rmSync(to + '.moving', { force: true });
  for (const k of Object.keys(r.to || {})) if (k.startsWith('proj:')) { const id = k.slice(5); await projects().inLine(id, () => projects().untake(id)); }
  for (const [id, s] of Object.entries((r.seat || {}).tasks || {})) if (!agentOf(id)) { try { fs.rmdirSync(r.to['agent:' + id]); } catch (e) { /* not made, or something's in it */ } void s; }
}

/* ---------- With the other Pylon ---------- */
const handsNow = () => Object.fromEntries(conns.tasks.filter((t) => t.kind === 'agent' && !t.away && !t.archived && t.hand).map((t) => [t.id, t.hand]));
// Both say they're at work (one was brought back here while the other couldn't be reached): the older one rests.
function settleHands(hands, peer) {
  let n = 0;
  for (const [id, hand] of Object.entries(hands || {})) {
    const t = agentOf(id);
    if (!live(t) || !t.hand || !(Number(hand) > t.hand)) continue;
    if (isBusy(t)) stopTask(id);
    pauseHooks(id); taskRunners.delete(id); n++;
    conns.updateTask(id, { away: { move: '', to: peer.name, home: peer.id || '', hand: Number(hand), sure: true, at: Date.now() }, steps: noteIn(id, `Works on ${peer.name} now`) });
  }
  if (n) { conns.flushTasks(); pushState(); sendPages('tasks', null); }
}
// What a Pylon that may use this one asks (home.js).
async function moveAnswer(peer, a) {
  if (!side) throw new Error('Not ready yet.');
  const op = a && a.op;
  if (op === 'hello') { settleHands(a.hands, peer); return { v: VERSION, hands: handsNow() }; }
  if (op === 'units') return unitsOf(a.name);
  if (op === 'what') return { what: whole(a.what || {}), all: whatsHere(), ...(a.holds && await holding()) };
  return side.answer(peer, a);
}
// Its agents' and projects' own folders, to look for links in (also those of agents that went, and archived ones: what a link in them leads to is still only here)
async function foldersIn(B, l) {
  const out = l.filter((t) => t.kind === 'agent' && t.dir).map((t) => ({ name: t.name, dir: path.join(B.dir, 'Agents', t.dir) }));
  for (const p of projects().items.filter((x) => x.ws === B.id && !x.arriving && !ofPylon(x))) out.push({ name: p.name, dir: projects().dir(p.id), skip: projSkip, kept: await builtKept(p.id) });
  return out;
}
// For a Pylon that's to be removed. holds: the workspaces here with anything in them that goes, by name. lost: what no move takes
// along, for each with any (moving-things.js, lost): the user is asked before. off: archived projects. An archived workspace doesn't go at all.
async function holding() {
  const holds = [], lost = [], jobs = (t) => t.kind !== 'agent' && !t.hidden && !t.improve && !t.there && !t.setup, P = projects();
  for (const w of workspaces.list()) {
    const B = bundle(w.id), l = conns.tasks.filter((t) => wsOfTask(t) === w.id), { anything, links } = await T.look(B, othersIn(B), workspaces.root, await foldersIn(B, l)), { here, aside, held } = unmoved(w.id), put = l.filter(putAway).length;
    if (anything || put || P.gone().some((p) => p.ws === w.id && !ofPylon(p))) holds.push(w.name);
    const what = T.lost(B, { links, comments: B.comments.open().length, tasks: l.filter(jobs).length, agents: put + here, aside, held });
    if (what.length) lost.push({ ws: w.name, what });
  }
  for (const w of workspaces.archived) lost.push({ ws: w.name, what: ['the whole workspace, archived'] });
  return { holds, lost, off: P.gone().filter((p) => !ofPylon(p)).map((p) => ({ id: p.id, name: p.name, ws: workspaces.of(p.ws).name })) };
}
const whatsHere = () => ({ agents: agentsLive().filter((t) => !t.assistant && !t.hidden && !buildsPylon(t)).map((t) => ({ id: t.id, name: t.name, ws: workspaces.of(wsOfTask(t)).name, project: (projectOf(t) || { name: '' }).name, under: (agentOf(t.parent) || { name: '' }).name, away: t.away ? t.away.to : '', going: !!t.away && !t.away.sure, busy: isBusy(t) })),
  projects: projects().live().filter((p) => !ofPylon(p)).map((p) => ({ id: p.id, name: p.name, ws: workspaces.of(p.ws).name })) });
const held = new Map(); // trip → what it holds the connection with
function holdFor(t) { const h = devices.homeOf(t.peer.id); if (h && !held.has(t.id)) { const w = devices.waitsOf(h); w.hold(true); held.set(t.id, w); } }
function letGo(t) { const w = held.get(t.id); if (w) { held.delete(t.id); w.hold(false); } }
// The relay lets one address send 256 MB a minute, and then nothing at all for the rest of it, the link's own word neither
// (relay/server.js, FAIR). Files go by it a little slower than that. Straight from one to the other: as fast as it goes.
const RELAYED = 2e6; // (a third more, sealed: 160 MB a minute, which leaves room for a screen)
let due = 0;
async function paced(peer, n) {
  const h = devices.homeOf(peer.id), l = h && devices.waitsOf(h).link, now = Date.now();
  if (!l || !l.isOpen || l.ways.on) return;
  const at = Math.max(now, due);
  due = at + n / RELAYED * 1000;
  if (at > now) await new Promise((ok) => setTimeout(ok, at - now));
}
async function far(peer, a, secs = 120) {
  if (a.op === 'put' || a.op === 'read') await paced(peer, a.l.reduce((n, x) => n + x.n, 0));
  const h = devices.homeOf(peer.id);
  if (!h) throw new Error(`This Pylon isn’t connected with ${peer.name} any more.`);
  const l = devices.waitsOf(h).link, lost = () => Object.assign(new Error(`${peer.name} doesn’t answer.`), { lost: true });
  if (!l || !l.isOpen) throw lost();
  let timer;
  try { return await Promise.race([l.call('move', a.op === 'hello' ? Object.assign({ hands: handsNow() }, a) : a), new Promise((ok, no) => { timer = setTimeout(() => no(lost()), secs * 1000); })]).then((r) => { if (a.op === 'hello') { settleHands(r.hands, peer); for (const t of conns.tasks) if (t.woke === peer.id) conns.updateTask(t.id, { woke: undefined }); } return r; }); } catch (e) {
    if (/^Unknown: /.test(e.message) && a.op === 'hello') throw new Error(`Pylon on ${peer.name} is too old for this. Update it first.`);
    throw e;
  } finally { clearTimeout(timer); }
}
// One that was brought back without the other's word: said there as soon as it answers.
let telling = null;
function tellWoken() {
  const ids = [...new Set(conns.tasks.map((t) => t.woke).filter(Boolean))];
  if (telling || !ids.length || isQuitting()) return;
  telling = (async () => {
    for (const id of ids) {
      const h = devices.homeOf(id);
      if (!h) continue;
      const w = devices.waitsOf(h); w.hold(true);
      try { for (let i = 0; i < 20 && !w.up() && !isQuitting(); i++) await new Promise((r) => setTimeout(r, 1000)); await far({ id, name: h.name }, { op: 'hello' }, 30); } catch (e) { /* later */ } finally { w.hold(false); }
    }
  })().finally(() => { telling = null; });
}

// Once the projects, agents and devices are there, and before any agent goes on with its work.
function movingStarts() {
  side = new Side(file('moving'), { busy, rest, wake, gather, left, fits, lacks, here, looks, now, placing, places, hold, place, live: begin, lives, undone, roots: (man, out) => rootsOf(man, out), changed: () => pushState() });
  trips = new Trips(side, { far, name: () => devices.name(), closing: isQuitting, changed: () => { pushState(); }, over: (t) => { letGo(t); if (!wants.trip(t)) saidOver(t); } });
  wants = new Wants(file('moving'), { units: wantUnits, start: wantStart, over: wantOver, trip: (id) => trips.get(id), busy: () => trips.open().length > 0, closing: isQuitting, changed: (home) => sendPages('moves', home) });
  side.again();
  for (const t of trips.open()) holdFor(t);
  outside(() => { trips.again(); wants.again(); setInterval(tellWoken, 300000).unref(); setTimeout(tellWoken, 5000).unref(); });
}
function saidOver(t) { toast(t.state === 'done' ? (t.dir === 'to' ? `${list(t.names)} now on ${t.peer.name}.` : `${list(t.names)} back from ${t.peer.name}.`) : `${list(t.names)} stayed where ${t.names.length === 1 ? 'it was' : 'they were'}.`); }

/* ---------- Whole workspaces, for a page ---------- */
// (Nothing asked: the user pressed the button. An agent that presses it gets the card, src/operate.js.)
const atWork = (t) => isBusy(t) || t.status === 'needs' || (t.queue || []).length > 0 || cardsWait(t).length > 0;
const movesAt = (t) => t && !t.assistant && !t.hidden && !buildsPylon(t) && live(t);
// What goes of a workspace, in the parts that belong together.
function unitsOf(name) {
  const w = wsNamed(name);
  if (!w) return null;
  const all = [...projects().live().filter((p) => p.ws === w.id && !ofPylon(p)).map((p) => whole({ projects: [p.id] })), ...agentsLive().filter((t) => movesAt(t) && wsOfTask(t) === w.id).map((t) => whole({ agents: [t.id] }))], out = [];
  for (let u of all) {
    for (let i = 0; i < out.length;) { const o = out[i]; if ([...o.agents, ...o.projects].some((id) => u.agents.includes(id) || u.projects.includes(id))) { u = { agents: [...new Set([...o.agents, ...u.agents])], projects: [...new Set([...o.projects, ...u.projects])] }; out.splice(i, 1); } else i++; }
    out.push(u);
  }
  return out.concat(offUnits(w)).map((u) => { if (u.off) return u; const l = u.agents.map(agentOf); return { agents: u.agents, projects: u.projects, names: l.map((t) => t.name), busy: l.filter(atWork).map((t) => t.name) }; });
}
// Its archived agents and projects, last: a project with those archived on it, and the others with their teams, some twenty at a time.
function offUnits(w) {
  const all = conns.tasks.filter((t) => putAway(t) && wsOfTask(t) === w.id && !atWork(t)), out = [], seen = new Set();
  const say = (agents, projects) => ({ agents: agents.map((t) => t.id), projects, names: agents.length ? [agents.length === 1 ? agents[0].name : `${agents.length} archived agents`] : [], busy: [], off: true });
  const team = (t) => { const l = [t]; for (const x of l) for (const y of all) if (!l.includes(y) && (y.parent === x.id || x.parent === y.id)) l.push(y); return l; };
  for (const p of projects().gone().filter((x) => x.ws === w.id && !ofPylon(x))) {
    const l = [...new Set(all.filter((t) => t.archivedWith === p.id || t.project === p.id).flatMap(team))].filter((t) => !seen.has(t.id));
    for (const t of l) seen.add(t.id);
    out.push(say(l, [p.id]));
  }
  let some = [];
  for (const t of all) { if (seen.has(t.id)) continue; const l = team(t).filter((x) => !seen.has(x.id)); for (const x of l) seen.add(x.id); some.push(...l); if (some.length >= 20) { out.push(say(some, [])); some = []; } }
  return some.length ? out.concat(say(some, [])) : out;
}
const wantUnits = (w) => (w.dir === 'to' ? Promise.resolve(unitsOf(w.name)) : withLink(w.peer, () => far(w.peer, { op: 'units', name: w.name }, 30)));
function wantStart(w, u) {
  return outside(() => { const t = trips.start(w.dir, w.peer, Object.assign({ agents: u.agents, projects: u.projects }, u.things ? { things: u.things } : {}, u.off ? { off: true } : {}, w.keysSeen ? { keysSeen: true } : {})); Object.assign(t, { names: u.names.length ? u.names : u.things ? [`What ${w.name} holds`] : u.projects.map((id) => (projects().get(id) || { name: w.name }).name), ws: [w.name], want: w.name }); trips.save(); holdFor(t); return t; });
}
function wantOver(w) { if (w.err !== 'Stopped.') toast(w.state === 'done' ? (w.dir === 'to' ? `${w.name} is on ${w.peer.name} now.` : `${w.name} is back from ${w.peer.name}.`) : `${w.name}: not all of it moved.`); }
function movable() {
  return workspaces.list().map((w) => {
    const l = agentsLive().filter((t) => movesAt(t) && wsOfTask(t) === w.id), ps = projects().live().filter((p) => p.ws === w.id), mine = ps.some(ofPylon);
    const tied = l.filter((t) => ((t.access || {}).folders || []).some((f) => f && typeof f.path === 'string' && f.on !== false && !KEEP.within(f.path, workspaces.root)));
    return { ws: w.id, name: w.name, ais: [...new Set(l.map((t) => t.agent || 'claude'))], agents: l.map((t) => t.name), projects: ps.filter((p) => !ofPylon(p)).map((p) => p.name), archived: conns.tasks.filter((t) => putAway(t) && wsOfTask(t) === w.id).length, busy: l.filter(atWork).map((t) => t.name),
      stays: mine ? 'Changes this Pylon itself' : tied.length ? `${list(tied.map((t) => t.name))} ${tied.length === 1 ? 'uses' : 'use'} folders on ${require('./where').HERE}` : '' };
  });
}
// opts.keysSeen: the user said that files saved earlier that may hold keys may go along.
function moveWs(home, ids, dir, opts) {
  const h = devices.homeOf(home), peer = h && { id: h.id, name: h.name };
  if (!wants || !peer) throw new Error('This Pylon isn’t connected with that one.');
  if (!['to', 'back'].includes(dir)) throw new Error('to or back');
  const all = workspaces.list(), l = (ids || []).map((id) => all.find((w) => w.id === id));
  // By name, also one that's only there: it's made here as its things come.
  if (dir === 'back') for (const n of (opts && opts.names) || []) l.push(all.find((w) => w.name.toLowerCase() === String(n).toLowerCase()) || { id: '', name: String(n) });
  if (!l.length || l.includes(undefined)) throw new Error('That workspace isn’t here.');
  for (const w of l) wants.add(home, peer, w.id, w.name, dir, !!(opts && opts.keysSeen));
  return moves(home);
}
const moves = (home) => (wants ? wants.say(home) : []).map((w) => { const t = w.trip && trips.get(w.trip); return Object.assign(w, { trip: undefined, stays: T.missed(w.stays), step: t ? lineOf(t) : '' }); });
function stopMoves(home, names) { const on = wants.of(home).map((w) => w.trip).filter(Boolean); wants.stop(home, names); for (const id of on) if (wants.l.some((w) => w.trip === id && w.state !== 'on')) trips.stop(id); return moves(home); }
// How many agents are there now: asked there, else what's known here. Only for showing: nothing is removed by it (onlyThere).
async function there(home) {
  const h = devices.homeOf(home);
  if (!h) return 0;
  try { return (await far({ id: h.id, name: h.name }, { op: 'what', what: {} }, 8)).all.agents.filter((t) => !t.away).length; } catch (e) { return agentsLive().filter((t) => t.away && t.away.home === home && t.away.sure).length; }
}

// What would go with that Pylon: its agents, and the projects that aren't here too. back: the workspaces there with anything in
// them, by name. lost: what no move takes along, [{ ws, what: [in words] }]. Only its own answer counts: without one it throws.
async function onlyThere(home) {
  const h = devices.homeOf(home), peer = h && { id: h.id, name: h.name };
  if (!h) throw new Error('This Pylon isn’t connected with that one.');
  const { all, holds, lost, off } = await withLink(peer, () => far(peer, { op: 'what', what: {}, holds: true }, 120)), here = new Set(projects().live().map((p) => p.id)), at = all.agents.filter((t) => !t.away);
  if (!Array.isArray(holds) || !Array.isArray(lost) || !Array.isArray(off)) throw new Error('It didn’t say what it has.');
  // (an archived project stays there as well, so it's lost only when it isn't here)
  const kept = new Set(projects().items.filter((p) => !p.arriving).map((p) => p.id));
  for (const p of off.filter((x) => !kept.has(x.id))) { let w = lost.find((x) => x.ws === p.ws); if (!w) lost.push(w = { ws: p.ws, what: [] }); w.what.push(`${p.name}, an archived project`); }
  return { agents: at.length, projects: all.projects.filter((p) => !here.has(p.id)).length, back: [...new Set([...at, ...all.projects].map((x) => x.ws).concat(holds))], lost };
}

// What a page asks with (devices-main.js); it hears 'moves', with the other Pylon's id, when something moved on.
function movePage(cmd, arg) {
  const a = arg || {};
  switch (cmd) {
    case 'move-able': return movable();
    case 'moves': return moves(String(arg || ''));
    case 'move-there': return there(String(arg || ''));
    case 'move-left': return onlyThere(String(arg || ''));
    case 'move-forget': return trips && trips.forget(String(arg || ''));
    case 'move-ws': return moveWs(String(a.home), a.ws, a.dir, { keysSeen: !!a.keysSeen, names: a.names });
    case 'move-stop': return stopMoves(String(a.home), a.names);
    default: return null;
  }
}

/* ---------- pyl move ---------- */
const SIZE = (n) => (n ? F.size(n) : 'nothing');
const STEP = { begin: 'starting', asking: 'asking the other Pylon', looking: 'looking at what goes', sending: 'sending', placing: 'putting it in place', telling: 'finishing', stopping: 'stopping', done: 'done', off: 'stopped' };
function lineOf(t) {
  const at = t.step === 'sending' && t.total ? `sending, ${F.size(Math.max(0, t.total - (t.toGo || 0)))} of ${F.size(t.total)}` : STEP[t.step] || t.step;
  return `${list(t.names)} ${t.dir === 'to' ? 'to' : 'back from'} ${t.peer.name}: ${t.state === 'on' && t.off ? `waits for ${t.peer.name} to answer (${at})` : at}${t.err ? `. ${t.err}` : ''}`;
}
function reportOf(t) {
  const r = t.report || {}, there = t.dir === 'to' ? 'there' : 'here', out = [];
  if (t.state === 'on') return lineOf(t);
  if (t.state === 'off') return t.given ? `Given up: ${list(t.names)} ${t.names.length === 1 ? 'goes' : 'go'} on here.` : `${t.err ? t.err + '\n' : ''}Nothing moved: ${list(t.names)} ${t.names.length === 1 ? 'goes' : 'go'} on where ${t.names.length === 1 ? 'it was' : 'they were'}.`;
  const one = t.names.length === 1 && !/^\d+ archived/.test(t.names[0]), rests = t.what.off || (t.what.things || []).length, does = rests ? (one ? 'is' : 'are') : one ? 'works' : 'work';
  out.push(`${t.late ? 'It was there already when it was stopped. ' : ''}${list(t.names)} ${does} ${t.dir === 'to' ? `on ${t.peer.name}` : 'here'} now.`);
  if ((r.hooks || []).length) out.push(`Hooks paused until the user turns them on ${there}: ${r.hooks.map((h) => `“${String(h.name).slice(0, 60)}” (${h.agent})${h.lost ? ', and what it listens to isn’t there' : ''}`).join(', ')}.`);
  if ((r.missing || []).length) out.push(`Not connected ${there}, no sign-in or key went along: ${r.missing.map((c) => `${c.name} (${{ web: 'website', api: 'API', ssh: 'server' }[c.kind] || c.kind}${c.host ? `, ${c.host}` : ''})`).join(', ')}.`);
  for (const a of r.ai || []) out.push(`${{ claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' }[a.agent] || a.agent} ${a.found ? 'isn’t signed in' : 'isn’t installed'} ${there}.`);
  if ((r.again || []).length) out.push(`The AI’s own record of the conversation couldn’t go along, so it begins again from what was said: ${list(r.again)}.`);
  if ((r.beside || []).length) out.push(`Changed in both places, so both are kept: ${list(r.beside.map((x) => x.to))}.`);
  if ((r.both || []).length) out.push(`Both histories were brought together: ${list(r.both)}.`);
  for (const x of r.renamed || []) out.push(`${x.from} is called ${x.to} ${there}: that name was taken.`);
  for (const x of r.limits || []) out.push(`Turned off for ${x.agent} before, and not ${there}: ${list(x.off)}.`);
  if ((r.stays || []).length) out.push(`Stays ${t.dir === 'to' ? 'here' : `on ${t.peer.name}`}:\n${r.stays.map((x) => `- ${x}`).join('\n')}`);
  const l = leftWords(r.left || []);
  if (l) out.push(l);
  return out.join('\n');
}
function leftWords(l) {
  const by = {};
  for (const x of l) (by[x.why] = by[x.why] || []).push(x);
  return Object.entries(by).map(([why, x]) => `Left out, ${WHY[why] || why}: ${list(x.map((y) => `${y.in}/${y.p}${y.b ? ` (${F.size(y.b)})` : ''}`))}.`).join('\n');
}
const USAGE = `pyl move "<Pylon>"                        what’s there, and what could come back
pyl move look <names>…                   how much it is, and what stays behind
pyl move to "<Pylon>" <names>…           agents and projects, by name
pyl move back "<Pylon>" <names>…`;
function peerOf(name) {
  const l = devices.data.homes, k = String(name || '').toLowerCase(), h = l.find((x) => x.id === name || x.name.toLowerCase() === k) || l.find((x) => k && x.name.toLowerCase().includes(k));
  if (h) return { id: h.id, name: h.name };
  throw Object.assign(new Error(l.length ? `No Pylon called “${name}”. There’s ${quoted(l.map((x) => x.name))}.` : 'This Pylon isn’t connected with another one. Connect it first: + › Connect a device.'), { code: 3 });
}
// Names → { agents, projects }. may(x): those who asks sees.
function pick(all, names, may) {
  const out = { agents: [], projects: [] };
  for (const n of names) {
    const k = n.toLowerCase(), a = all.agents.filter((x) => may(x) && (x.id === n || x.name.toLowerCase() === k)), p = all.projects.filter((x) => may(x) && (x.id === n || x.name.toLowerCase() === k));
    if (!a.length && !p.length) throw Object.assign(new Error(`There’s no agent or project called “${n}”${all.agents.some(may) || all.projects.some(may) ? `. There’s ${list(all.agents.filter(may).map((x) => x.name).concat(all.projects.filter(may).map((x) => x.name + ' (project)')))}` : ''}.`), { code: 64 });
    out.agents.push(...a.map((x) => x.id)); out.projects.push(...p.map((x) => x.id));
  }
  return out;
}
// An agent moves what's in its own workspace; Assistant, where it may be.
function mayOf(ctx) { const t = ctx.task && conns.task(ctx.task); if (!t || seesEvery(t)) return () => true; const ws = workspaces.of(wsFor(ctx)).name; return (x) => x.ws === ws; }
async function withLink(peer, fn) {
  const w = devices.waitsOf(devices.homeOf(peer.id));
  w.hold(true);
  try { for (let i = 0; i < 100 && !w.up(); i++) await new Promise((r) => setTimeout(r, 200)); return await fn(); } finally { w.hold(false); }
}
async function measure(what) {
  const parts = {}, ps = what.projects.map((id) => projects().get(id)), ts = what.agents.map(agentOf);
  for (const p of ps) parts['proj:' + p.id] = await F.list(projects().dir(p.id), { quick: true, skip: projSkip, kept: await builtKept(p.id) });
  for (const t of ts) {
    parts['agent:' + t.id] = await F.list(pylon.taskDir(t.id), { quick: true, skip: (rel) => NOTED.test(rel) });
    for (const x of await talks(t)) if (!x.folder) parts['agent:' + t.id].files['talk ' + x.s] = { s: fs.statSync(x.p).size };
  }
  return { rows: ps.concat(ts).map((x) => { const f = (parts['proj:' + x.id] || parts['agent:' + x.id]).files; return `${x.name}${x.kind === 'agent' ? '' : ' (project)'}: ${SIZE(F.bytes(f))}, ${Object.keys(f).length} files`; }), bytes: Object.values(parts).reduce((n, p) => n + F.bytes(p.files), 0), left: leftOf(parts, ts, ps) };
}
const over = (t, ms) => new Promise((ok) => { const end = Date.now() + ms, look = () => (t.state !== 'on' || Date.now() > end || isQuitting() ? ok(t) : setTimeout(look, 300)); look(); });
async function movingCmd(argv, ctx, who) {
  if (!trips) return { out: 'Pylon is still starting. Try again in a moment.', code: 1 };
  const flags = new Set(argv.filter((a) => /^--/.test(a))), l = argv.filter((a) => !/^--/.test(a)), verb = l[0] || '', may = mayOf(ctx), asker = ctx.task ? conns.task(ctx.task) : null;
  const odd = [...flags].find((f) => !['--keys-seen', '--no-wait', '--now'].includes(f));
  if (odd) return { out: `Not known: ${odd}\n\n${USAGE}`, code: 64 };
  const sees = (t) => !asker || seesEvery(asker) || (t.ws || []).every((w) => may({ ws: w }));
  const mine = trips.l.filter(sees);
  const ask = (title, detail, yes) => (asker ? approve({ kind: 'agent', who, task: asker.id, title, detail, yes, no: 'Not now' }) : Promise.resolve(true));
  try {
    if (asker && asker.turnOf) return { out: 'Only for the user of this Pylon.', code: 77 };
    if (verb === 'status') { const s = mine.slice(-5).reverse(); return { out: s.length ? s.map((t) => `${t.id} · ${lineOf(t.state === 'on' ? t : Object.assign({}, t, { err: '' }))}${t.state === 'on' ? '' : '\n' + reportOf(t)}`).join('\n\n') : 'Nothing was moved yet.', code: 0 }; }
    if (verb === 'stop') {
      const t = l[1] ? mine.find((x) => x.id === l[1]) : mine.filter((x) => x.state === 'on').pop();
      if (!t || t.state !== 'on') return { out: 'Nothing is being moved.', code: 1 };
      for (const w of wants.open()) if (w.trip === t.id) wants.stop(w.home, [w.name]);
      trips.stop(t.id); await over(t, 60000);
      return { out: reportOf(t), code: 0 };
    }
    if (verb === 'wake') {
      const all = conns.tasks.filter((t) => t.kind === 'agent' && t.away && may({ ws: workspaces.of(wsOfTask(t)).name })), ids = l.slice(1).map((n) => all.find((t) => t.id === n || t.name.toLowerCase() === n.toLowerCase()) || n), bad = ids.find((x) => typeof x === 'string');
      if (!ids.length || bad) return { out: bad ? `No agent called “${bad}” works elsewhere.` : 'pyl move wake "<agent>"', code: 64 };
      const to = ids[0].away.to;
      if (!await ask(`Have ${list(ids.map((t) => t.name))} work here again?`, `Without what was done on ${to} since. That stays on ${to}, and ${ids.length === 1 ? 'the one' : 'those'} there will rest once it answers.`, 'Work here')) return { out: 'The user said no.', code: 2 };
      for (const t of ids) {
        const a = t.away;
        if (!a) continue;
        const r = a.move && side.get(a.move);
        if (r && ['scanning', 'ready'].includes(r.state)) { trips.giveUp(r.id); side.keep(r.id); }
        conns.updateTask(t.id, { away: undefined, hand: (a.hand || 0) + 1, woke: a.home || undefined, steps: noteIn(t.id, `Works here again, without what was done on ${a.to}`) });
      }
      conns.flushTasks(); pushState(); sendPages('tasks', null); tellWoken();
      return { out: `${list(ids.map((t) => t.name))} ${ids.length === 1 ? 'works' : 'work'} here again. Paused hooks stay paused.`, code: 0 };
    }
    if (verb === 'look') {
      const what = whole(pick(whatsHere(), l.slice(1), may));
      if (!what.agents.length && !what.projects.length) return { out: USAGE, code: 64 };
      const why = busy(what), m = await measure(what);
      return { out: [m.rows.join('\n'), `Together ${SIZE(m.bytes)}: about ${forHow(m.bytes)}.`, leftWords(m.left), why && `Not now: ${why}`].filter(Boolean).join('\n'), code: 0 };
    }
    if (verb === 'to' || verb === 'back') {
      if (l.length < 3) return { out: USAGE, code: 64 };
      const peer = peerOf(l[1]), to = verb === 'to';
      const got = to ? null : await withLink(peer, async () => { const all = (await far(peer, { op: 'what', what: {} }, 30)).all; return { all, what: (await far(peer, { op: 'what', what: pick(all, l.slice(2), may) }, 30)).what }; });
      const all = to ? whatsHere() : got.all, what = Object.assign(to ? whole(pick(all, l.slice(2), may)) : got.what, flags.has('--keys-seen') ? { keysSeen: true } : {});
      const rows = all.agents.filter((x) => what.agents.includes(x.id)).concat(all.projects.filter((x) => what.projects.includes(x.id)));
      if (!rows.every(may)) return { out: 'Some of that is in another workspace.', code: 77 };
      const on = trips.l.find((t) => t.state === 'on' && [...t.what.agents, ...t.what.projects].some((id) => what.agents.includes(id) || what.projects.includes(id)));
      const why = on ? `On its way already: ${lineOf(on)}.` : to ? busy(what) : '';
      if (why) return { out: why, code: 1 };
      const names = rows.map((x) => x.name), m = to ? await measure(what) : null, here = devices.name();
      const keys = flags.has('--keys-seen') ? '\nFiles saved earlier that may hold keys or passwords go along.' : '';
      if (!await ask(to ? `Move ${list(names)} to ${peer.name}?` : `Bring ${list(names)} back from ${peer.name}?`, `${to ? `${SIZE(m.bytes)}, with the conversations as they are and the memory of the workspace. ` : ''}From then on ${names.length === 1 ? 'it works' : 'they work'} ${to ? `there and ${names.length === 1 ? 'rests' : 'rest'} here` : `on ${here} and ${names.length === 1 ? 'rests' : 'rest'} there`}. Hooks are paused until you turn them on. Sign-ins and keys stay where they are.${keys}`, to ? 'Move' : 'Bring back')) return { out: 'The user said no.', code: 2 };
      const t = outside(() => { const x = trips.start(verb, peer, what); Object.assign(x, { names, ws: [...new Set(rows.map((y) => y.ws))] }); trips.save(); holdFor(x); return x; });
      if (!flags.has('--no-wait')) await over(t, 600000);
      return { out: t.state === 'on' ? `${lineOf(t)}. It goes on by itself; pyl move status says how it is.` : reportOf(t), code: t.state === 'off' ? 1 : 0 };
    }
    if (l.length > 1) return { out: USAGE, code: 64 };
    if (verb) {
      const peer = peerOf(verb), x = (await withLink(peer, () => far(peer, { op: 'what', what: {} }, 30))).all, a = x.agents.filter(may), p = x.projects.filter(may);
      return { out: [`On ${peer.name}:`, ...a.map((t) => `- ${t.name}, agent in ${t.ws}${t.project ? `, on ${t.project}` : ''}${t.away ? (t.going ? `: on its way to ${t.away}` : `: works on ${t.away} now`) : t.busy ? ': at work' : ''}`), ...p.map((y) => `- ${y.name}, project in ${y.ws}`), a.length + p.length ? '' : 'Nothing yet.'].filter(Boolean).join('\n'), code: 0 };
    }
    const homes = devices.data.homes, away = agentsLive().filter((t) => t.away && may({ ws: workspaces.of(wsOfTask(t)).name }));
    return { out: [homes.length ? `Pylons this one is connected with: ${quoted(homes.map((h) => h.name))}.` : 'This Pylon isn’t connected with another one yet: + › Connect a device.', ...away.map((t) => `- ${awayWords(t)}`), ...mine.filter((t) => t.state === 'on').map(lineOf), '', USAGE].join('\n'), code: 0 };
  } catch (e) { return { out: e.message, code: typeof e.code === 'number' ? e.code : 1 }; }
}
// (At 2 MB a second, as by the relay (far); the other Pylon may be slower.)
const forHow = (n) => { const m = Math.ceil(n / RELAYED / 60); return m <= 1 ? 'a minute' : m < 90 ? `${m} minutes` : `${Math.round(m / 60)} hours`; };

module.exports = { take, movingStarts, movingCmd, moveAnswer, movePage };
