'use strict';
// Projects (docs/PROJECTS.md): a project is a place, not someone to talk to. It has Resources (what
// the user gave it, for every agent on it), Code (what's being made) and the agents that work on it.
// Each turn of theirs that changed Code is kept as a version the user can go back to.
// Versions are git underneath, with its data in Pylon's data folder, never in Code: an agent can
// write in Code, so a repository there could tell git to run anything. An agent may still have a
// repository of its own in Code (to push to GitHub, say): the two know nothing of each other.
// Two agents or more on it: each works in a copy of Code of its own (Copies/<agent>), at the same time,
// and Pylon joins what each made into Code, as its version. The same lines changed by two: the later one
// gets both in its copy, marked, and puts them together.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const GIT = require('./git');
const KEEP = require('./keep');
const GUARD = require('./guard');
const BELT = require('./seatbelt');
const { HERE } = require('./where');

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
  gone() { return this.items.filter((x) => x.archived && !x.arriving); }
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
  // One that comes from another Pylon (src/moving-main.js), under its own id: off the list until all of it is here (landed).
  take(id, ws, name) {
    if (this.get(id)) return this.get(id);
    if (!/^p[0-9a-f]{8}$/.test(id)) throw new Error('Not a project.');
    let n = cleanName(name) || 'Project';
    for (let k = 2, was = n; this.named(n, ws); k++) n = `${was} ${k}`;
    const base = path.join(this.o.wsDir(ws), 'Projects');
    let dir = n;
    for (let k = 2; fs.existsSync(path.join(base, dir)); k++) dir = `${n} ${k}`;
    this.items.push({ id, ws, name: n, dir, created: Date.now(), archived: Date.now(), arriving: true });
    this.make(id); this.save_();
    return this.get(id);
  }
  // at: it was archived there, and is here.
  landed(id, at) { const p = this.get(id); if (!p || !(p.arriving || p.archived)) return; delete p.arriving; if (at) { p.archived = at; this.save_(); } else this.restore(id); this.seen.delete(id); this.o.changed(id, 'versions'); }
  // It won't come after all: nothing of it was in use.
  untake(id) {
    const p = this.get(id);
    if (!p || !p.arriving) return;
    for (const d of [this.code(id), this.res(id), path.join(this.dir(id), 'Tools'), this.dir(id)]) { try { fs.rmdirSync(d); } catch (e) { /* something's in it: it stays */ } }
    fs.rmSync(this.gitDir(id), { recursive: true, force: true });
    this.items = this.items.filter((x) => x !== p); this.save_();
  }
  fresh(name, ws, not) {
    const n = cleanName(name);
    if (!n) throw new Error('Give it a name.');
    const same = this.named(n, ws, not);
    if (same) throw new Error(`There’s already a project called ${same.name}. Pick another name.`);
    return n;
  }
  rename(id, name) { const p = this.get(id); if (!p) return false; p.name = this.fresh(name, p.ws, id); this.save_(); return true; }
  share(id, s) { const p = this.get(id); if (!p) return false; if (s) p.share = s; else delete p.share; this.save_(); return true; } // (src/shared.js)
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
      const c = execFile(bin, argv, Object.assign({ maxBuffer: 64e6, timeout: 180000 }, opt), (e, out, err) => (e ? fail(Object.assign(new Error(String(err || e.message).trim().split('\n')[0]), { code: e.code, out: String(out) })) : done(String(out))));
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
  // at: an agent's copy (spot), with a list of its own; none: Code.
  async git(id, args, input, at) {
    const env = await this.o.env(), bin = GIT.own() || GIT.find(env.PATH), work = at ? at.work : this.code(id);
    if (!bin) throw Object.assign(new Error(`There’s no git on ${HERE}.`), { code: 'NOGIT' });
    // Only what's said here: not the person's git settings, nor anything a file in Code asks for.
    const own = { PATH: env.PATH, HOME: this.gitDir(id), GIT_DIR: this.gitDir(id), GIT_WORK_TREE: work, ...(at ? { GIT_INDEX_FILE: at.index } : {}), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'en_US.UTF-8' };
    const conf = ['core.hooksPath=/dev/null', 'core.fsmonitor=false', 'core.autocrlf=false', 'core.quotePath=false', 'core.precomposeUnicode=true', 'gc.auto=0', 'protocol.allow=never', 'submodule.recurse=false', 'diff.ignoreSubmodules=all', 'commit.gpgSign=false', 'advice.addEmbeddedRepo=false'];
    const cwd = fs.existsSync(work) ? work : this.gitDir(id);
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
    if (!this.plain(id, this.code(id))) throw new Error('Code isn’t a plain folder any more, so its changes aren’t saved any more.');
    const d = this.gitDir(id);
    if (!fs.existsSync(path.join(d, 'HEAD'))) {
      fs.mkdirSync(d, { recursive: true });
      await this.git(id, ['init', '-q', '--template=', '--initial-branch=main']);
    }
    // One left by a git that was cut off (Pylon quit in the middle). They come one at a time (inLine), so it's nobody's now.
    for (const f of ['index.lock', 'HEAD.lock', 'config.lock', 'refs/heads/main.lock', ...Object.keys(this.copies(id)).flatMap((t) => [`copies/${t}.index.lock`, `refs/copies/${t}.lock`])]) fs.rmSync(path.join(d, f), { force: true });
    fs.mkdirSync(path.join(d, 'info'), { recursive: true });
    fs.writeFileSync(path.join(d, 'info', 'exclude'), LEAVE.join('\n') + '\n');
    fs.writeFileSync(path.join(d, 'info', 'attributes'), '* -text -ident -filter -working-tree-encoding\n'); // every file exactly as it is
  }
  // What changed in Code (at: in a copy) since git's list was made, into it. → { big: files too big for it, inner: folders with a repository of their own }, both left out.
  async gather(id, at) {
    const out = await this.git(id, ['ls-files', '-z', '-m', '-o', '-d', '--exclude-standard'], undefined, at), big = [];
    const all = [...new Set(out.split('\0').filter(Boolean))], inner = [], take = [], gone = [], links = new Map(), code = at ? at.work : this.code(id);
    // In a folder that's a link now: what was in it is gone from here.
    const linked = (d) => { if (d === '.') return false; if (!links.has(d)) { let l = false; try { l = !fs.lstatSync(path.join(code, d)).isDirectory(); } catch (e) { l = true; } links.set(d, l || linked(path.dirname(d))); } return links.get(d); };
    for (const f of all) {
      if (f.endsWith('/')) { inner.push(f.slice(0, -1)); continue; } // a repository of its own in Code
      let st = null;
      try { st = linked(path.dirname(f)) ? null : fs.lstatSync(path.join(code, f)); } catch (e) { /* gone: that's the change */ }
      if (!st || !(st.isFile() || st.isSymbolicLink())) { gone.push(f); continue; }
      if (st.isFile()) { if (st.size > BIG) { big.push(f); continue; } try { fs.accessSync(path.join(code, f), fs.constants.R_OK); } catch (e) { continue; } } // too big, or not to be read: left out, the rest is kept
      take.push(f);
    }
    if (!at) this.inner.set(id, inner);
    if (gone.length) await this.git(id, ['update-index', '--force-remove', '-z', '--stdin'], gone.join('\0') + '\0', at);
    if (take.length) await this.git(id, ['--literal-pathspecs', 'add', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul'], take.join('\0'), at).catch((e) => { if (e.code !== 1) throw e; console.error('Left out of a version:', e.message); });
    return { big, inner };
  }
  // The same for Code. → whether anything changed since the last version.
  async stage(id) {
    await this.gather(id);
    const has = await this.git(id, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(() => true, () => false);
    return has ? this.git(id, ['diff', '--cached', '--quiet', '--ignore-submodules=all', 'HEAD']).then(() => false, (e) => { if (e.code === 1) return true; throw e; })
      : (await this.git(id, ['ls-files'])).trim() !== '';
  }
  // tree, on: that tree as a version on top of `on`, instead of what's in git's list.
  async commit(id, by, name, about, tree, on) {
    const who = ['-c', `user.name=${line(by, 60).replace(/[<>]/g, '') || 'Pylon'}`, '-c', 'user.email=versions@pylon.local'], said = `${line(name, 90) || 'A change'}\n\n${line(about, 400)}\n`;
    if (tree) await this.git(id, ['update-ref', 'HEAD', (await this.git(id, [...who, 'commit-tree', tree, '-p', on, '-F', '-'], said)).trim(), on]);
    else await this.git(id, [...who, 'commit', '-q', '--allow-empty', '--cleanup=verbatim', '-F', '-'], said);
    this.seen.delete(id);
    await this.versions(id);
    this.o.changed(id, 'versions');
  }
  // At the end of a turn, or when its agent says so (task: whose; answer: what it said): what it changed, as
  // a version. → { saved, came, clash, still, big } (join, below).
  // direct: who works in Code itself now, if anyone.
  save(id, { task, by, answer, direct }) {
    const called = this.names.get(task);
    this.names.delete(task);
    return this.inLine(id, async () => {
      if (this.copyOf(id, task)) return this.join(id, task, { by, name: (called && called.name) || words(answer).name, about: (called && called.about) || words(answer).about }, direct);
      if (!this.missing(id) && !fs.existsSync(this.code(id))) return {};
      if (!this.missing(id) && !fs.existsSync(this.gitDir(id)) && !fs.readdirSync(this.code(id)).some((x) => x !== '.DS_Store')) return {}; // nothing made yet
      await this.ready(id);
      if (!(await this.stage(id))) return {};
      const w = words(answer);
      await this.commit(id, by, (called && called.name) || w.name, (called && called.about) || w.about);
      return { saved: true };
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
  // big, a key), moved out of Code first, into the project's "Set aside" folder. → { files, to: where }
  // at: in a copy; from: what's there now (HEAD), and then only what the way from there to v touches.
  async aside(id, v, at_, from) {
    const code = at_ ? at_.work : this.code(id), risk = new Set(), z = (s) => s.split('\0').filter(Boolean);
    const at = (f) => { try { return fs.lstatSync(path.join(code, f)); } catch (e) { return null; } };
    const git = (args) => this.git(id, args, undefined, at_), way = from && new Set(z(await git(['diff', '--name-only', '--no-renames', '--ignore-submodules=all', '-z', from, v])));
    if (way && !way.size) return { files: [] };
    for (const f of z(await git(['ls-files', '-z', '-m']))) if (at(f) && (!way || way.has(f))) risk.add(f);
    const has = new Set(z(await git(['ls-files', '-z'])));
    for (const f of z(await git(['diff', '--name-only', '--diff-filter=A', '--no-renames', '--ignore-submodules=all', '-z', from || 'HEAD', v]))) {
      const parts = f.split('/');
      for (let n = 1; n <= parts.length; n++) {
        const p = parts.slice(0, n).join('/'), st = at(p);
        if (!st) break;
        if (st.isDirectory() && n < parts.length) continue;
        if (!st.isDirectory()) { if (!has.has(p)) risk.add(p); break; }
        // A folder where it has a file: what no version has in it.
        for (const x of z(await git(['--literal-pathspecs', 'ls-files', '-z', '-o', '--directory', '--', p]))) risk.add(x.replace(/\/$/, ''));
      }
    }
    const l = [...risk].filter((f) => ![...risk].some((d) => d !== f && f.startsWith(d + '/')));
    if (!l.length) return { files: [] };
    const d = new Date(), two = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`, base = path.join(this.dir(id), 'Set aside');
    let to = path.join(base, day);
    for (let k = 2; fs.existsSync(to); k++) to = path.join(base, `${day} (${k})`);
    for (let i = 0; i < l.length; i += 200) {
      await this.run('/bin/sh', ['-c', 'to=$1; shift; for f; do mkdir -p "$to/${f%/*}" && mv -n "$f" "$to/$f" || exit 1; done', 'aside', to, ...l.slice(i, i + 200).map((f) => './' + f)], this.shutIn(id), { cwd: code });
    }
    const left = l.find((f) => at(f));
    if (left) throw new Error(`${left} isn’t saved in any change and couldn’t be set aside${from ? '' : ', so nothing was gone back to'}.`);
    return { files: l, to: path.relative(this.dir(id), to) };
  }
  // Back to a version: what's in Code now is kept first, then Code is as it was, as a version on top.
  // free(): throws while someone else works on it; asked again once it's its turn. → { aside: how many files were set aside }
  back(id, to, by, free) {
    return this.inLine(id, async () => {
      if (free) free();
      this.must(id);
      if (!fs.existsSync(this.code(id))) fs.mkdirSync(this.code(id));
      const l = await this.versions(id), v = l.find((x) => x.id === to);
      if (!v) throw new Error('That one isn’t there.');
      await this.ready(id);
      if (await this.stage(id)) await this.commit(id, by, 'Changes before going back', '');
      else if ((await this.versions(id))[0].id === v.id) throw new Error('That’s what you have now.');
      // The same files under another name (gone back to already): nothing to do.
      if (await this.git(id, ['diff', '--quiet', '--ignore-submodules=all', v.id, 'HEAD']).then(() => true, (e) => { if (e.code === 1) return false; throw e; })) throw new Error('What you have now is the same.');
      const aside = await this.aside(id, v.id);
      if (free) free();
      await this.git(id, ['read-tree', '--reset', '-u', v.id]);
      const name = v.name.replace(/^Back to /, '');
      await this.commit(id, by, `Back to ${name}`, '');
      return { aside: aside.files.length };
    });
  }

  /* ---------- A copy of Code for each agent ---------- */
  // { task id → { dir, made, clash, held, tries } }, in projects.json: where each one's copy is is Pylon's to say.
  copies(id) { return (this.get(id) || {}).copies || {}; }
  copyOf(id, task) { const c = this.copies(id)[task]; return c && c.made ? c : null; }
  copyDir(id, task) { const c = this.copies(id)[task]; return c ? path.join(this.dir(id), 'Copies', c.dir) : ''; }
  // Its place, before it's made: its agent is told of it as its turn starts.
  copyFor(id, task, name) {
    const p = this.get(id), all = p.copies || (p.copies = {});
    if (!all[task]) {
      const n = cleanName(name) || 'Agent', taken = new Set(Object.values(all).map((c) => c.dir.toLowerCase()));
      let dir = n;
      for (let k = 2; taken.has(dir.toLowerCase()) || fs.existsSync(path.join(this.dir(id), 'Copies', dir)); k++) dir = `${n} ${k}`;
      all[task] = { dir };
      this.save_();
    }
    return this.copyDir(id, task);
  }
  spot(id, task) { return { work: this.copyDir(id, task), index: path.join(this.gitDir(id), 'copies', `${task}.index`), ref: `refs/copies/${task}` }; }
  sha(id, x) { return this.git(id, ['rev-parse', '--verify', x]).then((s) => s.trim()); }
  // Code as it is now, as a version: what was changed in it by hand, or by one that works in it itself. → its id
  async settle(id, by) {
    if (this.missing(id)) this.must(id);
    // Gone or emptied (moved in the Finder, say): saved as it is, every copy would lose it all too.
    const none = !fs.existsSync(this.code(id)) || !fs.readdirSync(this.code(id)).some((x) => x !== '.DS_Store');
    if (none && fs.existsSync(path.join(this.gitDir(id), 'HEAD')) && (await this.git(id, ['ls-tree', '--name-only', 'HEAD']).catch(() => '')).trim()) throw new Error('The project’s Code folder is empty or gone. Put it back, or go back to a change on the project’s page');
    if (!fs.existsSync(this.code(id))) fs.mkdirSync(this.code(id));
    await this.ready(id);
    if (await this.stage(id)) await this.commit(id, by || 'Not known', 'Changed in the Code folder itself', '');
    else if (!(await this.git(id, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(() => true, () => false))) await this.commit(id, 'Pylon', 'Nothing yet', '');
    return this.sha(id, 'HEAD');
  }
  // As a turn starts: its copy, made or brought up to date with Code. by: who works in Code itself now, if anyone.
  // → { made, came, clash, still }
  begin(id, task, by) {
    return this.inLine(id, async () => {
      const c = this.copies(id)[task], at = this.spot(id, task);
      if (!c) return {};
      if (this.joins === undefined) await this.look();
      if (!this.joins) throw new Error(`${HERE}’s git is too old for it`);
      if (c.made && fs.existsSync(at.work) && fs.existsSync(at.index)) return this.join(id, task, null, by);
      const head = await this.settle(id, by), up = path.dirname(at.work), old = fs.existsSync(at.work) ? c.dir : '';
      Object.assign(c, { made: false, clash: undefined, held: undefined, tries: 0 });
      fs.mkdirSync(up, { recursive: true });
      if (!this.plain(id, up)) throw new Error('Copies isn’t a plain folder.');
      if (fs.existsSync(at.work)) { c.dir = `${c.dir} ${Date.now().toString(36)}`; at.work = this.copyDir(id, task); } // (one Pylon knows nothing of any more: left as it is)
      // Cloned (cp -c): at once, and taking no room until something changes, so what's installed or built comes too.
      // Not a repository of the project's own: two of those would go their own ways.
      await this.run('/bin/sh', ['-c', 'mkdir "$1" || exit 1; for f in .* *; do case "$f" in .|..|.git|.DS_Store) continue;; esac; { [ -e "$f" ] || [ -L "$f" ]; } && cp ' + (process.platform === 'darwin' ? '-cRp' : '-Rp --reflink=auto') + ' "$f" "$1/"; done; exit 0', 'copy', at.work], this.shutIn(id), { cwd: this.code(id), timeout: 1800000 });
      fs.mkdirSync(path.dirname(at.index), { recursive: true });
      fs.copyFileSync(path.join(this.gitDir(id), 'index'), at.index);
      const lost = (await this.git(id, ['ls-files', '-z', '-d'], undefined, at)).split('\0').filter(Boolean); // (a disk that's full: it would say all that was deleted)
      if (lost.length) throw new Error(`The copy isn’t whole: ${lost[0]} is missing.`);
      await this.git(id, ['update-index', '-q', '--refresh'], undefined, at).catch(() => {});
      await this.git(id, ['update-ref', at.ref, head]);
      c.made = true;
      if (old) this.tell(c, [`What Pylon knew of your copy was lost, so this is a new one. What you hadn't saved is only in the old one, the project's Copies/${old}.`]);
      this.save_();
      return { made: true };
    });
  }
  // From one tree to another, in Code or a copy: only the files that differ. What's in the way and in no version goes to
  // Set aside. → what to tell of that.
  async turn(id, at, from, to) {
    if (from === to) return '';
    const a = await this.aside(id, to, at, from);
    await this.git(id, ['update-index', '-q', '--refresh'], undefined, at).catch(() => {}); // (one written again as it was isn't a change, but read-tree would refuse it)
    await this.git(id, ['read-tree', '-m', '-u', from, to], undefined, at);
    return a.files.length ? `${at ? 'In your copy' : 'In Code'}, ${a.files.slice(0, 12).join(', ')}${a.files.length > 12 ? ` and ${a.files.length - 12} more` : ''} had something no change has, in the way of what another agent or you saved: moved to the project's “${a.to}”. Look whether it's still needed.` : '';
  }
  // The files a clash left marked, that still are.
  marked(at, files) {
    return (files || []).filter((f) => { try { const p = path.join(at.work, f), st = fs.lstatSync(p); if (!st.isFile()) return false; const s = fs.readFileSync(p, 'latin1'); return /^<{7} /m.test(s) && /^>{7} /m.test(s); } catch (e) { return false; } });
  }
  // What the agent made and what came into Code since, together: in its copy, and (put: { by, name, about }) in Code as
  // a version. A clash stays in its copy, with nothing of it in Code. → { saved, came: files others changed, clash, sides, still, big }
  async join(id, task, put, by) {
    const at = this.spot(id, task), c = this.copies(id)[task];
    if (!fs.existsSync(at.work)) { if (put) return {}; }
    if (!this.plain(id, at.work)) throw new Error(`Copies/${c.dir} isn’t a plain folder any more, so what’s in it isn’t joined.`);
    const still = this.marked(at, c.clash);
    if (still.length) return { still };
    const main = await this.settle(id, by), base = await this.sha(id, at.ref), tree = (x) => this.sha(id, x + '^{tree}');
    const { big, inner } = await this.gather(id, at);
    const mine = (await this.git(id, ['write-tree'], undefined, at)).trim(), was = await tree(base), now = await tree(main);
    let both = mine, clash = [];
    if (mine === was) both = now;
    else if (main !== base) {
      const own = (await this.git(id, ['-c', 'user.name=Pylon', '-c', 'user.email=versions@pylon.local', 'commit-tree', mine, '-p', base, '-m', 'copy'])).trim();
      const out = await this.git(id, ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', own, main]).catch((e) => { if (e.code === 1 && e.out) { clash = null; return e.out; } throw e; });
      const l = out.split('\0');
      both = l[0].trim();
      clash = clash ? [] : [...new Set(l.slice(1).filter(Boolean))];
    }
    const came = (await this.git(id, ['diff', '--name-only', '--no-renames', '-z', mine, both])).split('\0').filter(Boolean);
    const saved = !!put && !clash.length && both !== now;
    if (saved) { this.tell(c, [await this.turn(id, null, now, both)]); await this.commit(id, put.by, put.name, put.about, both, main); }
    this.tell(c, [await this.turn(id, at, mine, both)]);
    await this.git(id, ['update-ref', at.ref, saved ? 'HEAD' : main]);
    c.clash = clash.length ? clash : undefined;
    const told = c.held;
    c.held = undefined;
    const fresh = inner.filter((f) => !fs.existsSync(path.join(this.code(id), f))); // (one Code has too was there before)
    c.inner = fresh.length ? fresh : undefined;
    if (!clash.length) c.tries = 0;
    this.save_();
    if (told || c.inner) this.o.changed(id, 'versions');
    if (!clash.length) return { saved, came, big, inner };
    const lines = this.marked(at, clash), whole = clash.filter((f) => !lines.includes(f)), has = async (x) => new Set((await this.git(id, ['ls-tree', '-r', '-z', '--name-only', x])).split('\0'));
    const [own, theirs, before] = [await has(mine), await has(now), await has(was)];
    return { clash: lines, kept: whole.filter((f) => own.has(f) && theirs.has(f)), stays: whole.filter((f) => own.has(f) && !theirs.has(f)),
      back: whole.filter((f) => !own.has(f) && before.has(f)), moved: whole.filter((f) => !own.has(f) && !before.has(f)), inner, came: came.filter((f) => !clash.includes(f)), big };
  }
  // A turn that was stopped or failed: what it has so far stays in its copy, and its next turn goes on with it.
  // why: said on the project's page, when there's anything.
  hold(id, task, why) {
    return this.inLine(id, async () => {
      const c = this.copyOf(id, task), at = this.spot(id, task);
      if (!c || !fs.existsSync(at.work)) return;
      await this.ready(id);
      await this.gather(id, at);
      const mine = (await this.git(id, ['write-tree'], undefined, at)).trim();
      if (mine === await this.sha(id, at.ref + '^{tree}')) return;
      c.held = why;
      this.save_(); this.o.changed(id, 'versions');
    });
  }
  // Its work couldn't be joined: said on the page, and to its agent.
  failed(id, task, held, news) { const c = this.copyOf(id, task); if (!c) return; c.held = held; this.tell(c, [news]); this.save_(); this.o.changed(id, 'versions'); }
  // tasks: those on it now. One that left (off the project, archived) is still said: its work is only in its copy.
  held(id, tasks) {
    return Object.entries(this.copies(id)).flatMap(([t, c]) => [c.held && (tasks.includes(t) ? c.held : `One that left had more, in the project’s folder Copies/${c.dir}.`),
      c.inner && `${c.inner.slice(0, 3).join(', ')} in Copies/${c.dir} ${c.inner.length === 1 ? 'is a git repository of its own' : 'are git repositories of their own'}.`]).filter(Boolean).join(' ');
  }
  // What its agent should hear of its copy, whenever it's next told something (news: takes it).
  tell(c, l) { l = l.filter(Boolean); if (l.length) c.news = (c.news || []).concat(l).slice(-10); }
  news(id, task) { const c = this.copies(id)[task], l = (c && c.news) || []; if (l.length) { delete c.news; this.save_(); } return l; }
  // Whether this Mac's git can join copies (merge-tree --write-tree came with 2.38); looked at once, as Pylon opens.
  async look() {
    try { const bin = GIT.own() || GIT.find((await this.o.env()).PATH), v = bin && /(\d+)\.(\d+)/.exec(await this.run(bin, ['--version'], null, {})); this.joins = !!v && (v[1] > 2 || (Number(v[1]) === 2 && Number(v[2]) >= 38)); } catch (e) { console.error('git:', e.message); }
  }
  counts(id) {
    let resources = 0;
    try { resources = fs.readdirSync(this.res(id)).filter((x) => !x.startsWith('.')).length; } catch (e) { /* none */ }
    return { resources, versions: (this.seen.get(id) || []).length };
  }
}
module.exports = { Projects, words };
