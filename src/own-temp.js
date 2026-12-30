'use strict';
// Each agent's own folder for temporary files ($TMPDIR), for Claude Code, Codex, Antigravity and the commands they start.
// All shared one before, and as they pick the same names (msg.md), one sent another's text.
// It goes by the agent's id, so a turn that goes on through a restart, a command it left running and its next turn have the same.
// Short, under /tmp: a socket's whole path has room for some 104 letters, and Chrome's profile makes one far inside.
// Claude Code adds claude-<uid> to it for its commands' $TMPDIR and its own files (CLAUDE_CODE_TMPDIR).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const KEEP = require('./keep');

const DAYS = 4; // what nobody has touched for this long goes, while its agent isn't at work
const CLAUDE = 'claude-' + (process.getuid ? process.getuid() : 0);
const stat = (f) => { try { return fs.lstatSync(f); } catch (e) { return null; } };
// A folder of the user's own that only they can open, not a link.
const mine = (s) => !!s && s.isDirectory() && s.uid === process.getuid() && !(s.mode & 0o077);
const short = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 6);

// Which files under a folder are open now, or a folder a program is in: their paths. null: can't be told.
function inUse(root) {
  if (process.platform === 'linux') return linuxUse(root);
  return new Promise((ok) => execFile('/usr/sbin/lsof', ['-w', '-n', '-P', '-l', '-F', 'n', '-u', String(process.getuid())], { timeout: 60000, maxBuffer: 256 * 1024 * 1024 },
    // (It ends with 1 too when something couldn't be looked at, having listed the rest.)
    (e, out) => ok(!out || (e && (e.killed || typeof e.code !== 'number')) ? null : out.split('\n').filter((l) => l[0] === 'n' && l.includes(path.basename(root))).map((l) => l.slice(1).replace(/^.*?->/, '')))));
}
async function linuxUse(root) {
  const out = [], ls = (d) => { try { return fs.readdirSync(d); } catch (e) { return []; } }, to = (f) => { try { out.push(fs.readlinkSync(f)); } catch (e) { /* another's, or over */ } };
  for (const p of ls('/proc')) if (/^\d+$/.test(p)) { to(`/proc/${p}/cwd`); to(`/proc/${p}/exe`); for (const f of ls(`/proc/${p}/fd`)) to(`/proc/${p}/fd/${f}`); }
  try { for (const l of fs.readFileSync('/proc/net/unix', 'utf8').split('\n')) { const i = l.indexOf('/'); if (i > 0) out.push(l.slice(i)); } } catch (e) { return null; }
  return out.filter((f) => f.includes(path.basename(root)));
}

// dataDir: Pylon's own, as a second Pylon (a test copy) has its agents apart.
function ownTemp(dataDir, base = '/tmp') {
  const root = path.join(base, 'pylt-' + short(dataDir));
  const at = (id) => path.join(root, String(id).replace(/[^\w-]/g, ''));
  let said = false;
  // Made when it's needed, as the Mac clears /tmp at a restart. '': it can't be (another user's is in its place, a full
  // disk): the agent has the shared one then, as before.
  function make(...dirs) {
    try {
      for (const d of dirs) {
        try { fs.mkdirSync(d, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
        if (!mine(stat(d))) throw new Error(`${d} isn’t a folder of only this user’s`);
      }
      return dirs[dirs.length - 1];
    } catch (e) { if (!said) console.error('An agent’s temporary folder:', e.message); said = true; return ''; }
  }
  const envOf = (d) => (d ? { TMPDIR: d, CLAUDE_CODE_TMPDIR: d } : {});
  // What an agent is started with. One of its crew has a folder of its own in it.
  const env = (id) => envOf(make(root, at(id)));
  const member = (id, name) => envOf(make(root, at(id), path.join(at(id), 'crew-' + short(name))));
  // Where Claude Code keeps what an agent's commands print: its own, and the one all shared (a turn from before).
  const outs = (id) => [at(id), base].map((d) => path.join(KEEP.real(d), CLAUDE));

  // The newest anything in it was made, changed or read; Infinity when that can't be told.
  async function newest(f) {
    let s; try { s = await fs.promises.lstat(f); } catch (e) { return e.code === 'ENOENT' ? 0 : Infinity; }
    let t = Math.max(s.mtimeMs, s.ctimeMs, s.isDirectory() ? 0 : s.atimeMs);
    if (!s.isDirectory()) return t;
    let l; try { l = await fs.promises.readdir(f); } catch (e) { return Infinity; }
    for (const n of l) t = Math.max(t, await newest(path.join(f, n)));
    return t;
  }
  const list = async (d) => { try { return mine(stat(d)) ? (await fs.promises.readdir(d)).map((n) => path.join(d, n)) : []; } catch (e) { return []; } };
  // Clears: all of an agent that isn't there any more, and of the others what's old, each thing whole (a folder half
  // cleared is worse than none). there(id), busy(id): asked again right before anything goes. → how many went.
  let going = false;
  async function clear({ there, busy }, days = DAYS) {
    if (going || !mine(stat(root))) return 0;
    going = true;
    try {
      const old = Date.now() - days * 86400000, go = [];
      for (const d of await list(root)) {
        const id = path.basename(d);
        if (busy(id)) continue;
        if (!there(id)) { go.push([id, d]); continue; }
        // Claude Code's own: a folder for each folder it worked in, one for each conversation in that.
        const own = await list(path.join(d, CLAUDE)), parts = (await list(d)).filter((x) => path.basename(x) !== CLAUDE);
        for (const x of own) parts.push(...(path.basename(x)[0] === '-' && stat(x).isDirectory() ? await fs.promises.readdir(x).then((l) => l.map((n) => path.join(x, n)), () => []) : [x]));
        for (const x of parts) if (await newest(x) < old) go.push([id, x]);
      }
      if (!go.length) return 0;
      const used = await inUse(root);
      if (!used) return 0; // (the next time)
      const real = (f) => path.join(KEEP.real(path.dirname(f)), path.basename(f));
      let n = 0;
      for (const [id, f] of go) {
        const r = real(f), whole = path.dirname(f) === root;
        if (used.some((u) => [f, r].some((x) => u === x || u.startsWith(x + '/')))) continue;
        if (busy(id) || (whole ? there(id) : await newest(f) >= old)) continue;
        try { await fs.promises.rm(f, { recursive: true, force: true }); n++; } catch (e) { console.error('Clearing temporary files:', e.message); }
      }
      return n;
    } finally { going = false; }
  }
  return { root, at, env, member, outs, clear };
}

module.exports = { ownTemp, inUse, CLAUDE, DAYS };
