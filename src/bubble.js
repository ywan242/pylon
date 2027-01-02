'use strict';
// The sandbox on Linux (a Pylon on a server): what seatbelt.js is on a Mac, with the same rules, made with
// bubblewrap. What's closed is covered by an empty folder, what's only to be read is mounted read-only. Where it
// can't be made nothing runs: the command is one that says why and fails, so no caller can miss it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const KEEP = require('./keep');
const HOME = require('./home-closed');

const BWRAP = ['/usr/bin/bwrap', '/usr/local/bin/bwrap'], SOCAT = ['/usr/bin/socat', '/usr/local/bin/socat'];
const at = (l) => l.find((p) => fs.existsSync(p)) || '';
const kind = (p) => { try { const s = fs.lstatSync(p); return s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'dir' : 'file'; } catch (e) { return ''; } };

// Ways out of any sandbox, by a socket: programs there would do for the agent what it can't do itself. The screen (its
// keys and mouse are Pylon's own window's), the user's services (systemd-run), Docker, and what systemd hands to Pylon alone.
const OUT = () => ['/tmp/.X11-unix', `/run/user/${process.getuid()}`, '/run/credentials', '/run/dbus', '/run/docker.sock', '/run/containerd', '/run/podman'].map(KEEP.real).filter(kind);

// What each AI is signed in with is a file here (a Mac has its Keychain): whoever reads it is signed in as the person. An
// agent's own AI has to read its own, so its commands get a box inside that one (forCodex; Claude Code makes its own,
// forClaude). Of the others the whole folder is closed: a file put in the place of a covered one would show.
const SIGNED = { claude: () => [process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), '.credentials.json'], codex: () => [process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'auth.json'] };
const signedFile = (ai) => path.join(...SIGNED[ai]());
const signedOthers = (ai) => Object.keys(SIGNED).filter((x) => x !== ai).map((x) => SIGNED[x]()[0]);

/* ---------- Can it be made here? ---------- */
let good = false, no = '', asked = 0;
function why() {
  if (good || Date.now() - asked < 5000) return no; // (put right meanwhile: seen within seconds, without a new start)
  asked = Date.now();
  const b = at(BWRAP);
  if (!b) no = 'Agents can’t run on this server: its sandbox (bubblewrap) isn’t installed.';
  else try {
    execFileSync(b, ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--unshare-pid', '--unshare-net', '--', '/bin/true'], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 10000 });
    good = true; no = '';
  } catch (e) {
    no = `Agents can’t run on this server: its sandbox doesn’t start (${String(e.stderr || e.message).trim().split('\n')[0].slice(0, 200)}). On Ubuntu, bubblewrap needs its AppArmor profile.`;
  }
  if (no) console.error('Sandbox:', no);
  return no;
}
// Claude Code makes its own, with bubblewrap too, and says only that it failed.
const claudeWhy = () => why() || (at(SOCAT) ? '' : 'Claude Code can’t run on this server: its sandbox needs socat, which isn’t installed.');
const refuse = (words) => ['/bin/sh', ['-c', 'printf "%s\\n" "$1" >&2; exit 126', 'sandbox', words]];

/* ---------- What's mounted ---------- */
// The outermost of them: what's in a closed folder is closed with it.
const outer = (list) => { const l = [...new Set(list)]; return l.filter((p) => !l.some((d) => d !== p && inside(p, d))); };
const inside = (p, d) => p === d || p.startsWith(d === '/' ? d : d + '/'); // (names here are as written: KEEP.within is for a Mac's disk)
const depth = (p) => p.split('/').length;
const above = (list) => { const s = new Set(); for (const p of list) for (let d = path.dirname(p); d !== '/'; d = path.dirname(d)) s.add(d); return [...s].sort((a, b) => depth(a) - depth(b)); };
// Its own list of processes: another's /proc/<n>/root leads round every mount. It ends when Pylon does, or is stopped.
const BASE = ['--die-with-parent', '--unshare-pid', '--unshare-ipc'];
const OWN = ['--dev', '/dev', '--proc', '/proc'];
// A folder nobody can list or write in; one open in it can still be reached. shutOff once all in it is mounted.
const cover = (p) => (kind(p) === 'dir' ? ['--perms', '0111', '--tmpfs', p] : ['--ro-bind', '/dev/null', p]);
const shutOff = (l) => l.filter((p) => kind(p) === 'dir').flatMap((p) => ['--remount-ro', p]);

// For an agent, and what an agent made: closed to read and write, noWrite to write, and what's run or obeyed in the home folder (home-closed.js).
// ai: the AI that runs in it, whose own sign-in stays open to it. (/sys/fs/cgroup: the group with its limit, memory-order.js.)
function agent({ closed, noWrite }, ai) {
  const ssh = path.join(os.homedir(), '.ssh');
  if ((noWrite || []).map(KEEP.real).includes(KEEP.real(ssh)) && !kind(ssh)) try { fs.mkdirSync(ssh, { mode: 0o700 }); } catch (e) { /* read-only: nobody else makes it either */ } // (one that isn't there can't be mounted, and an agent could make it)
  const shut = outer((closed || []).filter(Boolean).concat(signedOthers(ai)).map(KEEP.real).concat(OUT())).filter(kind);
  const read = outer((noWrite || []).filter(Boolean).concat(HOME.closed(ai), '/sys/fs/cgroup').map(KEEP.real)).filter((p) => kind(p) && !shut.some((d) => inside(p, d)));
  return [...BASE, '--bind', '/', '/', ...OWN,
    // Each folder above them is mounted on itself: one renamed would take what's closed in it to a path nobody closed, and a mounted one can't be.
    ...above(shut.concat(read)).flatMap((d) => ['--bind', d, d]),
    ...read.flatMap((p) => ['--ro-bind', p, p]), ...shut.flatMap(cover), ...shutOff(shut)];
}

// For Pylon's own helpers: no network, nothing in closed but what's open, written only in writes. A mount follows a
// link put in a folder's place at the last moment, so each of those is known by its number, looked at from inside.
function helper({ closed, open, writes }) {
  const w = outer((writes || []).filter(Boolean)).filter(kind), r = outer((open || []).filter(Boolean)).filter((p) => kind(p) && !w.some((d) => inside(p, d)));
  const mine = w.concat(r);
  const shut = outer((closed || []).filter(Boolean).concat(OUT())).filter((p) => kind(p) && !mine.some((d) => inside(p, d)));
  const known = mine.flatMap((p) => [p, number(p)]);
  return { mounts: [...BASE, '--unshare-net', '--ro-bind', '/', '/', ...OWN, ...shut.flatMap(cover),
    ...r.sort((a, b) => depth(a) - depth(b)).flatMap((p) => ['--ro-bind', p, p]), ...w.flatMap((p) => ['--bind', p, p]), ...shutOff(shut)], known };
}
// "device:number" of what's really at p, not where a link leads.
function number(p) {
  const fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    if (fs.readlinkSync(`/proc/self/fd/${fd}`) !== p) throw new Error(`${p} is a link now, so Pylon doesn’t work in it.`);
    const s = fs.fstatSync(fd, { bigint: true });
    return `${s.dev}:${s.ino}`;
  } finally { fs.closeSync(fd); }
}
const LOOK = 'n=$1; shift; while [ "$n" -gt 0 ]; do [ "$(stat -c %d:%i -- "$1")" = "$2" ] || { printf "%s\\n" "$1 was changed for a link, so Pylon doesn’t work in it." >&2; exit 126; }; shift 2; n=$((n-1)); done; exec "$@"';

/* ---------- As seatbelt.js gives them ---------- */
// true: Pylon's sandbox is the one here. Whether it can be made, wrap says.
const available = () => true;
function wrap(cmd, args, rules, ai) {
  if (!rules) return [cmd, args];
  const n = why();
  return n ? refuse(n) : [at(BWRAP), [...agent(rules, ai), '--', cmd, ...args]];
}
function wrapHelper(cmd, args, rules) {
  if (!rules) return [cmd, args];
  const n = why();
  if (n) return refuse(n);
  try {
    const { mounts, known } = helper(rules);
    return [at(BWRAP), [...mounts, '--', '/bin/sh', '-c', LOOK, 'look', String(known.length / 2), ...known, cmd, ...args]];
  } catch (e) { return refuse(e.code === 'ELOOP' ? 'A folder was changed for a link, so Pylon doesn’t work in it.' : e.message); }
}
// Without a network, and nothing written: an app's functions (app-run.js).
function noNet(cmd, args) {
  const n = why(), shut = outer(OUT());
  return n ? refuse(n) : [at(BWRAP), [...BASE, '--unshare-net', '--ro-bind', '/', '/', ...OWN, ...shut.flatMap(cover), ...shutOff(shut), '--', cmd, ...args]];
}
// Claude Code's own sandbox: on Linux it can let commands reach any socket or none, and pyl needs Pylon's. So any, and
// the ways out are closed as folders.
// hooks: an agent whose command was refused in the home folder is told at once what to do (bin/pyl.js). Its file tools
// refuse by a rule, before any hook: those it knows from its instructions (server-words.js).
function forClaude(s, hooks) {
  s.network.allowAllUnixSockets = true;
  const shut = OUT().concat(signedFile('claude'), signedOthers('claude'));
  s.filesystem.denyRead = s.filesystem.denyRead.concat(shut);
  s.filesystem.denyWrite = s.filesystem.denyWrite.concat(shut, HOME.closed().map(KEEP.real));
  if (hooks) hooks.PostToolUseFailure = [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'pyl tasks inbox --hook', timeout: 10 }] }];
  return s;
}
// Its own tools for files aren't in that one: refused by name.
const denyClaude = () => [signedFile('claude'), ...signedOthers('claude').map((d) => d + '/**')].flatMap((p) => ['Read', 'Write', 'Edit'].map((t) => `${t}(/${p})`))
  .concat([...new Set(HOME.closed().flatMap((p) => [p, KEEP.real(p)]))].map((p) => (kind(p) === 'dir' ? p + '/**' : p)).flatMap((p) => ['Write', 'Edit'].map((t) => `${t}(/${p})`)));
// Codex's box for what its agent does, inside Pylon's: all but its sign-in, writing where the person's own user can
// (its home folder, temp, and disks). On a Mac there's none (codex.js). asks: one answer for Pylon itself, outside of
// Pylon's box, by a program that has its tools all the same: nothing written, no network.
function forCodex(asks) {
  const may = (d) => { try { fs.accessSync(d, fs.constants.W_OK); return fs.statSync(d).isDirectory(); } catch (e) { return false; } };
  const in1 = (d) => { try { return fs.readdirSync(d).map((n) => path.join(d, n)); } catch (e) { return []; } };
  const writes = asks ? [] : [os.homedir(), os.tmpdir(), ...in1('/').filter((d) => !/^\/(proc|dev|sys|run)$/.test(d)), ...['/mnt', '/media', '/srv', '/opt', '/var'].flatMap(in1)].filter(may).map(KEEP.real);
  const shut = [signedFile('codex')].concat(asks ? [signedFile('claude'), ...require('./maker-place').closed()] : []).filter(kind).map(KEEP.real);
  // All of Codex's own folder: its program writes there, its agent needs nothing in it. What else is closed in the home
  // folder Pylon's box around this one closes. (Not named here too: Codex makes a file for one it doesn't find, and where Pylon covers a folder it can't.)
  const keep = asks ? [] : [path.dirname(signedFile('codex'))].filter(kind).map(KEEP.real);
  const all = Object.fromEntries([[':root', 'read'], ...writes.map((d) => [d, 'write']), ...keep.map((p) => [p, 'read']), ...shut.map((p) => [p, 'none'])]);
  const q = JSON.stringify;
  return ['-c', 'approval_policy="never"', '-c', 'default_permissions="pylon"', '-c', `permissions.pylon.filesystem={${Object.entries(all).map(([k, v]) => `${q(k)}=${q(v)}`).join(',')}}`, '-c', `permissions.pylon.network={enabled=${!asks}}`];
}

module.exports = { LOOK, number, program: () => at(BWRAP), wrap, wrapHelper, noNet, available, why, claudeWhy, forClaude, denyClaude, forCodex, EXEC: '' };
