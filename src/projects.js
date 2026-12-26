'use strict';
// Projects (docs/PROJECTS.md): a project is a place, not someone to talk to. It has Resources (what
// the user gave it, for every agent on it), Code (what's being made) and the agents that work on it.
// Each turn of theirs that changed Code is kept as a version the user can go back to.
// Versions are git underneath, with its data in Pylon's data folder, never in Code: an agent can
// write in Code, so a repository there could tell git to run anything. An agent may still have a
// repository of its own in Code (to push to GitHub, say): the two know nothing of each other.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const GIT = require('./git');
const KEEP = require('./keep');
const GUARD = require('./guard');
const BELT = require('./seatbelt');

const BIG = 50e6; // bytes: a bigger file isn't kept in versions
// Never kept: what's fetched or built again, and what may hold a key.
const LEAVE = ['node_modules/', '.venv/', 'venv/', '__pycache__/', '.next/', '.nuxt/', '.turbo/', '.cache/', '.parcel-cache/', '.gradle/', '.DS_Store',
  '.env', '.env.*', '!.env.example', '!.env.sample', '*.pem', '*.key', '*.p12', '*.pfx', 'id_rsa', 'id_ed25519', '.npmrc', '.netrc'];
const US = '\x1f', RS = '\x1e';
const line = (s, n) => { const t = String(s || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
// The first words of an answer, for a version nobody named.
function words(answer) {
  const l = String(answer || '').split('\n').map((x) => x.replace(/^[#>*\-\s]+|[*_`]+/g, '').trim()).filter(Boolean);
  const all = l.join(' ').replace(/^(done|all done|ok|okay|sure|yes)[.!:,]\s*/i, ''), s = (/^.*?[.!?](?=\s|$)/.exec(all) || [all])[0];
  return { name: line(s.replace(/[.!]+$/, ''), 60), about: line(all, 280) };
}

const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f/\\:]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 60).trim();

// o: { data: Pylon's data folder, wsDir(ws): a workspace's folder, env(): the PATH's environment,
//      Files, changed(id, what), closed(): every place closed to agents (for Pylon's own git and copies) }
// The list is in Pylon's data folder (projects.json), not in the projects' folders: which project is
// whose decides what an agent may read, so no agent can change it.
class Projects {
  constructor(o) {
    this.o = o;
    this.file = path.join(o.data, 'projects.json');
    this.items = []; // { id, ws, name, dir, created, archived? }
    try { this.items = JSON.parse(fs.readFileSync(this.file, 'utf8')).items || []; } catch (e) { if (e.code !== 'ENOENT') { console.error('Projects:', e.message); try { fs.copyFileSync(this.file, `${this.file}.unread-${Date.now()}`); } catch (x) { /* gone */ } } }
    this.stores = new Map(); // id → its Resources, as a Files store (indexed, never sorted)
    this.lines = new Map(); // id → what waits for its versions, one at a time
    this.seen = new Map(); // id → its versions, as last read
    this.names = new Map(); // task id → what it called the version its turn makes
    this.inner = new Map(); // id → folders in Code with a repository of their own
    this.trouble = new Map(); // id → why the last turn's changes aren't a version (none: they are)
  }

  /* ---------- The projects ---------- */
  save_() { KEEP.writeJson(this.file, { items: this.items }); }
  get(id) { return this.items.find((x) => x.id === id) || null; }
  // Those in use, of one workspace or all, oldest first: a project stays where it is in the list.
  live(ws) { return this.items.filter((x) => !x.archived && (!ws || x.ws === ws)); }
  gone() { return this.items.filter((x) => x.archived); }
  named(name, ws, not) { const k = String(name || '').trim().toLowerCase(); return this.live(ws).find((x) => x.name.toLowerCase() === k && x.id !== not) || null; }
  dir(id) { const p = this.get(id); if (!p) throw new Error('That project isn’t there any more.'); return path.join(this.o.wsDir(p.ws), 'Projects', p.dir); }
  add(ws, name) {
    const n = this.fresh(name, ws), base = path.join(this.o.wsDir(ws), 'Projects');
    let dir = n;
    for (let k = 2; fs.existsSync(path.join(base, dir)); k++) dir = `${n} ${k}`;
    const p = { id: 'p' + crypto.randomBytes(4).toString('hex'), ws, name: n, dir, created: Date.now() };
    this.items.push(p);
    try { this.make(p.id); } catch (e) { this.items.pop(); throw e; }
    this.save_();
    return p;
  }
  fresh(name, ws, not) {
    const n = cleanName(name);
    if (!n) throw new Error('Give it a name.');
    const same = this.named(n, ws, not);
    if (same) throw new Error(`There’s already a project called ${same.name}. Pick another name.`);
    return n;
  }
  rename(id, name) { const p = this.get(id); if (!p) return false; p.name = this.fresh(name, p.ws, id); this.save_(); return true; }
  archive(id, at) { const p = this.get(id); if (!p) return false; p.archived = at; this.close(id); this.save_(); return true; }
  restore(id) {
    const p = this.get(id);
    if (!p || !p.archived) return false;
    delete p.archived;
    const n = p.name;
    for (let k = 2; this.named(p.name, p.ws, id); k++) p.name = `${n} ${k}`;
    this.save_();
    return true;
  }

  // Its folder was renamed or moved (in the Finder, say): nothing is made in its place and nothing is
  // saved, or every version after would say all was deleted.
  missing(id) { return !this.plain(id, this.dir(id)); }
  must(id) { if (this.missing(id)) throw new Error(`The project’s folder isn’t where it was: ${this.dir(id)}. Put it back there, or give it its name back.`); }
  code(id) { return path.join(this.dir(id), 'Code'); }
  res(id) { return path.join(this.dir(id), 'Resources'); }
  // What its agents wrote of its tools, in Tools/Tools.md: a part for each, "## Anny: bodies for people".
  tools(id) {
    try {
      const dir = path.join(this.dir(id), 'Tools');
      if (!this.plain(id, dir)) return [];
      const fd = fs.openSync(path.join(dir, 'Tools.md'), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      let s = '';
      try { if (!fs.fstatSync(fd).isFile()) return []; const b = Buffer.alloc(100000); s = b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); }
      return s.split(/^(?=## )/m).filter((x) => x.startsWith('## ')).slice(0, 40).map((x) => { const head = line(x.slice(3, (x.indexOf('\n') + 1 || x.length + 1) - 1), 120); return { head, name: head.split(/:\s/)[0].trim(), text: x.trim().slice(0, 6000) }; }).filter((x) => x.name);
    } catch (e) { return []; }
  }
  // Plain folders from the workspace down: an agent could have put a link in one's place.
  plain(id, p) {
    const root = this.o.wsDir(this.get(id).ws);
    try {
      let at = root;
      for (const step of path.relative(root, p).split(path.sep)) { if (step === '..') return false; at = path.join(at, step); const st = fs.lstatSync(at); if (st.isSymbolicLink() || !st.isDirectory()) return false; }
      return true;
    } catch (e) { return false; }
  }
  make(id) { for (const p of [this.code(id), this.res(id)]) fs.mkdirSync(p, { recursive: true }); }

  /* ---------- Resources ---------- */
  store(id) {
    const dir = this.res(id);
    let s = this.stores.get(id);
    if (s && s.dir !== dir) { this.close(id); s = null; }
    if (this.missing(id)) this.close(id);
    this.must(id);
    if (s) return s;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!this.plain(id, dir)) throw new Error('Resources isn’t a plain folder any more, so Pylon doesn’t open it.');
    s = new this.o.Files(dir, { look: this.o.look, think: this.o.think });
    s.on('change', () => this.o.changed(id, 'resources'));
    this.stores.set(id, s);
    return s;
  }
  // Before its folder moves, or when it's archived.
  close(id) { const s = this.stores.get(id); if (s) { this.stores.delete(id); s.close(); } }
  // Files and folders put in Resources: copies, so what you dropped stays where it was. The same name
  // twice: both are kept ("Price list 2.pdf"). Links are left out. → how many.
  // shut: what's closed to the agent that asked; none for the user, who may add any file of theirs.
  async put(id, paths, by, into, shut) {
    const s = this.store(id), dir = into ? s.abs(into) : s.dir;
    if (into && dir) await this.folder(id, s.dir, dir);
    if (!dir || !this.plain(id, dir)) throw new Error('No such folder in Resources.');
    const real = KEEP.real(s.dir);
    let n = 0;
    for (const p of paths) {
      const src = path.resolve(String(p));
      let st;
      try { st = fs.lstatSync(src); } catch (e) { continue; }
      if (!(st.isFile() || st.isDirectory()) || KEEP.within(real, KEEP.real(src)) || KEEP.within(KEEP.real(src), real)) continue; // (itself, what holds it, or there already)
      const base = path.basename(src).replace(/^\.+/, '') || 'File', ext = st.isDirectory() ? '' : path.extname(base), stem = base.slice(0, base.length - ext.length);
      let to = path.join(dir, base);
      for (let k = 2; fs.existsSync(to); k++) to = path.join(dir, `${stem} ${k}${ext}`);
      await this.copy(src, to, s.dir, shut);
      n++;
      if (by && st.isFile()) await s.index(s.rel(to), { by });
    }
    if (n) { await s.scan(); s.changed(); }
    return n;
  }
  // A folder in Resources that isn't there yet: made, shut in, so a link swapped in on the way leads nowhere.
  async folder(id, root, dir) {
    const steps = path.relative(root, dir).split(path.sep);
    if (fs.existsSync(dir) || steps.some((x) => !x || x.startsWith('.') || x.length > 100) || steps.length > 8) return;
    let up = dir;
    while (up !== root && !fs.existsSync(up)) up = path.dirname(up);
    if (!this.plain(id, up)) return;
    await this.run('/bin/mkdir', ['-p', dir], this.o.closed ? { closed: this.o.closed(null).map(KEEP.real), open: [KEEP.real(root)], writes: [KEEP.real(root)] } : null, { cwd: '/' });
  }
  // By cp, shut in: a folder an agent swaps for a link while it's copied leads nowhere closed.
  async copy(src, to, into, shut) {
    let rules = null;
    if (this.o.closed) {
      const at = KEEP.real(src), mine = !shut && !GUARD.strays(src, at); // (the user's own pick, where it says it is)
      rules = { closed: this.o.closed(shut).map(KEEP.real), open: [KEEP.real(into)].concat(mine ? [at] : []), writes: [KEEP.real(into)] };
    }
    await this.run('/bin/sh', ['-c', 'cp -R "$1" "$2"; r=$?; find "$2" \\( -name .DS_Store -o ! -type f ! -type d \\) -delete; exit $r', 'copy', src, to], rules, { cwd: '/', timeout: 1800000 })
      .catch((e) => { throw new Error(`${path.basename(src)} couldn’t be copied whole: ${e.message.replace(/^cp: /, '')}`); });
    if (!fs.existsSync(to)) throw new Error(`${path.basename(src)} couldn’t be copied.`);
  }
  run(cmd, args, rules, opt, input) {
    const [bin, argv] = BELT.wrapHelper(cmd, args, rules);
    return new Promise((done, fail) => {
      const c = execFile(bin, argv, Object.assign({ maxBuffer: 64e6, timeout: 180000 }, opt), (e, out, err) => (e ? fail(Object.assign(new Error(String(err || e.message).trim().split('\n')[0]), { code: e.code })) : done(String(out))));
      if (input !== undefined) { c.stdin.on('error', () => {}); c.stdin.end(input); }
    });
  }
  // What's in it, or in a folder of it: newest first.
  list(id, rel) {
    if (this.missing(id)) return { rel: '', items: [], missing: this.dir(id) };
    const s = this.store(id), d = s.list(rel || '') || s.list('');
    if (!fs.existsSync(this.code(id)) && !fs.existsSync(this.gitDir(id))) this.make(id); // (gone with versions there: going back makes it)
    const when = (p) => { try { const st = fs.statSync(path.join(s.dir, p)); return Math.max(st.birthtimeMs || 0, st.mtimeMs || 0); } catch (e) { return 0; } };
    const items = d.folders.map((f) => ({ rel: f.rel, name: f.name, folder: true, count: f.count, at: when(f.rel) }))
      .concat(d.files.map((f) => ({ rel: f.rel, name: f.name, at: when(f.rel), about: f.summary || '' })));
    return { rel: d.rel, items: items.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name)) };
  }

  /* ---------- Versions ---------- */
  gitDir(id) { return path.join(this.o.data, 'versions', String(id).replace(/[^\w-]/g, '') + '.git'); }
  // One thing at a time for each project.
  inLine(id, fn) {
    const was = this.lines.get(id) || Promise.resolve(), p = was.catch(() => {}).then(fn);
    this.lines.set(id, p.catch(() => {}));
    return p;
  }
  async git(id, args, input) {
    const env = await this.o.env(), bin = GIT.find(env.PATH);
    if (!bin) throw Object.assign(new Error('There’s no git on this Mac.'), { code: 'NOGIT' });
    // Only what's said here: not the person's git settings, nor anything a file in Code asks for.
    const own = { PATH: env.PATH, HOME: this.gitDir(id), GIT_DIR: this.gitDir(id), GIT_WORK_TREE: this.code(id), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'en_US.UTF-8' };
    const conf = ['core.hooksPath=/dev/null', 'core.fsmonitor=false', 'core.autocrlf=false', 'core.quotePath=false', 'core.precomposeUnicode=true', 'gc.auto=0', 'protocol.allow=never', 'submodule.recurse=false', 'diff.ignoreSubmodules=all', 'commit.gpgSign=false', 'advice.addEmbeddedRepo=false'];
    const cwd = fs.existsSync(this.code(id)) ? this.code(id) : this.gitDir(id);
    return this.run(bin, [...conf.flatMap((x) => ['-c', x]), ...args], this.shutIn(id), { cwd, env: own }, input);
  }
  // Pylon's own work in a project: its folder and its versions, nothing closed.
  shutIn(id) {
    if (!this.o.closed) return null;
    const own = [this.dir(id), this.gitDir(id)].map(KEEP.real);
    return { closed: this.o.closed().map(KEEP.real), open: own, writes: own };
  }
  async ready(id) {
    this.must(id);
    if (!this.plain(id, this.code(id))) throw new Error('Code isn’t a plain folder any more, so its versions stopped.');
    const d = this.gitDir(id);
    if (!fs.existsSync(path.join(d, 'HEAD'))) {
      fs.mkdirSync(d, { recursive: true });
      await this.git(id, ['init', '-q', '--template=', '--initial-branch=main']);
    }
    // One left by a git that was cut off (Pylon quit in the middle). They come one at a time (inLine), so it's nobody's now.
    for (const f of ['index.lock', 'HEAD.lock', 'config.lock', 'refs/heads/main.lock']) fs.rmSync(path.join(d, f), { force: true });
    fs.mkdirSync(path.join(d, 'info'), { recursive: true });
    fs.writeFileSync(path.join(d, 'info', 'exclude'), LEAVE.join('\n') + '\n');
    fs.writeFileSync(path.join(d, 'info', 'attributes'), '* -text -ident -filter -working-tree-encoding\n'); // every file exactly as it is
  }
  // What changed in Code since the last version, into git's list. → whether anything did.
  async stage(id) {
    const out = await this.git(id, ['ls-files', '-z', '-m', '-o', '-d', '--exclude-standard']);
    const all = [...new Set(out.split('\0').filter(Boolean))], inner = [], take = [], gone = [], links = new Map(), code = this.code(id);
    // In a folder that's a link now: what was in it is gone from here.
    const linked = (d) => { if (d === '.') return false; if (!links.has(d)) { let l = false; try { l = !fs.lstatSync(path.join(code, d)).isDirectory(); } catch (e) { l = true; } links.set(d, l || linked(path.dirname(d))); } return links.get(d); };
    for (const f of all) {
      if (f.endsWith('/')) { inner.push(f.slice(0, -1)); continue; } // a repository of its own in Code
      let st = null;
      try { st = linked(path.dirname(f)) ? null : fs.lstatSync(path.join(code, f)); } catch (e) { /* gone: that's the change */ }
      if (!st || !(st.isFile() || st.isSymbolicLink())) { gone.push(f); continue; }
      if (st.isFile()) { if (st.size > BIG) continue; try { fs.accessSync(path.join(code, f), fs.constants.R_OK); } catch (e) { continue; } } // too big, or not to be read: left out, the rest is kept
      take.push(f);
    }
    this.inner.set(id, inner);
    if (gone.length) await this.git(id, ['update-index', '--force-remove', '-z', '--stdin'], gone.join('\0') + '\0');
    if (take.length) await this.git(id, ['--literal-pathspecs', 'add', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul'], take.join('\0')).catch((e) => { if (e.code !== 1) throw e; console.error('Left out of a version:', e.message); });
    const has = await this.git(id, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(() => true, () => false);
    return has ? this.git(id, ['diff', '--cached', '--quiet', '--ignore-submodules=all', 'HEAD']).then(() => false, (e) => { if (e.code === 1) return true; throw e; })
      : (await this.git(id, ['ls-files'])).trim() !== '';
  }
  async commit(id, by, name, about) {
    const who = line(by, 60).replace(/[<>]/g, '') || 'Pylon';
    await this.git(id, ['-c', `user.name=${who}`, '-c', 'user.email=versions@pylon.local', 'commit', '-q', '--allow-empty', '--cleanup=verbatim', '-F', '-'], `${line(name, 90) || 'A change'}\n\n${line(about, 400)}\n`);
    this.seen.delete(id);
    await this.versions(id);
    this.o.changed(id, 'versions');
  }
  // At the end of a turn (task: whose; answer: what it said): what it changed in Code, as a version.
  save(id, { task, by, answer }) {
    const called = this.names.get(task);
    this.names.delete(task);
    return this.inLine(id, async () => {
      if (!this.missing(id) && !fs.existsSync(this.code(id))) return false;
      if (!this.missing(id) && !fs.existsSync(this.gitDir(id)) && !fs.readdirSync(this.code(id)).some((x) => x !== '.DS_Store')) return false; // nothing made yet
      await this.ready(id);
      if (!(await this.stage(id))) return false;
      const w = words(answer);
      await this.commit(id, by, (called && called.name) || w.name, (called && called.about) || w.about);
      return true;
    }).then((x) => { if (this.trouble.delete(id)) this.o.changed(id, 'versions'); return x; }, (e) => {
      if (this.get(id) && !this.missing(id)) { this.trouble.set(id, e.message.replace(/^(fatal|error): /, '')); this.o.changed(id, 'versions'); } // (said on its page; the next turn tries again)
      throw e;
    });
  }
  // Newest first: { id, name, about, by, at }.
  async versions(id) {
    if (this.seen.has(id)) return this.seen.get(id);
    if (!fs.existsSync(path.join(this.gitDir(id), 'HEAD'))) return [];
    let out = '';
    try { out = await this.git(id, ['log', '-300', `--format=%H${US}%an${US}%at${US}%s${US}%b${RS}`]); } catch (e) { if (e.code === 'NOGIT') throw e; /* none yet */ }
    const l = out.split(RS).map((x) => x.replace(/^\n/, '').split(US)).filter((x) => x.length === 5).map(([h, by, at, name, about]) => ({ id: h, by, at: Number(at) * 1000, name, about: about.trim() }));
    this.seen.set(id, l);
    return l;
  }
  // What going back to v would write over or remove, though no version has it (left out: ignored now, too
  // big, a key), moved out of Code first, into the project's "Set aside" folder. → how many.
  async aside(id, v) {
    const code = this.code(id), risk = new Set(), z = (s) => s.split('\0').filter(Boolean);
    const at = (f) => { try { return fs.lstatSync(path.join(code, f)); } catch (e) { return null; } };
    for (const f of z(await this.git(id, ['ls-files', '-z', '-m']))) if (at(f)) risk.add(f);
    const has = new Set(z(await this.git(id, ['ls-files', '-z'])));
    for (const f of z(await this.git(id, ['diff', '--name-only', '--diff-filter=A', '--no-renames', '--ignore-submodules=all', '-z', 'HEAD', v]))) {
      const parts = f.split('/');
      for (let n = 1; n <= parts.length; n++) {
        const p = parts.slice(0, n).join('/'), st = at(p);
        if (!st) break;
        if (st.isDirectory() && n < parts.length) continue;
        if (!st.isDirectory()) { if (!has.has(p)) risk.add(p); break; }
        // A folder where it has a file: what no version has in it.
        for (const x of z(await this.git(id, ['--literal-pathspecs', 'ls-files', '-z', '-o', '--directory', '--', p]))) risk.add(x.replace(/\/$/, ''));
      }
    }
    const l = [...risk].filter((f) => ![...risk].some((d) => d !== f && f.startsWith(d + '/')));
    if (!l.length) return 0;
    const d = new Date(), two = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`, base = path.join(this.dir(id), 'Set aside');
    let to = path.join(base, day);
    for (let k = 2; fs.existsSync(to); k++) to = path.join(base, `${day} (${k})`);
    for (let i = 0; i < l.length; i += 200) {
      await this.run('/bin/sh', ['-c', 'to=$1; shift; for f; do mkdir -p "$to/${f%/*}" && mv -n "$f" "$to/$f" || exit 1; done', 'aside', to, ...l.slice(i, i + 200).map((f) => './' + f)], this.shutIn(id), { cwd: code });
    }
    const left = l.find((f) => at(f));
    if (left) throw new Error(`${left} isn’t in any version and couldn’t be set aside, so nothing was gone back to.`);
    return l.length;
  }
  // Back to a version: what's in Code now is kept first, then Code is as it was, as a version on top.
  // free(): throws while someone else works on it; asked again once it's its turn. → { aside: how many files were set aside }
  back(id, to, by, free) {
    return this.inLine(id, async () => {
      if (free) free();
      this.must(id);
      if (!fs.existsSync(this.code(id))) fs.mkdirSync(this.code(id));
      const l = await this.versions(id), v = l.find((x) => x.id === to);
      if (!v) throw new Error('That version isn’t there.');
      await this.ready(id);
      if (await this.stage(id)) await this.commit(id, by, 'Changes before going back', '');
      else if ((await this.versions(id))[0].id === v.id) throw new Error('That’s the version you have.');
      // The same files under another name (gone back to already): nothing to do.
      if (await this.git(id, ['diff', '--quiet', '--ignore-submodules=all', v.id, 'HEAD']).then(() => true, (e) => { if (e.code === 1) return false; throw e; })) throw new Error('What you have now is the same as that version.');
      const aside = await this.aside(id, v.id);
      if (free) free();
      await this.git(id, ['read-tree', '--reset', '-u', v.id]);
      const name = v.name.replace(/^Back to /, '');
      await this.commit(id, by, `Back to ${name}`, '');
      return { aside };
    });
  }
  counts(id) {
    let resources = 0;
    try { resources = fs.readdirSync(this.res(id)).filter((x) => !x.startsWith('.')).length; } catch (e) { /* none */ }
    return { resources, versions: (this.seen.get(id) || []).length };
  }
}
module.exports = { Projects, words };
