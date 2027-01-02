'use strict';
// Runs apps' functions (docs/APPS.md): one process per app (app-host.js), started when a function is
// first called and stopped after a while unused, or when the app's files change. What a function
// asks for through ctx comes here: its connections (signed in by Pylon, read-only unless the
// function changes things and the role may write), its items, its data/ folder, events and
// notifications.
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');
const { fork } = require('child_process');
const { checkValue } = require('./app-data');
const { exportsOf } = require('./apps');
const { fresh } = require('./images');
const { no } = require('./app-seller');
const ORDER = require('./memory-order');

const HOST = path.join(__dirname, 'app-host.js');
const CALL_MS = 180000; // a page job (a render, a video) can take a while
const IDLE_MS = 10 * 60000;
// No network for an app's functions: what they reach outside, they reach through ctx.conn.
const SANDBOX = '(version 1)(allow default)(deny network*)';
const hasSandbox = fs.existsSync('/usr/bin/sandbox-exec');
// → [program, its arguments]: Node, shut in. On Linux where that can't be, one that says why and ends.
const boxed = (args) => (process.platform === 'linux' ? require('./bubble').noNet(process.execPath, args) : hasSandbox ? ['/usr/bin/sandbox-exec', ['-p', SANDBOX, process.execPath, ...args]] : [process.execPath, args]);

function makeAppRunner(o) {
  // o: store(ws) → Apps; conn(app, role, method, path, body, call) → the parsed answer;
  //    emit(ws, app, event, values, call); notify(ws, app, title, body, item); log(ws, cmd, line)
  const hosts = new Map(); // ws:cmd → host
  const all = new Set(); // every one running: also those with older code, finishing what they have
  const key = (ws, cmd) => `${ws}:${cmd}`;

  function start(ws, cmd) {
    const S = o.store(ws);
    const app = S.get(cmd);
    const code = fs.readFileSync(path.join(S.folder(cmd), 'functions.js'), 'utf8');
    const [execPath, execArgv] = ORDER.command(boxed(['--permission', `--allow-fs-read=${HOST}`]));
    const child = fork(HOST, [], {
      execPath, execArgv,
      env: { ELECTRON_RUN_AS_NODE: '1', HOME: '/var/empty', PATH: '/usr/bin:/bin', TZ: process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || '', LANG: 'en_US.UTF-8' },
      cwd: '/', serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const h = { ws, cmd, app, child, calls: new Map(), seq: 0, idle: null, dead: false, starting: 0 };
    h.ready = new Promise((res, rej) => { h.readyRes = res; h.readyRej = rej; });
    h.ready.catch(() => {}); // whoever waits for it hears of it
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    const line = (level) => (b) => { for (const l of String(b).split('\n').filter(Boolean)) o.log(ws, cmd, { level, text: l.slice(0, 2000) }); };
    child.stdout.on('data', line('log'));
    child.stderr.on('data', line('error'));
    child.on('message', (m) => onMessage(h, m));
    child.on('error', (e) => { o.log(ws, cmd, { level: 'error', text: `Its functions didn’t start: ${e.message}` }); h.readyRej(new Error(`Its functions didn’t start: ${e.message}`)); stop(h); });
    child.on('exit', (code, sig) => {
      h.dead = true;
      all.delete(h);
      hosts.get(key(ws, cmd)) === h && hosts.delete(key(ws, cmd));
      h.readyRej(new Error(`Its functions stopped (${sig || 'exit ' + code}).`));
      for (const c of h.calls.values()) c.rej(new Error(c.timedOut ? `It ran over ${CALL_MS / 1000} s and was stopped.` : `Its functions stopped while it ran (${sig || 'exit ' + code}).`));
      h.calls.clear();
    });
    h.load = code;
    hosts.set(key(ws, cmd), h);
    all.add(h);
    return h;
  }

  async function onMessage(h, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ready') { h.child.send({ t: 'load', code: h.load }); return; }
    if (m.t === 'loaded') { if (m.error) { h.readyRej(new Error(m.error)); stop(h); } else h.readyRes(m.names); return; }
    if (m.t === 'log') { o.log(h.ws, h.cmd, { level: m.level, text: m.text }); return; }
    if (m.t === 'done') {
      const c = h.calls.get(m.id);
      if (!c) return;
      h.calls.delete(m.id);
      clearTimeout(c.timer);
      if (m.error) { o.log(h.ws, h.cmd, { level: 'error', text: `${c.fn}: ${m.error}${m.stack ? '\n' + m.stack : ''}` }); c.rej(new Error(m.error)); } else c.res(m.value);
      if (h.stale && !h.calls.size && !h.starting) stop(h); else idleLater(h);
      return;
    }
    if (m.t === 'emit') { const c = h.calls.get(m.call); if (h.app.events[m.event] === undefined) o.log(h.ws, h.cmd, { level: 'warn', text: `emit: “${m.event}” isn’t in its events (app.json); sent anyway.` }); o.emit(h.ws, h.app, m.event, m.values, c ? c.caller : {}); return; }
    if (m.t === 'notify') { o.notify(h.ws, h.app, m.title, m.body, m.item); return; }
    if (m.t === 'rpc') {
      const c = h.calls.get(m.call) || {};
      let r;
      try { r = { value: await rpc(h, m.op, m.a || {}, c) }; }
      catch (e) { r = { error: e.message || String(e) }; if (e.status !== undefined) { r.status = e.status; r.body = e.body; } if (m.op === 'seller') r.code = /^[a-z_]{1,40}$/.test(e.word || '') ? e.word : 'failed'; }
      if (!h.dead) h.child.send(Object.assign({ t: 'res', id: m.id }, r));
    }
  }

  async function rpc(h, op, a, c) {
    const S = o.store(h.ws);
    const cmd = h.cmd;
    if (op === 'conn') {
      const role = String(a.role || '');
      if (!h.app.uses[role]) throw new Error(`“${role}” isn’t one of its roles (uses in app.json: ${Object.keys(h.app.uses).join(', ') || 'none'}).`);
      return o.conn(h.ws, h.app, role, String(a.method || 'GET').toUpperCase(), String(a.path || '/'), a.body, c);
    }
    if (op === 'web') {
      if (!(h.app.needs || []).includes('web')) throw new Error('Reading web pages needs "web" in its needs (app.json).');
      if (!o.web) throw new Error('The browser isn’t ready.');
      return o.web(String(a.op), String(a.url || ''), String(a.from || ''));
    }
    if (op === 'ai') {
      if (!(h.app.needs || []).includes('ai')) throw new Error('Asking a model needs "ai" in its needs (app.json).');
      if (!o.ai) throw new Error('No model is set up.');
      return o.ai({ app: h.app.name, system: String(a.system || ''), prompt: String(a.prompt || ''), images: Array.isArray(a.images) ? a.images.slice(0, 40) : [], json: !!a.json });
    }
    if (op === 'image') {
      if (!(h.app.needs || []).includes('image')) throw new Error('Making pictures needs "image" in its needs (app.json).');
      if (!o.image) throw new Error('Pictures aren’t ready yet.');
      const prompt = String(a.prompt || '').trim();
      if (!prompt) throw new Error(a.op === 'edit' ? 'Say what to change: ctx.image.edit(file, "<the change>").' : 'Say what the picture shows: ctx.image.make("<what it shows>").');
      const inData = (f, what) => { const x = S.inside(cmd, 'data', f); if (!x) throw new Error(`${what} “${f}” isn’t in its data/ folder.`); return x; };
      const like = a.like ? inData(String(a.like), a.op === 'edit' ? 'The picture' : 'like:') : '';
      if (like && !fs.existsSync(like)) throw new Error(`No picture at data/${a.like}.`);
      if (a.op === 'edit' && !like) throw new Error('Which picture? ctx.image.edit("<file in data/>", "<the change>").');
      // Where it goes: the file asked for, else next to the one edited (<name>-edited), else images/.
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      let want = a.file ? String(a.file) : a.op === 'edit' ? String(a.like).replace(/\.[a-z]+$/i, '') + '-edited.png' : `images/image-${stamp}.png`;
      if (!/\.(png|jpe?g|webp)$/i.test(want)) want += '.png';
      let out = inData(want, 'file:');
      if (!a.file) out = fresh(out);
      const r = await o.image(prompt, out, { size: String(a.size || ''), like, edit: a.op === 'edit' });
      if (S.ours) S.ours.set(r.file, Date.now());
      const rel = path.relative(path.join(S.folder(cmd), 'data'), r.file).split(path.sep).join('/');
      return { file: rel, url: '/_data/' + rel.split('/').map(encodeURIComponent).join('/'), by: r.name, ms: r.ms };
    }
    if (op === 'seller') {
      if (!(h.app.needs || []).includes('seller')) throw no('not_allowed', 'The seller’s calls need "seller" in its needs (app.json).');
      if (!o.seller) throw no('off', 'No Pylon account here.');
      if (h.stale) throw no('changed', 'Its files changed while it ran. Call it again.');
      return o.seller(h.ws, h.app, String(a.service || ''), String(a.path || ''), c, h.load);
    }
    if (op === 'page') {
      if (!o.page) throw new Error('Its page can’t run jobs here.');
      return o.page(h.ws, h.app, String(a.name || ''), a.args || {});
    }
    if (op === 'items') {
      if (a.op === 'get') { const it = S.items(cmd)[String(a.id)]; return it === undefined ? null : it; }
      if (a.op === 'list') return Object.entries(S.items(cmd)).map(([id, values]) => ({ id, values }));
      if (a.op === 'set') return S.setItem(cmd, a.id, a.values, (c.caller || {}).by);
      if (a.op === 'remove') return S.removeItem(cmd, String(a.id), (c.caller || {}).by);
    }
    if (op === 'data') {
      const p = (f) => { const x = S.inside(cmd, 'data', f); if (!x) throw new Error(`“${f}” isn’t in its data/ folder.`); return x; };
      if (a.op === 'read') {
        const f = p(a.file);
        if (!fs.existsSync(f)) return a.fallback === undefined ? null : a.fallback;
        const b = fs.readFileSync(f);
        if (/\.json$/i.test(f)) {
          const s = b.toString('utf8');
          // Damaged: said, or the function would take it for something else and write over it.
          try { return JSON.parse(s); } catch (e) { if (/^\s*[[{]/.test(s)) throw new Error(`data/${a.file} isn’t valid JSON (${e.message}). Put it right, then try again.`); return s; }
        }
        return /\.(txt|md|csv|html?|css|js|svg|xml|ya?ml)$/i.test(f) ? b.toString('utf8') : b;
      }
      if ((a.op === 'write' || a.op === 'remove') && (c.caller || {}).from === 'check') throw new Error('checkData only reads: it says what’s wrong, and the agent fixes it.');
      if (a.op === 'write') {
        const f = p(a.file);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        const v = a.value;
        // Kept to the shape app.json's "data" gives, the same check an outside edit gets.
        if (h.app.data) {
          const rel = path.relative(path.join(S.folder(cmd), 'data'), f).split(path.sep).join('/');
          let val = v;
          if (/\.json$/i.test(f) && (typeof v === 'string' || v instanceof Uint8Array)) { try { val = JSON.parse(Buffer.from(v).toString('utf8')); } catch (e) { throw new Error(`data/${rel} would not be valid JSON (${e.message}).`); } }
          const bad = checkValue(h.app.data, rel, val);
          if (bad.length) throw new Error(`Not written: ${bad.slice(0, 8).join(' ')}`);
        }
        if (S.ours) S.ours.set(f, Date.now());
        if ((c.caller || {}).task && S.worked) S.worked(cmd, [path.relative(path.join(S.folder(cmd), 'data'), f).split(path.sep).join('/')], c.caller.task);
        KEEP.write(f, typeof v === 'string' ? v : v instanceof Uint8Array ? Buffer.from(v) : JSON.stringify(v, null, 2));
        return null;
      }
      if (a.op === 'list') { const d = /^[./]*$/.test(String(a.folder || '')) ? path.join(S.folder(cmd), 'data') : p(a.folder); try { return fs.readdirSync(d).filter((n) => !n.startsWith('.')).sort(); } catch (e) { return []; } }
      if (a.op === 'remove') { const f = p(a.file); if (S.ours) S.ours.set(f, Date.now()); try { fs.rmSync(f, { recursive: true }); return true; } catch (e) { return false; } }
    }
    throw new Error(`ctx has no ${op}.${a.op || ''}`);
  }

  function idleLater(h) { clearTimeout(h.idle); if (!h.calls.size) h.idle = setTimeout(() => stop(h), IDLE_MS); }
  function stop(h) { if (!h || h.dead) return; h.dead = true; clearTimeout(h.idle); try { h.child.kill('SIGKILL'); } catch (e) { /* gone */ } if (hosts.get(key(h.ws, h.cmd)) === h) hosts.delete(key(h.ws, h.cmd)); }

  // Waits for it to be ready; meanwhile a change to its files leaves it to this call (reload).
  async function readyOf(h) { h.starting++; try { return await h.ready; } finally { h.starting--; } }
  // Calls one function. caller: { by: { name, agent, task }, me, from: 'page'|'pyl'|'schedule'|'trigger', task }.
  async function call(ws, cmd, fn, args, caller) {
    let h = hosts.get(key(ws, cmd));
    if (h && h.dead) h = null;
    if (!h) h = start(ws, cmd);
    await readyOf(h);
    if (!h.app.functions[fn]) throw new Error(`${h.app.name} has no function “${fn}”. pyl ${cmd} help lists them.`);
    clearTimeout(h.idle);
    const id = ++h.seq;
    return new Promise((res, rej) => {
      const c = { id, fn, res, rej, caller: caller || {}, does: h.app.functions[fn].does };
      c.timer = setTimeout(() => { c.timedOut = true; stop(h); }, CALL_MS);
      h.calls.set(id, c);
      h.child.send({ t: 'call', id, fn, args, by: (caller || {}).by || {}, me: (caller || {}).me || '', dataDir: path.join(o.store(ws).folder(cmd), 'data') });
    });
  }
  // Its own check of its data (an optional export, checkData({ files }, ctx) → a list of what's
  // wrong), after its files were edited from outside; [] when it has none.
  async function checkData(ws, cmd, files) {
    let h = hosts.get(key(ws, cmd));
    if (h && h.dead) h = null;
    if (!h) {
      // Most apps have none: don't start its functions just to find out.
      let src = '';
      try { src = fs.readFileSync(path.join(o.store(ws).folder(cmd), 'functions.js'), 'utf8'); } catch (e) { return []; }
      if (!exportsOf(src).has('checkData')) return [];
      h = start(ws, cmd);
    }
    const names = await readyOf(h);
    if (!names.includes('checkData')) { idleLater(h); return []; }
    clearTimeout(h.idle);
    const id = ++h.seq;
    const v = await new Promise((res, rej) => {
      const c = { id, fn: 'checkData', res, rej, caller: { by: { name: 'Pylon' }, from: 'check' }, does: 'read' };
      c.timer = setTimeout(() => { c.timedOut = true; stop(h); }, 20000);
      h.calls.set(id, c);
      h.child.send({ t: 'call', id, fn: 'checkData', args: { files }, by: { name: 'Pylon' }, me: '' });
    });
    return Array.isArray(v) ? v.map(String).slice(0, 30) : v ? [String(v)] : [];
  }
  // Its files changed (or it was removed): the next call starts it again with the new code, and
  // what's running now finishes with the code it began with.
  function reload(ws, cmd) {
    const h = hosts.get(key(ws, cmd));
    if (!h) return;
    if (!h.calls.size && !h.starting) { stop(h); return; }
    h.stale = true;
    hosts.delete(key(ws, cmd));
  }
  function stopAll() { for (const h of [...all]) stop(h); }
  return { call, checkData, reload, stopAll };
}

module.exports = { makeAppRunner };
