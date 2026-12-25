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
//      Files, changed(id, what) }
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

  code(id) { return path.join(this.dir(id), 'Code'); }
  res(id) { return path.join(this.dir(id), 'Resources'); }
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
  async put(id, paths, by, into) {
    const s = this.store(id), dir = into ? s.abs(into) : s.dir;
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
      await fs.promises.cp(src, to, { recursive: true, preserveTimestamps: false, errorOnExist: true, force: false, filter: (f) => { try { const x = fs.lstatSync(f); return (x.isFile() || x.isDirectory()) && path.basename(f) !== '.DS_Store'; } catch (e) { return false; } } });
      n++;
      if (by && st.isFile()) await s.index(s.rel(to), { by });
    }
    if (n) { await s.scan(); s.changed(); }
    return n;
  }
  // What's in it, or in a folder of it: newest first.
  list(id, rel) {
    const s = this.store(id), d = s.list(rel || '') || s.list('');
    if (!fs.existsSync(this.code(id))) this.make(id);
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
    const own = { PATH: env.PATH, HOME: this.o.data, GIT_DIR: this.gitDir(id), GIT_WORK_TREE: this.code(id), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'en_US.UTF-8' };
    const conf = ['core.hooksPath=/dev/null', 'core.fsmonitor=false', 'core.autocrlf=false', 'core.quotePath=false', 'core.precomposeUnicode=true', 'gc.auto=0', 'protocol.allow=never', 'submodule.recurse=false', 'diff.ignoreSubmodules=all', 'commit.gpgSign=false', 'advice.addEmbeddedRepo=false'];
    return new Promise((done, fail) => {
      const c = execFile(bin, [...conf.flatMap((x) => ['-c', x]), ...args], { cwd: this.code(id), env: own, maxBuffer: 64e6, timeout: 180000 }, (e, out, err) => (e ? fail(Object.assign(new Error(String(err || e.message).trim().split('\n')[0]), { code: e.code })) : done(String(out))));
      if (input !== undefined) { c.stdin.on('error', () => {}); c.stdin.end(input); }
    });
  }
  async ready(id) {
    if (!this.plain(id, this.code(id))) throw new Error('Code isn’t a plain folder any more, so its versions stopped.');
    const d = this.gitDir(id);
    if (!fs.existsSync(path.join(d, 'HEAD'))) {
      fs.mkdirSync(d, { recursive: true });
      await this.git(id, ['init', '-q', '--template=', '--initial-branch=main']);
    }
    fs.mkdirSync(path.join(d, 'info'), { recursive: true });
    fs.writeFileSync(path.join(d, 'info', 'exclude'), LEAVE.join('\n') + '\n');
    fs.writeFileSync(path.join(d, 'info', 'attributes'), '* -text -ident -filter -working-tree-encoding\n'); // every file exactly as it is
  }
  // What changed in Code since the last version, into git's list. → whether anything did.
  async stage(id) {
    const out = await this.git(id, ['ls-files', '-z', '-m', '-o', '-d', '--exclude-standard']);
    const all = [...new Set(out.split('\0').filter(Boolean))], inner = [], take = [];
    for (const f of all) {
      if (f.endsWith('/')) { inner.push(f.slice(0, -1)); continue; } // a repository of its own in Code
      let st = null;
      try { st = fs.lstatSync(path.join(this.code(id), f)); } catch (e) { /* gone: that's the change */ }
      if (st && st.isFile() && st.size > BIG) continue;
      take.push(f);
    }
    this.inner.set(id, inner);
    if (take.length) await this.git(id, ['--literal-pathspecs', 'add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], take.join('\0'));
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
      if (!fs.existsSync(this.code(id))) return false;
      if (!fs.existsSync(this.gitDir(id)) && !fs.readdirSync(this.code(id)).some((x) => x !== '.DS_Store')) return false; // nothing made yet
      await this.ready(id);
      if (!(await this.stage(id))) return false;
      const w = words(answer);
      await this.commit(id, by, (called && called.name) || w.name, (called && called.about) || w.about);
      return true;
    });
  }
  // Newest first: { id, name, about, by, at }.
  async versions(id) {
    if (this.seen.has(id)) return this.seen.get(id);
    if (!fs.existsSync(path.join(this.gitDir(id), 'HEAD')) || !fs.existsSync(this.code(id))) return [];
    let out = '';
    try { out = await this.git(id, ['log', '-300', `--format=%H${US}%an${US}%at${US}%s${US}%b${RS}`]); } catch (e) { if (e.code === 'NOGIT') throw e; /* none yet */ }
    const l = out.split(RS).map((x) => x.replace(/^\n/, '').split(US)).filter((x) => x.length === 5).map(([h, by, at, name, about]) => ({ id: h, by, at: Number(at) * 1000, name, about: about.trim() }));
    this.seen.set(id, l);
    return l;
  }
  // Back to a version: what's in Code now is kept first, then Code is as it was, as a version on top.
  back(id, to, by) {
    return this.inLine(id, async () => {
      const l = await this.versions(id), v = l.find((x) => x.id === to);
      if (!v) throw new Error('That version isn’t there.');
      await this.ready(id);
      if (await this.stage(id)) await this.commit(id, by, 'Changes before going back', '');
      else if ((await this.versions(id))[0].id === v.id) throw new Error('That’s the version you have.');
      // The same files under another name (gone back to already): nothing to do.
      if (await this.git(id, ['diff', '--quiet', '--ignore-submodules=all', v.id, 'HEAD']).then(() => true, (e) => { if (e.code === 1) return false; throw e; })) throw new Error('What you have now is the same as that version.');
      await this.git(id, ['read-tree', '--reset', '-u', v.id]);
      const name = v.name.replace(/^Back to /, '');
      await this.commit(id, by, `Back to ${name}`, '');
      return true;
    });
  }
  counts(id) {
    let resources = 0;
    try { resources = fs.readdirSync(this.res(id)).filter((x) => !x.startsWith('.')).length; } catch (e) { /* none */ }
    return { resources, versions: (this.seen.get(id) || []).length };
  }
}
module.exports = { Projects, words };
