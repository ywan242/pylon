'use strict';
// The files of a project that go online (docs/CLOUD-PROJECT.md): each part's folder packed, without what stays here: what begins
// with a dot, node_modules, files for keys, what git ignores, and of a website the folders of the other parts. A folder git ignores as a whole goes: it's what a build made.
// A key or a password in a file stops it.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const GIT = require('./git');
const { SECRET_NAME, SECRET_TEXT } = require('./files');
const { Refused } = require('./account');

const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
const isThere = (f) => fs.existsSync(f);
const LOGIN = /\b[a-z][a-z0-9+.-]{2,20}:\/\/[^\s:/@'"`<>${}]+:([^\s/@'"`<>${}]{6,})@(?!localhost\b|127\.0\.0\.1\b|\[::1\])[\w.-]+/i; // postgres://ada:hunter22@db.example.com
const MAPS = /\bAIza[\w-]{16,}/g; // Google's keys for a page are meant to be seen in it

// Where its .gitignore files begin: its repository, or the highest folder above it that has one.
function topOf(at) {
  const home = os.homedir();
  let top = at;
  for (let d = at; d !== home && path.dirname(d) !== d; d = path.dirname(d)) { if (isThere(path.join(d, '.git'))) return d; if (isThere(path.join(d, '.gitignore'))) top = d; }
  return top;
}
// The folder git keeps a repository's own things in ('' : none): in a copy of one (a worktree), .git is a file that says where.
function gitOf(top) {
  const at = path.join(top, '.git');
  try {
    if (fs.statSync(at).isDirectory()) return at;
    const own = path.resolve(top, /^gitdir: (.+)$/m.exec(fs.readFileSync(at, 'utf8'))[1].trim());
    try { return path.resolve(own, fs.readFileSync(path.join(own, 'commondir'), 'utf8').trim()); } catch (e) { return own; }
  } catch (e) { return ''; }
}
// What git ignores in those folders → { folder: Set of names in it }: by each .gitignore on the way, a repository's own list
// (.git/info/exclude) and the user's for all of theirs. Asked with a git folder of its own, empty and thrown away: a project's own
// settings can name programs for git to run, and are never read.
async function ignored(dirs) {
  const out = {}, bin = GIT.own() || GIT.find(process.env.PATH);
  if (!bin || !dirs.length) return out;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-ignored-')), owns = new Map(), env = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
  const run = (args, more, text) => new Promise((done, no) => { const p = execFile(bin, args, { maxBuffer: 64 * 1048576, timeout: 60000, ...more }, (e, said) => (e && e.code !== 1 ? no(e) : done(said))); p.stdin.on('error', () => {}); p.stdin.end(text || ''); }); // (1: nothing is)
  // One for each repository: { top, ask(names in it) → those it ignores }. A folder's name ends with a slash.
  const repo = (top, all) => {
    if (!owns.has(top)) owns.set(top, (async () => {
      const own = fs.mkdtempSync(path.join(base, 'git-')), at = { cwd: top, env: { ...env, HOME: own, GIT_DIR: own, GIT_WORK_TREE: top, GIT_CONFIG_GLOBAL: '/dev/null' } }, git = gitOf(top), list = git && path.join(git, 'info', 'exclude');
      await run(['init', '-q', '--template='], { ...at, cwd: own });
      if (list && isThere(list)) { fs.mkdirSync(path.join(own, 'info'), { recursive: true }); fs.copyFileSync(list, path.join(own, 'info', 'exclude')); }
      return { top, ask: async (names) => { // (git knows an accented letter as one piece, a disk may have it as two)
        const as = new Map(names.map((n) => [n.normalize('NFC'), n]));
        return (await run(['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.bare=false', '-c', `core.excludesFile=${all}`, 'check-ignore', '-z', '--stdin'], at, [...as.keys()].map((n) => `${n}\0`).join(''))).split('\0').filter(Boolean).map((n) => as.get(n));
      } };
    })());
    return owns.get(top);
  };
  try {
    const home = os.homedir(), all = (await run(['config', '--global', '--type=path', '--get', 'core.excludesFile'], { cwd: base, env: { ...env, HOME: home, ...(process.env.XDG_CONFIG_HOME && { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME }), ...(process.env.GIT_CONFIG_GLOBAL && { GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL }) } })).trim()
      || path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'git', 'ignore');
    await Promise.all(dirs.map(async (dir) => {
      const not = out[dir] = new Set(), above = await repo(topOf(dir), all), rel = path.relative(above.top, dir);
      // (Ignored as a whole, it goes: then only what's in it says what stays.)
      let level = [{ under: '', by: [rel && (await above.ask([`${rel}/`])).length ? await repo(dir, all) : above] }];
      while (level.length) { // a level of folders at a time, and nothing in one that stays
        const l = [], asks = new Map(), next = [];
        for (const { under, by } of level) for (const e of fs.readdirSync(path.join(dir, under), { withFileTypes: true })) if (e.name !== '.git' && e.name !== 'node_modules' && (e.isFile() || e.isDirectory())) l.push({ name: under + e.name, by, folder: e.isDirectory() });
        for (const x of l) for (const r of x.by) { if (!asks.has(r)) asks.set(r, []); asks.get(r).push(x); }
        await Promise.all([...asks].map(async ([r, xs]) => { const as = new Map(xs.map((x) => [`${path.relative(r.top, path.join(dir, x.name))}${x.folder ? '/' : ''}`, x.name])); for (const n of await r.ask([...as.keys()])) not.add(as.get(n)); }));
        // (A repository in it has a list of its own, beside what holds above it.)
        for (const x of l) if (x.folder && !not.has(x.name)) next.push({ under: `${x.name}/`, by: isThere(path.join(dir, x.name, '.git')) ? [...x.by, await repo(path.join(dir, x.name), all)] : x.by });
        level = next;
      }
    }));
  } catch (e) { throw new Refused('bad_files', `What git ignores there couldn’t be read, so nothing was sent: ${String(e.message).split('\n')[0]}`); } finally { fs.rmSync(base, { recursive: true, force: true }); }
  return out;
}

// What's in a file that mustn't go online, in words; '': nothing. holds(text): cloud-project.js's vault.
function keyIn(text, kind, holds) {
  const t = kind === 'website' ? text.replace(MAPS, '') : text, one = holds && holds(t);
  return one ? `“${one}” from the vault` : SECRET_TEXT.test(t) ? 'what looks like a key' : LOGIN.test(t) ? 'an address with a password' : '';
}

// What of a website's folder is another part's: a program's code or a database's steps are never on a page. → names in it
function others(site, l) {
  const real = (f) => { try { return fs.realpathSync.native(f); } catch (e) { return f; } }, at = real(site.dir), out = new Set(); // (as the disk writes it: “Server” may be “server”)
  for (const x of l) {
    if (x.kind === 'website') continue;
    const rel = path.relative(at, real(x.dir));
    if (!rel) throw new Refused('bad_files', `${site.name} and ${x.name} are the same folder, so anyone could read what ${x.name} is made of. Nothing was sent. Put the pages in a folder of their own.`);
    if (rel !== '..' && !rel.startsWith(`..${path.sep}`)) out.add(rel);
  }
  return out;
}

// The files of each part that has any → { part: { body, sum, n, left } }. o: { pack: cloud-cmd.js's, reach, without: a name left out at its top, holds }
async function packed(at, recipe, { pack, reach, without, holds }) {
  const l = [], out = {}, found = [];
  for (const [name, p] of Object.entries(recipe.parts)) {
    if (!p || typeof p !== 'object' || !['website', 'program', 'database'].includes(p.kind) || (p.kind === 'database' && !p.steps)) continue;
    const word = p.kind === 'database' ? 'steps' : 'folder', dir = p[word] === undefined ? '.' : p[word];
    if (typeof dir === 'string') l.push({ name, kind: p.kind, dir: reach(path.resolve(at, dir)) }); // (else Cloud says what's wrong with it)
  }
  const not = await ignored([...new Set(l.map((x) => x.dir).filter((d) => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } }))]);
  for (const x of l) {
    const { name, kind, dir } = x, skip = not[dir], theirs = kind === 'website' ? others(x, l) : new Set();
    try {
      const y = pack(dir, reach, { kind, without, skip: (f, leaf) => theirs.has(f) || SECRET_NAME.test(leaf) || (!!skip && skip.has(f)),
        see: (f, b) => { const how = b.length < 4 * 1048576 && !b.subarray(0, 8000).includes(0) && keyIn(b.toString('utf8'), kind, holds); if (how) found.push(`  ${path.join(dir, f)}: ${how}`); } });
      out[name] = { ...y, sum: sha(y.body) };
    } catch (e) { if (e.word === 'bad_files') e.message = `${name}: ${e.message}`; throw e; }
  }
  if (found.length) throw new Refused('key_in_files', `Nothing was sent: a key or a password is in the files.\n${[...new Set(found)].slice(0, 20).join('\n')}\nTake it out. A program reads it as a secret instead: its name in “secrets”, and pyl cloud secret <name> <KEY> --vault "<entry>".`, { lines: true });
  return out;
}

module.exports = { packed, ignored, keyIn };
