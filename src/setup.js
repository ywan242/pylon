'use strict';
// Setup: the developer tools agents expect on a Mac (git, Homebrew, Node, Python…), and the
// coding agents themselves. Each tool says how to find it and how to install it, without sudo where
// it can (into ~/.local); Homebrew needs the Mac's password, so it installs in Terminal, where the
// user types it. Tools agents installed for a task are added to the list (setup-tools.json in Pylon's
// data folder), so the next task knows they're here and another Mac can be set up the same way.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const KEEP = require('./keep');
const BELT = require('./seatbelt');
const path = require('path');
const PLACE = require('./maker-place');

const BREW = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'];
// Node from nodejs.org (its newest LTS) into ~/.local, when there's no Homebrew.
const NODE_TARBALL = `set -e
V=$(curl -fsSL https://nodejs.org/dist/index.tab | awk -F'\\t' 'NR>1 && $10!="-" {print $1; exit}')
A=$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/')
mkdir -p "$HOME/.local/lib" "$HOME/.local/bin"
curl -fsSL "https://nodejs.org/dist/$V/node-$V-${process.platform}-$A.tar.gz" | tar -xz -C "$HOME/.local/lib"
rm -rf "$HOME/.local/lib/node" && mv "$HOME/.local/lib/node-$V-${process.platform}-$A" "$HOME/.local/lib/node"
for b in node npm npx; do ln -sf "$HOME/.local/lib/node/bin/$b" "$HOME/.local/bin/$b"; done`;
const NODE = `command -v node >/dev/null || { if [ -x "${BREW[0]}" ] || [ -x "${BREW[1]}" ]; then brew install node; else ${NODE_TARBALL.replace(/\n/g, '\n')}\nfi; }`;

// On a server npm's own place is another (~/.npm-global), so Codex's updater would put the new one beside the one in use.
const CODEX = `${NODE}\nnpm install -g --prefix "$HOME/.local" @openai/codex`;

// kind: 'tool' (Setup) or 'agent' (Agents). cmd: the command it puts on the PATH. needs: what
// must be there first. how: 'run' (a script, here), 'apple' (Apple's own installer window),
// 'terminal' (the user types the Mac's password there).
const MAC = [
  { id: 'git', name: 'Developer tools', about: 'git, make and compilers, from Apple', cmd: 'git', how: 'apple', check: 'xcode-select -p >/dev/null && git --version' },
  { id: 'brew', name: 'Homebrew', about: 'Installs everything else', cmd: 'brew', how: 'terminal', needs: ['git'],
    install: '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"', check: 'brew --version | head -1' },
  { id: 'node', name: 'Node.js', about: 'node and npm', cmd: 'node', install: NODE, check: 'node --version' },
  { id: 'uv', name: 'uv', about: 'Python’s package and project tool', cmd: 'uv', install: 'curl -LsSf https://astral.sh/uv/install.sh | sh', check: 'uv --version' },
  { id: 'python', name: 'Python', about: 'python3, through uv', cmd: 'python3', needs: ['uv'], home: true, // (runs uv, which is in a folder agents write in)
    install: 'uv python install --default || uv python install --preview --default',
    // macOS's own python3 is a stand-in that asks for Apple's developer tools.
    check: 'p=$(command -v python3) && { [ "$p" != /usr/bin/python3 ] || xcode-select -p >/dev/null; } && python3 --version' },
  { id: 'gh', name: 'GitHub CLI', about: 'gh', cmd: 'gh', needs: ['brew'], install: 'brew install gh', check: 'gh --version | head -1' },
  { id: 'rg', name: 'ripgrep', about: 'Fast search: rg', cmd: 'rg', needs: ['brew'], install: 'brew install ripgrep', check: 'rg --version | head -1' },
  { id: 'jq', name: 'jq', about: 'JSON on the command line', cmd: 'jq', needs: ['brew'], install: 'brew install jq', check: 'jq --version' },
  // On demand: not in Install all, installed when a task needs one (pyl tools install ffmpeg).
  { id: 'ffmpeg', name: 'FFmpeg', about: 'Sound and video: cut, convert, mix, loop, measure loudness', cmd: 'ffmpeg', needs: ['brew'], install: 'brew install ffmpeg', check: 'ffmpeg -version | head -1', onDemand: true },
  // The coding agents (Settings › AI).
  // update: its own updater. A newer agent knows the newest models (an older Claude Code takes
  // "fable" to an older Fable), so Pylon keeps them current.
  { id: 'claude', kind: 'agent', name: 'Claude Code', cmd: 'claude', install: 'curl -fsSL https://claude.ai/install.sh | bash', update: 'claude update', check: 'claude --version' },
  { id: 'codex', kind: 'agent', name: 'Codex', cmd: 'codex', install: CODEX, update: process.platform === 'linux' ? CODEX : 'codex update', check: 'codex --version' },
  { id: 'antigravity', kind: 'agent', name: 'Antigravity', cmd: 'agy', install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash', update: 'agy update', check: 'agy --version' },
];

const SERVER = process.platform === 'linux' ? require('./setup-linux') : null;
const TOOLS = SERVER ? SERVER.forServer(MAC) : MAC;

// closed(): the places closed to agents.
function setUp({ dataDir, env, changed, closed }) {
  const file = path.join(dataDir, 'setup-tools.json');
  const read = () => { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(v.added) ? v : { added: [] }; } catch (e) { return { added: [] }; } };
  const write = (v) => KEEP.writeJson(file, v);
  const state = new Map(); // id → { state: 'installing' | 'waiting' | 'failed', message, log }
  const found = new Map(); // id → { ok, version }
  let queue = []; // Install all: what's left, in order
  const tell = () => { try { changed && changed(); } catch (e) { /* page gone */ } };

  // Added by agents: { id, name, cmd, install, about, by, at }. Installed with brew, npm, uv…
  const added = () => read().added.map((t) => Object.assign({ kind: 'tool', added: true, needs: /^brew /.test(t.install) ? ['brew'] : /^(npm|npx) /.test(t.install) ? ['node'] : /^uv /.test(t.install) ? ['uv'] : [], check: `${t.cmd} --version 2>&1 | head -1 || command -v ${t.cmd}` }, t));
  const all = () => TOOLS.concat(added());
  const get = (id) => all().find((t) => t.id === id || t.cmd === id);

  async function shellEnv() { return Object.assign({}, await env(), { HOMEBREW_NO_AUTO_UPDATE: '1', NONINTERACTIVE: '1' }); }
  // shut: only looks. An agent may have written the program it runs, so it reads nothing closed, writes nothing and has no network.
  function sh(script, e, ms, shut) {
    const [bin, args] = shut && closed ? BELT.wrapHelper('/bin/bash', ['-c', script], { closed: closed().map(KEEP.real), open: [], writes: [] }) : ['/bin/bash', ['-c', script]];
    return new Promise((resolve) => execFile(bin, args, { env: e, timeout: ms || 15000 }, (err, out) => resolve({ ok: !err, out: String(out || '').trim(), timedOut: !!(err && err.killed) })));
  }
  async function check(t, e) {
    // command -v first: a missing command answers quickly, without its own stand-in (Apple's git).
    const r = await sh(`command -v ${t.cmd} >/dev/null 2>&1 && { ${t.check}; }`, e || await shellEnv(), 10000, (t.kind || 'tool') === 'tool');
    // A look that ran out of time (a busy Mac) says nothing: what was found stands.
    if (r.timedOut && found.has(t.id)) return found.get(t.id).ok;
    const ok = r.ok && !!r.out;
    found.set(t.id, { ok, version: ok ? ((r.out.split('\n')[0].match(/\d+(\.\d+)+/) || [''])[0]) : '' });
    if (ok && state.has(t.id) && state.get(t.id).state !== 'installing') state.delete(t.id);
    return ok;
  }
  async function refresh() {
    const e = await shellEnv();
    await Promise.all(all().map((t) => check(t, e)));
    tell();
    return list();
  }
  const has = (id) => !!(found.get(id) || {}).ok;
  // Installed for an agent without asking: the tools on Pylon's own list, and Homebrew's formulas. It runs outside the
  // agent's limits, so any other command (a script, an app, a package from npm or a tap) still takes the user's yes.
  const FORMULA = /^brew install (?:--formula )?([a-z0-9][a-z0-9+._@-]*)$/;
  const free = (t) => (t.kind || 'tool') === 'tool' && (t.added ? FORMULA.test(t.install) : (t.how || 'run') === 'run' && !t.home);
  // --formula: a name Homebrew has no formula for would be an app otherwise.
  const runs = (t) => (t.added ? t.install.replace(FORMULA, 'brew install --formula $1') : t.install || '');
  // The Mac's own programs and Homebrew's first: a folder agents write in may come before them on the PATH.
  const firm = (e) => Object.assign(e, { PATH: ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', e.PATH].filter(Boolean).join(':'), HOMEBREW_NO_INSTALL_UPGRADE: '1' });
  function list(kind) {
    return all().filter((t) => !kind || (t.kind || 'tool') === kind).map((t) => {
      const f = found.get(t.id) || {};
      const s = state.get(t.id) || {};
      const missing = (t.needs || []).filter((n) => !has(n)).map((n) => (get(n) || {}).name || n);
      return { id: t.id, kind: t.kind || 'tool', name: t.name, about: t.about || '', cmd: t.cmd, runs: runs(t), asks: !!t.added && !free(t), added: !!t.added, by: t.by || '', ok: !!f.ok, version: f.version || '',
        state: s.state || '', message: s.message || '', free: free(t) && !missing.length, needs: missing, how: t.how || 'run', onDemand: !!t.onDemand };
    });
  }

  // Watches for something installed outside Pylon (Apple's window, Terminal) to turn up.
  const watching = new Set();
  function watch(t) {
    if (watching.has(t.id)) return;
    watching.add(t.id);
    const until = Date.now() + 30 * 60 * 1000;
    const tick = async () => {
      if (!state.has(t.id) || state.get(t.id).state !== 'waiting') { watching.delete(t.id); return; }
      if (await check(t)) { watching.delete(t.id); tell(); next(); return; }
      if (Date.now() > until) { state.set(t.id, { state: 'failed', message: 'It didn’t finish. Try again.' }); watching.delete(t.id); tell(); next(); return; }
      setTimeout(tick, 4000);
    };
    setTimeout(tick, 4000);
  }

  // how: the command an agent was let run; changed since, it isn't run.
  const agreed = new Map();
  async function install(id, how, queued) {
    const t = get(id);
    if (!t) return { ok: false, message: `No tool “${id}”.` };
    if (!queued) { if (how === undefined) agreed.delete(t.id); else agreed.set(t.id, how); }
    if (agreed.has(t.id) && agreed.get(t.id) !== runs(t)) { state.set(t.id, { state: 'failed', message: 'How it installs was changed meanwhile.' }); tell(); return { ok: false, message: 'How it installs was changed meanwhile.' }; }
    if (await check(t)) { tell(); return { ok: true, already: true }; }
    const s = state.get(t.id);
    if (s && (s.state === 'installing' || s.state === 'waiting')) return { ok: true, started: true };
    const missing = (t.needs || []).filter((n) => !has(n));
    if (missing.length) {
      // Install what it needs first, then it (Install all goes in order); one that failed, again.
      for (const n of missing.concat(t.id)) if ((state.get(n) || {}).state === 'failed') state.delete(n);
      queue = missing.concat(t.id, queue.filter((q) => q !== t.id && !missing.includes(q)));
      return next();
    }
    if (t.how === 'apple') {
      await sh('xcode-select --install', await shellEnv());
      state.set(t.id, { state: 'waiting', message: 'Finish in Apple’s window' });
      tell(); watch(t);
      return { ok: true, started: true };
    }
    if (t.how === 'terminal') {
      // A .command file opens in Terminal and runs there: the user types the Mac's password.
      // (Where no agent reaches: one could put its own in its place before Terminal reads it.)
      const f = path.join(PLACE.folder('install-'), `pylon-install-${t.id}.command`);
      fs.writeFileSync(f, `#!/bin/bash\necho "Installing ${t.name} for Pylon. Type your Mac’s password when asked."\n${t.install}\necho\necho "Done. You can close this window."\n`, { mode: 0o755 });
      execFile('/usr/bin/open', ['-a', 'Terminal', f], () => {});
      state.set(t.id, { state: 'waiting', message: 'Finish in Terminal: type your Mac’s password there' });
      tell(); watch(t);
      return { ok: true, started: true };
    }
    state.set(t.id, { state: 'installing', message: '', log: '' });
    tell();
    const e = firm(await shellEnv());
    const ok = await new Promise((resolve) => {
      const p = spawn('/bin/bash', ['-c', runs(t)], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
      const add = (d) => { const s2 = state.get(t.id); if (s2) s2.log = (s2.log + d.toString()).slice(-4000); };
      p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
      p.stdout.on('data', add); p.stderr.on('data', add);
      const timer = setTimeout(() => p.kill('SIGTERM'), 20 * 60 * 1000);
      p.on('error', () => resolve(false));
      p.on('exit', (code) => { clearTimeout(timer); resolve(code === 0); });
    });
    const log = (state.get(t.id) || {}).log || '';
    const works = await check(t, await shellEnv());
    if (works) state.delete(t.id);
    else state.set(t.id, { state: 'failed', message: lastLine(log) || (ok ? `Installed, but ${t.cmd} isn’t found.` : lastSaid(log) || 'It didn’t install.'), log });
    tell();
    next(); // what's left of Install all goes on, also when this one failed
    return works ? { ok: true } : { ok: false, message: state.get(t.id).message };
  }
  const lastSaid = (log) => String(log).replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').pop().trim().slice(0, 200);
  const lastLine = (log) => String(log).replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => /error|fail|denied|not found|unable|can.t/i.test(l)).pop() || '';

  // The next in Install all's queue whose needs are met.
  function next() {
    queue = queue.filter((id) => !has(id));
    const busy = [...state.values()].some((s) => s.state === 'installing' || s.state === 'waiting');
    if (busy) return { ok: true, started: true };
    const id = queue.find((q) => { const t = get(q); return t && !(state.get(t.id) || {}).state && (t.needs || []).every((n) => has(n)); });
    if (!id) { queue = []; return { ok: true }; }
    queue = queue.filter((q) => q !== id);
    install(id, undefined, true).catch(() => {});
    return { ok: true, started: true };
  }
  // (Not an agent's own command: that one is read first, on its row or its card.)
  async function installAll() {
    await refresh();
    queue = all().filter((t) => (t.kind || 'tool') === 'tool' && !t.onDemand && !(t.added && !free(t)) && !has(t.id)).map((t) => t.id);
    // Each one's needs go before it.
    const order = [];
    const put = (id) => { if (order.includes(id) || has(id)) return; for (const n of (get(id) || {}).needs || []) put(n); order.push(id); };
    for (const id of queue) if ((state.get(id) || {}).state === 'failed') state.delete(id); // try it again
    queue.forEach(put);
    queue = order;
    for (const id of order) agreed.set(id, runs(get(id))); // (what they are now: one changed while the others install isn't run)
    return next();
  }

  // Brings an installed agent up to date with its own updater. Returns whether its version changed.
  async function update(id) {
    const t = get(id);
    if (!t || !t.update || !(await check(t))) return { ok: false, changed: false };
    const was = (found.get(t.id) || {}).version;
    const r = await sh(t.update + ' 2>&1', await shellEnv(), 10 * 60 * 1000);
    await check(t);
    const now = (found.get(t.id) || {}).version;
    const v = read(); v.updated = Object.assign({}, v.updated, { [t.id]: Date.now() }); write(v);
    tell();
    return { ok: r.ok, changed: !!now && now !== was, was, now };
  }
  const lastUpdated = (id) => ((read().updated || {})[id]) || 0;

  // An agent installed something: on the list from now on.
  function add({ cmd, name, install: how, about, by }) {
    cmd = String(cmd || '').trim();
    if (!/^[A-Za-z0-9._+-]{1,40}$/.test(cmd)) throw new Error('Give the command it adds, like ffmpeg.');
    how = String(how || '').trim();
    if (how.length > 300 || /[\p{Cc}\p{Cf}]/u.test(how)) throw new Error('One line, up to 300 characters: the user reads it before it runs. Something longer goes in a folder of yours instead.');
    if (!how) throw new Error(`Say how it installs: --install "${SERVER ? 'uv tool install yt-dlp' : 'brew install ffmpeg'}".`);
    const no = SERVER && SERVER.cant(how);
    if (no) throw new Error(no);
    const v = read();
    const known = TOOLS.find((t) => t.cmd === cmd);
    if (known) return { already: known.name };
    v.added = v.added.filter((t) => t.cmd !== cmd).concat({ id: cmd, cmd, name: String(name || cmd).slice(0, 40), install: how, about: String(about || '').slice(0, 120), by: String(by || '').slice(0, 40), at: Date.now() });
    write(v);
    check(get(cmd)).then(tell);
    return { added: cmd };
  }
  function remove(cmd) {
    const v = read();
    const n = v.added.length;
    v.added = v.added.filter((t) => t.cmd !== cmd && t.id !== cmd);
    write(v);
    tell();
    return n !== v.added.length;
  }
  // For agents: one line per tool.
  function memo() {
    return list('tool').map((t) => `  ${t.cmd.padEnd(10)} ${t.ok ? (t.version || 'installed').padEnd(22) : 'not installed'.padEnd(22)} ${t.name}${t.about ? ' — ' + t.about : ''}${t.added ? ` (added${t.by ? ' by ' + t.by : ''})` : ''}`).join('\n');
  }
  return { list, refresh, install, installAll, add, remove, memo, update, lastUpdated, check: (id) => { const t = get(id); return t ? check(t).then((ok) => { tell(); return ok; }) : Promise.resolve(false); } };
}

module.exports = { setUp, TOOLS };
