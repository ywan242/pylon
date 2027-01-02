'use strict';
// npm run check: an agent can't make Pylon read, write or remove a closed file by swapping one in its own folder while Pylon uses it,
// nor hold Pylon up with a pipe (src/guard.js, src/held.js). And what Pylon does with files works as Node's own.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

process.exitCode = 1; // (until it's through)
const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
const code = (fn) => { try { fn(); return ''; } catch (e) { return e.code || e.message; } }, codeOf = (p) => p.then(() => '', (e) => e.code || e.message);
const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-guard-'))), SHUT = `${T}/shut`, D = `${T}/mine`;
const raw = { read: fs.readFileSync, list: fs.readdirSync, rm: fs.rmSync, rename: fs.renameSync, write: fs.writeFileSync, mode: fs.statSync };
const KEPT = { 'x/f': 'CLOSED', 'x/g/h': 'CLOSED' }, state = () => JSON.stringify([raw.list(`${SHUT}/x`), raw.list(`${SHUT}/x/g`), Object.keys(KEPT).map((f) => raw.read(`${SHUT}/${f}`, 'utf8')), raw.mode(`${SHUT}/x/f`).mode]);
// Swapping t for a link to l and back, for as long as it runs.
const SWAP = "const fs=require('fs'),[t,l]=process.argv.slice(1),w=()=>{for(let i=Math.random()*1500;i>0;i--);},d=(f)=>{try{f()}catch(e){}};fs.symlinkSync(l,t+'.x');process.stdout.write('on');for(;;){d(()=>fs.renameSync(t,t+'.h'));d(()=>fs.renameSync(t+'.x',t));w();d(()=>fs.renameSync(t,t+'.x'));d(()=>fs.renameSync(t+'.h',t));w();}";
async function race(t, l, fns, ms) {
  const A = spawn(process.execPath, ['-e', SWAP, t, l], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  const over = new Promise((r) => { A.on('exit', r); });
  await Promise.race([over, new Promise((r) => { A.stdout.once('data', r); })]);
  // (On a busy Mac the one that swaps hardly gets a turn: on until both ways came often enough.)
  let n = 0, good = 0; const raced = () => good > 20 && n - good > 20;
  try { for (const end = Date.now() + ms; Date.now() < end || (!raced() && Date.now() < end + 9 * ms); n++) try { if (String(await fns[n % fns.length]()).includes('CLOSED')) { problems.push(`a closed file was read: ${fns[n % fns.length]}`); break; } good++; } catch (e) { /* refused, or just gone */ } } finally {
    A.kill('SIGKILL'); await over;
    // As it was: the real one back in its place.
    if (fs.lstatSync(`${t}.h`, { throwIfNoEntry: false })) { raw.rm(t, { recursive: true, force: true }); raw.rename(`${t}.h`, t); }
    raw.rm(`${t}.x`, { force: true });
  }
  ok(raced(), `the race was none: ${good} of ${n}`);
}
// In Electron too, whose fs isn't quite Node's: at the same time.
let inElectron = null;
if (!process.versions.electron) try {
  const E = spawn(require('electron'), [__filename], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  inElectron = new Promise((r) => { let said = ''; E.stderr.on('data', (b) => { said += b; }); E.on('error', (e) => r([1, e.message])); E.on('close', (c) => r([c, said])); });
} catch (e) { /* not installed here */ }
(async () => {
  try {
    for (const f of Object.keys(KEPT)) { fs.mkdirSync(path.dirname(`${SHUT}/${f}`), { recursive: true }); fs.writeFileSync(`${SHUT}/${f}`, KEPT[f]); }
    fs.mkdirSync(`${D}/x/g`, { recursive: true }); fs.mkdirSync(`${T}/open`);
    const G = require('../src/guard'); G.setZones(() => [{ dir: SHUT }]); G.install(fs);
    const P = fs.promises, f = `${D}/x/f`, was = state(), stream = async (p) => { let s = ''; for await (const b of fs.createReadStream(p)) s += b; return s; }, cb = (n, ...a) => new Promise((y, no) => { fs[n](...a, (e, r) => (e ? no(e) : y(r))); });

    // As Node's own.
    fs.writeFileSync(f, 'a'); fs.appendFileSync(f, 'b'); await P.appendFile(f, 'c'); await cb('appendFile', f, 'd');
    ok(fs.readFileSync(f, 'utf8') === 'abcd' && await P.readFile(f, 'utf8') === 'abcd' && await cb('readFile', f, 'utf8') === 'abcd' && await stream(f) === 'abcd' && String(fs.readFileSync(f)) === 'abcd', 'reading and adding');
    fs.writeFileSync(f, 'zz'); ok(fs.readFileSync(f, 'utf8') === 'zz', 'a shorter one'); await P.writeFile(f, 'y'); await cb('writeFile', `${f}2`, 'y', { mode: 0o600 });
    ok(fs.readFileSync(f, 'utf8') === 'y' && (fs.statSync(`${f}2`).mode & 0o777) === 0o600, 'its mode');
    ok(code(() => fs.writeFileSync(f, '', { flag: 'wx' })) === 'EEXIST' && code(() => fs.readFileSync(`${D}/none/f`)) === 'ENOENT' && code(() => fs.readFileSync(D)) === 'EISDIR' && await codeOf(P.readFile(D)) === 'EISDIR' && await codeOf(cb('readFile', D)) === 'EISDIR' && await codeOf(P.readFile(`${D}/none`)) === 'ENOENT' && await codeOf(stream(`${D}/none`)) === 'ENOENT', 'its errors');
    try { fs.renameSync(`${D}/none`, `${D}/b`); } catch (e) { ok(e.path === `${D}/none` && e.dest === `${D}/b` && e.message.includes(`${D}/none`) && !/\/\.vol|\/proc\/self/.test(e.message + e.stack), `an error names another path: ${e.message}`); }
    { const h = await P.open(f, 'r+'); await h.write('Q'); await h.close(); const w = fs.createWriteStream(`${f}3`); w.end('W'); await new Promise((r) => { w.on('close', r); }); ok(fs.readFileSync(f, 'utf8') === 'Q' && fs.readFileSync(`${f}3`, 'utf8') === 'W', 'opened to write'); }
    fs.writeFileSync(`${f}3`, 'longer than it', { mode: 0o755 }); fs.copyFileSync(f, `${f}3`); await P.copyFile(f, `${f}4`, fs.constants.COPYFILE_FICLONE); fs.copyFileSync(f, f); fs.chmodSync(f, 0o444); fs.copyFileSync(f, `${f}5`);
    ok(fs.readFileSync(`${f}3`, 'utf8') === 'Q' && fs.readFileSync(`${f}4`, 'utf8') === 'Q' && (fs.statSync(`${f}5`).mode & 0o777) === 0o444 && fs.readFileSync(f, 'utf8') === 'Q' && code(() => fs.copyFileSync(f, `${f}4`, fs.constants.COPYFILE_EXCL)) === 'EEXIST' && code(() => fs.copyFileSync(D, f)) === 'EISDIR', 'copies');
    fs.chmodSync(f, 0o000); fs.chmodSync(f, 0o644); fs.utimesSync(f, 5, 5); ok(fs.statSync(f).mtimeMs === 5000, 'its times');
    ok(fs.mkdirSync(`${D}/p/q/r`, { recursive: true }) === `${D}/p` && fs.mkdirSync(`${D}/p/q`, { recursive: true }) === undefined && code(() => fs.mkdirSync(`${D}/p`)) === 'EEXIST' && code(() => fs.mkdirSync(f, { recursive: true })) === 'EEXIST' && code(() => fs.mkdirSync(`${D}/n/m`)) === 'ENOENT', 'folders');
    { const a = fs.mkdtempSync(`${D}/p/t-`), b = fs.mkdtempSync(`${D}/p/`); ok(a.startsWith(`${D}/p/t-`) && path.dirname(b) === `${D}/p` && fs.existsSync(a) && fs.existsSync(b), 'a folder of its own'); }
    ok(fs.readdirSync(`${D}/x`, { withFileTypes: true }).every((e) => e.parentPath === `${D}/x`) && (await P.readdir(`${D}/x`)).includes('f') && (await cb('readdir', `${D}/x`)).includes('f') && code(() => fs.readdirSync(f)) === 'ENOTDIR', 'lists');
    fs.symlinkSync('../x/f', `${D}/p/l`); fs.cpSync(`${D}/p`, `${D}/c`, { recursive: true, verbatimSymlinks: true }); ok(fs.readlinkSync(`${D}/c/l`) === '../x/f' && fs.existsSync(`${D}/c/q/r`) && code(() => fs.cpSync(D, `${D}/c/in`, { recursive: true })) === 'ERR_FS_CP_EINVAL', 'a folder copied');
    // An app in a folder, as Electron lies in a project's node_modules: a file like any other. (Electron's fs takes a real archive for a folder.)
    { const head = '{"files":{"a":{"size":1,"offset":"0"}}}', n = head.length, pad = (4 - (n % 4)) % 4, b = Buffer.alloc(16); [4, n + pad + 8, n + pad + 4, n].forEach((x, i) => b.writeUInt32LE(x, i * 4));
      const app = Buffer.concat([b, Buffer.from(head), Buffer.alloc(pad), Buffer.from('A')]), at = `${D}/app/in/app.asar`; fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, app);
      fs.cpSync(`${D}/app`, `${D}/app2`, { recursive: true }); fs.copyFileSync(at, `${D}/app2/b.asar`); await P.copyFile(at, `${D}/app2/c.asar`); fs.renameSync(`${D}/app2/c.asar`, `${D}/app2/d.asar`);
      for (const x of ['in/app.asar', 'b.asar', 'd.asar']) ok(app.equals(fs.readFileSync(`${D}/app2/${x}`)) && app.equals(await P.readFile(`${D}/app2/${x}`)), `an app in a folder, copied: ${x}`);
      fs.rmSync(`${D}/app`, { recursive: true }); await P.rm(`${D}/app2`, { recursive: true }); ok(!fs.existsSync(`${D}/app`) && !fs.existsSync(`${D}/app2`), 'an app in a folder, removed'); }
    fs.renameSync(`${D}/c`, `${D}/c2`); fs.rmSync(`${D}/c2`, { recursive: true }); await P.rm(`${D}/p`, { recursive: true }); fs.rmSync(`${D}/p`, { force: true }); fs.rmSync(`${D}/no/p`, { force: true }); await P.rm(`${D}/no/p`, { force: true });
    ok(!fs.existsSync(`${D}/c2`) && !fs.existsSync(`${D}/p`) && fs.existsSync(f) && code(() => fs.rmSync(`${D}/p`)) === 'ENOENT', 'removing');
    // The user's own links: to a file, a folder, one that isn't there yet.
    fs.symlinkSync(`${T}/open`, `${D}/o`); fs.symlinkSync(`${T}/open/new`, `${D}/new`); fs.writeFileSync(`${D}/o/a`, '1'); fs.writeFileSync(`${D}/new`, '2'); fs.writeFileSync(`${D}/new`, '3');
    ok(fs.readFileSync(`${T}/open/a`, 'utf8') === '1' && fs.readFileSync(`${T}/open/new`, 'utf8') === '3' && fs.lstatSync(`${D}/new`).isSymbolicLink() && fs.readdirSync(`${D}/o`).join() === 'a,new', 'the user’s own links');
    ok(code(() => fs.openSync(`${D}/new`, fs.constants.O_NOFOLLOW)) === 'ELOOP', 'a link where none may be');
    fs.unlinkSync(`${D}/new`); ok(fs.existsSync(`${T}/open/new`), 'a link’s file was removed with it');

    // Links into a closed place, also to what isn't there.
    fs.symlinkSync(`${SHUT}/x`, `${D}/s`); fs.symlinkSync(`${SHUT}/x/f`, `${D}/sf`); fs.symlinkSync(`${SHUT}/x/made`, `${D}/sn`); fs.mkdirSync(`${D}/x.asar`); fs.symlinkSync(`${SHUT}/x/f`, `${D}/x.asar.md`);
    for (const [what, fn] of Object.entries({ read: () => fs.readFileSync(`${D}/sf`), asar: () => fs.readFileSync(`${D}/x.asar.md`), list: () => fs.readdirSync(`${D}/s`), write: () => fs.writeFileSync(`${D}/sf`, 'x'), make: () => fs.writeFileSync(`${D}/sn`, 'x'), add: () => fs.appendFileSync(`${D}/sn`, 'x'), copyOut: () => fs.copyFileSync(`${D}/sf`, `${D}/y`), copyIn: () => fs.copyFileSync(f, `${D}/sn`), folder: () => fs.mkdirSync(`${D}/s/a/b`, { recursive: true }), folder1: () => fs.mkdirSync(`${D}/s/a`), temp: () => fs.mkdtempSync(`${D}/s/`), remove: () => fs.rmSync(`${D}/s/f`), unlink: () => fs.unlinkSync(`${D}/s/f`), rmdir: () => fs.rmdirSync(`${D}/s/g`), rename: () => fs.renameSync(`${D}/s/f`, `${D}/y`), renameIn: () => fs.renameSync(f, `${D}/s/y`), mode: () => fs.chmodSync(`${D}/sf`, 0o777), times: () => fs.utimesSync(`${D}/sf`, 1, 1), cut: () => fs.truncateSync(`${D}/sf`), link: () => fs.symlinkSync('a', `${D}/s/l`) })) ok(code(fn) === 'EACCES', `a link: ${what}: ${code(fn) || 'done'}`);
    for (const fn of [() => P.readFile(`${D}/sf`), () => P.writeFile(`${D}/sn`, 'x'), () => P.open(`${D}/sf`), () => P.readdir(`${D}/s`), () => P.copyFile(`${D}/sf`, `${D}/y`), () => P.rm(`${D}/s/f`), () => P.rename(`${D}/s/f`, `${D}/y`), () => P.chmod(`${D}/sf`, 0o777), () => stream(`${D}/sf`), () => cb('readFile', `${D}/sf`), () => cb('open', `${D}/sf`, 'r')]) { const c = await codeOf(fn()); ok(c === 'EACCES', `a link: ${fn}: ${c || 'done'}`); }
    ok(fs.readFileSync(`${SHUT}/x/f`, 'utf8') === 'CLOSED', 'one named as being there isn’t read'); ok(state() === was, 'something closed was changed through a link');

    // A pipe: refused at once.
    execFileSync('mkfifo', [`${D}/pipe`]);
    for (const fn of [() => fs.readFileSync(`${D}/pipe`), () => fs.writeFileSync(`${D}/pipe`, 'x'), () => fs.appendFileSync(`${D}/pipe`, 'x'), () => fs.openSync(`${D}/pipe`, 'r+'), () => fs.copyFileSync(`${D}/pipe`, `${D}/y`), () => fs.copyFileSync(f, `${D}/pipe`), () => require('../src/keep').readText(`${D}/pipe`)]) { const at = Date.now(), c = code(fn); ok(c === 'EINVAL' && Date.now() - at < 1000, `a pipe: ${fn}: ${c}, ${Date.now() - at} ms`); }
    for (const fn of [() => P.readFile(`${D}/pipe`), () => stream(`${D}/pipe`), () => cb('readFile', `${D}/pipe`)]) { const c = await codeOf(fn()); ok(c === 'EINVAL', `a pipe: ${fn}: ${c}`); }

    // Swapped while it's used: the file, then its folder.
    const MS = Number(process.env.RACE_MS) || 700, reads = [() => fs.readFileSync(f, 'utf8'), () => P.readFile(f, 'utf8'), () => cb('readFile', f, 'utf8'), () => stream(f), () => { fs.copyFileSync(f, `${T}/open/c`); return raw.read(`${T}/open/c`, 'utf8'); }, async () => { await P.copyFile(f, `${T}/open/c`); return raw.read(`${T}/open/c`, 'utf8'); }];
    const writes = [() => fs.writeFileSync(f, 'mine'), () => fs.appendFileSync(f, 'm'), () => P.writeFile(f, 'mine'), () => fs.copyFileSync(`${T}/open/a`, f), () => P.copyFile(`${T}/open/a`, f), () => fs.chmodSync(f, 0o640), () => require('../src/keep').write(f, 'mine')];
    const inIt = [() => fs.mkdirSync(`${D}/x/n/m`, { recursive: true }), () => fs.rmSync(`${D}/x/n`, { recursive: true, force: true }), () => fs.writeFileSync(`${D}/x/new`, 'n'), () => fs.renameSync(`${D}/x/new`, `${D}/x/new2`), () => fs.unlinkSync(`${D}/x/new2`), () => { fs.rmSync(`${D}/x/g`, { recursive: true }); fs.mkdirSync(`${D}/x/g`); }, () => fs.rmdirSync(fs.mkdtempSync(`${D}/x/t`)), () => (fs.readdirSync(`${D}/x/g`).includes('h') ? 'CLOSED' : '')];
    fs.writeFileSync(f, 'mine'); await race(f, `${SHUT}/x/f`, reads, MS); await race(f, `${SHUT}/x/f`, writes, MS); raw.write(f, 'mine');
    await race(`${D}/x`, `${SHUT}/x`, reads, MS); await race(`${D}/x`, `${SHUT}/x`, writes.concat(inIt), MS);
    ok(state() === was, `something closed was changed in a race: ${state()}`);
  } catch (e) { problems.push(e.stack || String(e)); } finally { raw.rm(T, { recursive: true, force: true }); }
  if (inElectron) { const [c, said] = await inElectron; ok(c === 0, `in Electron: ${said.trim() || c}`); }
  if (problems.length) { console.error(`check-guard:\n  ${problems.slice(0, 20).join('\n  ')}`); process.exit(1); }
  process.exitCode = 0;
  console.log('guard: nothing closed by a swap, no waiting for a pipe.');
})();
