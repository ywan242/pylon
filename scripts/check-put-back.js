'use strict';
// A backup put back says when it was made: server/backup-parts.js put leaves <data>/server/put-back (src/on-server.js reads it).
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { execFileSync } = require('child_process');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-put-')), data = path.join(home, '.config', 'Pylon'), from = Date.parse('2026-12-30T14:05:00Z');
const parts = (what) => execFileSync(process.execPath, [path.join(__dirname, '..', 'server', 'backup-parts.js'), what, home], { stdio: ['ignore', 'ignore', 'inherit'] });
try {
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(path.join(home, 'Pylon')); fs.writeFileSync(path.join(home, 'Pylon', 'a.txt'), 'a');
  parts('copy'); fs.utimesSync(path.join(data, 'backup-copies', 'take'), new Date(from), new Date(from)); parts('put');
  const file = path.join(data, 'server', 'put-back'), said = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(said.from, from); assert(Math.abs(Date.now() - said.at) < 60000);
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600); assert.strictEqual(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
  assert(!fs.existsSync(path.join(data, 'backup-copies')));
} finally { fs.rmSync(home, { recursive: true, force: true }); }
