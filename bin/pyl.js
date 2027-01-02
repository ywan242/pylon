'use strict';
// pyl: send one command to the running Pylon and print its answer. Pylon holds the
// sign-ins and asks the user when it needs to, so a command can wait (for an approval, or for the
// user to sign in) before it answers. PYL_AGENT names the agent; PYL_TASK ties it to a task.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.PYLON_DATA_DIR || (process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Pylon')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || os.homedir(), 'Pylon')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Pylon'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Where Pylon listens: PYL_CONNECT when Pylon gave it (its tasks run in a sandbox that can't read
// Pylon's data folder), else Pylon's connect.json.
// A task that names another Pylon (PYLON_DATA_DIR: its test copy) gets that one or nothing: what's
// meant for a test must never land in the user's own.
const conf = () => {
  let given = null;
  try { given = JSON.parse(process.env.PYL_CONNECT || 'null'); } catch (e) { /* the file, then */ }
  const other = !!given && !!process.env.PYLON_DATA_DIR && path.resolve(given.data || '/') !== path.resolve(DATA);
  if (given && !other) return given;
  // (Its socket is closed to this task's sandbox; its port isn't.)
  if (other) { try { return Object.assign(JSON.parse(fs.readFileSync(path.join(DATA, 'connect.json'), 'utf8')), { sock: '' }); } catch (e) { return null; } }
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'connect.json'), 'utf8')); } catch (e) { return null; }
};

// Who is asking: the agent says so, or we guess from the parent process.
function agent() {
  if (process.env.PYL_AGENT) return process.env.PYL_AGENT;
  if (process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT) return 'Claude Code';
  if (process.env.CODEX_SANDBOX || process.env.CODEX_HOME || process.env.CODEX_MANAGED_BY_NPM) return 'Codex';
  if (process.env.CURSOR_TRACE_ID) return 'Cursor';
  return 'Terminal';
}

// What Pylon answered: its words (out), an exit code, or a run to start. Anything else is no answer to the
// command: a refusal by the door before it (a key it doesn't know, too much sent), or nothing. Said, and a failure:
// an agent that gets silence and exit 0 takes it for done.
function answerOf(status, raw) {
  let r = null;
  try { r = JSON.parse(raw); } catch (e) { return { out: `Pylon answered HTTP ${status}.`, code: 1 }; }
  if (r && (typeof r.out === 'string' || typeof r.code === 'number' || r.run || r.nofn)) return r;
  if (status === 401) return { out: process.env.PYL_TASK ? 'Pylon doesn’t know this task’s key, so the command wasn’t run. The key was made before Pylon last opened, or for another Pylon. Trying again won’t help: say so, and end your turn.' : 'Pylon doesn’t know this key, so the command wasn’t run. Run it again: it reads the key anew each time.', code: 77 };
  const why = String((r && r.error) || '').trim().replace(/[.]$/, '');
  return status === 200 ? { out: `Pylon gave no answer to this command${why ? `: ${why}` : ''}. Look whether it was done before you run it again.`, code: 1 } : { out: `Pylon refused this command${why ? `: ${why}` : ''} (HTTP ${status}). It wasn’t run.`, code: 77 };
}
// Pylon couldn't be reached, or it went away in the middle of a command (cut), which may have been done.
function unreached(e) {
  process.stderr.write(e.cut ? 'pyl: Pylon closed before it answered. The command may or may not have been done: look before you run it again.\n' : `pyl: can’t reach Pylon (${e.message}). Open it and try again.\n`);
  process.exit(69);
}

// An agent works on while Pylon restarts (src/holder.js), and so does its command: it waits for Pylon to be back, and asks
// again with the same number, by which Pylon knows what it did already (src/did.js). AWAY: how long it waits. A hook has
// less time, and says nothing when it's over (its program goes on without).
const AWAY = Number(process.env.PYL_AWAY) || 120000;
const given = () => { try { return JSON.parse(process.env.PYL_CONNECT || 'null'); } catch (e) { return null; } };
const mine = () => { const g = given(); return !!(process.env.PYL_TASK && g && g.sock && (!process.env.PYLON_DATA_DIR || path.resolve(g.data || '/') === path.resolve(DATA))); };
async function post(body, away = AWAY) {
  if (!mine()) return once(body);
  const b = Object.assign({ n: require('crypto').randomUUID() }, body);
  let since = 0, said = false, cut = false;
  for (;;) {
    let e;
    try {
      // Cut off in the middle: asked again only of a Pylon that knows its commands by number.
      if (cut && !(await once({ argv: ['ping'], task: b.task })).numbers) throw Object.assign(new Error('it closed'), { cut: true, end: true });
      const r = await once(b);
      if (!r.again) return r;
      e = Object.assign(new Error('it is restarting'), { down: true });
    } catch (x) { e = x; }
    if (e.end || !(e.down || e.cut)) throw e;
    cut = cut || !!e.cut;
    since = since || Date.now();
    if (Date.now() - since > away) throw Object.assign(e, cut ? { cut: true, down: false } : { down: true });
    if (!said && Date.now() - since > 3000 && away === AWAY) { said = true; process.stderr.write('pyl: Pylon is restarting. This waits for it, and goes on.\n'); }
    await sleep(300);
  }
}

// Plain http, not fetch: fetch gives up after 5 minutes without an answer, and a command can
// wait much longer than that for the user.
function once(body) {
  const c = conf();
  if (!c || !c.token) return Promise.reject(Object.assign(new Error('not set up'), { down: true }));
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    // The socket when there is one: inside a task's sandbox it's the only way to Pylon.
    const at = c.sock && (mine() || fs.existsSync(c.sock)) ? { socketPath: c.sock } : { host: '127.0.0.1', port: c.livePort || c.port };
    const req = http.request(Object.assign(at, { path: '/pyl', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), Authorization: 'Bearer ' + c.token, 'X-Pyl-Progress': '1' } }), (res) => {
      let raw = '';
      res.setEncoding('utf8');
      // "# …" lines come first while the command waits on the user; the answer (JSON) comes last.
      res.on('data', (d) => {
        raw += d;
        let nl;
        while (raw.startsWith('# ') && (nl = raw.indexOf('\n')) >= 0) { process.stderr.write('pyl: ' + raw.slice(2, nl) + '\n'); raw = raw.slice(nl + 1); }
      });
      res.on('end', () => resolve(answerOf(res.statusCode, raw)));
      // (Without these nothing settles: node then ends by itself, with exit 0.)
      const cut = () => reject(Object.assign(new Error('it closed'), { cut: true }));
      res.on('error', cut); res.on('aborted', cut); res.on('close', () => { if (!res.complete) cut(); });
    });
    // Not there: it can be started, and the command sent. Hung up on: the command may have been taken, so it isn't sent again.
    req.on('error', (e) => { if (/ECONNREFUSED|ENOENT/.test(e.code || '')) e.down = true; else if (e.syscall !== 'connect') e.cut = true; reject(e); });
    req.end(data);
  });
}

async function launch() {
  // Only the user's own terminal starts it. An agent's shell is closed off, so a Pylon started there
  // crashes at once (macOS then asks the user to reopen it), and a test copy is its agent's to start.
  if (process.env.PYLON_DATA_DIR || Object.keys(process.env).some((k) => /^PYL_/.test(k))) return false;
  // Pylon.app when it's installed (npm run app): the same code, under its own name, so the
  // Keychain knows it. Else this checkout's Electron.
  const apps = [path.join(os.homedir(), 'Applications', 'Pylon.app'), '/Applications/Pylon.app'].filter((a) => fs.existsSync(a));
  if (apps.length) {
    process.stderr.write('pyl: Pylon isn’t open; starting it…\n');
    spawn('/usr/bin/open', ['-g', apps[0]], { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 60; i++) { await sleep(500); try { await post({ argv: ['ping'] }); return true; } catch (e) { /* not yet */ } }
    return false;
  }
  const dist = path.join(ROOT, 'node_modules', 'electron', 'dist');
  const bin = [path.join(dist, 'Electron.app', 'Contents', 'MacOS', 'Electron'), path.join(dist, 'electron')].find((f) => fs.existsSync(f));
  if (!bin) return false;
  process.stderr.write('pyl: Pylon isn’t open; starting it…\n');
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  spawn(bin, [ROOT], { cwd: ROOT, env, detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) { await sleep(500); try { await post({ argv: ['ping'] }); return true; } catch (e) { /* not yet */ } }
  return false;
}

// pyl run <conn>[,<conn>…] <script|command …> and pyl call <conn> <function> [args…]: Pylon
// gives the run a key and PYL_URL (see pylon.js); the script runs here, as the caller's own
// process (their folder, their sandbox), and Pylon hears when it ends.
const RUNNERS = { '.py': 'python3', '.js': 'node', '.mjs': 'node', '.cjs': 'node', '.sh': 'bash', '.rb': 'ruby', '.ts': 'npx tsx' };
function commandFor(args) {
  const first = args[0] || '';
  const ext = path.extname(first);
  // A script file by its kind (python3 x.py), unless the caller named the program itself.
  if (ext === '.py' && fs.existsSync(first)) return ['python3', ...require('../src/python-own.js').own(first, args.slice(1))];
  if (RUNNERS[ext] && fs.existsSync(first)) return [...RUNNERS[ext].split(' '), ...args];
  return args;
}
async function runScript(argv, body, capture) {
  const call = argv[0] === 'call';
  let cmd;
  if (call) {
    if (!argv[2]) return false; // pyl call <conn>: the list, from Pylon
    body.argv = ['call-start', argv[1], argv[2]];
  } else {
    const dash = argv.slice(2)[0] === '--';
    const rest = dash ? argv.slice(3) : argv.slice(2);
    if (argv[1] && /^(help|--help|-h)$/.test(argv[1])) return false; // pyl run help: from Pylon
    if (!argv[1]) { process.stderr.write('pyl run <conn>[,<conn>…] <script.py|script.js|command …>, or pyl run <conn> <function>\n'); process.exit(64); }
    if (!rest.length) { body.argv = ['call', argv[1]]; return false; } // pyl run <conn>: its functions
    // pyl run <conn> <name>: one of the connection's functions, when it keeps one by that name;
    // otherwise a script or a command, as before.
    if (!dash && !argv[1].includes(',') && /^[\w.-]+$/.test(rest[0]) && !fs.existsSync(rest[0])) {
      const f = await post(Object.assign({}, body, { argv: ['call-start', argv[1], rest[0]] }));
      if (f.run) return runWith(body, f, [...f.run.cmd, ...rest.slice(1)], capture);
      if (!f.nofn) { const out = String(f.out || 'Pylon didn’t start the run.'); process.stderr.write(out.endsWith('\n') ? out : out + '\n'); process.exit(f.code || 1); }
    }
    cmd = commandFor(rest);
    body.argv = ['run-start', argv[1], ...rest];
  }
  const r = await post(body);
  if (!r.run) { const out = String(r.out || 'Pylon didn’t start the run.'); process.stderr.write(out.endsWith('\n') ? out : out + '\n'); process.exit(r.code || 1); }
  if (call) cmd = [...r.run.cmd, ...argv.slice(3)];
  return runWith(body, r, cmd, capture);
}
// An agent's script goes on while Pylon restarts, as the agent does. Its calls go to a small server here, which passes them on
// and waits for Pylon to be back. One that changes something has a number, so it's never made twice: cut off in the middle, it's
// asked for again, and Pylon says when it had begun (409).
// → its environment, with this address in place of Pylon's.
async function callsOf(env) {
  if (!mine()) return env;
  const c = given(), READS = /^(GET|HEAD|OPTIONS)$/;
  const pass = (q, body) => new Promise((resolve, reject) => {
    const req = http.request({ socketPath: c.sock, path: q.url, method: q.method, headers: Object.assign({}, q.headers, { host: '127.0.0.1', 'x-pyl-waits': '1' }, q.n ? { 'x-pyl-call': q.n } : {}), agent: false }, (res) => {
      const parts = [], cut = () => reject(Object.assign(new Error('it closed'), { cut: true }));
      res.on('data', (d) => parts.push(d));
      res.on('end', () => (res.complete ? resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }) : cut()));
      res.on('error', cut); res.on('aborted', cut);
    });
    q.gone = () => req.destroy();
    req.on('error', (e) => { if (e.syscall !== 'connect') e.cut = true; reject(e); });
    req.end(body);
  });
  const server = http.createServer(async (q, a) => {
    const parts = [];
    try { for await (const d of q) parts.push(d); } catch (e) { return; }
    let gone = false, since = 0, cut = false;
    if (!READS.test(q.method)) q.n = require('crypto').randomUUID();
    a.on('close', () => { if (!a.writableEnded) { gone = true; if (q.gone) q.gone(); } }); // the script gave up on it
    const say = (status, error) => { a.writeHead(status, { 'content-type': 'application/json' }); a.end(JSON.stringify({ error })); };
    for (;;) {
      let why = 'it is restarting';
      try {
        const r = await pass(q, Buffer.concat(parts));
        if (!r.headers['x-pyl-again']) { delete r.headers['transfer-encoding']; a.writeHead(r.status, r.headers); a.end(r.body); return; }
      } catch (e) {
        if (gone) return;
        why = e.message; cut = cut || (!!e.cut && !!q.n);
      }
      if (gone) return;
      since = since || Date.now();
      if (Date.now() - since > AWAY) return say(503, `Can’t reach Pylon (${why}). ${cut ? 'This call may or may not have been made.' : 'This call wasn’t made.'}`);
      await sleep(300);
    }
  });
  server.requestTimeout = 0; server.headersTimeout = 0; server.timeout = 0;
  // (A sandbox that allows no server: the script calls Pylon itself.)
  const port = await new Promise((ok) => { server.on('error', () => ok(0)); server.listen(0, '127.0.0.1', () => ok(server.address().port)); });
  server.unref();
  return !port ? env : Object.fromEntries(Object.entries(env).map(([k, v]) => [k, /^PYL_URL/.test(k) ? String(v).replace(/^http:\/\/[^/]+/, `http://127.0.0.1:${port}`) : v]));
}
async function runWith(body, r, cmd, capture) {
  const env = Object.assign({}, process.env, await callsOf(r.run.env));
  // capture (--until): its output is kept to look in, and shown only at the end.
  const child = spawn(cmd[0], cmd.slice(1), { stdio: capture ? ['inherit', 'pipe', 'pipe'] : 'inherit', env });
  let out = '';
  if (capture) for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out = (out + d).slice(-200000); });
  // A stop (Ctrl-C, a tool's timeout) is passed on to it. Under --until, runUntil's own handlers do
  // that, once, and end the whole loop.
  if (capture) current = child;
  else for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
  const code = await new Promise((resolve) => {
    child.on('error', (e) => { process.stderr.write(`pyl: couldn’t start ${cmd[0]}: ${e.message}\n`); resolve(127); });
    child.on('exit', (c, sig) => resolve(typeof c === 'number' ? c : sig ? 128 + (os.constants.signals[sig] || 1) : 1));
  });
  try { const e = await post(Object.assign({}, body, { argv: ['run-end', r.run.key, String(code)] })); if (e && e.out) process.stderr.write(e.out + '\n'); } catch (e) { /* the key runs out by itself */ }
  if (capture) { current = null; return { code, out }; }
  process.exit(code);
}
// pyl run … --until "<text>" [--every 30s] [--for 9m]: the same run again until its output has the
// text, instead of a shell loop with sleep. Only pyl's own words count (before a lone --).
const ms = (v) => { const m = /^(\d+(?:\.\d+)?)\s*(s|m|h)?$/.exec(String(v || '').trim()); return m ? Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5 }[m[2] || 's'] : 0; };
function takeUntil(argv) {
  const end = argv.indexOf('--'), head = end < 0 ? argv : argv.slice(0, end), tail = end < 0 ? [] : argv.slice(end);
  const o = {}, keep = [];
  for (let i = 0; i < head.length; i++) {
    const m = /^--(until|every|for)$/.exec(head[i]);
    if (m && i + 1 < head.length) { o[m[1]] = head[++i]; continue; }
    keep.push(head[i]);
  }
  if (o.until === undefined) return null;
  if ((o.every && !ms(o.every)) || (o.for && !ms(o.for))) { process.stderr.write('--every and --for take a time: 30s, 5m, 2h\n'); process.exit(64); }
  return { until: o.until, every: Math.max(5000, ms(o.every) || 30000), for: Math.min(12 * 36e5, ms(o.for) || 9 * 6e4), argv: keep.concat(tail) };
}
let current = null; // --until: the run going now
async function runUntil(u, body) {
  const started = Date.now();
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { if (current) current.kill(sig); process.exit(128 + (os.constants.signals[sig] || 1)); });
  for (let n = 1; ; n++) {
    const r = await runScript(u.argv, Object.assign({}, body), true);
    if (r === false) { process.stderr.write('--until is for a run: pyl run <conn> <function|script> --until "<text>"\n'); process.exit(64); }
    if (r.out.includes(u.until)) { process.stdout.write(r.out); process.stdout.write(`\n(Seen “${u.until}” on run ${n}, after ${Math.round((Date.now() - started) / 1000)} s.)\n`); process.exit(r.code); }
    if (Date.now() - started + u.every > u.for) {
      process.stderr.write(`${r.out.slice(-4000)}\nNot seen “${u.until}” in ${n} runs over ${Date.now() - started < 120000 ? Math.round((Date.now() - started) / 1000) + ' s' : Math.round((Date.now() - started) / 60000) + ' min'} (the last one's output is above).\n`);
      process.exit(1);
    }
    await sleep(u.every);
  }
}

// pyl agents message … --file <path> (and pyl tasks message, as it was): the files are read here, in the caller's
// own process and sandbox, and their contents sent. Pylon opens no path an agent names, so an agent
// can send only what it can read itself. --attach takes a file too, or the name of a design, a note or
// a sheet, which Pylon finds in the agent's workspace.
const SEND_MAX = 20 * 1024 * 1024, SEND_FILES = 10;
function takeFiles(argv, not = 'Nothing was sent.', most = SEND_FILES, total = 0) {
  const rest = [], files = [], attach = [];
  const stop = (why) => { process.stderr.write(`pyl: ${why}\n`); process.exit(64); };
  for (let i = 0; i < argv.length; i++) {
    const eq = /^--(file|attach)=([\s\S]*)$/.exec(argv[i]);
    if (argv[i] !== '--file' && argv[i] !== '--attach' && !eq) { rest.push(argv[i]); continue; }
    const any = eq ? eq[1] === 'attach' : argv[i] === '--attach';
    const given = eq ? eq[2] : argv[++i];
    if (!given) stop(any ? '--attach needs a name or a path: --attach "<design, note, sheet>" or --attach <picture or file>' : '--file needs a path: --file <picture or file>');
    const f = path.resolve(given.replace(/^~(?=$|\/)/, os.homedir()));
    if (any) {
      let st = null;
      try { st = fs.statSync(f); } catch (e) { /* a name, or a path that's wrong (said below) */ }
      const pathLike = /^(~|\.{0,2})\//.test(given);
      if (/^(designs?|notes?|sheets?):/i.test(given) || (!st && !pathLike) || (st && st.isDirectory())) { attach.push(st && pathLike ? f : given); continue; }
    }
    let data;
    try {
      const st = fs.statSync(f);
      if (!st.isFile()) stop(`${given} isn’t a file. ${not}`);
      total += st.size;
      if (total > SEND_MAX) stop(`The files are over 20 MB together. ${not}`);
      data = fs.readFileSync(f);
    } catch (e) { stop(`Can’t read ${given}: ${e.code === 'ENOENT' ? 'there’s no such file' : e.code === 'EPERM' || e.code === 'EACCES' ? 'it’s closed to you' : e.message}. ${not}`); }
    files.push({ name: path.basename(f), data: data.toString('base64') });
    if (files.length > SEND_FILES) stop(`At most ${SEND_FILES} files in a message. ${not}`);
  }
  if (files.length + attach.length > most) stop(`Attach the one thing it’s about. ${not}`);
  return { rest, files, attach };
}

// pyl ask … --option "<answer>|<note>|<picture>": each answer's picture, read here too, in the caller's own
// sandbox. Two parts, the last of them a picture that's there: no note. → the words without it, the pictures by answer.
const PICTURE = /\.(png|jpe?g|webp|heic|gif|bmp|tiff?)$/i;
function takePictures(argv) {
  const rest = [], pics = [];
  let n = 0, total = 0;
  const not = 'The user wasn’t asked.', stop = (why) => { process.stderr.write(`pyl: ${why} ${not}\n`); process.exit(64); };
  for (let i = 0; i < argv.length; i++) {
    const m = /^(--option|-o)(?:=([\s\S]*))?$/.exec(argv[i]);
    if (!m) { rest.push(argv[i]); continue; }
    let v = m[2] !== undefined ? m[2] : argv[++i];
    const parts = String(v || '').split('|'), last = parts[parts.length - 1].trim(), f = path.resolve(last.replace(/^~(?=$|\/)/, os.homedir()));
    if (parts.length > 1 && PICTURE.test(last) && (parts.length > 2 || fs.existsSync(f))) {
      let data;
      try { total += fs.statSync(f).size; if (total <= SEND_MAX) data = fs.readFileSync(f); } catch (e) { stop(`Can’t read the picture ${last}: ${e.code === 'ENOENT' ? 'there’s no such file' : e.code === 'EPERM' || e.code === 'EACCES' ? 'it’s closed to you' : e.message}.`); }
      if (!data) stop('The pictures are over 20 MB together.');
      pics.push({ n, name: path.basename(f), data: data.toString('base64') });
      v = parts.slice(0, -1).join('|');
    }
    n++;
    rest.push('--option'); if (v !== undefined) rest.push(v);
  }
  if (pics.length && pics.length !== n) stop('Give every answer a picture, or none of them.');
  return Object.assign(takeFiles(rest, not, 1, total), { pics });
}

// pyl agents new … --handover-file <path>: its words, read here. In a file made with the agent's own
// Write tool they never pass through the shell, where Claude Code's rules can take them for commands.
function takeHandover(argv) {
  const i = argv.findIndex((a) => /^--handover-file(=|$)/.test(a));
  if (i < 0) return argv;
  const eq = argv[i].includes('='), given = eq ? argv[i].slice(16) : argv[i + 1];
  const stop = (why) => { process.stderr.write(`pyl: ${why} No agent was made.\n`); process.exit(64); };
  if (!given || (!eq && /^--/.test(given))) stop('--handover-file needs a path: --handover-file handover.md.');
  let text = '';
  try { text = fs.readFileSync(path.resolve(given.replace(/^~(?=$|\/)/, os.homedir())), 'utf8').trim(); } catch (e) { stop(`Can’t read ${given}: ${e.code === 'ENOENT' ? 'there’s no such file' : e.code === 'EPERM' || e.code === 'EACCES' ? 'it’s closed to you' : e.message}.`); }
  if (!text) stop(`${given} is empty.`);
  return argv.slice(0, i).concat(['--handover', text], argv.slice(i + (eq ? 1 : 2)));
}

// Its errors are thrown away (2>/dev/null): a message for the agent, said there, would be lost, so it waits.
function quiet() { try { const a = fs.fstatSync(2), b = fs.statSync('/dev/null'); return a.isCharacterDevice() && a.rdev === b.rdev; } catch (e) { return false; } }

// (A try of its own: should it fail, the rest of the hook goes on.)
const SHUT = (ask, ...of) => { try { return require('../src/home-closed.js')[ask](...of); } catch (e) { return ''; } };
const said = (x) => process.stdout.write(x ? JSON.stringify({ hookSpecificOutput: x }) : '', () => process.exit(0));
// What a hook says to the agent, with more words added.
function also(out, more) {
  let j = { hookSpecificOutput: { hookEventName: 'PostToolUse' } };
  try { j = JSON.parse(out); } catch (e) { /* it said nothing */ }
  const s = j.hookSpecificOutput = j.hookSpecificOutput || { hookEventName: 'PostToolUse' };
  s.additionalContext = [more, s.additionalContext].filter(Boolean).join('\n\n');
  return JSON.stringify(j);
}

(async () => {
  const argv = process.argv.slice(2);
  let shut = '';
  if (argv[0] === 'agent' || argv[0] === 'task') argv[0] += 's'; // as pyl agents (pyl tasks: its older name)
  // pyl check-edits --hook: run by Claude Code's hooks, which say on stdin what the agent just did
  // (the tool, and the file it edited). Passed on as flags, so Pylon checks only that agent's edits.
  // pyl tasks inbox --hook: the same, to tell a subagent's step from the agent's own.
  if ((argv[0] === 'check-edits' || (argv[0] === 'tasks' && argv[1] === 'inbox')) && argv.includes('--hook')) {
    const raw = await new Promise((resolve) => {
      let s = '';
      const done = () => resolve(s);
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (d) => { s += d; });
      process.stdin.on('end', done);
      process.stdin.on('error', done);
      setTimeout(done, 2000);
    });
    try {
      const h = JSON.parse(raw || '{}');
      // Refused in the home folder (src/home-closed.js): what to do instead, said at once.
      const { command: did } = h.tool_input || {};
      if (h.hook_event_name === 'PreToolUse' && argv[0] === 'check-edits') {
        const no = SHUT('shutWrite', did);
        if (no) { said({ hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: no }); return; }
      }
      if (argv[0] === 'tasks' && /^PostToolUse/.test(h.hook_event_name || '')) {
        const back = [h.tool_response, h.error].filter(Boolean).map((x) => (typeof x === 'string' ? x : JSON.stringify(x).replace(/\\n/g, '\n'))).join('\n');
        shut = SHUT('shutCommand', Array.isArray(did) ? did.join(' ') : did, back);
        if (h.hook_event_name === 'PostToolUseFailure') { said(shut && { hookEventName: 'PostToolUseFailure', additionalContext: shut }); return; }
      }
      if (argv[0] === 'tasks') { if (h.agent_id) process.exit(0); const ti = h.tool_input || {}, f = ti.file_path || ti.notebook_path; if (f) argv.push('--path', path.resolve(h.cwd || process.cwd(), String(f))); throw null; } // a message for the task is its main agent's
      const ti = h.tool_input || {};
      if (h.hook_event_name) argv.push('--event', String(h.hook_event_name));
      if (h.tool_name) argv.push('--tool', String(h.tool_name));
      if (h.hook_event_name === 'PermissionRequest' && h.tool_name === 'Bash' && !ti.dangerouslyDisableSandbox) { // (runs in the sandbox)
        const { wide, asked } = require('../src/boxed.js');
        // ($TMPDIR in its command is Claude Code's own folder in the one it was given: src/own-temp.js)
        const own = process.env.CLAUDE_CODE_TMPDIR, at = Object.assign({ cwd: h.cwd || process.cwd() }, own ? { tmp: path.join(own, `claude-${process.getuid()}`) } : {});
        if (!asked(ti.command, at)) { const w = wide(ti.command, at); argv.push(...(w ? ['--wide', w.slice(0, 200)] : ['--boxed'])); }
      }
      if (/agents\.json/.test(ti.command || '')) argv.push('--team'); // (whose edit of it this is: src/projects-main.js, editedBy)
      if (h.tool_use_id) argv.push('--id', String(h.tool_use_id));
      for (const f of [ti.file_path, ti.notebook_path]) if (f) argv.push('--path', path.resolve(h.cwd || process.cwd(), String(f)));
    } catch (e) { /* no details: Pylon checks by time, as for other agents */ }
  }
  const body = { argv, agent: agent(), task: process.env.PYL_TASK || '', trigger: process.env.PYL_TRIGGER || '', crew: process.env.PYL_CREW || '', turn: process.env.PYL_TURN || '', cwd: process.cwd(), quiet: quiet() };
  if (((argv[0] === 'agents' || argv[0] === 'tasks') && /^(message|msg|say|reply)$/.test(argv[1] || '')) || (argv[0] === 'agents' && /^(new|add|create)$/.test(argv[1] || ''))) {
    const { rest, files, attach } = takeFiles(argv[0] === 'agents' && /^(new|add|create)$/.test(argv[1]) ? takeHandover(argv) : argv);
    body.argv = rest;
    if (files.length || attach.length) Object.assign(body, { files, attach });
  }
  if (argv[0] === 'ask') {
    const { rest, files, attach, pics } = takePictures(argv);
    body.argv = rest;
    if (files.length || attach.length || pics.length) Object.assign(body, { files, attach, pics });
  }
  const until = (argv[0] === 'run' || argv[0] === 'call') && takeUntil(argv);
  if (until) {
    try { await runUntil(until, body); } catch (e) { unreached(e); }
    return;
  }
  if (argv[0] === 'run' || argv[0] === 'call') {
    try { if ((await runScript(argv, body)) !== false) return; } catch (e) {
      if (!e.down || !(await launch())) unreached(e);
      if ((await runScript(argv, body)) !== false) return;
    }
  }
  let r;
  // (Its hook has far longer, for the word below that they're out, which waits for a Pylon that restarts.)
  if (argv[0] === 'tasks' && argv[1] === 'inbox' && argv.includes('--hook')) setTimeout(() => { if (!r) process.exit(0); }, 9000).unref();
  const hook = argv.includes('--hook') && (argv[0] === 'check-edits' || argv[0] === 'tasks');
  // (A message can't have come while Pylon is away; an answer to PermissionRequest is needed, or the command is refused.)
  const away = !hook ? AWAY : argv[0] === 'tasks' ? 1 : argv.includes('PermissionRequest') ? AWAY : argv.includes('PreToolUse') ? 6000 : 45000;
  try { r = await post(body, away); } catch (e) {
    if (hook && mine() && (e.down || e.cut)) process.exit(0);
    if (!e.down || !(await launch())) unreached(e);
    try { r = await post(body); } catch (e2) { unreached(e2); }
  }
  const out = shut ? also(String(r.out || ''), shut) : String(r.out || '');
  // An app's guide, the first time it's used in a task: on stderr, so output sent to a file stays clean.
  if (r.skill) process.stderr.write(String(r.skill) + '\n\n');
  // Messages for the agent too: in a pipe or a file they'd spoil what it asked for.
  if (r.inbox) process.stderr.write('\n' + String(r.inbox) + '\n');
  const to = r.code ? process.stderr : process.stdout, all = out.endsWith('\n') || !out ? out : out + '\n';
  if (!r.got) await new Promise((ok) => { to.on('error', ok); to.write(all, ok); }); // (all of it: a pipe takes 64 KB at a time)
  // Messages for the agent were in it: Pylon hears that they're out (a hook that ran out of time never gets here). The
  // agent goes on only once Pylon has that on disk, so none comes twice.
  else {
    await new Promise((ok) => to.write(all, ok));
    if (r.inbox) await new Promise((ok) => process.stderr.write('', ok));
    try { await post(Object.assign({}, body, { argv: ['tasks', 'inbox', '--got', String(r.got)] })); } catch (e) { /* they go again */ }
  }
  process.exit(typeof r.code === 'number' ? r.code : 0);
})();
