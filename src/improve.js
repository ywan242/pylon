'use strict';
// Improve Pylon (Settings › Improve Pylon): one task, a conversation that goes on, where an agent
// changes Pylon itself. It works in a copy of Pylon's source of its own (a git worktree on the
// branch pylon-improve, in ~/Pylon/.Improve Pylon/source), runs that copy as a test Pylon with its
// own data and looks at it through its debug port. Only the user puts a change into the Pylon
// they use: Update (a question in the task) merges it, pushes it to GitHub and reopens Pylon.
// src/boot.js brings the version before back if the new one doesn't start.
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

const ROOT = (() => { try { return fs.realpathSync(path.join(__dirname, '..')); } catch (e) { return path.join(__dirname, '..'); } })();
const BRANCH = 'pylon-improve';
const GIT_PATH = ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin'].join(':');
const MARK = 'pylon-update.json'; // in the data folder: the update Pylon is starting with (boot.js)
const FAILED = 'pylon-update-failed.json'; // an update boot.js took back, for the task to hear

function git(args, cwd, ms) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: cwd || ROOT, timeout: ms || 60000, maxBuffer: 8 * 1024 * 1024, env: Object.assign({}, process.env, { PATH: `${process.env.PATH || ''}:${GIT_PATH}`, GIT_TERMINAL_PROMPT: '0' }) },
      (err, out, errOut) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(out || '').trim(), err: String(errOut || '').trim() }));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeImprove(o) {
  // o: { app, filesRoot, dataDir, askUser, running() → how many tasks are working, agentName }
  const base = path.join(o.filesRoot, '.Improve Pylon');
  const src = path.join(base, 'source');
  const testData = path.join(base, 'test-data');
  const shots = path.join(base, 'shots');
  const T = { proc: null, port: 0, logs: [], started: 0 };

  const available = () => fs.existsSync(path.join(ROOT, '.git'));
  const why = () => `Pylon here isn't run from its source (a git checkout), so it can't change itself. ${ROOT}`;

  // The copy: made the first time, kept after that (its branch holds work not yet updated).
  async function ensure() {
    if (!available()) throw new Error(why());
    if (fs.existsSync(path.join(src, '.git'))) { link(); return src; }
    fs.mkdirSync(base, { recursive: true });
    await git(['worktree', 'prune']);
    const has = (await git(['rev-parse', '--verify', '--quiet', BRANCH])).code === 0;
    const r = await git(has ? ['worktree', 'add', src, BRANCH] : ['worktree', 'add', '-b', BRANCH, src, 'HEAD']);
    if (r.code) throw new Error(`Couldn't make the copy: ${r.err || r.out}`);
    link();
    return src;
  }
  // The copy runs with the Pylon in use's packages: a link git must not see (.gitignore's
  // node_modules/ is for a folder, not a link).
  function link() {
    try { fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(src, 'node_modules')); } catch (e) { /* there */ }
    try {
      const ex = path.join(ROOT, '.git', 'info', 'exclude');
      const had = fs.existsSync(ex) ? fs.readFileSync(ex, 'utf8') : '';
      if (!/^\/node_modules$/m.test(had)) { fs.mkdirSync(path.dirname(ex), { recursive: true }); fs.appendFileSync(ex, (had && !had.endsWith('\n') ? '\n' : '') + '/node_modules\n'); }
    } catch (e) { /* */ }
  }
  // For the runner, before an agent starts: the copy must exist then (its folder is the agent's).
  function ensureSync() {
    if (!available()) return src;
    if (fs.existsSync(path.join(src, '.git'))) { link(); return src; }
    const { execFileSync } = require('child_process');
    const env = Object.assign({}, process.env, { PATH: `${process.env.PATH || ''}:${GIT_PATH}` });
    fs.mkdirSync(base, { recursive: true });
    try { execFileSync('git', ['worktree', 'prune'], { cwd: ROOT, env }); } catch (e) { /* fine */ }
    let has = true;
    try { execFileSync('git', ['rev-parse', '--verify', '--quiet', BRANCH], { cwd: ROOT, env }); } catch (e) { has = false; }
    execFileSync('git', has ? ['worktree', 'add', src, BRANCH] : ['worktree', 'add', '-b', BRANCH, src, 'HEAD'], { cwd: ROOT, env });
    link();
    return src;
  }
  const gitDir = () => path.join(ROOT, '.git');

  /* ---------- The test copy ---------- */
  const log = (s) => { for (const l of String(s).split('\n')) if (l.trim()) T.logs.push(l); if (T.logs.length > 600) T.logs.splice(0, T.logs.length - 600); };
  async function json(p) { const r = await fetch(`http://127.0.0.1:${T.port}${p}`); return r.json(); }
  async function targets() { return (await json('/json')).filter((t) => t.type === 'page'); }
  async function start(fresh) {
    await ensure();
    if (T.proc) return `The test copy is already running (since ${new Date(T.started).toLocaleTimeString()}). pyl pylon test restart to start it again with your latest changes.`;
    if (fresh) fs.rmSync(testData, { recursive: true, force: true }), fs.rmSync(testData + '-files', { recursive: true, force: true });
    T.port = 9400 + Math.floor(Math.random() * 400);
    T.logs = [];
    const env = Object.assign({}, process.env, { PYLON_DATA_DIR: testData });
    for (const k of Object.keys(env)) if (/^(PYL_|ELECTRON_RUN_AS_NODE)/.test(k)) delete env[k];
    const bin = path.join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron');
    const exe = fs.existsSync(bin) ? bin : path.join(ROOT, 'node_modules', '.bin', 'electron');
    T.proc = spawn(exe, [src, `--remote-debugging-port=${T.port}`], { cwd: src, env, stdio: ['ignore', 'pipe', 'pipe'] });
    T.started = Date.now();
    T.proc.stdout.on('data', log); T.proc.stderr.on('data', log);
    T.proc.on('exit', (c) => { log(`[the test copy closed${c ? ' with code ' + c : ''}]`); T.proc = null; });
    for (let i = 0; i < 60; i++) {
      await sleep(500);
      if (!T.proc) return `The test copy closed while starting. What it printed:\n${T.logs.slice(-60).join('\n')}`;
      try { const ts = await targets(); if (ts.length) return `The test copy is running, with its own data (${testData.replace(require('os').homedir(), '~')}${fresh ? ', fresh' : ''}).\n${await pagesText()}`; } catch (e) { /* not yet */ }
    }
    return `The test copy didn't answer in 30 s. What it printed:\n${T.logs.slice(-60).join('\n')}`;
  }
  function stop() {
    if (!T.proc) return 'The test copy isn\'t running.';
    try { T.proc.kill(); } catch (e) { /* gone */ }
    T.proc = null;
    return 'Stopped the test copy.';
  }
  async function pagesText() {
    const ts = await targets();
    return 'Its pages (pick one by a word of its address, or its id):\n' + ts.map((t) => `  ${t.id.slice(0, 8)}  ${t.url.slice(0, 120)}`).join('\n');
  }
  async function find(q) {
    if (!T.proc) throw new Error('The test copy isn\'t running: pyl pylon test start');
    const ts = await targets();
    const t = ts.find((x) => x.id.startsWith(q)) || ts.find((x) => x.url === q) || ts.find((x) => x.url.includes(q));
    if (!t) throw new Error(`No page matches “${q}”.\n${await pagesText()}`);
    return t;
  }
  // One DevTools call sequence on a page: evaluate, then (maybe) a picture.
  function cdp(t, steps) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      let n = 0; const wait = new Map();
      const send = (method, params) => new Promise((r) => { const i = ++n; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
      const timer = setTimeout(() => { try { ws.close(); } catch (e) { /* */ } reject(new Error('The page didn\'t answer in 30 s.')); }, 30000);
      ws.onmessage = (m) => { const d = JSON.parse(m.data); if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('Couldn\'t reach the page.')); };
      ws.onopen = async () => { try { const r = await steps(send); clearTimeout(timer); ws.close(); resolve(r); } catch (e) { clearTimeout(timer); ws.close(); reject(e); } };
    });
  }
  async function evaluate(q, js) {
    const t = await find(q);
    return cdp(t, async (send) => {
      const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.result && r.result.exceptionDetails) return 'Error: ' + ((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text);
      const v = r.result && r.result.result ? r.result.result.value : undefined;
      return v === undefined ? '(nothing)' : typeof v === 'string' ? v : JSON.stringify(v, null, 1);
    });
  }
  async function shot(q, js, w, h, dir) {
    const t = await find(q);
    const to = dir || shots;
    fs.mkdirSync(to, { recursive: true });
    const out = path.join(to, `Test copy ${new Date().toTimeString().slice(0, 8).replace(/:/g, '.')}.png`);
    const said = await cdp(t, async (send) => {
      let v = '';
      if (js) { const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true, userGesture: true }); v = r.result && r.result.exceptionDetails ? 'Error: ' + ((r.result.exceptionDetails.exception || {}).description || '') : JSON.stringify(r.result && r.result.result ? r.result.result.value : '') || ''; await sleep(700); }
      await send('Emulation.setDeviceMetricsOverride', { width: w || 1200, height: h || 820, deviceScaleFactor: 1, mobile: false });
      const s = await send('Page.captureScreenshot', { format: 'png' });
      await send('Emulation.clearDeviceMetricsOverride');
      if (!s.result || !s.result.data) throw new Error('No picture came back.');
      fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
      return v;
    });
    return `${said ? 'It returned: ' + said.slice(0, 1500) + '\n' : ''}The picture: ${out} (look at it with your file-reading tool; it's in this task's files, where the user sees it: rename it to say what it shows, like “Before - Settings.png”)`;
  }

  /* ---------- Updating the Pylon the user uses ---------- */
  const head = async (cwd) => (await git(['rev-parse', 'HEAD'], cwd)).out;
  async function branchName() { return (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out; }
  // Pylon's own checks on the changed JavaScript: does each file still parse.
  async function checkJs(files) {
    const bad = [];
    for (const f of files.filter((x) => /\.js$/.test(x) && fs.existsSync(path.join(src, x)))) {
      const r = await new Promise((res) => execFile(process.execPath, ['--check', path.join(src, f)], { env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }), timeout: 30000 }, (e, so, se) => res(e ? String(se || e.message) : '')));
      if (r) bad.push(`${f}:\n${r.trim().split('\n').slice(0, 6).join('\n')}`);
    }
    return bad;
  }
  function relaunchSoon(mark) {
    fs.writeFileSync(path.join(o.dataDir, MARK), JSON.stringify(Object.assign({ tries: 0, at: Date.now() }, mark), null, 1));
    stop();
    setTimeout(() => { o.app.relaunch(); o.app.quit(); }, 2500);
  }
  async function update(summary, ctx, who) {
    await ensure();
    summary = String(summary || '').trim().replace(/\s+/g, ' ').slice(0, 300);
    if (!summary) throw new Error('Say what it changes, in a line: pyl pylon update "<what changed>"');
    // Everything in the copy goes in, as one change.
    await git(['add', '-A'], src);
    if ((await git(['diff', '--cached', '--quiet'], src)).code) {
      const c = await git(['commit', '-q', '-m', `${summary}\n\nMade in Improve Pylon.`], src);
      if (c.code) throw new Error(`Couldn't save the change in the copy: ${c.err || c.out}`);
    }
    const from = await head();
    const ahead = (await git(['rev-list', '--count', `${from}..${BRANCH}`])).out;
    if (ahead === '0') return { out: 'Nothing to update: the copy has no changes the Pylon in use doesn\'t have.', code: 1 };
    const files = (await git(['diff', '--name-only', `${from}...${BRANCH}`])).out.split('\n').filter(Boolean);
    if (files.includes('src/boot.js')) return { out: 'src/boot.js brings Pylon back when an update doesn\'t start, so it doesn\'t change through Update. Take it out of the change (git checkout in the copy) and say why it needed changing in your reply.', code: 1 };
    const bad = await checkJs(files);
    if (bad.length) return { out: `These files don't parse, so it can't go in:\n${bad.join('\n\n')}`, code: 1 };
    const dirty = (await git(['status', '--porcelain', '--', ...files])).out;
    if (dirty) return { out: `The Pylon in use has changes not saved yet in files this changes, so they'd clash:\n${dirty}\nAsk the user to commit or drop them in ${ROOT} first.`, code: 1 };
    const n = o.running ? o.running() : 0;
    const r = await o.askUser({ task: ctx.task || '', who, question: `Update Pylon: ${summary}? It goes to GitHub too, and Pylon reopens${n ? ` (${n} working task${n === 1 ? '' : 's'} stop${n === 1 ? 's' : ''})` : ''}.`, options: [{ label: 'Update Pylon' }, { label: 'Not yet' }] });
    if (!r || r.none || !(r.picked || []).includes('Update Pylon')) return { out: r && r.text ? `Not updated. The user wrote: ${r.text}` : 'Not updated: the user said not yet.', code: 2 };
    let m = await git(['merge', '--ff-only', BRANCH]);
    if (m.code) m = await git(['merge', '--no-edit', BRANCH]);
    if (m.code) { await git(['merge', '--abort']); return { out: `It doesn't merge into the Pylon in use: ${m.err || m.out}\nBring the copy up to date (pyl pylon sync), fix what clashes, and update again.`, code: 1 }; }
    const to = await head();
    const p = await git(['push', 'origin', 'HEAD'], ROOT, 90000);
    relaunchSoon({ from, to, task: ctx.task || '', summary, pushed: !p.code });
    return { out: `Updated (${to.slice(0, 7)}, ${files.length} file${files.length === 1 ? '' : 's'})${p.code ? `, but pushing to GitHub failed: ${(p.err || p.out).split('\n').slice(-2).join(' ')}` : ' and pushed to GitHub'}. Pylon reopens in a moment; this conversation goes on after it, with a note to check it.`, code: 0 };
  }
  async function undo(commit, ctx, who) {
    if (!available()) throw new Error(why());
    const c = (await git(['rev-parse', '--verify', '--quiet', `${commit}^{commit}`])).out;
    if (!c) return { out: `No change “${commit}”: pyl pylon versions lists them.`, code: 64 };
    const subj = (await git(['log', '-1', '--format=%s', c])).out;
    const r = await o.askUser({ task: ctx.task || '', who, question: `Undo “${subj}”? It goes to GitHub too, and Pylon reopens.`, options: [{ label: 'Undo it' }, { label: 'Keep it' }] });
    if (!r || r.none || !(r.picked || []).includes('Undo it')) return { out: 'Kept: the user said no.', code: 2 };
    const from = await head();
    const v = await git(['revert', '--no-edit', c]);
    if (v.code) { await git(['revert', '--abort']); return { out: `It doesn't undo cleanly (later changes build on it): ${v.err || v.out}`, code: 1 }; }
    const to = await head();
    const p = await git(['push', 'origin', 'HEAD'], ROOT, 90000);
    relaunchSoon({ from, to, task: ctx.task || '', summary: `Undo: ${subj}`, pushed: !p.code });
    return { out: `Undone${p.code ? ', but pushing to GitHub failed' : ' and pushed to GitHub'}. Pylon reopens in a moment.`, code: 0 };
  }
  async function versions() {
    if (!available()) throw new Error(why());
    const l = await git(['log', '-20', '--format=%h  %ad  %s', '--date=format:%b %d %H:%M']);
    return `The Pylon in use (${ROOT}, ${await branchName()}), newest first:\n${l.out}\n\nUndo one: pyl pylon undo <its id>`;
  }
  async function sync() {
    await ensure();
    if ((await git(['status', '--porcelain'], src)).out) return { out: 'The copy has changes not saved yet: update with them (pyl pylon update) or drop them (git checkout -- . in the copy) first.', code: 1 };
    const r = await git(['merge', '--no-edit', await head()], src);
    return r.code ? { out: `It doesn't merge cleanly: ${r.err || r.out}\nFix the clashes in the copy and commit, or git merge --abort.`, code: 1 } : { out: `The copy is up to date with the Pylon in use (${(await head()).slice(0, 7)}).`, code: 0 };
  }
  // After a restart: what happened to the last update, once (boot.js left it).
  function afterStart() {
    const f = path.join(o.dataDir, FAILED);
    try { const m = JSON.parse(fs.readFileSync(f, 'utf8')); fs.unlinkSync(f); return Object.assign({ failed: true }, m); } catch (e) { /* none */ }
    return null;
  }
  function started(m) { return m; }

  return { available, ensure, ensureSync, src, base, gitDir, root: ROOT, start, stop, evaluate, shot, pagesText, logs: (n) => T.logs.slice(-(n || 80)).join('\n') || '(nothing yet)', running: () => !!T.proc,
    update, undo, versions, sync, afterStart, started };
}

module.exports = { makeImprove, ROOT, BRANCH, MARK, FAILED };
