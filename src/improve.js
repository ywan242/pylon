'use strict';
// Changing Pylon itself, by the agents on its project (pylonProject in Pylon's settings). Each works in a copy of
// Pylon's source of its own (a git worktree on a branch agent/<id>, in ~/Pylon/.Builders/<id>/source), runs that
// copy as a test Pylon with its own data and looks at it through its debug port. Only the user puts a change into
// the Pylon they use: Update (a question in the conversation) merges it, pushes it to GitHub and reopens Pylon.
// src/boot.js brings the version before back if the new one doesn't start.
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { logUrls } = require('./log-urls');
const KEEP = require('./keep');
const PACKAGES = require('./packages');

const ROOT = (() => { try { return fs.realpathSync(path.join(__dirname, '..')); } catch (e) { return path.join(__dirname, '..'); } })();
const DEFAULT_BRANCH = 'pylon-improve';
const GIT_PATH = ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin'].join(':');
const MARK = 'pylon-update.json'; // in the data folder: the update Pylon is starting with (boot.js)
const FAILED = 'pylon-update-failed.json'; // an update boot.js took back, for the task to hear

function git(args, cwd, ms) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: cwd || ROOT, timeout: ms || 60000, maxBuffer: 8 * 1024 * 1024, env: Object.assign({}, process.env, { PATH: `${process.env.PATH || ''}:${GIT_PATH}`, GIT_TERMINAL_PROMPT: '0' }) },
      (err, out, errOut) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 124) : 0, // (124: stopped, or it never ran; git says 1 for a no)
        out: String(out || '').trim(), err: String(errOut || '').trim() }));
  });
}
const LEFT = require('./leftovers');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The Electron the test copies run in: a copy of Pylon's, which says to macOS that it's no app for the Dock. Told once it
// runs (setActivationPolicy) is too late: the user's Dock made room for it for a tenth of a second at every start.
// Made once for each version, in .Builders; the disk keeps only what differs (a clone).
let making = null, tried = false;
function quietApp(filesRoot) { return (making = making || makeQuiet(filesRoot).finally(() => { making = null; })); }
async function makeQuiet(filesRoot) {
  const dist = path.join(ROOT, 'node_modules', 'electron', 'dist'), from = path.join(dist, 'Electron.app'), prog = path.join('Contents', 'MacOS', 'Electron');
  if (!fs.existsSync(path.join(from, prog))) return path.join(ROOT, 'node_modules', '.bin', 'electron');
  try {
    const all = path.join(filesRoot, '.Builders'), lib = path.join(__dirname, 'unseen.m'), dir = path.join(all, `.electron-${fs.readFileSync(path.join(dist, 'version'), 'utf8').trim()}-${require('crypto').createHash('sha256').update(fs.readFileSync(lib)).digest('hex').slice(0, 8)}`), app = path.join(dir, 'Electron.app');
    const run = (cmd, args) => new Promise((yes, no) => execFile(cmd, args, { timeout: 60000 }, (e) => (e ? no(e) : yes())));
    // (Without Apple's developer tools there's none: then a page's own pickers can still be seen. Tried again the next time Pylon runs.)
    const unseen = async (to) => {
      const out = path.join(to, 'unseen.dylib'), part = `${out}.${process.pid}`;
      if (tried || fs.existsSync(out)) return;
      tried = true;
      try { await run('/usr/bin/xcode-select', ['-p']); await run('/usr/bin/clang', ['-dynamiclib', '-fobjc-arc', '-O1', '-framework', 'AppKit', lib, '-o', part]); fs.renameSync(part, out); } catch (e) { fs.rmSync(part, { force: true }); console.error('The test copies’ windows:', e.message); }
    };
    if (fs.existsSync(path.join(app, prog))) { await unseen(dir); return path.join(app, prog); }
    for (const n of fs.existsSync(all) ? fs.readdirSync(all) : []) if (n.startsWith('.electron-')) fs.rmSync(path.join(all, n), { recursive: true, force: true });
    const tmp = `${dir}.${process.pid}`, info = path.join(tmp, 'Electron.app', 'Contents', 'Info.plist');
    fs.mkdirSync(tmp, { recursive: true });
    await run('/bin/cp', ['-Rc', from, tmp]);
    await run('/usr/bin/plutil', ['-replace', 'LSUIElement', '-bool', 'YES', info]);
    await run('/usr/bin/plutil', ['-replace', 'CFBundleIdentifier', '-string', 'com.pylon.testcopy', info]);
    tried = false;
    await unseen(tmp);
    fs.renameSync(tmp, dir);
    return path.join(app, prog);
  } catch (e) { console.error('The test copies’ own Electron:', e.message); return path.join(from, prog); }
}

function makeImprove(o) {
  // o: { app, filesRoot, dataDir, askUser, running() → how many tasks are working, busyWith(task) → the others that are, in words, agentName }
  // o.base, o.branch: an agent's own copy, branch and test copy, so several work at once. Without them, the place
  // Improve Pylon had (gone since): only what every copy shares is asked of that one.
  const base = o.base || path.join(o.filesRoot, '.Improve Pylon');
  const BRANCH = o.branch || DEFAULT_BRANCH;
  const src = path.join(base, 'source');
  const testData = path.join(base, 'test-data');
  const shots = path.join(base, 'shots');
  const T = { proc: null, port: 0, logs: [], started: 0 };

  const available = () => fs.existsSync(path.join(ROOT, '.git'));
  const why = () => `Pylon here isn't run from its source (a git checkout), so it can't change itself. ${ROOT}`;

  // The copy: made the first time, kept after that (its branch holds work not yet updated).
  async function ensure() {
    if (!available()) throw new Error(why());
    return ensureSync();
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
  const log = (s) => { for (const l of String(s).split('\n')) if (l.trim()) T.logs.push(logUrls(l)); if (T.logs.length > 600) T.logs.splice(0, T.logs.length - 600); };
  async function json(p) { const r = await fetch(`http://127.0.0.1:${T.port}${p}`); return r.json(); }
  async function targets() { return (await json('/json')).filter((t) => t.type === 'page'); }
  // agents: how many real ones may work at once in it (src/crowd.js); not said: as before, in a restart, else its own number.
  // show: its window is seen, for a test that needs the user (else out of their sight: src/unseen.js).
  // (One after the other: of two at the same moment, the second finds the first's copy running.)
  let starting = Promise.resolve();
  const start = (...a) => (starting = starting.catch(() => {}).then(() => startNow(...a)));
  async function startNow(fresh, agents, show) {
    await ensure();
    if (T.proc) return `The test copy is already running (since ${new Date(T.started).toLocaleTimeString()}). pyl pylon test restart to start it again with your latest changes.`;
    if (T.gone) await Promise.race([T.gone, sleep(5000)]);
    await sweep();
    if (fresh) fs.rmSync(testData, { recursive: true, force: true }), fs.rmSync(testData + '-files', { recursive: true, force: true });
    // One nobody has: with a number drawn by lot, two agents' copies got the same, and what one agent ran went into the other's copy.
    T.port = await new Promise((yes, no) => { const n = require('net').createServer(); n.on('error', no); n.listen(0, '127.0.0.1', () => { const { port } = n.address(); n.close(() => yes(port)); }); });
    T.logs = [];
    const env = Object.assign({}, process.env, { PYLON_DATA_DIR: testData, PYLON_TEST_COPY: '1' });
    for (const k of Object.keys(env)) if (/^(PYL_|PYLON_TEST_AGENTS|PYLON_TEST_SHOW|ELECTRON_RUN_AS_NODE)/.test(k)) delete env[k];
    if (agents !== undefined) env.PYLON_TEST_AGENTS = String(agents);
    if (show) env.PYLON_TEST_SHOW = '1';
    T.agents = agents; T.show = !!show;
    // (Pylon's own unseen.js goes first: a copy from before there was one stays out of sight too.)
    const exe = await quietApp(o.filesRoot);
    const lib = path.resolve(exe, '..', '..', '..', '..', 'unseen.dylib');
    if (fs.existsSync(lib)) env.DYLD_INSERT_LIBRARIES = lib;
    T.proc = spawn(exe, ['-r', path.join(__dirname, 'unseen.js'), src, `--remote-debugging-port=${T.port}`], { cwd: src, env, stdio: ['ignore', 'pipe', 'pipe'] });
    T.started = Date.now();
    // A URL can straddle writes. Keep the two streams separate until each line is complete.
    for (const input of [T.proc.stdout, T.proc.stderr]) require('readline').createInterface({ input }).on('line', log);
    const p = T.proc;
    if (p.pid) noted(p.pid);
    p.on('exit', (c) => { if (T.proc && T.proc !== p) return; log(`[the test copy closed${c ? ' with code ' + c : ''}]`); if (T.proc) { T.proc = null; sweep().catch((e) => console.error('Test copies:', e.message)); } });
    for (const until = Date.now() + 30000; Date.now() < until;) {
      await sleep(100);
      if (!T.proc) return `The test copy closed while starting. What it printed:\n${T.logs.slice(-60).join('\n')}`;
      try { const ts = await targets(); if (ts.length) return `The test copy is running, with its own data (${testData.replace(require('os').homedir(), '~')}${fresh ? ', fresh' : ''}).\n${await pagesText()}`; } catch (e) { /* not yet */ }
    }
    return `The test copy didn't answer in 30 s. What it printed:\n${T.logs.slice(-60).join('\n')}`;
  }
  // Every test copy started is written down, in Pylon's own data folder (only Pylon writes there), so
  // one that was lost track of (a quick restart, Pylon reopened) can still be closed. A number is
  // given out again to another program in time: when it started says whether it's still ours.
  const pidFile = path.join(o.dataDir, o.key ? `test-copies-${o.key}.json` : 'test-copies.json');
  const pids = () => { try { const l = JSON.parse(fs.readFileSync(pidFile, 'utf8')); return Array.isArray(l) ? l.filter((x) => x && x.pid > 1 && x.born) : []; } catch (e) { return []; } };
  const born = (pid) => { try { return require('child_process').execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], env: { LC_ALL: 'C' } }).trim(); } catch (e) { return ''; } };
  const keepPids = (l) => { try { fs.writeFileSync(pidFile, JSON.stringify(l), { mode: 0o600 }); } catch (e) { console.error('Test copies:', e.message); } };
  const ours = (x) => born(x.pid) === x.born;
  function noted(pid) { const b = born(pid); if (b) keepPids(pids().filter(ours).concat([{ pid, born: b }])); }
  // Closes all that still runs of this copy, but the one running now with what it started: those written down, and what a
  // test started from them (leftovers.js). One that doesn't go when asked is ended. → their numbers
  let sweeping = Promise.resolve();
  const sweep = () => (sweeping = sweeping.catch(() => {}).then(sweepNow)); // (one after the other)
  async function sweepNow() {
    const now = () => T.proc && T.proc.pid, found = await LEFT.find(base, now);
    const noted = await LEFT.still(pids());
    const left = found.concat(noted.filter((x) => x.pid !== now() && !found.some((y) => y.pid === x.pid)));
    const tell = (l, sig) => { for (const x of l) { try { process.kill(x.pid, sig); } catch (e) { /* gone */ } } };
    let on = left;
    tell(on, 'SIGTERM');
    for (let i = 0; i < 25 && on.length; i++) { await sleep(200); on = await LEFT.still(on); }
    if (on.length) {
      tell(on, 'SIGKILL'); await sleep(500);
      // (Its agents would go on without it: holder.js.)
      const H = require('./holder');
      const all = fs.readdirSync(base).filter((n) => /^test-data/.test(n) && !(T.proc && n === 'test-data')).map((n) => path.join(base, n, 'runs')).filter((d) => fs.existsSync(d));
      for (const dir of all) { const R = new H.Runs({ dir, sock: () => '', trace: () => {} }); for (const run of R.names()) R.drop(run); }
    }
    if (pids().length) keepPids(pids().filter(ours));
    return left.map((x) => x.pid);
  }
  // pyl pylon test stop: the one running, and any left over.
  async function stopAll() {
    const was = T.proc && T.proc.pid;
    if (was) { stop(); await Promise.race([T.gone, sleep(5000)]); }
    const more = (await sweep()).filter((pid) => pid !== was).length;
    return (was ? 'Stopped the test copy.' : more ? '' : 'The test copy isn\'t running.') + (more ? `${was ? ' ' : ''}Closed ${more} left over from before.` : '');
  }
  // One nobody has used for a while closes by itself: its agent may have finished, and forgotten it.
  const IDLE_MS = 20 * 60000;
  function used() {
    clearTimeout(T.idle);
    T.idle = setTimeout(() => { if (T.proc) { log('[closed: not used for 20 minutes]'); stopAll().catch((e) => console.error('Test copy:', e.message)); } }, IDLE_MS);
    if (T.idle.unref) T.idle.unref();
  }
  function stop() {
    if (!T.proc) return 'The test copy isn\'t running.';
    const p = T.proc;
    T.proc = null;
    // The next start waits until this one is gone: two on the same data would shut each other out.
    T.gone = new Promise((done) => p.once('exit', done));
    try { p.kill(); } catch (e) { /* gone */ }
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
  // A picture needs the screen on: asleep or locked, macOS draws nothing, and waiting longer doesn't help.
  const drawn = (p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('No picture in 10 s: the Mac\'s screen may be asleep or locked. What the page says still works: pyl pylon test text <page>.')), 10000); })]).finally(() => clearTimeout(t)); };
  const smaller = (wide, what) => `\nIt's ${WIDE} wide, the ${what} ${wide}: a point in it × ${(wide / WIDE).toFixed(2)} is the one to click. --large for the size it has.`;
  const WIDE = 1200; // a picture's width, unless asked larger: what one costs goes by its size, and 13 px words read well at it
  const shotPath = (dir) => {
    // A folder of their own: the conversation shows the user each file at the top of the task's.
    const to = dir ? path.join(dir, 'Test pictures') : shots;
    fs.mkdirSync(to, { recursive: true });
    const name = `Test copy ${new Date().toTimeString().slice(0, 8).replace(/:/g, '.')}`;
    let out = path.join(to, name + '.png');
    for (let i = 2; fs.existsSync(out); i++) out = path.join(to, `${name} ${i}.png`); // two in one second
    return out;
  };
  const shotSaid = (out, said) => `${said ? 'It returned: ' + said.slice(0, 1500) + '\n' : ''}The picture: ${out} (look at it with your file-reading tool. The user doesn't see it. To show them one, name it for what it shows, like “Before - Settings.png”, and run pyl show <file>; a few at most)`;
  // The chrome page (index.html): it asks its Pylon for the test commands (test-main.js testCommand).
  const chrome = async () => { const ts = await targets(); const t = ts.find((x) => /\/ui\/index\.html$/.test(x.url)); if (!t) throw new Error('The test copy has no window yet.'); return t; };
  const asChrome = async (cmd, arg) => {
    const r = await evaluate((await chrome()).id, `window.browser.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(arg === undefined ? null : arg)})`);
    if (/^Error: /.test(r)) throw new Error(r);
    return r === '(nothing)' ? null : (() => { try { return JSON.parse(r); } catch (e) { return r; } })();
  };
  // The whole window as the user sees it: each of its views drawn where it is, bottom to top.
  async function windowShot(js, w, h, dir, large) {
    const out = shotPath(dir);
    let said = '';
    if (js) { const t = await chrome(); said = await evaluate(t.id, js); await sleep(700); }
    const c = await chrome();
    const { data, w: wide, by } = await cdp(c, async (send) => {
      const expr = `(async () => {
        const d = await window.browser.invoke('test-window', ${JSON.stringify(w && h ? { w, h } : null)});
        if (!d) return '';
        const by = ${large ? 1 : `Math.min(1, ${WIDE} / d.w)`}, cv = document.createElement('canvas'); cv.width = Math.round(d.w * by); cv.height = Math.round(d.h * by);
        const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.scale(by, by); g.fillStyle = d.bg || '#fff'; g.fillRect(0, 0, d.w, d.h);
        for (const p of d.parts) { const im = new Image(); im.src = p.img; await im.decode(); g.drawImage(im, p.x, p.y, p.width, p.height); }
        return { data: cv.toDataURL('image/png'), w: d.w, by };
      })()`;
      const r = await drawn(send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }));
      if (r.result && r.result.exceptionDetails) throw new Error('Error: ' + ((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text));
      return (r.result && r.result.result && r.result.result.value) || {};
    });
    if (!data) throw new Error('This test copy can\'t picture its window: pyl pylon test restart, so it runs the latest code.');
    fs.writeFileSync(out, Buffer.from(String(data).split(',')[1], 'base64'));
    return shotSaid(out, said) + (by < 1 ? smaller(wide, 'window') : '');
  }

  /* Real mouse and keys, as a person: DevTools input events on a page, or on the window (the view
     on top where it lands). */
  async function at(q, x, y) {
    if (q !== 'window') return { t: await find(q), x, y };
    const v = await asChrome('test-at', { x, y });
    if (!v) throw new Error(`Nothing in the window at ${x}, ${y}.`);
    const t = (await targets()).find((p) => p.url === v.url);
    if (!t) throw new Error(`The view at ${x}, ${y} (${v.url}) isn't one DevTools can reach.`);
    return { t, x: v.x, y: v.y };
  }
  // Where a selector or words are on a page: the smallest thing that matches, scrolled into view.
  const LOCATE = (what) => `(() => {
    const want = ${JSON.stringify(what)};
    let el = null;
    try { el = document.querySelector(want); } catch (e) { /* not a selector */ }
    if (!el) {
      const w = want.trim().toLowerCase();
      const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const label = (e) => [e.innerText, e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder'), e.getAttribute('data-tip'), e.value].filter(Boolean).map((x) => String(x).trim().toLowerCase());
      const all = [...document.querySelectorAll('button, a, [role=button], [role=tab], [role=menuitem], input, textarea, select, label, summary, [data-act], [tabindex], [onclick], li, span, div')].filter(seen);
      el = all.find((e) => label(e).includes(w) && ['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(e.tagName))
        || all.find((e) => label(e).includes(w))
        || all.filter((e) => label(e).some((x) => x.includes(w))).sort((a, b) => a.innerText.length - b.innerText.length)[0];
    }
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), what: el.tagName.toLowerCase() + (el.innerText ? ' “' + el.innerText.trim().slice(0, 40) + '”' : '') };
  })()`;
  // Until the page has been still for a moment (ms at most).
  async function settled(t, ms) {
    await sleep(120);
    await Promise.race([sleep(ms - 120), evaluate(t.id, `new Promise((r) => { let w = setTimeout(r, 120); new MutationObserver(() => { clearTimeout(w); w = setTimeout(r, 120); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); })`).catch(() => {})]);
  }
  // What a page says, as the user reads it.
  async function text(q) {
    const v = await evaluate((await find(q)).id, '(document.body ? document.body.innerText : "").replace(/\\n{3,}/g, "\\n\\n").trim()');
    return v.length > 8000 ? v.slice(0, 8000) + `\n… (${v.length - 8000} more characters)` : v || '(no words on it)';
  }
  // Until a page shows these words (or js is true on it): instead of a sleep, which is too long or too short.
  async function waitFor(q, want, o) {
    if (!want) throw new Error('Say what for: words on the page, or --js "<javascript that becomes true>".');
    const max = Math.min(Math.max(Number(o.secs) || 10, 1), 25) * 1000, from = Date.now();
    const js = o.js ? `(async () => !!(await (${want}\n)))()` : `!!document.body && document.body.innerText.toLowerCase().includes(${JSON.stringify(want.toLowerCase())})`;
    let why = '';
    for (;;) {
      try { const r = await Promise.race([evaluate((await find(q)).id, js), sleep(Math.max(from + max - Date.now(), 200)).then(() => 'no answer')]); if (r === 'true') return `There after ${((Date.now() - from) / 1000).toFixed(1)} s: ${want.slice(0, 120)}`; why = /^Error|no answer/.test(r) ? r.split('\n')[0] : ''; } catch (e) { why = e.message.split('\n')[0]; }
      if (Date.now() - from >= max) break;
      await sleep(80);
    }
    throw new Error(`Not there after ${max / 1000} s: ${want.slice(0, 120)}${why ? ` (${why})` : ''}\n${why ? '' : 'The page says:\n' + (await text(q).catch((e) => e.message)).slice(0, 1200)}`.trim());
  }
  async function click(q, args, o) {
    let t, x, y, what = '';
    const nums = args.length >= 2 && args.slice(0, 2).every((a) => /^-?\d+(\.\d+)?$/.test(a));
    if (nums) ({ t, x, y } = await at(q, Number(args[0]), Number(args[1])));
    else {
      const sel = args.join(' ').trim();
      if (!sel) throw new Error('Say where: <x> <y>, or a selector or words on it.');
      if (q === 'window') throw new Error('On the window, click a point (<x> <y>); to click words, name the page (pyl pylon test pages).');
      // It may still be on its way: looked for again, for up to 3 s.
      let r = null;
      for (const until = Date.now() + 3000; ;) {
        t = await find(q);
        const got = await evaluate(t.id, LOCATE(sel));
        r = /^(Error: |\(nothing\)$)/.test(got) ? null : JSON.parse(got || 'null');
        if (r || Date.now() > until) break;
        await sleep(150);
      }
      if (!r) throw new Error(`Nothing on the page matches “${sel}”.`);
      ({ x, y, what } = r);
    }
    await cdp(t, async (send) => {
      const button = o.right ? 'right' : 'left';
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      if (o.hover) return;
      for (let n = 1; n <= (o.double ? 2 : 1); n++) {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: o.right ? 2 : 1, clickCount: n });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: n });
      }
    });
    await settled(t, o.hover ? 300 : 800); // what it opens has a moment to load
    return `${o.hover ? 'Moved to' : o.double ? 'Double-clicked' : o.right ? 'Right-clicked' : 'Clicked'} ${what ? what + ' at ' : ''}${x}, ${y} on ${t.url.slice(0, 80)}. pyl pylon test shot window to see what happened.`;
  }
  const KEYS = {
    enter: ['Enter', 'Enter', 13, '\r'], return: ['Enter', 'Enter', 13, '\r'], escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27], tab: ['Tab', 'Tab', 9],
    backspace: ['Backspace', 'Backspace', 8], delete: ['Delete', 'Delete', 46], space: [' ', 'Space', 32, ' '], up: ['ArrowUp', 'ArrowUp', 38], down: ['ArrowDown', 'ArrowDown', 40],
    left: ['ArrowLeft', 'ArrowLeft', 37], right: ['ArrowRight', 'ArrowRight', 39], arrowup: ['ArrowUp', 'ArrowUp', 38], arrowdown: ['ArrowDown', 'ArrowDown', 40],
    arrowleft: ['ArrowLeft', 'ArrowLeft', 37], arrowright: ['ArrowRight', 'ArrowRight', 39], home: ['Home', 'Home', 36], end: ['End', 'End', 35], pageup: ['PageUp', 'PageUp', 33], pagedown: ['PageDown', 'PageDown', 34],
  };
  async function key(q, combo) {
    const parts = String(combo || '').trim().split('+').map((x) => x.trim()).filter(Boolean);
    if (!parts.length) throw new Error('Say which keys: Enter, Escape, Cmd+W, Shift+Tab…');
    const name = parts.pop();
    const mods = parts.map((m) => m.toLowerCase());
    // The menu bar's shortcuts first, as macOS does.
    if (mods.length) { const hit = await asChrome('test-menu-key', combo); if (hit) { await sleep(400); return `${combo}: the menu's “${hit}”. pyl pylon test shot window to see what happened.`; } }
    const t = q === 'window' ? await focused() : await find(q);
    const bit = { alt: 1, option: 1, ctrl: 2, control: 2, cmd: 4, command: 4, meta: 4, cmdorctrl: 4, shift: 8 };
    const modifiers = mods.reduce((a, m) => a | (bit[m] || 0), 0);
    const k = KEYS[name.toLowerCase()];
    const ch = name.length === 1 ? (mods.includes('shift') ? name.toUpperCase() : name.toLowerCase()) : '';
    if (!k && !ch) throw new Error(`No key “${name}”.`);
    const ev = k ? { key: k[0], code: k[1], windowsVirtualKeyCode: k[2], text: modifiers & 6 ? undefined : k[3] }
      : { key: ch, code: /[a-z]/i.test(ch) ? 'Key' + ch.toUpperCase() : /\d/.test(ch) ? 'Digit' + ch : '', windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0), text: modifiers & 6 ? undefined : ch };
    await cdp(t, async (send) => {
      await send('Input.dispatchKeyEvent', Object.assign({ type: ev.text ? 'keyDown' : 'rawKeyDown', modifiers }, ev));
      await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp', modifiers }, ev, { text: undefined }));
    });
    await settled(t, 300);
    return `Pressed ${combo} on ${t.url.slice(0, 80)}. pyl pylon test shot window to see what happened.`;
  }
  async function type(q, text) {
    if (!text) throw new Error('Say what to type.');
    const t = q === 'window' ? await focused() : await find(q);
    await cdp(t, (send) => send('Input.insertText', { text }));
    return `Typed ${text.length} characters on ${t.url.slice(0, 80)}.`;
  }
  // The page the keyboard is on, as the test copy says.
  async function focused() {
    const url = await asChrome('test-focused');
    const ts = await targets();
    return ts.find((x) => x.url === url) || ts.find((x) => !/\/ui\/(index|note)\.html$/.test(x.url)) || ts[0];
  }

  async function shot(q, js, w, h, dir, large) {
    if (q === 'window') return windowShot(js, w, h, dir, large);
    const t = await find(q);
    const out = shotPath(dir), small = !large && w > WIDE;
    const said = await cdp(t, async (send) => {
      let v = '';
      if (js) { const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true, userGesture: true }); v = r.result && r.result.exceptionDetails ? 'Error: ' + ((r.result.exceptionDetails.exception || {}).description || '') : JSON.stringify(r.result && r.result.result ? r.result.result.value : '') || ''; await sleep(700); }
      await send('Emulation.setDeviceMetricsOverride', { width: w || 1200, height: h || 820, deviceScaleFactor: 1, mobile: false });
      // (A clip is counted from the top of the page, not from where it's scrolled to.)
      const at = small ? (((await send('Runtime.evaluate', { expression: '({ x: scrollX, y: scrollY })', returnByValue: true })).result || {}).result || {}).value || {} : {};
      const s = await drawn(send('Page.captureScreenshot', { format: 'png', ...(small ? { clip: { x: at.x || 0, y: at.y || 0, width: w, height: h || 820, scale: WIDE / w } } : {}) }));
      await drawn(send('Emulation.clearDeviceMetricsOverride')).catch(() => {});
      if (!s.result || !s.result.data) throw new Error('No picture came back.');
      fs.writeFileSync(out, Buffer.from(s.result.data, 'base64'));
      return v;
    });
    return shotSaid(out, said) + (small ? smaller(w, 'page') : '');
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
  // Every update that went in, newest first: { from, to, name, by, at }, for the project's page. Those from before this was
  // kept are read from git, one a commit.
  const updatesFile = path.join(o.dataDir, 'pylon-updates.json');
  const kept = () => { try { const l = JSON.parse(fs.readFileSync(updatesFile, 'utf8')); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
  const keep = (l) => { try { KEEP.writeJson(updatesFile, l.slice(0, 200)); } catch (e) { console.error('Updates:', e.message); } };
  async function updates(n) {
    if (!available()) return [];
    const l = kept().slice(0, n || 30), left = (n || 30) - l.length, start = l.length ? l[l.length - 1].from : 'HEAD';
    const out = l.map((x) => ({ id: x.to.slice(0, 10), name: x.name, about: x.about || '', by: x.by || '', at: x.at }));
    const old = left > 0 ? await git(['log', '--no-merges', `-${left}`, '--format=%h%x1f%ct%x1f%s', start]) : { code: 1 };
    return old.code ? out : out.concat(old.out.split('\n').filter(Boolean).map((r) => { const [id, at, name] = r.split('\x1f'); return { id, name, about: '', by: '', at: Number(at) * 1000 }; }));
  }
  // What a commit (or a tree) asks for: its package.json and package-lock.json.
  const asksFor = async (c) => { const [a, b] = await Promise.all(['package.json', 'package-lock.json'].map((f) => git(['show', `${c}:${f}`]))); return [a.out, b.out]; };
  // Puts c, as it'll be, into the Pylon in use: other packages first, when it asks for those (src/packages.js), then the
  // code by put() (a git command). Fails either: nothing changed. from: what c was made on.
  async function putIn(c, from, put) {
    const p = await PACKAGES.ready(ROOT, ...await asksFor(c), o.loginEnv);
    if (!p) return put();
    let r = null;
    try {
      if ((await head()) !== from) return (r = { code: 1, out: '', err: 'the Pylon in use changed while its packages were made. Try again.' });
      p.in();
      r = await put();
      return p.without ? Object.assign(r, { without: p.without }) : r;
    } finally { if (!r || r.code) await p.back(); }
  }
  // Taken back in one commit, whatever came after it staying: what it changed, turned round and put into the Pylon in use
  // (a merge made apart, so nothing there is touched unless it fits).
  async function takeBack(id, by) {
    if (!available()) throw new Error(why());
    const x = /^[0-9a-f]{6,40}$/i.test(String(id)) && kept().find((u) => u.to.startsWith(String(id))), c = (await git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${x ? x.to : id}^{commit}`])).out;
    if (!c) throw new Error('That change isn’t there.');
    const name = x ? x.name : (await git(['log', '-1', '--format=%s', c])).out, was = x ? x.from : `${c}^`, from = await head();
    const m = await git(['merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${c}`, from, was]);
    if (m.code) throw new Error(m.code === 1 ? 'Later changes build on this one, so it can’t be undone by itself. Ask an agent on this project to.' : `It couldn’t be undone: ${m.err || m.out}`);
    const tree = m.out.split('\n')[0];
    if (tree === (await git(['rev-parse', `${from}^{tree}`])).out) throw new Error('It’s undone already.');
    const k = await git(['commit-tree', tree, '-p', from, '-m', `Undo: ${name}`]);
    const g = k.code ? k : await putIn(k.out, from, () => git(['merge', '--ff-only', k.out]));
    if (g.code) throw new Error(`It couldn’t be undone: ${g.err || g.out}`);
    const p = await git(['push', 'origin', 'HEAD'], ROOT, 90000);
    relaunchSoon({ from, to: k.out, task: by.task || '', summary: `Undo: ${name}`, pushed: !p.code }, by.who);
    return { name, pushed: !p.code };
  }
  function relaunchSoon(mark, by) {
    const all = String(mark.summary), first = (/^.*?[.!?](?=\s|$)/.exec(all) || [all])[0].replace(/[.:]$/, '');
    keep([{ from: mark.from, to: mark.to, name: first, ...(first.length < all.length - 1 ? { about: all } : {}), by: by || '', at: Date.now() }].concat(kept()));
    fs.writeFileSync(path.join(o.dataDir, MARK), JSON.stringify(Object.assign({ tries: 0, at: Date.now() }, mark), null, 1));
    stop();
    setTimeout(() => { if (o.comesBack) o.comesBack(); o.app.relaunch(); o.app.quit(); }, 2500);
  }
  // An update that waits for a click: { sha } the user said no to, or { failed } after one that
  // didn't start, until the user clicks Update themselves.
  const holdFile = path.join(o.dataDir, 'pylon-update-hold.json');
  const hold = () => { try { return JSON.parse(fs.readFileSync(holdFile, 'utf8')) || {}; } catch (e) { return {}; } };
  const setHold = (v) => { try { if (v) fs.writeFileSync(holdFile, JSON.stringify(v)); else fs.rmSync(holdFile, { force: true }); } catch (e) { console.error('Update hold:', e.message); } };
  // Why the copy can't be taken as it is: git is in the middle of something there, and a file may have both sides in it.
  async function unfinished() {
    const files = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'sequencer'];
    const at = await git(['rev-parse', ...files.flatMap((f) => ['--git-path', f])], src), un = await git(['ls-files', '-u'], src);
    if (at.code || un.code) return `Git can’t say how the copy stands: ${at.err || un.err || 'it was stopped'}`;
    const k = at.out.split('\n').findIndex((f) => fs.existsSync(path.resolve(src, f))), what = ['rebase', 'rebase', 'merge', 'cherry-pick', 'revert', 'cherry-pick or revert'][k];
    if (k === 2 && !un.out) return 'The merge in the copy is resolved but not committed. Commit it (git commit --no-edit), then update again.';
    if (what) return `A ${what} in the copy isn’t finished: finish or abort it first (git status says how), then update again.`;
    return un.out ? 'Files in the copy still clash: resolve them and git add them first (git status lists them), then update again.' : '';
  }
  async function update(summary, ctx, who) {
    await ensure();
    summary = String(summary || '').trim().replace(/\s+/g, ' ').slice(0, 300);
    if (!summary) throw new Error('Say what it changes, in a line: pyl pylon update "<what changed>"');
    const half = await unfinished();
    if (half) return { out: `Not updated. ${half}`, code: 1 };
    // Everything in the copy goes in, as one change.
    await git(['add', '-A'], src);
    if ((await git(['diff', '--cached', '--quiet'], src)).code) {
      const c = await git(['commit', '-q', '-m', `${summary}\n\nMade in ${o.label || 'Pylon'}.`], src);
      if (c.code) throw new Error(`Couldn't save the change in the copy: ${c.err || c.out}`);
    }
    const from = await head();
    // What's checked and asked about is what goes in: the agent may work on in its copy while the card waits.
    const at = await head(src); // (it may be on a branch of its job)
    const on = (await git(['symbolic-ref', '--short', '-q', 'HEAD'], src)).out;
    // What the agent has on its own branch and not here stays out: said, to the user too. (Not what's here as another commit.)
    const rest = on === BRANCH ? 0 : Number((await git(['rev-list', '--count', '--cherry-pick', '--right-only', '--no-merges', `${at}...${BRANCH}`, `^${from}`])).out) || 0, many = `${rest} commit${rest === 1 ? '' : 's'}`;
    const where = on ? `the branch ${on}` : `commit ${at.slice(0, 7)}, on no branch`, left = rest ? ` Not in it: ${many} on ${BRANCH} (git log ${at.slice(0, 7)}..${BRANCH}).` : '';
    const ahead = (await git(['rev-list', '--count', `${from}..${at}`])).out;
    if (ahead === '0') return { out: `Nothing to update: the copy has no changes the Pylon in use doesn't have. It's on ${where}.${left}`, code: 1 };
    const files = (await git(['diff', '--name-only', `${from}...${at}`])).out.split('\n').filter(Boolean);
    if (files.includes('src/boot.js')) return { out: 'src/boot.js brings Pylon back when an update doesn\'t start, so it doesn\'t change through Update. Take it out of the change (git checkout in the copy) and say why it needed changing in your reply.', code: 1 };
    const bad = await checkJs(files);
    if (bad.length) return { out: `These files don't parse, so it can't go in:\n${bad.join('\n\n')}`, code: 1 };
    const dirty = (await git(['status', '--porcelain', '--', ...files])).out;
    if (dirty) return { out: `The Pylon in use has changes not saved yet in files this changes, so they'd clash:\n${dirty}\nAsk the user to commit or drop them in ${ROOT} first.`, code: 1 };
    // Packages that can't go in are said before the user is asked.
    const as = async (now) => { const t = await git(['merge-tree', '--write-tree', '--no-messages', now, at]); return t.code ? '' : t.out.split('\n')[0]; }; // '': it clashes, which the merge says
    const first = await as(from);
    if (first) try { PACKAGES.look(ROOT, ...await asksFor(first)); } catch (e) { return { out: e.message, code: 1 }; }
    const n = o.running ? o.running() : 0;
    // What changes, as said (one sentence or a few), then the question on a line of its own.
    const what = /[.!?…”"’)]$/.test(summary) ? summary : summary.replace(/[:;,]$/, '') + '.';
    // The card updates by itself after 30 seconds on show, or with Pylon left alone (main's askUser, auto), but not for a
    // change the user said no to, nor after one that didn't start: those wait for a click.
    const held = hold();
    const auto = held.failed || held.sha === at ? null : { ms: 30000, pick: 'Update Pylon', waits: () => (o.busyWith ? o.busyWith(ctx.task || '') : '') };
    const r = await o.askUser({ task: ctx.task || '', who, auto, question: `${what}${rest ? `\nNot in it: ${many} the agent has on its own branch.` : ''}\nUpdate Pylon now? It goes to GitHub too, and Pylon reopens${n ? ` (${n} working task${n === 1 ? '' : 's'} stop${n === 1 ? 's' : ''})` : ''}.`, options: [{ label: 'Update Pylon' }, { label: 'Not yet' }] });
    if (!r || r.none || !(r.picked || []).includes('Update Pylon')) { if (!held.failed && !(r && r.none)) setHold({ sha: at }); return { out: (r && r.text ? `Not updated. The user wrote: ${r.text}` : r && r.none ? 'Not updated: nobody answered in time. That is not a no: go on with other work and ask again later.' : 'Not updated: the user said not yet.') + left, code: 2 }; }
    if (!r.auto) setHold(null);
    const merge = async () => {
      let m = await git(['merge', '--ff-only', at]);
      if (m.code) m = await git(['merge', '--no-edit', at]);
      if (m.code) await git(['merge', '--abort']);
      return m;
    };
    const now = await head(), tree = await as(now);
    let m;
    try { m = tree ? await putIn(tree, now, merge) : await merge(); } catch (e) { return { out: `Not updated. ${e.message}`, code: 1 }; }
    if (m.code) { return { out: `It doesn't merge into the Pylon in use: ${m.err || m.out}\nBring the copy up to date (pyl pylon sync), fix what clashes, and update again.`, code: 1 }; }
    const to = await head();
    const p = await git(['push', 'origin', 'HEAD'], ROOT, 90000);
    relaunchSoon({ from, to, task: ctx.task || '', summary, pushed: !p.code }, who);
    return { out: `${r.auto ? 'Nobody answered in 30 seconds, so it went in by itself. ' : ''}Updated (${to.slice(0, 7)}, ${files.length} file${files.length === 1 ? '' : 's'})${p.code ? `, but pushing to GitHub failed: ${(p.err || p.out).split('\n').slice(-2).join(' ')}` : ' and pushed to GitHub'}.${m.without ? ` npm left out what's optional and meant for this computer: ${m.without}.` : ''} It took ${where}.${left} Pylon reopens in a moment; this conversation goes on after it, with a note to check it.`, code: 0 };
  }
  async function undo(commit, ctx, who) {
    if (!available()) throw new Error(why());
    const l = await updates(50), x = l.find((u) => u.id.startsWith(String(commit)) || (String(commit).length > u.id.length && String(commit).startsWith(u.id)));
    const name = x ? x.name : (await git(['log', '-1', '--format=%s', '--end-of-options', String(commit)])).out;
    if (!commit || !name) return { out: `No change “${commit}”: pyl pylon versions lists them.`, code: 64 };
    const r = await o.askUser({ task: ctx.task || '', who, question: `Undo “${name}”? It goes to GitHub too, and Pylon reopens.`, options: [{ label: 'Undo it' }, { label: 'Keep it' }] });
    if (!r || r.none || !(r.picked || []).includes('Undo it')) return { out: 'Kept: the user said no.', code: 2 };
    try { const d = await takeBack(x ? x.id : commit, { who, task: ctx.task || '' }); return { out: `Undone${d.pushed ? ' and pushed to GitHub' : ', but pushing to GitHub failed'}. Pylon reopens in a moment.`, code: 0 }; } catch (e) { return { out: e.message, code: 1 }; }
  }
  async function versions() {
    if (!available()) throw new Error(why());
    const l = await updates(20), day = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `The Pylon in use (${ROOT}, ${await branchName()}), newest first:\n${l.map((x) => `${x.id}  ${day(x.at)}  ${x.name}${x.by ? ` (${x.by})` : ''}`).join('\n')}\n\nUndo one: pyl pylon undo <its id>`;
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
    try { const m = JSON.parse(fs.readFileSync(f, 'utf8')); fs.unlinkSync(f); setHold({ failed: true }); keep(kept().filter((x) => x.to !== m.to)); return Object.assign({ failed: true }, m); } catch (e) { /* none */ }
    return null;
  }

  return { available, ensure, ensureSync, src, base, branch: BRANCH, gitDir, root: ROOT, start, agents: () => T.agents, shown: () => !!T.show, stop, stopAll, sweep, used, evaluate, text, waitFor, shot, click, key, type, pagesText, logs: (n) => T.logs.slice(-(n || 80)).join('\n') || '(nothing yet)', running: () => !!T.proc,
    // Only to read (src/job-branches.js).
    read: async (args) => { const r = await git(args); if (r.code) throw Object.assign(new Error(r.err || 'git'), { code: r.code }); return r.out; },
    update, undo, takeBack, updates, versions, sync, afterStart };
}

module.exports = { makeImprove, ROOT, BRANCH: DEFAULT_BRANCH, MARK, FAILED };
