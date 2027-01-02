'use strict';
// Runs a dashboard tile: its script (Node or python3) with read-only access to the connections it
// names, through Pylon (pylon.tileRun), or the cells of a sheet. What it prints is checked against how
// the tile shows (dashboards.checkData) and kept as the tile's data, with when and how it went.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const BELT = require('./seatbelt');
const ORDER = require('./memory-order');
const KEEP = require('./keep');
const { own } = require('./python-own');
const { checkData, fromRows, rangeDates } = require('./dashboards');

const RUN_MS = 60000;
const MAX_OUT = 2 * 1024 * 1024;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// python3 that runs without asking to install anything: Homebrew's, or Apple's once its command
// line tools are there (/usr/bin/python3 alone only offers to install them). On a server, Ubuntu's.
function python() {
  if (process.platform === 'linux') return ['/usr/bin/python3', '/usr/local/bin/python3'].find((p) => fs.existsSync(p)) || '';
  for (const p of ['/opt/homebrew/bin/python3', '/usr/local/bin/python3']) if (fs.existsSync(p)) return p;
  if (fs.existsSync('/Library/Developer/CommandLineTools/usr/bin/python3') || fs.existsSync('/Applications/Xcode.app/Contents/Developer/usr/bin/python3')) return '/usr/bin/python3';
  return '';
}

// The JSON a script printed: all of it, or its last line that is an object.
function parseOut(out) {
  const t = String(out || '').trim();
  if (!t) throw new Error('The script printed nothing. It prints one JSON object (pyl dashboards help).');
  try { return JSON.parse(t); } catch (e) { /* try its last line */ }
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].startsWith('{')) { try { return JSON.parse(lines[i]); } catch (e) { break; } }
  throw new Error(`What it printed isn't JSON: ${t.slice(-300)}`);
}

// What went wrong, from what a script wrote to stderr: its error's own line (Node writes it near the
// top, before the stack; Python at the end, after the traceback), not the stack.
function errorOf(err) {
  const lines = String(err || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!lines.length) return '';
  const msg = lines.filter((l) => !/^\s+at /.test(l) && /^\s*([\w.]*(Error|Exception)|Error)\b[^:]*:/.test(l));
  if (msg.length) return msg[msg.length - 1].trim().slice(0, 800);
  return lines.filter((l) => !/^\s+at /.test(l) && !/^Node\.js v/.test(l)).slice(-6).join('\n').slice(-800);
}

function makeRunner(o) {
  // box(ws, ctx, tile): what the script can't reach, as the sandbox of the agents' own commands (workspaces-main.js scriptBox).
  // o: tileRun (pylon's), sheetsFor(store) → the Sheets store of the dashboard's workspace, base (folder for sheet paths)
  async function runScript(store, item, tile, range, run, ws) {
    const f = store.script(item, tile);
    if (!fs.existsSync(f)) throw new Error('Its script is missing.');
    const py = tile.src.ext === '.py';
    const bin = py ? python() : process.execPath;
    if (!bin) throw new Error(`python3 isn’t on this ${process.platform === 'linux' ? 'server' : 'Mac'}: write the tile in JavaScript (.js) instead.`);
    const { from, to } = rangeDates(range);
    const r = o.tileRun(tile.src.conns || [], `${tile.title} (a tile on ${store.meta(item).title})`, run.who, run.ctx, run.quiet, ws);
    const env = Object.assign({ PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin', HOME: require('os').homedir(), LANG: 'en_US.UTF-8', TZ: process.env.TZ || '',
      PYL_RANGE: range, PYL_FROM: ymd(from), PYL_TO: ymd(to), PYL_FROM_MS: String(from.getTime()), PYL_TO_MS: String(to.getTime()) }, r.env);
    if (!py) env.ELECTRON_RUN_AS_NODE = '1';
    if (!env.TZ) delete env.TZ;
    try {
      const out = await new Promise((res) => execFile(...ORDER.command(BELT.wrap(bin, py ? own(f) : [f], o.box(ws, run.ctx, tile))), { cwd: path.dirname(f), env, timeout: RUN_MS, maxBuffer: MAX_OUT, killSignal: 'SIGKILL' },
        (e, stdout, stderr) => res({ e, stdout: String(stdout || ''), stderr: String(stderr || '') })));
      const used = r.end() || {};
      if (out.e) {
        const why = out.e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'It printed over 2 MB. Print only the tile’s JSON.' : out.e.killed ? `It ran over ${RUN_MS / 1000} s and was stopped.` : errorOf(out.stderr) || out.e.message;
        throw Object.assign(new Error(why), { denied: used.denied });
      }
      const data = parseOut(out.stdout);
      if (data && typeof data.error === 'string' && Object.keys(data).length === 1) throw new Error(data.error.slice(0, 400));
      return { data, calls: used.calls || 0, denied: used.denied || '' };
    } finally { r.end(); }
  }
  async function runSheet(tile, ws, run) {
    const S = require('./sheets');
    const sheets = o.sheetsFor(ws);
    if (!sheets) throw new Error('Sheets isn’t added.');
    const p = sheets.resolve(tile.src.sheet, o.base());
    if (!p) throw new Error(`No sheet “${tile.src.sheet}”.`);
    if (o.box(ws, run.ctx, tile).closed.some((d) => KEEP.within(KEEP.real(p), d))) throw new Error(`${tile.src.sheet} is in a folder that's closed to it.`);
    const book = await sheets.get(p);
    let g = tile.src.range ? S.parseRange(tile.src.range) : null;
    if (tile.src.range && !g) throw new Error(`“${tile.src.range}” isn’t a range.`);
    const sh = book.sheetOr((g && g.sheet) || tile.src.tab || undefined);
    if (!g) { const ex = book.extent(sh); g = { r1: 0, c1: 0, r2: Math.max(0, ex.r2), c2: Math.max(0, ex.c2) }; }
    g.sheet = sh.name;
    return { file: p, data: JSON.parse(S.readRange(book, g, { json: true, max: 401 })) };
  }
  // Runs a tile and keeps what came of it. run: who, ctx, quiet. Returns the data kept.
  async function refresh(store, item, tile, run, ws) {
    const m = store.meta(item);
    const range = tile.range && tile.range !== 'follow' ? tile.range : m.range;
    const prev = store.data(item, tile.id) || {};
    const started = Date.now();
    let out;
    try {
      if (tile.src.kind === 'sheet') {
        const r = await runSheet(tile, ws, run || {});
        out = { at: Date.now(), okAt: Date.now(), ms: Date.now() - started, range, file: r.file, data: fromRows(tile.as, r.data, tile.src.unit) };
      } else {
        const r = await runScript(store, item, tile, range, run || {}, ws);
        out = { at: Date.now(), okAt: Date.now(), ms: Date.now() - started, range, data: checkData(tile.as, r.data), calls: r.calls };
      }
    } catch (e) {
      // The last good data stays, marked with why this run failed.
      out = { at: Date.now(), okAt: prev.okAt || 0, ms: Date.now() - started, range, ...(prev.file ? { file: prev.file } : {}), data: prev.data || null, error: String(e.message || e).slice(0, 900), denied: e.denied || '' };
    }
    if (store.exists(item) && store.meta(item).tiles.some((t) => t.id === tile.id)) store.setData(item, tile.id, out);
    return out;
  }
  return { refresh };
}

module.exports = { makeRunner, parseOut, errorOf, python };
