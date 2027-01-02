'use strict';
// npm run check: Claude Code started by Pylon for itself (looking at pictures, an answer for an app, a task's name) is outside
// every sandbox, so nothing an agent left where it starts may count: a hook in .claude/settings.json beside a picture ran as
// Pylon. A made-up claude says how it was started. And where: Codex too starts in Pylon's own empty folder (src/own-start.js), as
// both obey what a CLAUDE.md or AGENTS.md says there or above, and tell the AI who works in a repository there.
const fs = require('fs');
const os = require('os');
const path = require('path');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
(async () => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-own-')));
  try {
    fs.writeFileSync(`${T}/claude`, `#!${process.execPath}\nif (process.argv[2] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }\nrequire('fs').writeFileSync(${JSON.stringify(`${T}/how`)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));\nconst p = process.argv.includes('stream-json') ? JSON.stringify({ type: 'result', result: 'Made up' }) : 'Made up';\nprocess.stdin.resume(); process.stdin.on('end', () => console.log(p));\n`, { mode: 0o755 });
    process.env.CLAUDE_PATH = `${T}/claude`;
    const OWN = require('../src/own-start'), home = `${T}/data/own`;
    ok(OWN.where() === '/', `Before its folder is there it starts in ${OWN.where()}`);
    fs.mkdirSync(`${home}/left`, { recursive: true }); fs.writeFileSync(`${home}/AGENTS.md`, 'left');
    require('../src/maker-place').setUp(`${T}/data`); OWN.setUp(`${T}/data`); // (both, as Pylon does at its start)
    ok(OWN.where() === home && fs.readdirSync(home).join() === '.git', `Its folder is ${OWN.where()}, with ${fs.readdirSync(home)}`);
    const git = (...a) => require('child_process').spawnSync('git', ['-C', home, ...a], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: T } }).stdout.trim();
    ok(git('rev-parse', '--show-toplevel') === home, `git goes on above it, to ${git('rev-parse', '--show-toplevel')}`);
    const C = require('../src/claude'), pic = `${T}/1.png`;
    fs.writeFileSync(pic, 'x');
    for (const [what, run, tools] of [
      ['Looking at pictures', () => C.look('S', 'look', [pic]), 'Read'],
      ['Pictures sent with the question', () => C.think('S', 'hi', { images: [{ data: 'eA==', type: 'image/png' }] }), ''],
      ['An answer', () => C.think('S', 'hi'), ''],
      ['A task’s name', () => C.nameTask('hi'), '']]) {
      fs.rmSync(`${T}/how`, { force: true });
      ok(await run() === 'Made up', `${what}: no answer`);
      const { args: a, cwd } = JSON.parse(fs.readFileSync(`${T}/how`, 'utf8')), of = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
      ok(cwd === home, `${what}: it starts in ${cwd}`);
      ok(of('--setting-sources') === 'user', `${what}: settings beside the user’s own count: ${of('--setting-sources')}`);
      ok(JSON.parse(of('--settings') || '{}').disableAllHooks === true, `${what}: hooks run`);
      ok(a.includes('--strict-mcp-config') && of('--mcp-config') === '{"mcpServers":{}}', `${what}: servers start`);
      ok(of('--tools') === tools, `${what}: its tools are ${of('--tools')}`);
    }
    // Codex: a made-up one too.
    fs.writeFileSync(`${T}/codex`, `#!${process.execPath}
const a = process.argv.slice(2), fs = require('fs'); if (a[0] === '--version') { console.log('codex-cli 9.9.9'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(`${T}/codex-how`)}, JSON.stringify({ args: a, cwd: process.cwd() }) + '\\n');
if (a[0] === 'login') console.log('Logged in using ChatGPT'); if (a[0] === 'debug') console.log('{"models":[]}');
if (a.includes('-o')) fs.writeFileSync(a[a.indexOf('-o') + 1], 'Made up');
`, { mode: 0o755 });
    process.env.CODEX_PATH = `${T}/codex`;
    const X = require('../src/codex');
    for (const [what, run] of [['Who’s signed in to Codex', () => X.codexAuth()], ['An answer of Codex’s', () => X.codexThink('S', 'hi')], ['Codex’s account', async () => require('../src/codex-account').account(await X.findCodex())]]) {
      fs.rmSync(`${T}/codex-how`, { force: true });
      await Promise.resolve(run()).catch((e) => { if (/answer/.test(what)) ok(false, `${what}: ${e.message}`); });
      const l = fs.readFileSync(`${T}/codex-how`, 'utf8').trim().split('\n').map((x) => JSON.parse(x));
      for (const x of l) { ok(x.cwd === home, `${what}: it starts in ${x.cwd}`); ok(!x.args.includes('-C') || x.args[x.args.indexOf('-C') + 1] === home, `${what}: it works in ${x.args[x.args.indexOf('-C') + 1]}`); }
    }
    // And every other start, by its words: none without a folder, none in the temporary or the home folder.
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'src')).filter((x) => x.endsWith('.js'))) fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8').split('\n').forEach((t, i) => {
      if (!/\b(spawn|sh|execFile|execFileSync|spawnSync)\((c|x)\.path,/.test(t)) return;
      ok(/cwd: OWN\.where\(\)|, how\)/.test(t), `src/${f}:${i + 1} starts an AI, and not in Pylon’s own folder for it (src/own-start.js)`);
    });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('What Pylon asks Claude Code for itself: started with nothing of an agent’s.'); process.exit(0);
});
