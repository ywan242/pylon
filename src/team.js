'use strict';
// A workspace's agents as a file, <workspace>/Agents/agents.json: what each is called, what it's for, who leads it and
// which project it's on. How things are arranged is a file anyone may edit; commands are for what happens (a
// message, a new agent, archiving one).
// Pylon writes it whenever one of these changes, and applies an edit: only what the edit changed, against the version
// it began from, so an old copy written back undoes nothing. What's right counts, the rest is put back, and who edited
// it hears why (pyl check-edits). A file that isn't JSON is left as it is, to be put right.
const fs = require('fs');
const path = require('path');
const KEEP = require('./keep');

const NOTE = 'Edit this to rename an agent, say what it is for, or put it under a lead (its name, or "" for none) or on a project (its name, or ""; those under a lead are on the lead\'s). One at work moves once its turn is over. Leave the version. New ones: pyl agents new. To take one off: pyl agents archive.';
const FIELDS = ['id', 'name', 'about', 'lead', 'project'];
const ABOUT = 300; // as pyl agents new: it's in the instructions of the agent and of its lead
const text = (v) => String(v).replace(/\s+/g, ' ').trim();
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

class Team {
  // o: { dirs(): [{ ws, dir }], agents(ws): [{ id, name, about, lead: id, project: id }] (as it is, or will be once a
  // move that waits is through), projects(ws): [{ id, name }], rename(id, name), about(id, text), move(id, { lead, project }), moved() (all of an edit's moves are in) }
  constructor(o) {
    this.o = o;
    this.wrote = new Map(); // file → what we last wrote in it
    this.old = new Map(); // file → the last versions of it: version → its agents
    this.watched = new Map(); // folder → its watch
    this.said = new Map(); // file → what was wrong with the last edit, until it's told
  }
  file(ws) { const d = this.o.dirs().find((x) => x.ws === ws); return d ? path.join(d.dir, 'agents.json') : ''; }
  body(ws, version) {
    const all = this.o.agents(ws), pj = this.o.projects(ws), name = (l, id) => (l.find((x) => x.id === id) || { name: '' }).name;
    const list = all.map((t) => Object.assign({ id: t.id, name: t.name, about: t.about || '', lead: name(all, t.lead) }, t.lead ? {} : { project: name(pj, t.project) }));
    return JSON.stringify({ note: NOTE, version, agents: list }, null, 2) + '\n';
  }
  // Soon after something changed: an edit not applied yet first, then the file as things are now.
  changed() { if (!this.t) this.t = setTimeout(() => { this.t = null; this.writeAll(); }, 300); }
  writeAll() { for (const { ws } of this.o.dirs()) { try { this.look(ws); this.write(ws); } catch (e) { console.error('agents.json:', e.message); } } }
  write(ws) {
    const f = this.file(ws), last = this.wrote.get(f), v = last ? JSON.parse(last).version : 0;
    let body = this.body(ws, v);
    if (body !== last) body = this.body(ws, Math.max(v + 1, Date.now())); // (never one from before Pylon opened)
    let now = null;
    try { now = fs.readFileSync(f, 'utf8'); } catch (e) { /* not yet */ }
    if (now !== null && this.wrote.has(f) && this.broken(now)) return; // being put right
    if (now !== body && (now !== null || this.o.agents(ws).length)) { fs.mkdirSync(path.dirname(f), { recursive: true }); KEEP.write(f, body); }
    this.wrote.set(f, body);
    const old = this.old.get(f) || new Map(), d = JSON.parse(body);
    this.old.set(f, old.set(d.version, d.agents));
    if (old.size > 100) old.delete(old.keys().next().value);
    const dir = path.dirname(f);
    if (!this.watched.has(dir) && fs.existsSync(dir)) this.watched.set(dir, KEEP.watch(dir, {}, (ev, n) => { if (n === 'agents.json') this.changed(); }));
  }
  broken(s) { try { const d = JSON.parse(s); return !d || !Array.isArray(d.agents); } catch (e) { return true; } }
  // An edit in it, applied. Told once, to who edited it (heard).
  look(ws) {
    const f = this.file(ws);
    let now = '';
    try { now = fs.readFileSync(f, 'utf8'); } catch (e) { return; }
    const last = this.wrote.get(f);
    // As Pylon opens, what it has counts, not the file: that may be older (nobody edits it while Pylon is closed).
    if (last === undefined || now === last) return;
    let d = null;
    try { d = JSON.parse(now); } catch (e) { this.said.set(f, [`It isn't valid JSON (${e.message}). Nothing in it counts until it is.`]); return; }
    if (!d || !Array.isArray(d.agents)) { this.said.set(f, ['It needs a list called "agents". Nothing in it counts until it has one.']); return; }
    const from = d.version === undefined ? JSON.parse(last).agents : (this.old.get(f) || new Map()).get(d.version);
    const bad = from ? this.apply(ws, d.agents, from) : ['It was written from a copy too old to tell what you changed, so nothing in it counted. Read the file again and edit that.'];
    if (bad.length) this.said.set(f, bad); else this.said.delete(f);
    this.write(ws);
  }
  heard(ws) { this.look(ws); const f = this.file(ws), l = this.said.get(f) || []; if (l.length && !this.isBroken(f)) this.said.delete(f); return l; }
  isBroken(f) { try { return this.broken(fs.readFileSync(f, 'utf8')); } catch (e) { return false; } }
  // from: the agents in the version it was made from. A field that says what it said there wasn't edited.
  apply(ws, list, from) {
    const bad = [], was = this.o.agents(ws), rows = [];
    for (const e of list) {
      if (!e || typeof e !== 'object') { bad.push('Each agent is { "id", "name", "about", "lead", "project" }.'); continue; }
      const t = was.find((x) => x.id === e.id) || (!e.id && was.find((x) => same(x.name, e.name)));
      if (!t && from.some((x) => x.id === e.id)) continue; // archived since
      if (!t) { bad.push(`“${text(e.name || e.id || '')}” isn't an agent here. Make one with pyl agents new.`); continue; }
      if (rows.some((r) => r.t === t)) { bad.push(`${t.name} is in it twice: the first counts.`); continue; }
      const odd = Object.keys(e).filter((k) => !FIELDS.includes(k));
      if (odd.length) bad.push(`${t.name}: “${odd.join('”, “')}” isn't kept here.`);
      const b = from.find((x) => x.id === t.id) || {};
      rows.push({ t, b, e: Object.fromEntries(FIELDS.filter((k) => k in e && ((typeof e[k] === 'string' ? e[k].trim() : e[k] || '') !== (b[k] || '') || (k === 'project' && b.lead && !e.lead))).map((k) => [k, e[k]])) });
    }
    const gone = was.filter((t) => from.some((x) => x.id === t.id) && !rows.some((r) => r.t === t));
    if (gone.length) bad.push(`Left out, but still here: ${gone.map((t) => t.name).join(', ')}. To take one off the list: pyl agents archive "<agent>".`);
    // Names first, so a lead can be given by its new name, or by the one it had.
    const names = new Map(rows.map(({ t, e }) => [t.id, typeof e.name === 'string' ? text(e.name) : t.name]));
    const call = (t, name) => { try { this.o.rename(t.id, name); return true; } catch (x) { bad.push(`${t.name}: ${x.message}`); return false; } };
    let left = rows.filter(({ t }) => names.get(t.id) !== t.name).map((r) => r.t);
    const now = new Map(was.map((t) => [t.id, t.name]));
    const holder = (t) => left.find((x) => x !== t && same(now.get(x.id), names.get(t.id))); // one that gives up the name it wants
    while (left.length) {
      const t = left.find((x) => !holder(x));
      if (t) { if (call(t, names.get(t.id))) now.set(t.id, names.get(t.id)); left = left.filter((x) => x !== t); continue; }
      const one = left[0], aside = `${one.name} (${one.id})`; // they trade names: one steps aside
      if (call(one, aside)) now.set(one.id, aside); else left = left.slice(1);
    }
    for (const t of was) if (now.get(t.id) === `${t.name} (${t.id})`) call(t, t.name); // (the name it wanted wasn't free after all)
    const find = (q) => was.find((x) => x.id === q) || was.find((x) => same(names.get(x.id) || x.name, q)) || was.find((x) => same(x.name, q)) || was.find((x) => from.some((y) => y.id === x.id && same(y.name, q)));
    for (const { t, e } of rows) if (typeof e.about === 'string') {
      const about = e.about.trim();
      if (about.length > ABOUT) bad.push(`${t.name}: “about” is a line of at most ${ABOUT} characters: the rest was left out. What it should know in full goes in its memory or a message.`);
      try { this.o.about(t.id, about.slice(0, ABOUT).trim()); } catch (x) { bad.push(`${t.name}: ${x.message}`); }
    }
    // Who leads whom, and the project of those without a lead: as wanted, all together, so two can change places.
    const pj = this.o.projects(ws), want = new Map(was.map((t) => [t.id, { lead: t.lead || '', project: t.project || '' }]));
    const rootOf = (id) => { const seen = new Set(); while (want.get(id) && want.get(id).lead && !seen.has(id)) { seen.add(id); id = want.get(id).lead; } return seen.has(id) ? '' : id; };
    const under = new Map(was.map((t) => [t.id, (want.get(rootOf(t.id)) || {}).project || '']));
    for (const { t, e } of rows) {
      const w = want.get(t.id);
      if (typeof e.lead === 'string' || e.lead === null) {
        const q = text(e.lead || ''), up = q && find(q);
        if (q && !up) bad.push(`${t.name}: there's no agent “${q}” here to lead it.`);
        else if (up && up.id === t.id) bad.push(`${t.name} can't lead itself.`);
        else if ((up ? up.id : '') !== w.lead) { w.lead = up ? up.id : ''; w.project = up ? '' : under.get(t.id); } // (taken from under a lead, it stays on its project)
      }
      if (!w.lead && (typeof e.project === 'string' || e.project === null)) {
        const q = text(e.project || ''), p = q && pj.find((x) => x.id === q || same(x.name, q));
        if (q && !p) bad.push(`${t.name}: there's no project “${q}” here. pyl projects new "<name>" makes one.`);
        else w.project = p ? p.id : '';
      }
    }
    for (const t of was) if (!rootOf(t.id)) { const w = want.get(t.id); if (w.lead !== (t.lead || '')) { bad.push(`${t.name} would lead its own lead, so it stays where it was.`); w.lead = t.lead || ''; w.project = t.project || ''; } }
    for (const { t, e } of rows) {
      const w = want.get(t.id), q = w.lead && text(e.project || ''), p = q && pj.find((x) => x.id === q || same(x.name, q));
      if (q && !(p && p.id === (want.get(rootOf(t.id)) || {}).project)) bad.push(`${t.name} is under ${was.find((x) => x.id === w.lead).name}, so it's on that one's project, not on “${q}”. Give it no lead ("") to put it on one of its own.`);
    }
    for (const t of was) { const w = want.get(t.id); if (w.lead !== (t.lead || '') || w.project !== (t.project || '')) { try { this.o.move(t.id, w); } catch (x) { bad.push(`${t.name}: ${x.message}`); } } }
    if (this.o.moved) this.o.moved();
    return bad;
  }
}
module.exports = { Team };
