'use strict';
// An agent the computer ended as it restarted (src/holder.js, cut) is told from one that crashed, was stopped, or had finished: real
// holders, and a made-up program in an agent's place.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Runs } = require('../src/holder');
const { Runner } = require('../src/runner');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-cut-'));
const runs = new Runs({ dir: path.join(dir, 'runs'), sock: () => path.join(dir, 'none'), trace() {} });
const until = async (f, what) => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('Never: ' + what); };
// How each ends: what the program does, and who ends it (h: its run as Pylon has it).
const WAYS = {
  'both told to end': ['echo on; exec sleep 60', (h) => process.kill(-h.pid, 'SIGTERM'), true],
  'its holder alone': ['echo on; exec sleep 60', (h) => process.kill(h.pid, 'SIGTERM'), true],
  'the program alone, its own way': ['trap "exit 143" TERM; echo on; kill -TERM $$; sleep 1', () => {}, true],
  'stopped by Pylon': ['echo on; exec sleep 60', (h) => h.kill('SIGTERM'), false],
  crashed: ['echo on; exit 1', () => {}, false],
  finished: ['echo on', () => {}, false],
};
async function way([name, [does, end, cut]]) {
  const h = runs.start('/bin/sh', ['-c', does], { cwd: dir, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] }, {}, () => {});
  await until(() => fs.readFileSync(path.join(h.dir, 'out.log'), 'utf8').includes('on'), name); h.leave(); end(h);
  await until(() => runs.ended(h.run), `${name}: ended`);
  // Taken up again, as Pylon starts: what it says of its end is no trouble when the computer ended it.
  const r = new Runner(), said = [], again = runs.take(h.run);
  r.wire = (proc) => proc.on('close', () => { r.emit('item', { kind: 'note', tone: 'error', text: 'x' }); r.emit('item', { kind: 'end' }); });
  r.on('item', (it) => said.push(it.kind)); r.again(again, 0);
  await until(() => said.includes('end'), `${name}: read`);
  assert.deepEqual([again.cut, r.cut, said], [cut, cut, cut ? ['end'] : ['note', 'end']], name);
  runs.drop(h.run);
}
Promise.all(Object.entries(WAYS).map(way)).then(() => { console.log('An agent the computer ended, told from one that crashed: all right.'); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
