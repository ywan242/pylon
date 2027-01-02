'use strict';
// A rented server's Pylon goes by the name it was ordered under (src/own-name.js), as its daemon (server/daemon/main.js) heard
// it from Cloud, here a made-up one. Anywhere else a Pylon is called as its machine is.
const { spawn } = require('child_process');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const SRC = path.join(__dirname, '../src'), problems = [], same = (a, b, what) => { if (a !== b) problems.push(`${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`); };
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'own-name-')), wait = (ms) => new Promise((r) => setTimeout(r, ms));

// own-name.js as on `platform`, its folder at root.
const LINK = require('../src/link'), machine = LINK.deviceName();
function names(platform, server = root) {
  const own = Object.getOwnPropertyDescriptor(process, 'platform'), was = process.env.PYLON_SERVER, at = require.resolve(path.join(SRC, 'own-name'));
  Object.defineProperty(process, 'platform', { ...own, value: platform }); process.env.PYLON_SERVER = server; delete require.cache[at];
  try { return require(at); } finally { Object.defineProperty(process, 'platform', own); if (was === undefined) delete process.env.PYLON_SERVER; else process.env.PYLON_SERVER = was; }
}
const put = (o) => fs.writeFileSync(path.join(root, 'cloud.json'), typeof o === 'string' ? o : JSON.stringify(o));

function pylon() {
  const early = names('linux');
  same(early.deviceName(), machine, 'before it’s heard'); put({ server: 'res_1' }); same(early.deviceName(), machine, 'with no name'); same(early.orderedName(), '', 'none');
  put({ server: 'res_1', name: 'my-pylon' }); same(early.deviceName(), 'My Pylon', 'heard while Pylon runs');
  put('{'); same(early.deviceName(), 'My Pylon', 'kept'); same(names('linux').deviceName(), machine, 'a broken file');
  put({ name: { a: 1 } }); same(names('linux').deviceName(), machine, 'no text');
  put({ name: `${'a'.repeat(59)}😀 x\n\u202ey` }); const long = names('linux').deviceName(); let sent = ''; try { sent = encodeURIComponent(long); } catch (e) { /* half a sign */ }
  if (!sent || long.length > 60 || /[\p{Cc}\p{Cf}]/u.test(long)) problems.push(`a long one: ${JSON.stringify(long)}`);
  put({ name: 'my-pylon' }); same(names('darwin').deviceName(), machine, 'on a Mac'); same(names('linux', '').deviceName(), machine, 'on no server');
}

// The daemon itself, twice: it joins, and starts again with its code used up. Its file for Pylon is at /opt/pylon: put at root here.
async function daemon(name, want) {
  const dir = fs.mkdtempSync(path.join(root, 'd-')), conf = path.join(dir, 'conf.json'), file = path.join(dir, 'cloud.json'), js = path.join(dir, 'daemon'), asked = [];
  fs.mkdirSync(js); for (const f of fs.readdirSync(path.join(__dirname, '../server/daemon'))) fs.writeFileSync(path.join(js, f), fs.readFileSync(path.join(__dirname, '../server/daemon', f), 'utf8').replaceAll('/opt/pylon/cloud.json', file));
  const cloud = http.createServer((q, r) => {
    let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
      asked.push([q.url, b]); r.setHeader('content-type', 'application/json');
      if (q.url === '/v1/daemon/wait') { setTimeout(() => r.end('{}'), 300); return; }
      r.end(JSON.stringify(q.url === '/v1/daemon/join' ? { server: 'res_1', cloud_keys: [{ kty: 'EC' }], ...(name !== undefined && { name }) } : {}));
    });
  });
  await new Promise((r) => cloud.listen(0, '127.0.0.1', r));
  fs.writeFileSync(conf, JSON.stringify({ cloud: `http://127.0.0.1:${cloud.address().port}`, code: 'made-up-code' }));
  for (const time of ['joined', 'started again']) {
    fs.rmSync(file, { force: true });
    const p = spawn(process.execPath, [path.join(js, 'main.js')], { env: { ...process.env, PYLON_CLOUD: conf, PYLON_DAEMON: dir }, stdio: 'ignore' });
    for (let i = 0; i < 400 && !(fs.existsSync(file) && asked.some(([u]) => u === '/v1/daemon/report')); i++) await wait(25);
    p.kill('SIGKILL'); await new Promise((r) => (p.exitCode !== null || p.signalCode ? r() : p.once('exit', r)));
    let got = {}; try { got = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* said below */ }
    same(got.server, 'res_1', `${time}, its number`); same(got.name, want, `${time}, its name`);
  }
  cloud.closeAllConnections(); cloud.close();
  same(asked.filter(([u]) => u === '/v1/daemon/join').length, 1, 'it joins once');
  if (want && asked.some(([, b]) => b.includes(want))) problems.push('its name is in what it says to Cloud');
}

(async () => {
  pylon();
  await Promise.all([daemon('my-pylon', 'my-pylon'), daemon(' a\n\u202eb\u0000 ' + 'c'.repeat(99), `a b ${'c'.repeat(56)}`), daemon(undefined, undefined), daemon(7, undefined)]);
  fs.rmSync(root, { recursive: true, force: true });
  if (problems.length) { console.error(`A server’s own name:\n  ${problems.join('\n  ')}`); process.exit(1); }
  console.log('A rented server’s Pylon goes by the name it was ordered under.');
})();
