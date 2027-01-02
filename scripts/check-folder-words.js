'use strict';
// npm run check: an agent's folder says things to it, but runs nothing outside the sandbox. Claude Code starts with the user's own
// settings only, as an agent and as a crew member; and what CLAUDE.md, the rules and the skills there say, Pylon hands over
// (src/folder-words.js): all of it, nothing that lies elsewhere, nothing that could hold Pylon up.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
(async () => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-folder-'))), put = (f, t) => { fs.mkdirSync(path.dirname(`${T}/${f}`), { recursive: true }); fs.writeFileSync(`${T}/${f}`, t); };
  try {
    process.env.CLAUDE_CONFIG_DIR = `${T}/.claude`;
    const F = require('../src/folder-words'), words = (s) => (s.match(/W\d+/g) || []).join(' '), b = `${T}/top/b`, says = (o) => words(F.start(b, o));
    fs.mkdirSync(b, { recursive: true });
    ok(F.start(b) === '' && F.start(b, { tools: true }) === '', 'a folder that says nothing adds words');
    put('.claude/CLAUDE.md', 'W99'); put('.claude/rules/r.md', 'W99');
    put('top/CLAUDE.md', 'W1'); put('top/.claude/rules/r.md', 'W2'); put('top/CLAUDE.local.md', 'W3');
    put('top/b/AGENTS.md', 'W4 @more.md `@no.md` @../other/secret.md\n<!-- W98 -->\n'); fs.symlinkSync('AGENTS.md', `${b}/CLAUDE.md`); put('top/b/more.md', 'W5 @AGENTS.md'); put('top/b/no.md', 'W97'); put('top/other/secret.md', 'W96');
    put('top/b/.claude/rules/a/r.md', 'W6'); put('top/b/.claude/rules/p.md', '---\npaths:\n  - "src/**/*.{js,ts}"\n---\nW7'); fs.symlinkSync(`${T}/top/other/secret.md`, `${b}/.claude/rules/s.md`); fs.symlinkSync(`${T}/top/other`, `${b}/.claude/rules/o`);
    fs.symlinkSync(`${T}/top/other/secret.md`, `${b}/CLAUDE.local.md`);
    ok(says() === 'W1 W2 W3 W4 W5 W6', `it says ${says()}`);
    ok(says({ alone: true }) === 'W4 W5 W6', `alone: ${says({ alone: true })}`);
    put('top/b/src/CLAUDE.md', 'W8'); put('top/b/src/x/a.ts', ''); put('top/b/src/a.md', '');
    const told = new Set(), near = (f) => words(F.near(b, f, told));
    ok(near(`${b}/src/a.md`) === 'W8' && near(`${b}/src/x/a.ts`) === 'W7' && near(`${b}/src/x/a.ts`) === '' && near(`${T}/top/other/secret.md`) === '', 'beside a file it read: not what’s there, or twice');
    // What goes along with a message: only what fits, and the rest with the next step.
    const t2 = new Set(), some = (room) => F.near(b, `${b}/src/x/a.ts`, t2, { room }); put('top/b/src/x/CLAUDE.md', 'W9 ' + 'y'.repeat(3000));
    ok(some(100) === '' && some(600).length <= 600 && words(some(8000)).includes('W9') && some(8000) === '', 'what didn’t fit is lost, or too much came'); fs.rmSync(`${b}/src/x/CLAUDE.md`);
    // Patterns: as Claude Code takes them.
    for (const [g, f, want] of [['*.ts', 'src/x/a.ts', 1], ['src/*.ts', 'src/x/a.ts', 0], ['src/**/*.ts', 'src/a.ts', 1], ['src/**', 'src/x/a.ts', 1], ['src', 'src/x/a.ts', 1], ['sr', 'src/a.ts', 0], ['**/x/*', 'src/x/a.ts', 1], ['**/x/*', 'srx/a.ts', 0], ['s?c/{x,y}/a.{js,ts}', 'src/x/a.ts', 1], ['a.b', 'axb', 0], ['./src/', 'src/a.ts', 1], ['**/a', 'ba', 0], ['{a,{b,c}}.js', 'c.js', 1]]) {
      put('g/.claude/rules/r.md', `---\npaths: "${g}"\n---\nW20`); ok(!!F.near(`${T}/g`, `${T}/g/${f}`, new Set(), { alone: true }) === !!want, `${g} and ${f}: not ${want ? 'taken' : 'left'}`);
    }
    for (const [t, want] of [['<!-- W1 --> W2\nW3', 'W1 W2 W3'], ['<!-- W1\nW2 -->\nW3\n<!-- W4 -->', 'W3'], ['W1\n<!-- W2 -->\n<!-- W3 -->\nW4 <!-- W5 -->', 'W1 W4 W5'], ['<!-- W1', 'W1']]) { put('g/CLAUDE.md', t); ok(words(F.start(`${T}/g`, { alone: true })) === want, `a comment: ${t}`); }
    // Nothing in it holds Pylon up, whatever it says.
    for (const [what, f, t] of [['stars', '.claude/rules/r.md', `---\npaths: "${'*a'.repeat(40)}.js"\n---\nx`], ['folders', '.claude/rules/r.md', `---\npaths: "${'**/'.repeat(300)}q"\n---\nx`], ['braces', '.claude/rules/r.md', `---\npaths: "${'{a,b}'.repeat(190)}"\n---\nx`], ['commas', '.claude/rules/r.md', `---\npaths: [${'{,'.repeat(18000)}]\n---\nx`],
      ['comments', 'CLAUDE.md', '<!--\n'.repeat(7000)], ['long comments', 'CLAUDE.md', '<!--\n'.repeat(190000)], ['imports', 'CLAUDE.md', '@a\n'.repeat(13000)], ['ticks', 'CLAUDE.md', '``` `'.repeat(7900)]]) {
      fs.rmSync(`${T}/g`, { recursive: true }); put(`g/${f}`, t); const at = Date.now(); F.start(`${T}/g`, { alone: true, tools: true }); F.near(`${T}/g`, `${T}/g/${'a/'.repeat(40)}${'a'.repeat(200)}`, new Set(), { alone: true });
      ok(Date.now() - at < 1500, `${what}: it took ${Date.now() - at} ms`);
    }
    put('top/b/.claude/skills/sk/SKILL.md', '---\nname: sk\ndescription: W10\nhooks: x\n---\nW95'); put('top/b/.claude/commands/c.md', 'W11'); put('top/b/.claude/agents/g.md', '---\ndescription: "W12"\n---\nW95');
    ok(says({ alone: true, tools: true }) === 'W4 W5 W6 W10 W11 W12' && says({ alone: true }) === 'W4 W5 W6', `skills: ${says({ alone: true, tools: true })}`);
    fs.rmSync(`${b}/CLAUDE.local.md`); put('top/b/CLAUDE.local.md', 'x'.repeat(50000));
    ok(F.start(b).length < 3000 && /CLAUDE\.local\.md is too long to stand here/.test(F.start(b)), 'a long one isn’t only named');
    fs.rmSync(`${b}/CLAUDE.local.md`); execFileSync('mkfifo', [`${b}/CLAUDE.local.md`]); ok(says({ alone: true }) === 'W4 W5 W6', 'a pipe'); // (read, it would hold Pylon for good)
    fs.rmSync(`${b}/CLAUDE.local.md`); fs.linkSync(`${T}/top/other/secret.md`, `${b}/CLAUDE.local.md`); ok(says({ alone: true }) === 'W4 W5 W6', 'a second name of another file');

    fs.writeFileSync(`${T}/claude`, `#!${process.execPath}\nif (process.argv[2] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }\nrequire('fs').writeFileSync(${JSON.stringify(`${T}/how`)}, JSON.stringify(process.argv.slice(2)));\nprocess.stdin.resume(); process.stdin.on('end', () => console.log('Made up')); setTimeout(() => process.exit(0), 300);\n`, { mode: 0o755 });
    process.env.CLAUDE_PATH = `${T}/claude`;
    const C = require('../src/claude'), P = { cwd: b, env: { PATH_PREFIX: '/usr/bin' }, allow: ['Read'], deny: [], writable: [], settings: { sandbox: {} }, system: 'S' };
    for (const [what, run] of [['A crew member', () => C.think('S', 'hi', { pyl: P })], ['An agent', () => new Promise((done) => { const r = new C.Runner({ cwd: b, pyl: P }); r.on('item', (x) => { if (x.kind === 'end') done(); }); r.run('hi', {}); })]]) {
      fs.rmSync(`${T}/how`, { force: true }); await run();
      const a = JSON.parse(fs.readFileSync(`${T}/how`, 'utf8')), of = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
      ok(of('--setting-sources') === 'user' && a.filter((x) => x === '--setting-sources').length === 1, `${what}: settings beside the user’s own count: ${of('--setting-sources')}`);
      ok(a.includes('--strict-mcp-config') && of('--mcp-config') === '{"mcpServers":{}}' && of('--settings') === '{"sandbox":{}}', `${what}: servers, or not Pylon’s settings`);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log('What an agent’s folder says: handed over in words; nothing in it runs.'); process.exit(0);
});
