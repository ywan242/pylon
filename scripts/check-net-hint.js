'use strict';
// A connection dropped right away: the fetch fails where it's awaited, and nothing is thrown past it (src/net-hint.js).
const net = require('net'), assert = require('assert');
const real = net.Socket.prototype.setTypeOfService;
if (!real) process.exit(0);
net.Socket.prototype.setTypeOfService = function setTypeOfService() { throw Object.assign(new Error('setTypeOfService EINVAL'), { syscall: 'setTypeOfService' }); };
require('../src/net-hint');
const s = net.createServer((c) => { c.on('error', () => {}); c.once('data', () => c.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok')); }).listen(0, '127.0.0.1', async () => {
  assert.strictEqual(await (await fetch(`http://127.0.0.1:${s.address().port}/`)).text(), 'ok');
  process.exit(0);
});
