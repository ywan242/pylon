'use strict';
// npm run check: of apps with one name in several workspaces, which has the store all pages share, where everything kept before is
// (src/app-stores.js). Whoever had it has it still, whatever is opened, made or archived after.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { makeAppStores, hasApp } = require('../src/app-stores'), { Workspaces } = require('../src/workspaces');
// (null: it can't be read; '?x': its app x can't be)
const spaces = (W) => Object.keys(W).map((id) => ({ id, names: () => W[id] && W[id].map((n) => n.replace('?', '')), has: (cmd) => (!W[id] || W[id].includes('?' + cmd) ? null : W[id].includes(cmd)) }));
let said = {}, sets = 0;
const at = {}, W = { personal: ['notes', 'mine', 'both'], work: ['notes', 'only', 'both'], old: ['gone', 'notes'] };
at['personal/notes'] = 5; at['work/notes'] = 9; at['work/both'] = 0;
const A = makeAppStores({ spaces: () => spaces(W), missing: () => false, get: () => said, set: (v) => { said = v; sets++; }, opened: () => at });
A.settle();
assert.deepStrictEqual(said, { notes: 'work', mine: 'personal', both: 'personal', only: 'work', gone: 'old' }, 'the only one, the last opened, the first; an archived workspace’s too');
at['personal/notes'] = 99; A.settle();
assert.strictEqual(sets, 1, 'said once');
assert.deepStrictEqual(['personal', 'work', 'old'].map((w) => A.apart(w, 'notes')), ['personal', '', 'old']);
// Made since: the first that's opened. Another one of that name gets its own, also once the first is gone.
W.work.push('fresh'); W.personal.push('fresh');
assert.deepStrictEqual([A.apart('work', 'fresh'), A.apart('personal', 'fresh')], ['', 'personal']);
W.work.pop(); A.settle(); assert.strictEqual(A.apart('personal', 'fresh'), 'personal');
// An address of no app says nothing.
assert.strictEqual(A.apart('work', 'nothing'), ''); assert.ok(!('nothing' in said)); assert.strictEqual(A.apart('work', 'constructor'), '');

// A workspace that can't be read at the first start. T: a Pylon, start() as it starts.
const T = (o) => Object.assign({ said: {}, at: {}, W: {}, gone: false, start() { const S = makeAppStores({ spaces: () => spaces(this.W), missing: () => this.gone, get: () => this.said, set: (v) => { this.said = JSON.parse(JSON.stringify(v)); }, opened: () => this.at }); S.settle(); return S; } }, o);
const two = (o) => T(Object.assign({ W: { personal: ['notes', 'mine'], work: null, third: ['notes', 'late'] }, at: { 'personal/notes': 5, 'work/notes': 9, 'third/notes': 2, 'personal/mine': 3, 'work/late': 0 } }, o));
{ // Opened last in the one that's away: nothing is said, what's opened meanwhile has its own, at every start. Back, it has what it had.
  const t = two(); let S = t.start();
  assert.ok(t.said.notes.at && !t.said.notes.own.length, 'waits'); assert.strictEqual(t.said.mine, 'personal', 'opened where it can be read, and not there: no claim to wait for');
  assert.strictEqual(S.apart('personal', 'notes'), 'personal'); t.at['personal/notes'] = 50;
  S = t.start(); assert.strictEqual(S.apart('personal', 'notes'), 'personal');
  t.W.work = ['notes']; assert.strictEqual(S.apart('work', 'notes'), '', 'back while Pylon is open'); assert.strictEqual(t.said.notes, 'work');
  assert.deepStrictEqual([S.apart('personal', 'notes'), S.apart('third', 'notes')], ['personal', 'third']);
}
{ // Back at a later start, and without that app: the one opened last before has it, or if that one has its own by now, the next.
  const t = two(); t.start(); t.W.work = []; t.start(); assert.strictEqual(t.said.notes, 'personal');
  const u = two(); u.start().apart('personal', 'notes'); u.W.work = []; const S = u.start(); assert.strictEqual(u.said.notes, 'third'); assert.strictEqual(S.apart('personal', 'notes'), 'personal', 'what it saved meanwhile it keeps');
  const v = T({ W: { personal: ['x'], work: null }, at: { 'work/x': 1 } }); v.start().apart('personal', 'x'); v.W.work = []; const Z = v.start(); assert.strictEqual(v.said.x, ''); assert.strictEqual(Z.apart('personal', 'x'), 'personal');
}
{ // Never opened anywhere: the first workspace's is sure of it, a later one's only when none before it is away. One made meanwhile waits too.
  const t = T({ W: { personal: ['a'], work: null, third: ['a', 'b'] } }), S = t.start(); assert.strictEqual(t.said.a, 'personal'); assert.ok(t.said.b.at);
  const u = T({ W: { personal: [], work: null }, at: { 'work/new': 4 } }), U = u.start(); u.W.personal.push('new'); u.at['personal/new'] = 99;
  assert.strictEqual(U.apart('personal', 'new'), 'personal'); u.W.work = ['new']; assert.strictEqual(U.apart('work', 'new'), ''); assert.ok(S);
}
{ // One that isn't even in the list, known by what was opened there.
  const t = T({ W: { personal: ['notes', 'mine'] }, gone: true, at: { 'personal/notes': 5, 'work/notes': 9 } }); t.start(); assert.ok(t.said.notes.at); assert.strictEqual(t.said.mine, 'personal');
  t.gone = false; t.W.work = ['notes']; t.start(); assert.strictEqual(t.said.notes, 'work');
}
{ // Two away, each with one no other has, back while Pylon is open: not the first opened, but the one opened last before.
  const t = T({ W: { personal: [], held: null, studio: null }, at: { 'held/x': 2, 'studio/x': 7 } }), S = t.start(); assert.deepStrictEqual(t.said, {});
  t.W.held = ['x']; t.W.studio = ['x']; assert.strictEqual(S.apart('held', 'x'), 'held'); assert.strictEqual(S.apart('studio', 'x'), ''); assert.strictEqual(t.said.x, 'studio');
  const u = T({ W: { personal: [], held: null, studio: null } }), U = u.start(); u.W.held = ['x']; u.W.studio = ['x']; assert.strictEqual(U.apart('studio', 'x'), 'studio'); assert.strictEqual(u.said.x, 'held', 'not known when: the first workspace’s');
  const v = T({ W: { personal: ['?x'], work: [] } }), V = v.start(); v.W.work.push('x'); assert.strictEqual(V.apart('work', 'x'), 'work'); v.W.personal = ['x']; assert.strictEqual(V.apart('personal', 'x'), '', 'seen, not read');
}
{ // One app there can't be read: only that one waits. The others there are known, and keep the store they're opened in.
  const t = T({ W: { personal: ['x', 'y'], work: ['x', '?y', 'z'] }, at: { 'personal/x': 1, 'work/x': 5, 'personal/y': 1, 'work/y': 5 } }); let S = t.start();
  assert.deepStrictEqual([t.said.x, t.said.z, !!t.said.y.at], ['work', 'work', true]); assert.strictEqual(S.apart('work', 'x'), ''); assert.strictEqual(S.apart('work', 'z'), '');
  t.W.personal.push('z'); assert.strictEqual(S.apart('personal', 'z'), 'personal'); assert.strictEqual(S.apart('work', 'z'), '');
  assert.strictEqual(S.apart('work', 'y'), 'work', 'not read, nothing said of it'); assert.ok(!t.said.y.own.length); t.W.work[1] = 'y'; S = t.start(); assert.strictEqual(t.said.y, 'work');
}
// On the disk: what can be read, and what only looks empty.
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'app-stores-')), R = path.join(D, 'Pylon'), put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
try {
  put(path.join(R, 'Personal', '.pylon', 'workspace.json'), '{"id":"personal","name":"Personal"}'); put(path.join(R, 'Personal', 'Apps', 'notes', 'app.json'), '{}'); fs.mkdirSync(path.join(R, 'Empty', 'x'), { recursive: true }); put(path.join(R, 'a file'), '');
  const S = Object.assign(Object.create(Workspaces.prototype), { root: R, archived: [] }), apps = path.join(R, 'Personal', 'Apps');
  S.items = S.scan(); assert.strictEqual(S.items.length, 1);
  const has = (w, cmd) => hasApp(path.join(R, w), cmd);
  assert.deepStrictEqual([has('Personal', 'notes'), has('Personal', 'no'), has('Empty', 'notes')], [true, false, false]); assert.strictEqual(has('Gone', 'notes'), null, 'the workspace’s folder isn’t there'); assert.ok(!S.missing());
  fs.symlinkSync(path.join(D, 'disk', 'Apps'), path.join(R, 'Empty', 'Apps')); assert.strictEqual(has('Empty', 'notes'), null, 'a link to a disk that’s away');
  fs.symlinkSync(path.join(D, 'disk'), path.join(R, 'Work')); assert.ok(S.missing());
  put(path.join(D, 'disk', '.pylon', 'workspace.json'), '{"id":"work","name":"Work"}'); assert.ok(S.missing(), 'back, not in the list yet'); S.items = S.scan(); assert.ok(!S.missing());
  for (const [n, to] of [['linked', path.join(apps, 'notes')], ['lost', path.join(D, 'nowhere')]]) { fs.symlinkSync(to, path.join(apps, n)); assert.strictEqual(has('Personal', n), false, 'a link isn’t listed as an app'); }
  if (process.getuid && process.getuid()) for (const d of [apps, path.join(apps, 'notes')]) { fs.chmodSync(d, 0); const r = has('Personal', 'notes'); fs.chmodSync(d, 0o755); assert.strictEqual(r, null, 'shut'); }
} finally { fs.rmSync(D, { recursive: true, force: true }); }
console.log('Apps’ stores by workspace: all right.');
