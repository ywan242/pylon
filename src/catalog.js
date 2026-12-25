'use strict';
// Apps from Pylon's catalog (docs/APPS.md, The catalog): a GitHub repo of apps made for Pylon. Its
// index lists each app (what it is, its version, its bundle's hash) and is signed with the
// catalog's key; Pylon checks the signature with the public key it ships with (catalog-config.json),
// and each bundle against the hash in the index, so only apps the catalog published get in.
// Installing one is like installing a shared app: its files go in the workspace's Apps folder and
// the user picks which connections fill its roles. New versions come in by themselves unless they
// need a connection the user hasn't picked, or a newer Pylon, or the user has changed the app: then
// they ask.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const crypto = require('crypto');
const { APPS_API } = require('./apps');
const { hashOf, keepCopy } = require('./app-files');

const MAX_BUNDLE = 5 * 1024 * 1024;
const FRESH = 24 * 3600 * 1000;         // look for new versions once a day
const SOON = 3600 * 1000;               // and when All apps opens, if the last look is older than this
const ID_RE = /^[a-z][a-z0-9-]{0,40}$/;

const readJson = (f, d) => KEEP.readJson(f, d);
function writeJson(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); KEEP.writeJson(f, v); }

// Where the catalog is and the key it's signed with. A test copy (PYLON_DEV) may point at another.
function config() {
  if (process.env.PYLON_DEV && process.env.PYLON_CATALOG_URL) return { url: process.env.PYLON_CATALOG_URL, key: process.env.PYLON_CATALOG_KEY || '' };
  const c = readJson(path.join(__dirname, 'catalog-config.json'), {});
  return { url: c.url || '', key: c.key || '' };
}
const withSlash = (u) => (u.endsWith('/') ? u : u + '/');

// The index's bytes, checked against its signature (base64) with the catalog's public key (base64 DER).
function verify(raw, sig, key) {
  try { return crypto.verify(null, Buffer.from(raw), crypto.createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), Buffer.from(String(sig).trim(), 'base64')); } catch (e) { return false; }
}
function parseIndex(raw) {
  const j = JSON.parse(raw);
  if (!j || j.v !== 1 || !Array.isArray(j.apps)) throw new Error('Not a catalog index');
  return j.apps.filter((a) => a && ID_RE.test(a.id) && ID_RE.test(a.cmd) && a.name && /^[a-f0-9]{64}$/.test(a.sha256) && /^[a-z0-9][a-z0-9._/-]*\.json$/i.test(a.file) && !a.file.includes('..'));
}

function makeCatalog(M) {
  // M: dataDir, bundle(ws), workspaces(), wsNow(), switchWs(ws), prompt(p, cb), toast(text), changed(),
  // openApp(cmd), appShare() (its putFiles, cmdFor, roleField, pickedRoles, needs)
  const cacheFile = path.join(M.dataDir, 'catalog.json');
  let cache = readJson(cacheFile, null); // { raw, sig, at }
  let apps = [];
  let busy = null;
  const cfg = config();
  const on = !!(cfg.url && cfg.key);
  if (cache && on && verify(cache.raw, cache.sig, cfg.key)) { try { apps = parseIndex(cache.raw); } catch (e) { apps = []; } } else cache = null;

  const markFile = (St, cmd) => path.join(St.folder(cmd), '.pylon', 'catalog.json');
  const markOf = (St, cmd) => readJson(markFile(St, cmd), null);
  const entry = (id) => apps.find((a) => a.id === id) || null;
  // The installed app for a catalog id in a workspace, if there is one.
  function installed(St, id) {
    for (const a of St.list()) { const m = markOf(St, a.cmd); if (m && m.id === id) return a.cmd; }
    return '';
  }

  async function get(url) {
    // GitHub turns some requests away (503); a moment later it answers.
    let r;
    for (const wait of [1000, 3000, 8000, 0]) {
      r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'cache-control': 'no-cache' } });
      if (r.status < 500 || !wait) break;
      await new Promise((ok) => setTimeout(ok, wait));
    }
    if (!r.ok) throw new Error(`The catalog answered ${r.status}`);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_BUNDLE) throw new Error('Too big');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BUNDLE) throw new Error('Too big');
    return buf;
  }
  // The index, again from the catalog: kept only when its signature holds.
  function refresh(force) {
    if (!on) return Promise.resolve(false);
    if (!force && cache && Date.now() - cache.at < SOON) return Promise.resolve(false);
    if (busy) return busy;
    busy = (async () => {
      try {
        const base = withSlash(cfg.url);
        const [raw, sig] = await Promise.all([get(base + 'index.json'), get(base + 'index.json.sig')]);
        if (!verify(raw, sig.toString('utf8'), cfg.key)) throw new Error('The catalog’s signature doesn’t match');
        apps = parseIndex(raw.toString('utf8'));
        cache = { raw: raw.toString('utf8'), sig: sig.toString('utf8').trim(), at: Date.now() };
        writeJson(cacheFile, cache);
        M.changed();
        await updates();
        return true;
      } catch (e) { console.error('catalog:', e.message); return false; } finally { busy = null; }
    })();
    return busy;
  }
  // An app's bundle, checked against the hash the signed index gives: its files as values ('f:<path>').
  async function bundleOf(e) {
    const buf = await get(withSlash(cfg.url) + e.file);
    if (crypto.createHash('sha256').update(buf).digest('hex') !== e.sha256) throw new Error(`${e.name}’s files don’t match the catalog`);
    const j = JSON.parse(buf.toString('utf8'));
    const values = {};
    for (const [rel, v] of Object.entries((j && j.files) || {})) values['f:' + rel] = v;
    let app = {};
    try { app = JSON.parse(typeof values['f:app.json'] === 'string' ? values['f:app.json'] : ''); } catch (err) { throw new Error(`${e.name} has no app.json`); }
    return { values, meta: { cmd: e.cmd, name: e.name, v: e.v, notes: e.notes || '', api: e.api || 1, uses: app.uses || {} } };
  }

  // What Get more lists: the catalog's apps you have in no workspace (one made here under the same name counts).
  const getting = new Set(), failed = new Set(), asking = new Set(); // asking: its Install card is open
  function available() {
    if (!on) return [];
    const have = new Set(M.workspaces().flatMap((w) => { const St = M.bundle(w.id).apps; return St.cmds().flatMap((cmd) => ['cmd:' + cmd, 'id:' + (markOf(St, cmd) || {}).id]); }));
    return apps.filter((a) => !have.has('cmd:' + a.cmd) && !have.has('id:' + a.id)).map((a) => ({ id: a.id, getting: getting.has(a.id), failed: failed.has(a.id), name: a.name, about: a.blurb || a.about || '', cat: a.cat || '', icon: /^data:image\/(svg\+xml|png);/.test(a.icon || '') ? a.icon : '' }));
  }

  function apply(St, cmd, e, b, roles) {
    const S = M.appShare();
    const was = markOf(St, cmd);
    if (was && was.hash !== hashOf(St.folder(cmd))) keepCopy(St.folder(cmd), e.v); // the user's own changes, or maybe so
    S.putFiles(St, cmd, b.values);
    if (roles) St.setLocal(cmd, Object.assign({}, St.local(cmd), { roles: Object.assign({}, (St.local(cmd) || {}).roles, roles) }));
    writeJson(markFile(St, cmd), { id: e.id, v: e.v, icon: e.icon || '', hash: hashOf(St.folder(cmd)), at: Date.now() });
  }
  // Whether the user (or their agent) changed its files since they came from the catalog.
  const changedHere = (St, cmd, m) => !!m.hash && m.hash !== hashOf(St.folder(cmd));

  // Get, on the Apps page: into the workspace shown, without a card. One that uses connections, or
  // needs a newer Pylon, has its card.
  async function getApp(id) {
    const e = entry(id);
    if (!e || getting.has(id) || asking.has(id)) return;
    if ((e.api || 1) > APPS_API) { offerInstall(id); return; }
    const ws = M.wsNow();
    getting.add(id); failed.delete(id);
    M.changed();
    try {
      const b = await bundleOf(e);
      if (Object.keys(b.meta.uses).length) { offerInstall(id, b); return; }
      if (!M.workspaces().some((w) => w.id === ws)) throw new Error(`The workspace for ${e.name} is gone`);
      const St = M.bundle(ws).apps;
      if (installed(St, id)) return;
      const cmd = M.appShare().cmdFor(St, e.cmd, 'app');
      apply(St, cmd, e, b);
      M.got(ws, cmd);
    } catch (err) { console.error('catalog:', err.message); failed.add(id); } finally { getting.delete(id); M.changed(); }
  }

  // The Install card for one of the catalog's apps.
  function offerInstall(id, b) {
    const e = entry(id);
    const fail = (msg) => M.prompt({ title: 'Couldn’t install it', detail: msg, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {});
    if (!e) return fail('It’s no longer in the catalog.');
    if ((e.api || 1) > APPS_API) { M.prompt({ title: `${e.name} needs a newer Pylon`, detail: 'Update Pylon, then get it again.', tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); return; }
    const S = M.appShare();
    const ws = M.wsNow();
    const St = M.bundle(ws).apps;
    const as = S.cmdFor(St, e.cmd, 'app');
    const wl = M.workspaces();
    const fields = Object.entries(b.meta.uses).map(([r, u]) => S.roleField(r, u));
    if (wl.length > 1) fields.push({ name: 'ws', label: 'Into', options: wl.map((w) => ({ value: w.id, label: w.name })), value: ws });
    const rows = as !== e.cmd ? [{ label: 'Installs as', value: as }] : [];
    asking.add(id); // one card at a time
    M.prompt({ from: '', title: `Install ${e.name}?`, detail: e.blurb || '', plainRows: true, rows, fields,
      buttons: [{ id: 'install', label: 'Install', primary: true }, { id: 'no', label: 'Not now' }] }, (choice, v) => {
      asking.delete(id);
      if (choice !== 'install') return;
      try {
        const w = wl.some((x) => x.id === (v && v.ws)) ? v.ws : ws;
        const St2 = M.bundle(w).apps;
        if (installed(St2, e.id)) return;
        const cmd = w === ws ? as : S.cmdFor(St2, e.cmd, 'app');
        apply(St2, cmd, e, b, S.pickedRoles(v));
        M.changed();
        if (w !== M.wsNow()) M.switchWs(w);
        M.openApp(cmd);
      } catch (err) { fail(err.message); }
    });
  }

  // New versions, in every workspace: in by themselves, unless they need more than they had.
  async function updates() {
    for (const w of M.workspaces()) {
      const St = M.bundle(w.id).apps;
      for (const a of St.list()) {
        const m = markOf(St, a.cmd);
        const e = m && entry(m.id);
        if (!e || !(e.v > (m.v || 0)) || m.kept === e.v) continue;
        // Waiting already, unless it waited for a newer Pylon and this is it.
        if (m.pending && m.pending.v === e.v && !(m.pending.why === 'pylon' && (e.api || 1) <= APPS_API)) continue;
        let b;
        try { b = await bundleOf(e); } catch (err) { console.error('catalog:', err.message); continue; }
        const need = (e.api || 1) > APPS_API ? { why: 'pylon' } : M.appShare().needs(St, a.cmd, b.meta) || (changedHere(St, a.cmd, m) ? { why: 'changed' } : null);
        if (need) { writeJson(markFile(St, a.cmd), Object.assign(m, { pending: { v: e.v, why: need.why } })); M.changed(); continue; }
        apply(St, a.cmd, e, b);
        M.changed();
        M.toast(`${e.name} updated to v${e.v}`);
      }
    }
  }
  // Opening an app with a version waiting: the card for it.
  const offered = new Set();
  async function offerUpdate(ws, cmd) {
    const St = M.bundle(ws).apps;
    const m = markOf(St, cmd);
    const e = m && m.pending && entry(m.id);
    if (!e || offered.has(ws + ':' + cmd)) return;
    offered.add(ws + ':' + cmd);
    const done = () => offered.delete(ws + ':' + cmd);
    if ((e.api || 1) > APPS_API) { M.prompt({ title: `${e.name} v${e.v} needs a newer Pylon`, detail: `You keep v${m.v} until you update.`, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, done); return; }
    let b;
    try { b = await bundleOf(e); } catch (err) { done(); return; }
    const S = M.appShare();
    const mine = changedHere(St, cmd, m);
    const need = S.needs(St, cmd, b.meta) || (mine ? { roles: [] } : null);
    if (!need) { done(); apply(St, cmd, e, b); M.changed(); M.toast(`${e.name} updated to v${e.v}`); return; }
    M.prompt({ from: '', title: `Update ${e.name} to v${e.v}?`, detail: [mine ? 'You changed this app. Updating replaces your changes; a copy is kept.' : '', e.notes || ''].filter(Boolean).join(' '), tone: 'needs', plainRows: true,
      fields: need.roles.map((r) => S.roleField(r, b.meta.uses[r])),
      buttons: [{ id: 'update', label: 'Update', primary: true }, { id: 'keep', label: mine ? 'Keep mine' : `Keep v${m.v}` }] }, (choice, v) => {
      done();
      // Theirs kept: not asked again for this version.
      if (choice === 'keep' && mine) { const x = markOf(St, cmd); if (x) { delete x.pending; writeJson(markFile(St, cmd), Object.assign(x, { kept: e.v })); M.changed(); } }
      if (choice !== 'update') return;
      apply(St, cmd, e, b, S.pickedRoles(v));
      M.changed();
      M.toast(`${e.name} updated to v${e.v}`);
    });
  }

  // The sidebar's word on an app from the catalog: its icon, and a version that's waiting.
  function mark(ws, cmd) {
    const m = markOf(M.bundle(ws).apps, cmd);
    if (!m) return null;
    return { v: m.v, blurb: (entry(m.id) || {}).blurb || '', icon: /^data:image\/(svg\+xml|png);/.test(m.icon || '') ? m.icon : '', waiting: m.pending ? m.pending.v : 0, newer: !!(m.pending && m.pending.why === 'pylon') };
  }
  // Remove one installed from the catalog: its folder goes, data and all (it can be got again).
  function remove(ws, cmd) {
    const St = M.bundle(ws).apps;
    if (!markOf(St, cmd)) return false;
    fs.rmSync(St.folder(cmd), { recursive: true, force: true });
    St.cache.delete(cmd);
    M.changed();
    return true;
  }

  let timer = null;
  function start() {
    if (!on) return;
    setTimeout(() => refresh(!cache || Date.now() - cache.at > FRESH), 5000);
    timer = setInterval(() => refresh(true), FRESH);
    timer.unref();
  }
  return { on, start, refresh, available, getApp, offerUpdate, mark, remove, isFrom: (ws, cmd) => !!markOf(M.bundle(ws).apps, cmd) };
}

module.exports = { makeCatalog, verify, parseIndex };
