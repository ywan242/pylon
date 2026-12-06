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
const path = require('path');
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
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const to = d, today = day(d);
  const from = range === 'today' ? today : range === '30d' ? new Date(today.getTime() - 29 * 86400000)
    : range === 'month' ? new Date(d.getFullYear(), d.getMonth(), 1) : range === 'year' ? new Date(d.getFullYear(), 0, 1)
      : new Date(today.getTime() - 6 * 86400000);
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

class Dashboards extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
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
    fs.writeFileSync(f + '.tmp', JSON.stringify(m, null, 2));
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
    fs.writeFileSync(path.join(dir, id + '.json'), text);
    this.emit('change', { item, what: 'data', tile: id });
  }

  // A placeholder for a tile an agent is making (asked for from the page): shows its task.
  addMaking(item, ask, task, by) {
    let id;
    this.edit(item, (m) => {
      id = 'tile-' + Date.now().toString(36);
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
        if (f && fs.existsSync(f + '.kept')) { fs.renameSync(f + '.kept', f); }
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
  setRange(item, range, by) { if (!RANGES[range]) throw new Error('Not a time range.'); return this.edit(item, (m) => { m.range = range; }, by); }
}

module.exports = { Dashboards, checkData, fromRows, everyOf, everyWords, rangeDates, RANGES, AS };
