'use strict';
// The files of a project that go online (docs/CLOUD-PROJECT.md): each part's folder packed, without what stays here: what begins
// with a dot, node_modules, files for keys, and what git ignores. A folder git ignores as a whole goes: it's what a build made.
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
// What git ignores in those folders → { folder: Set of names in it }. With a git folder of its own, empty and thrown away: a
// project's own settings can name programs for git to run, and are never read.
async function ignored(dirs) {
  const out = {}, bin = GIT.own() || GIT.find(process.env.PATH);
  if (!bin || !dirs.length) return out;
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-ignored-'));
  const git = (top, args) => new Promise((done, no) => execFile(bin, ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.bare=false', '-c', 'core.precomposeUnicode=true', ...args],
    { cwd: top, maxBuffer: 64 * 1048576, timeout: 60000, env: { PATH: process.env.PATH, HOME: own, GIT_DIR: own, GIT_WORK_TREE: top, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } },
    (e, text) => (e && !(e.code === 1 && args[0] === 'check-ignore') ? no(e) : done(text))));
  try {
    await git(own, ['init', '-q', '--template=']);
    await Promise.all(dirs.map(async (dir) => {
      const top = topOf(dir), rel = path.relative(top, dir);
      if (rel && await git(top, ['check-ignore', '--', rel])) return;
      const l = (await git(top, ['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory', '--', rel || '.'])).split('\0').filter(Boolean);
      out[dir] = new Set(l.map((f) => path.relative(rel || '.', f.replace(/\/$/, ''))));
    }));
  } catch (e) { throw new Refused('bad_files', `What git ignores there couldn’t be read, so nothing was sent: ${String(e.message).split('\n')[0]}`); } finally { fs.rmSync(own, { recursive: true, force: true }); }
  return out;
}

// What's in a file that mustn't go online, in words; '': nothing. holds(text): cloud-project.js's vault.
function keyIn(text, kind, holds) {
  const t = kind === 'website' ? text.replace(MAPS, '') : text, one = holds && holds(t);
  return one ? `“${one}” from the vault` : SECRET_TEXT.test(t) ? 'what looks like a key' : LOGIN.test(t) ? 'an address with a password' : '';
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
  for (const { name, kind, dir } of l) {
    const skip = not[dir];
    try {
      const x = pack(dir, reach, { kind, without, skip: (f, leaf) => SECRET_NAME.test(leaf) || (!!skip && skip.has(f)),
        see: (f, b) => { const how = b.length < 4 * 1048576 && !b.subarray(0, 8000).includes(0) && keyIn(b.toString('utf8'), kind, holds); if (how) found.push(`  ${path.join(dir, f)}: ${how}`); } });
      out[name] = { ...x, sum: sha(x.body) };
    } catch (e) { if (e.word === 'bad_files') e.message = `${name}: ${e.message}`; throw e; }
  }
  if (found.length) throw new Refused('key_in_files', `Nothing was sent: a key or a password is in the files.\n${[...new Set(found)].slice(0, 20).join('\n')}\nTake it out. A program reads it as a secret instead: its name in “secrets”, and pyl cloud secret <name> <KEY> --vault "<entry>".`, { lines: true });
  return out;
}

module.exports = { packed, ignored, keyIn };
