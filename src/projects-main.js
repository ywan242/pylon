'use strict';
const { Projects } = require('./projects');
const { app, Menu, dialog } = require('electron');
const { Files } = require('./files');
const ORDER = require('./order');
const { loginEnv, cleanEnv } = require('./claude');
const { Products } = require('./products');
const os = require('os');
const path = require('path');
const fs = require('fs');
const KEEP = require('./keep');
const SCR = require('./screens');
const ACC = require('./access');
const { inWs } = require('./connections');
const DISKS = require('./disks');
const PH = require('./phone');
// Handed in (main.js, give):
//   ai-main: aiPaused
//   agents-main: agentsLive agentTeam agentMove renameTask
//   asks-main: approve openNow outside staysOver
//   farsign-main: farAi
//   ground: sendPages taskName wsOfTask wsNow pushState isTask param
//   guests-main: visitTasks forWhom shareView waitsFor
//   improve-main: pylonPlaces
//   instructions-main: writeStarts
//   layout-main: pageBounds
//   main: workspaces devices pylon apps conns visits guests improve
//   messages-main: replyTask saveNow
//   phone-main: phoneTask
//   run-main: isBusy taskRunners runTask
//   sites-main: look
//   tabs-main: openPage keysHere openTask srcOf showSource
//   things-main: filesLook filesThink
//   workspaces-main: closedFor sourcesShut ofPylon switchWs buildsPylon accessOf onPylon pylonProject
let filesLook, filesThink, workspaces, sendPages, devices, pylon, agentsLive, closedFor, sourcesShut, pylonPlaces, openPage,
  keysHere, apps, replyTask, conns, taskName, wsOfTask, ofPylon, visits, visitTasks, openTask, wsNow, switchWs, pushState,
  agentTeam, isBusy, agentMove, buildsPylon, look, pageBounds, accessOf, approve, onPylon, renameTask, writeStarts,
  pylonProject, taskRunners, guests, srcOf, isTask, param, showSource, forWhom, runTask, shareView, improve, openNow, waitsFor,
  phoneTask, aiPaused, outside, staysOver, farAi, saveNow;
function take(o) {
  ({ filesLook = filesLook, filesThink = filesThink, workspaces = workspaces, sendPages = sendPages, devices = devices,
    pylon = pylon, agentsLive = agentsLive, closedFor = closedFor, sourcesShut = sourcesShut, pylonPlaces = pylonPlaces,
    openPage = openPage, keysHere = keysHere, apps = apps, replyTask = replyTask, conns = conns, taskName = taskName,
    wsOfTask = wsOfTask, ofPylon = ofPylon, visits = visits, visitTasks = visitTasks, openTask = openTask, wsNow = wsNow,
    switchWs = switchWs, pushState = pushState, agentTeam = agentTeam, isBusy = isBusy, agentMove = agentMove,
    buildsPylon = buildsPylon, look = look, pageBounds = pageBounds, accessOf = accessOf, approve = approve, onPylon = onPylon,
    renameTask = renameTask, writeStarts = writeStarts, pylonProject = pylonProject, taskRunners = taskRunners, guests = guests,
    srcOf = srcOf, isTask = isTask, param = param, showSource = showSource, forWhom = forWhom, runTask = runTask,
    shareView = shareView, improve = improve, openNow = openNow, waitsFor = waitsFor, phoneTask = phoneTask, aiPaused = aiPaused, farAi = farAi,
    outside = outside, staysOver = staysOver, saveNow = saveNow } = o);
}

// Projects (src/projects.js, docs/PROJECTS.md): a place with Resources, Code and its versions, and the agents
// on it. An agent's own project is t.project; one under another agent is on that one's.
let PROJECTS = null, GIT_ENV = null;
const projects = () => PROJECTS || (PROJECTS = new Projects({
  data: app.getPath('userData'), Files, look: filesLook, think: filesThink, wsDir: (ws) => workspaces.dir(ws),
  // Asked once in ten minutes, not for each git call: it starts a login shell, half a second each time.
  env: () => {
    if (!GIT_ENV || Date.now() - GIT_ENV.at > 600000) { const mine = GIT_ENV = { at: Date.now(), p: loginEnv().then(cleanEnv) }; mine.p.catch(() => { if (GIT_ENV === mine) GIT_ENV = null; }); }
    return GIT_ENV.p;
  },
  changed: (id) => { sendPages('project', id); if (devices) devices.phones.project(id); },
  // Closed to Pylon's own git and copies in a project; shut: to the agent that asked for a copy, instead of every workspace.
  closed: closedAll,
}));
// What the projects make, and opening it. A program runs with what an agent on that project may do.
let PRODUCTS = null;
const productsNow = () => PRODUCTS;
const products = () => PRODUCTS || (PRODUCTS = new Products({
  projects, env: async () => cleanEnv(await loginEnv()),
  rules: (id) => {
    const p = projects().get(id), home = os.homedir(), base = path.join(workspaces.dir(p.ws), 'Projects'), own = projects().dir(id);
    let there = [];
    try { there = fs.readdirSync(base).map((n) => path.join(base, n)); } catch (e) { /* none */ }
    const closed = [app.getPath('userData'), pylon.sshDir].concat(workspaces.folders().filter((d) => d !== workspaces.dir(p.ws)), there.filter((d) => d !== own)).map(KEEP.real);
    // What's off for an agent on the project (Access): it wrote the program, and reads what it prints.
    const acc = agentsLive().filter((t) => t.access && (projectOf(t) || {}).id === id).map(closedFor);
    return { closed: closed.concat(acc.flatMap((c) => c.shut)), noWrite: [path.join(home, '.ssh'), path.join(home, 'Library', 'Keychains')].concat(sourcesShut(), pylonPlaces().filter((d) => d !== own), acc.flatMap((c) => c.readOnly)).map(KEEP.real) };
  },
  // The tab it was opened in counts wherever it went meanwhile (a sign-in on another site); an agent's try, while its page is open.
  shown: (it) => [...(it.tries || [])].some((w) => !w.isDestroyed()) || SCR.all().some((S) => S.tabs && S.tabs.all().some((t) => { if (it.tab === t.id) return true; try { const u = new URL(t.wc.getURL() || t.wanted); return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && Number(u.port) === it.port; } catch (e) { return false; } })),
  changed: (id) => { sendPages('project', id); if (devices) devices.phones.project(id); },
}));
// Who mends one that doesn't start: who made it, or the first on the project.
const fixerOf = (p, v) => { const l = onProject(p); return l.find((t) => t.id === v.by) || l.filter((t) => !t.parent)[0] || l[0] || null; };
async function productOpen(id, vid) {
  const r = await products().open(id, vid);
  if (!r.url) return true;
  const was = tabs.all().find((t) => (t.wc.getURL() || t.wanted) === r.url), t = openPage(r.url, { src: `project:${id}` }), l = products().live.get(vid);
  if (l && t) l.tab = t.id;
  if (was && r.fresh) { t.wc.reload(); keysHere(t); }
  return true;
}
// One on the list, opened by an agent where nobody looks, and used: pyl products play.
const playedAt = new Map(); // task:version → when it opened it
async function productPlay(p, name, version, steps, o, ctx) {
  const M = products(), { x, v: one } = M.which(p.id, name, version), v = one || x.versions.find((y) => y.id === x.main), title = [x.name, v.name].filter(Boolean).join(', ');
  if (v.kind === 'url') return { out: `${title} is online: look at it with pyl browse ${v.url}.`, code: 1 };
  if (v.kind === 'run' && !v.web) return { out: `${title} has a window of its own, or none: it can’t be used from here.`, code: 1 };
  const seen = M.seen.get(v.id), key = `${ctx.task}:${v.id}`; // (the user hasn't seen it by this)
  let r;
  try { r = await M.open(p.id, v.id); } catch (e) { return { out: `${title} didn’t start: ${e.message}${e.log ? `\n${e.log}` : ''}`, code: 1 }; } finally { if (seen === undefined) M.seen.delete(v.id); else M.seen.set(v.id, seen); }
  if (!r.url) return { out: `${title} is starting for someone else. Try again in a moment.`, code: 1 };
  const l = M.live.get(v.id), fresh = o.fresh || v.at > (playedAt.get(key) || 0) || (v.kind === 'run' && r.fresh);
  playedAt.set(key, Date.now());
  return apps.playPage(p.ws, `product-${v.id}`, r.url, steps, { title, fresh, width: o.width, height: o.height, page: (w) => { if (l) (l.tries = l.tries || new Set()).add(w); } }, ctx);
}
function productFix(id, vid) {
  const it = products().find(vid), f = it && products().failed.get(vid), t = it && it.p.id === id && f && fixerOf(it.p, it.v);
  if (!t) return '';
  const name = it.v.name && it.x.versions.length > 1 ? `“${it.v.name}” of ${it.x.name}` : `“${it.x.name}”`;
  replyTask(t, `${name} didn’t start from the project’s page. Please fix it, and put it on the page again (pyl products add).\n\n${f.why}${f.log ? `\n\n\`\`\`\n${f.log.replace(/`{3,}/g, "'''")}\n\`\`\`` : ''}`);
  f.asked = true;
  sendPages('project', id);
  return t.name;
}
function closedAll(shut) { return [app.getPath('userData'), pylon.sshDir, path.join(os.homedir(), '.ssh'), path.join(os.homedir(), 'Library', 'Keychains')].concat(shut || workspaces.folders()); }
// Read once as Pylon opens, so an agent's first turn is told what others changed.
const versionsRead = () => { projects().look(); for (const p of projects().live()) for (const [id] of Object.entries(projects().copies(p.id))) { const t = conns.task(id); if (t && t.interrupted && t.status === 'stopped') projects().hold(p.id, id, `${taskName(t)} was stopped before it was done. Its next turn goes on with them.`).catch((e) => console.error('A copy of', p.name, e.message)); } for (const p of projects().live()) projects().versions(p.id).catch((e) => console.error('Versions of', p.name, e.message)); };
function projectOf(t) {
  const seen = new Set();
  while (t && t.parent && !seen.has(t.id)) { seen.add(t.id); const up = conns.task(t.parent); if (!up) break; t = up; }
  const p = t && t.project && projects().get(t.project);
  return p && !p.archived && p.ws === wsOfTask(t) ? p : null;
}
// The project whose Code it works in: Pylon has none, its agents have copies of the source (src/improve.js).
const codeOf = (t) => { const p = projectOf(t); return ofPylon(p) ? null : p; };
const onProject = (p) => agentsLive().filter((t) => projectOf(t) === p);
// All in its workspace's Projects but the one it's on, archived ones too: closed to it, as another workspace
// is. What's there, not only what's listed: one renamed in the Finder stays closed.
function projectsShut(t) {
  const ws = wsOfTask(t), mine = projectOf(t), own = mine && projects().dir(mine.id), base = path.join(workspaces.dir(ws), 'Projects');
  let there = [];
  try { there = fs.readdirSync(base).filter((n) => n !== '.DS_Store').map((n) => path.join(base, n)); } catch (e) { /* none yet */ }
  return [...new Set(projects().items.filter((x) => x.ws === ws).map((x) => projects().dir(x.id)).concat(there))].filter((d) => d !== own).sort();
}
// Whose work a conversation is: an agent's own, or for a task the agent's that started it.
function workOf(t) { const seen = new Set(); while (t && t.kind !== 'agent' && t.from && !seen.has(t.id)) { seen.add(t.id); const up = conns.task(t.from.id); if (!up) break; t = up; } return t; }
// Whether one may read another's conversation, as far as projects go: a project's is for those on it.
const sameProject = (me, t) => { const p = projectOf(workOf(t)); return !p || projectOf(workOf(me)) === p; };
function openProject(id) {
  // One of someone else's has no page here: its first agent's conversation.
  const V = visits && visits.get(String(id)), first = V && !V.over && visitTasks(V).filter((t) => !t.archived).sort((a, b) => a.created - b.created)[0];
  if (V) { if (first) openTask(first.id); return !!first; }
  const p = projects().get(String(id));
  if (!p || p.archived) return false;
  if (p.ws !== wsNow()) switchWs(p.ws);
  openPage(`browser://project/?id=${p.id}`);
  sendPages('project', p.id); // one open already looks again
  return true;
}
function projectNew(ws, name) {
  const w = workspaces.get(String(ws || '')) || workspaces.of(wsNow()), p = projects().add(w.id, name);
  pushState();
  return p;
}
// An agent put on a project, or (none) off the one it's on. Not while it works: what it may read changes.
function agentProject(id, pid) {
  const t = conns.task(String(id)), p = pid ? projects().get(String(pid)) : null;
  if (!t || t.kind !== 'agent' || t.assistant || (pid && (!p || p.archived))) return false;
  if (projectOf(t) === p && !t.parent) return true;
  const busy = [t].concat(agentTeam(t.id)).find((x) => !x.archived && isBusy(x));
  if (busy) throw new Error(`${busy.name} is working. Move it once it’s done.`);
  if (p && p.ws !== wsOfTask(t)) agentMove(t.id, p.ws);
  conns.updateTask(t.id, { project: p ? p.id : '', parent: '', moveTo: null, filesAt: 0 }); // (filesAt: it's told all that's there now)
  pushState();
  return true;
}
// The team's file (src/team.js): who leads whom, and which project, moved there. One at work (itself, often: it edits
// the file in its own turn) moves once its turn is over, when its project changes with it: moveTo { lead, project }.
const projectLead = (p) => agentsLive().filter((t) => !t.parent && t.project === p.id).sort((a, b) => a.created - b.created)[0] || null;
const moveBusy = (t) => [t].concat(agentTeam(t.id)).find((x) => !x.archived && isBusy(x)) || null;
const teamOf = (ws) => agentsLive().filter((t) => !t.assistant && wsOfTask(t) === ws);
// Access: what an agent may use, as its page and pyl access show it. Agents: those it writes to by itself, and those added.
const accessAgents = (t) => agentsLive().filter((x) => x !== t && (ACC.said(t.access, 'agents', x.id) !== undefined || pylon.near(Object.assign({}, t, { access: null }), x)));
const accessConns = (t) => conns.list().filter((c) => c.kind !== 'app' && (ACC.said(t.access, 'conns', c.id) !== undefined || t.assistant || buildsPylon(t) || inWs(c, wsOfTask(t))));
function accessView(id) {
  const t = conns.task(id);
  if (!t || t.kind !== 'agent') return null;
  const a = t.access || {}, on = (what, x) => ACC.said(a, what, x) !== false, tight = closedFor(t).tight, home = os.homedir();
  return { id: t.id, name: t.name, busy: isBusy(t), mac: Object.assign({ on: true, can: 'edit' }, a.mac),
    conns: accessConns(t).sort((x, y) => x.name.localeCompare(y.name)).map((c) => Object.assign({ id: c.id, name: c.name, kind: c.kind, on: on('conns', c.id) }, look(c))),
    folders: (a.folders || []).map((f) => ({ path: f.path, name: path.basename(f.path), where: f.path.replace(home, '~'), on: f.on !== false, can: f.can || 'edit', gone: !fs.existsSync(f.path), tight: tight.includes(KEEP.real(f.path)) })),
    agents: accessAgents(t).map((x) => ({ id: x.id, name: x.name, on: on('agents', x.id) })) };
}
function accessSet(id, what, key, to) {
  const t = conns.task(id);
  if (what === 'folder' && path.isAbsolute(key) && !((t && t.access && t.access.folders) || []).some((f) => f.path === key)) {
    key = KEEP.real(key);
    if (KEEP.within(KEEP.real(os.homedir()), key)) { what = 'mac'; key = ''; } // the home folder, or one it's in: This Mac, which leaves the programs' folders
  }
  if (!t || t.kind !== 'agent' || !['conns', 'agents', 'folder', 'mac'].includes(what)) return false;
  if (what === 'conns' ? !conns.get(key) : what === 'agents' ? !conns.task(key) || key === id : what === 'folder' ? !path.isAbsolute(key) : false) return false;
  if ((what === 'folder' || what === 'mac') && to !== null) { const x = to || {}; to = {}; if (typeof x.on === 'boolean') to.on = x.on; if (['edit', 'view'].includes(x.can)) to.can = x.can; }
  // On again, and there by itself: nothing to keep.
  if (to === true && ((what === 'conns' && (t.assistant || buildsPylon(t) || inWs(conns.get(key), wsOfTask(t)))) || (what === 'agents' && pylon.near(Object.assign({}, t, { access: null }), conns.task(key))))) to = null;
  conns.updateTask(id, { access: ACC.change(t.access, what, key, to) });
  sendPages('access', id); pushState();
  return true;
}
// Its menus: a folder's (Can edit, Can view), and what can be added.
async function accessMenu(tab, a) {
  const t = conns.task(String(a.id || ''));
  if (!t || t.kind !== 'agent') return false;
  const z = tab.wc.getZoomFactor() || 1, b = pageBounds(tab), r = a.rect || {}, set = (what, key, to) => () => accessSet(t.id, what, key, to);
  const show = (items) => { Menu.buildFromTemplate(items).popup({ window: win, x: Math.round(b.x + (Number(r.x) || 0) * z), y: Math.round(b.y + ((Number(r.y) || 0) + (Number(r.height) || 0) + 4) * z) }); return true; };
  if (a.menu === 'can') {
    const key = String(a.key || ''), f = key ? ((t.access || {}).folders || []).find((x) => x.path === key) : (t.access || {}).mac || {};
    if (!f) return false;
    const can = f.can || 'edit', what = key ? 'folder' : 'mac';
    return show([['edit', 'Can edit'], ['view', 'Can view']].map(([k, label]) => ({ label, type: 'checkbox', checked: can === k, click: set(what, key, { can: k }) })).concat(key ? [{ type: 'separator' }, { label: 'Take off the list', click: set('folder', key, null) }] : []));
  }
  if (a.menu === 'folders') {
    const got = await dialog.showOpenDialog(win, { title: 'Choose a folder', buttonLabel: 'Add', properties: ['openDirectory', 'multiSelections'] });
    if (!got.canceled) for (const p of got.filePaths) accessSet(t.id, 'folder', p, {});
    return true;
  }
  const list = a.menu === 'conns' ? conns.list().filter((c) => c.kind !== 'app' && !accessConns(t).includes(c)) : a.menu === 'agents' ? agentsLive().filter((x) => x !== t && !accessAgents(t).includes(x)) : null;
  if (!list) return false;
  return show(list.length ? list.sort((x, y) => x.name.localeCompare(y.name)).map((x) => ({ label: x.name, sublabel: a.menu === 'agents' ? workspaces.of(wsOfTask(x)).name : '', click: set(a.menu, x.id, true) })) : [{ label: a.menu === 'conns' ? 'Every connection is here' : 'Every agent is here', enabled: false }]);
}
// For pyl (pylon.js): what a command's agent has turned off or added, and changing it.
const ACCESS_API = {
  said: (me, what, id) => ACC.said(accessOf(me), what, id),
  of: (me) => workOf(me),
  view: (t) => accessView(t.id),
  shut: (ctx, writing) => { const t = ctx && ctx.task && conns.task(ctx.task), c = t && closedFor(t); return c ? { off: c.shut, view: writing ? c.readOnly : [] } : { off: [], view: [] }; },
  stateAt: (t, p) => ACC.stateAt(t.access, p, { home: os.homedir(), disks: DISKS.external() }),
  set: (t, what, key, to) => accessSet(t.id, what, key, to),
  ask: (ctx, who, title, detail) => approve({ kind: 'change', who, host: 'Pylon', task: ctx.task, title, detail, yes: 'Turn on', no: 'Not now' }),
};
let theTeam = null;
const team = () => theTeam || (theTeam = new (require('./team').Team)({
  dirs: () => workspaces.list().map((w) => ({ ws: w.id, dir: path.join(workspaces.dir(w.id), 'Agents') })),
  agents: (ws) => teamOf(ws).map((t) => ({ id: t.id, name: t.name, about: t.about, lead: t.moveTo ? t.moveTo.lead : (conns.task(t.parent) || { archived: 1 }).archived ? '' : t.parent, project: t.moveTo ? t.moveTo.project : t.parent ? '' : (projectOf(t) || { id: '' }).id })),
  projects: (ws) => projects().live(ws).map((p) => ({ id: p.id, name: p.name })),
  rename: (id, name) => { name = name.replace(/[/\\:]/g, ' '); if (onPylon(conns.task(id))) askSaid(id, { name }); return renameTask(id, name).name; },
  about: (id, about) => { if (onPylon(conns.task(id))) askSaid(id, { about }); conns.updateTask(id, { about, starts: null }); pushState(); writeStarts(id); },
  move: (id, { lead, project }) => conns.updateTask(id, { moveTo: { lead, project } }),
  moved: () => { movesDue(); saveNow(); }, // (an edit that counts is kept: as Pylon opens, what it has counts, not the file)
}));
// Those that wait to be moved, each as soon as it can: after an edit of the file, and as a turn ends. One at work, or
// with one at work in its team, waits when its project changes; one that goes under another waits for that one's own
// move, and never makes a circle on the way (two that change places go one after the other).
function movesDue() {
  const waiting = () => agentsLive().filter((x) => x.moveTo);
  const leadOf = (x, then) => conns.task(then && x.moveTo ? x.moveTo.lead : x.parent) || null;
  const over = (t, then) => { const l = []; for (let x = conns.task(t.moveTo.lead); x && !l.includes(x); x = x === t ? null : leadOf(x, then)) l.push(x); return l; }; // who'd be above it: now, or once all have moved
  for (let again = true; again;) {
    again = false;
    for (const t of waiting()) {
      const { lead, project } = t.moveTo, up = lead ? conns.task(lead) : null, p = up ? projectOf(up) : project ? projects().get(project) : null;
      // Gone meanwhile (archived, moved to another workspace), or it would lead its own lead now: it stays where it is.
      if ((lead && (!up || up.archived || wsOfTask(up) !== wsOfTask(t))) || (!lead && project && (!p || p.archived || p.ws !== wsOfTask(t))) || over(t, true).includes(t)) { conns.updateTask(t.id, { moveTo: null }); again = true; continue; }
      if (over(t).some((x) => x === t || x.moveTo)) continue;
      const was = projectOf(t), other = p !== was;
      if (other && ofPylon(p) && !joinTeam(t).every((x) => (t.moveTo.yes || []).includes(x.id))) { askJoin(t); continue; }
      if (other && moveBusy(t)) continue;
      // Stopped, or clashing: its work waits in its copy there, and its next turn goes on with it.
      if (other && was && [t].concat(agentTeam(t.id)).some((x) => { const c = projects().copyOf(was.id, x.id); return c && c.held; })) continue;
      conns.updateTask(t.id, Object.assign({ parent: up ? up.id : '', project: up || !p ? '' : p.id, moveTo: null }, other ? { filesAt: 0 } : {}));
      again = true;
    }
  }
  pushState();
}
// Put on Pylon by the file: anyone can write there, and one on it may change Pylon and read every workspace, so the user is
// asked. Their own click in the left panel is their yes.
// The yes is for those the card named: with another under it by then, it's asked again.
const joining = new Set(), joinTeam = (t) => [t].concat(agentTeam(t.id).filter((x) => !x.archived));
async function askJoin(t) {
  if (joining.has(t.id)) return;
  joining.add(t.id);
  try {
    const all = joinTeam(t), n = all.length - 1, under = all.slice(1).map((x) => x.name);
    const ok = await approve({ kind: 'agent', who: t.name, task: t.id, title: `Put ${t.name} on ${pylonProject().name}?`, detail: `It can then change Pylon itself, and reads every workspace${n ? `; so ${n === 1 ? 'does' : 'do'} ${under.slice(0, 6).join(', ')}${n > 6 ? ` and ${n - 6} more` : ''}, under it` : ''}.`, yes: 'Put it there', no: 'Not now' });
    const now = conns.task(t.id);
    if (now && now.moveTo) conns.updateTask(t.id, { moveTo: ok ? Object.assign({}, now.moveTo, { yes: all.map((x) => x.id) }) : null });
  } catch (e) { console.error('Put on Pylon:', e.message); } finally { joining.delete(t.id); }
  movesDue();
}
// What one on Pylon is called and is for is in its instructions, and its lead's, and anyone can write in the file: so a new one
// there is the user's to say yes to. Throws, for the file's list of what didn't count. Their own renaming (its menu) asks nothing.
// All that one edit changes is on one card, in the conversation of the agent that made the edit (editedBy); with none
// known (by hand in the file), in that of the first one it's about.
const saying = new Map(); // agent → the edit its change is in
const edits = new Set(); // those whose card isn't up yet: { ws, open: it's being read, to: agent → { name, about }, by, t }
const WHO_MS = 5000; // for its agent's step to end, which says whose edit it is
function askSaid(id, to) {
  const ws = wsOfTask(conns.task(id)), now = saying.get(id), wants = (x, n) => n !== undefined && n.toLowerCase() === to.name.toLowerCase();
  if (to.name !== undefined && (agentsLive().some((x) => x.id !== id && wants(x, x.name)) || [...saying].some(([x, e]) => x !== id && wants(x, e.to.get(x).name)))) throw new Error(`There is an agent “${to.name}” already.`);
  if (to.name !== undefined && to.name.endsWith(`(${id})`)) throw new Error('it changes Pylon itself, so its name is the user’s to say yes to: it can’t trade names with another in one edit. Rename one, then the other.'); // (stepping aside: team.js)
  if (now && !now.open) throw new Error('the user has a card for another change of it still. Edit it again once they’ve answered.');
  let e = [...edits].find((x) => x.ws === ws && x.open);
  if (!e) {
    edits.add(e = { ws, open: true, to: new Map(), by: '' });
    setTimeout(() => { e.open = false; }, 0); // (an edit is read in one go)
    e.t = setTimeout(() => askSay(e), WHO_MS);
  }
  saying.set(id, e);
  e.to.set(id, Object.assign(e.to.get(id) || {}, to));
  throw new Error(`the user is asked first about ${to.name !== undefined ? 'its new name' : 'what it’s for'}, as it changes Pylon itself. It changes once they say yes.`);
}
// An agent's step ended and the file was written meanwhile. sure: the step named the file; else another's may have been
// at work at the same time, and the first to say so counts, unless one that's sure comes.
function editedBy(ws, task, sure) {
  for (const e of edits) if (e.ws === ws && task) {
    if (sure || !e.by) e.by = task;
    if (sure) { clearTimeout(e.t); e.t = setTimeout(() => askSay(e), 0); }
  }
}
async function askSay(e) {
  edits.delete(e);
  const all = [...e.to].map(([id, w]) => ({ id, w, t: conns.task(id) })).filter((x) => x.t && !x.t.archived), by = conns.task(e.by);
  try {
    if (!all.length) return;
    const one = all.length === 1 && all[0], at = by && !by.archived ? by : all[0].t, about = all.some((x) => x.w.about !== undefined);
    const lines = one ? [one.w.name !== undefined ? `New name: ${one.w.name}` : '', about ? `What it’s for: ${one.w.about || '(nothing)'}` : '', 'Changed in the file agents.json. The agent goes by it, and it can change Pylon itself.'].filter(Boolean)
      : all.map(({ t, w }) => `${t.name}${w.name !== undefined ? ` → ${w.name}` : ''}${w.about !== undefined ? `, for: ${w.about || '(nothing)'}` : ''}`).concat('Changed in the file agents.json. The agents go by it, and they can change Pylon itself.');
    const title = one ? (about ? `Change what ${one.t.name} is for?` : `Rename ${one.t.name}?`) : about ? `Change ${all.length} agents?` : `Rename ${all.length} agents?`;
    // No command's (outside): the step that made the edit is over, and the card stays. also: a yes after a restart counts for the same edit made again.
    const ok = await outside(() => approve({ kind: 'agent', who: at.name, task: at.id, title, detail: lines.join('\n'), yes: one ? 'Change it' : 'Change them', no: one ? 'Leave it' : 'Leave them', also: JSON.stringify([...e.to]), stays: true }));
    if (ok) for (const { id, w, t } of all) if (conns.task(id) === t && !t.archived) try {
      if (w.about !== undefined) { conns.updateTask(id, { about: w.about, starts: null }); writeStarts(id); }
      if (w.name !== undefined) renameTask(id, w.name);
    } catch (x) { console.error('What an agent on Pylon is called:', x.message); } // (the others still change)
  } catch (x) { console.error('What an agent on Pylon is for:', x.message); } finally { for (const id of e.to.keys()) saying.delete(id); pushState(); }
}
// Off the list with its agents; nothing is deleted, and Settings › Archived agents brings it back with them.
function projectArchive(id) {
  const p = projects().get(String(id));
  if (!p || p.archived) return false;
  const mine = onProject(p), busy = mine.find(isBusy), at = Date.now();
  if (busy) throw new Error(`${busy.name} is working. Archive the project once it’s done.`);
  for (const t of mine) { staysOver(t.id); conns.updateTask(t.id, { archived: at, archivedWith: p.id }); taskRunners.delete(t.id); }
  products().stopAll(p.id);
  projects().archive(p.id, at);
  if (guests) guests.sync();
  projectTabsShut(p.id, mine);
  pushState(); sendPages('ws', null);
  return true;
}
// A project that leaves the left panel: its page and its conversations close with it.
function projectTabsShut(id, mine) {
  SCR.each(() => {
    const gone = (x) => srcOf(x) === 'project:' + id || (isTask(x) && mine.some((t) => t.id === param(x, 'id'))), was = tabs.active && gone(tabs.active);
    for (const x of tabs.all().slice()) if (gone(x)) tabs.close(x.id);
    if (was) showSource('home');
  }, SCR.all());
}
function projectRestore(id) {
  if (!projects().restore(String(id))) return false;
  if (guests) guests.sync();
  for (const t of conns.tasks) if (t.archivedWith === id && !t.away) { // (one that's on another Pylon is archived there)
    let name = t.name;
    for (let n = 2; agentsLive().some((y) => y !== t && y.name.toLowerCase() === name.toLowerCase()); n++) name = `${t.name} ${n}`;
    conns.updateTask(t.id, { archived: 0, archivedWith: '', name });
  }
  pushState(); sendPages('ws', null);
  return true;
}
// With others on it, each agent works in a copy of Code of its own; one that has one keeps it.
const hasCopy = (p, t) => !ofPylon(p) && t.kind === 'agent' && !!(projects().copies(p.id)[t.id] || (projects().joins !== false && onProject(p).length > 1));
// At work in Code itself: alone on the project, or in a turn that began when it was.
const inCode = (p, t) => !ofPylon(p) && isBusy(t) && !projects().copyOf(p.id, t.id);
const fileList = (l) => l.slice(0, 12).join(', ') + (l.length > 12 ? ` and ${l.length - 12} more` : '');
// What a clash left in an agent's copy, and what to do about it.
const clashText = (r, dir) => [r.still ? `Still marked: ${fileList(r.still)}. Put both sides together and take the marks (<<<<<<<, =======, >>>>>>>) out.` : '',
  r.clash && r.clash.length ? `Another agent changed the same lines as you in ${fileList(r.clash)}. Your copy has both now, marked: yours between <<<<<<< and =======, theirs between ======= and >>>>>>>. Put them together so that what each was for still works.` : '',
  r.stays && r.stays.length ? `You changed ${fileList(r.stays)}, and another agent removed or moved it meanwhile: your copy still has it. Leave it only if it's really needed.` : '',
  r.moved && r.moved.length ? `A folder was renamed by one of you, so this is now ${fileList(r.moved)}. Look whether that's right.` : '',
  r.kept && r.kept.length ? `Both changed ${fileList(r.kept)}, which can't be put together line by line: your copy has yours, the project's Code has theirs. Look at both and leave the right one in your copy.` : '',
  r.back && r.back.length ? `You removed ${fileList(r.back)}, and another agent changed it meanwhile: it's back in your copy. Remove it again only if it's really not needed.` : '',
  `Nothing of yours since your last save is in Code yet. Your copy: ${dir}. Try it, then: pyl changes save.`].filter(Boolean).join('\n');
const innerText = (r) => (r.inner && r.inner.length ? `Not saved, as each has a git repository of its own (.git) in it: ${fileList(r.inner)}. For a folder that's part of the project, take its .git away and save again.` : '');
const clashed = (r) => !!(r && (r.still || r.clash));
const directBy = (p, id) => (onProject(p).find((x) => x.id !== id && inCode(p, x)) || { name: '' }).name;
// Before an agent's turn: its copy, up to date. → what it should know of it.
async function copyReady(p, id) {
  try {
    const r = await projects().begin(p.id, id, directBy(p, id)), dir = projects().copyDir(p.id, id);
    const l = [clashed(r) ? clashText(r, dir) : r.came && r.came.length ? `What others changed since is in your copy of Code too: ${fileList(r.came)}.` : '', innerText(r)].concat(projects().news(p.id, id)).filter(Boolean);
    return l.length ? `[Pylon: ${l.join('\n')}]\n\n` : '';
  } catch (e) {
    console.error('A copy of', p.name, 'for', id, e.message);
    return projects().copyOf(p.id, id) ? `[Pylon: your copy of Code couldn't be brought up to date (${e.message}). What you have there is as you left it.]\n\n` : `[Pylon: your copy of Code couldn't be made (${e.message}). Work in Code itself this turn: ${projects().code(p.id)}. Others may be at work in it.]\n\n`;
  }
}
// After it: what it changed goes into Code. Not after one that was stopped or failed: that waits in its copy.
// A clash goes back to it, twice at most; then the project's page says so.
async function copySave(p, t) {
  const id = t.id, name = taskName(t);
  if (projects().copyOf(p.id, id) && t.status !== 'done') return projects().hold(p.id, id, `${name} was stopped before it was done. Its next turn goes on with them.`);
  const r = await projects().save(p.id, { task: id, by: name + forWhom(t), answer: t.answer || '', direct: directBy(p, id) });
  if (!clashed(r)) return;
  const c = projects().copyOf(p.id, id), now = conns.task(id);
  c.tries = (c.tries || 0) + 1;
  await projects().hold(p.id, id, `${name} and another agent changed the same lines, and ${name} ${c.tries > 2 ? 'hasn’t put them together. Ask it to' : 'is putting them together'}.`);
  if (c.tries > 2 || !now || now.archived || (taskRunners.get(id) || {}).busy || (now.queue || []).length) return; // (its next turn hears of it: copyReady)
  try { runTask(now, `[From Pylon, not the user] ${clashText(r, projects().copyDir(p.id, id))}\nThen finish with your answer as before.`, false, { text: 'Pylon: another agent changed the same lines. Putting them together.', by: 'pylon', fresh: true }); } catch (e) { /* busy: told as its next turn begins */ }
}
// Back to a version, for the user or an agent on it (me). Not while anyone else works in Code itself.
function projectBack(p, to, by, me) {
  const free = () => { const busy = onProject(p).find((x) => x.id !== me && inCode(p, x)); if (busy) throw new Error(`${busy.name} is working. Go back once it’s done.`); };
  free();
  return projects().back(p.id, to, by, free);
}
// All its page shows: Products, Resources (rel: a folder in it), Agents, Changes (d.versions).
async function projectView(id, rel) {
  const p = projects().get(String(id || ''));
  if (!p || p.archived) return null;
  const mine = onProject(p), busy = mine.find((x) => inCode(p, x)), own = ofPylon(p);
  return Object.assign(own ? { pylon: true } : {}, { id: p.id, name: p.name, busy: busy ? busy.name : '', share: !own ? shareView(p) : null }, projects().list(p.id, String(rel || '')), {
    products: own ? null : products().view(p.id, (v) => (fixerOf(p, v) || {}).name || ''),
    versions: own ? await improve.updates(30) : await projects().versions(p.id).catch((e) => { console.error('Changes of', p.name, e.message); return []; }), inner: [...new Set((projects().inner.get(p.id) || []).concat(Object.values(projects().copies(p.id)).flatMap((c) => c.inner || [])))], trouble: projects().trouble.get(p.id) || projects().held(p.id, mine.map((x) => x.id)),
    agents: ORDER.inProject(p.id, mine).map((t) => ({ id: t.id, name: t.name, under: !!t.parent, status: openNow(t) || farAi.of(t) ? 'needs' : waitsFor(t) ? 'running' : t.status, busy: isBusy(t) || !!waitsFor(t), paused: openNow(t) || isBusy(t) || waitsFor(t) || farAi.of(t) ? '' : aiPaused(t), waiting: t.waiting || '', unseen: !!t.unseen, line: isBusy(t) || waitsFor(t) ? PH.lineOf(phoneTask(t.id) || t) : '' })) });
}
// A file of its Resources, by its place there.
function projectFile(id, rel) {
  const p = projects().get(String(id || ''));
  if (!p || p.archived || !rel || projects().missing(p.id)) return null;
  const s = projects().store(p.id), f = s.abs(String(rel));
  return f && fs.existsSync(f) && KEEP.within(KEEP.real(f), KEEP.real(s.dir)) && fs.statSync(f).isFile() ? f : null;
}
async function projectAdd(id, paths, rel, pick) {
  const p = projects().get(String(id || ''));
  if (!p || p.archived) return 0;
  let l = (paths || []).map(String).filter(Boolean);
  if (pick) { const r = await dialog.showOpenDialog(win, { title: `Add files to ${p.name}`, buttonLabel: 'Add', properties: ['openFile', 'openDirectory', 'multiSelections'] }); if (r.canceled) return 0; l = r.filePaths; }
  return projects().put(p.id, l, '', String(rel || ''));
}

module.exports = { take,
  projects, productsNow, products, productOpen, productPlay, productFix, closedAll, versionsRead, projectOf, codeOf, onProject,
  projectsShut, workOf, sameProject, openProject, projectNew, agentProject, projectLead, accessConns, accessView, accessSet,
  accessMenu, ACCESS_API, team, editedBy, movesDue, projectArchive, projectTabsShut, projectRestore, hasCopy, fileList, clashText,
  innerText, clashed, directBy, copyReady, copySave, projectBack, projectView, projectFile, projectAdd };
