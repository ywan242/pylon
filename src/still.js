'use strict';
// Notices when all of Pylon stands still, and gets it going again. A page with 3D closed while the graphics
// process is held up stops Pylon's main process until that lets go (gpu.js, close): on 27 Dec 2026 that was
// 17 hours, with every agent, the phone and the laptop waiting. Nothing inside Pylon can see to it then, so
// this runs beside it: Pylon says it's alive every few seconds, and when that stops, first the graphics
// process ends (what was open in 3D is lost, Chromium starts a new one), then, still nothing, Pylon starts again.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const LINUX = process.platform === 'linux';
const HOLDER = path.join(__dirname, 'holder.js');
// (On a server an agent may have begun under the version before, whose holder is in another folder: as server/pylon-root has it.)
const held = (command) => (LINUX ? /\/src\/holder\.js /.test(command) : command.includes(HOLDER));
const num = (k, d) => Number(process.env[k]) || d; // (shorter, in a test)
const BEAT = num('PYLON_STILL_BEAT', 5000), STILL = num('PYLON_STILL_STILL', 90000), AGAIN = num('PYLON_STILL_AGAIN', 45000);

/* ---------- In Pylon ---------- */
// o: { dir (Pylon's data), args (what it was started with), gpu() → the graphics process, trace, told(text) }
function start(o) {
  const file = path.join(o.dir, 'stood-still.json');
  const say = (x) => {
    o.trace('still', `Pylon stood still from ${new Date(x.from).toISOString().slice(5, 19).replace('T', ' ')} for ${Math.round((x.at - x.from) / 1000)} s; ${x.did}`);
    const l = String(x.sample || '').split('\n');
    for (let i = 0; i < l.length && i < 60; i += 12) o.trace('still', `where it stood:\n${l.slice(i, i + 12).join('\n')}`);
  };
  try {
    const x = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.unlinkSync(file);
    say(x); o.told(`Pylon stopped answering at ${new Date(x.from).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} and was started again.`);
  } catch (e) { /* it didn't */ }
  let kid = null, off = false, made = 0;
  const go = () => {
    if (off || made++ > 5) return; // (one that can't run isn't started for ever)
    const env = Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' });
    kid = spawn(process.execPath, [__filename, String(process.pid), file, JSON.stringify([process.execPath].concat(o.args))], { env, detached: true, stdio: ['pipe', 'pipe', 'ignore'] });
    kid.stdin.on('error', () => {}); kid.on('error', () => {});
    let got = '';
    kid.stdout.on('data', (d) => { got += d; const l = got.split('\n'); got = l.pop(); for (const x of l) try { say(JSON.parse(x)); } catch (e) { /* not whole */ } });
    kid.on('exit', () => { if (!off) setTimeout(go, 5000); });
    kid.unref();
  };
  go();
  setInterval(() => { try { if (kid && kid.stdin.writable) kid.stdin.write(`${o.gpu() || 0}\n`); } catch (e) { /* it ended */ } }, BEAT);
  // Quitting may take its time (saving, a call that ends): not watched any more.
  return { stop() { off = true; try { kid.stdin.end('bye\n'); } catch (e) { /* ended */ } } };
}

/* ---------- Beside it ---------- */
function watch(pid, file, args) {
  let last = Date.now(), tick = last, gpu = 0, busy = false, gone = false;
  let at = 0, from = 0, sample = ''; // when its graphics process was ended, since when it stood still, and where
  const run = (cmd, a) => new Promise((r) => execFile(cmd, a, { timeout: 60000, maxBuffer: 5e7 }, (e, out) => r(String(out || ''))));
  const isIt = async (p, what) => (await run('/bin/ps', ['-ww', '-o', 'command=', '-p', String(p)])).includes(what); // (a number may be another program's by now)
  // Is Pylon there still, and not another program with its number? A Mac goes by its command. On a server that's written by
  // another way (/opt/pylon/current/…, a link) than Pylon knows itself by, and the next version's is the same: there it goes by
  // when it began, which Linux counts in 1/100 s since the machine's start. (Z, X: it has ended, only not been cleared away.)
  const began = () => { try { const l = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' '); return /[ZX]/.test(l[0]) ? '' : l[19]; } catch (e) { return ''; } };
  const first = LINUX ? began() : '';
  const there = async () => (LINUX ? !!first && began() === first : isIt(pid, args[0]));
  const moving = () => { // it answers again
    if (!at || busy || last <= at) return;
    process.stdout.write(`${JSON.stringify({ from, at: last, did: 'it went on once its graphics process was ended', sample })}\n`);
    at = 0;
  };
  const left = () => { gone = true; if (!busy) process.exit(0); }; // Pylon has gone, however it went (busy: once that's done)
  process.stdin.on('data', (d) => {
    const s = String(d).trim();
    if (s.endsWith('bye')) { left(); return; }
    gpu = Number(s.split('\n').pop()) || gpu; last = Date.now(); moving();
  });
  process.stdin.on('end', left); process.stdin.on('error', left); process.stdout.on('error', () => {});

  async function free() { // first: the graphics process
    const was = last, s = await run('/usr/bin/sample', [String(pid), '1', '-mayDie']);
    const main = (s.split('Call graph:')[1] || '').split(/\n {4}(?=\d+ Thread_)/)[1] || s;
    sample = main.split('\n').map((l) => l.replace(/^[\s+!:|]+/, '').replace(/ +\[0x.*$/, '').slice(0, 160)).filter((l) => l && !/in Electron/.test(l)).slice(-40).join('\n'); // (Electron's own names there are wrong; macOS's tell)
    if (gone || last !== was) return; // it went on by itself meanwhile
    // A menu or a question of the Mac's held open (its Keychain's too): that's for someone to answer.
    if (/NSMenu|MenuTracking|runModal|NSAlert|SecItem|SecKeychain/.test(main)) { last = Date.now(); return; }
    from = was; at = Date.now();
    if (gpu && await isIt(gpu, '--type=gpu-process') && !gone) try { process.kill(gpu, 'SIGKILL'); } catch (e) { /* gone */ }
  }
  // All it started, and what those started: held still first, so none starts another meanwhile. Not its agents, each under
  // a holder (holder.js): those go on, and the Pylon that opens again takes them up.
  async function under() {
    const all = new Set();
    for (let i = 0, more = true; more && i < 10; i++) {
      more = false;
      const l = (await run('/bin/ps', ['-axwwo', 'pid=,ppid=,command='])).split('\n').filter((x) => !held(x)).map((x) => x.trim().split(/\s+/, 2).map(Number));
      for (let found = true; found;) {
        found = false;
        for (const [p, up] of l) if (p > 1 && p !== process.pid && up !== process.pid && !all.has(p) && (up === pid || all.has(up))) { all.add(p); found = more = true; try { process.kill(p, 'SIGSTOP'); } catch (e) { /* gone */ } }
      }
    }
    return [...all];
  }
  async function again() { // then: all of it
    if (last > at) return;
    if (gone || !await there()) process.exit(0);
    const kids = await under();
    if (gone || last > at) { for (const p of kids) try { process.kill(p, 'SIGCONT'); } catch (e) { /* gone */ } return; } // it went on after all
    fs.writeFileSync(file, JSON.stringify({ from, at: Date.now(), did: 'ending its graphics process didn’t help, so it was started again', sample }));
    for (const p of [pid].concat(kids)) try { process.kill(p, 'SIGKILL'); } catch (e) { /* gone */ }
    // Only once it's really gone: the new one would find the old one's lock, and quit.
    do await new Promise((r) => setTimeout(r, 1000)); while (await there());
    const env = Object.assign({}, process.env);
    delete env.ELECTRON_RUN_AS_NODE;
    if (!env.PYLON_TEST_COPY && !env.PYLON_SERVER) spawn(args[0], args.slice(1), { env, detached: true, stdio: 'ignore' }).unref(); // (a test copy only ends: who started it wouldn't know the new one; on a server its service starts it)
    setTimeout(() => process.exit(0), 1000);
    await new Promise(() => {});
  }
  setInterval(async () => {
    const now = Date.now(), gap = now - tick;
    tick = now;
    if (busy) return;
    if (gap > BEAT * 3) { last = Math.max(last, now); return; } // the Mac slept: Pylon gets its time anew
    if (now - (at || last) < (at ? AGAIN : STILL)) return;
    busy = true;
    try { await (at ? again() : free()); } catch (e) { /* the next round */ } finally { busy = false; if (gone) process.exit(0); moving(); }
  }, BEAT);
}

if (require.main === module) watch(Number(process.argv[2]), process.argv[3], JSON.parse(process.argv[4]));
module.exports = { start };
