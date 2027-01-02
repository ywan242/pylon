'use strict';
const os = require('os');
const PACKAGES = require('./packages');
const SCR = require('./screens');
const path = require('path');
const { place } = require('./account');
const ACCOUNT = require('./account-main');
const REPORT = require('./report');
const REMOTE = require('./remote');
const { app } = require('electron');
const { findClaude } = require('./claude');
const { wsOf } = require('./connections');
const { stepWords } = require('./pylon');
// Handed in (main.js, give):
//   ai-main: agentStatus
//   aiusage-main: usageRead usageLines
//   asks-main: approve
//   ground: trace LOG STARTED wsNow RECENT_ERRORS TRACE
//   layout-main: sideHidden
//   made-main: inWelcome
//   main: settings improve conns workspaces tools devices pylon
//   projects-main: projects
//   run-main: taskRunners runTask
//   window-main: toast
//   workspaces-main: pylonFolders buildsPylon bundle improverOf
let projects, settings, pylonFolders, improve, conns, taskRunners, runTask, trace, toast, sideHidden, inWelcome, workspaces, LOG,
  tools, buildsPylon, devices, STARTED, agentStatus, wsNow, bundle, RECENT_ERRORS, pylon, improverOf, TRACE, usageRead,
  usageLines, approve;
function take(o) {
  ({ projects = projects, settings = settings, pylonFolders = pylonFolders, improve = improve, conns = conns,
    taskRunners = taskRunners, runTask = runTask, trace = trace, toast = toast, sideHidden = sideHidden, inWelcome = inWelcome,
    workspaces = workspaces, LOG = LOG, tools = tools, buildsPylon = buildsPylon, devices = devices, STARTED = STARTED,
    agentStatus = agentStatus, wsNow = wsNow, bundle = bundle, RECENT_ERRORS = RECENT_ERRORS, pylon = pylon,
    improverOf = improverOf, TRACE = TRACE, usageRead = usageRead, usageLines = usageLines, approve = approve } = o);
}

// For a script or program Pylon runs: the project's folder too, which is closed to an agent off the project anyway.
const pylonPlaces = () => { const p = projects().get(settings.get('pylonProject')); return pylonFolders().concat(p ? projects().dir(p.id) : []); };
// What an agent that changes Pylon is told (src/improve.js).
function improvePrompt(im) {
  return `[You change Pylon itself with the user (fixes, improvements, new things), on your topic. Other agents on this project do too, each in a copy of its own: before you update, pyl pylon sync, so you build on what they put in. Pylon is an Electron app; the folder you're in is your own copy of its source (git branch ${im.branch}), made from the Pylon the user is running (${improve ? improve.root.replace(os.homedir(), '~') : ''}, read-only to you). Start with its docs/ folder and the code around what you change. How:
1. Find out what's going on: pyl pylon state (the status of everything: connections, apps, tasks, agents, what needs the user), pyl agents <words> and pyl agents show <id> --steps (any agent or one-off job, in any workspace, with all it ran; yours: pyl agents show --steps), pyl pylon errors (what Pylon printed as errors lately). Other agents ask for changes here too: their messages come in as From <agent>; answer each with pyl agents message <its id> "…" once it's done (or why not).
2. Bring the copy up to date before you change it: pyl pylon sync.
3. Change the code here, the way it's already written (its style and comments; docs/DESIGN-SYSTEM.md for anything on screen). For a change the user will see, show a mockup first and wait for a yes.
4. Test it in a test Pylon run from your copy, with data of its own (none of the user's data, sign-ins or keys): pyl pylon help has the commands (test start, shot, text, click, eval, wait, do…). Use it as a person does, do the steps you already know in one command (test do), wait for words, never a sleep, and read text rather than a picture when the look isn't the question. After changing src/ (the main process): pyl pylon test restart. To show the user what changed, pick one or two of its pictures, name them Before and After, and put them under your answer with pyl show.
   Anything that opens pages or moves tabs (tabs, the panel beside a task, sign-ins, apps' pages): run the panel check too (pyl pylon help).
5. When it works, ask to put it in: pyl pylon update "<what it changes, in a line>". That asks the user; on yes it goes into the Pylon they use and to GitHub, and Pylon reopens. You get a note after, to check it started right. Never change the Pylon in use any other way.
6. To take one back: pyl pylon versions, then pyl pylon undo <id> (asks the user too).
Don't change src/boot.js: it brings Pylon back when an update doesn't start. Pylon's vault, keys and the user's data stay out of your reach here too.]`;
}
// After a restart: the update Pylon reopened with (or the one boot.js took back), told to the
// agent that asked for it, so it checks it.
function improveAfterStart() {
  const ok = global.pylonStarted ? global.pylonStarted() : null;
  const bad = improve ? improve.afterStart() : null;
  if (improve && improve.available()) PACKAGES.stood(improve.root);
  const m = bad || ok;
  if (!m || !m.task) return;
  const t = conns.task(m.task);
  if (!t) return;
  const id = String(m.to || '').slice(0, 7);
  const note = bad
    ? `[Pylon couldn't start with the update “${m.summary}” (${id}). ${m.how === 'failed' ? 'Going back failed too: tell the user, with what to run.' : `It went back to the version before (${m.how === 'reverted' ? `the update is reverted${m.pushedBack ? ' and that pushed' : ', not pushed yet'}` : 'reset'}).`} What went wrong:\n${m.why}\nFind out why in your copy (pyl pylon sync first), fix it, try it in the test copy, and ask to update again.]`
    : `[Pylon reopened with the update “${m.summary}” (${id})${m.pushed ? '' : ', not pushed to GitHub'}. Check it started right (pyl pylon errors, pyl pylon state), then tell the user in a line or two.]`;
  // The task may be at work already (the user wrote first): the note goes when that's done.
  const tell = (left) => {
    if ((taskRunners.get(t.id) || {}).busy) { if (left) setTimeout(() => tell(left - 1), 5000); return; }
    try { runTask(conns.task(t.id) || t, note, false, { text: bad ? `Pylon went back: “${m.summary}” didn't start.` : `Pylon reopened with “${m.summary}”.`, by: 'pylon', ...(bad ? { fresh: true } : {}) }); } catch (e) { console.error('Update note', e); }
  };
  tell(2000);
}
// pyl pylon: for the agents that change Pylon. Others ask for a change with pyl agents message pylon.
const IMPROVE_USAGE = `pyl pylon — for changing Pylon itself, by the agents on its project.

  pyl pylon state                            the status of everything
  pyl pylon errors [--n 80]                  what Pylon printed as errors lately
  pyl pylon log [--n 120] [--grep <words>]   what Pylon did lately, step by step (sign-ins, Chrome)
  pyl pylon report [<Mac>]                   why things go wrong on a connected Mac (pyl devices names them): its version,
                                             agents and tools, what failed in its tasks, crashes, its log; without a
                                             name, this one's. Long: > <file>, then search it. Its agents and tasks: pyl remote
  pyl pylon sync                             bring your copy up to date with the Pylon in use
  pyl pylon test start [--fresh] [--agents 12] [--show] | restart | stop | pages | logs [--n 80]
                                             the user doesn't see it; --show only for a test they take part in
  pyl pylon test shot <page> | window [--js "<js>"] [--width 1200 --height 820] [--large]
                                             a picture of a page, or of the whole window as it's seen, in
                                             Test pictures in your folder (the user doesn't see it). At
                                             most 1200 wide; --large: as big as it is
  pyl pylon test text <page>                 what the page says (quicker than a picture)
  pyl pylon test eval <page> "<js>"
  pyl pylon test wait <page> "<words>" | --js "<js>" [--for 10]
                                             until it shows them, or the js is true: never a sleep
  pyl pylon test do '<step>' '<step>' …      several steps at once, each as its own command:
                                             do 'click settings "Agents"' 'wait settings "Claude"' 'shot settings'
  pyl pylon test click <page> | window (<x> <y> | "<selector or words on it>") [--double] [--right]
  pyl pylon test hover <page> | window (<x> <y> | "<selector or words>")
  pyl pylon test key <page> | window "<keys>"  like Enter, Escape, Cmd+W, Shift+Tab (the menu's first, as on a Mac)
  pyl pylon test type <page> | window "<text>" into what has focus
                                             (real mouse and keys, as a person; window: where it lands)
  A page's JavaScript calls Pylon as its UI does: await window.browser.invoke('<command>', <arg>).
  Pylon's pyl works on the test copy with PYLON_DATA_DIR set to its data (test start says where).
  The panel check, after a change to what opens pages or moves tabs; every check must say ok:
    pyl pylon test eval index "api.invoke('test-pane', {task: '<task id>'})"
                                             the panel opens for the user's click and a page that needs
                                             them, never for the agent, and the user stays on the task
    pyl pylon test eval index "api.invoke('test-stay', {task: '<task id>', conn: '<a website connection>'})"
                                             an agent's clicks and pictures leave the user's screen and
                                             keyboard alone, wherever they are
  pyl pylon update "<what it changes>"       ask the user to put it in (and on GitHub); Pylon reopens
                                             A package it needs goes in with it: in your copy, rm node_modules
                                             (only a link), cp -Rc the Pylon in use's node_modules there, npm
                                             install <package>, and commit package-lock.json too. Not a new
                                             Electron: update says what to do then
  pyl pylon service [identity|payment|cloud <address>|off]
                                             where the Pylon account's services are, in the Pylon in use
                                             (docs/ACCOUNT.md); a change asks the user
  pyl pylon versions                         the latest changes in the Pylon in use
  pyl pylon undo <id>                        take one back (asks the user)`;
// What a connected Mac asks for (pyl pylon report, pyl remote): never without it showing here. Each is in the log;
// a word on the screen once an hour, as looking for a fault takes many.
const LOOKED = new Map();
function lookedBy(who, what) {
  trace('remote', `${who} read ${what}`);
  if (Date.now() - (LOOKED.get(who) || 0) > 3600000) { LOOKED.set(who, Date.now()); toast(`${who} is looking into this Pylon: its agents, tasks and log`); }
}
// The left panel as it's drawn there: whether it's there at all, how big, and what it says.
async function panelNow() {
  const v = SCR.here.run(() => ui);
  if (!v || v.webContents.isDestroyed()) return 'Pylon’s window has no panel now.';
  const js = `(() => { const s = document.getElementById('side'), r = s && s.getBoundingClientRect(); return { cls: document.body.className, state: typeof S !== 'undefined' && !!S, w: r && r.width, h: r && r.height, text: s ? s.innerText : '(no panel)' }; })()`;
  const p = await Promise.race([v.webContents.executeJavaScript(js), new Promise((r, no) => setTimeout(() => no(new Error('the page doesn’t answer')), 5000))]).catch((e) => ({ err: e.message }));
  const b = v.getBounds();
  return [`Window: ${win && !win.isDestroyed() ? `${win.isVisible() ? 'open' : 'hidden'}, ${win.getBounds().width}×${win.getBounds().height}` : 'none'} · its page: ${b.width}×${b.height}, ${path.basename(v.webContents.getURL().split('?')[0])}${v.webContents.isCrashed() ? ', CRASHED' : ''}${v.webContents.isLoading() ? ', loading' : ''}`,
    p.err ? `Couldn't be read: ${p.err}` : `Panel: ${Math.round(p.w)}×${Math.round(p.h)} · classes: ${p.cls || 'none'} · has its data: ${p.state ? 'yes' : 'NO'} · hidden: ${sideHidden() ? 'yes' : 'no'} · welcome: ${inWelcome() ? 'yes' : 'no'}\nIt says:\n${p.text || '(nothing)'}`].join('\n');
}
async function pylonRemote(who, argv) {
  if (argv[0] !== 'hi') lookedBy(who, argv.slice(0, 3).join(' ') || 'list');
  const r = argv[0] === 'panel' ? { out: REPORT.clean(await panelNow()), code: 0 } : REMOTE.look({ tasks: () => conns.tasks, wsName: (id) => (workspaces.list().find((w) => w.id === id) || { name: id }).name, state: () => pylonState(null), log: LOG, version: app.getVersion() }, argv);
  return { out: tools.redact(r.out), code: r.code };
}
// pyl remote, here: only for the agents that change Pylon.
async function remoteCmd(argv, ctx) {
  if (!buildsPylon(ctx.task && conns.task(ctx.task))) return { out: 'pyl remote is for the agents on the project that changes Pylon.', code: 3 };
  try { return await devices.remote(argv[0] || '', argv.slice(1)); } catch (e) { return { out: e.message, code: 1 }; }
}
async function pylonReport(who) {
  if (who) lookedBy(who, 'the report');
  return tools.redact(await REPORT.report({ log: LOG, version: `${app.getVersion()}${improve && improve.available() ? ' (from its source)' : ''}`, started: STARTED, state: () => pylonState(null, true), tasks: () => conns.tasks,
    env: async () => (await findClaude().catch(() => null) || {}).env || process.env,
    agents: async () => { const s = await agentStatus(), o = {}; for (const k of ['claude', 'codex', 'antigravity']) { const a = s[k] || {}; o[k] = { found: a.found, version: a.version, path: a.path, signedIn: !!(a.auth && a.auth.signedIn) }; } return o; } }));
}
// bare: for another Mac, without what tasks are called (it comes from what the user wrote).
function pylonState(im, bare) {
  const out = [];
  const head = (h) => out.push('', h);
  out.push(`Pylon ${app.getVersion()} · ${improve && improve.available() ? 'run from ' + improve.root.replace(os.homedir(), '~') : 'packaged'} · agent: ${settings.get('agent')}`);
  head('Workspaces:');
  for (const w of workspaces.list()) out.push(`  ${w.id}  ${w.name}${w.id === wsNow() ? '  (shown)' : ''}`);
  if (!bare) { head('AI plans, used:'); for (const l of usageLines()) out.push('  ' + l); } // (bare: a report, which goes to another Mac)
  head('Connections:');
  for (const c of conns.list().filter((x) => x.kind !== 'app')) out.push(`  ${c.id.padEnd(22)} ${c.kind.padEnd(4)} ${(c.state || 'unchecked').padEnd(9)} ${c.stateNote || ''}${c.kind !== 'app' ? `  [${wsOf(c).join(', ')}]` : ''}`);
  head('Apps:');
  for (const w of workspaces.list()) {
    try { for (const a of bundle(w.id).apps.list()) out.push(`  ${a.cmd.padEnd(16)} ${a.ok ? 'ok' : 'problems: ' + (a.problems || []).join('; ').slice(0, 200)}${a.page === false ? ' (tool)' : ''}  [${w.name}]`); } catch (e) { /* */ }
  }
  head('Tasks:');
  const by = {};
  for (const t of conns.tasks) by[t.status] = (by[t.status] || 0) + 1;
  out.push('  ' + Object.entries(by).map(([k, v]) => `${v} ${k}`).join(', '));
  for (const t of conns.tasks.filter((x) => ['running', 'needs', 'failed'].includes(x.status)).sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 20))
    out.push(`  ${t.id}  ${t.status.padEnd(8)} ${bare ? t.agent : (t.name || String(t.prompt || '').split('\n')[0]).slice(0, 70)}${t.error && !bare ? '  — ' + String(t.error).split('\n')[0].slice(0, 120) : ''}`);
  const w = conns.list().filter((c) => c.state === 'needs');
  if (w.length) { head('Needs the user:'); for (const c of w) out.push(`  ${c.name}: ${c.stateNote || 'needs you'}`); }
  head(`Errors lately: ${RECENT_ERRORS.length} (pyl pylon errors)`);
  if (im || improve) out.push(`Test copy: ${(im || improve).running() ? 'running' : 'not running'}`);
  return out.join('\n');
}
// pyl pylon test …: one step, or several (do '<step>' '<step>' …), as each turn of an agent costs seconds and a step hardly any.
const TEST_STEPS = new Set(['shot', 'eval', 'click', 'hover', 'key', 'type', 'wait', 'text', 'pages', 'logs', 'restart']);
async function testCmd(im, rest, t) {
  const [what, page, ...more] = rest;
  if (what === 'do') {
    const list = rest.slice(1).map(stepWords), bad = list.findIndex((a) => !TEST_STEPS.has(a[0]));
    if (!list.length) return { out: `pyl pylon test do 'click settings "Agents"' 'wait settings "Claude"' 'shot settings': each step in quotes, as the command after pyl pylon test.`, code: 64 };
    if (bad >= 0) return { out: `Nothing was done: step ${bad + 1} (“${rest[bad + 1]}”) can't be in do. Steps: ${[...TEST_STEPS].join(', ')}.`, code: 64 };
    const said = [];
    for (let i = 0; i < list.length; i++) {
      let r;
      try { r = await testCmd(im, list[i], t); } catch (e) { r = { out: e.message, code: 1 }; }
      said.push(`${i + 1}. ${String(r.out || '').trim().replace(/ pyl pylon test shot window to see what happened\.$/, '')}`);
      if (r.code) { if (i + 1 < list.length) said.push(`Stopped there: ${list.length - i - 1 === 1 ? 'the step after it wasn’t' : `the ${list.length - i - 1} steps after it weren’t`} done.`); return { out: said.join('\n'), code: r.code }; }
    }
    return { out: said.join('\n'), code: 0 };
  }
  const mflag = (k) => { const i = more.indexOf('--' + k); return i >= 0 ? more[i + 1] || '' : ''; };
  const plain = more.filter((a, i) => !a.startsWith('--') && !['--width', '--height', '--for'].includes(more[i - 1]));
  const ok = (out) => ({ out, code: 0 });
  // How many real agents may work in it at once (src/crowd.js); a restart keeps the number.
  const many = !/^(re)?start$/.test(what) ? -1 : rest.findIndex((x) => /^--agents(=|$)/.test(x)), agents = many < 0 ? undefined : rest[many].split('=')[1] || rest[many + 1] || '';
  if (agents !== undefined && !/^\d{1,3}$/.test(agents)) return { out: '--agents takes a number: pyl pylon test start --agents 12', code: 64 };
  if (what === 'start') return ok(await im.start(rest.includes('--fresh'), agents, rest.includes('--show')));
  if (what === 'restart') { im.stop(); return ok(await im.start(rest.includes('--fresh'), agents === undefined ? im.agents() : agents, rest.includes('--show') || im.shown())); }
  if (what === 'stop') return ok(await im.stopAll());
  if (what === 'pages') return ok(await im.pagesText());
  if (what === 'logs') { const i = rest.indexOf('--n'); return ok(im.logs(Number(i >= 0 && rest[i + 1]) || 80)); }
  if (what === 'shot') { const d = t.folder ? pylon.taskDir(t.id) : ''; return ok(await im.shot(page || 'home', mflag('js'), Number(mflag('width')) || 0, Number(mflag('height')) || 0, d, rest.includes('--large'))); }
  if (what === 'eval') { const out = await im.evaluate(page || 'home', more.filter((a) => !a.startsWith('--')).join(' ')); return { out, code: /^Error: /.test(out) ? 1 : 0 }; }
  if (what === 'text') return ok(await im.text(page || 'home'));
  if (what === 'wait') return ok(await im.waitFor(page || 'home', more.includes('--js') ? mflag('js') : plain.join(' '), { js: more.includes('--js'), secs: mflag('for') }));
  if (what === 'click' || what === 'hover') return ok(await im.click(page || 'window', plain, { hover: what === 'hover', right: more.includes('--right'), double: more.includes('--double') }));
  if (what === 'key') return ok(await im.key(page || 'window', plain.join(' ')));
  if (what === 'type') return ok(await im.type(page || 'window', plain.join(' ')));
  return { out: IMPROVE_USAGE, code: 64 };
}
// The user signs in at Identity's address, and pays at Payment's: another one is theirs to say yes to, whoever asks.
async function serviceCmd([name, to], ctx, who) {
  const all = () => Object.entries(settings.get('services')).map(([k, v]) => `${k}: ${v || 'not set'}`).join('\n');
  if (!name) return { out: all(), code: 0 };
  const at = to === 'off' ? '' : place(to);
  if (!Object.hasOwn(settings.get('services'), name) || (!at && to !== 'off')) return { out: 'pyl pylon service identity|payment|cloud <an https address, or one on this Mac>|off', code: 64 };
  if (settings.get('services')[name] === at) return { out: `It is already.\n${all()}`, code: 0 };
  const what = { identity: 'You sign in to your Pylon account there.', payment: 'Your Pylon account’s bills are paid there.', cloud: 'Agents rent websites and servers there.' }[name];
  const out = name === 'identity' && ACCOUNT.who() && 'You’re signed out on this Mac.';
  if (!await approve({ task: ctx.task, who, kind: 'danger', title: at ? `Use ${at} for your Pylon account` : `Stop using ${settings.get('services')[name]} for your Pylon account`, detail: [at && what, out].filter(Boolean).join(' '), yes: at ? 'Use it' : 'Stop using it' })) return { out: 'The user said no. Nothing was changed.', code: 2 };
  settings.set(`services.${name}`, at);
  return { out: all(), code: 0 };
}
async function pylonCmd(argv, who, ctx) {
  const [sub, ...rest] = argv;
  const flag = (k) => { const i = rest.indexOf('--' + k); return i >= 0 ? rest[i + 1] || '' : ''; };
  const words = (skip) => rest.filter((a, i) => !a.startsWith('--') && !skip.includes(rest[i - 1])).join(' ').trim();
  const t = ctx.task && conns.task(ctx.task);
  const im = improverOf(t);
  if (!t || !buildsPylon(t)) return { out: 'pyl pylon is for the agents on the project that changes Pylon. To ask for a change to Pylon: pyl agents message pylon "<what and why>"', code: 3 };
  if (!sub || /^(help|--help|-h)$/.test(sub)) return { out: IMPROVE_USAGE, code: 0 };
  if (ctx.crew && ['update', 'undo', 'service'].includes(sub)) return { out: 'Only the agent itself asks to update.', code: 3 };
  if (!im) return { out: 'This Pylon isn\'t run from its source, so it can\'t change itself.', code: 3 };
  try {
    if (sub === 'state' || sub === 'status') await usageRead(8000);
    if (sub === 'state' || sub === 'status') return { out: pylonState(im), code: 0 };
    if (sub === 'errors') return { out: RECENT_ERRORS.slice(-(Number(flag('n')) || 80)).join('\n') || 'No errors since Pylon started.', code: 0 };
    if (sub === 'log') { const g = flag('grep'); return { out: TRACE.filter((l) => !g || l.toLowerCase().includes(String(g).toLowerCase())).slice(-(Number(flag('n')) || 120)).join('\n') || 'Nothing traced since Pylon started.', code: 0 }; }
    if (sub === 'report') { const to = words([]); return { out: to ? await devices.report(to) : await pylonReport(''), code: 0 }; }
    if (sub === 'sync') return await im.sync();
    if (sub === 'service') return await serviceCmd(rest, ctx, who);
    if (sub === 'versions') return { out: await im.versions(), code: 0 };
    if (sub === 'update') return await im.update(words([]), ctx, who);
    if (sub === 'undo') return await im.undo(rest[0] || '', ctx, who);
    if (sub === 'test') { im.used(); try { return await testCmd(im, rest, t); } finally { im.used(); } }
  } catch (e) { return { out: e.message, code: 1 }; }
  return { out: IMPROVE_USAGE, code: 64 };
}

module.exports = { take,
  pylonPlaces, improvePrompt, improveAfterStart, panelNow, pylonRemote, remoteCmd, pylonReport, pylonCmd };
