'use strict';
// An app's functions run here: one process per app, started by Pylon (app-run.js) with Node's
// permission model on (no files beyond this one, no programs, no workers) and, where macOS allows,
// in a sandbox with no network. functions.js comes as text and runs in a context of its own with
// nothing from Node: what it needs from outside, it asks Pylon for through ctx.
const vm = require('vm');
const nodeCrypto = require('crypto');

let fns = null;
let C = null; // the functions' context
let CObject = Object, CError = Error; // its own Object and Error
let seq = 0;
const waiting = new Map();
const send = (m) => { try { process.send(m); } catch (e) { /* Pylon is gone */ } };
function rpc(op, a, call) {
  return new Promise((res, rej) => {
    const id = ++seq;
    waiting.set(id, { res, rej });
    send({ t: 'rpc', id, op, a, call });
  });
}
// A value from Pylon, made in the functions' own context (so instanceof and the like work there).
// clone is made in that context: arrays, objects and bytes become its own.
let clone = null;
const CLONE = `(function clone(v) {
  if (v === null || typeof v !== 'object') return v;
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
  if (Array.isArray(v)) return v.map(clone);
  const o = {};
  for (const k of Object.keys(v)) o[k] = clone(v[k]);
  return o;
})`;
const inCtx = (v) => (v === undefined ? undefined : clone(v));
const errInCtx = (e) => { const x = new CError(e.message); if (e.status !== undefined) x.status = e.status; if (e.body !== undefined) x.body = inCtx(e.body); if (e.code !== undefined) x.code = e.code; return x; };

function load(code) {
  const logTo = (level) => (...a) => send({ t: 'log', level, text: a.map((x) => (typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })())).join(' ').slice(0, 4000) });
  const module = { exports: {} };
  const box = {
    module, exports: module.exports,
    console: { log: logTo('log'), info: logTo('log'), warn: logTo('warn'), error: logTo('error'), debug: logTo('log') },
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa,
    crypto: { randomUUID: () => nodeCrypto.randomUUID(), getRandomValues: (a) => nodeCrypto.getRandomValues(a) },
    require: (m) => { throw new Error(`Apps have no require (“${m}”): an app’s functions use ctx for what’s outside (docs/APPS.md).`); },
  };
  C = vm.createContext(box, { codeGeneration: { strings: false, wasm: false } });
  clone = new vm.Script(CLONE).runInContext(C);
  CObject = vm.runInContext('Object', C);
  CError = vm.runInContext('Error', C);
  new vm.Script(code, { filename: 'functions.js' }).runInContext(C, { timeout: 5000 });
  fns = module.exports && typeof module.exports === 'object' ? module.exports : box.exports;
}

function ctxFor(call0) {
  const call = (op, a) => rpc(op, a, call0.id).then(inCtx, (e) => { throw errInCtx(e); });
  const conn = (role) => {
    const go = (method) => (p, body) => call('conn', { role: String(role), method, path: String(p || '/'), body });
    return { get: go('GET'), post: go('POST'), put: go('PUT'), patch: go('PATCH'), delete: go('DELETE') };
  };
  return Object.assign(new CObject(), {
    conn,
    items: { get: (id) => call('items', { op: 'get', id }), set: (id, values) => call('items', { op: 'set', id, values }), list: () => call('items', { op: 'list' }), remove: (id) => call('items', { op: 'remove', id }) },
    data: { read: (file, fallback) => call('data', { op: 'read', file, fallback }), write: (file, value) => call('data', { op: 'write', file, value }), list: (folder) => call('data', { op: 'list', folder }), remove: (file) => call('data', { op: 'remove', file }) },
    emit: (event, values) => { send({ t: 'emit', event: String(event), values: values === undefined ? {} : values, call: call0.id }); },
    notify: (title, body, o) => { send({ t: 'notify', title: String(title || ''), body: String(body || ''), item: o && o.item !== undefined ? String(o.item) : '' }); },
    // needs: ["web"]: public web pages, read in Pylon's hidden browser (several at once).
    web: {
      page: (url) => call('web', { op: 'page', url: String(url || '') }),
      fetch: (url, o) => call('web', { op: 'fetch', url: String(url || ''), from: String((o && o.from) || '') }),
    },
    // needs: ["ai"]: one answer from a model, no tools (judging, choosing words). Pictures go with it:
    // images: [{ label, data: Uint8Array, type }]. Quick by default; { json: true } parses the reply.
    ai: {
      ask: (prompt, o) => call('ai', { prompt: String(prompt || ''), system: String((o && o.system) || ''), images: (o && o.images) || [], json: !!(o && o.json) }),
    },
    // needs: ["image"]: a picture made with the person's own image sign-in (OpenAI or Nano Banana),
    // saved in its data/ folder; the page shows it at /_data/<file>. Tens of seconds each.
    image: {
      make: (prompt, o) => call('image', { op: 'make', prompt: String(prompt || ''), file: String((o && o.file) || ''), size: String((o && o.size) || ''), like: String((o && o.like) || '') }),
      edit: (file, change, o) => call('image', { op: 'edit', like: String(file || ''), prompt: String(change || ''), file: String((o && o.file) || '') }),
    },
    // needs: ["seller"]: what the seller of Pylon's own services sees, from 'identity', 'payment' or 'cloud': looking only.
    seller: { get: (service, path) => call('seller', { service: String(service || ''), path: String(path || '') }) },
    // Work only the app's page can do (it has a GPU): a job its page answers with pylon.jobs.on.
    page: {
      run: (name, args) => call('page', { name: String(name || ''), args: args === undefined ? {} : args }),
    },
    by: inCtx(call0.by || {}),
    me: String(call0.me || ''),
    // Where its data/ folder is on this Mac: for telling an agent where a file is (it can't be read from here).
    dataDir: String(call0.dataDir || ''),
  });
}

// What a function gave back, as it can travel: plain values; anything else as JSON.
function outOf(v) {
  if (v === undefined) return undefined;
  try { return structuredClone(v); } catch (e) { try { return JSON.parse(JSON.stringify(v)); } catch (e2) { return String(v); } }
}

process.on('message', async (m) => {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'res') {
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.rej(Object.assign(new Error(m.error), m.status !== undefined ? { status: m.status, body: m.body } : {}, m.code !== undefined ? { code: m.code } : {}));
    else w.res(m.value);
    return;
  }
  if (m.t === 'load') {
    try { load(m.code); send({ t: 'loaded', names: Object.keys(fns || {}).filter((k) => typeof fns[k] === 'function') }); }
    catch (e) { send({ t: 'loaded', error: `functions.js: ${e && e.message ? e.message : String(e)}` }); }
    return;
  }
  if (m.t === 'call') {
    const f = fns && fns[m.fn];
    if (typeof f !== 'function') { send({ t: 'done', id: m.id, error: `functions.js has no export for “${m.fn}”.` }); return; }
    try {
      const v = await f(inCtx(m.args || {}), ctxFor(m));
      send({ t: 'done', id: m.id, value: outOf(v) });
    } catch (e) {
      send({ t: 'done', id: m.id, error: e && e.message ? String(e.message) : String(e), stack: e && e.stack ? String(e.stack).split('\n').slice(0, 6).join('\n') : '' });
    }
  }
});
send({ t: 'ready' });
