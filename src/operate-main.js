'use strict';
const SCR = require('./screens');
const OP = require('./operate');
const crypto = require('crypto');
const { stepWords } = require('./pylon');
const SHUT = require('./shut');
const FAR = require('./signin-far');
const path = require('path');
const fs = require('fs');
// Handed in (main.js, give):
//   ai-main: agentName
//   asks-main: outside approveWhy
//   commands-main: command
//   devices-main: askedHere
//   ground: wsFor wsOfTask trace taskName cmdScope isTask kindOf sleep cap1
//   main: conns workspaces settingUp pylon
//   projects-main: projectOf projects
//   screen-main: screenWhose screenMay SEEN_KINDS screenShot
//   tabs-main: openSettings openTask
//   voice-main: viewLine
//   window-main: closeScreen openScreen
//   workspaces-main: usable ofPylon buildsPylon onPylon
let closeScreen, wsFor, agentName, outside, openScreen, conns, usable, workspaces, ofPylon, projectOf, projects, buildsPylon,
  wsOfTask, onPylon, settingUp, askedHere, trace, taskName, cmdScope, approveWhy, isTask, screenWhose, screenMay, SEEN_KINDS,
  viewLine, kindOf, sleep, cap1, openSettings, openTask, command, screenShot, pylon;
function take(o) {
  ({ closeScreen = closeScreen, wsFor = wsFor, agentName = agentName, outside = outside, openScreen = openScreen, conns = conns,
    usable = usable, workspaces = workspaces, ofPylon = ofPylon, projectOf = projectOf, projects = projects,
    buildsPylon = buildsPylon, wsOfTask = wsOfTask, onPylon = onPylon, settingUp = settingUp, askedHere = askedHere,
    trace = trace, taskName = taskName, cmdScope = cmdScope, approveWhy = approveWhy, isTask = isTask, screenWhose = screenWhose,
    screenMay = screenMay, SEEN_KINDS = SEEN_KINDS, viewLine = viewLine, kindOf = kindOf, sleep = sleep, cap1 = cap1,
    openSettings = openSettings, openTask = openTask, command = command, screenShot = screenShot, pylon = pylon } = o);
}

/* Pylon used by an agent as one more website (pyl web pylon …, src/operate.js): a window of its own, out of sight, in its workspace. It
   closes when it hasn't been used for a while. What it presses is judged where it's asked for (uiAsked). */
const uiPlaces = new Map(); // task id → its Place
const UI_IDLE = 4 * 60000; // (a window with its pages takes some 200 MB)
function uiShut(P) {
  if (uiPlaces.get(P.task) !== P) return;
  uiPlaces.delete(P.task); clearTimeout(P.timer); P.on = false;
  SCR.others.delete(P.id);
  closeScreen(P.screen);
}
function uiPlace(ctx, who) {
  let P = uiPlaces.get(ctx.task);
  const ws = wsFor(ctx);
  if (P && (P.ws !== ws || P.guest !== ctx.guest)) { uiShut(P); P = null; } // Assistant, in another workspace this time; or someone else's turn: what's open in it is for who had it opened
  if (!P) {
    P = new OP.Place('u' + crypto.randomBytes(4).toString('hex'), ctx.task, agentName(who));
    P.ws = ws; P.guest = ctx.guest;
    outside(() => { P.screen = new SCR.Screen(P.id, P); P.screen.ws = ws; SCR.others.set(P.id, P.screen); uiPlaces.set(P.task, P); openScreen(P.screen); });
  }
  P.who = who; P.ctx = ctx;
  uiRest(P);
  return P;
}
// (Not while a command goes on or a card waits: the yes is for a button in this window.)
function uiRest(P) { clearTimeout(P.timer); P.timer = setTimeout(() => (P.busy || P.waits ? uiRest(P) : uiShut(P)), UI_IDLE); }
// Is it the agent's own workspace's (a new agent, a name), or its own hook? As pyl agents new judges it.
function uiHere(P, cmd, a) {
  const t = conns.task(P.task), c = (id) => { const x = conns.get(String(id)); return !!x && usable(x, P.ctx); };
  if (cmd === 'agent-new') return !!workspaces.get(String(a.ws || '')) && String(a.ws) === P.ws && !(ofPylon(a.parent ? projectOf(conns.task(String(a.parent))) : projects().get(String(a.project || ''))) && !(t && buildsPylon(t)));
  if (cmd === 'project-new') return String(a.ws || '') === P.ws;
  // (The names of the project Pylon and its agents are in what those go by: free for them, else the user's yes.)
  if (cmd === 'project-rename') { const p = projects().get(String(a.id)); return !!p && p.ws === P.ws && (!ofPylon(p) || buildsPylon(t)); }
  if (cmd === 'row-task-rename') { const x = conns.task(String(a.id)); return !!x && wsOfTask(x) === P.ws && (!onPylon(x) || buildsPylon(t)); }
  if (cmd === 'conn-setup-go') { const x = conns.get(String(a)); return !!x && usable(x, P.ctx) && settingUp.stateOf(x) !== 'stopped'; } // (one that stopped: a click tells its agent to go on)
  return c(a.id);
}
// What a page in an agent's window asks of Pylon: on, refused, or put to the user first.
async function uiAsked(P, ch, e, cmd, arg) {
  if (ch === 'app') { P.no = 'An app’s own page is used with pyl apps play.'; return null; }
  const m = /^(account|cloud-pylon)-/.test(cmd) && ((P.ctx || {}).guest || (conns.task(P.task) || {}).turnOf) ? { no: 'The user’s Pylon account isn’t for a guest’s job.' } : OP.may(cmd, arg, (c, a) => uiHere(P, c, a));
  P.from = cmd;
  if (m.skip) return true;
  if (m.ok) return FAR.veil(await askedHere(ch, e, cmd, arg, true));
  // (What a page asks by itself, with nothing pressed, is only refused: no card for the user.)
  const press = P.press && Date.now() - P.press.at < 4000 ? P.press : null;
  trace('ui ' + P.task, m.no ? 'refused' : 'asks', cmd);
  if (m.no) { if (press) P.no = m.no; throw new Error('Not for an agent.'); }
  if (!press) throw new Error('Not for an agent.');
  if (!await uiYes(P, press, cmd, arg) || uiPlaces.get(P.task) !== P) throw new Error('Not without the user’s yes.');
  return FAR.veil(await askedHere(ch, e, cmd, arg, true));
}
// What a page asks for, for the card: whose it is, and the words in it that the page's fields didn't show.
function uiSays(arg, said) {
  const a = arg && typeof arg === 'object' ? arg : { id: arg }, id = String(a.id || ''), x = id && (conns.task(id) || conns.get(id) || projects().get(id) || workspaces.get(id));
  const more = Object.entries(a).filter(([k, v]) => typeof v === 'string' && v && !/^(id|key|kind|op|what|ws)$|pass|secret|token/i.test(k)).map(([k, v]) => { const y = v.length < 40 && (conns.task(v) || conns.get(v)); return y ? y.name : v.replace(/\s+/g, ' ').slice(0, 300); });
  return [x ? x.name || taskName(x) : ''].concat(more).filter((v) => v && !said.includes(v));
}
// One card for each press, however much it sets off. The yes is for exactly this, what's filled in too,
// and however the button was named (its ref changes): a late one lets nothing else through.
function uiYes(P, press, cmd, arg) {
  if (press.yes) return press.yes;
  P.waits++;
  const row = press.row && press.row !== press.label ? press.row : '', about = uiSays(arg, `${press.label}\n${row}`).concat(row, `In ${press.page}`).filter(Boolean).join('\n');
  const exact = JSON.stringify(cmd ? [cmd, arg, about] : ['press', press.label, about]);
  // (In the command that pressed it, as any card of one: it goes when the user stops the agent, and a yes after the
  // command has gone counts for the next try. SCR.outside: asked on the user's screen, not in this window.)
  return (press.yes = SCR.outside(() => cmdScope.run(P.scope, () => approveWhy({ kind: 'change', who: P.who, task: P.task, ask: `Press “${press.label || 'this'}” in Pylon?`, what: about, exact, yes: 'Press it', no: 'Don’t' }))).then((r) => { if (r !== 'allow') P.no = r === 'deny' ? 'The user said no to that. Don’t press it again.' : 'No answer from the user yet. That isn’t a no: press it again later.'; return r === 'allow'; }, () => false).finally(() => { P.waits--; }));
}
// The pages in it: the one in front, the one beside a conversation (s), and the left panel (p).
function uiPages(P, ctx) {
  const t = tabs.active, side = t && isTask(t) && pane && pane.open && pane.owner === t.id ? tabs.get(pane.tab) : null;
  // (Needs you: every workspace's questions, and they're put to the user.)
  const sees = (x) => { const w = screenWhose(x); if (/[?&]view=needs\b/.test(x.wc.getURL())) return ''; return w.kind === 'web' ? '' : screenMay(w, ctx) || (!w.conn && !SEEN_KINDS.has(w.kind) ? 'all' : ''); };
  return [t && { pre: '', wc: t.wc, t, line: viewLine(t), may: sees(t) }, side && !side.wc.isDestroyed() && { pre: 's', wc: side.wc, t: side, line: viewLine(side), may: sees(side) }, { pre: 'p', wc: ui.webContents, line: 'The left panel', may: 'all' }].filter(Boolean);
}
const uiRun = (p, ...a) => Promise.race([p.wc.executeJavaScriptInIsolatedWorld(1718, [{ code: OP.code(...a) }]).catch(() => null), new Promise((r) => setTimeout(r, 5000, null))]);
const uiRead = async (p, part) => (p.may ? await uiRun(p, 'read', p.pre, part) || '(still loading)' : p.t && kindOf(p.t) === 'web' ? 'A website: use it with pyl web.' : 'That page isn’t yours to see: another workspace’s, the user’s own questions, or an app’s own (pyl apps play).');
const UI_VERBS = ['open', 'read', 'text', 'find', 'do', 'click', 'type', 'select', 'key', 'scroll', 'screenshot', 'shot', 'wait', 'back', 'forward', 'reload', 'dialog', 'close'];
async function uiCmd(argv, who, ctx) {
  if (!ctx.task) return { out: 'pyl web pylon works in a task.', code: 64 };
  const steps = argv[0] === 'do' ? argv.slice(1).map(stepWords) : [argv.length ? argv : ['read']], bad = steps.find((x) => !UI_VERBS.includes(x[0]) || x[0] === 'do');
  if (!steps.length || bad) return { out: `${bad ? `pyl web pylon has no “${bad[0]}”. ` : ''}It takes: ${UI_VERBS.filter((x) => x !== 'shot').join(', ')} (pyl web help).`, code: 64 };
  if (steps[0][0] === 'close') { const P = uiPlaces.get(ctx.task); if (P) uiShut(P); return { out: 'Closed.', code: 0 }; }
  const P = uiPlace(ctx, who);
  if (P.busy) return { out: 'Your last pyl web pylon is still going on: one at a time.', code: 4 };
  P.busy = true; P.scope = cmdScope.getStore() || {};
  const gone = () => !!(ctx.signal && ctx.signal.aborted);
  try {
    return await outside(() => P.screen.run(async () => {
      if (steps.length === 1) return uiDo(P, steps[0], ctx);
      const said = [];
      for (const [i, x] of steps.entries()) {
        if (gone()) break;
        const r = await uiDo(P, x, ctx);
        said.push(`${i + 1}. ${r.out}`);
        if (r.code) { if (i + 1 < steps.length) said.push(`Stopped there: ${steps.length - i - 1} not done.`); return { out: said.join('\n'), code: r.code }; }
      }
      return { out: said.join('\n'), code: 0 };
    }));
  } finally { P.busy = false; P.press = null; uiRest(P); }
}
async function uiDo(P, argv, ctx) {
  const verb = argv[0] === 'shot' ? 'screenshot' : argv[0], flags = argv.filter((x) => /^--/.test(x)), a = argv.slice(1).filter((x) => !/^--/.test(x)), has = (f) => flags.includes(f);
  const okFlags = { read: ['--interactive', '--panel'], click: ['--menu'], type: ['--clear', '--submit'], screenshot: ['--panel', '--full'] }[verb] || [], odd = flags.find((x) => !okFlags.includes(x));
  if (odd) return { out: `pyl web pylon ${verb} has no ${odd}.`, code: 64 };
  const settle = async () => { // what was pressed has gone through: nothing loads, no question waits
    await sleep(350);
    let told = false;
    for (let i = 0; P.waits || (i < 40 && tabs.active && tabs.active.wc.isLoading()); i++) { if (P.waits && !told) { told = true; if (ctx.onWait) ctx.onWait('approval'); } await sleep(150); if (P.waits) i = 0; }
    if (told && ctx.onResume) ctx.onResume();
    await sleep(150);
  };
  const bare = (s) => s.replace(/ \[ref_\w+\]/, ''); // (a page drawn again numbers its buttons anew)
  const shown = async (was) => {
    const out = [];
    if (P.no) { out.push(P.no); P.no = ''; }
    if (P.menu) out.push(`A menu is open (click "<line>" picks one, key Escape closes it):\n${OP.lines(P.menu.items).map((x) => `- ${x.say}${x.e === false ? ' (off limits now)' : ''}${x.c ? ' (on)' : ''}`).join('\n')}`);
    if (P.box) out.push(`Pylon asks: ${P.box.d.message || ''}${P.box.d.detail ? `\n${P.box.d.detail}` : ''}\nAnswers: ${(P.box.d.buttons || ['OK']).join(' | ')} (click "<answer>", or dialog cancel)`);
    for (const p of uiPages(P, ctx)) {
      if (p.pre === 'p' && !(was && was.has(p.wc.id))) continue; // (the panel only when something in it was pressed)
      const now = await uiRead(p), before = was && was.get(p.wc.id), url = p.wc.getURL(), same = before && before.url === url;
      if (same) {
        const l = now.split('\n'), b = before.text.split('\n'), had = new Set(b.map(bare)), hasNow = new Set(l.map(bare)), add = l.filter((x) => !had.has(bare(x))), gone = b.map(bare).filter((x) => !hasNow.has(x));
        if (!add.length && !gone.length) { if (!P.menu && !P.box) out.push(`${cap1(p.line)}: nothing changed, so far.`); continue; }
        if (add.length <= 40) { out.push(`${cap1(p.line)}, what changed:${add.length ? `\n${add.join('\n')}` : ''}${gone.length ? `\nGone: ${gone.slice(0, 8).join('  |  ')}` : ''}`); continue; }
      }
      out.push(`${cap1(p.line)}:\n${now.length > 9000 ? `${now.slice(0, 3000)}\n… (${now.length - 9000} characters: find "<words>" gives the part around them)\n${now.slice(-6000)}` : now}`);
    }
    return out.join('\n\n');
  };
  const look = async () => { const m = new Map(); for (const p of uiPages(P, ctx)) m.set(p.wc.id, { url: p.wc.getURL(), text: await uiRead(p) }); return m; };
  if (verb === 'open') {
    const at = /^([a-z]+)(?:\/(.+))?$/i.exec(a.join(' ').replace(/^browser:\/\//, '').replace(/^\/+|\/+$/g, '')) || [], k = String(at[1] || '').toLowerCase(), name = at[2] || '';
    if (k === 'settings') openSettings(name.toLowerCase());
    else if (k === 'agent') { const t = conns.tasks.find((x) => !x.archived && (x.id === name || x.name === name) && screenMay({ kind: 'task', ws: wsOfTask(x), every: !!x.assistant, mine: x.id }, ctx)); if (!t) return { out: `No agent “${name}” in this workspace: pyl agents.`, code: 64 }; openTask(t.id); }
    else if (k === 'connection') { const c = name && conns.find(name); if (!c || !screenMay({ conn: c.id }, ctx)) return { out: `No connection “${name}” in this workspace: pyl list.`, code: 64 }; tabs.open(`browser://connection/?id=${encodeURIComponent(c.id)}`); }
    else if (['connections', 'apps'].includes(k) && !name) await command('show-src', { connections: 'allconns', apps: 'allapps' }[k]);
    else return { out: 'pyl web pylon open settings[/<section>] | connections | apps | agent/<name> | connection/<id>', code: 64 };
    await settle();
    if (k === 'settings' && name) return { out: `Settings › ${cap1(name)}:\n${await uiRead(uiPages(P, ctx)[0], name.toLowerCase())}`, code: 0 };
    return { out: await shown(), code: 0 };
  }
  // Keys one after the other: each is a press of its own, on what has the keyboard by then.
  const keys = verb === 'key' ? a.join(' ').split(/\s+/).filter(Boolean) : [];
  if (keys.length > 1) { let r; for (const k of keys) { r = await uiDo(P, ['key', k], ctx); if (r.code) break; } return r; }
  await settle();
  const main = uiPages(P, ctx)[0], panel = uiPages(P, ctx).find((x) => x.pre === 'p');
  if (verb === 'read' || verb === 'text') {
    if (!has('--panel') && !has('--interactive') && verb === 'read') return { out: await shown(), code: 0 };
    const t = await uiRead(has('--panel') ? panel : main);
    return { out: verb === 'text' ? t.split('\n').map((x) => x.replace(/^\s*- \w+ "(.*)" \[ref_\w+\].*$/, '$1')).join('\n') : has('--interactive') ? t.split('\n').filter((x) => /\[ref_/.test(x)).join('\n') : t, code: 0 };
  }
  if (verb === 'find') {
    const q = a.join(' ').toLowerCase(), l = [];
    if (!q) return { out: 'pyl web pylon find "<words>"', code: 64 };
    for (const p of uiPages(P, ctx)) { const t = (await uiRead(p)).split('\n').filter((x) => x.toLowerCase().includes(q)); if (t.length) l.push(`${cap1(p.line)}:\n${t.slice(0, 30).join('\n')}`); }
    return l.length ? { out: l.join('\n'), code: 0 } : { out: `Nothing here says “${a.join(' ')}”.`, code: 1 };
  }
  if (verb === 'wait') {
    const q = a.join(' ').toLowerCase();
    if (!q) return { out: 'pyl web pylon wait "<text>"', code: 64 };
    for (const end = Date.now() + 30000; Date.now() < end && !(ctx.signal && ctx.signal.aborted); await sleep(400)) for (const p of uiPages(P, ctx)) if ((await uiRead(p)).toLowerCase().includes(q)) return { out: `“${a.join(' ')}” is there.`, code: 0 };
    return { out: `“${a.join(' ')}” didn’t come in 30 seconds.`, code: 6 };
  }
  if (verb === 'screenshot') {
    const p = has('--panel') ? panel : main;
    if (!p || !p.may) return { out: p ? await uiRead(p) : 'Nothing is open.', code: 77 };
    await uiRun(p, 'marks', p.pre); await sleep(80);
    let img;
    if (p.t) img = await screenShot(p.t);
    else { await SHUT.draws(SCR.here.win); const i = await p.wc.capturePage().catch(() => null), r = i && !i.isEmpty() && i.getSize(); img = r ? i.crop({ x: 0, y: 0, width: Math.min(r.width, Math.round(r.width * 340 / P.size[0])), height: r.height }).toPNG() : null; } // (its layer is as wide as the window)
    await uiRun(p, 'unmark');
    if (!img) return { out: 'The page couldn’t be pictured: pyl web pylon read says what’s on it.', code: 1 };
    const dir = path.join(pylon.taskDir(ctx.task), 'Shots'), f = path.join(dir, `Pylon ${Date.now().toString(36)}.png`);
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, img, { flag: 'wx' });
    return { out: `${cap1(p.line)}: ${f}\nRead that file to see it. Each button has its ref on it (12: ref_12).`, code: 0 };
  }
  P.no = '';
  if (['back', 'forward', 'reload'].includes(verb)) { await command(verb); await settle(); return { out: await shown(), code: 0 }; }
  const was = await look(), first = String(a[0] || ''), low = first.toLowerCase(), page = main ? main.line : 'Pylon', dialogNo = verb === 'dialog' && low !== 'ok';
  if (P.box && (verb === 'click' || verb === 'dialog')) {
    const b = P.box.d.buttons || ['OK'], no = P.box.d.cancelId || 0, i = verb === 'dialog' ? (dialogNo ? no : b.findIndex((x, n) => n !== no || b.length === 1)) : b.findIndex((x) => x.toLowerCase() === low);
    if (i < 0) return { out: `Answer it first: ${b.join(' | ')}.`, code: 64 };
    P.press = { at: Date.now(), label: b[i], row: P.box.d.message || '', page };
    if (i !== no && !P.box.yes && !await uiYes(P, P.press)) return { out: await shown(was), code: 3 };
    P.press.at = Date.now();
    if (P.box) P.box.done(i);
  } else if (verb === 'dialog') return { out: 'Nothing is asked now.', code: 1 };
  else if (P.menu && verb === 'key' && low === 'escape') { P.menu.done(null); return { out: 'Closed the menu.', code: 0 }; }
  else if (P.menu && verb === 'click') {
    const x = OP.lines(P.menu.items).find((y) => y.say.toLowerCase() === low || y.l.toLowerCase() === low);
    if (!x || x.e === false || x.s) return { out: x ? `“${x.say}” can’t be picked.` : `The menu has no “${first}”.\n${await shown(was)}`, code: 64 };
    P.press = { at: Date.now(), label: x.l, row: P.last, page };
    // (A page's own ⋯ only tells the page which line it was: what the page does with it is judged then.)
    if (P.menu.from !== 'frame-act' && !OP.mayPick(x.l)) { if (!await uiYes(P, P.press)) { if (P.menu) P.menu.done(null); return { out: await shown(was), code: 3 }; } P.yes = Date.now(); }
    P.press.at = Date.now();
    if (P.menu) P.menu.done(x.path);
  } else {
    const need = { click: 1, type: 2, select: 2, key: 1, scroll: 0 }[verb];
    if (a.length < need) return { out: `pyl web pylon ${verb} ${{ click: '<ref|"text">', type: '<ref|"field"> "<text>"', select: '<ref|"field"> "<option>"', key: '"<keys>"' }[verb]}`, code: 64 };
    const n = /^ref_([sp]?)\d+$/.exec(first), on = verb === 'key' || verb === 'scroll';
    const at = uiPages(P, ctx).find((x) => x.wc.id === P.at) || main; // (keys go where the last click went, a menu of the left panel too)
    let r = null;
    P.press = { at: Date.now(), label: '', row: '', page };
    for (const p of uiPages(P, ctx).filter((x) => x.may && (on ? x.wc.id === at.wc.id : !n || x.pre === n[1]))) {
      r = await uiRun(p, verb, on ? a.join(' ') || 'down' : first, verb === 'click' ? has('--menu') : a.slice(1).join(' '), { clear: has('--clear'), submit: has('--submit') });
      if (r && !r.none) { P.at = p.wc.id; if (p.pre !== 'p') was.delete(ui.webContents.id); break; }
      if (r && /^\d+ here say/.test(r.none)) break;
    }
    if (!r || r.none) return { out: r ? r.none : 'The page didn’t answer: read it again.', code: 1 };
    Object.assign(P.press, { label: r.label, row: r.row, page: was.has(ui.webContents.id) ? 'the left panel' : page }); P.last = r.row || r.label;
  }
  await settle();
  const no = !!P.no;
  return { out: await shown(was), code: no ? 3 : 0 };
}

module.exports = { take,
  uiAsked, uiCmd };
