'use strict';
// Exercise the real S3 signer at both entry points. No account or network needed.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { makePylon } = require('../src/pylon');
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pylon-upload-'));
const conn = { id: 'bucket', name: 'Bucket', kind: 'api', baseUrl: 'https://bucket.s3.us-east-1.amazonaws.com',
  auth: { type: 'aws' }, secretId: 1 };
const original = global.fetch;
const requests = [];
global.fetch = async (_, req) => { requests.push(req); return new Response('ok'); };

(async () => {
  const p = makePylon({ dataDir: path.join(dir, 'data'), usable: () => true,
    vault: { get: () => ({ fields: {} }), list: () => [] },
    conns: { find: () => conn, get: () => conn, list: () => [conn], markUsed() {}, setState() {} } });
  const ctx = { cwd: dir, who: 'Test' }, run = Symbol();
  p.runBack({ key: run, started: Date.now(), conns: [conn.id], who: ctx.who }, ctx);
  const binary = Buffer.from([0x50, 0x4b, 0, 255, 128, 195, 40]);
  for (const body of [binary, Buffer.alloc(67 * 1024, binary), Buffer.from('café'), Buffer.alloc(0)]) {
    fs.writeFileSync(path.join(dir, 'file'), body);
    const r = await p.proxy(run, conn.id, { method: 'PUT', path: '/file', headers: {}, body });
    assert.equal(r.status, 200, String(r.body));
    const a = await p.command(['api', conn.id, 'PUT', '/file', '--data', '@file'], ctx);
    assert.equal(a.code, 0, a.out);
    assert.equal(requests.length, 2);
    if (body.equals(Buffer.from('café'))) assert.equal(typeof requests[1].body, 'string');
    for (const req of requests.splice(0)) {
      assert.deepEqual(Buffer.from(req.body || ''), body);
      assert.equal(new Headers(req.headers).get('x-amz-content-sha256'), createHash('sha256').update(body).digest('hex'));
    }
  }
  console.log('S3 upload bytes and hashes match for pyl run and pyl api --data @file.');
})().finally(() => {
  global.fetch = original;
  fs.rmSync(dir, { recursive: true, force: true });
}).catch(e => { console.error(e); process.exitCode = 1; });
