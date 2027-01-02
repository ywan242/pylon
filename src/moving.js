'use strict';
// Agents and projects going from one Pylon to another, and back (docs/MOVING.md): the record of each move, on both
// sides, and its steps. What goes, and how it's put in its place here, is src/moving-main.js's; the files are
// src/moving-files.js's. No Electron here.
//
// Never two at work. The side that gives puts the agents at rest before it looks at them, and keeps them so until the
// other side has said for certain what came of it: 'placed' (they work there now) or 'dropped' (they never will, from
// this move: that's kept, so a late order does nothing). So there's one moment it changes hands, in one place: the
// receiving side writing down 'placed'. Cut off anywhere, both ask each other what they had, and go on.
//
//   give:  scanning → ready → gone | kept          take:  staging → placing → placed | dropped
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const KEEP = require('./keep');
const F = require('./moving-files');

const CHUNK = 1 << 20, AT_ONCE = 4, PAGE = 2000;
const VERSION = 1;
// An agent that isn't at work here: task.away (src/moving-main.js). For whoever wants something of it.
const awayWords = (t) => (t.away.sure && t.away.off ? `${t.name} is on ${t.away.to} now, archived there.` : t.away.sure ? `${t.name} works on ${t.away.to} now.` : `${t.name} is on its way to ${t.away.to}.`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isId = (s) => /^mv[0-9a-f]{12}$/.test(String(s));
const isHash = (s) => /^[0-9a-f]{64}$/.test(String(s));
const no = (msg, code) => Object.assign(new Error(msg), { code: code || 'no' });

// One Pylon's side of every move. host (moving-main.js):
//   busy(what) → why they can't go now, or ''         rest(what, move) / wake(move): at rest, and back
//   gather(what, out, move) → man (its files' lists too); may write files of its own in out
//   roots(man, out, move) → { part: its folder }, to read from
//   left(move, man): they work there now              fits(man, move) → why they can't come, or ''
//   lacks(man) → whether something it builds on isn't here (any more)
//   here(man) → { part: its folder }, of what's here already
//   places(man, move) → { part: folder } here         place(man, move, blob) what isn't plain files (git)
//   now(man, move, part) → what's here of a part without a folder (its files' list), which live puts in place; or null
//   looks(part) → how a part's folder is looked at, when not as any other: { list(root), unit, loose, main }; or null
//   placing(man, move, plan): files are about to be put in place
//   live(man, move, report, blob, plan): the agents are here, all at once; lives(move): they are already; undone(move): it was called off
//   hold(man, fn): fn, with nobody else at the same folders meanwhile; changed(): something to show
class Side {
  constructor(dir, host) {
    this.dir = dir; this.host = host; this.recs = new Map(); this.at = new Map(); this.lines = new Map(); this.works = new Map();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const n of fs.readdirSync(dir)) { if (!isId(n)) continue; const r = KEEP.readJson(path.join(dir, n, 'move.json'), null, KEEP.isMap); if (r) this.recs.set(n, r); }
  }
  in(id, ...p) { if (!isId(id)) throw no('Not a move.'); return path.join(this.dir, id, ...p); }
  get(id) { return this.recs.get(id) || null; }
  save(r, patch) {
    Object.assign(r, patch, { at: Date.now() });
    fs.mkdirSync(this.in(r.id), { recursive: true, mode: 0o700 });
    KEEP.writeJson(this.in(r.id, 'move.json'), r, { mode: 0o600 });
    this.recs.set(r.id, r);
    this.host.changed();
    return r;
  }
  // One thing at a time for each move.
  line(id, fn) { const p = (this.lines.get(id) || Promise.resolve()).catch(() => {}).then(fn); this.lines.set(id, p.catch(() => {})); return p; }
  // Something long: begun once, asked after with look.
  work(id, fn) {
    if (this.works.has(id)) return;
    this.works.set(id, this.line(id, fn).catch((e) => { const r = this.get(id.split(' ')[0]); console.error('Move', id, e); if (r) this.save(r, { err: e.message }); }).finally(() => this.works.delete(id)));
  }
  // The same file here as on that Pylon when they last had the same: for each part, { path: { h } }.
  baseFile(part, peer) { return path.join(this.dir, 'base', `${encodeURIComponent(part)} ${encodeURIComponent((peer || {}).id || '')}.json`); }
  base(part, peer) { return KEEP.readJson(this.baseFile(part, peer), {}, KEEP.isMap); }
  // The files of earlier versions that may hold a key and went along to that Pylon, or came from it: not asked about again.
  known(peer) { return new Set(KEEP.readJson(path.join(this.dir, 'base', `keys ${encodeURIComponent(peer.id)}.json`), [], KEEP.isList)); }
  // Where each project's versions stood when that Pylon last had the same: the next time only what came after goes.
  heads(peer) { return KEEP.readJson(path.join(this.dir, 'base', `heads ${encodeURIComponent(peer.id)}.json`), {}, KEEP.isMap); }
  // What that Pylon had under names of ours, when ours was put beside it (moving-files.js, plan).
  splitOf(part, peer) { return KEEP.readJson(this.baseFile('split ' + part, peer), {}, KEEP.isMap); }
  // And what was here under names of theirs.
  toldOf(part, peer) { return KEEP.readJson(this.baseFile('told ' + part, peer), {}, KEEP.isMap); }
  keepBase(man, peer, split, told) {
    fs.mkdirSync(path.join(this.dir, 'base'), { recursive: true, mode: 0o700 });
    for (const [k, p] of Object.entries(man.parts)) KEEP.write(this.baseFile(k, peer), JSON.stringify(Object.fromEntries(Object.entries(p.files).map(([f, x]) => [f, { h: x.h }]))), { mode: 0o600 });
    for (const k of Object.keys(man.parts)) for (const [name, l] of [['split', split], ['told', told]]) { if (!l) continue; const s = l[k], f = this.baseFile(`${name} ${k}`, peer); if (KEEP.isMap(s) && Object.keys(s).length) KEEP.writeJson(f, s, { mode: 0o600 }); else fs.rmSync(f, { force: true }); }
    if (man.heads && peer && peer.id) KEEP.writeJson(path.join(this.dir, 'base', `heads ${encodeURIComponent(peer.id)}.json`), Object.assign(this.heads(peer), man.heads), { mode: 0o600 });
    if ((man.keys || []).length && peer && peer.id) KEEP.writeJson(path.join(this.dir, 'base', `keys ${encodeURIComponent(peer.id)}.json`), [...new Set([...this.known(peer), ...man.keys.filter((x) => typeof x === 'string')])], { mode: 0o600 });
  }
  man(id) { return JSON.parse(fs.readFileSync(this.in(id, 'man.json'), 'utf8')); }

  /* ---------- Giving ---------- */
  give(id, what, peer) {
    let r = this.get(id);
    if (r && r.side !== 'give') throw no('That move is another one.');
    if (!r) {
      const why = this.host.busy(what);
      if (why) throw no(why, 'busy');
      r = this.save({ id, side: 'give', state: 'scanning', what, peer, began: Date.now(), n: 0 });
      try { this.host.rest(what, r); } catch (e) { this.host.wake(r); this.save(r, { state: 'kept', err: e.message }); throw e; }
    }
    if (r.state === 'scanning') this.scan(r);
    return this.look(id);
  }
  scan(r) {
    this.work(r.id, async () => {
      if (r.state !== 'scanning') return;
      this.host.rest(r.what, r); // (cut off between the two: again)
      const out = this.in(r.id, 'out');
      fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true, mode: 0o700 });
      let man, err;
      try { man = await this.host.gather(r.what, out, r); } catch (e) { err = e; }
      if (r.state !== 'scanning') { fs.rmSync(out, { recursive: true, force: true }); return; } // (called off meanwhile)
      if (err) throw err;
      const text = JSON.stringify(Object.assign({ v: VERSION, id: r.id }, man));
      fs.writeFileSync(this.in(r.id, 'man.json'), text, { mode: 0o600 });
      this.at.delete(r.id);
      this.save(r, { state: 'ready', err: '', n: r.n + 1, head: { h: F.hashOf(text), s: Buffer.byteLength(text) } });
    });
  }
  // Something changed while it was being sent (the user wrote in a file, say): looked at again.
  // whole: the other side hasn't what it had the last time, so everything goes.
  rescan(id, whole) { const r = this.get(id); if (!r || r.side !== 'give') throw no('No such move here.'); if (whole) this.save(r, { whole: true }); if (r.state === 'ready') { this.save(r, { state: 'scanning', err: '' }); } if (r.state === 'scanning') this.scan(r); return this.look(id); }
  look(id) { const r = this.get(id); return r ? { side: r.side, state: r.state, err: this.works.has(id) ? '' : r.err || '', head: r.head, n: r.n, sum: r.sum, report: r.state === 'placed' ? r.report : undefined } : { state: 'none' }; }
  // l: [{ h, at, n }] → those bytes, one after another
  async read(id, l) {
    const r = this.get(id);
    if (!r || r.side !== 'give' || r.state !== 'ready') throw no('That isn’t being given now.');
    if (!Array.isArray(l) || l.length > 5000 || l.reduce((n, x) => n + x.n, 0) > 2 * CHUNK) throw no('Too much at once.');
    let at = this.at.get(id);
    if (!at) {
      const man = this.man(id), roots = this.host.roots(man, this.in(id, 'out'), r);
      at = new Map([[r.head.h, this.in(id, 'man.json')]]);
      for (const [k, p] of Object.entries(man.parts)) for (const [f, x] of Object.entries(p.files)) if (x.l === undefined && !at.has(x.h)) at.set(x.h, path.join(roots[k], f));
      this.at.set(id, at);
    }
    const out = [];
    for (const x of l) {
      const p = at.get(x.h), b = Buffer.alloc(x.n);
      if (!p) throw no('That isn’t part of it.');
      let f;
      try {
        f = await fs.promises.open(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        let n = 0;
        while (n < b.length) { const g = await f.read(b, n, b.length - n, x.at + n); if (!g.bytesRead) throw new Error('shorter'); n += g.bytesRead; }
      } catch (e) { throw no('changed: ' + path.basename(p), 'changed'); } finally { if (f) await f.close(); }
      out.push(b);
    }
    return Buffer.concat(out);
  }
  // They work there now. split: what was there under a name of ours already.
  gone(id, split) {
    return this.line(id, () => {
      const r = this.get(id);
      if (!r || r.side !== 'give') throw no('No such move here.');
      if (r.state === 'gone') return true;
      if (r.state !== 'ready') throw no(`That move is ${r.state}.`);
      const man = this.man(id);
      this.host.left(r, man);
      this.keepBase(man, r.peer, split);
      this.save(r, { state: 'gone' });
      fs.rmSync(this.in(id, 'out'), { recursive: true, force: true }); this.at.delete(id);
      return true;
    });
  }
  // The other side said it never will: they go on here.
  keep(id) {
    const r = this.get(id);
    if (!r || r.side !== 'give') { if (!r) this.save({ id, side: 'give', state: 'kept', what: {}, peer: {}, n: 0 }); return true; } // (never began: nor will it)
    if (r.state === 'gone') throw no('They work there already.');
    if (r.state !== 'kept') { this.save(r, { state: 'kept' }); this.host.wake(r); fs.rmSync(this.in(id, 'out'), { recursive: true, force: true }); this.at.delete(id); }
    return true;
  }

  /* ---------- Taking ---------- */
  blob(id, h) { if (!isHash(h)) throw no('Not a file of it.'); return this.in(id, 'blobs', h); }
  // How long a file of it is: asked only for one that came in part.
  size(id, h) { for (const p of Object.values(this.man(id).parts)) for (const x of Object.values(p.files)) if (x.h === h && x.l === undefined) return x.s; return 0; }
  has(id, h) { return fs.existsSync(this.blob(id, h)); }
  // What's offered: first its list (head), then what of its files isn't here yet. → { need: [{ h, s, at }], more, state }
  offer(id, head, peer) {
    return this.line(id, async () => {
      let r = this.get(id);
      if (r && r.side !== 'take') throw no('That move is another one.');
      if (r && r.state !== 'staging') return { state: r.state, need: [] };
      if (!head || !isHash(head.h) || !(head.s > 0)) throw no('Not a list.');
      if (!r) r = this.save({ id, side: 'take', state: 'staging', peer, began: Date.now() });
      fs.mkdirSync(this.in(id, 'blobs'), { recursive: true, mode: 0o700 });
      if (!r.head || r.head.h !== head.h) this.save(r, { head, seen: false });
      const part = (h, s) => { let at = 0; try { at = fs.statSync(this.blob(id, h) + '.part').size; } catch (e) { /* none */ } return { h, s, at }; };
      // All of it came, and then this was cut off before it had its name: nothing more of it would ever be sent.
      for (const n of fs.readdirSync(this.in(id, 'blobs'))) {
        const h = n.slice(0, 64), p = this.in(id, 'blobs', n), s = !n.endsWith('.part') ? 0 : h === head.h ? head.s : r.seen ? this.size(id, h) : 0;
        if (s && fs.statSync(p).size >= s) { if ((await F.sumFile(p)).h === h) fs.renameSync(p, this.blob(id, h)); else fs.rmSync(p); }
      }
      const room = (n) => { const d = fs.statfsSync(this.dir), free = d.bavail * d.bsize; if (n * 2 + 200e6 > free) throw no(`There isn’t room for it there: it takes ${F.size(n * 2)}, and ${F.size(free)} is free.`, 'room'); }; // (twice: as it comes, and in its place)
      if (!this.has(id, head.h)) { room(head.s); return { state: r.state, need: [part(head.h, head.s)] }; }
      const man = JSON.parse(fs.readFileSync(this.blob(id, head.h), 'utf8'));
      if (!r.seen) {
        if (man.v !== VERSION) throw no('One of the two Pylons is too old for this. Update both.', 'old');
        for (const p of Object.values(man.parts)) for (const [f, x] of Object.entries(p.files)) if (!F.safe(f) || !isHash(x.h)) throw no('A file’s name isn’t one that can come.');
        const why = this.host.fits(man, r);
        if (why) throw no(why);
        fs.writeFileSync(this.in(id, 'man.json'), JSON.stringify(man), { mode: 0o600 });
        if (await this.host.lacks(man)) return { state: r.state, need: [], whole: true };
        await this.mine(id, man, r.peer);
        this.save(r, { seen: true, sum: man.sum });
      }
      const want = new Map();
      for (const p of Object.values(man.parts)) for (const x of Object.values(p.files)) if (x.l === undefined && !want.has(x.h) && !this.has(id, x.h)) want.set(x.h, x.s);
      for (const [h, s] of want) if (!s) { if (h !== F.hashOf('')) throw no('Not a file of it.'); fs.writeFileSync(this.blob(id, h), ''); want.delete(h); }
      let n = 0;
      for (const s of want.values()) n += s;
      if (n) room(n);
      const need = [...want].slice(0, PAGE).map(([h, s]) => part(h, s));
      return { state: r.state, need, files: want.size, bytes: n - need.reduce((m, x) => m + x.at, 0) };
    });
  }
  // What's here since the last time and still the same needn't come again.
  async mine(id, man, peer) {
    const at = this.host.here(man);
    for (const [k, p] of Object.entries(man.parts)) {
      const base = at[k] ? this.base(k, peer) : {};
      for (const [f, x] of Object.entries(p.files)) {
        if (x.l !== undefined || !x.s || !base[f] || base[f].h !== x.h || this.has(id, x.h)) continue;
        const from = path.join(at[k], f), to = this.blob(id, x.h), tmp = to + '.mine';
        try {
          const st = fs.lstatSync(from);
          if (!st.isFile() || st.size !== x.s) continue;
          await fs.promises.copyFile(from, tmp, fs.constants.COPYFILE_FICLONE); fs.chmodSync(tmp, 0o600);
          if ((await F.sumFile(tmp)).h === x.h) fs.renameSync(tmp, to);
        } catch (e) { /* it comes, then */ }
        fs.rmSync(tmp, { force: true });
      }
    }
  }
  // l: [{ h, s, at, n }], b: their bytes. Each file grows from where it was; whole, its checksum says whether it's right.
  put(id, l, b) {
    return this.line(id, async () => {
      const r = this.get(id);
      if (!r || r.side !== 'take' || r.state !== 'staging') return { state: r ? r.state : 'none' };
      let from = 0; const bad = [];
      for (const x of l) {
        const piece = b.subarray(from, from + x.n), to = this.blob(id, x.h), part = to + '.part'; from += x.n;
        if (piece.length !== x.n || !(x.at >= 0) || !(x.s > 0)) throw no('Not whole.');
        if (this.has(id, x.h)) continue;
        let had = 0;
        try { had = fs.statSync(part).size; } catch (e) { /* new */ }
        if (had !== x.at) { bad.push(x.h); continue; } // (sent twice, or one before it was lost: asked again from where it is)
        fs.appendFileSync(part, piece, { mode: 0o600 });
        if (x.at + x.n < x.s) continue;
        if ((await F.sumFile(part)).h === x.h) fs.renameSync(part, to);
        else { fs.rmSync(part, { force: true }); return { state: r.state, changed: true }; }
      }
      return { state: r.state, bad: bad.length };
    });
  }
  // It was put to work here, and then this Pylon ended before it said so: said now, before the other side can ask.
  lived(r) { if (r.state !== 'placing' || !r.report || !this.host.lives(r)) return false; this.save(r, { state: 'placed', err: '' }); return true; }
  // All is here: put in its place. Goes on by itself; look says how it is.
  commit(id) {
    const r = this.get(id);
    if (!r || r.side !== 'take') throw no('No such move here.');
    if (r.state === 'staging') {
      if (!r.seen) throw no('It isn’t all there yet.');
      const man = this.man(id);
      for (const p of Object.values(man.parts)) for (const x of Object.values(p.files)) if (x.l === undefined && !this.has(id, x.h)) throw no('It isn’t all there yet.');
      const why = this.host.fits(man, r);
      if (why) throw no(why);
      this.save(r, { state: 'placing', err: '' });
    }
    if (r.state === 'placing') this.place(r);
    return this.look(id);
  }
  place(r) {
    this.work(r.id, async () => {
      if (r.state !== 'placing') return;
      if (r.err) this.save(r, { err: '' });
      const man = this.man(r.id);
      if (!r.to) this.save(r, { to: this.host.places(man, r) });
      await this.host.hold(man, () => this.placed(r, man));
    });
  }
  async placed(r, man) {
    const id = r.id, P = this.in(id, 'plan.json');
    let plan = KEEP.readJson(P, null, KEEP.isMap); // (made once: done again, it would take what's in place already for a change made here)
    if (!plan) {
      plan = {};
      const split = {};
      for (const [k, p] of Object.entries(man.parts)) {
        const base = this.base(k, r.peer), now = r.to[k] ? null : await this.host.now(man, r, k);
        if (now) { plan[k] = F.plan(now, p.files, base, p.left, r.peer.name, { split: this.splitOf(k, r.peer) }); split[k] = F.split(plan[k], now, p.files, this.toldOf(k, r.peer)); }
        if (!r.to[k]) continue;
        const all = new Set([...Object.keys(p.files), ...Object.keys(base)]), git = [...all].some((f) => /(^|\/)\.git\//.test(f)), own = this.host.looks(k), fold = F.folds(r.to[k]);
        const may = (f) => all.has(f), only = (l) => F.list(r.to[k], { only: l, may }), had = own && (await own.list(r.to[k])).files;
        // (also what's here under a name that came, though a look at the folder leaves it out: built, say, or with a key in it)
        const here = own ? Object.assign({}, (await only([...all].filter((f) => !had[f]))).files, had) : (await (git ? F.list(r.to[k], { all: true, may }) : only([...all]))).files;
        plan[k] = F.plan(here, p.files, base, p.left, r.peer.name, Object.assign({ fold }, own ? { unit: own.unit, loose: own.loose, main: own.main, split: this.splitOf(k, r.peer) } : {}));
        if (own) split[k] = F.split(plan[k], here, p.files, this.toldOf(k, r.peer), own.unit);
      }
      this.save(r, { split });
      KEEP.write(P, JSON.stringify(plan), { mode: 0o600 });
    }
    const off = () => r.state !== 'placing'; // (called off meanwhile)
    if (off()) return;
    this.host.placing(man, r, plan);
    for (const [k, steps] of Object.entries(plan)) { if (off()) return; if (r.to[k]) await F.put(r.to[k], steps, man.parts[k].files, (h) => this.blob(id, h), this.in(id, 'was', encodeURIComponent(k)), man.parts[k].private, off); }
    if (off()) return;
    const more = await this.host.place(man, r, (h) => this.blob(id, h)) || {};
    const report = Object.assign({ split: r.split, beside: Object.entries(plan).filter(([k]) => r.to[k]).flatMap(([k, l]) => l.filter((x) => x.do === 'beside' || x.repo).map((x) => ({ part: k, p: x.repo || x.p, to: x.at || x.to }))).filter((x, i, l) => l.findIndex((y) => y.part === x.part && y.to === x.to) === i) }, more);
    if (off()) return;
    this.keepBase(man, r.peer, null, r.split);
    // Here it changes hands: nothing waits between the two, and cut off in between it's done again, to the same end.
    this.save(r, { report });
    this.host.live(man, r, report, (h) => this.blob(id, h), plan);
    this.save(r, { state: 'placed', report });
    fs.rmSync(this.in(id, 'blobs'), { recursive: true, force: true }); fs.rmSync(P, { force: true });
  }
  // Called off: never to be put in its place, whatever still comes.
  drop(id) {
    const r = this.get(id);
    if (!r) { this.save({ id, side: 'take', state: 'dropped', peer: {} }); return { state: 'dropped' }; }
    if (r.side !== 'take') throw no('That move is another one.');
    if (r.state !== 'placed' && r.state !== 'dropped' && !this.lived(r)) { this.save(r, { state: 'dropped', undo: true }); this.undo(r); }
    return { state: r.state };
  }
  // What was put in place before it was called off is taken out again, and what was there comes back.
  undo(r) {
    this.work(r.id + ' undo', async () => {
      await (this.lines.get(r.id) || null);
      const plan = KEEP.readJson(this.in(r.id, 'plan.json'), null, KEEP.isMap);
      if (plan) { const man = this.man(r.id); for (const [k, steps] of Object.entries(plan)) if (r.to[k]) await F.undo(r.to[k], steps, man.parts[k].files, this.in(r.id, 'was', encodeURIComponent(k))); }
      await this.host.undone(r);
      for (const n of ['plan.json', 'blobs', 'man.json']) fs.rmSync(this.in(r.id, n), { recursive: true, force: true });
      this.save(r, { undo: false });
    });
  }
  // After a start: what was being put in its place goes on, and what was being looked at.
  again() { for (const r of this.recs.values()) { if (r.side === 'take' && r.state === 'placing' && !this.lived(r)) this.place(r); if (r.undo) this.undo(r); if (r.side === 'give' && r.state === 'scanning') this.scan(r); } }
  open() { return [...this.recs.values()].filter((r) => ['scanning', 'ready', 'staging', 'placing'].includes(r.state)); }
  // What the other Pylon asks over the link. peer: who it is, as this one knows it.
  async answer(peer, a) {
    const id = a && a.id, op = a && a.op, r = isId(id) ? this.get(id) : null;
    if (r && r.peer && r.peer.id && r.peer.id !== peer.id) throw no('That move isn’t with you.');
    if (op === 'hello') return { v: VERSION };
    if (op === 'read') return (await this.read(id, a.l)).toString('base64');
    if (op === 'put') return this.put(id, a.l, Buffer.from(String(a.b), 'base64'));
    if (op === 'give') return this.give(id, a.what, peer);
    if (op === 'offer') return this.offer(id, a.head, peer);
    if (op === 'gone') return this.gone(id, a.split);
    if (['look', 'rescan', 'keep', 'commit', 'drop'].includes(op)) return this[op](id, !!a.whole);
    throw no('Not known.');
  }
}

/* ---------- The one that sees to it: the Mac ---------- */
// side: this Pylon's Side. far(peer, a) → what the other side answers; throws with lost when it can't be reached now.
// A trip: { id, dir: 'to'|'back', peer: { id, name }, what, state: 'on'|'done'|'off', stop, step, done, total, err }, in trips.json.
class Trips {
  constructor(side, o) {
    this.side = side; this.o = o; this.file = path.join(side.dir, 'trips.json'); this.running = new Map();
    this.l = KEEP.readJson(this.file, [], KEEP.isList); this.pace = o.pace || 5000;
  }
  save() { KEEP.writeJson(this.file, this.l.slice(-200), { mode: 0o600 }); this.o.changed(); }
  get(id) { return this.l.find((t) => t.id === id) || null; }
  open() { return this.l.filter((t) => t.state === 'on'); }
  start(dir, peer, what) {
    const t = { id: 'mv' + crypto.randomBytes(6).toString('hex'), dir, peer, what, state: 'on', step: 'begin', began: Date.now() };
    this.l.push(t); this.save();
    this.go(t);
    return t;
  }
  again() { for (const t of this.open()) this.go(t); }
  // Until it's over. → the trip
  go(t) {
    if (!this.running.has(t.id)) this.running.set(t.id, this.run(t).catch((e) => { console.error('Move', t.id, e); t.err = e.message; if (t.state === 'on' && !this.o.closing()) setTimeout(() => this.go(t), 12 * this.pace).unref(); }).finally(() => { this.running.delete(t.id); this.save(); }));
    return this.running.get(t.id);
  }
  step(t, step, more) { Object.assign(t, { step }, more); this.save(); }
  // Called off by the person: from the next step on. What's there already stays there.
  stop(id) { const t = this.get(id); if (!t || t.state !== 'on') return null; t.stop = true; this.save(); this.go(t); return t; }
  // Without the other side's word, which can't be had: the agents here work again (moving-main.js, wake: their number says who's right).
  giveUp(id) { const t = this.get(id); if (t && t.state === 'on') { Object.assign(t, { state: 'off', step: 'off', over: Date.now(), given: true }); this.save(); this.o.over(t); } }
  // That Pylon was removed, so it's waited for no more: what was on its way there or back ends, and the agents that rested for it work here again.
  forget(peer) {
    for (const t of this.open().filter((x) => x.peer.id === peer)) {
      const r = this.side.get(t.id);
      this.giveUp(t.id);
      if (r && r.side === 'take') this.side.drop(t.id); else if (r && r.state !== 'gone') this.side.keep(t.id);
    }
  }
  async run(t) {
    const here = { id: 'here', name: this.o.name() };
    const near = (a) => (a.op === 'read' ? this.side.read(t.id, a.l) : a.op === 'put' ? this.side.put(t.id, a.l, a.b) : a.op === 'give' ? this.side.give(t.id, a.what, t.peer) : a.op === 'offer' ? this.side.offer(t.id, a.head, t.peer) : a.op === 'gone' ? this.side.gone(t.id, a.split) : this.side[a.op](t.id));
    const far = async (a) => {
      for (;;) {
        try {
          const r = await this.o.far(t.peer, Object.assign({}, a, { id: t.id }, a.op === 'put' ? { b: a.b.toString('base64') } : {}, { from: here.name }));
          if (t.off) { t.off = 0; this.save(); }
          return a.op === 'read' ? Buffer.from(r, 'base64') : r;
        } catch (e) {
          if (!e.lost) throw e;
          if (!t.off) { t.off = Date.now(); this.save(); } // (said as: waiting for it)
          if (this.o.closing()) throw e;
          await wait(this.pace);
          if (t.state !== 'on') throw no('Given up.', 'given');
        }
      }
    };
    const G = t.dir === 'to' ? near : far, T = t.dir === 'to' ? far : near;
    try {
      for (let n = 0; ; n++) {
        if (t.stop) throw no('Stopped.', 'stop');
        // (one too old to know of this says so before any agent is put at rest)
        if (!t.met) { this.step(t, 'asking'); const v = (await far({ op: 'hello' })).v; if (v !== VERSION) throw no('One of the two Pylons is too old for this. Update both.', 'old'); t.met = true; }
        this.step(t, 'looking');
        let g = await G({ op: 'give', what: t.what });
        if (g.state === 'ready' && t.again) g = await G({ op: 'rescan', whole: !!t.whole });
        t.again = false;
        while (g.state === 'scanning') { if (g.err) throw no(g.err); if (t.stop) throw no('Stopped.', 'stop'); await wait(Math.min(this.pace, 400)); g = await G({ op: 'look' }); }
        if (g.state === 'kept') throw no(g.err || 'Stopped.', 'stop');
        if (g.state !== 'ready' && g.state !== 'gone') throw no(`That move is ${g.state}.`);
        if (g.state === 'gone') break;
        if (!t.offered) { t.offered = true; this.save(); }
        const sent = await this.send(t, g.head, G, T);
        if (sent === 'whole' && !t.whole) { t.again = t.whole = true; continue; }
        if (sent === 'changed' || sent === 'whole') { if (n >= 5) throw no('Its files keep changing. Stop what writes in them, and try again.'); t.again = true; continue; }
        if (sent === 'dropped') throw no('Stopped.', 'stop');
        break;
      }
      this.step(t, 'placing');
      let p = await T({ op: 'look' }), tries = 0;
      if (p.state === 'staging') { if (t.stop) throw no('Stopped.', 'stop'); p = await T({ op: 'commit' }); }
      while (p.state === 'placing') {
        if (p.err) { if (++tries > 3) throw no(p.err); await wait(this.pace); p = await T({ op: 'commit' }); continue; }
        await wait(Math.min(this.pace, 400)); p = await T({ op: 'look' });
      }
      if (p.state !== 'placed') throw no('Stopped.', 'stop');
      t.report = Object.assign({}, p.report, { split: undefined });
      this.step(t, 'telling');
      await G({ op: 'gone', split: p.report.split || {} });
      this.step(t, 'done', { state: 'done', over: Date.now(), err: '' });
    } catch (e) {
      if (e.lost || this.o.closing()) throw e; // (goes on at the next start)
      if (t.state !== 'on') return t;
      await this.off(t, e, G, T);
    }
    this.o.over(t);
    return t;
  }
  // It won't be: the side that takes says so for certain first, then the other one wakes its agents. Is it there
  // already, then that's what it is.
  async off(t, e, G, T) {
    this.step(t, 'stopping', { err: e.code === 'stop' ? '' : e.message });
    const d = t.offered ? await T({ op: 'drop' }) : { state: 'dropped' }; // (never offered: nor will it be)
    if (d.state === 'placed') {
      const p = await T({ op: 'look' });
      t.report = Object.assign({}, p.report, { split: undefined }); t.late = !!t.stop;
      await G({ op: 'gone', split: p.report.split });
      this.step(t, 'done', { state: 'done', over: Date.now(), err: '' });
      return;
    }
    if (t.met) await G({ op: 'keep' });
    this.step(t, 'off', { state: 'off', over: Date.now() });
  }
  // → '' (all there), 'changed', or 'dropped'
  async send(t, head, G, T) {
    this.step(t, 'sending');
    let idle = 0, saved = Date.now();
    for (;;) {
      if (t.stop) return 'dropped';
      const o = await T({ op: 'offer', head });
      if (o.state === 'placing' || o.state === 'placed') return '';
      if (o.state !== 'staging') return 'dropped';
      if (o.whole) return 'whole';
      if (!o.need.length) return '';
      if (o.bytes !== undefined) { if (!t.total || t.total < o.bytes) t.total = o.bytes; t.toGo = o.bytes; }
      // Small files together, big ones in pieces; a few pieces on their way at a time, in order.
      const pieces = [];
      let p = [], n = 0;
      for (const x of o.need) for (let at = x.at; at < x.s;) {
        const k = Math.min(CHUNK - n, x.s - at);
        p.push({ h: x.h, s: x.s, at, n: k }); n += k; at += k;
        if (n >= CHUNK) { pieces.push(p); p = []; n = 0; }
      }
      if (p.length) pieces.push(p);
      if (!pieces.length) { if (++idle > 3) return 'changed'; continue; }
      let changed = false, moved = 0, bad = 0, i = 0, ended = false, fail = null, turn = Promise.resolve();
      const one = async () => {
        while (i < pieces.length && !changed && !ended && !t.stop && !fail) {
          const l = pieces[i++], size = l.reduce((m, x) => m + x.n, 0);
          try {
            const read = G({ op: 'read', l }); read.catch(() => {});
            const mine = turn.then(async () => T({ op: 'put', l, b: await read }));
            // (over the link the order they're sent in holds: the next may go once this one is on its way)
            turn = Promise.all([read, turn]).catch(() => {});
            const r = await mine;
            if (r.changed) changed = true; else if (r.state !== 'staging') ended = true;
            if (r.bad) bad += r.bad; else { moved += size; t.toGo = Math.max(0, (t.toGo || 0) - size); t.sent = (t.sent || 0) + size; }
            if (Date.now() - saved > 2000) { saved = Date.now(); this.save(); }
          } catch (e) { if (e.code === 'changed' || /^changed: /.test(e.message)) changed = true; else fail = fail || e; }
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, one));
      if (fail) throw fail;
      if (changed) return 'changed';
      if (!moved && ++idle > 20) throw no('The files don’t arrive whole. Try again later.');
      if (moved) idle = 0;
    }
  }
}

module.exports = { Side, Trips, CHUNK, VERSION, awayWords };
