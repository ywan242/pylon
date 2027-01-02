'use strict';
// npm run check: Claude Code started by Pylon for itself (looking at pictures, an answer for an app, a task's name) is outside
// every sandbox, so nothing an agent left where it starts may count: a hook in .claude/settings.json beside a picture ran as
// Pylon. A made-up claude says how it was started.
const fs = require('fs');
const os = require('os');
const path = require('path');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
(async () => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-own-')));
  try {
    fs.writeFileSync(`${T}/claude`, `#!${process.execPath}\nif (process.argv[2] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }\nrequire('fs').writeFileSync(${JSON.stringify(`${T}/how`)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));\nconst p = process.argv.includes('stream-json') ? JSON.stringify({ type: 'result', result: 'Made up' }) : 'Made up';\nprocess.stdin.resume(); process.stdin.on('end', () => console.log(p));\n`, { mode: 0o755 });
    process.env.CLAUDE_PATH = `${T}/claude`;
    const C = require('../src/claude'), pic = `${T}/1.png`;
    fs.writeFileSync(pic, 'x');
    for (const [what, run, tools] of [
      ['Looking at pictures', () => C.look('S', 'look', [pic]), 'Read'],
      ['Pictures sent with the question', () => C.think('S', 'hi', { images: [{ data: 'eA==', type: 'image/png' }] }), ''],
      ['An answer', () => C.think('S', 'hi'), ''],
      ['A task’s name', () => C.nameTask('hi'), '']]) {
      fs.rmSync(`${T}/how`, { force: true });
      ok(await run() === 'Made up', `${what}: no answer`);
      const { args: a } = JSON.parse(fs.readFileSync(`${T}/how`, 'utf8')), of = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
      ok(of('--setting-sources') === 'user', `${what}: settings beside the user’s own count: ${of('--setting-sources')}`);
      ok(JSON.parse(of('--settings') || '{}').disableAllHooks === true, `${what}: hooks run`);
      ok(a.includes('--strict-mcp-config') && of('--mcp-config') === '{"mcpServers":{}}', `${what}: servers start`);
      ok(of('--tools') === tools, `${what}: its tools are ${of('--tools')}`);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('What Pylon asks Claude Code for itself: started with nothing of an agent’s.'); process.exit(0);
});
