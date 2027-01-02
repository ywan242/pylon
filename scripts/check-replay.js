'use strict';
const assert = require('assert');
const { spawn } = require('child_process');
const { Runner } = require('../src/claude');

function turn(prompt, session) {
  return new Promise((resolve, reject) => {
    const runner = new Runner({ cwd: __dirname, pyl: {} });
    const items = [];
    const proc = runner.proc = spawn(process.execPath, [require.resolve('./replay-claude'), '--input-format', 'stream-json',
      '--output-format', 'stream-json', ...(session ? ['--resume', session] : [])], { timeout: 5000 });
    runner.from = session || 'new';
    runner.on('item', item => items.push(item));
    runner.wire(proc, Date.now());
    proc.on('error', reject);
    proc.on('close', code => resolve({ code, items, session: runner.sessionId }));
    runner.write(prompt);
  });
}

(async () => {
  let session;
  for (const answer of ['BLUE', 'GREEN', 'RED']) {
    const prompt = 'Reply only with ' + answer;
    const r = await turn(session ? prompt : [{ type: 'text', text: prompt }], session);
    assert.strictEqual(r.code, 0);
    assert.deepStrictEqual(r.items.map(x => x.kind), ['session', 'text', 'done', 'end']);
    assert.strictEqual(r.items[1].text, answer);
    assert.strictEqual(r.items[2].isError, false);
    assert(r.session && (!session || r.session === session));
    session = r.session;
  }
  const bad = await turn('Unexpected input', session);
  assert.strictEqual(bad.code, 2);
  assert.deepStrictEqual(bad.items.map(x => x.kind), ['note', 'end']);
  console.log('Three replay answers, same session, no retries. Unmatched input failed closed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
