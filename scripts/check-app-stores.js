'use strict';
// npm run check: of apps with one name in several workspaces, which has the store all pages share, where everything kept before is
// (src/app-stores.js). Whoever had it has it still, whatever is opened, made or archived after.
const assert = require('assert'), { makeAppStores } = require('../src/app-stores');
let said = {}, sets = 0;
const at = {}, W = { personal: ['notes', 'mine', 'both'], work: ['notes', 'only', 'both'], old: ['gone', 'notes'] };
const A = makeAppStores({ spaces: () => Object.keys(W).map((id) => ({ id, cmds: () => W[id] })), get: () => said, set: (v) => { said = v; sets++; }, opened: (ws, cmd) => at[`${ws}/${cmd}`] });
at['personal/notes'] = 5; at['work/notes'] = 9; at['work/both'] = 0;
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
console.log('Apps’ stores by workspace: all right.');
