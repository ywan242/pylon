'use strict';
const path = require('path');
const fs = require('fs');
const PIECES = require('./pieces');
const SHARE = require('./shared');
const { inWs } = require('./connections');
const AS = require('./assistant');
const { awayWords } = require('./moving');
const BEGUN = require('./begun');
const SCR = require('./screens');
// Handed in (main.js, give):
//   asks-main: approveWhy cardsWait openNow takeBack asks dropAsk staysOver answer
//   attach-main: attachedMoved DRAFTS
//   ground: cmdScope wsNow wsOfTask pushState ACTIVE sendPages wsByName wsFor trace taskName isTask param
//   guests-main: forWhom
//   instructions-main: agentMemPath AGENT_HEAD writeStarts
//   made-main: seenNow
//   mail-main: mailNow
//   main: conns workspaces settings pylon devices projJobs
//   messages-main: messageTask awaits fromOf messageFor
//   paykey-main: keyWaits payWaits
//   projects-main: projects agentProject projectOf projectLead onProject sameProject products productPlay directBy innerText clashed
//     clashText fileList projectBack projectNew
//   run-main: taskRunners isBusy leftOf mentionsIn runTask
//   tabs-main: openTask showSource
//   voice-main: voiceToNow
//   workspaces-main: switchWs bundle ofPylon buildsPylon seesEvery accessOf onPylon shutTo
let conns, cmdScope, workspaces, settings, agentMemPath, AGENT_HEAD, wsNow, projects, wsOfTask, writeStarts, switchWs, openTask, pushState,
  ACTIVE, taskRunners, pylon, attachedMoved, agentProject, projectOf, isBusy, mailNow, bundle, sendPages, wsByName, wsFor,
  projectLead, ofPylon, buildsPylon, seesEvery, approveWhy, accessOf, messageTask, onPylon, cardsWait, openNow, leftOf, awaits,
  seenNow, voiceToNow, devices, DRAFTS, trace, onProject, shutTo, sameProject, products, productPlay, taskName, forWhom,
  directBy, innerText, clashed, clashText, fileList, projectBack, projectNew, mentionsIn, fromOf, runTask, messageFor, takeBack,
  asks, dropAsk, staysOver, keyWaits, payWaits, answer, isTask, param, showSource, projJobs;
function take(o) {
  ({ conns = conns, cmdScope = cmdScope, workspaces = workspaces, settings = settings, agentMemPath = agentMemPath, AGENT_HEAD = AGENT_HEAD,
    wsNow = wsNow, projects = projects, wsOfTask = wsOfTask, writeStarts = writeStarts, switchWs = switchWs, openTask = openTask,
    pushState = pushState, ACTIVE = ACTIVE, taskRunners = taskRunners, pylon = pylon, attachedMoved = attachedMoved,
    agentProject = agentProject, projectOf = projectOf, isBusy = isBusy, mailNow = mailNow, bundle = bundle,
    sendPages = sendPages, wsByName = wsByName, wsFor = wsFor, projectLead = projectLead, ofPylon = ofPylon,
    buildsPylon = buildsPylon, seesEvery = seesEvery, approveWhy = approveWhy, accessOf = accessOf, messageTask = messageTask,
    onPylon = onPylon, cardsWait = cardsWait, openNow = openNow, leftOf = leftOf, awaits = awaits, seenNow = seenNow,
    voiceToNow = voiceToNow, devices = devices, DRAFTS = DRAFTS, trace = trace, onProject = onProject, shutTo = shutTo,
    sameProject = sameProject, products = products, productPlay = productPlay, taskName = taskName, forWhom = forWhom,
    directBy = directBy, innerText = innerText, clashed = clashed, clashText = clashText, fileList = fileList,
    projectBack = projectBack, projectNew = projectNew, mentionsIn = mentionsIn, fromOf = fromOf, runTask = runTask,
    messageFor = messageFor, takeBack = takeBack, asks = asks, dropAsk = dropAsk, staysOver = staysOver, keyWaits = keyWaits, payWaits = payWaits,
    answer = answer, isTask = isTask, param = param, showSource = showSource, projJobs = projJobs } = o);
}

const agentsLive = () => conns.tasks.filter((t) => t.kind === 'agent' && !t.archived);
const agentTeam = (id) => { const out = []; const walk = (p) => { for (const t of conns.tasks) if (t.kind === 'agent' && t.parent === p && !out.includes(t)) { out.push(t); walk(t.id); } }; walk(id); return out; };
// A new agent, with its folder (one of its own, even where an archived one had its name) and memory.
function agentAdd(w, name, about, parent, project) {
  const base = path.join(workspaces.dir(w.id), 'Agents');
  let dir = name.replace(/^\.+/, '') || 'Agent';
  for (let n = 2; fs.existsSync(path.join(base, dir)); n++) dir = `${name} ${n}`;
  const t = conns.addTask({ kind: 'agent', name, about, dir, parent, project: parent ? '' : project, ws: w.id, prompt: '', mentions: [], agent: settings.get('agent') });
  try { fs.mkdirSync(path.join(base, dir), { recursive: true }); fs.writeFileSync(agentMemPath(t), AGENT_HEAD(name)); } catch (e) { console.error('Agent folder:', e.message); }
  return t;
}
// From the left panel (the user's own click, so no card): a new agent in a workspace, maybe under one.
function agentMake({ ws, name, about, parent, project, quiet }) {
  name = String(name || '').replace(/[\u0000-\u001f/\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) throw new Error('Give it a name.');
  const same = agentsLive().find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (same) throw new Error(`There’s already an agent called ${same.name}. Pick another name.`);
  const w = workspaces.get(String(ws || '')) || workspaces.of(wsNow());
  const up = parent && conns.task(parent), p = project && projects().get(String(project));
  const t = agentAdd(w, name, String(about || '').trim().slice(0, 300), up && up.kind === 'agent' && wsOfTask(up) === w.id ? up.id : '', p && !p.archived && p.ws === w.id ? p.id : '');
  writeStarts(t.id);
  if (!quiet) { if (w.id !== wsNow()) switchWs(w.id); openTask(t.id); } // (quiet: made on a phone, so the Mac's screen stays)
  pushState();
  return { id: t.id };
}
// Into another workspace: its folder moves along (a workspace's agents work only in its own), and so
// does its team. The agent's conversation is kept by folder, so it goes on from a hand-over.
function agentMove(id, to) {
  const t = conns.task(String(id)), w = workspaces.get(String(to || ''));
  if (!t || t.kind !== 'agent' || !w || w.archived || wsOfTask(t) === w.id) return false;
  for (const x of [t].concat(agentTeam(t.id))) {
    if (ACTIVE.has(x.status) || (taskRunners.get(x.id) || {}).busy) throw new Error(`${x.name} is working. Move it once it's done.`);
  }
  for (const x of [t].concat(agentTeam(t.id))) {
    // Its folder first, under a name free there (an archived agent's folder may have its name);
    // only once it's moved does the agent belong to the other workspace.
    const from = pylon.taskDir(x.id), base = path.join(workspaces.dir(w.id), x.dir ? 'Agents' : 'Tasks');
    let dir = x.dir || x.id;
    for (let n = 2; fs.existsSync(path.join(base, dir)); n++) { if (!x.dir) throw new Error(`${x.name}'s folder is in ${w.name} already.`); dir = `${x.dir} ${n}`; }
    try { fs.mkdirSync(base, { recursive: true }); fs.renameSync(from, path.join(base, dir)); attachedMoved(from, path.join(base, dir)); }
    catch (e) { throw new Error(`Couldn't move ${x.name}'s folder: ${e.message}`); }
    conns.updateTask(x.id, Object.assign({ ws: w.id, session: '', handoff: '' }, x.dir ? { dir } : {}));
    taskRunners.delete(x.id);
  }
  if (t.parent && wsOfTask(conns.task(t.parent) || {}) !== w.id) conns.updateTask(t.id, { parent: '' });
  if (t.project) conns.updateTask(t.id, { project: '' }); // (a project stays in its workspace)
  pushState();
  return true;
}
// Under another agent of its workspace ('' : on its own). Never under itself or its own team.
function agentUnder(id, parent) {
  const t = conns.task(String(id));
  if (!t || t.kind !== 'agent') return false;
  if (!parent) return agentProject(t.id, '');
  const up = conns.task(String(parent));
  if (!up || up.kind !== 'agent' || up.id === t.id || agentTeam(t.id).includes(up)) return false;
  if (wsOfTask(up) !== wsOfTask(t)) agentMove(t.id, wsOfTask(up));
  const other = projectOf(up) !== projectOf(t), busy = other && [t].concat(agentTeam(t.id)).find((x) => !x.archived && isBusy(x));
  if (busy) throw new Error(`${busy.name} is working. Move it once it’s done.`);
  conns.updateTask(t.id, Object.assign({ parent: up.id, project: '', moveTo: null }, other ? { filesAt: 0 } : {})); // (it's on the project of the one it's under)
  pushState();
  return true;
}
// Workspaces, for agents (pyl workspaces): the list, and a new one (empty, so without a card). What's
// shown stays: the user goes there when they like.
const WORKSPACES = {
  list: () => workspaces.list().map((w) => ({ id: w.id, name: w.name, agents: agentsLive().filter((t) => wsOfTask(t) === w.id).map((t) => t.name) })),
  async create(name, who, ctx) {
    try { name = workspaces.fresh(name); } catch (e) { return { out: e.message, code: 64 }; }
    let w;
    try { w = workspaces.add(name); mailNow().mail(w.id); } catch (e) { return { out: e.message, code: 64 }; } // taken while the card was up
    bundle(w.id);
    pushState(); sendPages('ws', null);
    return { out: `Made the workspace “${w.name}”. Put an agent in it: pyl agents new "<name>" --in "${w.name}" --about "<what it's for>" --handover "<what it should know>"`, code: 0 };
  },
};
const AGENTS = {
  // handover: what its maker knows, the first message in its conversation. It answers with a hello to
  // the user, so neither starts cold. An agent can't make one without it (pylon.js checks).
  // piece: for one piece of its maker's work (src/pieces.js).
  // job: the project's job its handover is on, as given with it (messageTask, named).
  async create({ name, about, ws, parent, project, handover, piece, job }, who, ctx) {
    name = String(name).replace(/[\u0000-\u001f/\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return { out: 'Give the agent a name.', code: 64 };
    if (agentsLive().some((t) => t.name.toLowerCase() === name.toLowerCase())) return { out: `There is an agent “${name}” already. pyl agents lists them; pick another name.`, code: 64 };
    let up = parent ? conns.task(parent) : null, p = null;
    if (project && !up) { p = projects().named(project, ws ? (wsByName(ws) || {}).id : wsFor(ctx)); if (!p) return { out: `No project “${project}” here. pyl projects lists them.`, code: 64 }; }
    // A project's agents are one team: the first on it leads, those made after are under it. (The user moves them as they like.)
    const lead = p && projectLead(p);
    if (lead) { up = lead; p = null; }
    const w = ws ? wsByName(ws) : workspaces.of(up ? up.ws : wsFor(ctx));
    if (!w) return { out: `No workspace “${ws}”. Workspaces: ${workspaces.list().map((x) => x.name).join(', ')}.`, code: 64 };
    // Under an agent, it's where that one is: its project and files come with it.
    if (up && w.id !== wsOfTask(up)) return { out: `${up.name} works in ${workspaces.of(wsOfTask(up)).name}, so an agent under it does too. Leave out --in, or --under.`, code: 64 };
    const where = `In ${w.name}${up ? `, under ${up.name}` : p ? `, on the project ${p.name}` : ''}.${ofPylon(up ? projectOf(up) : p) ? ' It can change Pylon itself, and reads every workspace, as every agent on that project.' : ''}`;
    // Without a card (the user: "creating agents does not need permission"). In another workspace than the one it works in,
    // the user is asked: what's in there is closed to it, and the new one could read it. So too on the project whose agents change Pylon, for a
    // maker that can't. mine: under its maker, so what's
    // handed over is a job, and its answer comes back.
    const maker = ctx.task && conns.task(ctx.task), mine = !!maker && !!up && up.id === maker.id;
    if (piece && !mine) return { out: 'No agent was made: --temporary is for one under yourself, for a piece of your own work. Give --under "<your name>" with it, or leave it out for a topic that goes on.', code: 64 };
    const more = ofPylon(up ? projectOf(up) : p) && !(maker && buildsPylon(maker)); // (it could change Pylon, and its maker can't)
    const ok = !more && (w.id === wsFor(ctx) || (maker && seesEvery(maker))) ? 'allow' : await approveWhy({ kind: 'agent', who, task: ctx.task || '', ask: `Make the agent “${name}”?`, what: `${String(about).trim().replace(/[.\s]+$/, '')}. ${where}`, yes: 'Make it', no: 'Not now' });
    if (ok === 'none') return { out: 'No answer from the user about the new agent (the card ran out of time). That isn’t a no: ask them, then try again.', code: 6 };
    if (ok !== 'allow') return { out: 'The user said no to the new agent.', code: 2 };
    const t = agentAdd(w, name, about, up ? up.id : '', p ? p.id : '');
    // It starts with its maker's access: what's off for one isn't open to the one it hands the job to.
    if (maker) conns.updateTask(t.id, { madeBy: maker.id, ...(piece ? { piece: true } : {}), access: accessOf(maker) ? JSON.parse(JSON.stringify(accessOf(maker))) : null });
    pushState();
    const made = `Made the agent “${name}” (${t.id}) ${where.replace(/^In/, 'in').replace(/\.$/, '')}.`;
    const first = `If the user asked for a first job, give it: pyl agents message "${name}" "<the job>"`;
    if (!handover || !maker) { writeStarts(t.id); return { out: `${made} ${first}`, code: 0 }; } // (with a handover it's at work already)
    // It always gets the words: when a design, note or sheet can't go, they go with the files alone;
    // when those can't either, alone. The maker hears why.
    const files = ctx.files || [], attach = ctx.attach || [], why = [];
    const ways = [[files, attach]].concat(attach.length && files.length ? [[files, []]] : [], attach.length || files.length ? [[[], []]] : []);
    let sent = false;
    for (const [f, a] of ways) {
      try { await messageTask(maker, t, handover, f, a, a.length ? ctx.ws : '', !mine, job); sent = [f, a]; break; } catch (e) { 
        why.push(e.message.replace(/ ?Nothing was sent\.?/, '').trim());
        if ((conns.task(maker.id) || maker).steps.some((s) => s.kind === 'sent' && s.to.id === t.id)) break; // it went, but couldn't start: not again
      }
    }
    if (!sent) return { out: `${made} But it didn't get your handover: ${why.pop()} Send it with pyl agents message "${name}" "…"`, code: 1 };
    const lost = why.length ? ` ${sent[0].length ? 'The files went with it, the rest of what you attached didn\'t' : 'What you attached didn\'t go with it'} (${why.join(' ').replace(/[.\s]+$/, '')}): send that with pyl agents message "${name}" "…" --attach …` : '';
    if (mine) return { out: `${made} It’s at work on what you handed over, and its answer comes back to you as a message.${piece ? ' After that it goes off the list by itself.' : ''}${(job || {}).words || ''}${lost}`, code: 0 };
    return { out: `${made} It has your handover, and says hello to the user in its own conversation; nothing comes back to you.${(job || {}).words || ''}${lost} ${first}`, code: 0 };
  },
  async archive(t, who, ctx) {
    const all = [t].concat(agentTeam(t.id).filter((x) => !x.archived));
    const works = () => { const x = all.find((y) => ACTIVE.has(y.status) || (taskRunners.get(y.id) || {}).busy); return x && { out: `${x.name} is working. It can be archived once it's done.`, code: 1 }; };
    if (works()) return works();
    const more = all.length - 1;
    const talked = (t.steps || []).some((s) => s.kind === 'you' && !s.from && !s.by); // (the user's own by now)
    const own = !!ctx.task && t.madeBy === ctx.task && t.parent === ctx.task && !more && !talked; // (no card)
    const ok = own ? 'allow' : await approveWhy({ kind: 'agent', who, task: ctx.task || '', ask: `Archive the agent “${t.name}”?`, what: `It leaves the list${more ? `, with the ${more === 1 ? 'agent' : more + ' agents'} under it` : ''}. Nothing is deleted: its conversation, memory and files are kept, and it can be brought back.`, yes: 'Archive', no: 'Not now' });
    if (ok === 'none') return { out: 'No answer from the user (the card ran out of time). That isn’t a no: ask them, then try again.', code: 6 };
    if (ok !== 'allow') return { out: 'The user said no.', code: 2 };
    if (works()) return works(); // (it got work while the card was open)
    const at = Date.now();
    for (const x of all) staysOver(x.id);
    for (const x of all) conns.updateTask(x.id, { archived: at, offBy: ctx.task || '', offYes: !own }); // offYes: the user said yes to it, so no guest brings it back
    pushState();
    sendPages('ws', null);
    return { out: `Archived ${t.name}${more ? ` and the ${more === 1 ? 'agent' : more + ' agents'} under it` : ''}. pyl agents restore "${t.name}" brings ${more ? 'them' : 'it'} back.`, code: 0 };
  },
  // Back with the agents archived with it; under its agent only if that one is back too.
  // wrote: brought back by what the user, or a guest, wrote to it.
  async restore(t, who, ctx, wrote) {
    if (t.away) { const why = `${awayWords(t)} Restore it there, or bring its workspace back first.`; if (!ctx) throw new Error(why); return { out: why, code: 1 }; }
    const all = [t].concat(agentTeam(t.id).filter((x) => x.archived === t.archived && !x.away)), by = ctx && ctx.task && conns.task(ctx.task);
    // Back on Pylon it can change Pylon again, so it's the user's yes, unless one that can has it back. (Without ctx: their own click.)
    if (ctx && onPylon(t) && !buildsPylon(by)) {
      const ok = await approveWhy({ kind: 'agent', who, task: ctx.task || '', ask: `Bring back the agent “${t.name}”?`, what: `It’s on ${(projects().get(settings.get('pylonProject')) || {}).name}: it can change Pylon itself, and reads every workspace${all.length > 1 ? `; so ${all.length === 2 ? 'does' : 'do'} ${all.slice(1).map((x) => x.name).join(', ')}, under it` : ''}.`, yes: 'Bring it back', no: 'Not now' });
      if (ok === 'none') return { out: 'No answer from the user (the card ran out of time). That isn’t a no: ask them, then try again.', code: 6 };
      if (ok !== 'allow') return { out: 'The user said no.', code: 2 };
    }
    for (const x of all) {
      // Its name taken meanwhile by another agent: it comes back as “Name 2”.
      let name = x.name;
      for (let n = 2; agentsLive().some((y) => y !== x && y.name.toLowerCase() === name.toLowerCase()); n++) name = `${x.name} ${n}`;
      // (The user's own click: they want it in the list, so it stays there. Written to, it stays as long as one written to in the list: a day.)
      conns.updateTask(x.id, { archived: 0, archivedWith: '', name, ...(x.offBy ? { offBy: '' } : {}), ...(x.offYes ? { offYes: false } : {}), ...(x.piece ? { taken: null, piece: !!ctx || !!wrote } : {}) });
    }
    if (t.parent && (conns.task(t.parent) || {}).archived) conns.updateTask(t.id, { parent: '' });
    if (t.project && !projectOf(t)) conns.updateTask(t.id, { project: '' }); // (its project is archived, or gone)
    pushState();
    sendPages('ws', null);
    return { out: `${t.name} is back${all.length > 1 ? `, with ${all.length - 1} under it` : ''}.`, code: 0 };
  },
};
// Those made for one piece of work, off the list once it's done (src/pieces.js).
const pieces = new PIECES.Pieces({
  tasks: () => conns.tasks, busy: (t) => isBusy(t),
  asks: (t) => cardsWait(t).length > 0 || openNow(t),
  runs: (t) => ((leftOf(t.id) || {}).list || []).length > 0,
  hooks: (t) => bundle(wsOfTask(t)).hooks.list('agent:' + t.id).some((h) => h.on || h.waiting),
  waits: (t) => awaits(t, 0, [{ id: t.parent }]),
  held: (t) => { const p = projectOf(t), c = p && projects().copyOf(p.id, t.id); return !!(c && c.held); },
  shared: (t) => { const p = projectOf(t); return !!p && SHARE.guestsOf(p).some((g) => g.agents.includes(t.id)); },
  open: (t) => seenNow(t.id) || voiceToNow() === t.id || (!!devices && devices.phones.using().some((p) => p.talk === t.id)),
  looked: (t) => t.openedAt || 0,
  draft: (t) => !!DRAFTS.of(t.id),
  set: (id, what) => { Object.assign(conns.task(id), what); conns.saveTasks(); }, // (a look isn't a change: "updated" stays)
  off: (t, lead) => {
    trace('off the list ' + t.id, 'its work is done, and its lead has it');
    conns.updateTask(t.id, { archived: Date.now(), offBy: 'pylon' });
    lead.gone = [...new Set((lead.gone || []).concat(t.id))];
    pushState();
    sendPages('ws', null);
  },
});
// An agent off the list that the user's own words bring back: not one put away with its workspace or project.
const offMay = (id) => { const t = conns.task(id); return t && t.kind === 'agent' && t.archived && !t.archivedWith && !t.away && !t.hidden && !t.there && !t.improve && workspaces.list().some((w) => w.id === wsOfTask(t)) ? t : null; };
function goneNote(t, text) {
  if (!(t.gone || []).length || /^\/[\w:-]+(\s|$)/.test(text)) return ''; // (/compact and the like go as they are)
  const gone = t.gone.map((id) => conns.task(id)).filter((x) => x && x.archived);
  conns.updateTask(t.id, { gone: [] });
  return PIECES.note(gone);
}
// pyl projects, pyl products, pyl changes, and a project's own part of pyl files (pylon.js).
const PROJECT_API = {
  of: (ctx) => (ctx.task && conns.task(ctx.task) ? projectOf(conns.task(ctx.task)) : null),
  list: (ctx) => projects().live(wsFor(ctx)).map((p) => ({ id: p.id, name: p.name, agents: onProject(p).map((t) => t.name) })),
  ofAgent: (t) => (projectOf(t) || { name: '' }).name,
  dir: (p) => projects().dir(p.id),
  add: (p, paths, by, into, ctx) => projects().put(p.id, paths, by, into, ctx.task ? shutTo(ctx) : null),
  same: (me, t) => sameProject(me, t),
  isPylon: (p) => ofPylon(p),
  versions: (p) => projects().versions(p.id),
  products: { list: (p) => products().of(p.id).map((x) => Object.assign({}, x, { versions: products().sorted(x) })), failed: (vid) => products().failed.get(vid) || null,
    add: (p, a, ctx) => products().add(p.id, ctx.task, a, ctx.cwd), play: (...a) => productPlay(...a), remove: (p, ...a) => products().remove(p.id, ...a) },
  async save(p, name, about, ctx) {
    const t = conns.task(ctx.task);
    projects().names.set(t.id, { name, about });
    const r = await projects().save(p.id, { task: t.id, by: taskName(t) + forWhom(t), direct: directBy(p, t.id) }), dir = projects().copyDir(p.id, t.id);
    const news = [innerText(r)].concat(projects().news(p.id, t.id)).filter(Boolean);
    if (clashed(r)) return { out: [clashText(r, dir), ...news].join('\n'), code: 1 };
    const more = [r.came && r.came.length ? `Others changed these meanwhile, and they're in your copy now: ${fileList(r.came)}. If they touch your part, try it again.` : '', r.big && r.big.length ? `Not saved, over 50 MB: ${fileList(r.big)}.` : '', ...news].filter(Boolean);
    return { out: [r.saved ? `Saved: it’s in Code, for everyone${(r.big || []).length + (r.inner || []).length ? ', but for what’s named below' : ''}.` : (r.big || []).length + (r.inner || []).length ? 'Nothing was saved:' : 'Nothing of yours to save: Code has it all.', ...more].join('\n'), code: 0 };
  },
  async back(p, to, ctx) {
    const r = await projectBack(p, to, taskName(conns.task(ctx.task)), ctx.task), b = await projects().begin(p.id, ctx.task);
    return Object.assign(r, { more: clashed(b) ? clashText(b, projects().copyDir(p.id, ctx.task)) : '' });
  },
  async create(name, who, ctx, ws) {
    const w = ws ? wsByName(ws) : workspaces.of(wsFor(ctx));
    if (!w) return { out: `No workspace “${ws}”. Workspaces: ${workspaces.list().map((x) => x.name).join(', ')}.`, code: 64 };
    let n = '';
    try { n = projects().fresh(name, w.id); } catch (e) { return { out: e.message, code: 64 }; }
    try { const p = projectNew(w.id, n); return { out: `Made the project “${p.name}” in ${w.name}. An agent for it: pyl agents new "<name>"${ws ? ` --in "${w.name}"` : ''} --project "${p.name}" --about "…" --handover "…". The first one leads; those you make after it are its team.`, code: 0 }; } catch (e) { return { out: e.message, code: 1 }; }
  },
};
// A one-off job an agent gives out (pyl agents new --once): as if the user had typed it, on their agent,
// in the workspace the command came from. Started by a task: it's that task's job, and its
// result goes back to it as a message.
function agentNewTask(prompt, connId, ws, fromId, named = {}) {
  const c = conns.get(connId || '');
  const sender = fromId && conns.task(fromId);
  const task = conns.addTask({ connId: c && inWs(c, ws || wsNow()) ? c.id : '', prompt, mentions: mentionsIn(prompt), agent: settings.get('agent'), ws: ws || wsNow() });
  const forWho = (sender && BEGUN.whose(sender, cmdScope.getStore())) || null; // (started for a guest: theirs, as a job handed on is)
  if (sender) conns.updateTask(task.id, { from: fromOf(sender), ...(forWho ? { whose: forWho.id } : {}) });
  // The project's job it's part of, if any: that of whoever started it, or the one given.
  if (sender) { const c = projJobs.carry(conns.task(sender.id), conns.task(task.id), prompt, named); named.words = c.words; if (c.job) conns.updateTask(task.id, { job: c.job }); }
  if (sender && sender.assistant) conns.updateTask(sender.id, { gave: AS.giveTo(task.id, sender.reach || wsOfTask(sender), sender.gave) });
  runTask(task, sender ? messageFor(fromOf(sender), prompt) : prompt, true, forWho ? { text: prompt, from: fromOf(sender), forWho } : undefined);
  return task;
}
/* ---------- A row's ⋯ menu in the sidebar ---------- */
// Renaming a task: what the sidebar and its page call it (its prompt stays).
function renameTask(id, raw) {
  const t = conns.task(id);
  if (!t) return null;
  const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) throw new Error('Give it a name.');
  if (t.kind === 'agent' && agentsLive().some((x) => x !== t && x.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is an agent “${name}” already.`);
  t.name = name;
  conns.saveTasks();
  pushState();
  return t;
}
// A task's or agent's menu › Archive: off the list, nothing deleted (its conversation, history
// and files are kept). An agent takes the agents under it along; pyl agents restore brings it back.
function deleteTask(id) {
  const t = conns.task(id);
  if (!t) return false;
  const all = [t].concat(t.kind === 'agent' ? agentTeam(id).filter((x) => !x.archived) : []);
  const at = Date.now();
  for (const x of all) {
    const r = taskRunners.get(x.id);
    takeBack(x.id);
    staysOver(x.id);
    if (r && r.busy) r.stop();
    for (const q of asks.line(x.id)) if (!q.left) dropAsk(x.id, q.id); // (one left open comes back with it)
    for (const W of [keyWaits, payWaits]) for (const w of W.line(x.id)) answer(w.id, null);
    conns.updateTask(x.id, { archived: at });
  }
  const ids = new Set(all.map((x) => x.id));
  SCR.each(() => {
    const wasOn = tabs.active && ((isTask(tabs.active) && ids.has(param(tabs.active, 'id'))) || ids.has(tabs.active.taskOf));
    for (const x of tabs.all().slice()) if ((isTask(x) && ids.has(param(x, 'id'))) || ids.has(x.taskOf) || ids.has(param(x, 'task'))) tabs.close(x.id);
    if (wasOn) showSource('home');
  }, SCR.all());
  pushState();
  sendPages('tasks', null);
  sendPages('ws', null); // Settings › Archived agents
  return true;
}

module.exports = { take,
  agentsLive, agentTeam, agentAdd, agentMake, agentMove, agentUnder, WORKSPACES, AGENTS, pieces, offMay, goneNote, PROJECT_API,
  agentNewTask, renameTask, deleteTask };
