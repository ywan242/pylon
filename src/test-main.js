'use strict';
const { app, nativeImage, webContents, Menu } = require('electron');
const MENUBAR = require('./menubar');
const SHUT = require('./shut');
const SCR = require('./screens');
const { inWs } = require('./connections');
const KN = require('./kinds');
const ACCOUNT = require('./account-main');
const crypto = require('crypto');
// Handed in (main.js, give):
//   agents-main: pieces
//   ai-main: setTestAuth agentStatus aiClear aiView
//   aiusage-main: usageAnew
//   asks-main: quiet signWaits askUser othersBusy
//   cli-main: checkSetup
//   commands-main: pylContext
//   ground: TRACE writeJson sendPages wsOfTask kindOf isTask param cmdScope pushState
//   improve-main: panelNow pylonReport
//   layout-main: showTab paneNow
//   made-main: openDesign openNote
//   main: devices conns pylon apps
//   run-main: wireTask lastTurn
//   sites-main: ensureWebTab
//   state-main: atWork
//   tabs-main: openTask showSource
//   talk-main: talkLook
//   window-main: setTestQuit askQuit frameBg
//   workspaces-main: bundle turnKeys
let devices, TRACE, panelNow, pieces, writeJson, setTestQuit, askQuit, quiet, atWork, pylonReport, setTestAuth, agentStatus,
  sendPages, checkSetup, aiClear, conns, wireTask, lastTurn, aiView, openTask, bundle, wsOfTask, ensureWebTab, signWaits,
  showTab, openDesign, pylon, apps, kindOf, showSource, isTask, param, openNote, cmdScope, pylContext, turnKeys, paneNow,
  askUser, othersBusy, frameBg, usageAnew, talkLook, pushState;
function take(o) {
  ({ devices = devices, TRACE = TRACE, panelNow = panelNow, pieces = pieces, writeJson = writeJson, setTestQuit = setTestQuit,
    askQuit = askQuit, quiet = quiet, atWork = atWork, pylonReport = pylonReport, setTestAuth = setTestAuth,
    agentStatus = agentStatus, sendPages = sendPages, checkSetup = checkSetup, aiClear = aiClear, conns = conns,
    wireTask = wireTask, lastTurn = lastTurn, aiView = aiView, openTask = openTask, bundle = bundle, wsOfTask = wsOfTask,
    ensureWebTab = ensureWebTab, signWaits = signWaits, showTab = showTab, openDesign = openDesign, pylon = pylon, apps = apps,
    kindOf = kindOf, showSource = showSource, isTask = isTask, param = param, openNote = openNote, cmdScope = cmdScope,
    pylContext = pylContext, turnKeys = turnKeys, paneNow = paneNow, askUser = askUser, othersBusy = othersBusy,
    frameBg = frameBg, usageAnew = usageAnew, talkLook = talkLook, pushState = pushState } = o);
}

// What's on screen, bottom to top: { v, b: its place in the window }, with the views laid over another one.
const viewsIn = (of, x, y) => of.children.filter((v) => (typeof v.getVisible !== 'function' || v.getVisible()) && v.webContents && !v.webContents.isDestroyed())
  .flatMap((v) => { const o = v.getBounds(), b = { x: x + o.x, y: y + o.y, width: o.width, height: o.height }; return [{ v, b }].concat(viewsIn(v, b.x, b.y)); });
const shownWin = () => (devices && devices.there ? devices.there.win : win);
const viewsInOrder = () => viewsIn(shownWin().contentView, 0, 0);
async function testCommand(cmd, arg) {
  // Pylon held up for a while, as by heavy work: what the window does meanwhile (its menus, a click).
  if (cmd === 'test-log') return TRACE.filter((l) => !arg || l.includes(String(arg))).slice(-60); // what pyl pylon log shows of the Pylon in use
  if (cmd === 'test-panel') return panelNow();
  if (cmd === 'test-pieces') return pieces.look(Date.now() + (Number((arg || {}).later) || 0)); // who goes off the list, as if it were so much later
  if (cmd === 'test-shut') {
    // The window closed and open again, the menu bar, ⌘Q: { do: 'close' | 'dock' | 'press' (label) | 'quit' (answer) | 'login' (status) | 'off' (macOS shuts down) }. → how it stands
    const a = arg || {}, asks = [];
    if (a.do === 'close') shownWin().close();
    if (a.do === 'dock') app.emit('activate', {}, false);
    if (a.do === 'press') MENUBAR.press(String(a.label));
    if (a.do === 'login') SHUT.pretend(String(a.status));
    // Opt in for this process only. Restart returns to the previous AI, including any saved stand-in.
    if (a.do === 'replay') {
      const file = require.resolve('../scripts/replay-claude');
      require('fs').accessSync(file, require('fs').constants.X_OK);
      const old = process.env.CLAUDE_PATH;
      process.env.CLAUDE_PATH = file;
      const c = await require('./claude').findClaude(true);
      if (c.path === file) return { replay: true };
      if (old === undefined) delete process.env.CLAUDE_PATH;
      else process.env.CLAUDE_PATH = old;
      await require('./claude').findClaude(true);
      throw new Error('Could not start Claude replay');
    }
    if (a.do === 'ai') { process.env.CLAUDE_PATH = String(a.path); writeJson('stand-in.json', { claude: String(a.path) }); await require('./claude').findClaude(true); } // (a stand-in for the AI, also after a restart: src/crowd.js)
    if (a.do === 'quit') { setTestQuit(async (w) => { asks.push(w); return a.answer === 'quit'; }); await askQuit(); setTestQuit(null); }
    if (a.do === 'off') { require('electron').powerMonitor.emit('shutdown'); app.quit(); }
    await new Promise((r) => setTimeout(r, 300));
    return { shut: SHUT.is, visible: shownWin().isVisible(), menubar: MENUBAR.now(), asks, quiet: await quiet(), long: SHUT.long(), atWork: atWork() };
  }
  if (cmd === 'test-remote') return devices.remote(...(Array.isArray(arg) ? [arg[0], arg.slice(1)] : ['', []])); // as pyl remote does
  if (cmd === 'test-report') return arg ? devices.report(String(arg)) : pylonReport(''); // as pyl pylon report does
  // The screens of a Pylon in the cloud with made-up words, for a picture: { page: cloud-page.js's view(), side: its side() }. null ends it.
  // The pages the account and its cloud would have opened in the user's browser, for the test to go to itself.
  if (cmd === 'test-opened') return ACCOUNT.opened.slice();
  if (cmd === 'test-cloud') { ACCOUNT.play(arg || null); sendPages('account', null); pushState(); devices.placed(); devices.phones.cloud(); return true; }
  // A pyl command as that agent's own, without an AI to write it: {task, argv} → { out, code }. Its cards are in its conversation as ever.
  if (cmd === 'test-pyl') { const t = conns.task(String(arg.task)); return cmdScope.run({ prompts: new Set(), task: t.id }, () => pylon.command(arg.argv, Object.assign(pylContext({ agent: 'Claude Code', task: t.id, turn: turnKeys.get(t.id) }), { userTask: true }))); }
  if (cmd === 'test-pay') return require('./account-main').pay({ play: String(arg || 'card') }); // the trial's pretend card: put in, or refused
  if (cmd === 'test-hold') { const until = Date.now() + Math.min(5000, Number(arg) || 1000); while (Date.now() < until); return true; }
  if (cmd === 'test-fake-ai') {
    // How much of its plan is used, as ai-usage.js would say it: {claude: {plan: 'Max', windows: [{name: 'week', used: 91, resets: …}], full: false, until: 0}}.
    // Shown as signed out: {claude: false, codex: false, antigravity: false}; null shows them as they are.
    setTestAuth(arg || null); usageAnew(); await talkLook();
    const st = await agentStatus();
    sendPages('status', st);
    checkSetup();
    return { claude: st.claude.auth.signedIn, codex: st.codex.auth.signedIn, antigravity: st.antigravity.auth.signedIn };
  }
  if (cmd === 'test-ai') {
    // The AI's trouble, faked: a turn of the task that ends on this error, as its runner would say it
    // (pyl pylon test eval index "api.invoke('command', 'test-ai', {task, text})"). {clear: agent} ends it.
    if (arg && arg.clear) { aiClear(String(arg.clear)); return { ok: true }; }
    const id = String((arg && arg.task) || ''), task = conns.task(id);
    if (!task) return { error: 'No task ' + id };
    const r = new (require('events').EventEmitter)();
    wireTask(id, r);
    if (!lastTurn.has(id)) lastTurn.set(id, String(arg.turn || 'Say hello in one line.'));
    conns.updateTask(id, { status: 'running', turnAt: Date.now() });
    r.emit('item', { kind: 'note', tone: 'error', text: String(arg.text || '') });
    r.emit('item', { kind: 'done', isError: true });
    r.emit('item', { kind: 'end' });
    return { status: conns.task(id).status, ai: aiView() };
  }
  if (cmd === 'test-pane') {
    // What's opened for a task (a page waiting on the user, a design, a note) must land beside it,
    // its panel opening, wherever it was: run before an update (pyl pylon test eval index
    // "api.invoke('command', 'test-pane', {task: '<id>'})"). Each: the panel hidden first.
    const id = String((arg && arg.task) || '');
    const task = conns.task(id);
    if (!task) return { error: 'No task ' + id };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    openTask(id);
    await wait(1200);
    let a = tabs.active;
    const out = [];
    // want: does the panel open for it?
    const check = async (name, open, want, ms) => {
      a.wc.send('page:pane', { act: 'hide' });
      await wait(700);
      let t = null;
      try { t = await open(); } catch (e) { out.push({ name, ok: false, error: e.message }); return; }
      if (!t) { out.push({ name, ok: false, error: 'nothing to open' }); return; }
      await wait(ms || 1500);
      const beside = !!(pane && pane.open && pane.owner === a.id && pane.tab === t.id), dot = await a.wc.executeJavaScript("(document.querySelector('.pdot') || {}).className || ''");
      out.push({ name, ok: tabs.active === a && (want ? beside : !(pane && pane.open) && /new/.test(dot)), beside, dot, stayedOnTask: tabs.active === a });
    };
    const B = bundle(wsOfTask(task)), step = (cmd) => conns.updateTask(id, { steps: conns.task(id).steps.concat([{ kind: 'cmd', cmd, state: 'ok', at: Date.now() }]) }), steps0 = task.steps, status0 = task.status;
    const d = B.designs && B.designs.list()[0], n = B.notes && B.notes.list()[0], agent = (fn) => SCR.outside(fn);
    try {
      await check('a page that needs the user', async () => {
        const c = conns.list().find((x) => x.kind === 'web' && inWs(x, wsOfTask(task)));
        if (!c) return null;
        const t = await ensureWebTab(c);
        signWaits.set(id, { id: 'test', card: { title: 'A test', detail: '', buttons: [] }, key: { tab: t.id, name: c.name } });
        conns.updateTask(id, { status: 'needs', waiting: 'sign-in' });
        agent(() => showTab(t, id));
        return t;
      }, true);
      signWaits.drop(id, 'test'); conns.updateTask(id, { status: status0, waiting: '' }); sendPages('tasks', null);
      await wait(900);
      out.push({ name: 'shut again once it’s done', ok: !(pane && pane.open) });
      if (d) await check('a design the agent opened', async () => { step(`pyl designs open "${d.item}"`); return agent(() => openDesign(d.item, { task: id, ws: B.id })); }, false);
      // Asked for: in front, whichever kind it is.
      for (const k of KN.KINDS) { const x = k.list(k.of(B))[0]; if (x) await check(`${/^[aeiou]/i.test(k.name) ? 'an' : 'a'} ${k.name.toLowerCase()} the user asked the agent to open`, () => agent(async () => { const r = await pylon.command([k.app === 'sheets' ? 'sheet' : k.app || 'apps', 'open', x.item, '--asked'], { who: task.name, task: id, onWait() {}, onResume() {} }); if (r.code) throw new Error(r.out);
        for (let n = 0; n < 30 && !(pane && pane.open && pane.tab); n++) await wait(100);
        const t = pane && pane.open && tabs.get(pane.tab), is = t && (k.kind === 'app' ? apps.hostOf(t.wc.getURL() || t.wanted) === x.item : kindOf(t) === (k.page || { event: 'calendar', doc: 'file' }[k.kind]));
        if (!is) throw new Error(t ? 'another page: ' + t.wc.getURL() : 'not in front');
        return t;
      }), true, 300); }
      // Asked for while the user is elsewhere: in front when they come back, their screen left alone till then.
      if (n) for (const [shut, unsaid] of [[false], [true], [true, true]]) {
        const name = `a note asked for while the user is elsewhere${shut ? ', its conversation not open' : ''}${unsaid ? ', by a script' : ''}`;
        a.wc.send('page:pane', { act: 'hide' });
        await wait(700);
        showSource('allapps'); await wait(700);
        const on = tabs.active, old = tabs.all().find((x) => isTask(x) && param(x, 'id') === id);
        if (shut && old) tabs.close(old.id);
        const item = KN.kindOf('note').list(B.notes)[0].item;
        if (unsaid) { conns.updateTask(id, { steps: [] }); step('node open.js'); } else step(`pyl notes open "${item}" --asked`);
        const r = await agent(() => pylon.command(['notes', 'open', item, '--asked'], { who: task.name, task: id, onWait() {}, onResume() {} }));
        await wait(700);
        const stayed = tabs.active === on;
        openTask(id); await wait(1800);
        const t = pane && pane.open && pane.owner === tabs.active.id && tabs.get(pane.tab);
        a = tabs.active;
        out.push({ name, ok: !r.code && stayed && !!t && kindOf(t) === 'note', stayed, beside: t ? t.wc.getURL() : '', ...(r.code ? { error: r.out } : {}) });
      }
      if (d) await check('a design the user clicked', async () => SCR.here.run(() => openDesign(d.item, { task: id, ws: B.id })), true);
      if (n) await check('a note the user clicked', async () => SCR.here.run(() => openNote(n.rel, { task: id, ws: B.id })), true);
    } finally { signWaits.drop(id, 'test'); conns.updateTask(id, { steps: steps0, status: status0, waiting: '' }); }
    return { ok: out.every((x) => x.ok), checks: out };
  }
  if (cmd === 'test-stay') {
    // An agent's commands on a website (open, scroll, click, a picture) must leave what's on screen
    // alone, whichever page that is, and still work. {task, conn}: a task, a web connection.
    const id = String((arg && arg.task) || ''), c = conns.get(String((arg && arg.conn) || ''));
    if (!conns.task(id) || !c || c.kind !== 'web') return { error: 'Give a task and a website.' };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const run = (...argv) => cmdScope.run({ prompts: new Set(), task: id }, () => pylon.command(['web', c.id, ...argv], Object.assign(pylContext({ agent: 'Claude Code', task: id, turn: turnKeys.get(id) }), { userTask: true })));
    const out = [];
    const before = conns.task(id).steps;
    conns.updateTask(id, { steps: before.concat([{ kind: 'cmd', cmd: `pyl web ${c.id} open`, state: 'ok', at: Date.now() }]) }); // the site is one of its pages, as when its agent runs it
    const places = [['the Apps page', () => showSource('allapps')], ['the Connections page', () => showSource('allconns')], ['its task, panel closed', async () => { openTask(id); await wait(1200); tabs.active.wc.send('page:pane', { act: 'hide' }); }], ['its task, panel open', async () => { openTask(id); await wait(600); tabs.active.wc.send('page:pane', { act: 'show' }); }]];
    for (const [name, go] of places) {
      await go(); await wait(1200);
      const on = tabs.active;
      on.wc.focus(); await wait(200);
      let moved = '', stole = 0, worked = true;
      const t = await ensureWebTab(c);
      const eye = setInterval(() => { if (tabs.active !== on) moved = moved || tabs.active.wc.getURL(); if (t.wc.isFocused()) stole++; }, 20);
      const said = {};
      for (const argv of [['open', c.url], ['scroll', 'down'], ['screenshot'], ['click', 'Opens a new tab']]) {
        if (argv[0] === 'click') await t.wc.executeJavaScript("{ const a = document.createElement('a'); a.href = location.href; a.target = '_blank'; a.textContent = 'Opens a new tab'; a.style = 'position:fixed;left:40px;top:40px;background:#fff;z-index:99999'; document.body.append(a); } 0");
        const r = await run(...argv); if (r.code) worked = false; said[argv[0]] = `${r.code} ${String(r.out).split('\n')[0].slice(0, 160)}`; if (argv[0] === 'screenshot') said.px = (() => { try { const i = nativeImage.createFromPath(r.file); const b = i.toBitmap(); return `${i.getSize().width}x${i.getSize().height}, ${new Set(Array.from({ length: 4000 }, (_, k) => b.readUInt32LE(4 * Math.floor(k * b.length / 16000)))).size} colors`; } catch (e) { worked = false; return e.message; } })(); }
      const pop = tabs.all().find((x) => x.opener === t);
      if (!pop) worked = false;
      const pv = paneNow(), beside = !!pv && (pv === t || pv === pop);
      if (pop) { tabs.close(pop.id); await wait(300); }
      clearInterval(eye);
      out.push({ name, ok: !moved && !stole && worked && beside === /panel open/.test(name), moved, stole, beside, newTab: !!pop, said });
    }
    conns.updateTask(id, { steps: before });
    return { ok: out.every((x) => x.ok), checks: out };
  }
  if (cmd === 'test-countdown') {
    // Update Pylon's card with its countdown, on a task, updating nothing: shows how it went.
    const id = String((arg && arg.task) || '');
    if (!conns.task(id)) return { error: 'No task ' + id };
    if (arg.blur) win.blur();
    global.testWaits = arg.waits || '';
    if (arg.waits) setTimeout(() => { global.testWaits = ''; }, 6000);
    const was = conns.task(id).status;
    conns.updateTask(id, { status: 'running' }); // a card shows on a task that's working
    return askUser({ task: id, who: 'Claude Code', question: 'A test of the countdown.\nUpdate Pylon now? It goes to GitHub too, and Pylon reopens.', options: [{ label: 'Update Pylon' }, { label: 'Not yet' }],
      // front: as if its window were in front, so a test needn't take the keyboard from the user.
      auto: { ms: Number(arg.ms) || 30000, pick: 'Update Pylon', ...(arg.front ? { seen: () => !!tabs.active && kindOf(tabs.active) === 'task' && param(tabs.active, 'id') === id } : {}), waits: () => String(global.testWaits || '') || othersBusy(id) } }).finally(() => conns.updateTask(id, { status: was }));
  }
  if (cmd === 'test-home-gone') {
    // As if the home went without a word and started again after a while: its pages have new numbers.
    const H = devices.home;
    if (arg && arg.quit) { await H.quit(); H.quitting = false; } // as it quits: it says so
    for (const s of [...H.seats.values()]) { s.link.end(); H.left(s); if (s.screen) H.o.gone(s); }
    H.seats.clear();
    H.boot = crypto.randomBytes(8).toString('hex');
    setTimeout(() => { for (const d of devices.data.devices) H.add(d); }, Number(arg && arg.ms) || 4000);
    return true;
  }
  if (cmd === 'test-window') {
    // The window's views, bottom to top, each with its place and a picture of it.
    if (arg && arg.w && arg.h) { shownWin().setContentSize(Math.round(arg.w), Math.round(arg.h)); await new Promise((r) => setTimeout(r, 500)); }
    const [w, h] = shownWin().getContentSize();
    const parts = [];
    for (const { v, b } of viewsInOrder()) {
      if (b.width < 1 || b.height < 1) continue;
      try { parts.push(Object.assign({ url: v.webContents.getURL(), img: (await v.webContents.capturePage()).toDataURL() }, b)); } catch (e) { /* closed meanwhile */ }
    }
    return { w, h, bg: frameBg(), parts };
  }
  if (cmd === 'test-at') {
    // The view on top at a point of the window, and the point in it.
    const x = Number(arg.x), y = Number(arg.y);
    const on = viewsInOrder().reverse().find(({ b }) => x >= b.x && y >= b.y && x < b.x + b.width && y < b.y + b.height);
    if (!on) return null;
    const { v, b } = on;
    return { url: v.webContents.getURL(), x: x - b.x, y: y - b.y };
  }
  if (cmd === 'test-focused') {
    // The page the keyboard is on.
    const wc = webContents.getFocusedWebContents() || (tabs.active && tabs.active.wc);
    return wc && !wc.isDestroyed() ? wc.getURL() : null;
  }
  if (cmd === 'test-menu-key') {
    // A shortcut the menu bar has (⌘W, ⌘T…): macOS gives it to the menu before any page.
    const norm = (k) => {
      const parts = String(k).toLowerCase().replace(/\s+/g, '').split('+');
      const key = parts.pop();
      const mods = parts.map((m) => (/^(cmdorctrl|commandorcontrol|cmd|command|meta|super)$/.test(m) ? 'cmd' : /^(ctrl|control)$/.test(m) ? 'ctrl' : /^(alt|option)$/.test(m) ? 'alt' : m)).sort();
      return mods.concat([key]).join('+');
    };
    const want = norm(arg);
    const walk = (items) => { for (const it of items || []) { if (it.accelerator && norm(it.accelerator) === want && it.enabled !== false) return it; const f = it.submenu && walk(it.submenu.items); if (f) return f; } return null; };
    const m = Menu.getApplicationMenu();
    const it = m && walk(m.items);
    if (!it) return null;
    it.click(undefined, win, tabs.active ? tabs.active.wc : ui.webContents);
    return it.label;
  }
  return null;
}

module.exports = { take,
  shownWin, testCommand };
