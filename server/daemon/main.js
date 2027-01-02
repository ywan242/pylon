'use strict';
// The daemon of a machine that was rented for someone's Pylon (docs/SERVER-CLOUD.md). It's root's, and no agent can change it.
// It calls Cloud, never the other way, and does only what's in `orders`: no order has a command, an address or a version in it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sign, read, seal, open, headerOf, sha256, fingerprint, point, pair, pem } = require('./signed');
const { Look, run, json, text } = require('./look');

const CONF = process.env.PYLON_CLOUD || '/etc/pylon-cloud.json', FOLDER = process.env.PYLON_DAEMON || '/var/lib/pylon-daemon';
const DAY = 86400000, AFTER = 2 * 3600000; // a key to seal to: a day, and two hours more for what's on its way
// How long a backup and a restore are waited for: longer than they may take themselves (pylon-backup.service; RESTORE, in hours), so
// none is called failed while it goes on.
const BACKUP = 6.5 * 3600000, RESTORE = 12;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const conf = json(text(CONF));
// (http only to this machine itself: for tests.)
if (!/^https:\/\/|^http:\/\/127\.0\.0\.1(:\d+)?$/.test(conf.cloud || '')) { console.error('No cloud to call.'); process.exit(1); }
const FILE = path.join(FOLDER, 'state.json');
const S = Object.assign({ key: '', server: '', name: '', cloud: '', cloudKeys: null, keys: 0, joined: 0, to: null, device: false, from: '', asked: 0, seals: [], done: [], results: [] }, json(text(FILE)));
// (On the disk before it's relied on: a power cut must not do an order twice, nor lose the key.)
const save = () => whole(FILE, S);
function whole(file, what) {
  const f = fs.openSync(file + '.new', 'w', 0o600);
  fs.writeSync(f, JSON.stringify(what)); fs.fsyncSync(f); fs.closeSync(f); fs.renameSync(file + '.new', file);
}
if (!S.key) { S.key = pem(pair().privateKey); save(); }
const key = crypto.createPrivateKey(S.key), jwk = point(crypto.createPublicKey(key).export({ format: 'jwk' }));
const look = new Look();
// It begins with a kept copy and waits for its key: no backup is made meanwhile (server/backup.sh looks), and no link goes out.
const WAITS = path.join(FOLDER, 'waits');
// The name it was ordered under. Text from outside: one line, and short.
const nameOf = (s) => (typeof s === 'string' ? [...s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()].slice(0, 60).join('').trim() : '');
// Who this is, for Pylon (src/on-server.js, own-name.js). link: one more device may come in, since then.
const tellPylon = () => { fs.writeFileSync('/opt/pylon/cloud.json.new', JSON.stringify({ server: S.server, ...(S.name && { name: S.name }), ...(S.asked && { link: S.asked }) }), { mode: 0o644 }); fs.renameSync('/opt/pylon/cloud.json.new', '/opt/pylon/cloud.json'); };
let doing = ''; // what the machine is busy with, as the report says it

// The key others seal to, for this machine alone: a new one each day, signed by this machine.
function sealing() {
  const now = Date.now(), last = S.seals[S.seals.length - 1];
  if (last && last.until - AFTER > now) return last.text;
  const p = pair(), pub = point(p.publicKey.export({ format: 'jwk' })), kid = fingerprint(pub), until = now + DAY + AFTER;
  S.seals = S.seals.filter((s) => s.until > now).concat({ kid, key: pem(p.privateKey), until, text: sign({ iss: S.server, seal: { kid, ...pub }, until: new Date(until).toISOString() }, key, { typ: 'pylon-seal+jwt' }) });
  save();
  return S.seals[S.seals.length - 1].text;
}

async function ask(where, content, stop) {
  const body = JSON.stringify(content), now = Math.floor(Date.now() / 1000);
  const token = sign({ iss: S.server || undefined, aud: conf.cloud, iat: now, jti: crypto.randomUUID(), path: where, content_sha256: sha256(body) }, key);
  const r = await fetch(`${conf.cloud}/v1${where}`, { method: 'POST', body, redirect: 'error', headers: { 'daemon-token': token, 'content-type': 'application/json' }, signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(70000)]) : AbortSignal.timeout(70000) });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error(`${where}: HTTP ${r.status} ${String(json(t).error || '').slice(0, 40)}`), { status: r.status });
  return json(t);
}

/* ---------- What Cloud can ask ---------- */
// Each → its result (or 'done'). `later`: done once the result has been sent, as it ends this program.
const orders = {
  report: async () => { await report(); },
  cancelled: async () => {}, // (tickets: none opens this machine)
  restart: async (o) => {
    if (o.what === 'machine') return { later: () => run('systemctl', ['reboot']) };
    if (o.what !== 'pylon') return { result: 'refused' };
    const r = await run('systemctl', ['restart', 'pylon'], 200000);
    return { result: r.ok ? 'done' : 'failed' };
  },
  // Which one, and whether it's ours, root's own updater finds out (pylon-root tend): Cloud only says "now".
  update: async () => { fs.rmSync('/opt/pylon/looked', { force: true }); await run('systemctl', ['start', '--no-block', 'pylon-tend']); },
  back_up: async () => {
    if (fs.existsSync(WAITS)) return { result: 'refused' };
    const r = await run('systemctl', ['start', 'pylon-backup'], BACKUP), l = json(text('/var/lib/pylon-backup/last.json'));
    return r.ok && l.ok === true ? { copy: String(l.id || ''), size: Number(l.size) || 0 } : { result: 'failed', why: String(l.why || 'It didn’t start.').slice(0, 300) };
  },
  shut_down: async () => ({ result: 'going', later: () => run('systemctl', ['poweroff']) }),
  // The first device's link once more, to another key. Never once a device has connected: Cloud could let itself in.
  link: async (o) => {
    if (S.device || S.from || (await look.all({ joined: S.joined })).known) return { result: 'has_device' };
    fingerprint(o.to);
    S.to = point(o.to); save(); await report();
    return {};
  },
};
// The key to the copy this machine begins with, sealed by the user's Pylon: Cloud only carries it. Inside: { key, server, to }.
orders.key = async (o) => {
  if (!S.from || !fs.existsSync(WAITS)) return { result: 'refused' };
  const s = S.seals.find((x) => x.kid === (headerOf(o.sealed) || {}).kid && x.until > Date.now());
  if (!s) return { result: 'refused', why: 'seal_changed' };
  const k = json(open(o.sealed, s.key));
  if (k.server !== S.server || !/^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{4}$/.test(k.key || '')) return { result: 'refused' };
  // (A service of its own: this one may not write in the home folders. The key goes in by its input, so it's in no list of programs.)
  const r = await run('systemd-run', ['--quiet', '--wait', '--pipe', '--collect', '--unit=pylon-restore', `--property=RuntimeMaxSec=${RESTORE}h`, '/opt/pylon/current/server/restore.sh', '--over', '--which', S.from], (RESTORE + 0.5) * 3600000, k.key + '\n');
  if (!r.ok) { console.error('The copy wasn’t put back:', r.err.slice(-300)); return r.code === 3 ? { result: 'wrong_key' } : { result: 'failed' }; }
  // Whoever gave the key and isn't one of its devices gets one link. Cloud can't ask for it: it has no key that opens a copy.
  if (k.to) { S.to = point(k.to); S.asked = Date.now(); } else S.to = null;
  save(); tellPylon(); fs.rmSync(WAITS, { force: true });
  return {};
};
const SLOW = { back_up: 'backing_up', key: 'restoring' }; // these run on while it listens

async function carryOut(t) {
  const m = read(t, S.cloudKeys), o = m && m.content;
  if (!o || m.header.typ !== 'pylon-order+jwt' || o.server !== S.server || typeof o.order !== 'string' || !(Date.parse(o.until) > Date.now())) return;
  if (S.results.some((r) => r.order === o.order)) return; // (its result is on its way)
  const was = S.done.find((d) => d.order === o.order);
  if (was) { if (was.result) S.results.push(was); save(); return; } // (Cloud didn't hear the result: that again, never the order)
  if (!Object.hasOwn(orders, o.do)) { finish({ order: o.order, result: 'refused' }); return; }
  S.done = S.done.concat({ order: o.order }).slice(-500); save();
  const go = async () => {
    let r;
    try { r = (await orders[o.do](o)) || {}; } catch (e) { console.error(`${o.do}:`, e.message); r = { result: 'refused' }; }
    const { later, ...result } = r;
    finish({ order: o.order, result: 'done', ...result });
    if (!later) return;
    await Promise.race([tell(), sleep(8000)]).catch(() => {});
    await later();
  };
  if (!SLOW[o.do]) return go();
  if (doing) { finish({ order: o.order, result: 'busy' }); return; }
  doing = SLOW[o.do];
  changed();
  go().finally(() => { doing = ''; changed(); });
}
function finish(r) {
  const d = S.done.find((x) => x.order === r.order);
  if (d) Object.assign(d, r); else S.done.push(r);
  S.results.push(d || r); save();
  if (listening) listening.abort(); // (it listens without them: again, with them)
}

/* ---------- Talking ---------- */
// Cloud's keys change now and then. Each change is signed with one known already, in their order: also a machine that was
// off for a year finds its way to today's.
function follow(list) {
  for (const t of Array.isArray(list) ? list : []) {
    const m = read(t, S.cloudKeys);
    if (!m || m.header.typ !== 'pylon-keys+jwt' || m.content.iss !== S.cloud || !(m.content.n > S.keys) || !(m.content.keys || []).length) continue;
    S.cloudKeys = m.content.keys; S.keys = m.content.n; save();
  }
}
let told = '';
async function report(only) {
  const a = await look.all({ joined: S.joined, doing });
  const now = JSON.stringify([a.link, a.last > S.joined, a.added, doing, fs.existsSync(WAITS), a.report.state, a.report.step, a.report.up, a.report.since, a.report.version, a.report.why, a.report.update, a.report.backup]);
  if (only && now === told) return;
  const waits = fs.existsSync(WAITS);
  if (waits && !doing && a.report.state === 'running') a.report.state = 'needs_key';
  // Only one that was really here, on this machine, counts: Cloud charges from then on. A copy brings devices it knew.
  const here = Math.max(a.last, a.added) > S.joined;
  if (!waits && here && !S.device) { S.device = true; save(); }
  // Once a new one has come in, no link goes out again, whatever Pylon says later.
  if (S.to && !waits && a.added > (S.asked || S.joined)) { S.to = null; if (S.asked) { S.asked = 0; tellPylon(); } save(); }
  if (S.to && !waits && !doing && a.link && (!a.known || S.asked)) {
    const until = new Date(parseInt(a.link.split('#')[1].split('.')[1], 36) * 1000 || Date.now() + DAY).toISOString();
    a.report.link = { sealed: seal(JSON.stringify({ link: a.link, server: S.server, until }), S.to), until };
  }
  a.report.device = S.device;
  await ask('/daemon/report', { ...a.report, seal: sealing() });
  told = now;
}
async function tell(stop) {
  const sent = S.results.slice(), a = await ask('/daemon/wait', { keys: S.keys, results: sent, now: !stop || sent.length > 0 }, stop);
  S.results = S.results.filter((r) => !sent.includes(r)); save();
  follow(a.keys);
  return a.orders || [];
}
let listening = null, soon = null;
// Each minute, and within a few seconds of anything that changes.
async function watch() {
  for (let n = 0; ; n++) {
    await report(n % 12 !== 0).catch((e) => { if (n % 12 === 0) console.error('Report:', e.message); });
    await new Promise((r) => { soon = r; setTimeout(r, 5000); });
  }
}
const changed = () => { if (soon) soon(); };
async function main() {
  let pause = 500, watching = false;
  for (;;) {
    try {
      if (!S.cloudKeys) {
        const a = await ask('/daemon/join', { code: conf.code, key: jwk });
        if (!a.server || !a.cloud_keys) throw new Error('/daemon/join: an answer without a place');
        Object.assign(S, { server: a.server, name: nameOf(a.name), cloud: a.cloud || conf.cloud, cloudKeys: a.cloud_keys, keys: a.keys || 0, to: a.to ? point(a.to) : null, from: /^[0-9a-f]{8,64}$/.test(a.from || '') ? a.from : '', joined: Date.now() });
        if (S.from) fs.writeFileSync(WAITS, '');
        save();
        console.log(`Joined as ${S.server}.`);
        // (Used up now. It goes from here too: whole or not at all, as without this file it calls nobody.)
        whole(CONF, { cloud: conf.cloud });
      }
      if (!watching) { tellPylon(); watching = true; watch(); }
      listening = new AbortController();
      let list;
      try { list = await tell(listening.signal); } catch (e) { if (listening.signal.aborted) continue; throw e; } finally { listening = null; }
      for (const t of list) await carryOut(t);
      pause = 500;
    } catch (e) {
      if (pause > 4000) console.error('Cloud:', e.message);
      await sleep(pause); pause = Math.min(pause * 2, 30000);
    }
  }
}
// pylon-root storage: where backups go and the keys to it, good until what it says. For server/backup-lib.sh, which asks again before that.
if (process.argv[2] === 'storage') ask('/daemon/storage', {}).then((a) => { console.log(JSON.stringify(a)); }).catch((e) => { console.error(e.message); process.exitCode = 1; });
else main();
