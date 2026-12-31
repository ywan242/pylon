'use strict';
// Exercise the real command dispatcher with an empty Files store. A shorter
// first answer must still teach how to use Files and leave the result intact.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { makePylon, APP_HELP, AREA_HELP } = require('../src/pylon');
const { asks } = require('../src/lean');

// Only generated attachment directories are incidental. Keep user requests,
// including those next to attachments and in the attached file's own name.
const chart = '/Users/example/Workflows/Agents/Skills/Attached/chart.pdf';
const skill = chart.replace('chart.pdf', 'SKILL.md');
const files = [chart, chart.replace('chart.pdf', 'notes.txt')];
const attached = '\n- ' + files.join('\n- ') + ']';
assert(!asks('Explain the network flow' + attached, files));
assert(!asks('Review these' + attached, files));
assert(asks('Review these' + attached));
assert(asks('Review\n- ' + skill + ']', [skill]));
for (const request of ['workflow', 'work flow', 'work-flow', 'my skills', '/review', '工作流', 'network flow workflow']) {
  assert(asks(request + attached, files), request);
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
