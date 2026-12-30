// Pylon updates itself from the GitHub releases install.sh installs from. A newer release is
// downloaded in the background; a card says it's ready, and Restart (or quitting later) swaps the
// app for it. Only an installed Pylon does this: one built from a checkout runs that checkout.
// It keeps looking while one waits: a newer release replaces the one waiting, so a Pylon left
// running through several releases restarts straight into the newest.
const { app, net } = require('electron');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO = 'ywan242/pylon';
const ASSET = 'Pylon-mac-arm64.tar.xz';
const EVERY = 60 * 60 * 1000;
const STALL = 60 * 1000; // nothing from GitHub for this long: given up, to try again

const newer = (a, b) => { // is version a above b?
  const p = (v) => String(v).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
// Fetches url, given up when nothing comes for a while; got(bytes, of): as it comes in.
async function get(url, headers, got) {
  const stop = new AbortController();
  let t = null, late = false, n = 0;
  const alive = () => { clearTimeout(t); t = setTimeout(() => { late = true; stop.abort(); }, STALL); };
  alive();
  try {
    // no-store: GitHub's answer may be kept a minute, and a release that has just come out was
    // missed; and 100 MB, needed once, don't go into the cache of the session Pylon's window loads in.
    const r = await net.fetch(url, { cache: 'no-store', headers: headers || {}, signal: stop.signal });
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    const of = +r.headers.get('content-length') || 0, parts = [], body = r.body.getReader();
    for (;;) {
      const { done, value } = await body.read();
      if (done) break;
      alive(); parts.push(value); n += value.length;
      if (got) got(n, of);
    }
    return Buffer.concat(parts);
  } catch (e) {
    if (late) throw new Error('GitHub stopped answering. Try again.');
    throw /^net::/.test(e.message) ? new Error(n ? 'The download broke off. Try again.' : 'Couldn’t reach GitHub. Try again.') : e;
  } finally { clearTimeout(t); }
}
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { timeout: 120000 }, (e) => (e ? reject(e) : resolve())));

// The Apple team that signed an app with Developer ID, or ''. whole: its signature checked first.
function teamOf(bundle, whole) {
  return new Promise((resolve) => {
    const read = () => execFile('/usr/bin/codesign', ['-dv', '--verbose=2', bundle], { timeout: 60000 }, (e, out, err) => {
      const t = String(err || '');
      resolve(!e && /^Authority=Developer ID Application/m.test(t) ? ((/^TeamIdentifier=(\w+)/m.exec(t) || [])[1] || '') : '');
    });
    if (!whole) return read();
    execFile('/usr/bin/codesign', ['--verify', '--deep', bundle], { timeout: 120000 }, (e) => (e ? resolve('') : read()));
  });
}

// quiet(): nobody would notice a restart, so one that's ready goes in by itself. unseen(): its window is closed, and stays so.
// comesBack(): said before Pylon closes to open again, so its agents go on meanwhile.
function setUp({ prompt, feed, changed, loginEnv, comesBack, unseen, quiet }) { // loginEnv: the user's shell's, for npm: opened from the Dock, Pylon doesn't have its PATH
  const bundle = path.resolve(process.execPath, '..', '..', '..'); // …/Pylon.app
  let installed = false;
  try { installed = /\.app$/.test(bundle) && !fs.lstatSync(path.join(process.resourcesPath, 'app')).isSymbolicLink(); } catch (e) { /* not an app */ }
  const url = feed || process.env.PYLON_UPDATE_FEED || `https://api.github.com/repos/${REPO}/releases/latest`;
  const state = { installed, version: app.getVersion(), latest: '', ready: '', restarting: false, checking: false, downloading: false, progress: 0, error: '' }; // progress: of the download, 0 to 1
  let staged = '', swapOnQuit = false;
  const tell = () => { try { if (changed) changed(Object.assign({}, state)); } catch (e) { /* the window may be gone */ } };

  // One at a time: a click while the hourly one runs waits for that one's answer.
  let checking = null;
  function check() {
    if (!installed) return Promise.resolve(state);
    if (!checking) checking = look().finally(() => { checking = null; });
    return checking;
  }
  async function look() {
    state.checking = true; state.error = ''; tell();
    try {
      const rel = JSON.parse(await get(url, { accept: 'application/vnd.github+json' }));
      state.latest = String(rel.tag_name || '').replace(/^v/, '');
      const asset = (rel.assets || []).find((a) => a.name === ASSET);
      if (state.latest && asset && newer(state.latest, state.ready || state.version)) await fetchUpdate(asset);
    } catch (e) { state.error = e.message; }
    state.checking = false; tell();
    return state;
  }

  // A click looks and downloads; with one ready, a click restarts into it. Never both at once: the user
  // says when Pylon closes. (go: from Restart to update only, never guessed from what's ready.) One at a time.
  let going = null, closing = false;
  function updateNow(go) {
    if (going && go && !closing) return going.then(() => updateNow(true)); // (a look still under way: after it)
    if (!going) closing = !!go;
    if (!going) going = (go ? restartNow() : lookNow()).finally(() => { going = null; });
    return going;
  }
  async function lookNow() {
    if (!installed) return fromSource(false);
    if (!state.ready) await check();
    return state.ready ? { ok: true } : { ok: false, message: state.error || 'Pylon is up to date.' };
  }
  async function restartNow() {
    if (!state.ready) return { ok: false, message: 'Check for updates first.' };
    state.restarting = true; tell();
    if (installed) { restart(); return { ok: true }; }
    const r = await fromSource(true).catch((e) => ({ ok: false, message: e.message }));
    if (!r.ok) { state.restarting = false; tell(); }
    return r;
  }

  // A Pylon run from a checkout: the newest code is a git pull away (and npm install, when the
  // packages changed); then it reopens on it. The first click only looks (git fetch): the code under a
  // running Pylon changes just before it closes, not while it waits.
  let needNpm = false; // (kept: one that failed is run again at the next click)
  async function fromSource(go) {
    let own = {};
    const { execFile } = require('child_process');
    const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { cwd: dir, timeout: 5 * 60 * 1000, env: Object.assign({}, process.env, { PATH: [own.PATH, process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(':') }) },
      (err, out, errOut) => resolve({ ok: !err, out: String(out || ''), err: String(errOut || err && err.message || '') })));
    let dir = '';
    try { dir = fs.realpathSync(app.getAppPath()); } catch (e) { return { ok: false, message: 'Couldn’t find Pylon’s folder.' }; }
    const versionOf = (text) => { try { return JSON.parse(text).version || ''; } catch (e) { return ''; } };
    state.checking = true; state.error = ''; tell();
    try {
      if (!go) {
        const got = await run('git', ['fetch', '--quiet']), more = await run('git', ['rev-list', '--count', 'HEAD..@{u}']);
        if (!got.ok || !more.ok) { state.error = 'Couldn’t look for updates: ' + ((got.ok ? more : got).err.trim().split('\n').pop() || 'git fetch failed'); return { ok: false, message: state.error }; }
        const here = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
        if (!+more.out && versionOf(here) === app.getVersion()) { state.latest = app.getVersion(); return { ok: false, message: 'Pylon is up to date.' }; }
        state.ready = state.latest = versionOf(+more.out ? (await run('git', ['show', '@{u}:package.json'])).out : here) || 'A newer Pylon';
        return { ok: true };
      }
      const before = (await run('git', ['rev-parse', 'HEAD'])).out.trim();
      const pull = await run('git', ['pull', '--ff-only']);
      if (!pull.ok) return { ok: false, message: 'Couldn’t update: ' + (pull.err.trim().split('\n').pop() || 'git pull failed') };
      const after = (await run('git', ['rev-parse', 'HEAD'])).out.trim();
      // What it's made with changed, not only its version.
      const madeWith = (text) => { try { const x = JSON.parse(text); return JSON.stringify([x.dependencies, x.devDependencies, x.optionalDependencies]); } catch (e) { return text; } };
      if (before !== after && madeWith((await run('git', ['show', `${before}:package.json`])).out) !== madeWith((await run('git', ['show', `${after}:package.json`])).out)) needNpm = true;
      if (needNpm) {
        own = await Promise.resolve(loginEnv ? loginEnv() : null).catch(() => null) || {};
        const npm = await run('npm', ['install', '--no-audit', '--no-fund']);
        if (!npm.ok) return { ok: false, message: 'Updated the code, but npm install failed: ' + npm.err.trim().split('\n').pop() };
        needNpm = false;
      }
      if (comesBack) comesBack();
      app.relaunch();
      app.quit();
      return { ok: true };
    } finally { state.checking = false; tell(); }
  }

  async function fetchUpdate(asset) {
    state.downloading = true; state.progress = 0; tell();
    try { await fetchBuild(asset); } finally { state.downloading = false; tell(); }
  }
  async function fetchBuild(asset) {
    const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'pylon-update-'));
    try {
      const all = await get(asset.browser_download_url, null, (n, of) => { state.progress = Math.min(1, n / (asset.size || of || Infinity)); });
      if (asset.size && all.length !== asset.size) throw new Error('The download broke off. Try again.');
      fs.writeFileSync(path.join(dir, 'pylon.tar.xz'), all);
      fs.mkdirSync(path.join(dir, 'x'));
      await run('/usr/bin/tar', ['-xJf', path.join(dir, 'pylon.tar.xz'), '-C', path.join(dir, 'x')]);
      if (!fs.existsSync(path.join(dir, 'x', 'Pylon.app', 'Contents', 'MacOS', 'Pylon'))) throw new Error('The download isn’t a Pylon build.');
      // A Pylon signed by its maker takes only a build signed by the same maker, whole.
      const team = await teamOf(bundle);
      if (team && (await teamOf(path.join(dir, 'x', 'Pylon.app'), true)) !== team) throw new Error('The download isn’t signed by Pylon’s maker, so it wasn’t installed.');
      fs.rmSync(path.join(dir, 'pylon.tar.xz'), { force: true });
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; } // the one waiting, if any, stays
    // A newer one takes the place of the one waiting.
    if (staged) fs.rmSync(path.dirname(path.dirname(staged)), { recursive: true, force: true });
    staged = path.join(dir, 'x', 'Pylon.app');
    state.ready = state.latest;
    swapOnQuit = true; // not restarting now still gets it, the next time Pylon quits
  }

  // No card: the sidebar's Update Pylon row and Settings › About say it's ready until you act.

  // A small script outside the app swaps it once Pylon has quit, then (on Restart) opens it.
  function swap(reopen) {
    if (!staged || !fs.existsSync(staged)) return;
    const sh = path.join(path.dirname(path.dirname(staged)), 'swap.sh');
    const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
    fs.writeFileSync(sh, [
      '#!/bin/sh',
      `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done`,
      `rm -rf ${q(bundle)} && mv ${q(staged)} ${q(bundle)} || exit 1`,
      `xattr -dr com.apple.quarantine ${q(bundle)} 2>/dev/null`,
      // Signed by Pylon's maker: kept. Otherwise signed for this Mac, as Apple silicon requires.
      `codesign -dv --verbose=2 ${q(bundle)} 2>&1 | grep -q '^Authority=Developer ID Application' || codesign --force --deep --sign - ${q(bundle)} >/dev/null 2>&1`,
      `/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f ${q(bundle)} >/dev/null 2>&1`,
      reopen ? `open ${unseen && unseen() ? '-g ' : ''}${q(bundle)}` : '', // (-g: what the user is in stays in front)
      `rm -rf ${q(path.dirname(path.dirname(staged)))}`,
    ].join('\n') + '\n', { mode: 0o755 });
    spawn('/bin/sh', [sh], { detached: true, stdio: 'ignore' }).unref();
    staged = ''; swapOnQuit = false;
  }
  function restart() { if (comesBack) comesBack(); swap(true); app.quit(); }
  app.on('will-quit', () => { if (swapOnQuit) swap(false); });

  if (installed) {
    // Downloads left by an earlier run that quit before swapping (killed, or it crashed). Not from
    // a second Pylon with its own data folder: the main one may have one waiting.
    if (!process.env.PYLON_DATA_DIR) try {
      for (const n of fs.readdirSync(app.getPath('temp'))) if (n.startsWith('pylon-update-')) fs.rmSync(path.join(app.getPath('temp'), n), { recursive: true, force: true });
    } catch (e) { /* nothing to clear */ }
    setTimeout(check, 30 * 1000);
    setInterval(check, EVERY).unref();
    setInterval(() => { try { if (state.ready && !closing && !going && quiet && quiet()) updateNow(true); } catch (e) { console.error('Updating by itself:', e.message); } }, 60 * 1000).unref();
  }
  return { check, updateNow, state: () => Object.assign({}, state), restart: () => (state.ready ? (updateNow(true), true) : false) };
}

module.exports = { setUp, newer };
