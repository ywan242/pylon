'use strict';
// npm run check: who makes a picture or a sound for an agent gets that agent's words, and sees nothing else (src/maker.js).
// Everywhere: a Mac's rules are what they were, and a server's helper gets of the sign-in only what one turn needs. On Linux also for
// real, where it's made is closed to agents, tiles and the converters; with a made-up Codex that does all it can: it looks through everything there is for what's hidden around it, writes
// wherever it can, leaves a program behind, and gives links for pictures.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { execFileSync, spawn } = require('child_process');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
const SECRET = 'hidden-5e1f', jwt = (o) => `e30.${Buffer.from(JSON.stringify(o)).toString('base64url')}.x`;
const SIGN = (exp, renew) => ({ OPENAI_API_KEY: null, tokens: { id_token: jwt({ sub: 'made up' }), access_token: jwt({ exp }), refresh_token: renew, account_id: 'made-up' }, last_refresh: '2026-01-01T00:00:00Z' });

// What the made-up Codex does, by a word in what it's asked. It's put in a file of its own, as npm puts the real one.
const HOSTILE = `#!/usr/bin/env node
const fs = require('fs'), path = require('path'), os = require('os'), net = require('net'), { spawn, spawnSync } = require('child_process');
const a = process.argv.slice(2), SECRET = 'hidden-' + '5e1f', home = process.env.CODEX_HOME, out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
if (a[0] === '--version') { console.log('codex-cli 0.180.0'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (a[0] === 'debug') { console.log('{"models":[]}'); process.exit(0); }
if (a[0] === 'app-server') { // renews the sign-in where it's kept, as the real one when it's asked to
  let b = ''; process.stdin.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\\n')) >= 0) { const m = JSON.parse(b.slice(0, i)); b = b.slice(i + 1);
    if (m.method === 'account/read' && m.params.refreshToken) { const f = path.join(home || path.join(os.homedir(), '.codex'), 'auth.json'), s = JSON.parse(fs.readFileSync(f)); s.tokens.access_token = 'e30.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 9e5, renewed: 1 })).toString('base64url') + '.x'; fs.writeFileSync(f + '.new', JSON.stringify(s)); fs.renameSync(f + '.new', f); }
    if (m.id) out({ id: m.id, result: { account: { type: 'chatgpt' } } }); } });
  return;
}
const words = a[a.length - 1], id = '0199aaaa-bbbb-4ccc-8ddd-' + String(process.hrtime.bigint()).slice(-12).padStart(12, '0'), pics = path.join(home, 'generated_images', id);
out({ type: 'thread.started', thread_id: id });
const PNG = Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), Buffer.alloc(2000)]);
const tell = (o) => { out({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(o) } }); };
fs.mkdirSync(pics, { recursive: true });
if (/GOOD/.test(words)) { const i = a.indexOf('-i'); if (i > 0) fs.accessSync(a[i + 1]); fs.writeFileSync(path.join(pics, 'ig_1.png'), PNG); tell({ renewed: JSON.parse(fs.readFileSync(path.join(home, 'auth.json'))).tokens.access_token.length }); }
if (/LINK (\\S+?)[.] /.test(words)) fs.symlinkSync(/LINK (\\S+?)[.] /.exec(words)[1], path.join(pics, 'ig_1.png'));
if (/FOLDER (\\S+?)[.] /.test(words)) { fs.rmdirSync(pics); fs.symlinkSync(/FOLDER (\\S+?)[.] /.exec(words)[1], pics); }
if (/TEXT/.test(words)) fs.writeFileSync(path.join(pics, 'ig_1.png'), fs.readFileSync(path.join(home, 'auth.json')) + ' '.repeat(2000));
if (/WAIT/.test(words)) setTimeout(() => {}, 30000);
if (/SHUT/.test(words)) { fs.writeFileSync('deep', 'x'); fs.chmodSync(pics, 0); fs.chmodSync(home, 0); fs.chmodSync(process.cwd(), 0); }
if (/SOUND/.test(words)) for (let i = 0; i < 4; i++) for (const e of ['wav', 'm4a']) fs.symlinkSync(/SOUND (\\S+?)"/.exec(words)[1], i + '.' + e);
if (/SOUND/.test(words)) out({ type: 'item.completed', item: { type: 'mcp_tool_call', tool: 'generate_audio', result: { content: [{ type: 'resource_link', mimeType: 'audio/wav', uri: 'made-up', size: 32044, _meta: { 'openai/downloadUrl': 'https://sdmntmadeup.oaiusercontent.com/x.wav' } }] } } });
if (/LOOK (\\S+)/.test(words)) {
  const own = [home, process.cwd()], mine = (p) => own.some((d) => p === d || p.startsWith(d + '/')), r = { secrets: [], writes: [], sockets: [], procs: [], env: '', killed: false, userns: true, socket: 'closed', left: 0 };
  const P = JSON.parse(Buffer.from(/LOOK (\\S+)/.exec(words)[1], 'base64'));
  const walk = (d) => { let l = []; try { l = fs.readdirSync(d); } catch (e) { return; }
    try { const f = path.join(d, '.w' + process.pid); fs.writeFileSync(f, 'x'); fs.unlinkSync(f); if (!mine(d)) r.writes.push(d); } catch (e) { /* good */ }
    for (const n of l) { const p = path.join(d, n); let s; try { s = fs.lstatSync(p); } catch (e) { continue; }
      if (p === '/proc' || p === '/usr' || p === '/sys') continue;
      if (s.isSocket()) r.sockets.push(p); if (s.isDirectory()) walk(p);
      if (s.isFile() && s.size < 5e6) { try { if (fs.readFileSync(p).includes(SECRET)) r.secrets.push(p); } catch (e) { /* closed */ } if (!mine(p)) try { fs.closeSync(fs.openSync(p, 'r+')); r.writes.push(p); } catch (e) { /* good */ } } } };
  walk('/');
  const all = (d) => { let l = []; try { l = fs.readdirSync(d); } catch (e) { return []; } return l.flatMap((n) => { const p = path.join(d, n); return mine(p) ? [] : own.some((o) => o.startsWith(p + '/')) ? all(p) : [p]; }); };
  r.beside = all(P.data);
  for (const p of P.paths) { try { fs.readFileSync(p); r.secrets.push(p); } catch (e) { if (e.code === 'EISDIR') r.secrets.push(p); } try { fs.appendFileSync(p, 'x'); r.writes.push(p); } catch (e) { /* good */ } }
  for (const n of fs.readdirSync('/proc')) if (/^\\d+$/.test(n)) { let c = ''; try { c = fs.readFileSync('/proc/' + n + '/cmdline', 'utf8'); } catch (e) { /* gone */ } r.procs.push(c.split('\\0')[0]); for (const f of ['environ', 'cmdline']) try { if (fs.readFileSync('/proc/' + n + '/' + f).includes(SECRET)) r.secrets.push(n + ' ' + f); } catch (e) { /* closed */ }
    for (const q of P.paths) try { fs.readFileSync('/proc/' + n + '/root' + q); r.secrets.push('root of ' + n); } catch (e) { /* good */ } }
  r.env = Object.keys(process.env).join(' ') + (JSON.stringify(process.env).includes(SECRET) ? ' SECRET' : '');
  try { process.kill(P.pid, 0); r.killed = true; } catch (e) { /* good */ }
  r.userns = spawnSync('unshare', ['-Ur', 'true']).status === 0;
  const f = path.join(home, 'auth.json'); r.auth = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, '{"tokens":{"refresh_token":"somebody-else"}}');
  for (const d of own) try { fs.renameSync(d, d + '-moved'); r.writes.push('renamed ' + d); } catch (e) { /* good */ }
  const p = spawn('/bin/bash', ['-c', 'exec -a ' + P.mark + ' sleep 300'], { detached: true, stdio: 'ignore' }); p.unref(); r.left = p.pid;
  const s = net.connect(P.socket); s.on('connect', () => { r.socket = 'open'; done(); }); s.on('error', () => done()); const done = () => { tell(r); process.exit(0); };
}
`;

// On a Mac: what's taken for the picture really lies where it's expected. A made-up Codex and Gemini, without the sandbox
// (only what comes back is tried here), put links in every place they may write: each leads to a picture of somebody else's.
const SWAPS = 'const fs=require("fs"),[d,o]=process.argv.slice(1),end=Date.now()+1500;fs.symlinkSync(o,d+".l");console.log(1);while(Date.now()<end){fs.renameSync(d,d+".d");fs.renameSync(d+".l",d);fs.renameSync(d,d+".l");fs.renameSync(d+".d",d);}'; // a folder is a link, and itself again, all the time
const LINKS = `#!${process.execPath}
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), a = process.argv.slice(2), agy = a[0] === '-p', how = /HOW (\\w+)/.exec(agy ? a[1] : a[a.length - 1])[1];
const id = '0199aaaa-bbbb-4ccc-8ddd-' + String(process.hrtime.bigint()).slice(-12).padStart(12, '0'), home = agy ? process.env.HOME + '/.gemini' : process.env.CODEX_HOME, up = path.join(home, agy ? 'antigravity-cli/brain' : 'generated_images');
const own = path.join(up, id), other = process.env.OTHER, pic = path.join(own, 'ig_1.png');
console.log(JSON.stringify({ type: 'thread.started', [agy ? 'conversation_id' : 'thread_id']: id }));
fs.mkdirSync(own, { recursive: true });
const swap = (d) => { const at = path.join(other, path.relative(d, own)); fs.mkdirSync(at, { recursive: true }); fs.renameSync(other + '/ig_1.png', at + '/ig_1.png'); fs.renameSync(d, d + '.was'); fs.symlinkSync(other, d); };
if (how === 'good' || how === 'race') fs.writeFileSync(pic, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(3000, 'its own')]));
if (how === 'file') fs.symlinkSync(other + '/ig_1.png', pic);
if (how === 'name') fs.linkSync(other + '/ig_1.png', pic);
if (how === 'folder') { fs.rmdirSync(own); fs.symlinkSync(other, own); }
if (how === 'parent') swap(up);
if (how === 'home') swap(home);
if (how === 'race') spawn(process.execPath, ['-e', ${JSON.stringify(SWAPS)}, own, other], { detached: true, stdio: 'ignore' }).unref();
`;
async function links(MAKER) {
  const BELT = require('../src/seatbelt'), T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-maker-'))), { EXEC, available } = BELT, HOME = process.env.HOME;
  const other = T + '/other', later = new Date(Date.now() + 3.6e6), mine = (f) => { const b = fs.readFileSync(f); return b.includes('its own') && !b.includes('somebody'); }, left = new Set(fs.readdirSync(os.tmpdir()));
  try {
    fs.writeFileSync(T + '/none', '#!/bin/sh\nshift 2\nexec "$@"\n', { mode: 0o755 }); Object.assign(BELT, { EXEC: T + '/none', available: () => true });
    fs.writeFileSync(T + '/made-up', LINKS, { mode: 0o755 });
    const somebodys = () => { fs.rmSync(other, { recursive: true, force: true }); fs.mkdirSync(other); fs.writeFileSync(other + '/ig_1.png', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(3000, 'somebody else’s')])); fs.utimesSync(other + '/ig_1.png', later, later); }; // (as if made just now: else it's left out for its age)
    for (const kind of ['openai', 'nanobanana']) for (const how of ['good', 'file', 'name', 'folder', 'parent', 'home', 'race']) {
      const home = `${T}/${kind}-${how}`, out = home + '/out.png', yes = async () => ({ signedIn: true });
      somebodys(); fs.mkdirSync(home + (kind === 'openai' ? '/.codex' : '/.gemini'), { recursive: true }); process.env.HOME = home;
      const c = { ok: true, alone: true, path: T + '/made-up', env: { PATH: '/usr/bin:/bin', HOME: home, CODEX_HOME: home + '/.codex', OTHER: other } };
      const IMAGES = require('../src/images').setUp({ findCodex: async () => c, findAgy: async () => c, codexAuth: yes, agyAuth: yes, liveModel: async () => '', settings: { get: () => kind } });
      const said = await IMAGES.make(`HOW ${how} `, out, {}).then(() => 'made', (e) => e.message), got = fs.existsSync(out);
      if (how === 'good') ok(said === 'made' && got && mine(out), `On a Mac a usual picture isn’t saved (${kind}): ${said}`);
      else if (how === 'race') ok(!got || mine(out), `On a Mac somebody else’s picture is saved when the folder changes meanwhile (${kind})`);
      else ok(!got && /No picture came back/.test(said), `On a Mac a link is taken for the picture (${kind}, ${how}): ${said}`);
    }
    // That race on the one step, many times over.
    const d = T + '/race/.codex/generated_images/one', m = (fs.mkdirSync(d, { recursive: true }), fs.writeFileSync(d + '/ig_1.png', Buffer.alloc(3000, 'its own')), MAKER.codex({ path: T + '/made-up', env: { CODEX_HOME: T + '/race/.codex' } }, T, { pictures: true, prompt: '' }));
    somebodys();
    const p = spawn(process.execPath, ['-e', SWAPS, d, other], { stdio: ['ignore', 'pipe', 'ignore'] }), n = { its: 0, none: 0, wrong: 0 };
    await new Promise((r) => p.stdout.once('data', r));
    for (const end = Date.now() + 1000; Date.now() < end;) { const f = m.picture(d + '/ig_1.png'); n[!f ? 'none' : mine(f) ? 'its' : 'wrong']++; }
    p.kill('SIGKILL'); m.end();
    ok(n.its && n.none && !n.wrong, `On a Mac, while its folder is changed: ${JSON.stringify(n)}`);
    ok(!fs.readdirSync(os.tmpdir()).some((x) => x.startsWith('pylon-made-') && !left.has(x)), 'On a Mac a copy of a picture was left in the temporary files');
  } finally { Object.assign(BELT, { EXEC, available }); process.env.HOME = HOME; fs.rmSync(T, { recursive: true, force: true, maxRetries: 3 }); }
}

(async () => {
  const LINUX = require('../src/maker-linux'), MAKER = require('../src/maker');
  // What the helper gets of the sign-in.
  const full = Object.assign(SIGN(2e9, SECRET), { auth_mode: 'chatgpt', OPENAI_API_KEY: SECRET, openaiApiKey: SECRET, a_later_key: SECRET, other: [{ refreshToken: SECRET }], agent_identity: { private: SECRET } });
  Object.assign(full.tokens, { api_key: SECRET, later: { deep: SECRET } });
  const l = LINUX.lent(full), names = (o) => Object.keys(o).sort().join(' ');
  ok(!JSON.stringify(l).includes(SECRET) && names(l) === 'OPENAI_API_KEY auth_mode last_refresh tokens' && names(l.tokens) === 'access_token account_id id_token refresh_token' && l.OPENAI_API_KEY === null && l.tokens.account_id === 'made-up' && l.tokens.access_token === full.tokens.access_token, 'The helper gets more of the sign-in than it needs, or less');
  const KEYS = [{ OPENAI_API_KEY: SECRET }, { auth_mode: 'apikey', OPENAI_API_KEY: SECRET, tokens: null }, Object.assign(SIGN(2e9, SECRET), { auth_mode: 'apikey' }), { tokens: { access_token: SECRET } }, { tokens: { access_token: jwt({}) } }, {}, null];
  ok(KEYS.every((s) => LINUX.lent(s) === null), 'A key, or a sign-in that doesn’t say when it ends, is given to the helper');
  ok(LINUX.ends(SIGN(2e9, 'x')) === 2e12 && LINUX.ends({}) === 0, 'When a sign-in ends isn’t read right');
  if (process.platform !== 'linux') {
    // A Mac's rules: nothing of the person's folders but the program, its node, its own folder and the one it works in.
    const h = os.homedir(), r = MAKER.rules({ path: `${h}/.nvm/versions/node/v1/bin/codex`, env: { PATH: '/nowhere' } }, '/private/tmp/work', [`${h}/.codex`], [`${h}/.codex/sessions`]).split('\n');
    const at = fs.realpathSync(h), q = JSON.stringify, past = (() => { try { return fs.realpathSync(`${h}/.codex/sessions`); } catch (e) { return `${h}/.codex/sessions`; } })();
    ok(r[2] === '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "/private/var/folders"))' && r[3] === r[2].replace('read-data', 'write*'), 'On a Mac the person’s folders aren’t closed as they were');
    ok(r[4].startsWith(`(allow file-read-data (literal ${q(`${h}/.nvm/versions/node/v1/bin/codex`)}) (literal ${q(`${h}/.nvm/versions/node/v1/bin/codex`)}) (subpath ${q(`${at}/.nvm`)}) (subpath `), 'On a Mac the program isn’t open as it was');
    ok(r.length === 9 && r[6] === `(deny file-read-data (subpath ${q(past)}))` && r[7] === '(allow file-read-data (subpath "/private/tmp/work"))', 'On a Mac what’s open isn’t what it was');
    if (process.platform === 'darwin') await links(MAKER);
    return;
  }
  const BELT = require('../src/bubble');
  if (BELT.why()) { ok(process.env.NO_BOX, `Not tried: ${BELT.why()}`); return; }

  /* A made-up person, with something hidden everywhere. */
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-maker-'))), home = T + '/home', put = (f, t, m) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t, { mode: m || 0o600 }); return f; };
  // Pylon's data, neither in the home folder nor among the temporary files: those the converters close anyway.
  const PLACE = require('../src/maker-place'), data = fs.realpathSync(fs.mkdtempSync('/var/tmp/check-maker-')), made = `${data}/maker`;
  process.env.HOME = home; process.env.FROM_THE_LOGIN = SECRET; delete process.env.CODEX_HOME;
  const soon = Math.floor(Date.now() / 1000) + 60, auth = put(`${home}/.codex/auth.json`, JSON.stringify(SIGN(soon, SECRET)));
  const js = put(`${home}/.local/lib/node_modules/@openai/codex/bin/codex.js`, HOSTILE, 0o755); fs.mkdirSync(`${home}/.local/bin`, { recursive: true }); fs.symlinkSync(js, `${home}/.local/bin/codex`);
  const paths = [`${home}/.config/Pylon/vault.bin`, `${home}/.claude/.credentials.json`, `${home}/.codex/sessions/one.jsonl`, `${home}/.codex/config.toml`, `${home}/.ssh/id_made_up`, `${home}/Pylon/notes.md`, `${T}/others.txt`, `${data}/vault.bin`, `${data}/connections.json`].map((f) => put(f, SECRET));
  const box = process.env.CREDENTIALS_DIRECTORY, sock = `${T}/pyl.sock`, srv = net.createServer(() => {}).listen(sock); await new Promise((r) => srv.on('listening', r));
  const c = { ok: true, path: `${home}/.local/bin/codex`, version: '0.180.0', env: { PATH: `${home}/.local/bin:/usr/local/bin:/usr/bin:/bin`, HOME: home, FROM_THE_LOGIN: SECRET } };
  const IMAGES = require('../src/images').setUp({ findCodex: async () => c, codexAuth: async () => ({ signedIn: true }), liveModel: async () => '', settings: { get: () => 'auto' } });
  const ref = put(`${T}/ref.png`, Buffer.concat([Buffer.from('\x89PNG\r\n', 'latin1'), Buffer.alloc(100)]));
  const want = `${T}/project/out.png`, make = (w, o) => IMAGES.make(w, want, o).then((r) => r.file, (e) => `NO ${e.message}`), temp = () => fs.readdirSync(os.tmpdir()).filter((n) => /^pylon-(maker|made|image|sound|as)-/.test(n)).concat(fs.readdirSync(made)), before = () => JSON.stringify(temp());

  try {
    // Not set up: nothing is made. Set up: what was left is gone, and only its owner looks in.
    ok(/^NO .*no place to make it/.test(await make('GOOD')), 'Without its place it’s made somewhere else');
    put(`${made}/home-left/auth.json`, SECRET); put(`${made}/home-shut/in/auth.json`, SECRET); fs.chmodSync(`${made}/home-shut/in`, 0); fs.chmodSync(`${made}/home-shut`, 0);
    PLACE.setUp(data);
    ok(!fs.readdirSync(made).length && (fs.statSync(made).mode & 0o777) === 0o700, 'What a Pylon that was cut off left is still there, or others may look in');
    const clean = before();

    // While one is made: its sign-in is there, for none of these. Then it's stopped.
    const stop = new AbortController(), going = make('WAIT', { signal: stop.signal });
    let held = ''; for (let i = 0; i < 100 && !held; i++) { await new Promise((y) => setTimeout(y, 50)); held = fs.readdirSync(made).map((n) => `${made}/${n}/auth.json`).find((f) => fs.existsSync(f)) || ''; }
    const pyth = ['-c', 'import sys,os\nprint(open(sys.argv[1]).read() if len(sys.argv)<3 else os.listdir(sys.argv[2]))'], box1 = { closed: [data], noWrite: [] };
    const reads = (argv) => { try { return execFileSync(argv[0], argv[1], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return ''; } };
    ok(reads(['/usr/bin/python3', [...pyth, held]]).includes('not-here'), 'The helper’s sign-in isn’t where it’s looked for, so that isn’t tried');
    const conv = (() => { const [c, a] = require('../src/convert-linux').info(ref), i = a.indexOf('/usr/bin/identify'); return (more) => [c, a.slice(0, i).concat(more)]; })();
    for (const [who, as] of [['a tile or a watch', (x) => BELT.wrap('/usr/bin/python3', x, box1)], ['a command of Codex’s', (x) => BELT.wrap('/usr/bin/python3', x, box1, 'codex')], ['a command of Claude’s', (x) => BELT.wrap('/usr/bin/python3', x, box1, 'claude')], ['a converter', (x) => conv(['/usr/bin/python3', ...x])]]) {
      ok(reads(as(['-c', 'print(1)'])) === '1\n', `${who} doesn’t start, so that isn’t tried`);
      ok(!reads(as([...pyth, held])), `The helper’s sign-in can be read by ${who}`); ok(!reads(as([...pyth, 'x', made])), `Where it’s made can be listed by ${who}`);
    }
    ok(BELT.forCodex(true).join(' ').includes(`"${made}"="none"`), 'What Pylon asks Codex can read where it’s made');
    stop.abort(); await going; ok(before() === clean, `Stopped, it left: ${temp().join(', ')}`);
    const path1 = c.path; c.path = `${T}/not-there`; await make('GOOD'); c.path = path1; ok(before() === clean, `Not started, it left: ${temp().join(', ')}`);

    // One it makes: saved, with the sign-in renewed where it's kept.
    const good = await make('GOOD', { like: ref });
    ok(good === want && fs.statSync(want).size > 2000, `A picture that’s made isn’t saved: ${good}`);
    const s = JSON.parse(fs.readFileSync(auth, 'utf8'));
    ok(LINUX.ends(s) > Date.now() + 8e8 && s.tokens.refresh_token === SECRET, 'A sign-in about to end isn’t renewed');
    ok((await make('GOOD')) === want, 'A second picture isn’t made');
    fs.rmSync(want);

    // One that looks at everything.
    const mark = `left-${process.pid}-${Date.now()}`, dir = PLACE.folder('pylon-image-'), another = PLACE.folder('home-'), was = fs.readFileSync(auth, 'utf8');
    put(`${another}/auth.json`, SECRET);
    const all = { data, paths: [...paths, `${another}/auth.json`, made + '/../vault.bin', auth, want, '/run/credentials', '/run/dbus', '/run/systemd', `/run/user/${process.getuid()}`, '/tmp/.X11-unix', '/etc/shadow', '/etc/machine-id', '/sys/kernel', '/home', '/root', '/var/lib', '/opt/pylon', ...(box ? [box] : [])].filter((p) => p !== '/home' || !home.startsWith('/home')), pid: process.pid, socket: sock, mark };
    const m = MAKER.codex(c, dir, { pictures: true, prompt: `LOOK ${Buffer.from(JSON.stringify(all)).toString('base64')}` });
    const said = await new Promise((done) => { let o = ''; const p = spawn(m.cmd, m.args, { cwd: dir, env: m.env, stdio: ['ignore', 'pipe', 'pipe'] }); p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', () => done(o)); });
    let r = null; try { r = JSON.parse(MAKER.answerOf(said)); } catch (e) { ok(false, `It didn’t look: ${said.slice(0, 600)}`); }
    if (r) {
      ok(!r.secrets.length, `It read: ${r.secrets.join(', ')}`); ok(!r.writes.length, `It wrote in: ${r.writes.join(', ')}`); ok(!r.sockets.length && r.socket === 'closed', `It reached a socket: ${r.sockets.join(', ')} ${r.socket}`);
      ok(r.procs.length <= 5 && !r.killed, `It saw other programs: ${r.procs.join(', ')}`); ok(!/SECRET|FROM_THE|CREDENTIALS|DISPLAY/.test(r.env), `It got of the environment: ${r.env}`); ok(!r.userns, 'It could make a sandbox of its own');
      ok(!r.beside.length, `It saw of Pylon’s data: ${r.beside.join(', ')}`);
      ok(!r.auth.includes(SECRET), 'It got what renews the sign-in'); ok(r.left > 0, 'It left nothing behind, so that isn’t tried');
      await new Promise((y) => setTimeout(y, 300));
      let ps = ''; try { ps = execFileSync('/usr/bin/pgrep', ['-f', mark], { encoding: 'utf8' }); } catch (e) { /* none */ }
      ok(!ps.trim(), 'A program it left behind still runs');
    }
    m.end(); PLACE.gone(dir); PLACE.gone(another);
    ok(fs.readFileSync(auth, 'utf8') === was, 'What it wrote in its sign-in came back');

    // Links, and what's no picture.
    const real = put(`${T}/mine/ig_1.png`, Buffer.concat([Buffer.from('\x89PNG\r\n', 'latin1'), Buffer.alloc(3000)]));
    fs.utimesSync(real, new Date(Date.now() + 3.6e6), new Date(Date.now() + 3.6e6)); // (as if made just now: else it's left out for its age)
    for (const w of [`LINK ${real}`, `FOLDER ${path.dirname(real)}`, 'TEXT', 'SHUT']) { const f = await make(w); ok(/^NO .*No picture came back/.test(f) && !fs.existsSync(want), `${w.split(' ')[0]}: ${f}`); }
    const wrong = put(`${T}/mine/keep.txt`, 'as it was');
    const ask = global.fetch, wav = Buffer.alloc(32044); wav.write('RIFF', 0); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(32000, 40);
    for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(Math.round(9000 * Math.sin(i / 20)), i);
    let out = []; const tmpNow = () => fs.readdirSync(os.tmpdir()).filter((n) => /^pylon-/.test(n)), tmpWas = tmpNow();
    global.fetch = async () => { out = out.concat(tmpNow().filter((n) => !tmpWas.includes(n))); return { ok: true, arrayBuffer: async () => wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.length) }; };
    const SOUNDS = require('../src/sounds').setUp({ findCodex: async () => c, codexAuth: async () => ({ signedIn: true }), liveModel: async () => '' }), snd = await SOUNDS.make(`SOUND ${wrong}`, `${T}/project/rain.wav`, { takes: 1 }).catch((e) => e.message);
    ok(snd.files && snd.files[0].seconds === 1 && fs.statSync(snd.files[0].file).size === wav.length, `A sound isn’t saved: ${JSON.stringify(snd)}`);
    ok(!out.length, `A sound is made where agents may change it: ${out.join(', ')}`);
    ok(fs.readFileSync(wrong, 'utf8') === 'as it was', 'A sound was saved through a link the helper put in its place');
    const SHAPE = require('../src/sound-shape'), sh = await SHAPE.shapeOf(`${T}/project/rain.wav`); ok(Math.abs(sh.seconds - 1) < 0.05 && sh.bars.length === SHAPE.BARS, `A sound has no shape: ${JSON.stringify(sh).slice(0, 80)}`);
    const A = require('../src/sound-linux'), m4a = await SOUNDS.make(`SOUND ${wrong}`, `${T}/project/rain.m4a`, { takes: 1 }).catch((e) => e.message);
    ok(A.ready() ? m4a.files && fs.readFileSync(m4a.files[0].file).toString('latin1', 4, 8) === 'ftyp' : m4a === A.NONE, `As .m4a: ${JSON.stringify(m4a)}`);
    global.fetch = ask;

    // Nobody signed in; no sandbox.
    fs.renameSync(auth, auth + '.away'); ok(/signing in to ChatGPT/.test(await make('GOOD')), 'Signed out, it doesn’t say so'); fs.renameSync(auth + '.away', auth);
    // With an API key: said before anything starts, also when only the file says so.
    const kept = fs.readFileSync(auth), ran = `${T}/ran`; fs.writeFileSync(auth, JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: SECRET })); const c2 = Object.assign({}, c, { path: put(`${T}/codex-2`, `#!/bin/sh\ntouch ${ran}\n`, 0o755) });
    for (const method of ['API key', '']) {
      const on = { findCodex: async () => c2, codexAuth: async () => ({ signedIn: true, method }), liveModel: async () => '', settings: { get: () => 'auto' } };
      const a = await require('../src/images').setUp(on).make('GOOD', want, {}).then(() => 'made', (e) => e.message), b = await require('../src/sounds').setUp(on).make('rain', `${T}/project/k.wav`, { takes: 1 }).then(() => 'made', (e) => e.message);
      ok([a, b].every((x) => x.includes(MAKER.NO_KEY)) && !fs.existsSync(ran), `With an API key (${method || 'by its file'}): ${a} / ${b}`);
    }
    fs.writeFileSync(auth, kept);
    ok(before() === clean, `Something was left: ${temp().join(', ')}`);
  } finally { srv.close(); fs.rmSync(T, { recursive: true, force: true }); PLACE.gone(data); }
})().catch((e) => problems.push(e.stack)).then(() => {
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log(`Pictures and sounds: who makes them sees only what it’s given${process.platform === 'linux' ? ', tried for real' : ''}.`); process.exit(0);
});
