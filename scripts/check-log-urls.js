'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { Log, logLine } = require('../src/report');
const { logUrls } = require('../src/log-urls');

const site = 'https://example.invalid';
const error = (url) => 'Failed to load URL: ' + url + ' with error: ERR_BLOCKED_BY_RESPONSE';
const line = error(site + '/handoff?token=FAKE&redir=' + site + '/confirm/FAKE#FAKE');
const more = ['localhost:3000/cb?code=FAKE', 'site.com/cb?code=FAKE&state=FAKE', 'GET /auth/callback?code=FAKE',
  'site.com/login/FAKE', site + '/FAKE12cd', '{"code":"FAKE"}',
  ...['127.0.0.1:3000/cb', '[::1]:3000/cb', 'url:/cb', 'cb', 'myapp:/callback', '[a,/cb', '‘/cb'].map((p) => p + '?code=FAKE'),
  'cb#code=FAKE', 'cb&code=FAKE', '%2Fcb%3Fcode%3DFAKE', encodeURIComponent(encodeURIComponent(site + '/a?code=FAKE')),
  'pylon://login/FAKE', encodeURIComponent(site + '/a?token=FAKE'), 'https:\\u002F\\u002Fsite/a?token=FAKE',
  ...['c', 's', 'accept', 'session', 'code', 'confirmEmail'].map((route) => site + '/' + route + '/FAKE')];
for (const text of [...more, 'Authorization: Bearer FAKE', '{"access_token":"FAKE"}', 'token=FAKE',
  'ghp_' + 'FAKE'.repeat(6), 'eyJFAKEFAKEFAKE.eyJFAKEFAKEFAKE.FAKEFAKEFAKE']) assert(!logLine(text).includes('FAKE'), text);
const stack = 'file:///Users/me/Application%20Support/auth/index.js:10:5';
assert.equal(logLine(stack), stack);
for (const file of ['passkeys-main.js', 'typed-secret.js']) {
  const at = '    at run (/app/src/' + file + ':10:5)';
  assert.equal(logLine(at), at);
  assert(!logLine(at + ' FAKE').includes('FAKE'));
}
assert.equal(logLine(line), error(site + '/handoff'));
for (const code of ['ENOENT', 'ECONNREFUSED', 'rate_limit_exceeded']) {
  const text = JSON.stringify({ error: { code } });
  assert.equal(logLine(text), text);
}
const sample = 'ghp_' + 'FAKE'.repeat(9);
for (let n = 1; n <= sample.length; n++) {
  const text = 'word '.repeat(800).slice(0, 4000 - n) + sample;
  assert(!logLine(text).includes('FAKE'));
  assert(!logLine(text.slice(0, 4000)).includes('FAKE'));
}
for (const s of ['\\', 'a-b_', 'ab.cd.']) assert(logLine(s.repeat(200000 / s.length)).length <= 4000);
assert(!logLine(' '.repeat(3950) + site + '/cb?code=FAKE' + 'x'.repeat(5000)).includes('FAKE'));
assert.equal(logUrls(line), error(site + '/handoff'));
assert.equal(logUrls('https://dummy:FAKE@example.invalid/a/b#FAKE ' + site + '/c?FAKE'), site + '/a/b ' + site + '/c');
assert.equal(logUrls(JSON.stringify({ url: site + '/path?FAKE' })), JSON.stringify({ url: site + '/path' }));
for (const url of ['//example.invalid/confirm/FAKE', 'wss://example.invalid/a#FAKE', 'APP://login/path?FAKE',
  'https:\\/\\/example.invalid\\/verify\\/FAKE', site + '/magic-link/FAKE', site + '/' + 'FAKE'.repeat(12)]) {
  assert(!logUrls(url).includes('FAKE'));
}
const dir = fs.mkdtempSync(path.resolve('.check-log-'));
try {
  const file = path.join(dir, 'pylon.log'), log = new Log();
  for (const f of [file, file + '.1']) fs.writeFileSync(f, [line, ...more, ''].join('\n'));
  log.add('error', line);
  log.open(file);
  log.add('did', site + '/confirm/FAKE');
  log.add('crash', site + '/path#FAKE');
  for (const f of [file, file + '.1']) assert(!fs.readFileSync(f, 'utf8').includes('FAKE'));
  fs.appendFileSync(file, line);
  assert(!log.tail(10000).includes('FAKE'));
  assert(log.tail(10000).includes(error(site + '/handoff')));
} finally { fs.rmSync(dir, { recursive: true }); }
