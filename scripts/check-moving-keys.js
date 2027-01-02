'use strict';
// Which files stay behind in a move as they may hold a key (src/moving-keys.js), by name and by what's in them, and one that's
// in a project's versions too. Every key here is made up, and put together here, so that none stands in this file.
// By itself: node scripts/check-moving-keys.js
const fs = require('fs'), os = require('os'), path = require('path');
const K = require('../src/moving-keys'), F = require('../src/moving-files'), G = require('../src/moving-git');
const { Projects } = require('../src/projects');
const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moving-keys-')));
const bad = [], ok = (is, what) => { if (!is) bad.push(what); };
const made = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0'; // 40 long

for (const n of ['.env', '.env.local', '.env.vault', 'id_rsa', 'server.pem', 'AuthKey.p8', 'vpn.ovpn', '.npmrc', '.dockercfg', '.aws-credentials', 'kubeconfig', '.kube-config', 'kube_config', 'terraform.tfstate', 'terraform.tfstate.backup', 'terraform.tfvars', 'x.auto.tfvars.json',
  'wp-config.php', 'secret_key_base', 'credentials.json', 'auth.yaml', 'auth.txt', 'local.settings.json', 'service-account-1.json', 'client_secret_1.json', 'application_default_credentials.json', 'oauth.json', 'token.json', 'token.txt', 'shop-firebase-adminsdk-x1.json',
  'secrets.json', 'secrets.yaml', 'secret.yml', 'password.txt', 'passwords.csv', 'apikey.txt', 'api_keys.json', 'auth-token.txt', 'connection-string.txt', 'gcloud-key.json', 'my-service-key.json', 'privatekey.txt', 'rsa_key', 'cookies.sqlite']) ok(K.mayHoldKey(n), `goes by its name: ${n}`);
for (const n of ['.env.example', '.env.sample', '.env.template', '.env.dist', 'secrets.example.json', 'terraform.tfvars.example', 'id_rsa.pub', 'tokens.json', 'tokens.dark.json', 'tokenizer.json', 'tokenizer_config.json', 'secrets.js', 'passwords.ts', 'auth.js', 'token.py', 'api-keys.md',
  'keyboard.json', 'monkey.json', 'primary-key.json', 'hotkeys.json', 'package.json', 'README.md', 'mycredentialsinfo.md', 'authors.txt']) ok(!K.mayHoldKey(n), `stays by its name: ${n}`);

const pem = (body) => `-----BEGIN ${'PRIVATE'} KEY-----${body}-----END ${'PRIVATE'} KEY-----`;
const holds = [['keyfile', pem(`\n${made}${made}\n`)], ['x.js', `const k = "${pem('\\n' + made + '\\n')}";`], ['private.asc', `-----BEGIN PGP ${'PRIVATE'} KEY BLOCK-----\nVersion: 1\n\n${made}\n`],
  ['app.js', `new Client({ apiKey: '${'sk-' + 'ant-'}api03-${made}' })`], ['notes.md', `use ${'gh' + 'p_'}${made.slice(0, 36)}`], ['deploy.sh', `export AWS_SECRET_ACCESS_KEY=${made}`],
  ['config.json', `{"db":{"host":"x","password":"hunter22hunter"}}`], ['config.json', `{\n  "auths": { "r.example.com": { "auth": "${made}" } }\n}`], ['database.yml', 'production:\n  password: hunter22hunter # the real one\n'],
  ['smtp.conf', 'user = me\npassword = hunter22hunter\n'], ['aws.json', `{ "secretAccessKey": "${made}" }`], ['cluster.yaml', `users:\n- user:\n    client-key-data: ${made}\n`], ['settings.py', 'DB = "postgres://shop:hunter22@db.shop.test/x"'], ['.env.example', `API_KEY=${made}`],
  ['google.json', `{ "current_key": "${'AI' + 'za'}${made.slice(0, 35)}" }`], ['plain.txt', `key id ${'AK' + 'IA'}${'1B2C3D4E5F6G7H8J'}`], ['x.toml', `t = "${'sk_' + 'live_'}${made}"`], ['x.ini', `hook=${'xox' + 'b-'}${made}`]];
for (const [n, s] of holds) ok(K.keyInText(n, s), `goes with a key in it: ${n}: ${s.slice(0, 50)}`);
const plain = [['pem.js', `if (s.startsWith('-----BEGIN ${'PRIVATE'} KEY-----')) return parse(s);`], ['README.md', `Set ${'sk-' + 'ant-'}api03-your-key-here, or ${'gh' + 'p_'}xxxxxxxxxxxxxxxxxxxx1`], ['app.js', `const password = form.password1234;\nconst o = { apiKey: process.env.API_KEY1 };`],
  ['config.json', '{"password":"${DB_PASSWORD_1}","apiKey":"<your-key-1>","secret":"changeme123"}'], ['database.yml', 'password: <%= ENV["DB_PASSWORD_1"] %>\npassword: postgres\n'], ['de.json', '{"password":"Passwort","newPassword":"Mindestens 8 Zeichen","token":"Schlüssel"}'],
  ['package.json', '{"dependencies":{"generate-password":"^1.7.1","secret":"2.0.0-beta1"}}'], ['compose.yml', 'DATABASE_URL: postgres://postgres:postgres1@localhost:5432/x'], ['web.js', `firebase({ apiKey: "${'AI' + 'za'}${made.slice(0, 35)}" })`], ['theme.json', '{"token":"color.blue.500"}']];
for (const [n, s] of plain) ok(!K.keyInText(n, s), `stays without a key: ${n}: ${s.slice(0, 60)}`);
// Text made to keep a search busy: each in a moment.
for (const s of ['password', 'postgres://', 'a', 'a1', 'password=', 'token: a1b2', `-----BEGIN ${'PRIVATE'} KEY-----`, 'sk-' + 'ant-', ' ', 'auth\t', '://a:', 'secret"\t']) {
  const t = Date.now(); K.keyInText('x.json', s.repeat(Math.ceil(65536 / s.length)).slice(0, 65536)); ok(Date.now() - t < 1500, `slow (${Date.now() - t} ms): ${s}`);
}

(async () => {
  // Found in a folder; not looked for where nobody asked, nor in .git; and taken as it is where it came by that name.
  const d = path.join(top, 'f'), w = (r, f, s) => { fs.mkdirSync(path.dirname(path.join(r, f)), { recursive: true }); fs.writeFileSync(path.join(r, f), s); };
  w(d, 'config.json', holds[6][1]); w(d, 'a.txt', 'a'); w(d, '.git/notes', pem(`\n${made}\n`)); w(d, 'kubeconfig', 'x'); w(d, 'pic.bin', Buffer.from([0, 1, 2]));
  const names = (l) => l.left.map((x) => `${x.p} ${x.why}`).sort().join();
  const look = () => true;
  ok(names(await F.list(d, { look })) === 'config.json key,kubeconfig key', `in a folder: ${names(await F.list(d, { look }))}`);
  ok(names(await F.list(d)) === 'kubeconfig key' && names(await F.list(d, { look, may: () => true })) === '', 'asked for otherwise');

  // In a project's versions: it stops and names it; once the user said it may go, the file goes as its history does.
  const P = new Projects({ data: path.join(top, 'data'), wsDir: () => path.join(top, 'ws'), env: async () => Object.assign({}, process.env, { HOME: top }), changed() {} });
  P.shutIn = () => null;
  fs.mkdirSync(path.join(top, 'ws')); fs.mkdirSync(path.join(top, 'data'));
  const id = P.add('w', 'Shop').id, code = P.code(id), dir = P.dir(id);
  w(code, 'credentials.json', 'made up'); w(code, 'src/settings.json', holds[6][1]); w(code, 'a.txt', 'a'); await P.inLine(id, () => P.settle(id, 'x'));
  w(code, '.env', 'never in the versions');
  const go = async () => {
    const parts = { p: await F.list(dir, { look }) }, repos = [{ dir: P.gitDir(id), at: 'Shop', part: 'p', under: 'Code/' }];
    repos[0].also = new Set(parts.p.left.filter((x) => x.why === 'key').map((x) => x.p.slice(5)));
    const before = names(parts.p), saved = await G.keysIn(P, repos, path.join(top, 'look'));
    await G.withHistory(parts, repos, saved, { p: dir });
    return { before, named: [...new Set(saved.flatMap((x) => Object.values(x.files)))].sort().join(), after: names(parts.p), files: parts.p.files };
  };
  const r = await go();
  ok(r.before === 'Code/.env key,Code/credentials.json key,Code/src/settings.json key', `left: ${r.before}`);
  ok(r.named === 'credentials.json,src/settings.json', `named in the versions: ${r.named}`);
  ok(r.after === 'Code/.env key' && r.files['Code/credentials.json'] && r.files['Code/src/settings.json'], `with its history: ${r.after}`);
  // (one that held a key once, and doesn't any more: by what was in it, never said itself)
  w(code, 'old.json', holds[6][1] + '\n'); w(code, 'pic.bin', Buffer.from([0, 255, 10, 0])); w(code, 'ä.txt', 'ä'.repeat(50)); await P.inLine(id, () => P.settle(id, 'y')); w(code, 'old.json', '{}'); await P.inLine(id, () => P.settle(id, 'z'));
  const o = await go(); ok(o.named === 'credentials.json,old.json,src/settings.json' && o.files['Code/old.json'] && !/hunter/.test(JSON.stringify(o)), `held one once: ${o.named}`);
  // (what's in it now isn't what was saved: that stays)
  w(code, 'credentials.json', 'another, not saved'); const c = await go();
  ok(/Code\/credentials\.json key/.test(c.after) && !c.files['Code/credentials.json'], `one not saved yet went along: ${c.after}`);

  // There: changed on both sides, both are kept, though its name says key.
  const h = (await F.list(dir, { only: ['Code/credentials.json'], may: () => true })).files['Code/credentials.json'];
  const plan = F.plan({ 'Code/credentials.json': h }, { 'Code/credentials.json': { h: 'theirs' } }, { 'Code/credentials.json': { h: 'base' } }, [], 'X');
  ok(!!h && plan.length === 1 && plan[0].do === 'beside', `changed in both: ${JSON.stringify(plan)}`);
  if (bad.length) { console.error(bad.join('\n')); process.exitCode = 1; } else console.log('Files that may hold a key, in a move: all right.');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => fs.rmSync(top, { recursive: true, force: true }));
