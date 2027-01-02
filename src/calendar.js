'use strict';
// Calendar, Pylon's second app: calendars (Personal, Work, School, Agents, and any you add), and
// your entries in them, kept as files in ~/Pylon/Calendar (calendars.json, entries.json). The
// Agents calendar shows the agents' timer hooks (hooks.js), added here by things-main.js.
// Times are local: "2026-12-07T08:00", or "2026-12-07" for a whole day.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const DEFAULT_CALS = [
  { id: 'personal', name: 'Personal', color: '#3F7D5A' },
  { id: 'work', name: 'Work', color: '#2C6E91' },
  { id: 'school', name: 'School', color: '#8A5BB5' },
  { id: 'agents', name: 'Agents', color: '#E8572B', agents: true },
];
const COLORS = ['#3F7D5A', '#2C6E91', '#8A5BB5', '#B07A1E', '#B0475F', '#4F6B7A', '#5B7A2E'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const parseLocal = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null; };

// An entry's end when it moves from a to `to`: as long by the clock, so 22:00 to 06:00 stays that on a night the clocks change.
function endAt(a, z, to) {
  const clock = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()), e = new Date(clock(to) + clock(z) - clock(a));
  return new Date(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate(), e.getUTCHours(), e.getUTCMinutes());
}
// A day there is: February 31 isn't one (a Date makes it March 3).
const realDay = (s) => { const d = parseLocal(s); return !!d && dayKey(d) === String(s).slice(0, 10) && (!/T/.test(s) || stamp(d) === String(s)); };
// What's wrong with an entry as an agent wrote it, in words; '' when nothing is.
function wrong(e) {
  const allDay = !!e.allDay || !/T/.test(String(e.start || ''));
  for (const [k, v] of [['start', e.start], ['end', e.end]]) if (v && !realDay(v)) return parseLocal(v) ? `There’s no such day or time as ${String(v).replace('T', ' ')}.` : `“${v}” isn’t a ${k}: "YYYY-MM-DD HH:MM", or "YYYY-MM-DD" for a whole day.`;
  if (e.repeat && !REPEATS.includes(e.repeat)) return `“${e.repeat}” isn’t a repeat: ${REPEATS.join(', ')}, or none.`;
  if (e.start && e.end && !/T/.test(e.start) && /T/.test(e.end)) return 'It’s a whole day, so its end is a day too: "YYYY-MM-DD". For a time, give its start one.';
  if (e.start && e.end && !allDay && !/T/.test(e.end)) return 'It starts at a time, so its end needs one too: "YYYY-MM-DD HH:MM".';
  if (e.start && e.end && (allDay ? String(e.end).slice(0, 10) < String(e.start).slice(0, 10) : parseLocal(e.end) <= parseLocal(e.start))) return `It ends (${String(e.end).replace('T', ' ')}) before it starts (${String(e.start).replace('T', ' ')}).`;
  return '';
}

class Calendar extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.calFile = path.join(dir, 'calendars.json');
    this.entFile = path.join(dir, 'entries.json');
    this.cals = KEEP.readJson(this.calFile, null, KEEP.isList);
    if (!this.cals) { this.cals = DEFAULT_CALS.map((c) => Object.assign({}, c)); this.saveCals(); }
    if (!this.cals.some((c) => c.agents)) { this.cals.push(Object.assign({}, DEFAULT_CALS[3])); this.saveCals(); }
    this.entries = KEEP.readJson(this.entFile, null, KEEP.isList);
    if (!this.entries) { this.entries = []; this.saveEntries(); }
  }
  saveCals() { KEEP.writeJson(this.calFile, this.cals); this.emit('change'); }
  saveEntries() { KEEP.writeJson(this.entFile, this.entries); this.emit('change'); }
  cal(id) { return this.cals.find((c) => c.id === id) || null; }
  calFor(name) { const q = String(name || '').trim().toLowerCase(); return this.cals.find((c) => c.id === q || c.name.toLowerCase() === q) || null; }
  setCal(id, patch) {
    const c = this.cal(id);
    if (!c) return null;
    if (patch.hidden !== undefined) c.hidden = !!patch.hidden;
    if (patch.name) c.name = String(patch.name).slice(0, 40);
    if (patch.color && /^#[0-9a-f]{6}$/i.test(patch.color)) c.color = patch.color;
    this.saveCals();
    return c;
  }
  // An entry of yours: { title, cal, start, end?, allDay?, repeat?, remind? (minutes before), notes? }
  add(e) {
    const x = this.clean(e);
    x.id = 'ev_' + crypto.randomBytes(4).toString('hex');
    x.created = Date.now();
    this.entries.push(x);
    this.saveEntries();
    return x;
  }
  change(id, patch) {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i < 0) return null;
    const x = Object.assign(this.clean(Object.assign({}, this.entries[i], patch)), { id, created: this.entries[i].created });
    this.entries[i] = x;
    this.saveEntries();
    return x;
  }
  remove(id) { const n = this.entries.length; this.entries = this.entries.filter((e) => e.id !== id); if (this.entries.length !== n) { this.saveEntries(); return true; } return false; }
  get(id) { return this.entries.find((e) => e.id === id) || null; }
  clean(e) {
    const title = String(e.title || '').trim().slice(0, 200);
    if (!title) throw new Error('Give the entry a title.');
    const cal = this.cal(e.cal) && !this.cal(e.cal).agents ? e.cal : (this.cals.find((c) => !c.agents) || {}).id;
    const allDay = !!e.allDay || /^\d{4}-\d{2}-\d{2}$/.test(String(e.start || ''));
    const start = parseLocal(e.start);
    if (!start) throw new Error('When is it? Give a date (and a time).');
    let end = parseLocal(e.end);
    if (!allDay && (!end || end <= start)) end = new Date(start.getTime() + 60 * 60000);
    // A whole-day entry may span days: its end is its last day (Thanksgiving break, Nov 23 to 27).
    const lastDay = allDay && end && dayKey(end) > dayKey(start) ? dayKey(end) : '';
    const repeat = REPEATS.includes(e.repeat) ? e.repeat : '';
    return { title, cal, start: allDay ? dayKey(start) : stamp(start), end: allDay ? lastDay : stamp(end), allDay, repeat,
      remind: Math.max(0, Math.min(10080, Number(e.remind) || 0)), notes: String(e.notes || '').slice(0, 4000) };
  }
  /* Direct editing: an agent may edit calendars.json and entries.json itself (any tool), then
     `pyl calendar check` reads them, checks each entry by the same rules as add, and says what
     changed against what Pylon has; only then is it Pylon's. */
  readFiles() {
    const errors = [];
    const read = (f, what) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { errors.push(`${path.basename(f)} isn't valid JSON (${e.message.split('\n')[0]}): it holds ${what}.`); return null; } };
    const rawCals = read(this.calFile, 'a list of calendars'), rawEnts = read(this.entFile, 'a list of entries');
    if (errors.length) return { errors };
    if (!Array.isArray(rawCals)) errors.push('calendars.json is a list: [{"id", "name", "color"}, …].');
    if (!Array.isArray(rawEnts)) errors.push('entries.json is a list: [{"title", "cal", "start", …}, …].');
    if (errors.length) return { errors };
    const cals = [], seenCal = new Set();
    rawCals.forEach((c, i) => {
      const name = String((c && c.name) || '').trim().slice(0, 40);
      if (!name) { errors.push(`calendars.json [${i}]: give it a "name".`); return; }
      const own = String(c.id || '').trim(), base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cal';
      const taken = (x) => seenCal.has(x) || rawCals.some((o) => o && String(o.id || '').trim() === x);
      let id = own || base;
      for (let n = 2; !own && taken(id); n++) id = `${base}-${n}`; // two names in other letters both come to "cal"
      if (seenCal.has(id)) { errors.push(`calendars.json [${i}]: the id "${id}" is used twice.`); return; }
      seenCal.add(id);
      const was = this.cal(id);
      const x = { id, name, color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : was ? was.color : COLORS[cals.length % COLORS.length] };
      if (was && was.agents) x.agents = true;
      if (c.hidden) x.hidden = true;
      cals.push(x);
    });
    // The Agents calendar is Pylon's (what agents do on a schedule): it can't be removed or made.
    const agents = this.cals.find((c) => c.agents);
    if (agents && !cals.some((c) => c.id === agents.id)) cals.push(Object.assign({}, agents));
    for (const c of cals) if (c.agents && !(agents && c.id === agents.id)) delete c.agents;
    const entries = [], seen = new Set();
    const calOk = (id) => cals.some((c) => c.id === id && !c.agents);
    rawEnts.forEach((e, i) => {
      if (!e || typeof e !== 'object') { errors.push(`entries.json [${i}]: each entry is an object.`); return; }
      const label = `entries.json [${i}]${e.title ? ` “${String(e.title).slice(0, 40)}”` : ''}`;
      if (e.cal && !calOk(e.cal)) { errors.push(`${label}: no calendar "${e.cal}" for your own entries (${cals.filter((c) => !c.agents).map((c) => c.id).join(', ')}).`); return; }
      if (e.repeat && !REPEATS.includes(e.repeat)) { errors.push(`${label}: "repeat" is one of ${REPEATS.join(', ')} (or leave it out).`); return; }
      if (e.start && !parseLocal(e.start)) { errors.push(`${label}: "start" is "YYYY-MM-DDTHH:MM", or "YYYY-MM-DD" for a whole day.`); return; }
      if (e.end && !parseLocal(e.end)) { errors.push(`${label}: "end" is "YYYY-MM-DDTHH:MM" (a whole day's: its last day, "YYYY-MM-DD").`); return; }
      const not = wrong(e);
      if (not) { errors.push(`${label}: ${not}`); return; }
      let x;
      try { x = this.clean(Object.assign({}, e, { cal: e.cal || (cals.find((c) => !c.agents) || {}).id })); } catch (err) { errors.push(`${label}: ${err.message}`); return; }
      const id = /^ev_[0-9a-z]+$/i.test(e.id || '') && !seen.has(e.id) ? e.id : 'ev_' + crypto.randomBytes(4).toString('hex');
      seen.add(id);
      const was = this.get(id);
      x.id = id;
      x.created = was ? was.created : Date.now();
      entries.push(x);
    });
    return errors.length ? { errors } : { cals, entries };
  }
  // What the files would change: entries added, changed (which fields), removed; calendars too.
  diffFrom(next) {
    const byId = new Map(this.entries.map((e) => [e.id, e]));
    const added = [], changed = [], removed = [];
    const FIELDS = ['title', 'cal', 'start', 'end', 'allDay', 'repeat', 'remind', 'notes'];
    for (const e of next.entries) {
      const o = byId.get(e.id);
      if (!o) { added.push(e); continue; }
      byId.delete(e.id);
      const f = FIELDS.filter((k) => JSON.stringify(o[k] ?? '') !== JSON.stringify(e[k] ?? ''));
      if (f.length) changed.push({ from: o, to: e, fields: f });
    }
    removed.push(...byId.values());
    const cals = JSON.stringify(next.cals) !== JSON.stringify(this.cals);
    return { added, changed, removed, cals, none: !added.length && !changed.length && !removed.length && !cals };
  }
  applyFiles(next) {
    this.cals = next.cals;
    this.entries = next.entries;
    KEEP.writeJson(this.calFile, this.cals);
    this.saveEntries();
  }
  // Each time an entry happens between two moments: { entry, start: Date, end: Date }.
  occurrences(from, to) {
    const out = [];
    for (const e of this.entries) {
      const s0 = parseLocal(e.start); if (!s0) continue;
      // Whole days are counted as days: one the clocks change on has 23 or 25 hours.
      const days = e.allDay && e.end && parseLocal(e.end) ? Math.round((parseLocal(e.end) - s0) / 86400000) + 1 : 1;
      const endOf = (at) => (e.allDay ? new Date(new Date(at.getFullYear(), at.getMonth(), at.getDate() + days) - 1) : endAt(s0, parseLocal(e.end) || s0, at));
      const len = e.allDay ? (e.end && parseLocal(e.end) ? Math.round((parseLocal(e.end) - s0) / 86400000) + 1 : 1) * 86400000 - 1 : Math.max(0, (parseLocal(e.end) || s0) - s0);
      let s = new Date(s0), guard = 0;
      // Jump close to the range for long repeats.
      while (e.repeat && s.getTime() + len < from.getTime() && guard++ < 5000) s = step(s, e.repeat, s0);
      for (let n = 0; n < 400 && s < to; n++) {
        if (Math.max(endOf(s).getTime(), s.getTime() + 1) > from.getTime()) out.push({ entry: e, start: new Date(s), end: endOf(s) });
        if (!e.repeat) break;
        s = step(s, e.repeat, s0);
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }
}
const REPEATS = ['day', 'weekday', 'week', 'month', 'year'];
function step(d, rep, first) {
  const n = new Date(d);
  if (rep === 'day') n.setDate(n.getDate() + 1);
  else if (rep === 'weekday') { do n.setDate(n.getDate() + 1); while (n.getDay() === 0 || n.getDay() === 6); }
  else if (rep === 'week') n.setDate(n.getDate() + 7);
  else if (rep === 'month') { n.setDate(1); n.setMonth(n.getMonth() + 1); n.setDate(Math.min(first.getDate(), new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate())); }
  else if (rep === 'year') { const y = n.getFullYear() + 1, mo = first.getMonth(); return new Date(y, mo, Math.min(first.getDate(), new Date(y, mo + 1, 0).getDate()), first.getHours(), first.getMinutes()); } // Feb 29 comes back
  return n;
}

/* Reading what you type: "Dentist Thursday 3pm", "team sync tomorrow 10-10:45", "flight to Bologna
   Dec 14 19:40", "every monday morning, prepare a summary of my todos this week". The time part is
   taken out, the rest is the title; something to do ("prepare…", "export…") goes to Agents. */
const PARTS = { morning: '8:00', noon: '12:00', afternoon: '14:00', evening: '18:00', night: '20:00', tonight: '20:00' };
const AGENT_VERBS = /^(prepare|summari[sz]e|write|draft|export|check|collect|gather|create|compile|update|clean up|tidy|back ?up|send me|fetch|download|find|look up|research|analy[sz]e|monitor|track|generate)\b/i;
function readTime(s) {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(String(s).trim());
  if (!m) return null;
  let h = +m[1]; const mi = +(m[2] || 0); const ap = (m[3] || '').toLowerCase().replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || mi > 59) return null;
  return [h, mi];
}
// timed: its day and time are given apart from it, so all but how often it repeats is the title (“Night shift”, “Friday drinks”).
function parseText(text, now, timed) {
  now = now || new Date();
  let s = ' ' + String(text || '').replace(/\s+/g, ' ').trim() + ' ';
  const took = (re, fn) => { const m = re.exec(s); if (!m) return null; s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return fn ? fn(m) : m; };
  let repeat = '', date = null, t1 = null, t2 = null, onDay = -1, allDay = false;
  let bad = ''; // a day there isn't: “31 Feb”
  const mk = (mi, d, y) => { const dt = mkDate(now, mi, d, y); if (dt.getDate() !== d || mi < 0 || mi > 11) bad = `${MONTHS[mi] ? cap(MONTHS[mi]) : `month ${mi + 1},`} ${d}${y ? `, ${y}` : ''}`; return dt; };
  let part = null; // "tonight", "every morning": the time, unless one is given
  // Repeats
  took(/\b(?:(?:every|each)\s+(?:weekday|working day|work day)s?|(?:on\s+)?weekdays)\b/i, () => { repeat = 'weekday'; });
  took(/\b(?:every|each)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)s?\b/i, (m) => { repeat = 'week'; onDay = dayIndex(m[1]); });
  took(/\b(?:every ?day|daily|every morning|every evening)\b/i, (m) => { repeat = 'day'; if (/morning/i.test(m[0])) part = [8, 0]; if (/evening/i.test(m[0])) part = [18, 0]; });
  took(/\b(?:every week|weekly)\b/i, () => { repeat = 'week'; });
  took(/\b(?:every month|monthly)\b/i, () => { repeat = 'month'; });
  took(/\b(?:every year|yearly|annually)\b/i, () => { repeat = 'year'; });
  if (timed) { const t = s.replace(/\s+/g, ' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g, ''); return { title: t.charAt(0).toUpperCase() + t.slice(1), start: '', end: '', allDay: false, repeat, agent: false, bad: '' }; }
  // A range of days: "Nov 23 - Nov 27", "Dec 21 to Jan 1", "Apr 12-16"
  let last = null;
  const MON = '(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\\.?'; // whole names only: “Mark 12:30” isn't March 12
  const NOTIME = '(?!\\s*(?:[:.]\\d{2}|am\\b|pm\\b))';
  took(new RegExp(`\\b(?:from\\s+)?${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|to|until|through|thru)\\s*(?:${MON}\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i'), (m) => {
    date = mk(monthIndex(m[1]), +m[2], m[5]);
    last = mk(m[3] ? monthIndex(m[3]) : date.getMonth(), +m[4], m[5] || String(date.getFullYear()));
    if (last < date) last.setFullYear(last.getFullYear() + 1);
    allDay = true;
  });
  took(/\b(\d{4})-(\d{2})-(\d{2})\s*(?:-|–|to|until|through)\s*(\d{4})-(\d{2})-(\d{2})\b/, (m) => { date = mk(+m[2] - 1, +m[3], m[1]); last = mk(+m[5] - 1, +m[6], m[4]); allDay = true; });
  // Dates
  if (!date) took(/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => { date = mk(+m[2] - 1, +m[3], m[1]); });
  if (!date) took(new RegExp(`\\b(?:on\\s+)?${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b${NOTIME}(?:,?\\s+(\\d{4})\\b)?`, 'i'), (m) => { date = mk(monthIndex(m[1]), +m[2], m[3]); });
  if (!date) took(new RegExp(`(?<![:.\\d])\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\b(?:\\s+(\\d{4})\\b)?`, 'i'), (m) => { date = mk(monthIndex(m[2]), +m[1], m[3]); });
  if (!date) took(/\b(?!24\/7\b)(?=\d{1,2}\/(?:0?[1-9]|1[0-2])\b|(?:0?[1-9]|1[0-2])\/)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/, (m) => { date = mk(+m[1] - 1, +m[2], m[3]); if (+m[1] > 12) bad = `month ${m[1]} (${m[0].trim()}): the month comes first, ${m[2]}/${m[1]}`; });
  if (!date) took(/\b(today|tonight|this (?:morning|afternoon|evening))\b/i, (m) => { date = new Date(now); const p = /tonight|morning|afternoon|evening/i.exec(m[1]); if (p) part = readTime(PARTS[p[0].toLowerCase()]); });
  if (!date) took(/\btomorrow(?:\s+(morning|afternoon|evening|night))?\b/i, (m) => { date = new Date(now); date.setDate(date.getDate() + 1); if (m[1]) part = readTime(PARTS[m[1].toLowerCase()]); });
  if (!date && onDay < 0) took(/\b(?:on\s+|next\s+|this\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:\s+(morning|afternoon|evening|night))?\b/i, (m) => { onDay = dayIndex(m[1]); if (m[2]) part = readTime(PARTS[m[2].toLowerCase()]); });
  // Times: a range, one time, or a part of the day
  took(/\b(?:from\s+)?(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s*(?:-|–|to|until)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\b/i, (m) => {
    let b = readTime(m[2]), a = readTime(m[1]);
    // “9-5”, “11am-1”: the end is in the afternoon.
    if (a && b && !/am|pm/i.test(m[2]) && b[0] < 12 && b[0] * 60 + b[1] <= a[0] * 60 + a[1] && b[0] + 12 > a[0]) b = [b[0] + 12, b[1]];
    // “3-5”: in the afternoon (“03:00-05:00” and “in the morning” say otherwise).
    if (a && b && !/am|pm|^0|\b0\d/i.test(`${m[1]} ${m[2]}`) && a[0] >= 1 && a[0] <= 5 && b[0] < 12 && b[0] >= a[0] && !(part && part[0] < 12)) { a = [a[0] + 12, a[1]]; b = [b[0] + 12, b[1]]; }
    if (a && b) { if (!/am|pm/i.test(m[1]) && /pm/i.test(m[2]) && a[0] < 12 && a[0] + 12 <= b[0]) a = [a[0] + 12, a[1]]; t1 = a; t2 = b; }
  });
  if (!t1) took(/\b(?:at\s+)?(\d{1,2}[:.]\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm))\b/i, (m) => { t1 = readTime(m[1]); if (t1 && part && part[0] >= 12 && t1[0] < 12 && !/am/i.test(m[1])) t1 = [t1[0] + 12, t1[1]]; }); // “tonight 7:30”
  // “at 7”: in the evening, from 1 to 7 (or any hour, tonight).
  if (!t1) took(/\bat\s+(\d{1,2})\b(?!\s*(?:%|\w))/i, (m) => { const h = +m[1]; if (h <= 23) t1 = [h >= 1 && (h <= 7 || (h < 12 && part && part[0] >= 18)) && !(part && part[0] < 12) ? h + 12 : h, 0]; });
  if (!t1 && part) t1 = part;
  if (!t1) took(/\b(?:in the\s+|at\s+)?(morning|noon|afternoon|evening|night|tonight)\b/i, (m) => { t1 = readTime(PARTS[m[1].toLowerCase()]); });
  if (/\ball[ -]day\b/i.test(s)) { took(/\ball[ -]day\b/i); allDay = true; }
  // The day
  if (!date) {
    date = new Date(now);
    if (onDay >= 0) { const add = (onDay - date.getDay() + 7) % 7 || (repeat ? 0 : 7); date.setDate(date.getDate() + add); if (repeat && add === 0 && t1 && (t1[0] * 60 + t1[1]) <= now.getHours() * 60 + now.getMinutes()) date.setDate(date.getDate() + 7); }
    else if (repeat === 'weekday') { while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1); }
  }
  if (!t1 && !allDay) { if (repeat) t1 = [9, 0]; else allDay = true; }
  // The title: what's left, tidied.
  let title = s.replace(/\s+/g, ' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '').replace(/^(at|on|in|from)\s+/i, '').replace(/\s+(at|on|in|from)$/i, '').trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);
  const agent = AGENT_VERBS.test(title) || /\b(summary|report|digest)\b/i.test(title) && !!repeat;
  const start = new Date(date);
  if (!allDay) start.setHours(t1[0], t1[1], 0, 0);
  let end = null;
  if (!allDay) { end = new Date(start); if (t2) end.setHours(t2[0], t2[1], 0, 0); else end.setMinutes(end.getMinutes() + (agent ? 30 : 60)); if (end <= start) end.setDate(end.getDate() + 1); } // “10pm-1am”: the next day
  return { title, start: allDay ? dayKey(start) : stamp(start), end: allDay ? (last && last > start ? dayKey(last) : '') : end ? stamp(end) : '', allDay, repeat, agent, bad };
}
function dayIndex(w) { const k = w.toLowerCase().slice(0, 3); return DAYS.findIndex((d) => d.startsWith(k)); }
function monthIndex(w) { const k = w.toLowerCase().slice(0, 3); return MONTHS.findIndex((m) => m.startsWith(k)); }
const cap = (w) => w[0].toUpperCase() + w.slice(1);
function mkDate(now, mi, d, y) {
  const dt = new Date(y ? +y : now.getFullYear(), mi, d);
  if (!y && dt < new Date(now.getFullYear(), now.getMonth(), now.getDate())) dt.setFullYear(dt.getFullYear() + 1);
  return dt;
}

module.exports = { Calendar, parseText, parseLocal, endAt, realDay, wrong, dayKey, stamp, REPEATS, DEFAULT_CALS };
