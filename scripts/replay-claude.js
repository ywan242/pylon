#!/usr/bin/env node
'use strict';
// Reduced from the Haiku 5.5 cache trial. Keep only the answer and lifecycle,
// never prompts, account details, real session ids, usage or thinking blocks.
// For UI and process tests only. No network, tools, or fallback to a real model.
const args = process.argv.slice(2);
if (args.includes('--version')) console.log('0.0.0 (Pylon replay)');
else if (args[0] === 'auth' && args[1] === 'status') console.log('{"loggedIn":true}');
else if (!args.includes('stream-json')) process.exitCode = 2;
else {
  const lines = require('readline').createInterface({ input: process.stdin });
  lines.once('line', line => {
    lines.close();
    process.stdin.destroy();
    let msg;
    try { msg = JSON.parse(line); } catch { /* rejected below */ }
    const content = msg?.message?.content;
    const text = Array.isArray(content) ? content.filter(x => x.type === 'text').map(x => x.text).join('\n') : content;
    const answer = typeof text === 'string' && text.trim().match(/(?:^|\n)Reply only with (BLUE|GREEN|RED)$/)?.[1];
    const resume = args.indexOf('--resume');
    if (msg?.type !== 'user' || !answer || (answer === 'BLUE') !== (resume < 0) || (resume >= 0 && !args[resume + 1])) {
      console.error('No matching Pylon replay turn.');
      process.exitCode = 2;
      return;
    }
    const session_id = resume < 0 || args.includes('--fork-session') ? require('crypto').randomUUID() : args[resume + 1];
    const model = 'claude-haiku-5-5';
    const send = event => console.log(JSON.stringify({ ...event, session_id }));
    send({ type: 'system', subtype: 'init', model });
    send({ type: 'assistant', message: { role: 'assistant', model, content: [{ type: 'text', text: answer }] } });
    send({ type: 'result', subtype: 'success', is_error: false, result: answer, num_turns: 1, total_cost_usd: 0 });
  });
}
