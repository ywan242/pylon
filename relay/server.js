'use strict';
// Pylon's relay: how two Pylons that share something reach each other. It keeps, for each share,
// a log of sealed messages and passes them on as they come; it can't read them (the key is only
// in the link). Plain Node, no packages: `node relay/server.js` (PORT, RELAY_DIR).
//
//   PUT    /v1/s/:id            {write, owner}   a new share: the hashes of its edit and owner tokens
//   POST   /v1/s/:id/m          x-write: token   a change, kept in the log   → {seq}
//   POST   /v1/s/:id/hi                          a passing note (who's here), not kept
//   GET    /v1/s/:id/m?after=n                   the log after n
//   GET    /v1/s/:id/live?after=n                the log after n, then what comes, as events
//   DELETE /v1/s/:id            x-owner: token   stop sharing: the log is gone
//   GET    /s/:id                                the page a link opens: “Open in Pylon”
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8787;
const DIR = process.env.RELAY_DIR || path.join(__dirname, 'data');
const MAX_MSG = 1 << 20; // a message: 1 MB
const MAX_LOG = 64 << 20; // a share's log: 64 MB
fs.mkdirSync(DIR, { recursive: true });

const hash = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');
const ID = /^[A-Za-z0-9_-]{16,64}$/;
const shares = new Map(); // id → {meta, log: [{seq, d}], size, live: Set<res>}
const fileOf = (id) => path.join(DIR, id + '.jsonl');
const metaOf = (id) => path.join(DIR, id + '.json');

function load(id) {
  if (shares.has(id)) return shares.get(id);
  let meta;
  try { meta = JSON.parse(fs.readFileSync(metaOf(id), 'utf8')); } catch (e) { return null; }
  const log = [];
  let size = 0;
  try {
    const text = fs.readFileSync(fileOf(id), 'utf8');
    for (const line of text.split('\n')) { if (!line) continue; let m; try { m = JSON.parse(line); } catch (e) { continue; } log.push(m); size += m.d.length; }
    // Cut off mid-line (a crash): the next one starts a line of its own.
    if (text && !text.endsWith('\n')) fs.appendFileSync(fileOf(id), '\n');
  } catch (e) { /* empty */ }
  const s = { meta, log, size, live: new Set() };
  shares.set(id, s);
  return s;
}
function send(res, code, body, type) {
  res.writeHead(code, { 'content-type': type || 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
  res.end(type ? body : JSON.stringify(body));
}
function body(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n > MAX_MSG) { req.pause(); reject(Object.assign(new Error('Too big'), { code: 413 })); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}
function event(res, m) { res.write(`data: ${JSON.stringify(m)}\n\n`); }
function fanout(s, m) { for (const res of s.live) event(res, m); }

// The page a link opens. The key stays in the address's # part: the page hands it to Pylon and
// never sends it here.
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shared with you · Pylon</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 -apple-system,system-ui,sans-serif;color:#16171A;background:#F6F6F4}
main{background:#fff;border:1px solid #E2E2DE;border-radius:10px;padding:24px 26px;max-width:340px}h1{font-size:16px;margin:0 0 6px}
p{margin:0 0 16px;color:#5D6067}a.b{display:inline-block;background:#16171A;color:#fff;text-decoration:none;padding:7px 14px;border-radius:6px;font-weight:500}</style>
<main><h1>Shared with you</h1><p>Open it in Pylon to add it.</p><a class="b" id="go" href="#">Open in Pylon</a></main>
<script>document.getElementById('go').href='pylon://share?u='+encodeURIComponent(location.href);</script>`;

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const m = /^\/(v1\/)?s\/([^/]+)(?:\/(m|hi|live))?\/?$/.exec(u.pathname);
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE', 'access-control-allow-headers': 'content-type,x-write,x-owner' }); return res.end(); }
    if (u.pathname === '/' || u.pathname === '/health') return send(res, 200, { ok: true });
    if (!m || !ID.test(m[2])) return send(res, 404, { error: 'Not here' });
    const id = m[2], api = !!m[1], what = m[3] || '';
    if (!api) return req.method === 'GET' ? send(res, 200, PAGE, 'text/html; charset=utf-8') : send(res, 405, { error: 'No' });
    if (req.method === 'PUT' && !what) {
      if (load(id)) return send(res, 409, { error: 'That share is there already' });
      const b = JSON.parse(await body(req) || '{}');
      if (!/^[0-9a-f]{64}$/.test(b.write || '') || !/^[0-9a-f]{64}$/.test(b.owner || '')) return send(res, 400, { error: 'Needs write and owner' });
      const meta = { write: b.write, owner: b.owner, at: Date.now() };
      fs.writeFileSync(metaOf(id), JSON.stringify(meta));
      shares.set(id, { meta, log: [], size: 0, live: new Set() });
      return send(res, 201, { ok: true });
    }
    const s = load(id);
    if (!s) return send(res, 410, { error: 'Not shared any more' });
    if (req.method === 'DELETE' && !what) {
      if (hash(req.headers['x-owner']) !== s.meta.owner) return send(res, 403, { error: 'Only its owner can stop sharing it' });
      for (const r of s.live) { event(r, { gone: true }); r.end(); }
      shares.delete(id);
      try { fs.unlinkSync(fileOf(id)); } catch (e) { /* none */ }
      fs.unlinkSync(metaOf(id));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && what === 'm') {
      if (hash(req.headers['x-write']) !== s.meta.write) return send(res, 403, { error: 'This link can only view' });
      const d = await body(req);
      if (!d || s.size + d.length > MAX_LOG) return send(res, 413, { error: 'Too much' });
      const msg = { seq: (s.log.length ? s.log[s.log.length - 1].seq : 0) + 1, d };
      s.log.push(msg); s.size += d.length;
      fs.appendFileSync(fileOf(id), JSON.stringify(msg) + '\n');
      fanout(s, msg);
      return send(res, 200, { seq: msg.seq });
    }
    if (req.method === 'POST' && what === 'hi') {
      const d = await body(req);
      fanout(s, { hi: d });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && (what === 'm' || what === 'live')) {
      const after = Number(u.searchParams.get('after')) || 0;
      const past = s.log.filter((x) => x.seq > after);
      if (what === 'm') return send(res, 200, { log: past });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'access-control-allow-origin': '*' });
      for (const x of past) event(res, x);
      s.live.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); s.live.delete(res); });
      return;
    }
    send(res, 405, { error: 'No' });
  } catch (e) {
    if (e.code === 413) res.on('finish', () => req.destroy()); // the rest of it isn't read
    if (!res.headersSent) send(res, e.code === 413 ? 413 : 500, { error: e.code === 413 ? 'Too big' : 'Something went wrong' });
  }
});
server.listen(PORT, () => console.log(`Pylon relay on :${PORT} (${DIR})`));
