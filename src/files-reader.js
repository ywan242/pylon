'use strict';
// Files' folders looked through, read and written in their index on a thread of its own: thousands of files at once are
// minutes of work, and Pylon answers all the while. One thread for every workspace's Files, begun when there's something to
// do and ended when there hasn't been for a while (what it read takes memory).
//
// Asked: scan (the index caught up with the folder), put (one file, read already), text (one file's text), close. What only
// Pylon can read (pictures, PDFs, Word's older files) the thread asks it for. It works in short steps, so that a question
// that comes meanwhile isn't kept waiting, nor a small change Pylon makes in the index itself.
const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const T = require('./files-text');
const ROOM = require('./files-room');

const IDLE = 60000, STEP = 64; // parts written in one go

/* ---------- Pylon's side ---------- */
let thread = null, count = 0, idle = null;
const jobs = new Map(), skip = new Set(); // (skip: files the thread ended over)
function begin() {
  const R = ROOM.room(), w = thread = new Worker(__filename, { workerData: { files: true, room: R }, resourceLimits: { maxOldGenerationSizeMb: Math.round(R.heap / (1 << 20)) } });
  let at = '', why = null;
  w.unref();
  w.on('message', async (m) => {
    const j = jobs.get(m.id);
    if ('at' in m) { at = m.at; return; }
    if (!j) return;
    if (m.some) { j.some(); return; }
    if (m.read) {
      let parts = [];
      try { parts = await j.read(m.read); } catch (e) { /* not to be read */ }
      if (thread === w) w.postMessage({ answer: m.n, parts });
      return;
    }
    jobs.delete(m.id);
    if (m.error) j.no(Object.assign(new Error(m.error), { code: m.code })); else j.ok(m.out);
    rest();
  });
  w.on('error', (e) => { why = e; });
  w.on('exit', () => {
    if (thread !== w) return;
    thread = null;
    const left = [...jobs.values()];
    jobs.clear();
    // Over one file (too much for its memory): that one goes without its text, and the rest is done again.
    if (left.length) console.error('Files’ reading stopped:', at || 'no file', why ? why.message : '');
    const again = at && !skip.has(at);
    if (again) skip.add(at);
    for (const j of left) if (again) send(j); else j.no(why || new Error('Files’ reading stopped.'));
  });
}
function send(j) {
  clearTimeout(idle);
  if (!thread) begin();
  const id = ++count;
  jobs.set(id, j);
  thread.ref(); // (a program that waits for an answer doesn't end before it)
  thread.postMessage({ id, ...j.what, skip: [...skip] });
}
function rest() {
  if (jobs.size || !thread) return;
  thread.unref();
  clearTimeout(idle);
  idle = setTimeout(() => { const w = thread; thread = null; if (w) w.terminate(); }, IDLE);
  idle.unref();
}
const ask = (what, o = {}) => new Promise((ok, no) => send({ what, ok, no, read: o.read || (() => []), some: o.some || (() => {}) }));
module.exports = {
  // → whether anything changed. read(abs) → the parts of a file only Pylon can read; some(): now and then, when there's news.
  scan: (dir, o) => ask({ do: 'scan', dir }, o),
  put: (dir, rel, o, by) => ask({ do: 'put', dir, rel, o }, by),
  text: (abs) => ask({ do: 'text', abs }),
  close: (dir) => (thread ? ask({ do: 'close', dir }) : Promise.resolve()),
};

/* ---------- The thread's ---------- */
if (!isMainThread && workerData && workerData.files) {
  const X = require('./files-index');
  const meta = (dir) => path.join(dir, '.pylon', 'index.sqlite');
  const open = new Map(), answers = new Map(), no = new Set(); // folder → { db, busy: numbers being written, uses, shut }
  let n = 0, since = performance.now(), whole = Promise.resolve();
  const say = (m) => parentPort.postMessage(m);
  // Others get their turn: whoever asked something meanwhile, and Pylon's own small changes.
  const breathe = async (I) => {
    if (performance.now() - since > 15) { await new Promise((r) => setImmediate(r)); since = performance.now(); }
    if (I && I.shut) throw new Error('Files was closed.');
  };
  const fromPylon = (id, abs) => new Promise((ok) => { answers.set(++n, ok); say({ id, read: abs, n }); });
  async function textOf(id, abs) {
    if (no.has(abs)) return [];
    const ext = T.extOf(abs);
    if (T.needsPylon(ext)) return fromPylon(id, abs);
    if (!ROOM.WHOLE.test(ext)) return T.textOf(abs);
    // One at a time: two would take the room of one together, and when it isn't enough, it's known over which.
    const mine = whole.then(async () => {
      try { if (!await ROOM.fits(abs, ext, workerData.room)) return []; } catch (e) { return []; }
      say({ at: abs });
      try { return await T.textOf(abs); } finally { say({ at: '' }); }
    });
    whole = mine.catch(() => {});
    return mine;
  }
  async function using(dir, fn) {
    let I = open.get(dir);
    if (!I) { I = { dir, db: X.connect(meta(dir)), busy: new Set(), uses: 0, shut: false }; I.db.exec('pragma synchronous = normal'); open.set(dir, I); }
    I.uses++;
    try { return await fn(I); } finally { if (!--I.uses && I.shut) I.end(); }
  }
  const row = (I, rel) => I.db.prepare('select size, mtime, summary, added, secret, num from files where rel = ?').get(rel);
  const fresh = (r, st) => !!r && r.size === st.size && Math.abs(r.mtime - st.mtimeMs) <= 1500;

  // Into the index (again): the file's facts and its parts. o: parts (read already; keyed: they held a key), summary, by,
  // was (its name before), secret, scan (only if it still isn't what's known).
  async function put(I, id, rel, o) {
    const abs = path.join(I.dir, rel), name = path.basename(abs);
    let st = null;
    try { st = fs.statSync(abs); } catch (e) { /* gone */ }
    const old = row(I, rel);
    if (!st) { if (old) { I.db.prepare('delete from files where rel = ? and num = ?').run(rel, old.num); await clear(I, old.num); } return !!old; }
    if (o.scan && fresh(old, st)) return false;
    // A name that says it holds a key counts for good: under a clearer one it's still not read.
    const named = (old && old.secret === 2) || o.secret || T.SECRET_NAME.test(name) || T.SECRET_NAME.test(o.was || '');
    let parts = named ? [] : o.parts || await textOf(id, abs), keyed = !named && !!o.keyed;
    if (!named && !o.parts && T.SECRET_TEXT.test(parts.map((p) => p.text).join('\n'))) { parts = []; keyed = true; }
    const num = X.newNum(), secret = named ? 2 : keyed ? 1 : 0;
    const add = (l) => { for (const p of l) I.db.prepare('insert into part_of (row, num) values (?, ?)').run(I.db.prepare('insert into parts (rel, loc, name, text) values (?, ?, ?, ?)').run(rel, p.loc, p.name || '', p.text).lastInsertRowid, num); };
    const todo = [{ loc: '', name: name.replace(/[._-]+/g, ' '), text: '' }].concat(parts);
    let was = null, done = false, turned = false;
    I.busy.add(num);
    try {
      for (let i = 0; i < todo.length; i += STEP) {
        await breathe(I);
        const l = todo.slice(i, i + STEP);
        if (i + STEP < todo.length) { X.all(I.db, () => add(l)); continue; }
        // The last of them with the file's row: from here on it's found, and what was read before isn't.
        X.all(I.db, () => {
          was = row(I, rel);
          if (!fs.existsSync(abs) || (o.scan && fresh(was, st))) return; // (moved away, or read by another meanwhile)
          if (was && was.secret === 2 && !named) { turned = true; return; }
          add(l);
          const said = was && (secret || was.summary !== T.KEPT_UNREAD) ? was.summary : '';
          I.db.prepare(`insert into files (rel, name, ext, size, mtime, summary, parts, added, secret, seen, by, num) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            on conflict (rel) do update set name = excluded.name, ext = excluded.ext, size = excluded.size, mtime = excluded.mtime, summary = excluded.summary, parts = excluded.parts,
            secret = excluded.secret, seen = excluded.seen, by = excluded.by, num = excluded.num`)
            .run(rel, name, T.extOf(name), st.size, Math.round(st.mtimeMs), o.summary || said || (secret ? T.KEPT_UNREAD : ''), parts.length, Date.now(), secret, Date.now(), o.by || '', num);
          done = true;
        });
      }
    } finally { I.busy.delete(num); }
    await clear(I, done ? was && was.num : num);
    return turned ? put(I, id, rel, o) : done;
  }
  async function clear(I, num) { if (num !== undefined && num !== null) while (X.drop(I.db, num, STEP)) await breathe(I); }

  // The index caught up with the folder: files new or changed since (put there in Finder, say) are read, files gone are
  // dropped. What's known is read before the folder is: a file Pylon moves meanwhile has another name by then, and stays.
  async function scan(I, id) {
    const known = new Map(I.db.prepare('select rel, size, mtime, secret, num from files').all().map((r) => [r.rel, r]));
    const seen = new Set(), todo = [], dirs = [''];
    for (let i = 0; i < dirs.length; i++) {
      let list = [];
      try { list = fs.readdirSync(path.join(I.dir, dirs[i]), { withFileTypes: true }); } catch (e) { if (!i) throw e; continue; }
      for (const e of list) {
        if (e.name.startsWith('.')) continue;
        const rel = dirs[i] ? `${dirs[i]}/${e.name}` : e.name;
        if (e.isDirectory()) { if (!T.PACKAGE.test(e.name)) dirs.push(rel); continue; }
        if (!e.isFile()) continue;
        seen.add(rel);
        let st;
        try { st = fs.statSync(path.join(I.dir, rel)); } catch (err) { continue; }
        if (!fresh(known.get(rel), st)) todo.push([rel, st]);
        await breathe(I);
      }
    }
    // One not read for its name, renamed or copied outside Pylon: the same size and date under a new name.
    const keys = [...known.values()].filter((k) => k.secret === 2);
    const gone = [...known.values()].filter((r) => !seen.has(r.rel));
    for (let i = 0; i < gone.length; i += 200) {
      X.all(I.db, () => { for (const r of gone.slice(i, i + 200)) I.db.prepare('delete from files where rel = ? and num = ?').run(r.rel, r.num); });
      await breathe(I);
    }
    let did = gone.length > 0, told = Date.now(), news = did;
    // Those that may hold a key first (only their name is kept: known before one is renamed), those an agent looks at last: a
    // picture can take it half a minute.
    const turn = (x) => (T.SECRET_NAME.test(path.basename(x[0])) ? 0 : T.needsPylon(T.extOf(x[0])) ? 2 : 1);
    for (const [rel, st] of todo.sort((a, b) => turn(a) - turn(b))) {
      if (await put(I, id, rel, { scan: true, secret: keys.some((k) => fresh(k, st)) })) did = news = true;
      await breathe(I);
      if (news && Date.now() - told > 15000) { say({ id, some: true }); told = Date.now(); news = false; }
    }
    // Parts that are no file's.
    for (const num of X.loose(I.db, I.busy)) { await clear(I, num); await breathe(I); }
    return did;
  }
  const DO = {
    scan: (m) => using(m.dir, (I) => scan(I, m.id)),
    put: (m) => using(m.dir, (I) => put(I, m.id, m.rel, m.o)),
    text: (m) => textOf(m.id, m.abs),
    close: (m) => new Promise((ok) => {
      const I = open.get(m.dir);
      if (!I) { ok(); return; }
      I.shut = true; open.delete(m.dir);
      I.end = () => { I.db.close(); ok(); };
      if (!I.uses) I.end();
    }),
  };
  parentPort.on('message', (m) => {
    if (m.answer) { const f = answers.get(m.answer); answers.delete(m.answer); if (f) f(m.parts || []); return; }
    for (const f of m.skip || []) no.add(f);
    DO[m.do](m).then((out) => say({ id: m.id, out }), (e) => say({ id: m.id, error: e.message, code: e.code }));
  });
}
