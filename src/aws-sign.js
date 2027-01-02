'use strict';
// AWS Signature Version 4: how AWS APIs (S3 and the rest) check who sent a request. Pylon
// signs each call with an access key from the vault, so agents call AWS without ever seeing it.
// https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html
const crypto = require('crypto');

const sha256 = (x) => crypto.createHash('sha256').update(x).digest('hex');
const hmac = (key, x) => crypto.createHmac('sha256', key).update(x).digest();
// RFC 3986: everything but A-Z a-z 0-9 - _ . ~ is percent-encoded.
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// The service and region an AWS address is for: s3.us-east-2.amazonaws.com, my-bucket.s3.eu-west-1
// .amazonaws.com, s3.amazonaws.com (us-east-1), ec2.ap-northeast-1.amazonaws.com, sts.amazonaws.com…
function scopeOf(host) {
  const h = String(host || '').toLowerCase();
  const m = /(?:^|\.)([a-z0-9-]+)[.-]((?:[a-z]{2}(?:-gov)?-[a-z]+-\d))\.amazonaws\.com(?:\.cn)?$/.exec(h);
  if (m) return { service: m[1] === 'dualstack' ? 's3' : m[1], region: m[2] };
  const g = /(?:^|\.)([a-z0-9-]+)\.amazonaws\.com$/.exec(h);
  if (g) return { service: g[1], region: 'us-east-1' };
  return { service: '', region: '' };
}

// An address that is one of AWS's APIs (sts.us-west-2.amazonaws.com), not a website or a machine its customers keep there.
function isApi(at) {
  const h = String(at || '').trim().replace(/^https?:\/\//i, '').split(/[/?#:]/)[0].toLowerCase(), s = scopeOf(h).service;
  return !!s && !/^(s3-website|elb|rds|cache|redshift|compute(-\d+)?)$/.test(s);
}

// Signs a request in place: adds Host, X-Amz-Date, X-Amz-Content-Sha256 (S3) and Authorization
// (and X-Amz-Security-Token for temporary keys). `headers` is a plain object.
function sign({ method, url, headers, body, key, secret, token, region, service, now }) {
  const u = new URL(url);
  const scope0 = scopeOf(u.hostname);
  region = region || scope0.region;
  service = service || scope0.service;
  if (!region || !service) throw new Error(`Can't tell the AWS region and service from ${u.hostname}; give them on the connection (--region, --service).`);
  const t = (now || new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = t.slice(0, 8);
  const payload = sha256(body === undefined || body === null ? '' : body);
  const h = {};
  for (const [k, v] of Object.entries(headers)) h[k.toLowerCase()] = String(v).trim().replace(/\s+/g, ' ');
  h.host = u.host;
  h['x-amz-date'] = t;
  if (service === 's3') h['x-amz-content-sha256'] = payload;
  if (token) h['x-amz-security-token'] = token;
  const names = Object.keys(h).sort();
  // S3 signs the path as sent (each segment encoded once); other services normalise it too.
  const path = u.pathname.split('/').map((s) => enc(decodeURIComponent(s))).join('/') || '/';
  const query = [...u.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canonical = [method.toUpperCase(), path, query, names.map((n) => `${n}:${h[n]}\n`).join(''), names.join(';'), payload].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha256(canonical)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + secret, day), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(toSign).digest('hex');
  const out = Object.assign({}, headers);
  for (const k of Object.keys(out)) if (['host', 'x-amz-date', 'x-amz-content-sha256', 'x-amz-security-token', 'authorization'].includes(k.toLowerCase())) delete out[k];
  out['X-Amz-Date'] = t;
  if (service === 's3') out['X-Amz-Content-Sha256'] = payload;
  if (token) out['X-Amz-Security-Token'] = token;
  out.Authorization = `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  return { headers: out, region, service };
}

// A link anyone can use for one request until it ends (S3's presigned URL): the signature goes in
// the address instead of a header. `seconds` up to 7 days; a temporary key's link ends with the key.
function presign({ method, url, key, secret, token, region, seconds, now }) {
  const u = new URL(url);
  const t = (now || new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = t.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const q = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${key}/${scope}`, 'X-Amz-Date': t, 'X-Amz-Expires': String(Math.max(1, Math.min(604800, Math.floor(seconds)))), 'X-Amz-SignedHeaders': 'host' };
  if (token) q['X-Amz-Security-Token'] = token;
  const path = u.pathname.split('/').map((s) => enc(decodeURIComponent(s))).join('/') || '/';
  const query = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join('&');
  const canonical = [method.toUpperCase(), path, query, `host:${u.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha256(canonical)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + secret, day), region), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(toSign).digest('hex');
  return `${u.protocol}//${u.host}${path}?${query}&X-Amz-Signature=${signature}`;
}

module.exports = { sign, scopeOf, presign, isApi };
