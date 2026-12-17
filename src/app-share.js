'use strict';
// Sharing an app (docs/APPS.md, Sharing): its files go over the share relay as named values, one
// per file, plus what it is (meta). Whoever opens the link installs it on their own Mac and picks
// which of their connections fill its roles. Each version the owner publishes comes in by itself,
// unless it needs a connection they haven't picked, or a newer Pylon: then they're asked, and keep
// the version they have until they say yes. Guests only receive: the link is a view link.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const crypto = require('crypto');
const { appFiles, hashOf, keepCopy } = require('./builds');
const { CMD_RE, RESERVED, APPS_API } = require('./apps');

const MAX_BYTES = 700 * 1024; // what fits in one change on the relay, sealed
const KIND_WORD = { web: 'website', api: 'API', ssh: 'SSH host' };

const readJson = (f, d) => KEEP.readJson(f, d);
function writeJson(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); KEEP.writeJson(f, v); }
// A file as a value: its text, or { b64 } when it isn't text.
function fileValue(buf) { const s = buf.toString('utf8'); return Buffer.from(s, 'utf8').equals(buf) ? s : { b64: buf.toString('base64') }; }
const fileBuf = (v) => (v && typeof v === 'object' && v.b64 ? Buffer.from(v.b64, 'base64') : Buffer.from(String(v), 'utf8'));
const stampOf = (values) => crypto.createHash('sha256').update(JSON.stringify(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex').slice(0, 16);
const filesOf = (values) => Object.entries(values).filter(([k]) => k.startsWith('f:')).map(([k, v]) => [k.slice(2), v]);
// A path from someone else: only plain relative paths inside the app, never its data or Pylon's.
const safeRel = (r) => typeof r === 'string' && r.length < 300 && !r.startsWith('/') && !r.includes('\\') && r.split('/').every((p) => p && p !== '.' && p !== '..' && !p.startsWith('.')) && !/^(data|assets)(\/|$)/.test(r);

function makeAppShare(M) {
  // M: bundle(ws), conns(), share(), prompt(p, cb), openApp(cmd), wsNow(), switchWs(ws), version(), workspaces()
  const sharedFile = (St, cmd) => path.join(St.folder(cmd), '.pylon', 'shared.json');
  const sharedOf = (St, cmd) => readJson(sharedFile(St, cmd), null);
  let picks = null; // the roles picked on the Install card, for create()

  // What goes out: each file, and what it is.
  function read(ws, cmd) {
    const B = M.bundle(ws);
    const dir = B.apps.folder(cmd);
    const app = B.apps.get(cmd);
    const b = B.builds && B.builds.byCmd(cmd);
    const last = b && b.versions.length ? b.versions[b.versions.length - 1] : null;
    const out = { meta: { cmd, name: app.name, about: app.about, uses: app.uses, v: last ? last.v : 0, notes: last ? last.notes : '', api: APPS_API, pylon: M.version() } };
    let size = 0;
    for (const r of appFiles(dir)) {
      const buf = fs.readFileSync(path.join(dir, r));
      size += buf.length;
      out['f:' + r] = fileValue(buf);
    }
    if (size > MAX_BYTES) throw new Error(`${app.name} is too big to share (${Math.round(size / 1024)} KB of files; up to ${MAX_BYTES / 1024} KB).`);
    return out;
  }

  // The files of a version, in place of the ones there: its data and Pylon's records stay.
  function putFiles(St, cmd, values) {
    const dir = St.folder(cmd);
    fs.mkdirSync(dir, { recursive: true });
    const next = new Map(filesOf(values).filter(([r]) => safeRel(r)));
    for (const r of appFiles(dir)) if (!next.has(r)) { try { fs.rmSync(path.join(dir, r)); } catch (e) { /* gone */ } }
    for (const [r, v] of next) {
      let buf = fileBuf(v);
      // Its command here may differ from the owner's (a name that was taken): app.json says which.
      if (r === 'app.json') { try { const j = JSON.parse(buf.toString('utf8')); j.cmd = cmd; buf = Buffer.from(JSON.stringify(j, null, 2)); } catch (e) { /* its problems will say */ } }
      fs.mkdirSync(path.dirname(path.join(dir, r)), { recursive: true });
      fs.writeFileSync(path.join(dir, r), buf);
    }
    St.cache.delete(cmd);
    St.watch();
  }

  // The command it gets here: the owner's, or with their name after it when that's taken.
  function cmdFor(St, want, from) {
    if (!St.exists(want) && !RESERVED.has(want)) return want;
    const who = String(from || 'shared').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10) || 'shared';
    for (let n = 1; n < 100; n++) {
      const c = `${want.slice(0, 23 - who.length - (n > 1 ? String(n).length : 0))}-${who}${n > 1 ? n : ''}`;
      if (CMD_RE.test(c) && !St.exists(c)) return c;
    }
    throw new Error('Couldn’t find a name for it.');
  }

  // Connections of the right kind for a role, and the one Pylon would pick.
  function choices(u) {
    const list = M.conns().list().filter((c) => c.kind === u.kind);
    const like = u.like;
    const fit = list.find((c) => like && ((c.hosts || []).some((h) => h === like || h.endsWith('.' + like) || like.endsWith('.' + h)) || String(c.baseUrl || c.host || '').toLowerCase().includes(like)));
    return { list, pick: (fit || list[0] || {}).id || '' };
  }
  const roleLabel = (role, u) => `${role[0].toUpperCase()}${role.slice(1)} (${KIND_WORD[u.kind] || u.kind}${u.access === 'write' ? ', changes things' : ''})`;
  const roleField = (role, u, value) => {
    const c = choices(u);
    return { name: 'role:' + role, label: roleLabel(role, u), options: c.list.map((x) => ({ value: x.id, label: x.name })).concat([{ value: '', label: 'None' }]), value: value !== undefined ? value : c.pick };
  };
  const pickedRoles = (values) => { const r = {}; for (const [k, v] of Object.entries(values || {})) if (k.startsWith('role:') && v) r[k.slice(5)] = v; return r; };

  // Someone's app: on this Mac, with the connections they picked.
  function create(ws, title, values, by) {
    const meta = values.meta || {};
    const St = M.bundle(ws).apps;
    const cmd = cmdFor(St, String(meta.cmd || 'app'), by);
    putFiles(St, cmd, values);
    St.setLocal(cmd, Object.assign({}, St.local(cmd), { roles: (picks && picks.roles) || {} }));
    writeJson(sharedFile(St, cmd), { from: by, cmd: meta.cmd, v: meta.v || 0, hash: hashOf(St.folder(cmd)), at: Date.now() });
    picks = null;
    return cmd;
  }

  // A new version from the owner: in, unless it needs more than it had.
  function write(ws, cmd, values, by) {
    const St = M.bundle(ws).apps;
    const sh = sharedOf(St, cmd);
    if (!sh || !St.exists(cmd)) return;
    const meta = values.meta || {};
    if ((meta.v || 0) === sh.v && sh.v) return;
    if (sh.kept && sh.kept === stampOf(values)) return; // theirs kept over this one
    const need = needs(St, cmd, meta) || (changedHere(St, cmd, sh) ? { why: 'changed' } : null);
    if (need) { writeJson(sharedFile(St, cmd), Object.assign(sh, { pending: { v: meta.v || 0, why: need.why } })); M.changed(); offerUpdate(ws, cmd); return; }
    if (!sh.hash) keepCopy(St.folder(cmd), meta.v); // came before Pylon noted what came: maybe changed since
    putFiles(St, cmd, values);
    delete sh.pending;
    writeJson(sharedFile(St, cmd), Object.assign(sh, { v: meta.v || 0, hash: hashOf(St.folder(cmd)), at: Date.now() }));
    M.changed();
    M.toast(`${meta.name || cmd} updated${meta.v ? ' to v' + meta.v : ''}`);
  }
  // Whether the person here (or their agent) changed its files since they came.
  const changedHere = (St, cmd, sh) => !!sh.hash && sh.hash !== hashOf(St.folder(cmd));
  // What a version needs that this Mac hasn't said yes to: a newer Pylon, or a role that's new or
  // now changes things.
  function needs(St, cmd, meta) {
    if ((meta.api || 1) > APPS_API) return { why: 'pylon' };
    let cur = {};
    try { cur = St.get(cmd).uses; } catch (e) { /* has problems: anything new counts */ }
    const roles = Object.entries(meta.uses || {}).filter(([r, u]) => !cur[r] || cur[r].kind !== u.kind || (u.access === 'write' && cur[r].access !== 'write')).map(([r]) => r);
    return roles.length ? { why: 'roles', roles } : null;
  }
  // The card for a version that's waiting.
  const offered = new Set();
  function offerUpdate(ws, cmd) {
    const St = M.bundle(ws).apps;
    const sh = sharedOf(St, cmd);
    const s = M.share().find('apps', ws, cmd);
    if (!sh || !sh.pending || !s || offered.has(ws + ':' + cmd)) return;
    const values = M.share().values(s);
    const meta = values.meta || {};
    const mine = changedHere(St, cmd, sh);
    const need = needs(St, cmd, meta) || (mine ? { why: 'changed', roles: [] } : null);
    if (!need) { write(ws, cmd, values, sh.from); return; }
    offered.add(ws + ':' + cmd);
    const done = () => offered.delete(ws + ':' + cmd);
    const name = meta.name || cmd;
    if (need.why === 'pylon') {
      M.prompt({ from: sh.from, title: `${name} v${meta.v} needs a newer Pylon`, detail: `You keep v${sh.v} until you update.`, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, done);
      return;
    }
    M.prompt({ from: sh.from, title: `Update ${name}${meta.v ? ` to v${meta.v}` : ''}?`, detail: [mine ? 'You changed this app. Updating replaces your changes; a copy is kept.' : '', meta.notes || ''].filter(Boolean).join(' '), tone: 'needs', plainRows: true,
      fields: need.roles.map((r) => roleField(r, meta.uses[r])),
      buttons: [{ id: 'update', label: 'Update', primary: true }, { id: 'keep', label: mine ? 'Keep mine' : `Keep v${sh.v}` }] }, (choice, v) => {
      done();
      if (choice === 'keep' && mine) { const x = sharedOf(St, cmd); if (x) { delete x.pending; writeJson(sharedFile(St, cmd), Object.assign(x, { kept: stampOf(values) })); M.changed(); } }
      if (choice !== 'update') return;
      if (mine) keepCopy(St.folder(cmd), meta.v);
      St.setLocal(cmd, Object.assign({}, St.local(cmd), { roles: Object.assign({}, (St.local(cmd) || {}).roles, pickedRoles(v)) }));
      putFiles(St, cmd, values);
      const x = sharedOf(St, cmd);
      delete x.pending;
      writeJson(sharedFile(St, cmd), Object.assign(x, { v: meta.v || 0, hash: hashOf(St.folder(cmd)), at: Date.now() }));
      M.changed();
      M.toast(`${name} updated${meta.v ? ' to v' + meta.v : ''}`);
    });
  }

  // The Install card, for an app's link.
  function offerInstall(link, info, values) {
    const meta = values.meta || {};
    const name = meta.name || info.title;
    if ((meta.api || 1) > APPS_API) { M.prompt({ from: info.from, title: `${name} needs a newer Pylon`, detail: 'Update Pylon, then open the link again.', tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); return; }
    const ws = M.wsNow();
    const as = cmdFor(M.bundle(ws).apps, String(meta.cmd || 'app'), info.from);
    const wl = M.workspaces();
    const fields = Object.entries(meta.uses || {}).map(([r, u]) => roleField(r, u));
    if (wl.length > 1) fields.push({ name: 'ws', label: 'Into', options: wl.map((w) => ({ value: w.id, label: w.name })), value: ws });
    const rows = [];
    if (as !== meta.cmd) rows.push({ label: 'Installs as', value: as });
    M.prompt({ from: info.from, title: `Install ${name}?`, detail: meta.v ? `v${meta.v}` : '', plainRows: true, rows, fields,
      buttons: [{ id: 'install', label: 'Install', primary: true }, { id: 'no', label: 'Not now' }] }, async (choice, v) => {
      if (choice !== 'install') return;
      picks = { roles: pickedRoles(v) };
      try {
        const w = M.workspaces().some((x) => x.id === (v && v.ws)) ? v.ws : ws;
        const s = await M.share().accept(link, w);
        if (w !== M.wsNow()) M.switchWs(w);
        M.openApp(s && M.share().S.get(s.id) ? M.share().S.get(s.id).item : as);
      } catch (e) { picks = null; M.prompt({ title: 'Couldn’t install it', detail: e.message, tone: 'needs', buttons: [{ id: 'ok', label: 'OK', primary: true }] }, () => {}); }
    });
  }

  // The sidebar's word on an app someone shared: whose it is, and a version that's waiting.
  function mark(ws, cmd) {
    const sh = sharedOf(M.bundle(ws).apps, cmd);
    if (!sh) return null;
    return { from: sh.from, v: sh.v, waiting: sh.pending ? sh.pending.v : 0, newer: !!(sh.pending && sh.pending.why === 'pylon'), stopped: !!sh.stopped };
  }
  // They stopped sharing it: it stays, without updates.
  function stopped(ws, cmd) {
    const St = M.bundle(ws).apps;
    const sh = sharedOf(St, cmd);
    if (sh) { sh.stopped = true; delete sh.pending; writeJson(sharedFile(St, cmd), sh); M.changed(); }
  }
  const isGuest = (ws, cmd) => !!sharedOf(M.bundle(ws).apps, cmd);

  const adapter = {
    label: 'App',
    title: (ws, cmd) => { try { return M.bundle(ws).apps.get(cmd).name; } catch (e) { return cmd; } },
    exists: (ws, cmd) => M.bundle(ws).apps.exists(cmd),
    read, write, create,
  };
  return { adapter, offerInstall, offerUpdate, mark, stopped, isGuest, putFiles, cmdFor, roleField, pickedRoles, needs };
}

module.exports = { makeAppShare, safeRel };
