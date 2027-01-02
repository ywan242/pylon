'use strict';
// This device's keys to the backups of the user's Pylons in the cloud (docs/CLOUD-PYLON.md). Each device of theirs makes one of its
// own and gives it to that Pylon over their own connection; one more can be written on paper. Nobody else has one: not Cloud, not
// us. They're in the same sealed file as what was ordered (Kept), and stay until the backups they open are gone (cloud-entry.js).
const crypto = require('crypto');
const fs = require('fs');
const KEEP = require('./keep');
const { Refused } = require('./account');
const { newKey } = require('./cloud-seal');

const AGAIN = 30 * 60000; // a key not in the backups yet (the first backup is made at night): offered again

// { machines: [cloud-pylon.js's], keys: [{ id, home: the connection to it, name, things: what it is at Cloud, servers: its machines' numbers,
//   key, given: it opens the backups, paper, paperGiven }] }
class Kept {
  constructor({ file, safe }) {
    this.file = file; this.safe = safe; this.shut = false;
    this.data = { machines: [], keys: [] };
    try { if (fs.existsSync(file)) this.data = Object.assign(this.data, JSON.parse(safe.decryptString(Buffer.from(fs.readFileSync(file, 'utf8'), 'base64')))); } catch (e) { console.error('Pylons in the cloud:', e.message); this.shut = true; }
  }
  // (What couldn't be opened isn't written over: there may be a key in it that nothing else has.)
  save() {
    if (this.shut || !this.safe.isEncryptionAvailable()) throw new Refused('shut', 'Pylon can’t open its Keychain, where the keys of a Pylon in the cloud are kept.');
    KEEP.write(this.file, this.safe.encryptString(JSON.stringify(this.data)).toString('base64'), { mode: 0o600 });
  }
  // The user orders one: what can't be opened is put aside, and a new file begins.
  anew() {
    if (!this.shut || !this.safe.isEncryptionAvailable()) return;
    if (fs.existsSync(this.file)) fs.renameSync(this.file, `${this.file}.shut-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`);
    this.shut = false; this.data = { machines: [], keys: [] };
  }
}

class Keys {
  // o: { kept, ask(home, fn, arg): asks that Pylon over the connection, has(home): it's connected still, tell(): something changed, again: ms (tests) }
  constructor(o) { this.o = o; this.busy = new Set(); this.timer = null; }
  get all() { return this.o.kept.data.keys; }
  at(home) { return this.all.find((k) => k.home === home); }
  // Connected with a Pylon, or again. One in the cloud takes this device's key; any other says no, or doesn't know the question.
  async reached(h) {
    let k = this.at(h.id);
    if (this.o.kept.shut || this.busy.has(h.id) || (k && k.given && (!k.paper || k.paperGiven))) return;
    this.busy.add(h.id);
    try {
      const hi = await this.o.ask(h.id, 'backup-key', {});
      if (!hi || hi.takes !== true) return;
      if (!k) this.all.push(k = { id: crypto.randomBytes(6).toString('hex'), home: h.id, name: h.name, things: [], servers: [], key: newKey(), given: false, paper: '', paperGiven: false });
      if (hi.server && !k.servers.includes(hi.server)) k.servers.push(String(hi.server));
      this.o.kept.save(); // (before it's sent: a backup must not open with a key that was lost here)
      const paper = k.paper, r = (await this.o.ask(h.id, 'backup-key', { key: k.key, ...(paper && { paper }) })) || {};
      k.given = r.mac === true;
      k.paperGiven = !!paper && r.paper === true;
      this.o.kept.save(); this.o.tell();
    } catch (e) { /* too old, or not reached: again below, or when it's next connected */ } finally { this.busy.delete(h.id); this.later(); }
  }
  later() {
    clearTimeout(this.timer);
    const l = this.all.filter((k) => (!k.given || (k.paper && !k.paperGiven)) && this.o.has(k.home));
    if (!l.length) return;
    this.timer = setTimeout(() => { for (const k of l) this.reached({ id: k.home, name: k.name }); }, this.o.again || AGAIN);
    if (this.timer.unref) this.timer.unref();
  }
  // At the start: what wasn't taken the last time.
  start() { for (const k of this.all) if (this.o.has(k.home)) this.reached({ id: k.home, name: k.name }); }
  // That connection is this thing at Cloud.
  tie(home, id) { const k = this.at(home); if (k && id && !k.things.includes(id)) { k.things.push(id); this.o.kept.save(); } }
  // Whose key opens the backup that a new machine waits with. ids: what it is at Cloud, and what it came from. → the keys that may be it
  // (Cloud calls a thing's second machine <id>-2.)
  fits(ids) {
    const l = this.sure(ids);
    return l.length ? l : this.all.slice();
  }
  sure(ids) { return this.all.filter((k) => ids.some((id) => id && (k.things.includes(id) || k.servers.some((s) => s === id || s.startsWith(`${id}-`))))); }
  // Which machine answers at that connection now, or ''.
  async server(home) { try { const r = await this.o.ask(home, 'backup-key', {}); return String((r && r.takes === true && r.server) || ''); } catch (e) { return ''; } }
  // What it opens is gone for good.
  drop(home) { this.o.kept.data.keys = this.all.filter((k) => k.home !== home); this.o.kept.save(); }
  // The one on paper: made when it's first asked for, the same each time after. works: it opens the backups already.
  async paper(id) {
    const k = this.fits([id]).find((x) => x.things.includes(id)) || this.all.find((x) => x.id === id || x.home === id);
    if (!k) throw new Refused('not_connected', 'This Mac isn’t connected with that Pylon yet.');
    if (!k.paper) { k.paper = newKey(); k.paperGiven = false; try { this.o.kept.save(); } catch (e) { k.paper = ''; throw e; } }
    if (!k.paperGiven) await this.reached({ id: k.home, name: k.name });
    return { paper: k.paper, works: !!k.paperGiven };
  }
}

module.exports = { Kept, Keys };
