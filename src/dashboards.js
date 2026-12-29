'use strict';
// Dashboards: live tiles, each one a number, chart or table from one of the user's connections or
// sheets. Agents make the tiles (pyl dashboards tile); Pylon refreshes them itself, on each tile's
// schedule, with no agent. Each dashboard is a folder in ~/Pylon/<workspace>/Dashboards:
//   dashboard.json   its title, time range and tiles (what each reads, how it shows, how often)
//   tiles/<id>.js|py   a tile's script: it reads through Pylon (PYL_URL_<CONN>) and prints JSON
//   data/<id>.json   a tile's last data, or why it failed
// A tile an agent makes or changes is "new" until the user keeps it; keeping it is what lets
// Pylon run it on its own from then on.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const folderName = (s) => String(s || '').trim().replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled dashboard';
const AS = ['number', 'line', 'bar', 'table'];
const RANGES = { today: 'Today', '7d': '7 days', '30d': '30 days', month: 'This month', year: 'This year' };
const SCRIPT_EXT = ['.js', '.py'];
const MAX_SCRIPT = 256 * 1024;
const MAX_DATA = 1024 * 1024;

// "15m", "1h", "30s", "2d", 900 (seconds): seconds, at least a minute (sheets: whenever asked).
function everyOf(v) {
  if (v === undefined || v === null || v === '') return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|sec|m|min|h|hr|hour|d|day)?s?\s*$/i.exec(String(v));
  if (!m) throw new Error(`“${v}” isn't a time: 30s, 5m, 15m, 1h, 1d.`);
  const n = Number(m[1]), u = (m[2] || 's').toLowerCase()[0];
  const s = Math.round(n * (u === 'd' ? 86400 : u === 'h' ? 3600 : u === 'm' ? 60 : 1));
  return Math.max(60, Math.min(7 * 86400, s));
}
const everyWords = (s) => (!s ? 'when asked' : s % 86400 === 0 ? `every ${s / 86400 === 1 ? 'day' : s / 86400 + ' days'}` : s % 3600 === 0 ? `every ${s / 3600 === 1 ? 'hour' : s / 3600 + ' h'}` : s % 60 === 0 ? `every ${s / 60 === 1 ? 'min' : s / 60 + ' min'}` : `every ${s} s`);

// What a time range means now: from (inclusive) and to, as dates the script can use.
function rangeDates(range, now) {
  const d = new Date(now || Date.now());
  // Whole days back by the calendar: a day the clocks change isn't 24 hours long.
  const day = (back) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
  const to = d;
  const from = range === 'today' ? day(0) : range === '30d' ? day(29)
    : range === 'month' ? new Date(d.getFullYear(), d.getMonth(), 1) : range === 'year' ? new Date(d.getFullYear(), 0, 1)
      : day(6);
  return { from, to };
}

// A tile's data, checked against how it shows; a clear message for the agent when it's off.
function checkData(as, d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('The script must print one JSON object.');
  const num = (v) => typeof v === 'number' && isFinite(v);
  if (as === 'number') {
    if (!num(d.value)) throw new Error('A number tile prints {"value": 1284} (and optionally "unit", "delta", "tone": "up"|"down"|"bad", "note", "spark": [numbers]).');
    if (d.spark !== undefined && !(Array.isArray(d.spark) && d.spark.every(num))) throw new Error('"spark" is a list of numbers.');
    return { value: d.value, unit: String(d.unit || '').slice(0, 12), delta: String(d.delta || '').slice(0, 60), tone: ['up', 'down', 'bad', 'ok'].includes(d.tone) ? d.tone : '', note: String(d.note || '').slice(0, 80), spark: (d.spark || []).slice(-60) };
  }
  if (as === 'line' || as === 'bar') {
    const shape = `A ${as} tile prints {"labels": ["Mon", …], "series": [{"name": "Orders", "values": [12, …]}]} (and optionally "unit": "$").`;
    if (!Array.isArray(d.labels) || !Array.isArray(d.series) || !d.series.length) throw new Error(shape);
    if (d.labels.length > 400) throw new Error('At most 400 labels: add up the data into fewer points.');
    if (d.series.length > 8) throw new Error('At most 8 series.');
    for (const s of d.series) if (!s || !Array.isArray(s.values) || s.values.length !== d.labels.length || !s.values.every((v) => v === null || num(v))) throw new Error(`${shape} Each series has a value (or null) for every label.`);
    return { labels: d.labels.map((x) => String(x).slice(0, 24)), series: d.series.map((s) => ({ name: String(s.name || '').slice(0, 40), values: s.values })), unit: String(d.unit || '').slice(0, 12) };
  }
  if (as === 'table') {
    if (!Array.isArray(d.columns) || !Array.isArray(d.rows)) throw new Error('A table tile prints {"columns": ["Order", "Total"], "rows": [["#2214", "$1,240"], …]}.');
    return { columns: d.columns.slice(0, 12).map((c) => String(c).slice(0, 40)), rows: d.rows.slice(0, 50).map((r) => (Array.isArray(r) ? r : []).slice(0, 12).map((v) => (v === null || v === undefined ? '' : String(v).slice(0, 120)))) };
  }
  throw new Error(`A tile shows as ${AS.join(', ')}.`);
}

// Cells read from a sheet ([[…], …], the first row its names) as a tile's data.
function fromRows(as, rows, unit) {
  rows = (rows || []).filter((r) => r.some((v) => v !== null && v !== '' && v !== undefined));
  if (!rows.length) throw new Error('Those cells are empty.');
  const n = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && isFinite(Number(v.replace(/[$,%\s]/g, ''))) ? Number(v.replace(/[$,%\s]/g, '')) : null);
  if (as === 'number') {
    const nums = rows.flat().map(n).filter((v) => v !== null);
    if (!nums.length) throw new Error('There’s no number in those cells.');
    return checkData(as, { value: nums[nums.length - 1], unit });
  }
  if (as === 'table') return checkData(as, { columns: rows[0].map((v) => (v === null ? '' : String(v))), rows: rows.slice(1) });
  const head = rows[0], body = rows.slice(1);
  if (!body.length || head.length < 2) throw new Error('A chart from a sheet needs names in the first row, labels in the first column, and numbers beside them.');
  return checkData(as, { labels: body.map((r) => (r[0] === null ? '' : String(r[0]))), series: head.slice(1).map((name, i) => ({ name: name === null ? '' : String(name), values: body.map((r) => n(r[i + 1])) })), unit });
}

// JSON with its keys in order, so the same source reads the same however it was written.
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',')}}` : JSON.stringify(v === undefined ? null : v));
/* Direct editing: agents may edit a dashboard's files themselves (dashboard.json, tiles/*), then
   `pyl dashboards check`. What lets a tile run on its own is the user's keep, so that is recorded
   where agents can't write (keptDir, in Pylon's data folder): each kept tile's source and script.
   A tile runs by itself only while it still matches that record; one an agent changed is New
   again until the user keeps it, and Discard brings back the kept one. */
class Dashboards extends EventEmitter {
  constructor(dir, keptDir) {
    super();
    this.dir = dir;
    this.keptDir = keptDir || '';
    this.wrote = new Map(); // dashboard → the dashboard.json text Pylon last wrote
    this.problems = new Map(); // dashboard → what's wrong with its files, for pyl dashboards check
    fs.mkdirSync(dir, { recursive: true });
    // The first time (before there was a record): what's kept now is what the user kept.
    if (this.keptDir && !fs.existsSync(this.keptDir)) {
      fs.mkdirSync(this.keptDir, { recursive: true });
      for (const d of this.list()) {
        try { const m = this.meta(d.item); const rec = {}; for (const t of m.tiles) if (t.state === 'kept' && t.src) rec[t.id] = this.record(d.item, t); this.saveKept(d.item, rec); } catch (e) { /* a broken one */ }
      }
    }
  }
  keptFile(item) { return path.join(this.keptDir, encodeURIComponent(item) + '.json'); }
  kept(item) { if (!this.keptDir) return null; try { return JSON.parse(fs.readFileSync(this.keptFile(item), 'utf8')); } catch (e) { return {}; } }
  saveKept(item, rec) { if (this.keptDir) KEEP.write(this.keptFile(item), JSON.stringify(rec)); }
  code(item, t) { const f = this.script(item, t); try { return f ? fs.readFileSync(f, 'utf8') : ''; } catch (e) { return null; } }
  fingerprint(item, t, code) { return crypto.createHash('sha256').update(canon(t.src || null) + '\0' + (code === undefined ? this.code(item, t) : code)).digest('hex'); }
  record(item, t) { const code = this.code(item, t); return { fp: this.fingerprint(item, t, code), tile: Object.assign({}, t, { prev: undefined, change: undefined }), code }; }
  // May Pylon run this tile by itself? Kept by the user, and unchanged since.
  trusted(item, t) {
    if (!t || t.state !== 'kept' || !t.src) return false;
    const rec = this.kept(item);
    if (rec === null) return true; // no record kept (tests): the state says
    return !!rec[t.id] && rec[t.id].fp === this.fingerprint(item, t);
  }
  full(item) {
    const p = path.resolve(this.dir, String(item || ''));
    if (path.dirname(p) !== this.dir || path.basename(p).startsWith('.')) throw new Error(`Not a dashboard: ${item}`);
    return p;
  }
  exists(item) { try { return fs.existsSync(path.join(this.full(item), 'dashboard.json')); } catch (e) { return false; } }
  meta(item) {
    const m = JSON.parse(fs.readFileSync(path.join(this.full(item), 'dashboard.json'), 'utf8'));
    if (!Array.isArray(m.tiles)) m.tiles = [];
    if (!RANGES[m.range]) m.range = '7d';
    return m;
  }
  saveMeta(item, m) {
    const f = path.join(this.full(item), 'dashboard.json');
    const text = JSON.stringify(m, null, 2);
    this.wrote.set(item, text);
    fs.writeFileSync(f + '.tmp', text);
    fs.renameSync(f + '.tmp', f);
  }
  edit(item, fn, by, what) {
    const m = this.meta(item);
    if (fn(m) === false) return m;
    this.saveMeta(item, m);
    this.emit('change', { item, by: by || '', what: what || 'changed' });
    return m;
  }
  list() {
    let names = [];
    try { names = fs.readdirSync(this.dir, { withFileTypes: true }); } catch (e) { return []; }
    const out = [];
    for (const n of names) {
      if (!n.isDirectory() || n.name.startsWith('.') || !this.exists(n.name)) continue;
      try { out.push(this.summary(n.name)); } catch (e) { /* a broken one */ }
    }
    return out.sort((a, b) => b.at - a.at);
  }
  summary(item) {
    const m = this.meta(item);
    const count = (f) => m.tiles.filter(f).length;
    return { item, title: m.title || item, range: m.range, by: m.by || '', at: m.at || 0, tiles: m.tiles.length,
      fresh: count((t) => t.state === 'new'), making: count((t) => t.state === 'making' || (t.change && t.change.state === 'working')),
      broken: m.tiles.filter((t) => t.state === 'kept' && (this.data(item, t.id) || {}).error).length,
      peek: m.tiles.filter((t) => t.state === 'kept').slice(0, 4).map((t) => ({ title: t.title, as: t.as, data: (this.data(item, t.id) || {}).data || null })) };
  }
  resolve(name) {
    const q = String(name || '').trim();
    if (!q) return null;
    if (this.exists(q)) return q;
    const all = this.list(), low = q.toLowerCase();
    const hit = all.find((d) => d.title.toLowerCase() === low) || all.find((d) => d.item.toLowerCase() === low) || all.find((d) => d.title.toLowerCase().startsWith(low));
    return hit ? hit.item : null;
  }
  create(title, by, ctx) {
    const base = folderName(title);
    let item = base;
    for (let n = 2; fs.existsSync(path.join(this.dir, item)); n++) item = `${base} ${n}`;
    fs.mkdirSync(path.join(this.dir, item, 'tiles'), { recursive: true });
    const want = String(title || base).trim() || base;
    const taken = new Set(this.list().map((d) => d.title.toLowerCase()));
    let t = want;
    for (let n = 2; taken.has(t.toLowerCase()); n++) t = `${want} ${n}`;
    this.saveMeta(item, { title: t, range: '7d', tiles: [], by: by || 'You', task: (ctx && ctx.task) || '', at: Date.now() });
    this.saveKept(item, {});
    this.emit('change', { item, by, what: 'created' });
    return item;
  }
  rename(item, title, by) { return this.edit(item, (m) => { m.title = String(title).trim().slice(0, 80) || m.title; }, by); }
  remove(item, by) {
    const p = this.full(item);
    const trash = path.join(this.dir, '.trash');
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(p, path.join(trash, `${item} ${Date.now()}`));
    this.emit('change', { item, by, what: 'deleted' });
  }

  // A tile by its id or title.
  tileOf(item, name) {
    const m = this.meta(item), q = String(name || '').trim().toLowerCase();
    return m.tiles.find((t) => t.id === q) || m.tiles.find((t) => t.title.toLowerCase() === q) || m.tiles.find((t) => t.id === slug(q)) || null;
  }
  script(item, t) { return t && t.src && t.src.kind === 'script' ? path.join(this.full(item), 'tiles', t.src.file) : ''; }
  data(item, id) { try { return JSON.parse(fs.readFileSync(path.join(this.full(item), 'data', id + '.json'), 'utf8')); } catch (e) { return null; } }
  setData(item, id, d) {
    const dir = path.join(this.full(item), 'data');
    fs.mkdirSync(dir, { recursive: true });
    const text = JSON.stringify(d);
    if (text.length > MAX_DATA) throw new Error('That tile’s data is over 1 MB: show less of it.');
    KEEP.write(path.join(dir, id + '.json'), text);
    this.emit('change', { item, what: 'data', tile: id });
  }

  // A placeholder for a tile an agent is making (asked for from the page): shows its task.
  addMaking(item, ask, task, by) {
    let id;
    this.edit(item, (m) => {
      for (let n = Date.now(); !id || m.tiles.some((t) => t.id === id); n++) id = 'tile-' + n.toString(36);
      m.tiles.push({ id, title: String(ask).replace(/\s+/g, ' ').slice(0, 60), as: 'number', w: 2, state: 'making', ask: String(ask).slice(0, 2000), task, by: by || 'You', at: Date.now() });
    }, by, 'making');
    return id;
  }

  // Add a tile, or replace one (by id, or a tile with the same title): it's "new" until kept. A tile
  // that was kept is kept as it was, to go back to if the new one is discarded.
  // o: id, title, as, w, every, range, about, src {kind:'script', ext, code, conns} | {kind:'sheet', sheet, range, tab}
  writeTile(item, o, by, ctx) {
    if (!AS.includes(o.as)) throw new Error(`--as is one of ${AS.join(', ')}.`);
    const title = String(o.title || '').trim().slice(0, 60);
    if (!title) throw new Error('Give the tile a title.');
    let src;
    if (o.src.kind === 'script') {
      const ext = SCRIPT_EXT.includes(o.src.ext) ? o.src.ext : null;
      if (!ext) throw new Error('A tile’s script is a .js (run by Node) or .py (run by python3) file.');
      if (!o.src.code || !String(o.src.code).trim()) throw new Error('The script is empty.');
      if (Buffer.byteLength(o.src.code) > MAX_SCRIPT) throw new Error('That script is over 256 KB.');
      src = { kind: 'script', ext, conns: [...new Set((o.src.conns || []).map(String))] };
    } else if (o.src.kind === 'sheet') {
      if (!o.src.sheet) throw new Error('Name the sheet: --sheet <sheet> --range A1:D8.');
      src = { kind: 'sheet', sheet: String(o.src.sheet), range: String(o.src.range || ''), tab: String(o.src.tab || ''), unit: String(o.src.unit || '').slice(0, 12) };
    } else throw new Error('A tile reads from a script (--script) or a sheet (--sheet).');
    let tile, was;
    this.edit(item, (m) => {
      const i = m.tiles.findIndex((t) => (o.id && t.id === o.id) || (!o.id && t.title.toLowerCase() === title.toLowerCase() && t.state !== 'making'));
      const old = i >= 0 ? m.tiles[i] : null;
      was = old;
      let id = old ? old.id : slug(title) || 'tile';
      if (!old) for (let n = 2; m.tiles.some((t) => t.id === id); n++) id = `${slug(title) || 'tile'}-${n}`;
      const every = o.every !== undefined && o.every !== null ? o.every : old && old.every !== undefined ? old.every : src.kind === 'sheet' ? 300 : 900;
      tile = {
        id, title, as: o.as, w: Math.max(1, Math.min(4, Number(o.w) || (old && old.w) || (o.as === 'number' ? 1 : 2))),
        every, paused: old ? !!old.paused : false, range: RANGES[o.range] || o.range === 'follow' ? o.range : old ? old.range || 'follow' : 'follow',
        about: String(o.about || (old && old.about) || '').slice(0, 200), src, state: 'new', by: by || 'You', task: (ctx && ctx.task) || '', at: Date.now(),
      };
      if (old && old.ask) tile.ask = old.ask;
      // The kept one, to go back to (a tile changed twice before it's kept keeps the first).
      if (old && old.state === 'kept') tile.prev = Object.assign({}, old);
      else if (old && old.prev) tile.prev = old.prev;
      if (tile.prev) delete tile.prev.change;
      if (src.kind === 'script') tile.src.file = `${id}${src.ext}`;
      if (i >= 0) m.tiles[i] = tile; else m.tiles.push(tile);
      m.by = by || 'You'; m.at = Date.now();
    }, by, was ? 'changed' : 'added');
    if (src.kind === 'script') {
      const f = this.script(item, tile);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      const prevFile = tile.prev && tile.prev.src && tile.prev.src.kind === 'script' ? this.script(item, tile.prev) : '';
      if (prevFile && fs.existsSync(prevFile) && !fs.existsSync(prevFile + '.kept')) fs.copyFileSync(prevFile, prevFile + '.kept');
      // Another kind of script than before (.py for .js): the old file goes, unless it's the kept one's.
      for (const e of SCRIPT_EXT) { const other = path.join(path.dirname(f), tile.id + e); if (other !== f && fs.existsSync(other) && other !== prevFile) fs.rmSync(other, { force: true }); }
      fs.writeFileSync(f, o.src.code);
    }
    return tile;
  }
  // The user keeps a new tile: from now on Pylon runs it by itself.
  keep(item, id, by) {
    let ok = false;
    this.edit(item, (m) => {
      const t = m.tiles.find((x) => x.id === id);
      if (!t || t.state !== 'new') return false;
      t.state = 'kept'; t.keptBy = by || 'You'; t.keptAt = Date.now();
      if (t.prev && t.prev.src && t.prev.src.kind === 'script') fs.rmSync(this.script(item, t.prev) + '.kept', { force: true });
      delete t.prev; delete t.change;
      ok = true;
    }, by);
    if (ok) { const rec = this.kept(item); if (rec) { const t = this.meta(item).tiles.find((x) => x.id === id); rec[id] = this.record(item, t); this.saveKept(item, rec); } }
    return ok;
  }
  // Discard a new tile (or one still being made); a changed tile goes back to the one that was kept.
  discard(item, id, by) {
    let back = null;
    this.edit(item, (m) => {
      const i = m.tiles.findIndex((x) => x.id === id);
      if (i < 0) return false;
      const t = m.tiles[i];
      if (t.state === 'kept') return false;
      if (t.prev) {
        back = Object.assign({}, t.prev, { state: 'kept' });
        m.tiles[i] = back;
        const f = back.src && back.src.kind === 'script' ? this.script(item, back) : '';
        const rec = (this.kept(item) || {})[id];
        if (f && rec && rec.code !== null && rec.code !== undefined) { fs.writeFileSync(f, rec.code); fs.rmSync(f + '.kept', { force: true }); }
        else if (f && fs.existsSync(f + '.kept')) { fs.renameSync(f + '.kept', f); }
        if (t.src && t.src.kind === 'script' && this.script(item, t) !== f) fs.rmSync(this.script(item, t), { force: true });
      } else {
        m.tiles.splice(i, 1);
        if (t.src && t.src.kind === 'script') fs.rmSync(this.script(item, t), { force: true });
        fs.rmSync(path.join(this.full(item), 'data', t.id + '.json'), { force: true });
      }
    }, by);
    return back;
  }
  removeTile(item, id, by) {
    let gone = null;
    this.edit(item, (m) => {
      const i = m.tiles.findIndex((x) => x.id === id);
      if (i < 0) return false;
      gone = m.tiles.splice(i, 1)[0];
      if (gone.src && gone.src.kind === 'script') { const f = this.script(item, gone); fs.rmSync(f, { force: true }); fs.rmSync(f + '.kept', { force: true }); }
      fs.rmSync(path.join(this.full(item), 'data', gone.id + '.json'), { force: true });
    }, by, 'removed');
    if (gone) { const rec = this.kept(item); if (rec && rec[gone.id]) { delete rec[gone.id]; this.saveKept(item, rec); } }
    return gone;
  }
  // What the user can set on a tile themselves: title, how often, paused, time range, width, order.
  setTile(item, id, o, by) {
    return this.edit(item, (m) => {
      const t = m.tiles.find((x) => x.id === id);
      if (!t) return false;
      if (o.title !== undefined && String(o.title).trim()) t.title = String(o.title).trim().slice(0, 60);
      if (o.every !== undefined) t.every = everyOf(o.every) || t.every;
      if (o.paused !== undefined) t.paused = !!o.paused;
      if (o.range !== undefined && (o.range === 'follow' || RANGES[o.range])) t.range = o.range;
      if (o.w !== undefined) t.w = Math.max(1, Math.min(4, Number(o.w) || t.w || 1));
      // h: how many rows tall (1–4), set by dragging its corner; 0 takes it back to as tall as it needs.
      if (o.h !== undefined) { const h = Math.round(Number(o.h)); if (h >= 1 && h <= 4) t.h = h; else delete t.h; }
      if (o.change !== undefined) { if (o.change) t.change = o.change; else delete t.change; }
      if (o.to !== undefined) {
        const i = m.tiles.indexOf(t), to = Math.max(0, Math.min(m.tiles.length - 1, Number(o.to)));
        m.tiles.splice(i, 1); m.tiles.splice(to, 0, t);
      }
    }, by);
  }
}

// The files of a dashboard as an agent left them: checked, and made safe (a changed kept tile is
// New again). Returns { errors } or { tiles, fresh: [titles waiting for the user's keep] }.
Dashboards.prototype.check = function check(item) {
  const errors = [];
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(this.full(item), 'dashboard.json'), 'utf8')); } catch (e) { return this.problem(item, [`dashboard.json isn't valid JSON (${e.message.split('\n')[0]}).`]); }
  if (!m || typeof m !== 'object' || !Array.isArray(m.tiles)) return this.problem(item, ['dashboard.json is {"title": …, "range": …, "tiles": […]}.']);
  if (!String(m.title || '').trim()) errors.push('Give the dashboard a "title".');
  if (m.range !== undefined && !RANGES[m.range]) errors.push(`"range" is one of ${Object.keys(RANGES).join(', ')}.`);
  const ids = new Set(), rec = this.kept(item) || {};
  const before = (() => { try { return JSON.parse(this.wrote.get(item) || 'null'); } catch (e) { return null; } })();
  const was = new Map(((before && before.tiles) || []).map((t) => [t.id, t]));
  m.tiles.forEach((t, i) => {
    const label = `tiles[${i}]${t && t.title ? ` “${String(t.title).slice(0, 40)}”` : ''}`;
    if (!t || typeof t !== 'object') { errors.push(`tiles[${i}] is an object.`); return; }
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(t.id || '')) { errors.push(`${label}: "id" is lowercase letters, digits and -, like "orders-today".`); return; }
    if (ids.has(t.id)) { errors.push(`${label}: the id "${t.id}" is used twice.`); return; }
    ids.add(t.id);
    if (!String(t.title || '').trim()) errors.push(`${label}: give it a "title".`);
    if (!AS.includes(t.as)) errors.push(`${label}: "as" is one of ${AS.join(', ')}.`);
    if (t.w !== undefined && !(Number(t.w) >= 1 && Number(t.w) <= 4)) errors.push(`${label}: "w" (its width) is 1 to 4.`);
    if (t.h !== undefined && !(Number(t.h) >= 1 && Number(t.h) <= 4)) errors.push(`${label}: "h" (its height in rows) is 1 to 4, or leave it out.`);
    if (t.every !== undefined && t.every !== null) { try { t.every = everyOf(t.every); } catch (e) { errors.push(`${label}: ${e.message}`); } }
    if (t.range !== undefined && t.range !== 'follow' && !RANGES[t.range]) errors.push(`${label}: "range" is follow or one of ${Object.keys(RANGES).join(', ')}.`);
    if (t.state === 'making' || t.state === 'failed') return;
    const src = t.src;
    if (!src || !['script', 'sheet'].includes(src.kind)) { errors.push(`${label}: "src" is {"kind": "script", "ext": ".py", "conns": [...]} or {"kind": "sheet", "sheet": …, "range": "A1:D8"}.`); return; }
    if (src.kind === 'script') {
      if (!SCRIPT_EXT.includes(src.ext)) { errors.push(`${label}: "src.ext" is .js or .py.`); return; }
      src.file = `${t.id}${src.ext}`;
      src.conns = Array.isArray(src.conns) ? [...new Set(src.conns.map(String))] : [];
      const f = path.join(this.full(item), 'tiles', src.file);
      if (!fs.existsSync(f)) errors.push(`${label}: its script tiles/${src.file} isn't there.`);
      else if (fs.statSync(f).size > MAX_SCRIPT) errors.push(`${label}: tiles/${src.file} is over 256 KB.`);
    } else if (!String(src.sheet || '').trim()) errors.push(`${label}: "src.sheet" names the sheet.`);
    // Whatever an agent set, a tile runs by itself only as the user kept it.
    if (!['new', 'kept'].includes(t.state)) t.state = 'new';
    const r = rec[t.id];
    if (t.state === 'kept' && !(r && r.fp === this.fingerprint(item, t))) {
      t.state = 'new';
      if (r) t.prev = Object.assign({}, r.tile, { state: 'kept' });
      t.by = 'An agent';
      t.at = Date.now();
    }
    if (t.state === 'new' && !was.has(t.id) && !t.at) t.at = Date.now();
    if (!t.w) t.w = t.as === 'number' ? 1 : 2;
    if (!t.range) t.range = 'follow';
    if (t.every === undefined) t.every = src.kind === 'sheet' ? 300 : 900;
  });
  if (errors.length) return this.problem(item, errors);
  if (!RANGES[m.range]) m.range = '7d';
  m.title = String(m.title).trim().slice(0, 80);
  this.problems.delete(item);
  const text = JSON.stringify(m, null, 2);
  if (text !== this.wrote.get(item)) { this.saveMeta(item, m); this.emit('change', { item, what: 'changed' }); }
  return { tiles: m.tiles.length, fresh: m.tiles.filter((t) => t.state === 'new').map((t) => t.title) };
};
// Kept tiles an agent took out of dashboard.json: back from the record, or forgotten (the user said so).
Dashboards.prototype.goneKept = function goneKept(item) {
  const rec = this.kept(item) || {}, ids = new Set(this.meta(item).tiles.map((t) => t.id));
  return Object.keys(rec).filter((id) => !ids.has(id)).map((id) => rec[id].tile);
};
Dashboards.prototype.settleGone = function settleGone(item, back) {
  const rec = this.kept(item) || {};
  const gone = this.goneKept(item);
  if (back) {
    this.edit(item, (m) => {
      for (const t of gone) {
        m.tiles.push(Object.assign({}, t, { state: 'kept' }));
        const r = rec[t.id];
        if (t.src && t.src.kind === 'script' && r.code !== null && r.code !== undefined) { const f = this.script(item, t); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, r.code); }
      }
    }, '', 'changed');
  } else { for (const t of gone) delete rec[t.id]; this.saveKept(item, rec); }
  return gone;
};
Dashboards.prototype.problem = function problem(item, errors) { this.problems.set(item, errors); return { errors }; };
// Changes made outside Pylon (an agent's edits): checked once they settle, and shown.
Dashboards.prototype.watch = function watch() {
  if (this.watcher) return;
  const timers = new Map();
  try {
    this.watcher = KEEP.watch(this.dir, { recursive: true }, (ev, name) => {
      const parts = String(name || '').split(path.sep);
      const item = parts[0];
      if (!item || item.startsWith('.') || parts[1] === 'data' || /\.tmp$|\.kept$/.test(name)) return;
      clearTimeout(timers.get(item));
      timers.set(item, setTimeout(() => {
        timers.delete(item);
        if (!this.exists(item)) return;
        let text = '';
        try { text = fs.readFileSync(path.join(this.full(item), 'dashboard.json'), 'utf8'); } catch (e) { return; }
        if (parts[1] === 'dashboard.json' && text === this.wrote.get(item)) return;
        if (!this.wrote.has(item)) this.wrote.set(item, text);
        try { this.check(item); } catch (e) { /* reported by pyl dashboards check */ }
        this.emit('change', { item, what: 'changed' });
      }, 500));
    });
  } catch (e) { /* no watching: pyl dashboards check still works */ }
};

module.exports = { Dashboards, checkData, fromRows, everyOf, everyWords, rangeDates, RANGES, AS };
