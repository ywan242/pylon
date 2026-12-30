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

// The script that puts the new app in the old one's place. The old one stays whole until the new one is there: that's
// copied next to it first (it may come from another disk), then the two change places; if that fails the old one goes
// back. open: 'front', 'behind' (what the user is in stays in front) or '' (not at all): whichever of the two it is by then.
function swapScript({ pid, bundle, staged, dir, open, sleep }) {
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`, by = (x) => q(path.join(path.dirname(bundle), `.${path.basename(bundle, '.app')}-${x}.app`));
  return [
    '#!/bin/sh',
    `app=${q(bundle)} new=${by('new')} old=${by('old')}`,
    `while kill -0 ${pid} 2>/dev/null; do sleep 0.3; done`,
    'rm -rf "$new" "$old"',
    `if mv ${q(staged)} "$new" && [ -x "$new/Contents/MacOS/Pylon" ]; then`,
    '  xattr -dr com.apple.quarantine "$new" 2>/dev/null',
    // Signed by Pylon's maker: kept. Otherwise signed for this Mac, as Apple silicon requires.
    '  codesign -dv --verbose=2 "$new" 2>&1 | grep -q \'^Authority=Developer ID Application\' || codesign --force --deep --sign - "$new" >/dev/null 2>&1',
    '  if mv "$app" "$old"; then mv "$new" "$app" || mv "$old" "$app"; fi',
    'fi',
    '[ -d "$app" ] && rm -rf "$new" "$old"',
    '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app" >/dev/null 2>&1',
    // (Asked again: macOS may still be done with the one that just quit.)
    open ? `for i in 1 2 3 4 5; do open ${open === 'behind' ? '-g ' : ''}"$app" && break; sleep ${sleep || 2}; done` : '',
    `rm -rf ${q(dir)}`,
  ].filter(Boolean).join('\n') + '\n';
}

// quiet(): nobody would notice a restart, so one that's ready goes in by itself. unseen(): its window is closed, and stays so.
// comesBack(): said before Pylon closes to open again, so its agents go on meanwhile.
// tried: where it's kept which version it last went to by itself.
function setUp({ tried, prompt, feed, changed, loginEnv, comesBack, unseen, quiet }) { // loginEnv: the user's shell's, for npm: opened from the Dock, Pylon doesn't have its PATH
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
    if (installed) {
      let why = '';
      try { if (restart()) return { ok: true }; } catch (e) { why = e.message; }
      state.restarting = false; again();
      return { ok: false, message: why ? `Couldn’t update: ${why}` : 'The downloaded update is gone. Pylon is getting it again.' };
    }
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

  // macOS clears what's been in its temporary folder for days: an update that waited there is fetched again.
  const there = () => !!staged && fs.existsSync(path.join(staged, 'Contents', 'MacOS', 'Pylon'));
  function again() { staged = ''; swapOnQuit = false; state.ready = ''; tell(); setTimeout(check, 1000); }
  // A small script outside the app swaps it once Pylon has quit, then (on Restart) opens it.
  function swap(reopen) {
    if (!there()) return false;
    const dir = path.dirname(path.dirname(staged)), sh = path.join(dir, 'swap.sh');
    fs.writeFileSync(sh, swapScript({ pid: process.pid, bundle, staged, dir, open: reopen ? (unseen && unseen() ? 'behind' : 'front') : '' }), { mode: 0o755 });
    spawn('/bin/sh', [sh], { detached: true, stdio: 'ignore' }).on('error', (e) => console.error('Updating:', e.message)).unref();
    staged = ''; swapOnQuit = false;
    return true;
  }
  function restart() { if (!swap(true)) return false; if (comesBack) comesBack(); app.quit(); return true; }
  app.on('will-quit', () => { if (swapOnQuit) swap(false); });

  // With nobody there: once to each version, so one that doesn't go in isn't tried again and again, closing Pylon each time.
  // (It still waits for the user's Restart, or for Pylon to quit.)
  const last = () => { try { return JSON.parse(fs.readFileSync(tried, 'utf8')).version || ''; } catch (e) { return ''; } };
  async function byItself() {
    const free = () => state.ready && !closing && !going;
    if (!tried || !quiet || !free() || last() === state.ready || !(await quiet()) || !free()) return;
    if (!there()) { again(); return; }
    fs.writeFileSync(tried, JSON.stringify({ version: state.ready, at: Date.now() }));
    await updateNow(true);
  }

  if (installed) {
    if (tried && newer(last(), state.version)) console.error(`Updating by itself to ${last()} didn’t work: this is still ${state.version}`);
    // Downloads left by an earlier run that quit before swapping (killed, or it crashed). Not from
    // a second Pylon with its own data folder: the main one may have one waiting.
    if (!process.env.PYLON_DATA_DIR) try {
      for (const n of fs.readdirSync(app.getPath('temp'))) if (n.startsWith('pylon-update-')) fs.rmSync(path.join(app.getPath('temp'), n), { recursive: true, force: true });
    } catch (e) { /* nothing to clear */ }
    setTimeout(check, 30 * 1000);
    setInterval(check, EVERY).unref();
    setInterval(() => byItself().catch((e) => console.error('Updating by itself:', e.message)), 60 * 1000).unref();
  }
  return { check, updateNow, state: () => Object.assign({}, state), restart: () => (state.ready ? (updateNow(true), true) : false) };
}

module.exports = { setUp, newer, swapScript };
