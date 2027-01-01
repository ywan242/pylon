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
//                                                what's in it: x-log: bytes/most/last number
//   PUT    /v1/s/:id/keep       x-owner: token   {to, keep, add}: of the log up to number `to` only those in
//                                                keep stay; add: a message put after it, at once  → {size}
//   DELETE /v1/s/:id            x-owner: token   stop sharing: the log is gone
//   GET    /s/:id                                the page a link opens: “Open in Pylon”
//   GET    /c/:id                                the same for a link that connects a Mac (src/link.js)
//   GET    /g/:id                                and for an invitation to someone's agents
//   GET    /phone/<file>                         Pylon on the phone: the files in phone/
const dgram = require('dgram');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8787;
const DIR = process.env.RELAY_DIR || path.join(__dirname, 'data');
const MAX_MSG = 1 << 20; // a message: 1 MB
const MAX_LOG = Number(process.env.RELAY_LOG) || 64 << 20; // a share's log: 64 MB (its owner's Pylon makes it short again well before)
const MAX_KEEP = 8 << 20; // which of its messages stay: their numbers, and one more message
fs.mkdirSync(DIR, { recursive: true });

// Fair use, per address (Caddy passes the sender's on; only trusted from this machine), so one
// Pylon, or someone not Pylon, can't take the relay from everyone else. Far above what a Mac and
// its phone and other Macs use: several Pylons behind one office address must fit too. A website used from another Mac
// is the most: some 25 pictures a second one way while it scrolls, and 30 bundles of input the other (with what each
// side says it got, up to 80 requests), and two Macs at home share one address.
const FAIR = { perSec: 300, burst: 1000, bytesPerMin: 256 << 20, live: 64, sharesPerDay: 500 };
const users = new Map(); // address → {tokens, at, bytes, minute, live, shares, day}
function addrOf(req) {
  const own = req.socket.remoteAddress;
  const fwd = /^(::ffff:)?127\.0\.0\.1$|^::1$/.test(own || '') && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return net64(fwd || own || '?');
}
// An IPv6 sender is its network (the first 64 bits): one user has a whole /64 to move about in.
function net64(a) {
  a = String(a).replace(/^::ffff:(?=\d+\.)/, '');
  if (!a.includes(':')) return a;
  const [head, tail = ''] = a.split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const all = h.concat(Array(Math.max(0, 8 - h.length - t.length)).fill('0'), t);
  return all.slice(0, 4).map((x) => parseInt(x || '0', 16).toString(16)).join(':') + '::/64';
}
function userOf(req) {
  const a = addrOf(req);
  let u = users.get(a);
  if (!u) users.set(a, u = { tokens: FAIR.burst, at: Date.now(), bytes: 0, minute: 0, live: 0, shares: 0, day: 0 });
  return u;
}
// One request: false when it's over the rate.
function allow(u) {
  const now = Date.now();
  u.tokens = Math.min(FAIR.burst, u.tokens + (now - u.at) / 1000 * FAIR.perSec); u.at = now;
  if (u.tokens < 1) return false;
  u.tokens -= 1;
  return true;
}
function allowBytes(u, n) {
  const m = Math.floor(Date.now() / 60000);
  if (u.minute !== m) { u.minute = m; u.bytes = 0; }
  u.bytes += n;
  return u.bytes <= FAIR.bytesPerMin;
}
function allowShare(u) {
  const d = Math.floor(Date.now() / 86400000);
  if (u.day !== d) { u.day = d; u.shares = 0; }
  return ++u.shares <= FAIR.sharesPerDay;
}
// Addresses not seen for ten minutes are forgotten.
setInterval(() => { const old = Date.now() - 600000; for (const [a, u] of users) if (!u.live && u.at < old) users.delete(a); }, 60000).unref();
const busy = (res, why) => { res.setHeader('retry-after', '5'); send(res, 429, { error: why || 'Too many at once: try again in a moment' }); };

const hash = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');
const ID = /^[A-Za-z0-9_-]{16,64}$/;
const shares = new Map(); // id → {meta, log: [{seq, d}], size, end: how long its file is, live: Set<res>}
const fileOf = (id) => path.join(DIR, id + '.jsonl');
const metaOf = (id) => path.join(DIR, id + '.json');
const newOf = (id) => fileOf(id) + '.new'; // while it's made short: none is left behind, also not by a crash
for (const f of fs.readdirSync(DIR)) if (f.endsWith('.jsonl.new')) try { fs.unlinkSync(path.join(DIR, f)); } catch (e) { /* the next start */ }

const lastOf = (s) => (s.log.length ? s.log[s.log.length - 1].seq : 0);
// Not listened to or asked for in this long: out of memory (its file stays; the next one who comes reads it again).
const IDLE_MS = Number(process.env.RELAY_IDLE) || 5 * 60000;
setInterval(() => { const old = Date.now() - IDLE_MS; for (const [id, s] of shares) if (!s.live.size && s.at < old) shares.delete(id); }, Math.min(60000, IDLE_MS)).unref();
function load(id) {
  if (shares.has(id)) { const s = shares.get(id); s.at = Date.now(); return s; }
  // Only a file that isn't there says so. One that can't be read now (too many open) is an error, and asked for again:
  // on "not shared any more" its owner's Pylon would drop it.
  const read = (f) => { try { return fs.readFileSync(f); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  const about = read(metaOf(id));
  if (!about) return null;
  const meta = JSON.parse(about), log = [], b = read(fileOf(id)) || Buffer.alloc(0);
  let size = 0;
  // Cut off mid-line (a crash, a full disk): nobody was told it's there, so that half goes.
  const end = b.lastIndexOf(10) + 1;
  if (end < b.length) fs.truncateSync(fileOf(id), end);
  for (const line of b.toString('utf8', 0, end).split('\n')) { if (!line) continue; let m; try { m = JSON.parse(line); } catch (e) { continue; } log.push(m); size += m.d.length; }
  const s = { meta, log, size, end, live: new Set(), at: Date.now() };
  shares.set(id, s);
  return s;
}
// A message into its file: all of it, or nothing (a full disk). end: how long the file is, whole lines only.
function write(id, s, msg) {
  const line = JSON.stringify(msg) + '\n', back = () => { try { fs.truncateSync(fileOf(id), s.end); } catch (e) { if (e.code !== 'ENOENT') throw e; } s.torn = false; };
  if (s.torn) back();
  s.torn = true;
  try { fs.appendFileSync(fileOf(id), line); } catch (e) { try { back(); } catch (x) { /* before the next one */ } throw e; }
  s.end += Buffer.byteLength(line); s.torn = false;
}
function send(res, code, body, type) {
  res.writeHead(code, { 'content-type': type || 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
  res.end(type ? body : JSON.stringify(body));
}
function body(req, max = MAX_MSG) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { req.pause(); reject(Object.assign(new Error('Too big'), { code: 413 })); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}
// What's sent counts toward its reader's bytes too; a stream over them is closed (it comes back,
// slower, as Pylon's link waits longer each time).
function event(res, m) {
  if (res.writableEnded) return;
  const t = `data: ${JSON.stringify(m)}\n\n`;
  if (res.who && !allowBytes(res.who, t.length)) { res.end(); return; }
  res.write(t);
}
function fanout(s, m) { for (const res of s.live) event(res, m); }
// A note goes to the others. Who sent it only hears that its own stream is alive (a comment, a few bytes), not what it said
// itself. Both are asked with the same ?me=; an older Pylon doesn't say who it is, and gets its own back as before.
function pass(s, m, me) { for (const res of s.live) if (me && res.me === me) { if (!res.writableEnded) res.write(': had\n\n'); } else event(res, m); }

// The page a link opens. The key stays in the address's # part: the page hands it to Pylon and
// never sends it here.
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shared with you · Pylon</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 -apple-system,system-ui,sans-serif;color:#16171A;background:#F6F6F4}
main{background:#fff;border:1px solid #E2E2DE;border-radius:10px;padding:24px 26px;max-width:340px}h1{font-size:16px;margin:0 0 6px}
p{margin:0 0 16px;color:#5D6067}a.b{display:inline-block;background:#16171A;color:#fff;text-decoration:none;padding:7px 14px;border-radius:6px;font-weight:500}</style>
<main><h1>Shared with you</h1><p>Open it in Pylon to add it.</p><a class="b" id="go" href="#">Open in Pylon</a></main>
<script>document.getElementById('go').href='pylon://share?u='+encodeURIComponent(location.href);</script>`;

// The page a link that connects a Mac opens (/c/<where they meet>#<secret>.<until>.<name>). Opening it
// uses nothing up; what's after the # stays in the browser, and only goes to Pylon on a click.
const CONNECT = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Connect a Mac · Pylon</title>
<style>:root{color-scheme:light dark;--bg:#fff;--text:#16171A;--dim:#5D6067;--faint:#74777E;--line:#E2E2DE;--soft:#F6F6F4;--btn:#16171A;--on:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#161719;--text:#ECECEA;--dim:#A3A6AC;--faint:#8B8E95;--line:#303236;--soft:#1E2023;--btn:#ECECEA;--on:#16171A}}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:var(--bg);color:var(--text);font:13px/20px -apple-system,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:120px 24px 48px;text-align:center}main>svg{width:88px;height:88px;display:block}
h1{margin:16px 0 0;font-size:24px;line-height:32px;font-weight:600;letter-spacing:-.01em;overflow-wrap:anywhere}.p{margin:8px 0 24px;font-size:15px;line-height:22px;color:var(--dim);max-width:420px;overflow-wrap:anywhere}
.big{display:inline-flex;align-items:center;height:40px;padding:0 20px;border:0;border-radius:8px;background:var(--btn);color:var(--on);font:500 15px/1 -apple-system,system-ui,sans-serif;text-decoration:none;cursor:pointer}
.s{margin-top:14px;color:var(--dim);text-wrap:balance}:focus-visible{outline:2px solid #4C7DF0;outline-offset:2px}
.no{width:100%;max-width:680px;margin-top:72px;padding-top:28px;border-top:1px solid var(--line);text-align:left}h2{margin:0 0 12px;font-size:15px;line-height:22px;font-weight:600}
ol{margin:0;padding:0;list-style:none}li{display:flex;gap:10px;line-height:22px}li+li{margin-top:14px}li>i{font-style:normal;color:var(--faint);width:12px;flex:none}li>div{flex:1;min-width:0}
.cmd{display:flex;align-items:center;gap:8px;margin-top:8px;padding:6px 6px 6px 12px;border-radius:8px;background:var(--soft);box-shadow:inset 0 0 0 1px var(--line);font:12px/18px ui-monospace,Menlo,monospace}.cmd span{flex:1;min-width:0;white-space:nowrap;overflow-x:auto;scrollbar-width:none}
.cmd button{flex:none;height:28px;padding:0 10px;border:0;border-radius:6px;background:var(--bg);box-shadow:inset 0 0 0 1px var(--line);color:var(--text);font:500 13px/1 -apple-system,system-ui,sans-serif;cursor:pointer}.f{margin-top:14px;color:var(--faint);font-size:12px}
body.phone main{padding-top:96px}</style>
<main><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B2E36"/><stop offset="1" stop-color="#101116"/></linearGradient><filter id="shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect x="100" y="100" width="824" height="824" rx="186" fill="url(#tile)" filter="url(#shadow)"/><rect x="101.5" y="101.5" width="821" height="821" rx="184.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="3"/><path d="M512 300 L362 490 L512 530 Z" fill="#A9E4FF"/><path d="M512 300 L662 490 L512 530 Z" fill="#62BDF2"/><path d="M362 490 L512 724 L512 530 Z" fill="#3D8FDF"/><path d="M662 490 L512 724 L512 530 Z" fill="#2563B8"/></svg>
<h1 id="h">Connect a Mac</h1><p class="p" id="p">Open this link in Pylon on the Mac you want to connect.</p>
<a class="big" id="go" href="#">Open in Pylon</a><button class="big" id="cp" hidden>Copy link</button>
<div class="s" id="s">Works once. Whoever opens it gets that Mac’s whole Pylon.</div>
<div class="no" id="no"><h2>No Pylon on this Mac?</h2><ol><li><i>1</i><div>Open Terminal and paste this. It installs Pylon and opens it.<div class="cmd"><span id="sh">curl -fsSL https://raw.githubusercontent.com/ywan242/pylon/main/install.sh | sh</span><button id="cc">Copy</button></div></div></li><li><i>2</i><div>Come back to this page and choose Open in Pylon.</div></li></ol><div class="f">Pylon needs a Mac with Apple silicon.</div></div></main>
<script>(function(){var $=function(i){return document.getElementById(i)},part=location.hash.slice(1).split('.'),name='';
try{name=decodeURIComponent(part.slice(2).join('.')).slice(0,60)}catch(e){}
var phone=/iPhone|iPad|iPod|Android/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
if(!/^[A-Za-z0-9_-]{43}$/.test(part[0]||'')){$('h').textContent='Part of this link is missing';$('p').textContent='Copy the whole link from the Mac it was made on, and open it again.';$('go').hidden=$('s').hidden=$('no').hidden=true;return}
function copy(b,t){navigator.clipboard.writeText(t).then(function(){var w=b.textContent;b.textContent='Copied';setTimeout(function(){b.textContent=w},2000)},function(){})}
if(phone){document.body.className='phone';$('h').textContent='Open this on a Mac';$('p').textContent='This link connects a Mac to '+(name||'another Mac')+'. Send it to the Mac you want to connect.';$('go').hidden=$('no').hidden=true;$('cp').hidden=false;$('cp').onclick=function(){copy($('cp'),location.href)};return}
if(name)$('h').textContent='Connect to '+name;
$('go').href='pylon://connect?u='+encodeURIComponent(location.href);$('cc').onclick=function(){copy($('cc'),$('sh').textContent)}})();</script>`;

// The page an invitation to someone's agents opens (/g/<where they meet>#<secret>.<until>.<project>~<whose>): the same, in its words.
const INVITE = [['<title>Connect a Mac · Pylon', '<title>Shared agents · Pylon'], ['id="h">Connect a Mac<', 'id="h">Shared agents<'], ['Open this link in Pylon on the Mac you want to connect.', 'Open it in Pylon. They join your left panel.'],
  ['Works once. Whoever opens it gets that Mac’s whole Pylon.', 'Works once, for one person.'], ["Copy the whole link from the Mac it was made on, and open it again.", 'Ask for the whole link, and open it again.'],
  ["try{name=decodeURIComponent(part.slice(2).join('.')).slice(0,60)}catch(e){}", "try{var two=part.slice(2).join('.').split('~').map(decodeURIComponent);name=(two[0]||'').slice(0,60);var from=(two[1]||'').slice(0,60)}catch(e){}"],
  ["'This link connects a Mac to '+(name||'another Mac')+'. Send it to the Mac you want to connect.'", "'This link shares agents'+(name?' of '+name:'')+' with you. Send it to your Mac and open it there.'"],
  ["if(name)$('h').textContent='Connect to '+name;", "if(from)$('h').textContent=from.split(' ')[0]+' shares agents with you';"], ['pylon://connect?u=', 'pylon://project?u=']]
  .reduce((s, [a, b]) => { if (s.split(a).length !== 2) throw new Error('Not in the page: ' + a); return s.replace(a, () => b); }, CONNECT);

// Pylon on the phone (phone/): a web app that talks to a Mac through the log above, sealed. Only the
// files there when the relay starts. What's after the # in its address never comes here.
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const PHONE = new Map();
try { for (const f of fs.readdirSync(path.join(__dirname, 'phone'))) if (TYPES[path.extname(f)]) PHONE.set(f, fs.readFileSync(path.join(__dirname, 'phone', f))); } catch (e) { /* not on this relay */ }
// Which app this is: a phone that has another one open loads this one (phone/app.js, Its own updates).
const PHONE_V = PHONE.size ? crypto.createHash('sha256').update([...PHONE.keys()].sort().map((f) => f + crypto.createHash('sha256').update(PHONE.get(f)).digest('hex')).join('\n')).digest('hex').slice(0, 16) : '';
if (PHONE.has('index.html')) PHONE.set('index.html', Buffer.from(String(PHONE.get('index.html')).replace('name="pylon-version" content=""', `name="pylon-version" content="${PHONE_V}"`)));
const PHONE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; media-src blob: data:; frame-src 'self'; manifest-src 'self' data:; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
// A moving artboard is shown in a page of its own (phone/board.html), shut off from everything: its one script is
// named by its hash, nothing loads from the network, and it's nobody's origin, also when opened by itself.
const BOARD = PHONE.get('board.html'), BOARD_JS = BOARD && crypto.createHash('sha256').update((/<script>([\s\S]*)<\/script>/.exec(String(BOARD)) || [])[1] || '').digest('base64');
const BOARD_CSP = `default-src 'none'; script-src 'sha256-${BOARD_JS}'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; media-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; sandbox allow-scripts`;
function phoneFile(req, res, name) {
  const ver = name === 'version' && PHONE_V;
  const f = name ? (path.extname(name) ? name : name + '.html') : 'index.html', b = PHONE.get(f);
  if (!b && !ver) return send(res, 404, { error: 'Not here' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'No' });
  if (ver) return send(res, 200, { v: PHONE_V });
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)], 'content-length': b.length, 'cache-control': 'no-cache', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': f === 'board.html' ? 'SAMEORIGIN' : 'DENY', 'strict-transport-security': 'max-age=31536000', 'content-security-policy': f === 'board.html' ? BOARD_CSP : PHONE_CSP });
  return res.end(req.method === 'HEAD' ? undefined : b);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const who = userOf(req);
    if (!allow(who)) return busy(res);
    const m = /^\/(v1\/)?s\/([^/]+)(?:\/(m|hi|live|keep))?\/?$/.exec(u.pathname);
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE', 'access-control-allow-headers': 'content-type,x-write,x-owner' }); return res.end(); }
    if (u.pathname === '/' || u.pathname === '/health') return send(res, 200, { ok: true });
    const ph = /^\/phone(?:\/([a-z0-9.-]*))?$/.exec(u.pathname);
    if (ph) return phoneFile(req, res, ph[1] || '');
    const c = /^\/([cg])\/([^/]+)\/?$/.exec(u.pathname);
    if (c && ID.test(c[2])) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'No' });
      res.setHeader('referrer-policy', 'no-referrer');
      res.setHeader('x-frame-options', 'DENY');
      res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
      return send(res, 200, c[1] === 'g' ? INVITE : CONNECT, 'text/html; charset=utf-8');
    }
    if (!m || !ID.test(m[2])) return send(res, 404, { error: 'Not here' });
    const id = m[2], api = !!m[1], what = m[3] || '';
    if (!api) return req.method === 'GET' ? send(res, 200, PAGE, 'text/html; charset=utf-8') : send(res, 405, { error: 'No' });
    if (req.method === 'PUT' && !what) {
      if (load(id)) return send(res, 409, { error: 'That share is there already' });
      if (!allowShare(who)) return busy(res, 'Too many new ones today');
      const b = JSON.parse(await body(req) || '{}');
      if (!/^[0-9a-f]{64}$/.test(b.write || '') || !/^[0-9a-f]{64}$/.test(b.owner || '')) return send(res, 400, { error: 'Needs write and owner' });
      const meta = { write: b.write, owner: b.owner, at: Date.now() };
      try { fs.writeFileSync(metaOf(id), JSON.stringify(meta)); } catch (e) { try { fs.unlinkSync(metaOf(id)); } catch (x) { /* none */ } throw e; } // (half of one could never be read)
      shares.set(id, { meta, log: [], size: 0, end: 0, live: new Set(), at: Date.now() });
      return send(res, 201, { ok: true });
    }
    let s = load(id);
    if (!s) return send(res, 410, { error: 'Not shared any more' });
    if (req.method === 'DELETE' && !what) {
      if (hash(req.headers['x-owner']) !== s.meta.owner) return send(res, 403, { error: 'Only its owner can stop sharing it' });
      for (const r of s.live) { event(r, { gone: true }); r.end(); }
      shares.delete(id);
      for (const f of [fileOf(id), newOf(id)]) try { fs.unlinkSync(f); } catch (e) { /* none */ }
      fs.unlinkSync(metaOf(id));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && what === 'm') {
      if (hash(req.headers['x-write']) !== s.meta.write) return send(res, 403, { error: 'This link can only view' });
      const d = await body(req);
      if (!allowBytes(who, d.length)) return busy(res);
      if (!(s = load(id))) return send(res, 410, { error: 'Not shared any more' }); // (stopped, or let go of, while this came in)
      if (!d || s.size + d.length > MAX_LOG) return send(res, 413, { error: 'Too much' });
      const msg = { seq: lastOf(s) + 1, d };
      write(id, s, msg);
      s.log.push(msg); s.size += d.length;
      fanout(s, msg);
      return send(res, 200, { seq: msg.seq });
    }
    // Which messages still count, its owner's Pylon says (src/share-log.js). Numbers stay as they are, and
    // so does all that came after `to`, which it hadn't read yet.
    if (req.method === 'PUT' && what === 'keep') {
      if (hash(req.headers['x-owner']) !== s.meta.owner) return send(res, 403, { error: 'Only its owner can' });
      const text = await body(req, MAX_KEEP);
      if (!allowBytes(who, text.length)) return busy(res);
      let b; try { b = JSON.parse(text); } catch (e) { b = null; }
      const add = b && b.add ? String(b.add) : '';
      if (!b || !(b.to > 0) || !Array.isArray(b.keep) || add.length > MAX_MSG) return send(res, 400, { error: 'Needs to and keep' });
      if (!(s = load(id))) return send(res, 410, { error: 'Not shared any more' });
      const keep = new Set(b.keep), last = lastOf(s), log = s.log.filter((x) => x.seq > b.to || keep.has(x.seq));
      const msg = add ? { seq: last + 1, d: add } : null;
      if (msg) log.push(msg);
      if (!log.length || log[log.length - 1].seq < last) return send(res, 400, { error: 'The last one stays' }); // the next number goes by it
      const size = log.reduce((n, x) => n + x.d.length, 0);
      if (size > MAX_LOG) return send(res, 413, { error: 'Too much' });
      const all = Buffer.from(log.map((x) => JSON.stringify(x) + '\n').join(''));
      try { fs.writeFileSync(newOf(id), all); fs.renameSync(newOf(id), fileOf(id)); } catch (e) { try { fs.unlinkSync(newOf(id)); } catch (x) { /* none */ } throw e; }
      Object.assign(s, { log, size, end: all.length, torn: false });
      if (msg) fanout(s, msg);
      return send(res, 200, { size });
    }
    if (req.method === 'POST' && what === 'hi') {
      const d = await body(req);
      if (!allowBytes(who, d.length)) return busy(res);
      if (!(s = load(id))) return send(res, 410, { error: 'Not shared any more' });
      pass(s, { hi: d }, u.searchParams.get('me'));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && (what === 'm' || what === 'live')) {
      const after = Number(u.searchParams.get('after')) || 0;
      const past = s.log.filter((x) => x.seq > after);
      if (!allowBytes(who, past.reduce((n, x) => n + x.d.length, 0))) return busy(res);
      if (what === 'm') return send(res, 200, { log: past });
      if (who.live >= FAIR.live) return busy(res, 'Too many open at once');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-log': `${s.size}/${MAX_LOG}/${lastOf(s)}`, 'access-control-allow-origin': '*' });
      res.flushHeaders(); // (else they wait for the first message or ping, up to 20 s, and nobody hears that this one is here)
      for (const x of past) res.write(`data: ${JSON.stringify(x)}\n\n`); // counted above
      res.who = who; res.me = u.searchParams.get('me') || '';
      s.live.add(res); who.live++;
      const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 20000);
      req.on('close', () => { clearInterval(ping); s.live.delete(res); s.at = Date.now(); who.live--; who.at = Date.now(); });
      return;
    }
    send(res, 405, { error: 'No' });
  } catch (e) {
    if (e.code === 413) res.on('finish', () => req.destroy()); // the rest of it isn't read
    if (!res.headersSent) send(res, e.code === 413 ? 413 : 500, { error: e.code === 413 ? 'Too big' : 'Something went wrong' });
  }
});
// Two devices that connect directly (src/ways.js) ask here how they look from outside (STUN, RFC 8489: a question of 20 bytes or
// more, its sender's address as the answer), on two ports: a router may show another port to each. Nothing of it is kept. The port is closed or taken: they stay on the relay.
const STUN = Number(process.env.STUN_PORT) || 3478, COOKIE = Buffer.from('2112a442', 'hex');
function stunAnswer(q, from) {
  if (q.length < 20 || q.readUInt16BE(0) !== 1 || !q.subarray(4, 8).equals(COOKIE) || q.readUInt16BE(2) !== q.length - 20) return null;
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(from.address);
  let ip;
  if (v4) ip = Buffer.from(v4[1].split('.').map(Number));
  else {
    const [head, tail] = from.address.split('%')[0].split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
    ip = Buffer.from((tail === undefined ? h : h.concat(Array(8 - h.length - t.length).fill('0'), t)).map((x) => x.padStart(4, '0')).join(''), 'hex');
  }
  const a = Buffer.alloc(28 + ip.length);
  a.writeUInt16BE(0x0101, 0); a.writeUInt16BE(8 + ip.length, 2); q.copy(a, 4, 4, 20);
  a.writeUInt16BE(0x0020, 20); a.writeUInt16BE(4 + ip.length, 22); a[25] = v4 ? 1 : 2; a.writeUInt16BE(from.port ^ 0x2112, 26);
  for (let i = 0; i < ip.length; i++) a[28 + i] = ip[i] ^ q[4 + i];
  return a;
}
function stun(port, type) {
  const s = dgram.createSocket({ type });
  s.on('message', (q, from) => { const a = stunAnswer(q, from); if (a) s.send(a, from.port, from.address, () => {}); });
  s.on('error', (e) => { try { s.close(); } catch (x) { /* closed */ } if (type === 'udp6' && e.code !== 'EADDRINUSE') stun(port, 'udp4'); else console.error('STUN:', e.message); });
  s.bind(port); // (udp6 takes both)
}
for (const p of [STUN, STUN + 1]) stun(p, 'udp6');
server.listen(PORT, () => console.log(`Pylon relay on :${PORT} (${DIR})`));
