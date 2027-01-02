'use strict';
// npm run check: asked what its model names stand for (probeRun in src/ai-main.js), Claude Code starts
// outside every sandbox. So nothing in the folder it starts in may count: no settings (a hook or a key helper there ran as Pylon), no servers, no tools. A made-up claude says how it was started, and a name.
const fs = require('fs');
const os = require('os');
const path = require('path');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
(async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'check-probe-'));
  try {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'ai-main.js'), 'utf8'), i = src.indexOf('function probeRun('), fn = src.slice(i, src.indexOf('\n}\n', i) + 2);
    ok(i > 0, 'probeRun isn’t in src/ai-main.js any more: this check has to follow it');
    fs.writeFileSync(`${T}/claude`, `#!${process.execPath}\nrequire('fs').writeFileSync(${JSON.stringify(`${T}/how`)}, JSON.stringify(process.argv.slice(2)));\nconsole.log(JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-made-up-5', per_turn_effort_active: true }));\n`, { mode: 0o755 });
    const got = {}, own = { require, ITSELF: require('../src/claude').ITSELF, OWN: require('../src/own-start'), os, fs, path, cleanEnv: (e) => e, probing: new Set(), probeFailed: new Map(), trace() {}, claudeResolved: () => got, claudeNames: { file: `${T}/names`, v: got }, agentStatus: async () => ({}), sendPages() {} };
    const run = new Function(...Object.keys(own), `${fn}; return probeRun;`)(...Object.values(own));
    for (const alias of ['', 'opus']) {
      const key = alias || '(default)';
      await new Promise((done) => run({ path: `${T}/claude`, version: '1', env: { PATH: process.env.PATH } }, alias, key, null, done));
      const a = JSON.parse(fs.readFileSync(`${T}/how`, 'utf8')), of = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
      ok(of('--setting-sources') === 'user', `${key}: settings beside the user’s own count: ${of('--setting-sources')}`);
      ok(JSON.parse(of('--settings') || '{}').disableAllHooks === true, `${key}: hooks run`);
      ok(a.includes('--strict-mcp-config') && of('--mcp-config') === '{"mcpServers":{}}', `${key}: servers start`);
      ok(of('--tools') === '', `${key}: it has tools`);
      ok(of('--model') === (alias || undefined), `${key}: asked for ${of('--model')}`);
      ok((got[key] || {}).id === 'claude-made-up-5' && got[key].auto === true, `${key}: its name isn’t taken: ${JSON.stringify(got[key])}`);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('What Claude Code’s names stand for: asked with nothing of an agent’s.'); process.exit(0);
});
