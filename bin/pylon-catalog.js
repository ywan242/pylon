#!/usr/bin/env node
'use strict';
// Publishing Pylon's app catalog (docs/APPS.md, The catalog). The catalog is a GitHub repo:
//   apps/<id>/          an app made for Pylon (app.json, page/, functions.js) and its catalog.json:
//                       { "v": 3, "blurb": "One line for people", "cat": "Work", "notes": "What's new", "icon": "icon.svg" }
//   dist/               what Pylon reads: index.json, index.json.sig and each app's bundle
//
//   node bin/pylon-catalog.js keygen <private-key-file> [--url <dist address>]
//       a new signing key: the private key goes in the file (keep it out of every repo); its public
//       key, and the catalog's address, go in src/catalog-config.json, which Pylon ships with
//   node bin/pylon-catalog.js build <catalog-folder> --key <private-key-file>
//       checks each app, writes its bundle, and signs a new index
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Apps, APPS_API } = require('../src/apps');
const { appFiles } = require('../src/app-files');

const CONFIG = path.join(__dirname, '..', 'src', 'catalog-config.json');
const MAX_BUNDLE = 5 * 1024 * 1024;
const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;
const die = (m) => { console.error(m); process.exit(1); };
const flag = (args, k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };

function keygen(args) {
  const file = args[0];
  if (!file) die('Say where the private key goes: keygen <private-key-file>');
  if (fs.existsSync(file)) die(`${file} is already there. Pick another file, or keep using that key.`);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const cfg = readJson(CONFIG, {});
  cfg.key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  if (flag(args, '--url')) cfg.url = flag(args, '--url');
  fs.writeFileSync(CONFIG, JSON.stringify({ url: cfg.url || '', key: cfg.key }, null, 2) + '\n');
  console.log(`The private key is in ${file} (only you can read it). Keep it out of every repo.`);
  console.log(`src/catalog-config.json has the public key${cfg.url ? ' and the address' : '; add the address with --url'}.`);
}

const fileValue = (buf) => { const s = buf.toString('utf8'); return Buffer.from(s, 'utf8').equals(buf) ? s : { b64: buf.toString('base64') }; };
function iconOf(dir, rel) {
  if (!rel) return '';
  const f = path.join(dir, rel);
  if (!fs.existsSync(f)) die(`${dir}: its icon ${rel} isn't there.`);
  const type = /\.svg$/i.test(f) ? 'image/svg+xml' : /\.png$/i.test(f) ? 'image/png' : die(`${rel}: an icon is .svg or .png.`);
  const buf = fs.readFileSync(f);
  if (buf.length > 64 * 1024) die(`${rel} is too big for an icon (up to 64 KB).`);
  return `data:${type};base64,${buf.toString('base64')}`;
}

function build(args) {
  const root = args[0];
  const keyFile = flag(args, '--key');
  if (!root || !keyFile) die('build <catalog-folder> --key <private-key-file>');
  const key = crypto.createPrivateKey(fs.readFileSync(keyFile));
  const appsDir = path.join(root, 'apps'), dist = path.join(root, 'dist');
  const St = new Apps(appsDir);
  const ids = fs.existsSync(appsDir) ? fs.readdirSync(appsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];
  const out = [];
  for (const id of ids) {
    const dir = path.join(appsDir, id);
    if (!ID_RE.test(id)) die(`apps/${id}: a folder name is lowercase letters, digits and -.`);
    const meta = readJson(path.join(dir, 'catalog.json'), null);
    if (!meta) die(`apps/${id}: no catalog.json (v, blurb, cat, notes, icon).`);
    if (!Number.isInteger(meta.v) || meta.v < 1) die(`apps/${id}/catalog.json: v is a whole number, 1 or more.`);
    const raw = readJson(path.join(dir, 'app.json'), null);
    if (!raw) die(`apps/${id}: no app.json.`);
    if (raw.cmd !== id) die(`apps/${id}: app.json's cmd is “${raw.cmd}”; it must be the folder's name.`);
    let app;
    try { app = St.get(id); } catch (e) { die(e.message); }
    const wrong = St.problems(id);
    if (wrong.length) die(`${id}: ${wrong.join(' ')}`);
    const files = {};
    let size = 0;
    for (const r of appFiles(dir)) {
      if (r === 'catalog.json' || r === meta.icon) continue;
      const buf = fs.readFileSync(path.join(dir, r));
      size += buf.length;
      files[r] = fileValue(buf);
    }
    const bundle = Buffer.from(JSON.stringify({ v: 1, id, files }));
    if (bundle.length > MAX_BUNDLE) die(`apps/${id} is too big (${Math.round(size / 1024)} KB; up to ${MAX_BUNDLE / 1024 / 1024} MB).`);
    const file = `apps/${id}-${meta.v}.json`;
    fs.mkdirSync(path.join(dist, 'apps'), { recursive: true });
    fs.writeFileSync(path.join(dist, file), bundle);
    out.push({ id, cmd: id, name: app.name, about: app.about, blurb: String(meta.blurb || app.about).slice(0, 120), cat: meta.cat || '', notes: meta.notes || '', icon: iconOf(dir, meta.icon), v: meta.v, api: APPS_API, size: bundle.length, sha256: crypto.createHash('sha256').update(bundle).digest('hex'), file });
    console.log(`${id} v${meta.v} · ${Math.round(bundle.length / 1024)} KB`);
  }
  const index = Buffer.from(JSON.stringify({ v: 1, at: new Date().toISOString(), apps: out }, null, 2));
  fs.mkdirSync(path.join(dist, 'apps'), { recursive: true });
  fs.writeFileSync(path.join(dist, 'index.json'), index);
  fs.writeFileSync(path.join(dist, 'index.json.sig'), crypto.sign(null, index, key).toString('base64') + '\n');
  // Bundles no version names any more.
  const keep = new Set(out.map((a) => a.file));
  for (const f of fs.readdirSync(path.join(dist, 'apps'))) if (!f.startsWith('.') && !keep.has('apps/' + f)) fs.rmSync(path.join(dist, 'apps', f));
  console.log(`Signed an index of ${out.length} app${out.length === 1 ? '' : 's'} in ${dist}. Commit and push dist/ to publish.`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'keygen') keygen(rest);
else if (cmd === 'build') build(rest);
else die('node bin/pylon-catalog.js keygen <private-key-file> [--url <dist address>]\nnode bin/pylon-catalog.js build <catalog-folder> --key <private-key-file>');
