'use strict';
// Hooks: "when this happens, or at this time, tell me …", an agent's own (docs/HOOKS.md). A hook
// belongs to one agent (owner agent:<task>) and listens to one source (when.from): an app (Notes: a
// note added, changed, deleted), a connection (its watch's events, signing out), or the agent itself
// (done: Keep going). What it does is always a message into that agent's conversation. The rest is
// here: time, the filter, catching up after Pylon was closed, one at a time, bundling bursts of
// events, and never firing on a change the agent itself made.
// A hook is a file in Pylon's data folder (hooks/<workspace>/<id>.json), out of agents' reach.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const EVENT_WORDS = { 'note.created': 'When a note is added', 'note.changed': 'When a note changes', 'note.deleted': 'When a note is deleted', signed_out: 'When {src} signs out',
  'file.added': 'When a file is added', 'file.sorted': 'When files have been sorted', 'sheet.changed': 'When a sheet changes', 'design.change': 'When you comment on a design', 'video.changed': 'When a video changes', done: 'Keep going: when I finish' };
const ROUNDS = 10; // Keep going: rounds in a row without the user, then it waits for them
const HOUR_MAX = 60; // a hook set off more often than this in an hour turns itself off (two agents setting each other off)
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const BUNDLE_MS = 20000; // events this close together make one run
const EDIT_MS = 60000; // a note or sheet being written: once it has been left alone this long
const BUNDLE_MAX = 15 * 60000; // and however long they keep coming, a run at least this often
const TICK_MS = 30000;

// "every day 9:00", "every weekday 9:00", "every monday 9am", "every hour", "every 30 minutes",
// "at 2026-12-15 10:00", or one of the owner's events ("note.created").
function parseWhen(text, events) {
  const s = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) throw new Error('Say when: a time ("every weekday 9:00", "every hour", "at 2026-12-15 10:00") or an event.');
  if ((events || []).includes(s)) return { kind: 'event', event: s };
  const time = (t) => {
    if (t === 'noon') return '12:00';
    if (t === 'midnight') return '00:00';
    const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(String(t || '9:00').trim());
    if (!m) throw new Error(`Not a time of day: ${t}`);
    let h = Number(m[1]); const min = Number(m[2] || 0);
    if (h > 23 || (m[3] && (h < 1 || h > 12))) throw new Error(`Not a time of day: ${t}`);
    if (m[3] === 'pm' && h < 12) h += 12;
    if (m[3] === 'am' && h === 12) h = 0;
    if (min > 59) throw new Error(`Not a time of day: ${t}`);
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };
  let m;
  if ((m = /^at (\d{4}-\d{2}-\d{2})(?:[ t](?:at )?(.+))?$/.exec(s))) {
    const at = new Date(`${m[1]}T${time(m[2])}:00`);
    // The 31st of a month without one would move into the next month.
    if (isNaN(at) || at.getDate() !== Number(m[1].slice(8))) throw new Error(`Not a date: ${m[1]}`);
    if (at.getTime() <= Date.now()) throw new Error(`That time has passed: ${m[1]} ${time(m[2])}. Give one to come.`);
    return { kind: 'time', once: at.getTime() };
  }
  if (s === 'every hour' || s === 'hourly') return { kind: 'time', everyMin: 60 };
  if ((m = /^every (\d+) ?(minutes?|mins?|hours?)$/.exec(s))) {
    const n = Number(m[1]) * (/^h/.test(m[2]) ? 60 : 1);
    if (n < 15) throw new Error('At most every 15 minutes.');
    return { kind: 'time', everyMin: n };
  }
  if ((m = /^(?:every )?(day|daily|weekday|weekdays|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?(?: (?:at )?(.+))?$/.exec(s))) {
    const d = m[1] === 'daily' ? 'day' : m[1].replace(/s$/, '');
    return { kind: 'time', on: d, at: time(m[2]) };
  }
  throw new Error(`Can't read “${text}”. Times: "every day 9:00", "every weekday 9:00", "every monday 9:00", "every hour", "every 30 minutes", "at 2026-12-15 10:00".${events && events.length ? ` Events here: ${events.join(', ')}.` : ''}`);
}
// When a time hook next comes, after a moment.
// from: when it was last due, so "every hour" keeps its minute instead of drifting a little each run.
function nextAt(when, after, from) {
  if (when.once) return when.once > after ? when.once : 0;
  if (when.everyMin) { const ms = when.everyMin * 60000; return from && from <= after ? from + (Math.floor((after - from) / ms) + 1) * ms : after + ms; }
  const [h, min] = when.at.split(':').map(Number);
  for (let i = 0; i < 9; i++) {
    const d = new Date(after);
    d.setDate(d.getDate() + i);
    d.setHours(h, min, 0, 0);
    if (d.getTime() <= after) continue;
    const wd = d.getDay();
    if (when.on === 'day' || (when.on === 'weekday' && wd > 0 && wd < 6) || DAYS[wd] === when.on) return d.getTime();
  }
  return 0;
}
// The hook's name is its sentence: "When mail arrives in Gmail", "Every weekday at 8:00".
function whenWords(w, src) {
  if (w.kind === 'event') return (EVENT_WORDS[w.event] || `When ${src || 'it'} sends ${w.event}`).replace('{src}', src || 'it');
  if (w.once) return `At ${new Date(w.once).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`;
  if (w.everyMin) return w.everyMin % 60 === 0 ? `Every ${w.everyMin === 60 ? 'hour' : w.everyMin / 60 + ' hours'}` : `Every ${w.everyMin} minutes`;
  return `Every ${DAYS.includes(w.on) ? w.on[0].toUpperCase() + w.on.slice(1) : w.on} at ${w.at}`;
}
const doWords = (d) => `Tell me: ${d.text}`;
// What --if says, in words.
const ifWords = (cond) => (cond || []).map((k) => k.key + (k.op === '~' ? ' contains ' : ' is ') + k.value).join(', ');
// --if "folder=Inbox", "title~weekly" (contains): every part must hold.
function parseIf(text) {
  if (!text) return null;
  return String(text).split(/\s*,\s*/).filter(Boolean).map((p) => {
    const m = /^([a-z_]+)\s*(=|~)\s*(.+)$/i.exec(p);
    if (!m) throw new Error(`--if takes key=value or key~words, like folder=Inbox or title~weekly: ${p}`);
    return { key: m[1].toLowerCase(), op: m[2], value: m[3].trim() };
  });
}
const holds = (cond, data) => !cond || cond.every((c) => {
  const v = String(data[c.key] === undefined ? '' : data[c.key]).toLowerCase(), w = c.value.toLowerCase();
  return c.op === '=' ? v === w : v.includes(w);
});

class Hooks extends EventEmitter {
  // run(hook, events, why) → Promise<{ ok, result }>; busy(hook) → its last message not read yet, or Pylon is closing;
  // cause() → { task, trigger } of the command being carried out, for events that don't say;
  // startedBy(task) → the hooks that led to a task.
  // ws: the workspace these hooks are kept in.
  constructor(dir, { run, busy, cause, startedBy, ws }) {
    super();
    this.dir = dir;
    this.ws = ws || '';
    this.run = run;
    this.busy = busy || (() => false);
    this.cause = cause || (() => null);
    this.startedBy = startedBy || (() => []);
    fs.mkdirSync(dir, { recursive: true });
    this.items = new Map();
    for (const f of fs.readdirSync(dir)) {
      if (!/^hk_[a-z0-9]+\.json$/.test(f)) continue;
      try { const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); this.items.set(t.id, t); } catch (e) { /* unreadable: left alone */ }
    }
    this.pending = new Map(); // id → { events, timer }
    this.running = new Set();
    this.led = new Map(); // a hook running → the hooks that led to it
  }
  save(t) { KEEP.writeJson(path.join(this.dir, t.id + '.json'), t); this.emit('change', t.owner); }
  // Removed ones are archived: kept, never listed.
  list(owner) { return [...this.items.values()].filter((t) => !t.archived && (!owner || t.owner === owner)).sort((a, b) => a.created - b.created); }
  // The hooks listening to a source (a connection, an app).
  listening(from) { return this.list().filter((t) => t.when.kind === 'event' && t.when.from === from); }
  get(id) { const t = this.items.get(String(id)); return t && !t.archived ? t : null; }
  // Assistant's, which works in every workspace: reach, how far the turn that made it reached (it comes
  // with that); of, the workspace whose apps it listens to. whose: the guest it was made for, so its turns are theirs too.
  add({ owner, when, cond, act, name, by, reach, of, whose }) {
    const t = { id: 'hk_' + crypto.randomBytes(4).toString('hex'), owner, name: String(name || '').slice(0, 80), when, if: cond || null, do: act,
      on: true, by: by || 'You', created: Date.now(), last: null, history: [] };
    if (reach) t.reach = reach;
    if (of) t.of = of;
    if (whose) t.whose = whose;
    if (when.kind === 'time') t.next = nextAt(when, Date.now());
    this.items.set(t.id, t);
    this.save(t);
    return t;
  }
  // patch: { on, by: 'user' for the user's switch, why: what turned it off, said in the conversation; text, goal }.
  // Turned off by the user, it stays off until they turn it on (userOff).
  set(id, patch) {
    const t = this.get(id);
    if (!t) return null;
    if (patch.text !== undefined) t.do = Object.assign({}, t.do, { text: String(patch.text) });
    if (patch.reach) t.reach = patch.reach;
    if (patch.of) t.of = patch.of;
    if (patch.whose !== undefined) { if (patch.whose) t.whose = patch.whose; else delete t.whose; }
    if (patch.goal !== undefined) t.do = Object.assign({}, t.do, { goal: String(patch.goal) });
    if (patch.on !== undefined && !!patch.on !== t.on) {
      t.on = !!patch.on; t.rounds = 0;
      t.userOff = !t.on && patch.by === 'user';
      if (t.on && t.when.kind === 'time') t.next = nextAt(t.when, Date.now());
      this.emit(t.on ? 'started' : 'stopped', t, patch.why || '');
    }
    // Off: what still waited goes too. A one-time hook is off as soon as it's due, so also when it was already.
    if (patch.on !== undefined && !t.on) { t.waiting = null; this.drop(t.id); }
    this.save(t);
    return t;
  }
  remove(id) {
    const t = this.get(id);
    if (!t) return false;
    if (t.on) this.set(t.id, { on: false, why: 'removed' });
    t.archived = Date.now();
    t.waiting = null; // a one-time hook that came due while its agent was busy is off, but waits
    this.drop(t.id);
    this.save(t);
    return true;
  }
  // Every hook behind a change: the one that set off the turn that made it, and the
  // ones that led to those.
  behind({ task, trigger }) {
    const ids = new Set(task ? this.startedBy(task) : []);
    if (trigger) { ids.add(trigger); for (const id of this.led.get(trigger) || []) ids.add(id); }
    return ids;
  }
  drop(id) { const p = this.pending.get(id); if (p) { clearTimeout(p.timer); this.pending.delete(id); } }
  // Something happened in an app, a connection or an agent (source). data.task / data.trigger: what
  // caused it, so what an agent changes never sets off its own hooks (but Keep going, which is about
  // its own finish), nor two hooks each other, round and round.
  // ws: the workspace it happened in, for an app's (a connection's is everyone's).
  event(source, name, data, ws) {
    const from = data && data.task !== undefined ? data : this.cause() || {};
    data = Object.assign({}, data, { task: from.task || '', trigger: from.trigger || '' });
    let behind = null;
    for (const t of this.items.values()) {
      if (!t.on || t.archived || t.when.kind !== 'event' || t.when.from !== source || t.when.event !== name) continue;
      if (ws && (t.of || this.ws) !== ws) continue;
      if (data.task && t.owner === 'agent:' + data.task && name !== 'done') continue;
      if ((behind = behind || [...this.behind(data)]).includes(t.id) && name !== 'done') continue;
      if (!holds(t.if, data)) continue;
      let p = this.pending.get(t.id);
      if (!p) this.pending.set(t.id, (p = { events: [], timer: null, since: Date.now() }));
      // The same thing again (a sheet, cell after cell): told once, with its latest time.
      const key = JSON.stringify([name, data]);
      p.events = p.events.filter((e) => e.key !== key).concat({ key, e: Object.assign({ event: name, at: Date.now() }, data, behind.length ? { behind } : {}) }).slice(-200);
      clearTimeout(p.timer);
      const quiet = /\.changed$/.test(name) ? EDIT_MS : BUNDLE_MS;
      p.timer = setTimeout(() => { this.pending.delete(t.id); this.fire(t, p.events.map((x) => x.e), 'event'); }, Math.max(0, Math.min(quiet, p.since + BUNDLE_MAX - Date.now())));
    }
  }
  // Pylon is quitting: what was still being gathered runs when it's back.
  flush() {
    for (const [id, p] of this.pending) {
      const t = this.get(id);
      clearTimeout(p.timer);
      if (t && t.on) { t.waiting = (t.waiting || []).concat(p.events.map((x) => x.e)).slice(-50); this.save(t); }
    }
    this.pending.clear();
  }
  // Run it: once at a time (one due while the last is still going waits for it).
  async fire(t, events, why) {
    // Keep going: a round each time the agent finishes, at most ROUNDS in a row without the user.
    if (t.when.event === 'done') {
      if ((t.rounds || 0) >= ROUNDS) { this.set(t.id, { on: false, why: `after ${ROUNDS} rounds without you` }); return { ok: false, result: 'Stopped' }; }
      t.rounds = (t.rounds || 0) + 1;
    }
    // Set off too often: two agents setting each other off, round and round.
    const hour = (t.history || []).filter((h) => h.at > Date.now() - 3600000).length;
    if (hour >= HOUR_MAX && !/^run by /.test(why)) { this.set(t.id, { on: false, why: `it came ${HOUR_MAX} times in an hour` }); return { ok: false, result: 'Stopped' }; }
    if (this.running.has(t.id) || this.busy(t)) {
      t.waiting = (t.waiting || []).concat(events || []).slice(-50);
      if (!this.running.has(t.id) && !t.waiting.length) t.late = why;
      this.save(t);
      return { ok: false, result: 'Its last run is still going; this one waits for it.' };
    }
    this.running.add(t.id);
    this.led.set(t.id, new Set((events || []).flatMap((e) => e.behind || [])));
    const at = Date.now();
    let r;
    try { r = await this.run(t, events || [], why); } catch (e) { r = { ok: false, result: e.message }; }
    this.running.delete(t.id);
    this.led.delete(t.id);
    if (!this.items.has(t.id)) return r;
    t.last = { at, ok: !!r.ok, result: String(r.result || '').slice(0, 300), why, n: (events || []).length };
    t.history = [t.last].concat(t.history || []).slice(0, 80);
    this.save(t);
    return r;
  }
  // Time: checked every half minute; a time missed while Pylon was closed runs once, at start.
  start() {
    const now = Date.now();
    for (const t of this.items.values()) {
      if (!t.on || t.when.kind !== 'time') continue;
      if (t.next && t.next <= now) { t.next = nextAt(t.when, now, t.next); if (t.when.once) t.on = false; this.save(t); this.fire(t, [], 'missed while Pylon was closed'); }
      else if (!t.next) { t.next = nextAt(t.when, now); this.save(t); }
    }
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }
  stop() { clearInterval(this.timer); this.timer = null; for (const id of [...this.pending.keys()]) this.drop(id); }
  tick() {
    const now = Date.now();
    for (const t of this.items.values()) {
      if (t.archived) continue;
      // A run that waited for the last one to end.
      if ((t.on || t.when.once) && t.waiting && !this.running.has(t.id) && !this.busy(t)) { const ev = t.waiting, why = t.late || 'waited for its last run'; t.waiting = null; delete t.late; this.save(t); this.fire(t, ev, why); }
      if (!t.on || t.when.kind !== 'time' || !t.next || t.next > now) continue;
      t.next = nextAt(t.when, now, t.next);
      if (!t.next && t.when.once) t.on = false; // a one-time hook, done
      this.save(t);
      this.fire(t, [], 'time');
    }
  }
}

module.exports = { Hooks, parseWhen, parseIf, nextAt, whenWords, doWords, ifWords, ROUNDS };
