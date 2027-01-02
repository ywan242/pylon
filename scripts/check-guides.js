'use strict';
// Exercise the real command dispatcher with an empty Files store. A shorter
// first answer must still teach how to use Files and leave the result intact.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { makePylon, APP_HELP, AREA_HELP } = require('../src/pylon');
const { asksForTools, claude } = require('../src/lean');

// Same sender rules for a whole turn and its mid-turn inbox.
const agent = { from: { name: 'Lead' }, text: 'Tested explicit workflow, skill filename, slash' };
const guest = { who: { name: 'Guest' }, text: '/review' };
const person = { text: 'Explain the network flow', files: ['/Users/example/Workflows/Agents/Skills/Attached/chart.pdf'] };
const notice = { by: 'pylon', text: 'Updated the workflow' };
assert(!asksForTools(person, person.text + '\n- ' + person.files[0]));
assert(!asksForTools({ text: 'Yes', re: 'Explain skills?', full: 'Answer to Explain skills? Yes' }));
assert(!asksForTools([person, agent, notice], agent.text));
assert(!asksForTools({ ...agent, hand: true }));
assert(!asksForTools({ ...agent, forWho: guest.who }));
assert(!asksForTools({ ran: true, text: 'workflow' }));
assert(!asksForTools({ wait: true, text: 'workflow' }));
assert(!asksForTools([], 'workflow'));
assert(!asksForTools(undefined, 'workflow', true)); // delegated first turn
assert(asksForTools(undefined, 'workflow')); // direct request, including a later reply
assert(asksForTools([notice, guest, agent]));
assert(asksForTools([agent, { text: 'Use my skill' }]));
assert(!asksForTools(agent));
assert(!claude({ allTools: 1 }).deny.length); // explicit pyl tools workflow
for (const text of ['workflow', 'work flow', 'work-flow', 'my skills', '/review', '工作流', 'network flow workflow']) {
  assert(asksForTools({ text }), text);
}

async function check(dataDir) {
  let turnAt = 1;
  const p = makePylon({ dataDir, conns: { task: () => ({ turnAt }) },
    files: () => ({ store: { tree: () => [{ rel: 'Receipts', count: 4 }] } }) });
  const run = (cmd, task, crew) => p.command(cmd.split(' '), { task, crew });
  const all = (await run('help all', 'reference')).out;
  const sections = all.split('\n\n' + '-'.repeat(60) + '\n\n');
  assert.equal(sections.length, new Set(sections).size);
  for (const section of [...Object.values(AREA_HELP), ...Object.values(APP_HELP)]) assert.ok(sections.includes(section.trim()));
  const full = await run('files tree', 'baseline');
  assert.equal(full.code, 0);
  assert.match(full.out, /Receipts/);
  const help = (await run('files help', 'a')).out.trim();
  assert.ok(help && full.skill.includes(help));
  const short = await run('files tree', 'a');
  assert.equal(short.out, full.out);
  assert.equal(short.code, full.code);
  assert.ok(short.skill.includes('pyl files help'));
  assert.ok(short.skill.startsWith(full.skill.split(help)[0]));
  assert.ok(short.skill.length < full.skill.length);
  assert.equal((await run('files tree', 'a')).skill, undefined);
  assert.ok((await run('files guide', 'a')).out.includes(help));
  await run('help files', 'b');
  assert.equal((await run('files tree', 'b', 'reviewer')).skill, full.skill);
  assert.equal((await run('files tree', 'b')).skill, short.skill);
  await run('files help', 'c');
  turnAt++;
  assert.equal((await run('files tree', 'c')).skill, full.skill);
  console.log('Files first use after help saved', full.skill.length - short.skill.length, 'characters');
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-guides-'));
check(dir).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
