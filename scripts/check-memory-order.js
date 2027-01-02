'use strict';
// npm run check: who is stopped first when a server's memory runs out (src/memory-order.js). What needs root (the groups and
// their limit) isn't tried here. On a Mac: that nothing of it acts, and that what a command begins with harms none.
const { spawnSync, spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ORDER = require('../src/memory-order'), LINUX = process.platform === 'linux';
const problems = [], ok = (x, what) => { if (!x) problems.push(what); };
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'memory-order-')), at = (n) => path.join(root, n);
const score = () => Number(fs.readFileSync('/proc/self/oom_score_adj', 'utf8')), SCORE = 'cat /proc/self/oom_score_adj';

// What a bash command begins with: silent, never in the way, whatever bash was told; and the person's own after it.
function begins() {
  const bash = (args, env) => { const r = spawnSync('/bin/bash', args, { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, SHLVL: '1', BASH_ENV: ORDER.START, ...env } }); return `${r.status}|${r.stdout}|${r.stderr}`; };
  for (const o of ['-e', '-u', '-C', '-eu', '-euC']) ok(bash([o, '-c', 'echo "$?"; exit 7']) === '7|0\n|', `bash ${o}: ${bash([o, '-c', 'echo "$?"; exit 7'])}`);
  ok(!/oom|echo 600/.test(bash(['-x', '-c', 'true'])), `bash -x: ${bash(['-x', '-c', 'true'])}`);
  fs.writeFileSync(at('own file'), 'MINE=yes; echo own >&2\n');
  const own = bash(['-c', 'echo "$MINE,$BASH_ENV,${PYLON_BASH_ENV-none}"'], { PYLON_BASH_ENV: '$HOME/own file' }); ok(own === `0|yes,${at('own file')},none\n|own\n`, `the person’s own: ${own}`);
  for (const f of [at('not there'), '$(exit 3)', '"', root]) { const r = bash(['-euc', 'echo on'], { PYLON_BASH_ENV: f }); ok(r.startsWith('0|on\n|'), `its own is ${f}: ${r}`); }
  if (LINUX) { ok(bash(['-c', SCORE]) === '0|600\n|', `a command’s number: ${bash(['-c', SCORE])}`); ok(bash(['-c', `sh -c '${SCORE}'`]) === '0|600\n|', 'what a command starts has another number'); }
}
async function starts() {
  // (Root writes anywhere: for it no file is closed.)
  const e = { A: '1', BASH_ENV: 'x' }, open = !LINUX || (() => { try { fs.accessSync(ORDER.START, fs.constants.W_OK); return true; } catch (x) { return false; } })(), got = ORDER.env(e);
  ok(open ? got === e : got.BASH_ENV === ORDER.START && got.PYLON_BASH_ENV === 'x' && got.SHLVL === '1' && got.A === '1', `its environment: ${JSON.stringify(got)}`); ok(ORDER.env(undefined) === undefined, 'no environment is given one');
  const odd = ['a b', '$(id)', "it's", '', '"', '-n', 'é\n'], c = ORDER.command(['/usr/bin/printf', ['<%s>', ...odd]]), r = spawnSync(c[0], c[1], { encoding: 'utf8' });
  ok(r.stdout === odd.map((x) => `<${x}>`).join('') && !r.stderr, `its arguments: ${r.stdout} ${r.stderr}`);
  const how = spawnSync(...ORDER.command(['/bin/sh', ['-c', 'exit 9']])); ok(how.status === 9, `its exit code: ${how.status}`);
  if (!LINUX) { ok(c[0] === '/usr/bin/printf' && ORDER.line('x') === 'x' && ORDER.program(() => 5) === 5, 'it acts on a Mac'); return; }
  const was = score(), said = [], out = (p) => new Promise((done) => { let s = ''; p.stdout.on('data', (b) => { s += b; }); p.on('close', () => done(s)); });
  const p = ORDER.program(() => spawn('/bin/sh', ['-c', `echo $$; ${SCORE}`], { env: { 'odd//name:x': 'kept', PATH: process.env.PATH } }), (x) => said.push(x));
  ok(score() === was, `a holder’s number is ${score()} after it, ${was} before`);
  ok(await out(p) === `${p.pid}\n${Math.max(was, 100)}\n` && !said.length, `a program’s number, or its process: ${said}`);
  let no = ''; try { ORDER.program(() => { throw new Error('no such'); }, () => {}); } catch (x) { no = x.message; } ok(no === 'no such' && score() === was, 'one that doesn’t start leaves the holder’s number changed');
  const q = spawn(...ORDER.command(['/bin/sh', ['-c', `echo $$; ${SCORE}`]])); ok(await out(q) === `${q.pid}\n600\n`, 'what Pylon runs for agents has another number, or another process');
  ok(spawnSync('/bin/sh', ['-c', ORDER.line(`${SCORE}; exit 4`)], { encoding: 'utf8' }).stdout === '600\n', 'a terminal’s number');
  const log = []; ORDER.tell((k, t) => log.push(t)); ORDER.tell((k, t) => log.push(t)); ok(log.length <= 1, `it’s said ${log.length} times`);
}

(async () => {
  try { begins(); await starts(); } catch (e) { problems.push(e.stack); }
  fs.rmSync(root, { recursive: true, force: true });
  if (problems.length) { console.error(`Who is stopped first without memory:\n  ${problems.join('\n  ')}`); process.exit(1); }
  console.log('Who is stopped first without memory: all right.');
})();
