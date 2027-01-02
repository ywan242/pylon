'use strict';
// npm run check: many files put in Files at once are read while Pylon goes on answering, and what's found stays right:
// with an index from before, read halfway when Pylon ended, moved, renamed or deleted meanwhile, or too much to read.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const JSZip = require('jszip');
const { Files } = require('../src/files');
const ROOM = require('../src/files-room');
const { Projects } = require('../src/projects');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
const log = console.error;
console.error = (...a) => { if (!/^(Watching stopped|Files’ reading stopped)/.test(String(a[0]))) log(...a); };
const write = (dir, rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const wait = async (fn) => { for (const end = Date.now() + 20000; Date.now() < end;) { if (fn()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; };
const found = (f, q) => f.search(q, 50).map((x) => x.rel).sort().join(', ');
const n = (f, q) => f.db.prepare(q).get().n;
// Every part is a file's, and every file has the parts it says (and one for its name).
const whole = (f) => n(f, 'select count(*) n from parts') === n(f, 'select count(*) n from part_of') && n(f, 'select count(*) n from parts') === n(f, 'select coalesce(sum(parts + 1), 0) n from files') && !n(f, 'select count(*) n from part_of where num not in (select num from files)');

// (This same file, as a Pylon that's ended while it reads.)
if (process.argv[2]) { new Files(process.argv[2], {}); setInterval(() => {}, 1000); return; }

(async () => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check many '))), dirs = [], at = (x) => { const d = path.join(T, x); fs.mkdirSync(d); dirs.push(d); return d; };
  try {
    const words = (i) => `plum${i}x ${'a line of words that says little. '.repeat(120)}`;
    // An index from before (no numbers), one file moved by name only as it used to be, one gone since.
    const old = at('old');
    write(old, 'a/one.txt', 'pear one'); write(old, 'a/two.txt', 'pear two');
    fs.mkdirSync(`${old}/.pylon`);
    const db = new DatabaseSync(`${old}/.pylon/index.sqlite`), st = (r) => fs.statSync(`${old}/${r}`);
    db.exec(`create table files (rel text primary key, name text, ext text, size int, mtime int, summary text default '', parts int default 0, added int);
      create table folders (rel text primary key, about text default '', pinned int default 0);
      create virtual table parts using fts5(rel unindexed, loc unindexed, name, text, tokenize='porter unicode61');`);
    for (const r of ['a/one.txt', 'a/two.txt', 'a/gone.txt']) {
      const s = r === 'a/gone.txt' ? st('a/one.txt') : st(r);
      db.prepare('insert into files values (?, ?, ?, ?, ?, ?, 1, 5)').run(r, path.basename(r), 'txt', s.size, Math.round(s.mtimeMs), `about ${r}`);
      for (const [name, text] of [[path.basename(r), ''], ['', 'pear as it was read']]) db.prepare('insert into parts values (?, ?, ?, ?)').run(r, '', name, text);
    }
    db.prepare("insert into parts values ('a/none.txt', '', '', 'pear of nobody')").run();
    db.close();
    let f = new Files(old, {});
    ok(found(f, 'pear') === 'a/gone.txt, a/one.txt, a/two.txt', `An index from before doesn’t find its files at once: ${found(f, 'pear')}`);
    await f.ready;
    ok(found(f, 'pear') === 'a/one.txt, a/two.txt' && whole(f) && f.read('a/one.txt') === 'pear as it was read', `An index from before isn’t taken over whole: ${found(f, 'pear')}, ${f.read('a/one.txt')}`);
    // An older Pylon writes in it again (an update taken back), then this one.
    f.close(); await wait(() => { try { f.db.prepare('select 1'); return false; } catch (e) { return true; } });
    const back = new DatabaseSync(`${old}/.pylon/index.sqlite`);
    back.exec("delete from parts where rel = 'a/two.txt'; insert into parts values ('a/two.txt', '', 'two', ''), ('a/two.txt', '', '', 'cherry')");
    back.exec("insert or replace into files (rel, name, ext, size, mtime, summary, parts, added) select rel, name, ext, size, mtime, 'kept', 1, 5 from files where rel = 'a/two.txt'");
    back.close();
    f = new Files(old, {}); await f.ready;
    ok(found(f, 'cherry') === 'a/two.txt' && found(f, 'pear') === 'a/one.txt' && whole(f), 'What an older Pylon wrote in the index isn’t taken over');
    f.close();

    // Ended while it reads, twice; then it's all there, once.
    const many = at('many'), N = 700;
    for (let i = 0; i < N; i++) write(many, `c${i % 7}/f ${i}.txt`, words(i));
    write(many, 'c1/long.txt', `quince\n${words('long').repeat(300)}`);
    for (const least of [40, 300]) {
      const kid = spawn(process.execPath, [__filename, many], { stdio: 'ignore' });
      let look = null;
      await wait(() => { try { look = look || new DatabaseSync(`${many}/.pylon/index.sqlite`, { readOnly: true }); return look.prepare('select count(*) n from files').get().n >= least; } catch (e) { if (look) look.close(); look = null; return false; } });
      const gone = new Promise((r) => kid.once('exit', r)); kid.kill('SIGKILL'); await gone; if (look) look.close();
    }
    // The rest, with how long nobody is answered; and a folder moved, a file renamed and one deleted meanwhile.
    f = new Files(many, {});
    let last = performance.now(), worst = 0;
    const beat = setInterval(() => { worst = Math.max(worst, performance.now() - last); last = performance.now(); }, 5);
    const before = f.count();
    write(many, 'c0/f 0.txt', 'changed kiwi'); // (it may have been read before, or not)
    fs.utimesSync(`${many}/c0/f 0.txt`, 1, 1);
    await wait(() => f.count() > before + 20);
    f.moveTo('c3', 'moved', 'Three'); f.moveTo('c4/f 4.txt', 'c4', 'lychee'); fs.rmSync(`${many}/c5/f 5.txt`);
    await f.ready; await f.scan();
    clearInterval(beat);
    ok(f.count() === N && whole(f), `Ended halfway and moved meanwhile, ${f.count()} of ${N} files are there, ${whole(f) ? 'whole' : 'not whole'}`);
    ok(found(f, 'plum3x') === 'moved/Three/f 3.txt', `In a folder moved meanwhile: ${found(f, 'plum3x').slice(0, 90)}`);
    ok(found(f, 'lychee') === 'c4/lychee.txt', `By its new name: ${found(f, 'lychee')}`);
    ok(!f.search('plum5x', 50).some((x) => x.name === 'f 5.txt') && found(f, 'kiwi') === 'c0/f 0.txt', 'One deleted is still found, or one changed isn’t');
    ok(f.parts('c1/long.txt').length > 300 && found(f, 'quince') === 'c1/long.txt', 'A long file isn’t there whole');
    ok(worst < 400, `Nobody was answered for ${Math.round(worst)} ms`); // (a busy Mac's own pauses are in it)
    // Deleted and renamed by others, a folder whose name is the beginning of another's.
    fs.rmSync(`${many}/c1`, { recursive: true }); fs.renameSync(`${many}/c2`, `${many}/c`); await f.scan();
    ok(!f.all().some((x) => /^c[12]\//.test(x.rel)) && f.list('').folders.find((x) => x.name === 'c').count === 100 && whole(f), 'A folder deleted or renamed outside Pylon isn’t followed');
    f.close();

    // What may hold a key: not read, under another name neither, nor while it's being put in its place.
    const keys = at('keys');
    write(keys, 'prod.env', 'A=mango'); write(keys, 'note.txt', 'mango\n-----BEGIN PRIVATE KEY-----\nmade-up'); write(keys, 'ok.txt', 'mango');
    f = new Files(keys, { think: async () => '{"files":[{"i":1,"name":"Plain.txt","folder":"New"}]}' }); await f.ready;
    ok(found(f, 'mango') === 'ok.txt', `What may hold a key is found: ${found(f, 'mango')}`);
    f.moveTo('prod.env', '', 'settings.txt'); fs.renameSync(`${keys}/settings.txt`, `${keys}/again.txt`); await f.scan();
    write(T, 'from/.env.txt', 'mango'); write(T, 'from/id_rsa', 'mango');
    f.add([`${T}/from/id_rsa`]);
    await wait(() => { f.scan(); return f.batches()[0].state !== 'working'; }); await f.scan();
    ok(found(f, 'mango') === 'ok.txt' && f.batches()[0].items[0].to && whole(f), `Under another name it’s read: ${found(f, 'mango')}`);
    f.close();
    // Nor one renamed before it's come to.
    const soon = at('soon');
    for (let i = 0; i < 300; i++) write(soon, `a/s ${i}.txt`, words(i));
    write(soon, 'z/prod.env', 'A=mango');
    f = new Files(soon, {}); f.moveTo('z/prod.env', 'z', 'settings.txt'); await f.ready; await f.scan();
    ok(!found(f, 'mango') && found(f, 'settings') === 'z/settings.txt' && f.count() === 301 && whole(f), `Renamed before it’s come to, what may hold a key is read: ${found(f, 'mango')}`);
    // One put in its place by others (an agent adding to Resources): read when it's told of, by Pylon too where only it can.
    write(soon, 'told.txt', 'papaya'); write(soon, 'told.png', 'x'); f.textOf = async () => [{ loc: '', text: 'guava' }];
    await f.index('told.txt', { by: 't1' }); await f.index('told.png', { by: 't1' });
    ok(found(f, 'papaya') === 'told.txt' && found(f, 'guava') === 'told.png' && n(f, "select count(*) n from files where by = 't1'") === 2 && whole(f), 'One told of without its text isn’t read');
    f.close();
    // And so through a project's Resources.
    const P = new Projects({ Files, data: at('data'), wsDir: () => path.join(T, 'ws'), changed: () => {} });
    fs.mkdirSync(path.join(T, 'ws')); write(T, 'from/Prices.txt', 'papaya 12');
    const p = P.add('w', 'Shop'), put = await P.put(p.id, [`${T}/from/Prices.txt`], 't1').catch((e) => e.message), R = P.store(p.id);
    ok(put === 1 && found(R, 'papaya') === 'Prices.txt' && R.count() === 1, `An agent can’t add to a project’s Resources: ${put}`);
    R.close();

    // Too much for the memory of a small server: known by its name only, whatever it says of its size; what fits is read.
    const big = at('big'), mem = os.totalmem, all = ROOM.room();
    os.totalmem = () => 1 << 30; // (85 MB for a file with what it unpacks to)
    const small = ROOM.room(); os.totalmem = mem;
    const pack = async (name, parts) => { const z = new JSZip(); for (const [k, v] of Object.entries(parts)) z.file(k, v); const b = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); fs.writeFileSync(path.join(big, name), b); return b; };
    const slide = { 'ppt/slides/slide1.xml': '<a:t>lemon</a:t>' }, zeros = Buffer.alloc(100e6);
    const lie = await pack('packed.pptx', { ...slide, 'ppt/slides/slide2.xml': zeros });
    for (let i = lie.indexOf('PK\x01\x02', 0, 'latin1'); i >= 0; i = lie.indexOf('PK\x01\x02', i + 4, 'latin1')) lie.writeUInt32LE(9, i + 24);
    fs.writeFileSync(`${big}/lying.pptx`, lie); fs.writeFileSync(`${big}/broken.pptx`, lie.subarray(0, lie.length - 30));
    // (The same with something before it, with the newer end record, and a spreadsheet that says a part is packed smaller than it is.)
    const ends = (b) => { const e = b.lastIndexOf('PK\x05\x06', undefined, 'latin1'), r = Buffer.alloc(76), x = Buffer.from(b.subarray(e)); r.write('PK\x06\x06', 0, 'latin1'); r.writeBigUInt64LE(44n, 4); r.writeBigUInt64LE(BigInt(b.readUInt16LE(e + 10)), 24); r.writeBigUInt64LE(BigInt(b.readUInt16LE(e + 10)), 32); r.writeBigUInt64LE(BigInt(b.readUInt32LE(e + 12)), 40); r.writeBigUInt64LE(BigInt(b.readUInt32LE(e + 16)), 48);
      r.write('PK\x06\x07', 56, 'latin1'); r.writeBigUInt64LE(BigInt(e), 64); r.writeUInt32LE(1, 72); x.fill(255, 8, 20); return Buffer.concat([b.subarray(0, e), r, x]); };
    const noise = require('crypto').randomBytes(4e5), good = await pack('good.pptx', { ...slide, 'x.bin': noise });
    fs.writeFileSync(`${big}/before.pptx`, Buffer.concat([Buffer.alloc(64), lie])); fs.writeFileSync(`${big}/newer.pptx`, ends(lie));
    fs.writeFileSync(`${big}/good before.pptx`, Buffer.concat([Buffer.alloc(64), good])); fs.writeFileSync(`${big}/good newer.pptx`, ends(good));
    const less = await pack('less.xlsx', { 'xl/media/a.bin': zeros }); for (let i = 0; (i = less.indexOf('PK\x01\x02', i, 'latin1')) >= 0; i += 4) less.writeUInt32LE(1, i + 20);
    fs.writeFileSync(`${big}/less.xlsx`, less);
    // (And one whose list says its parts aren't packed.)
    const flat = await pack('flat.xlsx', { 'xl/media/a.bin': zeros }); for (let i = 0; (i = flat.indexOf('PK\x01\x02', i, 'latin1')) >= 0; i += 4) flat.writeUInt16LE(0, i + 10);
    fs.writeFileSync(`${big}/flat.xlsx`, flat);
    // (A list whose first column is called PK is no zip, and a very long one is read at its start.)
    fs.writeFileSync(`${big}/keys.csv`, `PK,name\n${'1,melon\n'.repeat(4e4)}`); fs.writeFileSync(`${big}/long.tsv`, `PK\tname\n${'1\tmelon\n'.repeat(5e5)}`);
    await pack('photos.pptx', { ...slide, 'ppt/media/a.jpg': zeros }); await pack('zeros.xlsx', { 'xl/media/a.bin': zeros });
    const fits = {}; for (const x of fs.readdirSync(big)) fits[x] = await ROOM.fits(`${big}/${x}`, path.extname(x).slice(1), small);
    ok(Object.keys(fits).filter((x) => fits[x]).sort().join() === 'good before.pptx,good newer.pptx,good.pptx,keys.csv,long.tsv,photos.pptx', `What fits in a small server’s memory: ${JSON.stringify(fits)}`);
    ok(small.heap === (1 << 28) && all.heap <= 2 ** 31, `The memory for reading: ${small.heap}, ${all.heap}`);
    f = new Files(big, {}); await f.ready;
    ok(found(f, 'photos') === 'photos.pptx' && found(f, 'broken') === 'broken.pptx' && found(f, 'lemon').includes('photos.pptx') && !found(f, 'lemon').includes('broken') && ['good before', 'good newer'].every((x) => found(f, 'lemon').includes(x)) && ['keys.csv', 'long.tsv'].every((x) => f.read(x).includes('melon')) && whole(f), `Left unread, one isn’t found by its name: ${found(f, 'lemon')}`);
    f.close();

    // Thousands added: in their place, and undone.
    const add = at('add');
    for (let i = 0; i < 450; i++) write(T, `in/x/d${i % 9}/n ${i}.txt`, `fig${i}`);
    f = new Files(add, {}); await f.ready; fs.mkdirSync(`${add}/Keep`); f.pin('Keep', true);
    let b = f.add([`${T}/in/x`], { into: 'Keep' });
    ok(b.items.length === 450 && await wait(() => f.batches()[0].state === 'done'), 'Many added at once aren’t done');
    await f.scan();
    ok(f.count() === 450 && found(f, 'fig7').includes('Keep/n 7.txt') && !fs.existsSync(`${T}/in/x`) && f.batches()[0].items.every((it) => it.to), `Many added at once: ${f.count()} there`);
    ok(f.undo(b.id).back === 450 && fs.readdirSync(`${T}/in/x`).length === 9 && !f.count(), 'Many added at once don’t go back');
    b = f.add([`${T}/in/x`], { into: 'Keep' }); f.undo(b.id); await wait(() => !f.working);
    const left = fs.readdirSync(`${T}/in/x`, { recursive: true }).filter((x) => x.endsWith('.txt')).length;
    ok(left === 450 && !fs.readdirSync(`${add}/Keep`).length, `Undone while they’re moved in, ${left} of 450 are back`);
    f.close();
    await new Promise((r) => setTimeout(r, 300));
  } finally { fs.rmSync(T, { recursive: true, force: true, maxRetries: 5 }); }
  if (problems.length) { console.log(problems.join('\n')); process.exit(1); }
  process.exit(0);
})().catch((e) => { console.log(e); process.exit(1); });
