'use strict';
// What a project makes, for the user to open from its page (docs/PROJECTS.md): a website, an app, a
// game, a tool. The agents say what there is (pyl products); each has one version or more. A version
// opens in one of three ways:
//   url   an address online
//   page  files Pylon shows by itself, at made://<its id>/ (nobody can guess the id)
//   run   a command, run with what an agent on the project may do and no more; with web, it serves
//         pages at $PORT, and Pylon opens them
// A version keeps a copy of its files in the project's Versions folder, so it opens as it was while
// the agents go on. A live one is Code itself, as it is now.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const BELT = require('./seatbelt');
const KEEP = require('./keep');
const { serveFile, TYPES, mediaType } = require('./serve-file');

const MOST = 20; // products, and versions of one
const START_MS = 60000; // how long a program may take until its page answers
const SOON_MS = 8000; // a program that ends with an error this soon didn't start
const WORDS = ['Open', 'Play', 'Run'];
const line = (s, n) => { const t = String(s || '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const bad = (m) => Object.assign(new Error(m), { code: 64 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// o: { projects: () => Projects, env(), rules(project id): { closed, noWrite }, shown(it): a tab shows it, changed(id) }
class Products {
  constructor(o) {
    this.o = o;
    this.live = new Map(); // version id → { proc, port, state: 'opening' | 'running', log, web }
    this.failed = new Map(); // version id → { why, log, asked }
    this.seen = new Map(); // version id → when it was last opened
    this.timer = null;
    this.going = new Set(); // told to end, and maybe not gone yet
    this.lines = new Map(); // project id → its last change to the list: one at a time, or two would copy into one folder
  }
  inLine(id, fn) {
    const p = (this.lines.get(id) || Promise.resolve()).then(fn), end = p.catch(() => {});
    this.lines.set(id, end);
    end.then(() => { if (this.lines.get(id) === end) this.lines.delete(id); });
    return p;
  }
  get P() { return this.o.projects(); }
  of(id) { const p = this.P.get(id); return (p && !p.archived && p.products) || []; }
  // A version by its id → { p: project, x: product, v }.
  find(vid) {
    for (const p of this.P.live()) for (const x of p.products || []) for (const v of x.versions) if (v.id === vid) return { p, x, v };
    return null;
  }
  save(p) { this.P.save_(); this.o.changed(p.id); }
  // The main one first, then the newest.
  sorted(x) { return x.versions.slice().sort((a, b) => (b.id === x.main) - (a.id === x.main) || b.at - a.at); }
  view(id, fixer) {
    return this.of(id).map((x) => ({ name: x.name, what: x.what || '', versions: this.sorted(x).map((v) => {
      const l = this.live.get(v.id), f = this.failed.get(v.id);
      return { id: v.id, name: v.name || x.name, about: v.about || '', at: v.at, word: v.word, url: v.kind === 'url' ? v.url : '',
        state: l ? l.state : f ? 'failed' : '', stop: !!(l && (!l.web || l.state === 'opening')), fix: f && !f.asked && fixer ? fixer(v) : '' };
    }) }));
  }

  /* ---------- What the agents say ---------- */
  // A folder or file of Code, by its path: a plain one, inside.
  // by: who says so; one with a copy of Code of its own means what's in it. live: the same place in Code itself.
  place(id, said, cwd, by, live) {
    const main = this.P.code(id), code = by && this.P.copyOf(id, by) ? this.P.copyDir(id, by) : main, s = String(said || '').replace(/^Code(?=\/|$)/, '.');
    const l = path.isAbsolute(s) ? [s] : [path.join(code, s)].concat(cwd ? [path.resolve(cwd, String(said))] : []);
    let at = l.find((f) => [code, main].some((d) => KEEP.within(KEEP.real(f), KEEP.real(d))) && fs.existsSync(f));
    if (at && live && code !== main && KEEP.within(KEEP.real(at), KEEP.real(code))) {
      at = path.join(main, path.relative(KEEP.real(code), KEEP.real(at)));
      if (!fs.existsSync(at)) throw bad(`--live opens Code itself, and ${said} isn’t there yet. Save your work (pyl changes save), then make it there: ${main}`);
    }
    if (!at) throw bad(`There’s no ${said} in the project’s Code folder. What the user opens is there: ${code}`);
    const st = fs.lstatSync(at), dir = st.isDirectory() ? at : path.dirname(at);
    if (st.isSymbolicLink() || !this.P.plain(id, dir)) throw bad(`${said} is a link, or in one. Give the real folder in Code.`);
    return { at, dir, file: st.isDirectory() ? '' : path.basename(at) };
  }
  how(id, a, cwd, by) {
    const n = [a.url, a.page, a.run].filter((x) => x !== undefined).length;
    if (!n) return null;
    if (n > 1) throw bad('One way to open it: --url, --page or --run.');
    if (a.url !== undefined) {
      let u;
      try { u = new URL(a.url); } catch (e) { throw bad('--url takes a whole address: https://…'); }
      if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw bad('--url takes an https:// address, with no password in it.');
      if (/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(u.hostname)) throw bad('That address works only while a program runs. Give the command instead: --run "<command>" --web.');
      return { kind: 'url', url: u.href };
    }
    if (a.page !== undefined) {
      const x = this.place(id, a.page, cwd, by, a.live), file = x.file || 'index.html';
      if (!/\.html?$/i.test(file)) throw bad('--page takes a folder with an index.html, or an .html file.');
      if (!fs.existsSync(path.join(x.dir, file))) throw bad(`There’s no index.html in ${a.page}. A site that’s built first: give the folder it’s built into.`);
      return { kind: 'page', from: x.dir, file };
    }
    const run = String(a.run).trim();
    if (!run || run.length > 1000 || /[\p{Cc}]/u.test(run)) throw bad('--run takes one line. Something longer goes in a script in Code.');
    return { kind: 'run', run, from: this.place(id, a.in || '.', cwd, by, a.live).dir, web: a.web || '' };
  }
  add(...a) { return this.inLine(a[0], () => this.adding(...a)); }
  async adding(id, by, a, cwd) {
    this.P.must(id);
    const p = this.P.get(id), name = line(a.product, 60);
    if (!name) throw bad('Name the product: pyl products add "<product>" …');
    if (a.button !== undefined && !WORDS.includes(a.button)) throw bad(`--button is ${WORDS.join(', ')}.`);
    const how = this.how(id, a, cwd, by), was = this.of(id).find((y) => same(y.name, name)), vname = line(a.version, 60);
    // Without --version: the only one there is, or the main one.
    const old = was && (vname ? was.versions.find((y) => same(y.name, vname)) : was.versions.find((y) => !y.name) || (how ? null : was.versions.find((y) => y.id === was.main)));
    if (!how && !(was && (old || !vname))) throw bad(`Say how ${vname || name} opens: --url, --page or --run (pyl products help).`);
    if (how && !old && was && !vname) throw bad(`${was.name} has versions with names (${was.versions.map((y) => y.name).join(', ')}). Say which: --version "<name>".`);
    if (!was && this.of(id).length >= MOST) throw bad(`A project has at most ${MOST} products. Take one off first: pyl products remove.`);
    if (!old && was && was.versions.length >= MOST) throw bad(`At most ${MOST} versions. Take one off first: pyl products remove "${was.name}" --version "<name>".`);
    let next = old ? Object.assign({}, old) : { id: 'v' + crypto.randomBytes(12).toString('hex'), name: vname, about: '' };
    if (a.about !== undefined) next.about = line(a.about, 90);
    if (how) {
      const { from, ...rest } = how, base = this.P.dir(id);
      next = Object.assign({ id: next.id, name: next.name, about: next.about }, rest, { at: Date.now(), by });
      if (from) {
        next.dir = path.relative(base, from);
        next.live = !!a.live;
        if (!a.live) next.dir = await this.keep(id, from, [name, vname].filter(Boolean).join(', '));
      }
      next.word = old && old.word !== this.usual(old) ? old.word : this.usual(next);
    }
    if (a.button) next.word = a.button;
    const drop = async (v) => { if (v && v.dir && !v.live && v.dir !== next.dir) await this.clear(id, v.dir); };
    // One that serves pages is tried first, so what the user opens is known to open.
    if (how && next.kind === 'run' && next.web) {
      const t = await this.start(id, Object.assign({}, next, { id: next.id + '-try' })).catch((e) => ({ error: e }));
      this.stop(next.id + '-try'); this.failed.delete(next.id + '-try');
      if (t.error) { if (!next.live) await this.clear(id, next.dir).catch(() => {}); throw Object.assign(new Error(`It didn’t start, so it isn’t on the list: ${t.error.message}${t.error.log ? `\n${t.error.log}` : ''}`), { code: 1 }); }
    }
    // (Looked up again: another agent may have changed the list meanwhile.)
    const list = p.products || (p.products = []);
    let x = list.find((y) => same(y.name, name));
    if (!x) list.push(x = { id: 'm' + crypto.randomBytes(4).toString('hex'), name, what: '', main: '', versions: [] });
    if (a.what !== undefined) x.what = line(a.what, 90);
    const i = x.versions.findIndex((y) => y.id === next.id), before = i < 0 ? null : x.versions[i];
    if (i < 0) x.versions.push(next); else x.versions[i] = next;
    if (a.main || !x.versions.some((y) => y.id === x.main)) x.main = next.id;
    if (how) { this.stop(next.id); this.failed.delete(next.id); }
    this.save(p);
    await drop(before).catch((e) => console.error('An old copy:', e.message));
    return { x, v: next, fresh: !before };
  }
  usual(v) { return v.kind === 'run' && !v.web ? 'Run' : 'Open'; }
  which(id, product, version) {
    const x = this.of(id).find((y) => same(y.name, line(product, 60))); // (cut as add cuts it)
    if (!x) throw bad(`No product “${product}”. pyl products lists them.`);
    const v = version === undefined ? null : x.versions.find((y) => same(y.name, line(version, 60)));
    if (version !== undefined && !v) throw bad(`${x.name} has no version “${version}”.`);
    return { x, v };
  }
  // Off the list; its copy goes to the project's Set aside folder.
  remove(...a) { return this.inLine(a[0], () => this.removing(...a)); }
  async removing(id, product, version) {
    const p = this.P.get(id), { x, v } = this.which(id, product, version), gone = v ? [v] : x.versions.slice();
    if (v) x.versions = x.versions.filter((y) => y !== v);
    if (!v || !x.versions.length) p.products = p.products.filter((y) => y !== x);
    else if (x.main === v.id) x.main = this.sorted(x)[0].id;
    this.save(p);
    for (const y of gone) { this.stop(y.id); this.failed.delete(y.id); if (y.dir && !y.live) await this.clear(id, y.dir, true); }
    return { x, v };
  }
  main(id, product, version) { const { x, v } = this.which(id, product, version); x.main = v.id; this.save(this.P.get(id)); return { x, v }; }
  order(id, names) {
    const p = this.P.get(id), l = names.map((n) => this.which(id, n).x);
    p.products = [...new Set(l.concat(p.products))];
    this.save(p);
    return p.products;
  }

  /* ---------- Its files ---------- */
  // A copy, by cp shut in the project; on a Mac's own disk it takes no room until one of the two changes.
  async keep(id, from, name) {
    const base = this.P.dir(id), all = path.join(base, 'Versions');
    if (!fs.existsSync(all)) fs.mkdirSync(all);
    if (!this.P.plain(id, all)) throw new Error('Versions isn’t a plain folder, so nothing was kept.');
    const n = name.replace(/[/\\:]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || 'Version';
    let to = path.join(all, n);
    for (let k = 2; fs.existsSync(to); k++) to = path.join(all, `${n} ${k}`);
    try { await this.P.run('/bin/cp', ['-cR', from, to], this.P.shutIn(id), { cwd: '/', timeout: 1800000 }); } catch (e) { await this.clear(id, path.relative(base, to)).catch(() => {}); throw new Error(`Its files couldn’t be copied: ${e.message}`); }
    return path.relative(base, to);
  }
  async clear(id, rel, aside) {
    const base = this.P.dir(id), at = path.join(base, rel);
    if (!/^Versions\/[^/]+$/.test(rel) || !this.P.plain(id, at)) return;
    if (!aside) { await this.P.run('/bin/rm', ['-rf', at], this.P.shutIn(id), { cwd: '/' }); return; }
    const to = path.join(base, 'Set aside', 'Versions'), n = path.basename(at);
    let end = path.join(to, n);
    for (let k = 2; fs.existsSync(end); k++) end = path.join(to, `${n} ${k}`);
    await this.P.run('/bin/sh', ['-c', 'mkdir -p "$1" && mv -n "$2" "$3"', 'aside', to, at, end], this.P.shutIn(id), { cwd: '/' });
  }
  // Where a version's files are now; '' when they're gone, or a link was put in their place.
  root(p, v) { try { const d = path.join(this.P.dir(p.id), v.dir); return this.P.plain(p.id, d) ? d : ''; } catch (e) { return ''; } }
  // made://<version>/…: a page's files, as a website's server gives them.
  async serve(req) {
    const no = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    try {
      const u = new URL(req.url), it = this.find(u.hostname), root = it && it.v.kind === 'page' ? this.root(it.p, it.v) : '';
      if (!root) return no();
      const rel = decodeURIComponent(u.pathname), steps = rel.split('/').filter(Boolean);
      if (/[\0\\]/.test(rel) || steps.some((s) => s.startsWith('.') && s !== '.well-known')) return no();
      const inside = KEEP.real(root);
      const get = async (f) => { try { const r = await fs.promises.realpath(f); const real = path.relative(inside, r).split(path.sep); return KEEP.within(r, inside) && !real.some((s) => s.startsWith('.') && s !== '.well-known') ? { f: r, st: await fs.promises.stat(r) } : null; } catch (e) { return null; } };
      let x = steps.length ? await get(path.join(root, ...steps)) : await get(path.join(root, it.v.file));
      if (x && x.st.isDirectory()) {
        if (!u.pathname.endsWith('/')) return new Response(null, { status: 302, headers: { location: `${u.pathname}/${u.search}` } });
        x = await get(path.join(x.f, 'index.html'));
      }
      // A page of a site that makes its own addresses (/orders/12): its first page.
      if (!x && !path.extname(rel) && /text\/html/.test(req.headers.get('accept') || '')) x = await get(path.join(root, it.v.file));
      if (!x || !x.st.isFile()) return no();
      return await serveFile(x.f, TYPES[path.extname(x.f).toLowerCase()] || mediaType(x.f) || 'application/octet-stream', req, { 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
    } catch (e) { return no(); }
  }

  /* ---------- Opening ---------- */
  // → { url, fresh: loaded anew if it's open already } or { ran: true }. Throws when it doesn't start.
  async open(id, vid) {
    const it = this.find(vid);
    if (!it || it.p.id !== id) throw new Error('That isn’t there any more.');
    const { p, v } = it, was = this.seen.get(vid) || 0;
    const fail = (why, log) => { this.failed.set(vid, { why, log: log || '' }); this.o.changed(p.id); return Object.assign(new Error(why), { log: log || '', shown: true }); };
    if (v.kind === 'url') return { url: v.url };
    const root = this.root(p, v);
    if (!root) throw fail('Its files aren’t there any more.');
    if (v.kind === 'page') {
      if (!fs.existsSync(path.join(root, v.file))) throw fail(`Its ${v.file} isn’t there any more.`);
      this.failed.delete(vid); this.seen.set(vid, Date.now());
      return { url: `made://${vid}/`, fresh: v.at > was };
    }
    const l = this.live.get(vid);
    if (l && l.state === 'opening') return { ran: true };
    if (l) return l.web ? { url: this.address(l, v) } : { ran: true };
    this.failed.delete(vid);
    try { await this.start(p.id, v); } catch (e) { if (e.stopped) return { ran: true }; throw fail(e.message, e.log); }
    const now = this.live.get(vid);
    return now && now.web ? { url: this.address(now, v), fresh: true } : { ran: true };
  }
  address(l, v) { return `http://localhost:${l.port}${v.web}`; }
  // The same port each time, when it's free: what a page keeps (a saved game) belongs to its address.
  async port(vid) {
    const first = 41000 + (crypto.createHash('sha256').update(vid).digest().readUInt32BE(0) % 7000);
    const free = (n, host) => new Promise((ok) => { const s = net.createServer(); s.once('error', (e) => ok(e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT')); s.listen(n, host, () => s.close(() => ok(true))); });
    for (let n = first; n < first + 100; n++) if (![...this.live.values()].some((l) => l.port === n) && await free(n, '127.0.0.1') && await free(n, '::1')) return n;
    throw new Error('No free port on this Mac.');
  }
  async start(id, v) {
    const root = this.root(this.P.get(id), v);
    if (!root) throw new Error('Its files aren’t there any more.');
    const l = { proc: null, port: 0, state: 'opening', log: '', web: !!v.web, id };
    this.live.set(v.id, l); this.o.changed(id);
    const gone = () => { if (this.live.get(v.id) === l) this.live.delete(v.id); this.o.changed(id); };
    const err = (why) => Object.assign(new Error(why), { log: l.log.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trim().slice(-1500), stopped: !!l.stopped });
    try {
      if (l.web) l.port = await this.port(v.id.replace(/-try$/, ''));
      const env = Object.assign({}, await this.o.env(), { PYL_PRODUCT: '1' }, l.web ? { PORT: String(l.port), HOST: '127.0.0.1', BROWSER: 'none' } : {});
      if (l.stopped) throw err('Stopped.');
      const [bin, args] = BELT.wrap('/bin/bash', ['-c', v.run], Object.assign({ noOpen: true }, this.o.rules(id)));
      l.proc = spawn(bin, args, { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { gone(); throw e; }
    const add = (d) => { l.log = (l.log + d).slice(-8000); };
    for (const s of [l.proc.stdout, l.proc.stderr]) { s.setEncoding('utf8'); s.on('data', add); }
    let over = null;
    const ended = new Promise((ok) => { l.proc.on('error', (e) => { add(e.message); ok(over = { code: 1 }); }); l.proc.on('exit', (code, signal) => ok(over = { code, signal })); });
    ended.then(() => { this.finish(l); gone(); });
    if (l.web) {
      const until = Date.now() + START_MS;
      while (!over && Date.now() < until && !(await this.answers(l.port))) await Promise.race([wait(200), ended]);
      if (over) throw err(`It ended before its page was there${over.code ? ` (error ${over.code})` : ''}.`);
      if (Date.now() >= until) { const e = err(`Nothing answered at port ${l.port} within a minute. It has to use the port in $PORT.`); this.stop(v.id); throw e; }
    } else {
      l.state = 'running'; this.o.changed(id);
      await Promise.race([wait(SOON_MS), ended]);
      if (over && over.code) throw err(`It ended with error ${over.code}.`);
      if (over && over.signal && !l.stopped) throw err(`It ended at once (${over.signal}).`);
      return l;
    }
    l.state = 'running'; l.unseen = 0; this.o.changed(id);
    this.watch();
    return l;
  }
  answers(port) {
    const one = (host) => new Promise((ok) => { const s = net.connect({ port, host }); const done = (x) => { s.destroy(); ok(x); }; s.setTimeout(1000, () => done(false)); s.on('connect', () => done(true)); s.on('error', () => done(false)); });
    return Promise.all([one('127.0.0.1'), one('::1')]).then((l) => l.some(Boolean));
  }
  // One that serves pages runs as long as a tab shows them.
  watch() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const l = [...this.live].filter(([, x]) => x.web && x.state === 'running');
      if (!l.length) { clearInterval(this.timer); this.timer = null; return; }
      for (const [vid, x] of l) { x.unseen = this.o.shown(x) ? 0 : (x.unseen || 0) + 1; if (x.unseen > 3) this.stop(vid); }
    }, 10000);
  }
  // It and all it started: asked to end, then made to. Kept in mind until then, so quitting leaves none.
  finish(l) {
    this.end(l);
    if (this.going.has(l)) return;
    this.going.add(l);
    setTimeout(() => { this.end(l, 'SIGKILL'); this.going.delete(l); }, 3000);
  }
  end(l, how) { if (l.proc && l.proc.pid) try { process.kill(-l.proc.pid, how || 'SIGTERM'); } catch (e) { /* gone */ } }
  stop(vid) {
    const l = this.live.get(vid);
    if (!l) return false;
    l.stopped = true;
    this.live.delete(vid);
    this.finish(l);
    this.o.changed(l.id);
    return true;
  }
  stopAll(id) {
    for (const [vid, l] of [...this.live]) if (!id || l.id === id) this.stop(vid);
    if (!id) for (const l of this.going) this.end(l, 'SIGKILL'); // Pylon quits: no time to ask
  }
}
module.exports = { Products, WORDS };
