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
const PLACE = require('./maker-place');
const { SECRET_NAME, SECRET_TEXT } = require('./files');
const { Refused } = require('./account');
const { codeIn, listed, ALSO, RECIPE } = require('./cloud-project');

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
// (.git/info/exclude) and the user's for all of theirs. Git is asked in an empty place of its own, thrown away after, with only those lists
// copied to it: a project's own settings can name programs for git to run, and are never read.
async function ignored(dirs) {
  const out = {}, bin = GIT.own() || GIT.find(process.env.PATH);
  if (!bin || !dirs.length) return out;
  const base = PLACE.folder('pylon-ignored-'), env = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
  const run = (args, more, text) => new Promise((done, no) => { const p = execFile(bin, args, { maxBuffer: 64 * 1048576, timeout: 60000, ...more }, (e, said) => (e && e.code !== 1 ? no(e) : done(said))); p.stdin.on('error', () => {}); p.stdin.end(text || ''); }); // (1: nothing is)
  const list = (from, to) => { const s = fs.lstatSync(from, { throwIfNoEntry: false }); if (s && s.isFile()) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); } };
  // A repository's lists, for one of those folders: { top, at(a folder in it): its list counts too, ask(names in it) → those it ignores,
  // aside(a folder in it): the rules that ignore that one as a whole don't count }. A folder's name ends with a slash.
  async function repo(top, all) {
    const own = fs.mkdtempSync(path.join(base, 'git-')), tree = fs.mkdtempSync(path.join(base, 'tree-')), git = gitOf(top), mine = path.join(own, 'all');
    const o = { cwd: tree, env: { ...env, HOME: own, GIT_DIR: own, GIT_WORK_TREE: tree, GIT_CONFIG_GLOBAL: '/dev/null' } };
    await run(['init', '-q', '--template='], { ...o, cwd: own });
    if (git) list(path.join(git, 'info', 'exclude'), path.join(own, 'info', 'exclude'));
    try { fs.copyFileSync(all, mine); } catch (e) { /* they have none */ }
    const check = async (names, ...how) => {
      for (const n of names) if (n.endsWith('/')) fs.mkdirSync(path.join(tree, n), { recursive: true }); // (“tmp/” is only for a folder, so it has to be one there)
      return (await run(['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.bare=false', '-c', `core.excludesFile=${mine}`, 'check-ignore', '-z', ...how, '--stdin'], o, names.map((n) => `${n}\0`).join(''))).split('\0');
    };
    return { top, at: (rel) => list(path.join(top, rel, '.gitignore'), path.join(tree, rel.normalize('NFC'), '.gitignore')),
      ask: async (names) => { const as = new Map(names.map((n) => [n.normalize('NFC'), n])); return (await check([...as.keys()])).filter(Boolean).map((n) => as.get(n)); }, // (git knows an accented letter as one piece, a disk may have it as two)
      aside: async (rel) => {
        for (;;) {
          const [from, line, rule] = await check([`${rel.normalize('NFC')}/`], '-v');
          if (!from || rule.startsWith('!')) return;
          const file = path.resolve(tree, from), l = fs.readFileSync(file, 'utf8').split('\n');
          if (!l[line - 1]) throw new Error(`a rule in ${path.basename(file)} isn’t clear`);
          l[line - 1] = ''; fs.writeFileSync(file, l.join('\n'));
        }
      } };
  }
  try {
    const home = os.homedir(), all = (await run(['config', '--global', '--type=path', '--get', 'core.excludesFile'], { cwd: base, env: { ...env, HOME: home, ...(process.env.XDG_CONFIG_HOME && { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME }), ...(process.env.GIT_CONFIG_GLOBAL && { GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL }) } })).trim()
      || path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'git', 'ignore');
    await Promise.all(dirs.map(async (dir) => {
      const not = out[dir] = new Set(), first = await repo(topOf(dir), all), rel = path.relative(first.top, dir);
      // (Ignored as a whole, it goes: it's what a build made. Every other rule still counts in it.)
      if (rel) { const way = rel.split(path.sep); way.forEach((x, i) => first.at(way.slice(0, i).join('/'))); await first.aside(rel); }
      let level = [{ under: '', by: [first] }];
      while (level.length) { // a level of folders at a time, and nothing in one that stays
        const l = [], asks = new Map(), next = [];
        for (const { under, by } of level) {
          for (const r of by) r.at(path.relative(r.top, path.join(dir, under)));
          for (const e of fs.readdirSync(path.join(dir, under), { withFileTypes: true })) if (e.name !== '.git' && e.name !== 'node_modules' && (e.isFile() || e.isDirectory())) l.push({ name: under + e.name, by, folder: e.isDirectory() });
        }
        for (const x of l) for (const r of x.by) { if (!asks.has(r)) asks.set(r, []); asks.get(r).push(x); }
        await Promise.all([...asks].map(async ([r, xs]) => { const as = new Map(xs.map((x) => [`${path.relative(r.top, path.join(dir, x.name))}${x.folder ? '/' : ''}`, x.name])); for (const n of await r.ask([...as.keys()])) not.add(as.get(n)); }));
        // (A repository in it has lists of its own, beside what holds above it.)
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

// Looks for those in what's packed. → { see(kind, file, what's in it), stop(what to do instead): nothing goes when there was one }
function keys(holds) {
  const found = new Set();
  return { see: (kind, f, b) => { const how = b.length < 4 * 1048576 && !b.subarray(0, 8000).includes(0) && keyIn(b.toString('utf8'), kind, holds); if (how) found.add(`  ${f}: ${how}`); },
    stop: (instead) => { if (found.size) throw new Refused('key_in_files', `Nothing was sent: a key or a password is in the files.\n${[...found].slice(0, 20).join('\n')}\nTake it out. ${instead}`, { lines: true }); } };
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

// The folders of the parts that have files, and what of each stays here → [{ name, kind, dir, theirs, skip }]. Before anything is asked or
// sent it stops at what looks like a program's code among a website's pages, unless a part or its “also_pages” names it.
async function folders(at, recipe, reach) {
  const l = [], is = (d) => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } }, code = [];
  for (const [name, p] of Object.entries(recipe.parts)) {
    if (!p || typeof p !== 'object' || !['website', 'program', 'database'].includes(p.kind) || (p.kind === 'database' && !p.steps)) continue;
    const word = p.kind === 'database' ? 'steps' : 'folder', dir = p[word] === undefined ? '.' : p[word];
    if (typeof dir === 'string') l.push({ name, kind: p.kind, dir: reach(path.resolve(at, dir)) }); // (else Cloud says what's wrong with it)
  }
  const not = await ignored([...new Set(l.map((x) => x.dir).filter(is))]);
  for (const x of l) {
    x.skip = not[x.dir]; x.theirs = x.kind === 'website' ? others(x, l) : new Set();
    if (x.kind !== 'website' || !is(x.dir)) continue;
    const c = codeIn(x.dir, (f) => x.theirs.has(f) || (!!x.skip && x.skip.has(f)) || (recipe.also[x.name] || []).includes(f));
    if (c.length) code.push(`Anyone can read everything in a website’s folder, and in that of ${x.name} this looks like a program’s: ${listed(c)}. ${ALSO([...(recipe.also[x.name] || []), ...c])}`);
  }
  if (code.length) throw new Refused('bad_project', `${code.join('\n')}\nNothing was sent, and nothing was changed. See in the project what it is, without asking the user, and put ${RECIPE} right. A program is a part of its own, with its folder: then it’s on no page.`, { lines: true });
  return l;
}

// The files of each of those (folders) → { part: { body, sum, n, left, git: what of left only git keeps back } }. o: { pack: cloud-cmd.js's, reach, without: a name left out at its top, holds }
function packed(l, { pack, reach, without, holds }) {
  const out = {}, k = keys(holds);
  for (const { name, kind, dir, skip, theirs } of l) {
    try {
      const y = pack(dir, reach, { kind, without, skip: (f, leaf) => theirs.has(f) || SECRET_NAME.test(leaf) || (!!skip && skip.has(f)), see: (f, b) => k.see(kind, path.join(dir, f), b) });
      out[name] = { ...y, sum: sha(y.body), git: y.left.filter((f) => !!skip && skip.has(f) && !theirs.has(f) && !SECRET_NAME.test(path.basename(f))) };
    } catch (e) {
      if (e.word === 'bad_files' && kind === 'website' && skip && skip.has('index.html')) throw new Refused('bad_files', `${name}: git ignores ${path.join(dir, 'index.html')}, so it stays here, and a website begins with it. Is it meant to be seen? Then change that rule in .gitignore.`);
      if (e.word === 'bad_files') e.message = `${name}: ${e.message}`;
      throw e;
    }
  }
  k.stop('A program reads it as a secret instead: its name in “secrets”, and pyl cloud secret <name> <KEY> --vault "<entry>".');
  return out;
}

// What didn't go, in words, and what of it git ignores: an agent can change that rule. ('': everything went)
function leftWords(files) {
  const some = (l) => `${l.slice(0, 6).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}`;
  return Object.entries(files).filter(([, f]) => f.left.length).map(([k, f]) => {
    const rest = f.left.filter((x) => !f.git.includes(x));
    return `${k} without ${[rest.length && some(rest), f.git.length && `${some(f.git)} (git ignores ${f.git.length > 1 ? 'them' : 'it'})`].filter(Boolean).join(', and ')}`;
  }).join('; ');
}

module.exports = { folders, packed, keys, leftWords };
