'use strict';
// A server's Pylon never stands still for good: no error box waits for an Ok nobody gives (src/unseen.js), watching can't
// run out (src/watch-linux.js), and the one beside it starts it again (src/still.js). Linux only: a Mac has its own ways.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const SRC = path.join(__dirname, '../src'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (process.argv[2] === 'pylon') { pylon(process.argv[3]); return; }
if (process.platform !== 'linux') { console.log('A server’s Pylon that stays up: not tried here, only on Linux.'); return; }

process.env.PYLON_WATCH_AGAIN = '300';
const problems = [], ok = (x, what) => { if (!x) problems.push(what); };
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'stays-')), at = (...p) => path.join(root, ...p);
const until = async (fn, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(20)) if (fn()) return true; return !!fn(); };
const put = (p, text = 'x') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

// What unseen.js makes of Electron's error box, with an Electron made up.
function box() {
  const js = `const M=require('module'),l=M._load,dialog={showErrorBox(){console.log('A BOX')}};M._load=function(w,...a){return w==='electron'?{dialog,app:{},BaseWindow:{prototype:{}},BrowserWindow:{prototype:{}}}:l.call(this,w,...a)};require(${JSON.stringify(path.join(SRC, 'unseen'))});dialog.showErrorBox('Title','words')`;
  const env = (o) => Object.assign({}, process.env, { PYLON_TEST_COPY: '', PYLON_DATA_DIR: '', PYLON_SERVER: '' }, o), run = (o) => execFileSync(process.execPath, ['-e', `${js};`], { env: env(o), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (/[\\/]\.Builders[\\/]/.test(__dirname)) return; // (there it's a test copy, with a line of its own)
  ok(run({ PYLON_SERVER: '/opt/pylon' }) === '', 'an error puts up a box on a server'); ok(/A BOX/.test(run({})), 'an error puts up no box anywhere');
}

async function watching() {
  const real = fs.watch, W = require('../src/watch-linux'), said = [], err = console.error; let room = Infinity, open = 0;
  fs.watch = (p, fn) => { if (open >= room) throw Object.assign(new Error('ENOSPC: no room'), { code: 'ENOSPC' }); open++; const w = real(p, fn), c = w.close.bind(w); let shut = false; w.close = () => { if (!shut) { shut = true; open--; } c(); }; return w; };
  console.error = (...a) => said.push(a.join(' '));
  try {
    const d = at('one'); for (const n of ['a/b/c/f', 'a/node_modules/x/f', '.git/objects/aa/f', 'top']) put(path.join(d, n));
    let heard = []; const has = (n) => until(() => heard.includes(n));
    const w = W.watch(d, { recursive: true }, (ev, n) => heard.push(n)); ok(open === 4, `${open} folders are watched of 4`);
    put(path.join(d, 'a/b/c/f'), 'y'); ok(await has('a/b/c/f'), 'a change deep in it isn’t heard');
    put(path.join(d, 'new/deep/er/f')); ok(await has('new/deep/er/f'), 'a file in new folders isn’t heard'); heard = []; put(path.join(d, 'new/deep/er/g')); ok(await has('new/deep/er/g'), 'new folders aren’t watched'); ok(open === 7, `new folders: ${open}`);
    fs.rmSync(path.join(d, 'new'), { recursive: true }); ok(await until(() => open === 4), `removed ones are still watched: ${open}`);
    for (let i = 0; i < 20; i++) { fs.rmSync(path.join(d, 'a/b'), { recursive: true }); put(path.join(d, 'a/b/c/f')); }
    await wait(200); heard = []; put(path.join(d, 'a/b/c/h')); ok(await has('a/b/c/h') && open === 4, `a folder made again isn’t watched (${open})`);
    fs.renameSync(path.join(d, 'a/b'), path.join(d, 'moved')); await until(() => heard.includes('moved/c/h')); heard = []; put(path.join(d, 'moved/c/i')); ok(await has('moved/c/i') && !heard.includes('a/b/c/i') && open === 4, `a folder moved: ${heard} (${open})`);
    put(path.join(d, 'moved/moved')); await has('moved/moved'); await wait(100); heard = []; fs.rmSync(path.join(d, 'moved/moved')); ok(await has('moved/moved'), 'a file with its folder’s name, removed, isn’t heard'); heard = []; put(path.join(d, 'moved/j')); ok(await has('moved/j'), 'a file with its folder’s name, removed, ends the watch');
    heard = []; put(path.join(d, 'a/node_modules/y/f')); await wait(150); ok(!heard.length, `node_modules is heard: ${heard}`);
    fs.symlinkSync('/usr', path.join(d, 'usr')); await wait(100); ok(open === 4, 'a link is followed');
    put(path.join(d, 'same/same/f')); await has('same/same/f'); heard = []; fs.rmSync(path.join(d, 'same/same'), { recursive: true }); ok(await has('same/same') && await until(() => open === 5), `a folder with its folder’s name, removed: ${heard} (${open})`);
    fs.rmSync(path.join(d, 'same'), { recursive: true }); ok(await until(() => open === 4), `and then that: ${open}`);
    w.close(); ok(open === 0, `closed, ${open} are still watched`);
    // The watched folder itself: gone for a while, and back.
    const g = at('gone'); put(path.join(g, 'in/f')); heard = []; let back = 0; const z = W.watch(g, { recursive: true }, (ev, n) => heard.push(n)); z.on('whole', () => back++);
    fs.renameSync(g, at('away')); ok(await until(() => open === 0 && z.part), `the folder itself is gone: ${open} watched`); await wait(700); ok(!back && z.part, 'gone, it counts as watched');
    put(path.join(g, 'in/h')); ok(await has('in/h') && back === 1 && !z.part, `back, it isn’t heard: ${heard} (${back})`); heard = []; put(path.join(g, 'in/i')); ok(await has('in/i') && open === 2, `back, it isn’t watched (${open})`);
    fs.rmSync(g, { recursive: true }); await until(() => z.part); z.close(); await wait(400); ok(open === 0, `closed while it’s gone: ${open}`);
    put(path.join(g, 'in/f')); put(at('other/in/f')); const q = W.watch(g, { recursive: true }, () => q.close()); fs.renameSync(g, at('away2')); fs.renameSync(at('other'), g);
    ok(await until(() => q.closed) && open === 0 && !q.t, 'closed by the one who listens as another folder takes its place, it’s tried again for good');
    // Only what's wanted; a folder that isn't there; one alone.
    const v = W.watch(d, { recursive: true, want: (f) => !f.includes('/') }, () => {}); ok(open === 3, `wanted: ${open}`); v.close();
    let no = ''; try { W.watch(at('none'), { recursive: true }, () => {}); } catch (e) { no = e.code; } ok(no === 'ENOENT', 'a folder that isn’t there is watched');
    heard = []; const u = W.watch(d, {}, (ev, n) => heard.push(n)); put(path.join(d, 'a/z')); put(path.join(d, 'z')); ok(await has('z') && !heard.includes('a/z') && open === 1, 'one folder alone'); u.close();

    // No room: nothing thrown, at the start and later; said once; what's watched goes on; all of it again once there is.
    const e = at('two'); for (let i = 0; i < 30; i++) put(path.join(e, `d${i}/f`)); room = 10; said.length = 0; heard = [];
    const x = W.watch(e, { recursive: true }, (ev, n) => heard.push(n)); let whole = 0; x.on('whole', () => whole++); ok(open === 10 && x.part, `no room: ${open} watched`);
    for (let i = 30; i < 60; i++) put(path.join(e, `d${i}/f`)); ok(await has('d59'), 'with no room what’s watched isn’t heard'); await wait(400);
    ok(said.length === 1 && /max_user_watches/.test(said[0]), `it’s said ${said.length} times: ${said[0]}`); ok(!whole && x.part, 'it says all is watched');
    const EW = require('../src/edit-watch'), W2 = new EW.Watched(e); ok(W2.since(Date.now() + 5000) === null && !W2.quiet('d1', Date.now() + 5000), 'what’s watched in part counts as whole'); W2.close();
    room = Infinity; ok(await until(() => whole === 1 && !x.part), 'there’s room again, and it isn’t taken'); heard = []; put(path.join(e, 'd59/g')); ok(await has('d59/g') && open === 61, `after it: ${open}`); x.close();
    room = 0; const y = W.watch(e, {}, () => {}); ok(y.part, 'no room at all throws'); y.close();
  } finally { fs.watch = real; console.error = err; }
}

// A process that stands still, begun by a link as on a server, with an agent under a holder of the version before.
function pylon(dir) {
  const go = (...a) => spawn(process.execPath, a, { detached: true, stdio: 'ignore' }).pid;
  const pids = { pylon: process.pid, holder: go(path.join(dir, 'old/src/holder.js'), 'x'), own: go('-e', 'setInterval(()=>{},1e3)') };
  require(path.join(SRC, 'still')).start({ dir, args: [], gpu: () => 0, trace() {}, told() {} });
  setTimeout(() => { fs.writeFileSync(path.join(dir, 'pids'), JSON.stringify(pids)); for (;;); }, 700);
}
async function still() {
  const d = at('still'), live = (p) => { try { return !/^Z/.test(fs.readFileSync(`/proc/${p}/stat`, 'utf8').replace(/^.*\) /s, '')); } catch (e) { return false; } };
  put(path.join(d, 'old/src/holder.js'), 'setInterval(()=>{},1e3)'); fs.symlinkSync(path.dirname(process.execPath), path.join(d, 'current'));
  const env = Object.assign({}, process.env, { PYLON_SERVER: d, PYLON_STILL_BEAT: '150', PYLON_STILL_STILL: '900', PYLON_STILL_AGAIN: '600' });
  const p = spawn(path.join(d, 'current', path.basename(process.execPath)), [__filename, 'pylon', d], { env, stdio: 'ignore' });
  const ended = new Promise((r) => p.on('exit', (c, s) => r(s)));
  const how = await Promise.race([ended, wait(12000)]), pids = JSON.parse(fs.readFileSync(path.join(d, 'pids'), 'utf8'));
  ok(how === 'SIGKILL', 'one that stands still isn’t ended'); ok(fs.existsSync(path.join(d, 'stood-still.json')), 'it isn’t written down');
  ok(live(pids.holder), 'an agent at work is ended too'); ok(how !== 'SIGKILL' || await until(() => !live(pids.own)), 'what it started itself is left');
  for (const x of Object.values(pids)) try { process.kill(x, 'SIGKILL'); } catch (e) { /* ended */ }
}

(async () => {
  try { box(); await Promise.all([watching(), still()]); } catch (e) { problems.push(e.stack); }
  fs.rmSync(root, { recursive: true, force: true });
  if (problems.length) { console.error(`A server’s Pylon that stays up:\n  ${problems.join('\n  ')}`); process.exit(1); }
  console.log('A server’s Pylon that stays up: all right.'); process.exit(0);
})();
