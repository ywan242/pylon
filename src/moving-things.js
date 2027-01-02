'use strict';
// What a whole workspace takes along to another Pylon, besides its agents and projects (docs/MOVING.md): its notes, sheets,
// designs, videos, dashboards, files, apps and calendar, and whatever else is in its folder (its comments: src/moving-comments.js).
// All but the calendar are plain files in its folder, compared and put
// in place as a project's are (src/moving-files.js). What its apps know of them beside the files (who wrote a note, which
// agent made a design) is told after. No Electron here. B: a workspace's apps (workspaces-main.js, openBundle).
const fs = require('fs');
const path = require('path');
const F = require('./moving-files');
const KEEP = require('./keep');
const { DEFAULT_CALS } = require('./calendar');
const { holdsKey } = require('./files');

const WHERE = ['Notes', 'Sheets', 'Designs', 'Videos', 'Dashboards', 'Files', 'Apps'];
const KIND = { Notes: 'note', Sheets: 'sheet', Designs: 'design', Videos: 'video', Dashboards: 'dashboard', Files: 'doc' };
const MAIN = { Designs: 'design.json', Videos: 'video.json', Dashboards: 'dashboard.json' };
// Pylon's own beside them: lists it makes again, what was deleted, which connection an app uses here.
const ours = (rel) => WHERE.includes(rel.split('/')[0]);
const own = (rel) => (ours(rel) && (/^[^/]+\/\.(pylon|trash|claude|codex)(\/|$)/.test(rel) || /^Apps\/[^/]+\/\.pylon\/(?!items\.json$|work\.json$)/.test(rel) || /(\.pyl-saving|\.tmp)$/.test(rel))) || /(^|\/)(~\$|\.moving-)[^/]*$/.test(rel);
// Whatever else is there, made by the user or an agent: other folders, loose files, and in Agents and Projects what no agent and
// no project has. owned: the folders that one has ('Agents/Ann'). On a Mac notes is Notes, so elsewhere it isn't another either.
const KNOWN = new Set([...WHERE, 'Calendar', 'Agents', 'Projects', 'Tasks', 'Downloads', 'Memory.md', '.pylon', '.trash', '.claude', '.codex', '.DS_Store'].map((x) => x.toLowerCase()));
function others(dir, owned) {
  // (Agents/agents.json: Pylon's own list of who is here)
  const has = new Set((owned || []).map((x) => x.toLowerCase())), names = (d) => { try { return fs.readdirSync(path.join(dir, d)).filter((n) => !/^(\.DS_Store|\.localized|\.moving-.*)$/.test(n)); } catch (e) { return []; } };
  return names('').filter((n) => !KNOWN.has(n.toLowerCase())).concat(['Agents', 'Projects'].flatMap((d) => names(d).map((n) => `${d}/${n}`).filter((p) => p !== 'Agents/agents.json' && !has.has(p.toLowerCase())))).sort();
}
// A design, a video, a dashboard and an app are each a folder: half of each of two would be neither.
const unit = (p) => (/^(?:Designs|Videos|Dashboards|Apps)\/[^/]+(?=\/)/.exec(p) || [''])[0];
const loose = (p) => /^Dashboards\/[^/]+\/data\//.test(p); // (what its tiles read last: each Pylon reads it itself)
const main = (p) => /^[^/]+\/[^/]+\/(design|video|dashboard)\.json$/.test(p);
// more: of others. held: what Files holds to have a key in it; of others it's looked for here, in the same way.
const list = (root, o = {}) => F.list(root, { only: WHERE.concat(o.more || []), skip: own, times: true, quick: o.quick, names: o.quick, look: o.held && ((rel) => !ours(rel)), key: o.held && ((rel) => (ours(rel) ? o.held.has(rel) : !/(^|\/)\.git\//.test(rel) && holdsKey(path.join(root, rel)))) });

/* ---------- The calendar: one file for all of it, so it goes entry by entry ---------- */
// → { files: as a folder's list, text: { <name>: what's in it } }
function calendar(C) {
  const files = {}, text = {};
  const one = (k, v) => { const s = JSON.stringify({ k, v }), n = `${k} ${F.hashOf(String(v.id)).slice(0, 24)}.json`; text[n] = s; files[n] = { s: Buffer.byteLength(s), h: F.hashOf(s), m: 0 }; };
  for (const c of C.cals) if (!c.agents) one('cal', c);
  for (const e of C.entries) one('entry', e);
  return { files, text };
}
// steps: as F.plan made them. An entry changed in both places is there twice. → the titles of those
function calendarIn(C, steps, read, from) {
  const now = calendar(C).text, both = [], plain = (c) => { const d = DEFAULT_CALS.find((x) => x.id === c.id); return !!d && d.name === c.name && d.color === c.color && !c.hidden; };
  let cals = false, entries = false;
  const put = (l, v) => { const i = l.findIndex((x) => x.id === v.id); if (i < 0) l.push(v); else l[i] = v; };
  // Entries first: a calendar that's gone there stays while something here is in it.
  for (const s of steps.slice().sort((a, b) => (a.p < b.p ? 1 : -1))) {
    const here = now[s.p] && JSON.parse(now[s.p]), came = s.do === 'gone' ? null : JSON.parse(read(s.p)), k = (came || here || {}).k;
    if (!k || (came && (!came.v || !came.v.id))) continue;
    if (k === 'entry') {
      entries = true;
      if (s.do === 'gone') C.entries = C.entries.filter((e) => e.id !== here.v.id);
      else if (s.do === 'put') put(C.entries, came.v);
      else { const title = `${came.v.title} (from ${from})`, id = `ev_${F.hashOf(read(s.p)).slice(0, 8)}`; if (!C.get(id)) { put(C.entries, Object.assign({}, came.v, { id, title })); both.push(title); } } // (its number from what it says: done again, it's the same one)
    } else {
      cals = true;
      if (s.do === 'gone') { if (!C.entries.some((e) => e.cal === here.v.id)) C.cals = C.cals.filter((c) => c.id !== here.v.id); } else if (s.do === 'put' || plain(here.v)) { if (!came.v.agents) put(C.cals, came.v); }
    }
  }
  if (entries) C.saveEntries();
  if (cals) C.saveCals();
  return both;
}

/* ---------- What's known of them beside the files ---------- */
// o: { id: the workspace's here, made: made.js's, share: share.js's or null, pins: how many, tasks: how many one-off ones, more: what else stays, in words }
async function settled(B) { for (const b of B.sheets.unsaved()) await B.sheets.flush(b.file); }
function about(B, o) {
  const notes = {}, sheets = {}, made = {}, folders = {};
  for (const [rel, m] of Object.entries(B.notes.meta.files)) if (m.by && fs.existsSync(path.join(B.notes.dir, rel))) notes[rel] = { by: m.by, at: m.at, agent: m.agent, lastAgent: m.lastAgent };
  for (const [p, m] of Object.entries(B.sheets.meta.books)) if (path.dirname(p) === B.sheets.dir && m.by && fs.existsSync(p)) sheets[path.basename(p)] = { by: m.by, at: m.at, lastAgent: m.lastAgent };
  for (const [key, x] of Object.entries(o.made.all)) { const [kind, ws, ...item] = key.split('|'); if (ws === o.id) made[`${kind}|${item.join('|')}`] = { task: x.task, who: x.who, at: x.at }; }
  for (const f of B.files.db.prepare("select rel, about, pinned from folders where about <> '' or pinned = 1").all()) folders[f.rel] = { about: f.about, pinned: f.pinned };
  return { notes, sheets, made, folders };
}
const filled = (dir) => { try { return fs.readdirSync(dir).some((n) => !n.startsWith('.')); } catch (e) { return false; } };
const some = (l) => `${l.slice(0, 8).join(', ')}${l.length > 8 ? ` and ${l.length - 8} more` : ''}`;
// What's in its folder: anything: whether any of it goes, or is a file that may hold a key. links: those to something elsewhere on
// this machine, which no move takes along (not to another workspace, or to what came with the system). more: of others. root: where all workspaces are.
// owned: its agents' and projects' own folders, looked in for links only: [{ name, dir, skip, kept }].
const SYSTEM = /^\/(usr|bin|sbin|lib\w*|etc|opt|nix|System|Library)(\/|$)/;
const leads = (dir, left, root) => left.filter((x) => x.why === 'link').map((x) => x.p).filter((p) => { let t = ''; try { t = fs.realpathSync(path.join(dir, p)); } catch (e) {} return t && !SYSTEM.test(t) && !KEEP.within(t, KEEP.real(root)); });
async function look(B, more, root, owned) {
  const { files, left } = await list(B.dir, { more, quick: true }), links = leads(B.dir, left, root), anything = links.length > 0 || Object.keys(files).length > 0 || left.some((x) => x.why === 'key') || B.calendar.entries.length > 0 || B.comments.list.length > 0 || Object.values(B.comments.drafts).some((l) => (l || []).length > 0);
  for (const x of owned || []) links.push(...leads(x.dir, (await F.list(x.dir, { quick: true, names: true, skip: x.skip, kept: x.kept })).left, root).map((p) => `${x.name}/${p}`));
  return { anything, links };
}
// What would be lost with this Pylon, as no move takes it along: the user's own, not what can be set again in a moment (links to what's shared, pins, a yes).
// o: { links: of look, comments: those an agent is still at, tasks: one-off jobs, agents: archived ones still here, aside, held: the names of projects with something set aside, or changes never joined }. → in words
function lost(B, o) {
  const n = (k, one, more) => (k ? [k === 1 ? one : `${k} ${more}`] : []);
  return [...(filled(path.join(B.dir, 'Downloads')) ? ['Downloads'] : []), ...(o.links.length ? [`what ${some(o.links)} ${o.links.length === 1 ? 'leads' : 'lead'} to`] : []), ...n(o.comments, 'a comment an agent is still at work on', 'comments agents are still at work on'),
    ...n(o.tasks, 'a one-off job', 'one-off jobs'), ...n(o.agents, 'an archived agent', 'archived agents'), ...(o.aside.length ? [`what was set aside in ${some(o.aside)}`] : []), ...(o.held.length ? [`changes never joined in ${some(o.held)}`] : [])];
}
// Of what stays, what a person would miss: for a page. The rest is set again in a moment, or nobody looks for it there.
const SMALL = /^(What’s pinned|Your yes to a dashboard|Which connection an app uses|Undo of what a comment|(An|\d+) archived agents? that changed)/;
const missed = (l) => l.filter((x) => !SMALL.test(x));
// What stays where it is, in words, for the answer.
function stays(B, o) {
  const out = [];
  const shared = o.share ? [...o.share.S.values()].filter((s) => s.ws === o.id && !s.ending).map((s) => String(s.item).replace(/\.(md|xlsx)$/i, '')) : [];
  if (shared.length) out.push(`Links to what’s shared with others: ${some(shared)}`);
  if (o.pins) out.push('What’s pinned');
  if (B.dashboards.list().some((d) => { try { return B.dashboards.meta(d.item).tiles.some((t) => t.state === 'kept' && t.src); } catch (e) { return false; } })) out.push('Your yes to a dashboard’s tiles: keep them there once, and they refresh there');
  if (B.apps.cmds().some((c) => Object.keys(B.apps.local(c)).length)) out.push('Which connection an app uses: pick it there once');
  if (o.tasks) out.push(`${o.tasks === 1 ? 'A one-off job' : `${o.tasks} one-off jobs`} without an agent`);
  if (filled(path.join(B.dir, 'Downloads'))) out.push('Downloads');
  return out.concat(o.more || []);
}
// Before files are put in Notes: its own watcher would tell hooks of each, as if someone wrote it now.
function expect(B, steps) { for (const s of steps) if (/^Notes\/.*\.md$/i.test(s.to || s.p)) { const rel = (s.to || s.p).slice(6), n = B.notes; if (s.do === 'gone') n.known.delete(rel); else { n.ours.set(rel, Date.now()); n.known.add(rel); } } }
// They're in place: what's known of them, under the name each has here. Done again, it's the same.
function tell(B, o, steps, came, from) {
  const seen = new Set(), sheets = [], designs = new Map();
  const top = (p) => { const u = unit(p); return u || p; };
  for (const s of steps) {
    const was = top(s.p), is = s.at || top(s.to || s.p), kind = was.split('/')[0], rel = was.slice(kind.length + 1), now = is.slice(kind.length + 1);
    if (kind === 'Sheets') sheets.push(path.join(B.dir, is));
    if (kind === 'Designs') designs.set(now, s.do === 'gone' && designs.get(now) !== 'changed' ? 'deleted' : 'changed');
    if (s.do === 'gone' || seen.has(is)) continue;
    seen.add(is);
    const m = KIND[kind] && came.made[`${KIND[kind]}|${rel}`], key = `${KIND[kind]}|${o.id}|${now}`;
    if (m && typeof m.task === 'string') o.made.all[key] = { task: m.task, who: String(m.who || ''), at: Number(m.at) || Date.now() };
    if (kind === 'Notes' && came.notes[rel]) Object.assign(B.notes.info(now), came.notes[rel]);
    if (kind === 'Sheets' && came.sheets[rel]) Object.assign(B.sheets.meta.books[path.join(B.sheets.dir, now)] = B.sheets.meta.books[path.join(B.sheets.dir, now)] || {}, came.sheets[rel]);
    // One that stands beside another says so in its title too.
    if (s.at && MAIN[kind]) { const f = path.join(B.dir, is, MAIN[kind]), j = KEEP.readJson(f, null, KEEP.isMap); if (j && j.title && !String(j.title).endsWith(`(from ${from})`)) { j.title = `${j.title} (from ${from})`; KEEP.writeJson(f, j); } }
  }
  o.made.save(); B.notes.saveMeta(); B.sheets.saveMeta();
  for (const [rel, f] of Object.entries(came.folders)) {
    const abs = B.files.abs(rel);
    if (!abs || !fs.existsSync(abs)) continue;
    const here = B.files.folderRow(rel);
    if (f.about && !here.about) B.files.setAbout(rel, f.about);
    if (f.pinned && !here.pinned) B.files.db.prepare('insert into folders (rel, pinned) values (?, 1) on conflict(rel) do update set pinned = 1').run(rel);
  }
  // Shown where it's open.
  for (const p of sheets) { const b = B.sheets.open.get(p); if (b && !(b instanceof Promise)) B.sheets.fresh(b).catch(() => {}); }
  B.sheets.emit('list');
  for (const [item, what] of designs) B.designs.emit('change', { item, what: what === 'deleted' && !B.designs.exists(item) ? 'deleted' : 'created' });
  B.apps.watch();
  B.files.soon();
}

module.exports = { list, others, look, unit, loose, main, calendar, calendarIn, settled, about, stays, missed, lost, filled, expect, tell };
