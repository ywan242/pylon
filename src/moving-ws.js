'use strict';
// Whole workspaces that go to another Pylon, or come back (docs/MOVING.md): what the user ticked, kept, and seen to until all
// of it is there. First what its apps keep (notes, designs, files …), so its agents find it there, and once more at the end,
// for what was written meanwhile: without it no agent goes. What belongs together goes together, a part at a time (a trip of its own each, src/moving.js). One at work
// doesn't hold up the rest: it goes once it's done. No Electron here.
// o: units(want) → a promise of [{ agents: [id], projects: [id], names: [of the agents], busy: [names] }], what's still to go of
//   that workspace (off: archived ones, which go last), or null: there's no such workspace; throws with lost when the other side can't be reached now
//   start(want, unit) → its trip; a unit with things: [the workspace's name] is what its apps keep
//   trip(id) → that trip, or null      busy() → whether any trip is on      over(want)      changed(home)      closing()
const path = require('path');
const KEEP = require('./keep');

const THINGS = 'things';
const TRIES = 3, SURE = /^There may be keys/m; // (that one only the user can change)
class Wants {
  constructor(dir, o) { this.o = o; this.pace = o.pace || 5000; this.file = path.join(dir, 'workspaces.json'); this.l = KEEP.readJson(this.file, [], KEEP.isList); this.timer = null; this.at = null; }
  save(w) { KEEP.writeJson(this.file, this.l.slice(-100), { mode: 0o600 }); this.o.changed(w.home); }
  open() { return this.l.filter((w) => w.state === 'on'); }
  of(home) { return this.l.filter((w) => w.home === home); }
  // Asked again, it goes on from where it is, and what didn't go is tried once more.
  add(home, peer, ws, name, dir, keysSeen) {
    let w = this.l.find((x) => x.home === home && x.name.toLowerCase() === name.toLowerCase());
    if (w && w.dir === dir && w.state === 'on') { if (keysSeen) w.keysSeen = true; w.failed = {}; w.tries = {}; } else {
      if (w && w.state === 'on' && w.trip) throw new Error(`${name} is on its way the other way. Stop that first.`);
      this.l = this.l.filter((x) => x !== w);
      this.l.push(w = { home, peer, ws, name, dir, state: 'on', began: Date.now(), gone: [], total: 0, waits: [], failed: {}, tries: {}, trip: '', keysSeen: !!keysSeen, missing: [], left: [] });
    }
    this.save(w);
    this.soon(0);
    return w;
  }
  // (named, also one that's over without all of it gone: it isn't to be tried again)
  stop(home, names) {
    for (const w of this.of(home)) {
      if (names && !names.includes(w.name)) continue;
      if (w.state === 'on') this.end(w, 'off', 'Stopped.'); else if (names && w.state === 'off') { w.err = 'Stopped.'; this.save(w); }
    }
  }
  end(w, state, err) { Object.assign(w, { state, over: Date.now(), waits: [], err: err || '' }); this.save(w); this.o.over(w); }
  again() {
    // (one that was over, or begun, just before this Pylon ended)
    for (const w of this.l) if (w.trip) { const t = this.o.trip(w.trip); if (!t || t.state !== 'on') this.trip(t || { id: w.trip, state: 'off', what: {} }); }
    if (this.open().length) this.soon(0);
  }
  soon(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.tick(), ms); }
  // One look at a time; another asked for meanwhile comes after.
  tick() {
    if (this.at) { this.more = true; return this.at; }
    return this.at = this.round().catch((e) => console.error('Moving workspaces:', e)).then(() => {
      this.at = null;
      if (this.open().length && !this.o.closing()) this.soon(this.more ? 0 : this.pace);
      this.more = false;
    });
  }
  async round() {
    for (const w of this.open()) {
      if (this.o.busy()) return; // (one trip at a time: they'd share the same line)
      let units;
      try { units = await this.o.units(w); } catch (e) { if (w.err !== e.message) { w.err = e.message; this.save(w); } continue; }
      if (w.state !== 'on') continue;
      if (!units) { this.end(w, 'done', ''); continue; }
      const key = (u) => (u.things ? THINGS : [...u.agents, ...u.projects].sort().join(' '));
      // (an agent that's gone isn't in it any more; a project stays in both places, so it's remembered)
      const all = units.filter((u) => u.agents.length || !u.projects.every((id) => w.gone.includes(id))), to = all.filter((u) => !w.failed[key(u)]);
      const waits = to.flatMap((u) => u.busy), total = w.gone.filter((id) => this.counts(w, id)).length + all.reduce((n, u) => n + (u.off ? 0 : u.agents.length), 0), fails = [w.failed[THINGS], ...all.map((u) => w.failed[key(u)])].filter(Boolean), err = [...new Set(fails)].join('\n');
      if (waits.join() !== w.waits.join() || total !== w.total || err !== (w.err || '')) { Object.assign(w, { waits, total, err }); this.save(w); }
      const last = !to.length && w.since && !w.failed[THINGS];
      if (!last && (!to.length && w.had || w.failed[THINGS])) { this.end(w, fails.length ? 'off' : 'done', err); continue; }
      const u = !w.had || last ? { agents: [], projects: [], names: [], busy: [], things: [w.name] } : to.find((x) => !x.busy.length && (!x.off || to.every((y) => y.off)));
      if (!u) continue;
      const t = this.o.start(w, u);
      Object.assign(w, { trip: t.id, unit: key(u), names: u.names }); this.save(w);
    }
  }
  // A trip is over: one of ours, or not.
  // (one that began to work just then is tried again: it's looked at anew first)
  trip(t) {
    const w = this.l.find((x) => x.trip === t.id) || this.l.find((x) => !x.trip && x.state === 'on' && x.home === t.peer.id && x.name === t.want);
    if (!w) return false;
    const k = w.unit;
    w.trip = ''; w.unit = '';
    if (t.state === 'done') {
      if (k === THINGS) Object.assign(w, { had: true, since: false, stays: [] }); else w.since = true; // (what stays is said anew each time it's looked at)
      if (t.what.off) w.off = [...new Set([...(w.off || []), ...t.what.agents])];
      w.gone = [...new Set([...w.gone, ...t.what.agents, ...t.what.projects])];
      const r = t.report || {}, add = (to, l, same) => { for (const x of l || []) if (!to.some((y) => same(x, y))) to.push(x); };
      add(w.missing, (r.missing || []).map((c) => ({ name: c.name, kind: c.kind, host: c.host || '' })), (x, y) => x.name === y.name && x.host === y.host);
      add(w.left, (r.left || []).filter((x) => x.why === 'key').map((x) => `${x.in}/${x.p}`), (x, y) => x === y);
      add(w.unread = w.unread || [], (r.left || []).filter((x) => x.why === 'unread').map((x) => `${x.in}/${x.p}`), (x, y) => x === y);
      add(w.stays = w.stays || [], r.stays, (x, y) => x === y);
      add(w.beside = w.beside || [], (r.beside || []).map((x) => x.to), (x, y) => x === y);
      add(w.hooks = w.hooks || [], (r.hooks || []).map((h) => `${h.agent}: ${h.name}`), (x, y) => x === y);
    } else if (w.state === 'on') {
      w.tries[k] = (w.tries[k] || 0) + 1;
      if (t.stop) { this.end(w, 'off', 'Stopped.'); return true; }
      if (SURE.test(t.err) || w.tries[k] >= TRIES) w.failed[k] = t.err || 'It didn’t go.';
    }
    this.save(w);
    this.soon(t.state === 'done' ? 0 : this.pace);
    return true;
  }
  // An agent that's at work, or was: archived ones aren't counted with them.
  counts(w, id) { return id[0] === 't' && !(w.off || []).includes(id); }
  // For a page. archived: how many of those went. things: what its apps keep is on its way. stays: what doesn't go, in words. beside: changed in both places, so
  // it's there twice. waits: still at work. missing: not signed in there. left: files that may hold keys, left behind. unread: those that couldn't be read.
  say(home) {
    return this.of(home).map((w) => ({ ws: w.ws, name: w.name, dir: w.dir, began: w.began, done: w.gone.filter((id) => this.counts(w, id)).length, total: w.total, archived: (w.off || []).length, now: w.trip ? w.names : [], things: !!w.trip && w.unit === THINGS, trip: w.trip, waits: w.waits, state: w.state, err: w.err || '', missing: w.missing, left: w.left, unread: w.unread || [], hooks: w.hooks || [], stays: w.stays || [], beside: w.beside || [] }));
  }
}

module.exports = { Wants, SURE };
