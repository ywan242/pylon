'use strict';
// Triggers: "when this happens, do that", one mechanism for every app and connection. Each trigger
// belongs to one of them (its owner: the one it watches or acts for) and shows on its page. What is
// particular to an app is only the events it declares (Notes: a note added, changed, deleted); the
// rest is here: time, the filter, catching up after Pylon was closed, one run at a time, bundling
// bursts of events, and never firing on a change the trigger's own run made.
// A trigger is a file in ~/Pylon/Triggers/<id>.json, readable by people and agents.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const EVENT_WORDS = { 'note.created': 'when a note is added', 'note.changed': 'when a note changes', 'note.deleted': 'when a note is deleted', signed_out: 'when it signs you out' };
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const BUNDLE_MS = 20000; // events this close together make one run
const TICK_MS = 30000;

// "every day 9:00", "every weekday 9:00", "every monday 9am", "every hour", "every 30 minutes",
// "at 2026-12-15 10:00", or one of the owner's events ("note.created").
function parseWhen(text, events) {
  const s = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) throw new Error('Say when: a time ("every weekday 9:00", "every hour", "at 2026-12-15 10:00") or an event.');
  if ((events || []).includes(s)) return { kind: 'event', event: s };
  const time = (t) => {
    const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(String(t || '9:00').trim());
    if (!m) throw new Error(`Not a time of day: ${t}`);
    let h = Number(m[1]) % 24; const min = Number(m[2] || 0);
    if (m[3] === 'pm' && h < 12) h += 12;
    if (m[3] === 'am' && h === 12) h = 0;
    if (min > 59) throw new Error(`Not a time of day: ${t}`);
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };
  let m;
  if ((m = /^at (\d{4}-\d{2}-\d{2})(?: (.+))?$/.exec(s))) {
    const at = new Date(`${m[1]}T${time(m[2])}:00`);
    if (isNaN(at)) throw new Error(`Not a date: ${m[1]}`);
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
// When a time trigger next runs, after a moment.
function nextAt(when, after) {
  if (when.once) return when.once > after ? when.once : 0;
  if (when.everyMin) return after + when.everyMin * 60000;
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
function whenWords(w) {
  if (w.kind === 'event') return EVENT_WORDS[w.event] || `on ${w.event}`;
  if (w.once) return `at ${new Date(w.once).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`;
  if (w.everyMin) return w.everyMin % 60 === 0 ? `every ${w.everyMin === 60 ? 'hour' : w.everyMin / 60 + ' hours'}` : `every ${w.everyMin} minutes`;
  return `every ${w.on} at ${w.at}`;
}
function doWords(d) {
  if (d.kind === 'task') return `start a task: ${d.prompt}`;
  if (d.kind === 'call') return `run ${d.fn}${d.args && d.args.length ? ' ' + d.args.join(' ') : ''}`;
  return `tell you: ${d.text}`;
}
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

class Triggers extends EventEmitter {
  // run(trigger, events) → Promise<{ ok, result, task? }>; busy(trigger) → its last run still going.
  constructor(dir, { run, busy }) {
    super();
    this.dir = dir;
    this.run = run;
    this.busy = busy || (() => false);
    fs.mkdirSync(dir, { recursive: true });
    this.items = new Map();
    for (const f of fs.readdirSync(dir)) {
      if (!/^tr_[a-z0-9]+\.json$/.test(f)) continue;
      try { const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); this.items.set(t.id, t); } catch (e) { /* unreadable: left alone */ }
    }
    this.pending = new Map(); // id → { events, timer }
    this.running = new Set();
  }
  save(t) { KEEP.writeJson(path.join(this.dir, t.id + '.json'), t); this.emit('change', t.owner); }
  list(owner) { return [...this.items.values()].filter((t) => !owner || t.owner === owner).sort((a, b) => a.created - b.created); }
  get(id) { return this.items.get(String(id)) || null; }
  add({ owner, when, cond, act, name, by }) {
    const t = { id: 'tr_' + crypto.randomBytes(4).toString('hex'), owner, name: String(name || '').slice(0, 80) || String(act.prompt || act.fn || act.text || '').slice(0, 60), when, if: cond || null, do: act,
      on: true, by: by || 'You', created: Date.now(), last: null, history: [] };
    if (when.kind === 'time') t.next = nextAt(when, Date.now());
    this.items.set(t.id, t);
    this.save(t);
    return t;
  }
  set(id, patch) {
    const t = this.get(id);
    if (!t) return null;
    if (patch.on !== undefined) { t.on = !!patch.on; if (!t.on) t.waiting = null; if (t.on && t.when.kind === 'time') t.next = nextAt(t.when, Date.now()); }
    this.save(t);
    return t;
  }
  remove(id) {
    const t = this.get(id);
    if (!t) return false;
    this.items.delete(t.id);
    try { fs.unlinkSync(path.join(this.dir, t.id + '.json')); } catch (e) { /* gone */ }
    this.emit('change', t.owner);
    return true;
  }
  // Something happened in an app or a connection. data.task / data.trigger: what caused it, so a
  // trigger's own run never sets it off again.
  event(owner, name, data) {
    for (const t of this.items.values()) {
      if (!t.on || t.owner !== owner || t.when.kind !== 'event' || t.when.event !== name) continue;
      if (data && ((data.trigger && data.trigger === t.id) || (data.task && t.last && t.last.task === data.task))) continue;
      if (!holds(t.if, data || {})) continue;
      let p = this.pending.get(t.id);
      if (!p) this.pending.set(t.id, (p = { events: [], timer: null }));
      p.events.push(Object.assign({ event: name, at: Date.now() }, data));
      clearTimeout(p.timer);
      p.timer = setTimeout(() => { this.pending.delete(t.id); this.fire(t, p.events, 'event'); }, BUNDLE_MS);
    }
  }
  // Run it: once at a time (a run due while the last is still going waits for it).
  async fire(t, events, why) {
    if (this.running.has(t.id) || this.busy(t)) {
      t.waiting = (t.waiting || []).concat(events || []).slice(-50);
      return { ok: false, result: 'Its last run is still going; this one waits for it.' };
    }
    this.running.add(t.id);
    const at = Date.now();
    let r;
    try { r = await this.run(t, events || [], why); } catch (e) { r = { ok: false, result: e.message }; }
    this.running.delete(t.id);
    if (!this.items.has(t.id)) return r;
    t.last = { at, ok: !!r.ok, result: String(r.result || '').slice(0, 300), task: r.task || '', why };
    t.history = [t.last].concat(t.history || []).slice(0, 20);
    this.save(t);
    return r;
  }
  // Time: checked every half minute; a time missed while Pylon was closed runs once, at start.
  start() {
    const now = Date.now();
    for (const t of this.items.values()) {
      if (!t.on || t.when.kind !== 'time') continue;
      if (t.next && t.next <= now) { t.next = nextAt(t.when, now); this.save(t); this.fire(t, [], 'missed while Pylon was closed'); }
      else if (!t.next) { t.next = nextAt(t.when, now); this.save(t); }
    }
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }
  stop() { clearInterval(this.timer); this.timer = null; }
  tick() {
    const now = Date.now();
    for (const t of this.items.values()) {
      // A run that waited for the last one to end.
      if ((t.on || t.when.once) && t.waiting && !this.running.has(t.id) && !this.busy(t)) { const ev = t.waiting; t.waiting = null; this.fire(t, ev, 'waited for its last run'); }
      if (!t.on || t.when.kind !== 'time' || !t.next || t.next > now) continue;
      t.next = nextAt(t.when, now);
      if (!t.next && t.when.once) t.on = false; // a one-time trigger, done
      this.save(t);
      this.fire(t, [], 'time');
    }
  }
}

module.exports = { Triggers, parseWhen, parseIf, nextAt, whenWords, doWords };
