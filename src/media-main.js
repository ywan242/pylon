'use strict';
const { createCrew } = require('./crew');
const { think } = require('./claude');
const { app } = require('electron');
const { AREA_HELP } = require('./pylon');
const IMAGES = require('./images');
const path = require('path');
const fs = require('fs');
const SOUNDS = require('./sounds');
const { picture } = require('./convert');
const PLACE = require('./maker-place');
const { HERE } = require('./where');
// Handed in (main.js, give):
//   ai-main: claudeDefaultModel agentName
//   asks-main: approve
//   ground: sendPages wsOfTask
//   instructions-main: folderSays
//   main: conns TEMP settings pylon images sounds setup
//   messages-main: taskPrompt toQueue agentTools
//   projects-main: projectOf projects
//   run-main: newRunner taskLive taskRunners runTask
let conns, newRunner, TEMP, settings, pylon, claudeDefaultModel, taskPrompt, taskLive, sendPages, taskRunners, toQueue, runTask,
  images, sounds, projectOf, projects, wsOfTask, setup, agentTools, approve, agentName, folderSays;
function take(o) {
  ({ conns = conns, newRunner = newRunner, TEMP = TEMP, settings = settings, pylon = pylon,
    claudeDefaultModel = claudeDefaultModel, taskPrompt = taskPrompt, taskLive = taskLive, sendPages = sendPages,
    taskRunners = taskRunners, toQueue = toQueue, runTask = runTask, images = images, sounds = sounds, projectOf = projectOf,
    projects = projects, wsOfTask = wsOfTask, setup = setup, agentTools = agentTools, approve = approve, agentName = agentName, folderSays = folderSays } = o);
}

// pyl crew: other agents brought into a task (src/crew.js). While a member writes, the task's page
// says so, like the agent's own live line.
let crew = null;
// A work member's access: exactly the task agent's own (its sandbox, folders, pyl with the user's
// connections and keys, subagents), under its own name; only running a crew stays the moderator's.
function memberAccess(taskId, name) {
  const task = conns.task(taskId);
  const r = newRunner('claude', task);
  const p = r.pyl;
  // Nobody writes to it while it works, and its run (claude -p) stops a command 10 minutes after moving it to the background:
  // so its commands keep their agent as long as they may.
  const env = Object.assign({}, p.env, TEMP.member(taskId, name), { PYL_AGENT: `Crew member ${name}`, PYL_CREW: name, BASH_DEFAULT_TIMEOUT_MS: p.env.BASH_MAX_TIMEOUT_MS });
  return { cwd: r.cwd, env, allow: p.allow, deny: p.deny.concat(['Bash(pyl crew:*)', 'Bash(pyl crew *)']), writable: p.writable, settings: p.settings, system: p.system, folder: folderSays(conns.task(taskId)) };
}
function crewOn() {
  if (!crew) crew = createCrew({ conns, think, access: memberAccess, settings, taskDir: (id) => pylon.taskDir(id), dataDir: app.getPath('userData'),
    how: (t) => (t.agent && t.agent !== 'claude' ? {} : { model: t.model || (settings.get('models') || {}).claude || claudeDefaultModel(), effort: t.effort || (settings.get('efforts') || {}).claude }),
    given: (t) => taskPrompt(t, '', true).trim(),
    live: (id, label) => { const live = label ? { doing: 'text', label, kb: '', since: Date.now() } : null; if (live) taskLive.set(id, live); else taskLive.delete(id); sendPages('tasklive', { id, live }); },
    // A background review's answer: to the agent as a message, while it works or as its next turn.
    deliver: (id, full) => {
      const t = conns.task(id);
      if (!t) return;
      const text = 'Pylon: The reviewer answered.';
      if ((taskRunners.get(id) || {}).busy) { toQueue(id, { text, full, by: 'pylon' }); return; }
      try { runTask(t, full, false, { text, by: 'pylon' }); } catch (e) { console.error('Review answer:', e.message); }
    } });
  return crew;
}
function crewCmd(argv, who, ctx) { return crewOn().cmd(argv, who, ctx); }
async function imageCmd(argv, who, ctx) {
  const [sub, ...rest] = argv;
  if (!sub || sub === 'help' || sub === '--help') return { out: AREA_HELP.image, code: sub ? 0 : 64 };
  const flag = (n) => { const i = rest.indexOf('--' + n); return i >= 0 ? String(rest[i + 1] || '') : ''; };
  if (sub === 'status') {
    const r = await images.ready();
    return { out: Object.entries(IMAGES.SOURCES).map(([k, s]) => `${s.name.padEnd(12)} ${r[k].no ? 'not on a server yet' : r[k].signedIn ? 'ready' : r[k].installed ? `needs ${s.via} signed in with ${s.sign}` : `needs ${s.via}`} (through ${s.via})`).join('\n') + `\nSettings › Images: ${settings.get('imageWith')}`, code: 0 };
  }
  if (sub === 'edit') return imageEdit(rest, flag, ctx);
  if (sub !== 'make') return { out: `No pyl image ${sub}.\n\n${AREA_HELP.image}`, code: 64 };
  const words = []; for (let i = 0; i < rest.length; i++) { if (/^--/.test(rest[i])) { i++; continue; } words.push(rest[i]); }
  const prompt = words.join(' ').trim();
  if (!prompt) return { out: 'Say what the picture shows: pyl image make "<what it shows>"', code: 64 };
  const task = ctx.task ? conns.task(ctx.task) : null;
  const base = ctx.cwd || (task ? pylon.taskDir(task.id) : path.join(pylon.filesRoot, 'Images'));
  const resolve = (f) => (f ? (path.isAbsolute(f) ? f : path.join(base, f)) : '');
  const like = resolve(flag('like'));
  if (like) pylon.mayReach(like, ctx);
  if (like && !fs.existsSync(like)) return { out: `No picture at ${like}.`, code: 64 };
  const size = flag('size');
  if (size && !IMAGES.SHAPES[size]) return { out: `--size is one of: ${Object.keys(IMAGES.SHAPES).join(', ')}.`, code: 64 };
  const want = flag('with');
  if (want && !IMAGES.SOURCES[want]) return { out: '--with is openai or nanobanana.', code: 64 };
  const out = resolve(flag('out')) || IMAGES.fresh(path.join(base, `image-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}.png`));
  pylon.mayReach(out, ctx, true);
  try {
    const r = await images.make(prompt, out, { size, like, with: want, signal: ctx.signal });
    return { out: `Made it with ${r.name} in ${Math.round(r.ms / 1000)} s: ${r.file}`, code: 0 };
  } catch (e) { return { out: e.message, code: 1 }; }
}
// pyl sound: a sound made with the person's own ChatGPT sign-in, through Codex (src/sounds.js).
async function soundCmd(argv, who, ctx) {
  const [sub, ...rest] = argv;
  if (!sub || sub === 'help' || sub === '--help') return { out: AREA_HELP.sound, code: sub ? 0 : 64 };
  if (sub === 'status') { const r = await sounds.ready(); return { out: r.signedIn ? 'Ready (OpenAI, through Codex; needs a paid ChatGPT plan).' : r.installed ? 'Codex needs signing in with ChatGPT.' : 'Needs Codex, signed in with ChatGPT.', code: 0 }; }
  if (sub !== 'make') return { out: `No pyl sound ${sub}.\n\n${AREA_HELP.sound}`, code: 64 };
  const o = {}, words = [];
  for (let i = 0; i < rest.length; i++) {
    const m = /^--(.+)$/.exec(rest[i]);
    if (!m) { words.push(rest[i]); continue; }
    if (!['seconds', 'say', 'takes', 'out'].includes(m[1])) return { out: `No option ${rest[i]}. There are --seconds, --say, --takes and --out.`, code: 64 };
    if (rest[i + 1] === undefined) return { out: `${rest[i]} needs a value.`, code: 64 };
    o[m[1]] = String(rest[++i]);
  }
  const what = words.join(' ').trim().slice(0, 4000);
  if (!what) return { out: 'Say what one hears: pyl sound make "<what you hear>"', code: 64 };
  const seconds = o.seconds === undefined ? 0 : Number(o.seconds), takes = o.takes === undefined ? 1 : Number(o.takes);
  if (o.seconds !== undefined && !(seconds >= 0.5 && seconds <= SOUNDS.LONGEST)) return { out: `--seconds is 0.5 to ${SOUNDS.LONGEST}.`, code: 64 };
  if (!Number.isInteger(takes) || takes < 1 || takes > SOUNDS.TAKES) return { out: `--takes is 1 to ${SOUNDS.TAKES}.`, code: 64 };
  const task = ctx.task ? conns.task(ctx.task) : null, base = ctx.cwd || (task ? pylon.taskDir(task.id) : path.join(pylon.filesRoot, 'Sounds'));
  let out = o.out ? path.resolve(base, o.out) : '';
  if (out && !/\.(wav|m4a)$/i.test(out)) return { out: '--out ends in .wav or .m4a.', code: 64 };
  if (!out) { const n = path.join(base, SOUNDS.nameOf(what)); out = `${n}.wav`; for (let i = 2; fs.existsSync(out); i++) out = `${n} ${i}.wav`; }
  pylon.mayReach(out, ctx, true);
  try {
    const r = await sounds.make(what, out, { seconds: seconds ? Math.round(seconds * 10) / 10 : 0, say: (o.say || '').trim().slice(0, 3000), takes, signal: ctx.signal });
    return { out: `Made in ${Math.round(r.ms / 1000)} s:\n${r.files.map((x) => `${x.file} (${x.seconds} s)`).join('\n')}${r.silent ? `\n${r.silent} came out silent and ${r.silent > 1 ? 'were' : 'was'} left out.` : ''}`, code: 0 };
  } catch (e) { return { out: e.message, code: 1 }; }
}
// pyl image edit <picture> "<the change>": the same picture with only that changed, saved next to
// it (<name>-edited.png) or over it (--in-place, kept in its own format so references still work).
async function imageEdit(rest, flag, ctx) {
  const words = []; for (let i = 0; i < rest.length; i++) { if (rest[i] === '--in-place') continue; if (/^--/.test(rest[i])) { i++; continue; } words.push(rest[i]); }
  const [file, ...change] = words;
  const prompt = change.join(' ').trim();
  if (!file || !prompt) return { out: 'pyl image edit <picture> "<the change>"  (e.g. pyl image edit walnut.png "darker, less red")', code: 64 };
  const task = ctx.task ? conns.task(ctx.task) : null;
  const base = ctx.cwd || (task ? pylon.taskDir(task.id) : path.join(pylon.filesRoot, 'Images'));
  const src = path.isAbsolute(file) ? file : path.join(base, file);
  pylon.mayReach(src, ctx, rest.includes('--in-place'));
  if (!fs.existsSync(src)) return { out: `No picture at ${src}.`, code: 64 };
  if (!/\.(png|jpe?g|webp)$/i.test(src)) return { out: 'It edits PNG, JPEG and WebP pictures.', code: 64 };
  const want = flag('with');
  if (want && !IMAGES.SOURCES[want]) return { out: '--with is openai or nanobanana.', code: 64 };
  const inPlace = rest.includes('--in-place');
  const stem = src.replace(/\.(png|jpe?g|webp)$/i, '');
  let out = flag('out') ? (path.isAbsolute(flag('out')) ? flag('out') : path.join(base, flag('out'))) : '';
  if (out) pylon.mayReach(out, ctx, true);
  if (!out && !inPlace) out = IMAGES.fresh(`${stem}-edited.png`);
  let dir = '';
  try {
    if (inPlace) { dir = PLACE.folder('pylon-edit-'); out = path.join(dir, 'edit.png'); }
    const r = await images.make(prompt, out, { like: src, edit: true, with: want, signal: ctx.signal });
    if (!inPlace) return { out: `Edited with ${r.name} in ${Math.round(r.ms / 1000)} s: ${r.file}`, code: 0 };
    // Over the original, in its own format.
    const ext = path.extname(src).toLowerCase();
    if (path.extname(r.file).toLowerCase() === ext || (ext === '.jpeg' && /\.jpg$/i.test(r.file))) fs.copyFileSync(r.file, src);
    else {
      const fmt = /\.jpe?g$/.test(ext) ? 'jpeg' : ext === '.webp' ? 'webp' : 'png';
      const as = path.join(dir, 'as' + ext), c = require('child_process').spawnSync(...picture(r.file, as, { kind: fmt }), { encoding: 'utf8' });
      if (c.status === 0) fs.copyFileSync(as, src); // (made in our own folder first: that program follows a link put in its place)
      else { fs.copyFileSync(r.file, stem + path.extname(r.file)); return { out: `Edited with ${r.name}, but couldn't save it as ${fmt}: it's at ${stem + path.extname(r.file)}.`, code: 1 }; }
    }
    return { out: `Edited with ${r.name} in ${Math.round(r.ms / 1000)} s, over ${src}.`, code: 0 };
  } catch (e) { return { out: e.message, code: 1 }; } finally { if (dir) PLACE.gone(dir); }
}
// What the projects' agents wrote of their tools: its own project's, and the other projects' in its workspace.
function toolParts(id) {
  const t = conns.task(id), p = t && projectOf(t), own = p ? projects().tools(p.id) : [], had = new Set(own.map((x) => x.name.toLowerCase()));
  const others = t ? projects().live(wsOfTask(t)).filter((x) => !p || x.id !== p.id).flatMap((x) => projects().tools(x.id).map((y) => Object.assign(y, { from: x.name }))).filter((x) => !had.has(x.name.toLowerCase())) : []; // (its own notes go before another's)
  return { own, others };
}
function toolsOf(id) {
  const { own, others } = toolParts(id), l = (x) => `  ${x.head}${x.from ? `  (${x.from})` : ''}`;
  return [...(own.length ? ['\nIn your project (its Tools folder):', ...own.map(l)] : []), ...(others.length ? ['\nWorked in other projects here (pyl tools show <name>: how to get and run it):', ...others.map(l)] : [])];
}
// pyl tools: the list in Settings › Tools, for agents (src/setup.js).
async function toolsCmd(argv, who, ctx) {
  const [sub, ...rest] = argv;
  const flag = (n) => { const i = rest.indexOf('--' + n); return i >= 0 ? String(rest[i + 1] || '') : ''; };
  if (!sub || sub === 'list' || sub === 'ls') { await setup.refresh(); return { out: [`On ${HERE}:`, setup.memo(), ...toolsOf(ctx.task), '\nMissing one? Install it: pyl tools help says how and where.'].join('\n'), code: 0 }; }
  if (sub === 'help' || sub === '--help') return { out: AREA_HELP.tools, code: 0 };
  if (sub === 'workflow' && ctx.crew) return { out: 'These tools are for the task\'s own agent, not for a member of its crew. Do it with the shell and pyl, or say in your answer what you need.', code: 3 };
  if (sub === 'workflow') return ctx.task ? { out: agentTools(ctx.task), code: 0 } : { out: 'pyl tools workflow is for an agent, from its own conversation.', code: 64 };
  const name = String(rest[0] || '').trim();
  if (!name && /^(show|install|add|remove|rm)$/.test(sub)) return { out: `Which tool? pyl tools ${sub} <command>`, code: 64 };
  if (sub === 'show') {
    const { own, others } = toolParts(ctx.task), k = rest.join(' ').trim().toLowerCase(), l = own.concat(others).filter((y) => y.name.toLowerCase() === k);
    return l.length ? { out: l.map((x) => (x.from ? `From the project ${x.from}:\n${x.text}` : x.text)).join('\n\n') + (l[0].from ? '\n\n(Install it into your own project, and write its part in your Tools/Tools.md.)' : ''), code: 0 } : { out: `No notes on “${rest.join(' ')}”. pyl tools lists those there are.`, code: 1 };
  }
  if (sub === 'install') {
    const t = setup.list().find((x) => x.cmd === name || x.id === name);
    if (!t) return { out: `“${name}” isn’t on the list (pyl tools). Put it there first: pyl tools add ${name} --install "<how>".`, code: 64 };
    if (t.ok) return { out: `${t.name} is installed (${t.version || 'yes'}).`, code: 0 };
    const yes = t.free || await approve({ kind: 'change', who, host: 'Pylon', task: ctx.task, title: `install ${t.cmd} on ${HERE}`, detail: `${t.runs || t.name}${t.needs.length ? `\n(${t.needs.join(', ')} first)` : ''}`, mono: true, yes: 'Install' });
    if (!yes) return { out: 'The user didn’t allow it.', code: 1 };
    await setup.install(t.id, t.runs);
    // Waits for it (and what it needs): up to 20 minutes.
    const until = Date.now() + 20 * 60 * 1000;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 2000));
      const now = setup.list().find((x) => x.id === t.id);
      if (now.ok) return { out: `${now.name} is installed (${now.version || 'yes'}).`, code: 0 };
      const busy = setup.list().some((x) => x.state === 'installing' || x.state === 'waiting');
      if (!busy) return { out: `${now.name} didn’t install: ${(now.message || 'something it needs is missing').replace(/[.]+$/, '')}. It’s in Settings › Tools.`, code: 1 };
    }
    return { out: `${t.name} is still installing; check with pyl tools.`, code: 1 };
  }
  if (sub === 'add') {
    const r = setup.add({ cmd: name, name: flag('name') || name, install: flag('install'), about: flag('about'), by: agentName(who) });
    return { out: r.already ? `${name} is on the list already (${r.already}).` : `Added ${name}. It’s in Settings › Tools.`, code: 0 };
  }
  if (sub === 'remove' || sub === 'rm') return { out: setup.remove(name) ? `Took ${name} off the list.` : `${name} wasn’t added by an agent or you, so it stays.`, code: 0 };
  return { out: `No pyl tools ${sub}.\n\n${AREA_HELP.tools}`, code: 64 };
}

module.exports = { take,
  crewOn, crewCmd, imageCmd, soundCmd, toolsCmd };
