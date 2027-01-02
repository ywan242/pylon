'use strict';
// The entry of a Pylon in the cloud among the devices this Mac can open (docs/CLOUD-PYLON.md). It's there like another Mac's for as long
// as Cloud has the thing, paused or on a new machine too. Removed: it leaves by itself, and is kept unseen while its backup is, as the
// Pylon that's brought back knows this device by it. Then the same entry shows again.
// One entry may be of several things: what was removed, and what was made from its backup. Only what Cloud lists decides, and a list
// without it isn't taken at its word at once: unseen right away, thrown away a week later.
const GRACE = 7 * 86400000, ASKED = 10 * 60000;

class Entries {
  // p: cloud-pylon.js's Pylons
  constructor(p) { this.p = p; this.asked = new Map(); this.finding = null; }
  // l: what Cloud lists of them now
  look(l) {
    const { p } = this, { devices, keys } = p.o, at = (m) => l.find((r) => r.id === m.id && r.state !== 'failed');
    for (const r of l) this.met(r);
    const homes = new Map();
    for (const m of p.mine()) if (m.home) homes.set(m.home, [...(homes.get(m.home) || []), m]);
    for (const [home, all] of homes) {
      for (const m of all) if (m.gone && at(m)) { delete m.gone; p.save(); }
      const ids = all.map((m) => m.id), live = all.filter((m) => at(m) && at(m).state !== 'copy');
      if (live.length) { if (devices.hidden(home) && live.some((m) => this.opened(m.id))) devices.back(home); continue; }
      if (devices.has(home)) Promise.resolve(devices.aside(home)).catch((e) => console.error('Devices:', e.message));
      // (A new one that still waits for its key is made from it.)
      if (all.some(at) || p.mine().some((m) => !m.gone && ids.includes(m.was)) || !all.every((m) => m.gone && Date.now() - m.gone > GRACE)) continue;
      devices.drop(home); keys.drop(home);
      for (const m of all) p.drop(m);
    }
    if (!this.finding) this.finding = this.find(l).catch((e) => console.error('A Pylon in the cloud:', e.message)).finally(() => { this.finding = null; });
  }
  // It's past its key: this device can open it.
  opened(id) { const r = this.p.seen.get(id); return !!r && !r.needs_key && r.setup !== 'restoring' && r.state !== 'removing'; }
  // Another Mac of theirs ordered it, and this one is connected with it as with any Mac: it's known by the machine's number.
  met(r) {
    const { p } = this, m = p.of(r.id);
    if ((m && m.home) || ['copy', 'failed'].includes(r.state)) return;
    const k = p.o.keys.sure([r.id]).find((x) => p.o.devices.has(x.home));
    if (k) this.tie(r, k.home);
  }
  tie(r, home) {
    const { p } = this; let m = p.of(r.id);
    if (!m) p.all.push(m = { of: p.who(), id: r.id, name: r.name, at: Date.now(), other: true });
    p.connected(m, home);
    p.o.devices.mark(home, r.id);
  }
  // Brought back from another device: nothing here says that it's the one whose entry is unseen. That one answers again, and says it.
  async find(l) {
    const { p } = this, who = p.who(), hidden = [...new Set(p.mine().map((m) => m.home).filter((h) => h && p.o.devices.hidden(h)))];
    for (const r of l) for (const home of hidden) {
      const k = `${r.id} ${home}`;
      if (r.state !== 'running' || (p.of(r.id) || {}).home || Date.now() - (this.asked.get(k) || 0) < ASKED) continue;
      this.asked.set(k, Date.now());
      const server = await p.o.keys.server(home);
      if (p.who() !== who) return;
      if (server !== r.id && !server.startsWith(`${r.id}-`)) continue;
      this.tie(r, home); p.o.devices.back(home); p.o.tell();
    }
  }
}

module.exports = { Entries };
