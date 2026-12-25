'use strict';
// Handing keys over: a machine elsewhere (a Runpod pod, a server) often needs a key of its own, to
// read training data from S3, say. An agent never holds one, so it writes a placeholder in what it
// sends, and Pylon fills it in on the way out:
//   {{key s3 --bucket shapex-training [--prefix runs/] [--read] [--hours 12] [--as env|json|id|secret|token]}}
//   {{link s3 get|put <bucket>/<path> [--hours 12]}}
// Pylon makes a new temporary key, only as wide as asked (one bucket, read or read and write), and
// never the connection's own. The first time keys from a connection go to a place (a service: every
// pod of the user's Runpod account is Runpod, however the key gets there), the user is asked:
// Always allow, Just this once, or Don't send. Each key handed over is kept on the connection's page,
// where the user can take it back. What a reply echoes of it is masked.
const crypto = require('crypto');
const AWS = require('./aws-sign');
const SV = require('./services');

const DEF_H = 12;
const MAX_H = 36; // AWS's longest for a temporary key made this way
const RE = /\{\{\s*(key|link)\s+([^{}]*?)\s*\}\}/g;
const AS = ['env', 'json', 'id', 'secret', 'token'];
const tag = (x, n) => { const m = new RegExp(`<${n}>([\\s\\S]*?)</${n}>`).exec(x); return m ? m[1].trim() : ''; };
const bucketOk = (b) => /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(b || '');

function makeHandover({ conns, vault, approveWhy, waitMs, podSite }) {
  const has = (text) => typeof text === 'string' && text.includes('{{') && /\{\{\s*(key|link)\s/.test(text);

  // Where a request goes, as a place keys may be allowed to: its service's site (runpod.io for
  // runpod-api-2, the runpod website and any pod), else the connection itself.
  async function placeOf(dest) {
    const all = conns.list();
    let site = '';
    if (dest.kind === 'ssh') {
      const of = dest.of && conns.get(dest.of);
      site = of ? SV.serviceOf(of, all) : '';
      if (!site && /(^|\.)runpod\.(io|net)$/i.test(dest.host || '')) site = 'runpod.io';
      if (!site && podSite) site = await podSite(dest.host).catch(() => '');
    } else site = SV.serviceOf(dest, all);
    if (!site) return { site: 'conn:' + dest.id, name: dest.name };
    const named = all.find((c) => SV.serviceOf(c, all) === site && c.kind === 'web');
    return { site, name: SV.defaultName(site) || (named && named.name) || site };
  }

  // One placeholder's words: the connection and its flags.
  function parse(kind, words) {
    const w = words.split(/\s+/).filter(Boolean);
    const src = conns.find(w[0] || '');
    if (!src) throw new Error(`{{${kind} ${words}}}: no connection “${w[0] || ''}”.`);
    const a = src.auth || {};
    const svc = a.service || AWS.scopeOf((() => { try { return new URL(src.baseUrl).hostname; } catch (e) { return ''; } })()).service;
    if (src.kind !== 'api' || a.type !== 'aws' || svc !== 's3') throw new Error(`{{${kind} ${src.id}}}: Pylon can hand over keys for S3 connections only, so far.`);
    const o = { src, hours: DEF_H, read: false, as: '', bucket: '', prefix: '', method: '', object: '' };
    let i = 1;
    if (kind === 'link') {
      o.method = String(w[1] || '').toLowerCase();
      const p = String(w[2] || '').replace(/^s3:\/\//, '');
      if (!['get', 'put'].includes(o.method) || !p.includes('/')) throw new Error(`{{link ${src.id} get|put <bucket>/<path>}}: say get or put, then the bucket and the file's path.`);
      o.bucket = p.slice(0, p.indexOf('/'));
      // A space in a path is written %20 (the placeholder's words are split at spaces).
      try { o.object = decodeURIComponent(p.slice(p.indexOf('/') + 1)); } catch (e) { o.object = p.slice(p.indexOf('/') + 1); }
      i = 3;
    }
    for (; i < w.length; i++) {
      const f = w[i];
      if (f === '--bucket') o.bucket = String(w[++i] || '').replace(/^s3:\/\//, '').replace(/\/.*/, '');
      else if (f === '--prefix') o.prefix = String(w[++i] || '').replace(/^\//, '');
      else if (f === '--read') o.read = true;
      else if (f === '--hours') o.hours = Number(w[++i]);
      else if (f === '--days') o.hours = Number(w[++i]) * 24;
      else if (f === '--as') o.as = String(w[++i] || '');
      else throw new Error(`{{${kind} ${words}}}: “${f}” isn't something it takes.`);
    }
    if (!bucketOk(o.bucket)) throw new Error(`{{${kind} ${words}}}: say which bucket (--bucket <name>); a key is only ever for one.`);
    if (!(o.hours > 0)) o.hours = DEF_H;
    if (o.hours > MAX_H) throw new Error(`{{${kind} ${words}}}: a key handed over lasts ${MAX_H} hours at most (AWS's limit for temporary keys). Ask for --hours ${MAX_H} or less, and a fresh one when it runs out.`);
    if (o.as && !AS.includes(o.as)) throw new Error(`{{key …}}: --as is one of ${AS.join(', ')}.`);
    return o;
  }

  // What a temporary key may do: only that bucket (and prefix), only reading if asked; links only
  // their own files.
  function policyOf(g) {
    const arn = (k) => `arn:aws:s3:::${g.bucket}${k === undefined ? '' : '/' + k}`;
    if (g.links) {
      const st = [];
      const gets = g.links.filter((l) => l.method === 'get').map((l) => arn(l.object));
      const puts = g.links.filter((l) => l.method === 'put').map((l) => arn(l.object));
      if (gets.length) st.push({ Effect: 'Allow', Action: ['s3:GetObject'], Resource: gets });
      if (puts.length) st.push({ Effect: 'Allow', Action: ['s3:PutObject'], Resource: puts });
      const pol = { Version: '2012-10-17', Statement: st };
      // AWS takes a policy of about 2 KB at most: many links (32 inputs) name the folder they share
      // instead, still only downloads where there were downloads and uploads where uploads.
      if (JSON.stringify(pol).length <= 1500) return pol;
      const dir = (objs) => { let c = objs[0] || ''; for (const o of objs) while (!o.startsWith(c)) c = c.slice(0, -1); return c.slice(0, c.lastIndexOf('/') + 1); };
      const byDir = (m) => { const o = g.links.filter((l) => l.method === m).map((l) => l.object); return o.length ? [arn(dir(o) + '*')] : []; };
      g.wide = true;
      return { Version: '2012-10-17', Statement: [['get', 's3:GetObject'], ['put', 's3:PutObject']].map(([m, act]) => ({ m, act, r: byDir(m) })).filter((x) => x.r.length).map((x) => ({ Effect: 'Allow', Action: [x.act], Resource: x.r })) };
    }
    const objs = arn((g.prefix || '') + '*');
    const list = { Effect: 'Allow', Action: ['s3:ListBucket'], Resource: [arn()] };
    if (g.prefix) list.Condition = { StringLike: { 's3:prefix': [g.prefix + '*'] } };
    const st = [list, { Effect: 'Allow', Action: ['s3:GetObject', 's3:GetObjectVersion'], Resource: [objs] }];
    if (!g.read) st.push({ Effect: 'Allow', Action: ['s3:PutObject', 's3:DeleteObject', 's3:AbortMultipartUpload', 's3:ListMultipartUploadParts'], Resource: [objs] }, { Effect: 'Allow', Action: ['s3:ListBucketMultipartUploads'], Resource: [arn()] });
    return { Version: '2012-10-17', Statement: st };
  }
  const regionOf = (src) => (src.auth || {}).region || AWS.scopeOf((() => { try { return new URL(src.baseUrl).hostname; } catch (e) { return ''; } })()).region || 'us-east-1';
  const signedBy = (src) => {
    let s = null;
    try { s = src.secretId && vault.get(src.secretId); } catch (e) { /* below */ }
    if (!s) throw new Error(`${src.name} has no access key in the vault: add it on its page.`);
    return { key: s.fields.username, secret: s.fields.password };
  };

  // A new temporary key from AWS (STS GetFederationToken), signed with the connection's own key.
  async function mint(src, policy, hours, name) {
    const me = signedBy(src);
    const url = 'https://sts.amazonaws.com/';
    const body = new URLSearchParams({ Action: 'GetFederationToken', Version: '2011-06-15', Name: name, DurationSeconds: String(Math.round(hours * 3600)), Policy: JSON.stringify(policy) }).toString();
    const s = AWS.sign({ method: 'POST', url, headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body, key: me.key, secret: me.secret, region: 'us-east-1', service: 'sts' });
    let res, x;
    try { res = await fetch(url, { method: 'POST', headers: s.headers, body, signal: AbortSignal.timeout(30000) }); x = await res.text(); } catch (e) { throw new Error(`Couldn't reach AWS to make a key: ${(e.cause && e.cause.message) || e.message}`); }
    if (!res.ok) {
      const code = tag(x, 'Code'), msg = tag(x, 'Message');
      if (code === 'AccessDenied') throw new Error(`${src.name}'s own key may not make temporary keys (AWS: ${msg}). Its IAM user needs one more permission: an inline policy allowing "sts:GetFederationToken" on "*". Add it in the AWS console (IAM › Users › its user › Add permissions › Create inline policy), then try again.`);
      throw new Error(`AWS didn't make the key: ${code || res.status}${msg ? ' ' + msg : ''}`);
    }
    return { id: tag(x, 'AccessKeyId'), secret: tag(x, 'SecretAccessKey'), token: tag(x, 'SessionToken'), until: Date.parse(tag(x, 'Expiration')) || Date.now() + hours * 3600000, fed: tag(x, 'FederatedUserId') };
  }

  // What a placeholder becomes.
  function render(o, k, region, dest) {
    if (o.method) {
      const base = o.src.baseUrl.replace(/\/$/, '');
      const left = Math.max(60, Math.floor((k.until - Date.now()) / 1000));
      return AWS.presign({ method: o.method === 'put' ? 'PUT' : 'GET', url: `${base}/${o.bucket}/${o.object.split('/').map(encodeURIComponent).join('/')}`, key: k.id, secret: k.secret, token: k.token, region, seconds: left });
    }
    const as = o.as || (dest.kind === 'ssh' ? 'env' : 'json');
    if (as === 'id') return k.id;
    if (as === 'secret') return k.secret;
    if (as === 'token') return k.token;
    if (as === 'env') return `AWS_ACCESS_KEY_ID=${k.id} AWS_SECRET_ACCESS_KEY=${k.secret} AWS_SESSION_TOKEN=${k.token} AWS_DEFAULT_REGION=${region}`;
    return JSON.stringify({ AccessKeyId: k.id, SecretAccessKey: k.secret, SessionToken: k.token, Expiration: new Date(k.until).toISOString(), Region: region });
  }

  // What the key may do, in words: "read and write in shapex-training".
  const scopeWords = (g) => g.links
    ? `${g.links.length} link${g.links.length === 1 ? '' : 's'} in ${g.bucket}: ${[['get', 'download'], ['put', 'upload']].map(([m, w]) => { const n = g.links.filter((l) => l.method === m).length; return n ? `${w} ${n}` : ''; }).filter(Boolean).join(', ')}${g.wide ? ' (any file in their folders: too many to name)' : ''}`
    : `${g.read ? 'read only' : 'read and write'} in ${g.bucket}${g.prefix ? '/' + g.prefix : ''}`;
  // The files the links are for, by name.
  const linkNames = (l) => l.slice(0, 8).map((x) => `${x.method === 'put' ? 'Upload' : 'Download'} ${x.object}`).concat(l.length > 8 ? [`and ${l.length - 8} more`] : []).join('\n');
  const hoursWords = (h) => (h % 24 === 0 ? `${h / 24} day${h === 24 ? '' : 's'}` : `${h} hour${h === 1 ? '' : 's'}`);

  // The placeholders in what's about to go to `dest`, filled in. `via` says how it goes ("POST
  // /pods", "over SSH"), for the question and the record. Returns { text, masks } or throws, with
  // e.code 2 when the user said no.
  async function fill(text, dest, via, ctx) {
    if (!has(text)) return { text, masks: [] };
    if (dest.kind === 'web') throw new Error('Keys are handed over through an API or SSH connection, not a website’s page. Use the service’s API connection.');
    // The same words make one key; links to one bucket share one.
    const groups = new Map();
    const spots = [];
    for (const m of text.matchAll(RE)) {
      const o = parse(m[1], m[2]);
      const gk = o.method ? `link ${o.src.id} ${o.bucket} ${o.hours}` : `key ${o.src.id} ${o.bucket} ${o.prefix} ${o.read} ${o.hours}`;
      if (!groups.has(gk)) groups.set(gk, { src: o.src, bucket: o.bucket, prefix: o.prefix, read: o.read, hours: o.hours, links: o.method ? [] : null });
      const g = groups.get(gk);
      if (o.method && !g.links.some((l) => l.method === o.method && l.object === o.object)) g.links.push({ method: o.method, object: o.object });
      spots.push({ raw: m[0], o, g });
    }
    const place = await placeOf(dest);
    // Asked once per connection and place; Always allow lets the next ones through.
    const bySrc = new Map();
    for (const g of groups.values()) { if (!bySrc.has(g.src.id)) bySrc.set(g.src.id, []); bySrc.get(g.src.id).push(g); }
    for (const [sid, gs] of bySrc) {
      const src = conns.get(sid);
      if (((src.handover || {}).to || []).includes(place.site)) continue;
      if (!approveWhy) throw Object.assign(new Error(`Keys from ${src.name} can't go to ${place.name} without the user's yes.`), { code: 2 });
      if (ctx && ctx.onWait) ctx.onWait('approval');
      const what = `Pylon makes ${gs.length > 1 ? 'new temporary keys' : gs[0].links ? 'temporary links' : 'a new temporary key'} and sends ${gs.length > 1 || gs[0].links ? 'them' : 'it'} to ${dest.name} (${via}); the agent never sees ${gs.length > 1 || gs[0].links ? 'them' : 'it'}. ` + gs.map((g) => `${g.links ? 'Links' : 'Key'}: ${scopeWords(g)} only, for ${hoursWords(g.hours)}.${g.links ? `\n${linkNames(g.links)}` : ''}`).join('\n');
      const r = await approveWhy({ kind: 'handover', who: ctx && ctx.who, host: '', ms: waitMs ? waitMs() : undefined, task: ctx && ctx.task, conn: src.id,
        // (What a later yes is for: all of what's sent, where, and what each key or link opens.)
        also: crypto.createHash('sha256').update(JSON.stringify([dest.id, dest.baseUrl || dest.host || '', via, text, gs.map((g) => [g.bucket, g.prefix, g.read, g.hours, g.links])])).digest('hex'),
        ask: `Let ${place.name} receive keys from ${src.name}?`, what, always: `Always allow ${place.name}`, yes: 'Just this once', no: 'Don’t send' });
      if (ctx && ctx.onResume) ctx.onResume();
      if (r === 'none') throw Object.assign(new Error(`No answer from the user about handing keys from ${src.name} to ${place.name} (the card ran out of time). That isn't a no: ask them, then try again.`), { code: 6 });
      if (r !== 'allow' && r !== 'always') throw Object.assign(new Error(`The user said no to handing keys from ${src.name} to ${place.name}.`), { code: 2 });
      if (r === 'always') { const now = conns.get(sid); conns.update(sid, { handover: Object.assign({}, now.handover, { to: [...new Set(((now.handover || {}).to || []).concat(place.site))] }) }); }
    }
    // Each group: a new key, kept on its connection's page.
    const t = ctx && ctx.task && conns.task(ctx.task);
    const masks = [];
    for (const g of groups.values()) {
      const rid = crypto.randomBytes(4).toString('hex');
      g.key = await mint(g.src, policyOf(g), g.hours, 'pyl-' + rid);
      g.region = regionOf(g.src);
      masks.push(g.key.secret, g.key.token);
      const rec = { id: rid, to: place.site, toName: place.name, dest: dest.id, via, what: scopeWords(g), bucket: g.bucket, kind: g.links ? 'links' : 'key',
        at: Date.now(), until: g.key.until, fed: g.key.fed, keyId: g.key.id, task: t ? t.id : '', taskName: t ? (t.title || t.prompt || '').split('\n')[0].slice(0, 80) : '', who: (ctx && ctx.who) || '' };
      const now = conns.get(g.src.id);
      conns.update(g.src.id, { handed: [rec].concat(now.handed || []).slice(0, 200) });
    }
    // Fill in: inside JSON strings when the whole is JSON (so quotes stay right), else as text.
    const valueOf = (raw) => { const s = spots.find((x) => x.raw === raw); return render(s.o, s.g.key, s.g.region, dest); };
    const sub = (s) => s.replace(RE, (raw) => { const v = valueOf(raw); if (spots.find((x) => x.raw === raw).o.method) masks.push(v); return v; });
    let out;
    try {
      const j = JSON.parse(text);
      const walk = (v) => (typeof v === 'string' ? sub(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
      out = JSON.stringify(walk(j));
    } catch (e) { out = sub(text); }
    return { text: out, masks: masks.filter((v) => v && v.length >= 8) };
  }

  // A reply with what was handed over masked.
  const mask = (s, masks) => { let t = String(s); for (const v of masks || []) t = t.split(v).join('••••'); return t; };

  // S3 calls Pylon makes itself (a bucket's policy), signed with the connection's own key.
  async function s3(src, method, bucket, query, body) {
    const me = signedBy(src);
    const url = `${src.baseUrl.replace(/\/$/, '')}/${bucket}?${query}`;
    const headers = body ? { 'Content-Type': 'application/json' } : {};
    const s = AWS.sign({ method, url, headers, body: body || '', key: me.key, secret: me.secret, region: regionOf(src), service: 's3' });
    const res = await fetch(url, { method, headers: s.headers, body: body || undefined, signal: AbortSignal.timeout(30000) });
    return { status: res.status, text: await res.text() };
  }
  // Taking a key back before it ends: a temporary key can't be deleted, so the bucket's policy
  // refuses it (that key alone, by its name). Refusals for keys that have ended anyway are tidied
  // away at the same time.
  async function takeBack(srcId, rid) {
    const src = conns.get(srcId);
    const rec = src && (src.handed || []).find((r) => r.id === rid);
    if (!rec) throw new Error('That key isn’t on this connection.');
    if (rec.taken || rec.until < Date.now()) return rec;
    const got = await s3(src, 'GET', rec.bucket, 'policy');
    let pol = { Version: '2012-10-17', Statement: [] };
    if (got.status === 200) pol = JSON.parse(got.text);
    else if (got.status !== 404) throw new Error(`Couldn't read ${rec.bucket}'s policy: ${tag(got.text, 'Code') || got.status} ${tag(got.text, 'Message')}`);
    const ended = new Set((src.handed || []).filter((r) => r.until < Date.now()).map((r) => 'PylonTakeBack' + r.id));
    pol.Statement = [].concat(pol.Statement || []).filter((s) => !ended.has(s.Sid));
    pol.Statement.push({ Sid: 'PylonTakeBack' + rec.id, Effect: 'Deny', Principal: '*', Action: 's3:*', Resource: [`arn:aws:s3:::${rec.bucket}`, `arn:aws:s3:::${rec.bucket}/*`], Condition: { StringEquals: { 'aws:userid': rec.fed } } });
    const put = await s3(src, 'PUT', rec.bucket, 'policy', JSON.stringify(pol));
    if (put.status >= 300) throw new Error(`Couldn't take it back: ${tag(put.text, 'Code') || put.status} ${tag(put.text, 'Message')}`);
    const now = conns.get(srcId);
    conns.update(srcId, { handed: (now.handed || []).map((r) => (r.id === rid ? Object.assign({}, r, { taken: Date.now() }) : r)) });
    return rec;
  }
  // No more Always allow for a place: the next key there asks again.
  function forget(srcId, site) {
    const c = conns.get(srcId);
    if (!c) return;
    conns.update(srcId, { handover: Object.assign({}, c.handover, { to: ((c.handover || {}).to || []).filter((s) => s !== site) }) });
  }
  // For the connection's page: where keys may go, and what was handed over.
  function view(c) {
    const a = c.auth || {};
    const can = c.kind === 'api' && a.type === 'aws';
    const to = ((c.handover || {}).to || []).map((site) => {
      const rec = (c.handed || []).find((r) => r.to === site);
      return { site, name: (rec && rec.toName) || SV.defaultName(site.replace(/^conn:/, '')) };
    });
    return can || to.length || (c.handed || []).length ? { to, handed: (c.handed || []).slice(0, 50) } : null;
  }

  return { has, fill, mask, takeBack, forget, view, placeOf };
}

module.exports = { makeHandover, MAX_H };
