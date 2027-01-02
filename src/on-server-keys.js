'use strict';
// The devices' keys to the backups, on the rented machine itself (docs/CLOUD-PYLON.md). A device gives its own over its connection
// (home.js, backup-key); this Pylon only hands it on: the backups are root's. Through small files, as in on-server.js:
//   <data>/server/keys/<who>   one line, that one's key; empty: it opens them no more. Root takes it and deletes the file
//   /opt/pylon/keys.json       whose keys open the backups now: { <who>: since when }
//   /opt/pylon/cloud.json      this machine's number at Cloud: { server }
// who: mac-<the device's id>, paper-<the id of the device that made it>.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { typed } = require('./cloud-seal');

const WAITS = 20000; // a backup may be at work, or none made yet: then the device asks again later

// o: { dir: Pylon's data, root: /opt/pylon, waits: ms (tests) }
function makeKeys({ dir, root, waits = WAITS }) {
  const own = path.join(dir, 'server', 'keys'), sums = path.join(dir, 'server', 'keys-given.json');
  const json = (f) => { try { const v = JSON.parse(fs.readFileSync(f, 'utf8')); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const put = (f, text) => { fs.writeFileSync(f + '.new', text, { mode: 0o600 }); fs.renameSync(f + '.new', f); };
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const cloud = () => json(path.join(root, 'cloud.json'));
  // (With .new beside it a file is on its way: root leaves those alone.)
  const has = (who) => !!json(path.join(root, 'keys.json'))[who] && !fs.existsSync(path.join(own, who));
  function leave(who, key) {
    const was = json(sums);
    if (key && was[who] === sha(key) && (has(who) || fs.existsSync(path.join(own, who)))) return;
    fs.mkdirSync(own, { recursive: true, mode: 0o700 });
    put(path.join(own, who), key ? `${key}\n` : '');
    if (key) was[who] = sha(key); else delete was[who];
    put(sums, JSON.stringify(was));
  }
  return {
    // a: nothing (does it take one?), or { key, paper }. → { takes, server }, or whose keys are in the backups by now
    async answer(d, a) {
      const server = String(cloud().server || '');
      if (!a.key) return { takes: !!server, server };
      const all = [['mac', a.key], ...(a.paper ? [['paper', a.paper]] : [])];
      if (!server || !/^[0-9a-f]{12}$/.test(d.id) || !all.every(([, k]) => typed(k) === k)) throw new Error('No key it can take.');
      for (const [what, key] of all) leave(`${what}-${d.id}`, key);
      const said = () => Object.fromEntries(all.map(([what]) => [what, has(`${what}-${d.id}`)]));
      for (const until = Date.now() + waits; !Object.values(said()).every(Boolean) && Date.now() < until;) await new Promise((r) => setTimeout(r, 250));
      return { server, ...said() };
    },
    // Disconnected: its key opens the next backups no more. The one on paper stays: it's for when every device is lost.
    // (before: what it was here earlier. Brought back from a backup, only root's list still says that it has one.)
    off(d) { for (const id of [d.id, ...(d.before || [])]) { const who = `mac-${id}`; if (json(sums)[who] || has(who)) leave(who, ''); } },
  };
}

module.exports = { makeKeys };
