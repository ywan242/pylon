'use strict';
// Apps made for Pylon (docs/APPS.md): each one a folder in ~/Pylon/<workspace>/Apps/<cmd>/ with an
// app.json that says what it is, what it uses and what it can do. Pylon reads that file and gives
// the app its pyl commands, its page (app://<cmd>/), its items and its events; the app owns only
// its page and its functions.
//   app.json        what it is (docs/APPS.md)
//   page/           what it shows: index.html and its own files (none: a tool, pyl <cmd> only)
//   functions.js    what it does: one export per function in app.json
//   data/           its own files, for its functions (ctx.data)
//   assets/         big files its page loads
//   .pylon/         what Pylon keeps for it: items.json (its items), local.json (which connection
//                   fills each role, on this Mac)
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const { EventEmitter } = require('events');
const AD = require('./app-data');

const CMD_RE = /^[a-z][a-z0-9-]{1,23}$/;
const ARG_TYPES = ['text', 'number', 'boolean', 'date', 'list', 'json', 'file'];
const DOES = ['read', 'change', 'danger'];
const KINDS = ['web', 'api', 'ssh'];
const NEEDS = ['wasm', 'workers', 'webgpu', 'net', 'audio', 'pointer-lock', 'fullscreen', 'gamepad', 'keys', 'commands', 'web', 'ai', 'image'];
// pyl's own words: an app can't take one as its command.
const RESERVED = new Set(['help', 'list', 'ls', 'memo', 'about', 'add', 'remove', 'rm', 'web', 'api', 'ssh', 'run', 'run-start', 'run-end', 'call', 'call-start', 'ask',
  'browse', 'vault', 'triggers', 'trigger', 'on', 'hooks', 'hook', 'watch', 'tasks', 'limit', 'ping', 'apps', 'app', 'notes', 'files', 'sheet', 'sheets', 'calendar', 'cal', 'designs', 'design',
  'dashboards', 'dashboard', 'videos', 'video', 'guide', 'crew', 'projects', 'project', 'versions', 'version']);
const MAX_ITEMS = 20 * 1024 * 1024;
// The version of what Pylon gives apps (app.json, ctx, the page's pylon object). A shared app made
// with a newer one asks for a newer Pylon.
const APPS_API = 1;

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, f); };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Checks an app.json. Returns { app, problems }: app is what Pylon uses (with defaults filled in);
// problems are what's wrong, each one line an agent can act on.
function check(raw, dir) {
  const p = [];
  if (!isObj(raw)) return { app: null, problems: ['app.json isn’t a JSON object.'] };
  const cmd = String(raw.cmd || '');
  if (!CMD_RE.test(cmd)) p.push('"cmd" is its pyl name: a short lowercase word (a–z, 0–9, -), 2 to 24 letters.');
  else if (RESERVED.has(cmd)) p.push(`"cmd": “${cmd}” is one of pyl’s own words. Pick another.`);
  if (dir && cmd && path.basename(dir) !== cmd) p.push(`"cmd" is “${cmd}” but its folder is “${path.basename(dir)}”: they must match.`);
  const name = String(raw.name || '').trim();
  if (!name) p.push('"name" is missing: its name, as people see it.');
  const about = String(raw.about || '').trim();
  if (!about) p.push('"about" is missing: one line on what it’s for.');

  const uses = {};
  if (raw.uses !== undefined && !isObj(raw.uses)) p.push('"uses" is an object: { "<role>": { "kind": "api", "like": "api.example.com", "access": "read" } }.');
  for (const [role, u] of Object.entries(isObj(raw.uses) ? raw.uses : {})) {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(role)) { p.push(`uses: “${role}” isn’t a role name (lowercase, a word).`); continue; }
    if (!isObj(u)) { p.push(`uses.${role} is an object with "kind", "like" and "access".`); continue; }
    if (!KINDS.includes(u.kind)) p.push(`uses.${role}.kind is ${KINDS.join(', ')}.`);
    if (!['read', 'write'].includes(u.access || 'read')) p.push(`uses.${role}.access is read or write.`);
    uses[role] = { kind: u.kind, like: String(u.like || '').toLowerCase(), access: u.access || 'read' };
  }

  const functions = {};
  if ((!isObj(raw.functions) || !Object.keys(raw.functions).length) && dir && !fs.existsSync(path.join(dir, 'page', 'index.html'))) p.push('"functions" lists what it can do: { "<name>": { "about": "…", "args": { "<arg>": "text" }, "does": "read" } }.');
  for (const [fn, f] of Object.entries(isObj(raw.functions) ? raw.functions : {})) {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(fn)) { p.push(`functions: “${fn}” isn’t a function name (lowercase, a word, - allowed).`); continue; }
    if (fn === 'help') { p.push('functions: “help” is pyl’s; name it something else.'); continue; }
    if (!isObj(f)) { p.push(`functions.${fn} is an object with "about", "args" and "does".`); continue; }
    if (!String(f.about || '').trim()) p.push(`functions.${fn}.about is missing: what it does, in a few words.`);
    if (!DOES.includes(f.does)) p.push(`functions.${fn}.does is ${DOES.join(', ')}.`);
    const args = {};
    if (f.args !== undefined && !isObj(f.args)) p.push(`functions.${fn}.args is an object: { "<arg>": "text" }.`);
    for (const [a, t] of Object.entries(isObj(f.args) ? f.args : {})) {
      const m = /^([a-z]+)(\?)?$/.exec(String(t));
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(a)) p.push(`functions.${fn}.args: “${a}” isn’t an argument name (lowercase, a word).`);
      else if (!m || !ARG_TYPES.includes(m[1])) p.push(`functions.${fn}.args.${a} is one of ${ARG_TYPES.join(', ')}; ? after it makes it optional ("date?").`);
      else args[a] = { type: m[1], optional: !!m[2] };
    }
    functions[fn] = { about: String(f.about || '').trim(), args, does: DOES.includes(f.does) ? f.does : 'danger' };
  }

  const events = {};
  for (const [ev, about] of Object.entries(isObj(raw.events) ? raw.events : {})) {
    if (!/^[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*$/.test(ev)) p.push(`events: “${ev}” is <thing>.<what>, like update.added.`);
    else events[ev] = String(about || '');
  }
  const schedule = {};
  for (const [fn, when] of Object.entries(isObj(raw.schedule) ? raw.schedule : {})) {
    if (!functions[fn]) p.push(`schedule: “${fn}” isn’t one of its functions.`);
    else if (Object.values(functions[fn].args).some((a) => !a.optional)) p.push(`schedule: ${fn} runs on its own, so its arguments must all be optional.`);
    else schedule[fn] = String(when || '');
  }
  const needs = Array.isArray(raw.needs) ? raw.needs.map(String) : [];
  for (const n of needs) if (!NEEDS.includes(n)) p.push(`needs: “${n}” isn’t one Pylon knows (${NEEDS.join(', ')}).`);
  const share = isObj(raw.share) && String(raw.share.label || '').trim() ? { label: String(raw.share.label).trim() } : null;
  const data = AD.declOf(raw.data, dir);
  p.push(...data.problems);

  // No page/index.html: a tool, used only through pyl <cmd> (it has no place in the sidebar). No
  // functions: a page alone (a web page, a site, a game), and functions.js isn't needed.
  const page = !dir || fs.existsSync(path.join(dir, 'page', 'index.html'));
  if (dir) {
    const fns = Object.keys(functions || {}).length;
    if (fns && !fs.existsSync(path.join(dir, 'functions.js'))) p.push('functions.js is missing: what it does, one export per function.');
  }
  // "skill": when an agent should reach for it, a line in every task's list of skills; its guide
  // function, when it has one, is what the agent is given the first time it uses it in a task.
  const skill = String(raw.skill || '').trim().slice(0, 240);
  return { app: { cmd, name: name || cmd, about, uses, functions, events, schedule, share, data: data.decl, needs: needs.filter((n) => NEEDS.includes(n)), dir, page, skill }, problems: p };
}

// The exports functions.js has, read from its text: exports.<name> = … or module.exports = { … }.
function exportsOf(src) {
  const out = new Set();
  for (const m of String(src).matchAll(/exports\.([A-Za-z_$][\w$]*)\s*=/g)) out.add(m[1]);
  for (const m of String(src).matchAll(/exports\[\s*['"]([^'"]+)['"]\s*\]\s*=/g)) out.add(m[1]);
  return out;
}

class Apps extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir; // <workspace>/Apps
    this.watchers = new Map();
    this.timers = new Map();
    this.ours = new Map(); // a data/ file → when its functions last wrote it (so outside edits stand out)
    this.cache = new Map(); // cmd → { at, app, problems }
  }
  folder(cmd) { return path.join(this.dir, cmd); }
  cmds() {
    let names = [];
    try { names = fs.readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory() && CMD_RE.test(d.name)).map((d) => d.name); } catch (e) { return []; }
    return names.filter((n) => fs.existsSync(path.join(this.dir, n, 'app.json'))).sort();
  }
  // Its app.json, checked (cached until it changes).
  read(cmd) {
    const dir = this.folder(cmd), f = path.join(dir, 'app.json');
    let st;
    try { st = fs.statSync(f); } catch (e) { return null; }
    const key = `${st.mtimeMs}:${st.size}:${fs.existsSync(path.join(dir, 'page', 'index.html'))}`;
    const c = this.cache.get(cmd);
    if (c && c.key === key) return c;
    let raw;
    let r;
    try { raw = JSON.parse(fs.readFileSync(f, 'utf8')); r = check(raw, dir); } catch (e) { r = { app: null, problems: [`app.json isn’t valid JSON: ${e.message}`] }; }
    r.key = key;
    this.cache.set(cmd, r);
    return r;
  }
  // Every app here: the ones that work, and the ones with problems (so the list can say what's wrong).
  list() {
    return this.cmds().map((cmd) => {
      const r = this.read(cmd);
      const a = (r && r.app) || {};
      return { cmd, name: a.name || cmd, about: a.about || '', ok: !!(r && r.app && !r.problems.length), problems: r ? r.problems : ['No app.json.'], page: a.page !== false, skill: a.skill || '', guide: !!(a.functions && a.functions.guide) };
    });
  }
  // An app that works, or an error saying what's wrong with it.
  get(cmd) {
    const r = this.read(cmd);
    if (!r) throw new Error(`No app “${cmd}”. pyl apps lists them.`);
    if (!r.app || r.problems.length) throw new Error(`The app “${cmd}” has problems:\n- ${r.problems.join('\n- ')}`);
    return r.app;
  }
  exists(cmd) { return CMD_RE.test(String(cmd || '')) && fs.existsSync(path.join(this.folder(cmd), 'app.json')); }
  // pyl apps check: app.json, and that functions.js has each function.
  problems(cmd) {
    const r = this.read(cmd);
    if (!r) return [`No app “${cmd}”.`];
    const p = [...r.problems];
    if (r.app) {
      let src = '';
      try { src = fs.readFileSync(path.join(this.folder(cmd), 'functions.js'), 'utf8'); } catch (e) { /* said above */ }
      const ex = exportsOf(src);
      if (src) for (const fn of Object.keys(r.app.functions)) if (!ex.has(fn)) p.push(`functions.js has no export for “${fn}” (exports.${fn} = async (args, ctx) => …).`);
      p.push(...this.dataProblems(cmd));
    }
    return p;
  }

  // Its items, kept by Pylon: id → named values. What's shared, when it's shared.
  itemsFile(cmd) { return path.join(this.folder(cmd), '.pylon', 'items.json'); }
  items(cmd) { return readJson(this.itemsFile(cmd), {}); }
  setItem(cmd, id, values, by) {
    id = String(id || '').slice(0, 200);
    if (!id) throw new Error('An item needs an id.');
    if (!isObj(values)) throw new Error('An item’s values are an object of named values.');
    const all = this.items(cmd);
    const was = all[id] || {};
    all[id] = Object.assign({}, was, values);
    for (const [k, v] of Object.entries(values)) if (v === null || v === undefined) delete all[id][k];
    if (JSON.stringify(all).length > MAX_ITEMS) throw new Error('Its items are over 20 MB: keep big things in data/ or assets/.');
    writeJson(this.itemsFile(cmd), all);
    this.emit('item', { cmd, id, item: all[id], by });
    return all[id];
  }
  removeItem(cmd, id, by) {
    const all = this.items(cmd);
    if (!(id in all)) return false;
    delete all[id];
    writeJson(this.itemsFile(cmd), all);
    this.emit('item', { cmd, id, item: null, by });
    return true;
  }
  // Which task worked on which of its files (its functions called from the task, or the task's
  // agent editing data/ directly), so what the person asks on its page goes to that task.
  // .pylon/work.json: { "<path in data/>": { task, at } }, "" for the app as a whole.
  worked(cmd, rels, task) {
    if (!task || !this.exists(cmd)) return;
    const f = path.join(this.folder(cmd), '.pylon', 'work.json');
    const w = readJson(f, {});
    const at = Date.now();
    for (const r of [''].concat(rels || [])) w[String(r).replace(/^data\//, '')] = { task: String(task), at };
    const keep = Object.entries(w).sort((a, b) => b[1].at - a[1].at).slice(0, 400);
    writeJson(f, Object.fromEntries(keep));
  }
  // When it was last worked on, or else its app.json was written.
  lastAt(cmd) {
    const w = readJson(path.join(this.folder(cmd), '.pylon', 'work.json'), {})[''];
    if (w && w.at) return w.at;
    try { return fs.statSync(path.join(this.folder(cmd), 'app.json')).mtimeMs; } catch (e) { return 0; }
  }
  // The task that last worked on these files (paths or folders in data/), or on the app when none
  // are named; alive(task) says whether that task is still there.
  workerOf(cmd, files, alive) {
    const w = readJson(path.join(this.folder(cmd), '.pylon', 'work.json'), {});
    const want = (files || []).map((x) => String(x).replace(/^\/+|^data\//g, '').replace(/\/+$/, '')).filter(Boolean);
    const hits = Object.entries(w).filter(([rel, v]) => v && v.task && (alive ? alive(v.task) : true) && (!want.length ||
      (rel && want.some((x) => rel === x || rel.startsWith(x + '/') || x.startsWith(rel + '/')))));
    hits.sort((a, b) => b[1].at - a[1].at);
    return hits.length ? hits[0][1].task : '';
  }

  // Which of the user's connections fills each role, on this Mac.
  local(cmd) { return readJson(path.join(this.folder(cmd), '.pylon', 'local.json'), {}); }
  setLocal(cmd, v) { writeJson(path.join(this.folder(cmd), '.pylon', 'local.json'), v); }

  // Its data/ files (paths inside data/), and what's wrong with them as app.json's "data" says.
  dataFiles(cmd) {
    const base = path.join(this.folder(cmd), 'data'), out = [];
    const walk = (d, rel, depth) => { let n = []; try { n = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } for (const x of n) { if (x.name.startsWith('.') || /\.tmp$/.test(x.name)) continue; const r = rel ? rel + '/' + x.name : x.name; if (x.isDirectory()) { if (depth < 6) walk(path.join(d, x.name), r, depth + 1); } else if (out.length < 2000) out.push(r); } };
    walk(base, '', 0);
    return out;
  }
  dataProblems(cmd, rels) {
    const r = this.read(cmd);
    if (!r || !r.app) return [];
    return AD.checkFiles(r.app.data, path.join(this.folder(cmd), 'data'), rels || this.dataFiles(cmd));
  }

  // A file under data/ or assets/, or '' if the path leaves it.
  inside(cmd, sub, rel) {
    const base = path.join(this.folder(cmd), sub);
    const p = path.resolve(base, String(rel || '').replace(/^\/+/, ''));
    return p === base || !p.startsWith(base + path.sep) ? '' : p;
  }

  // Watches each app's folder: a change to its files says so (open pages reload, its functions
  // load again). Writes Pylon makes itself (.pylon/) don't count.
  watch() {
    const seen = new Set(this.cmds());
    for (const cmd of seen) if (!this.watchers.has(cmd)) {
      try {
        const w = KEEP.watch(this.folder(cmd), { recursive: true }, (ev, f) => {
          // Its data changed by something other than its functions (an agent editing it directly):
          // its open pages show it again.
          if (f && /^data([\\/]|$)/.test(String(f))) {
            const p = path.join(this.folder(cmd), String(f));
            if (Date.now() - (this.ours.get(p) || 0) < 2000) return;
            const rel = path.relative(path.join(this.folder(cmd), 'data'), p).split(path.sep).join('/');
            if (/\.tmp$/.test(rel)) return;
            const k = cmd + ':data';
            (this.dataSeen = this.dataSeen || new Map()).set(k, (this.dataSeen.get(k) || new Set()).add(rel));
            clearTimeout(this.timers.get(k));
            this.timers.set(k, setTimeout(() => { const files = [...(this.dataSeen.get(k) || [])]; this.dataSeen.delete(k); this.emit('data', { cmd, file: files[0] || '', files }); }, 400));
            return;
          }
          if (f && String(f).startsWith('.pylon')) return;
          // Every file of a burst counts (a copy of the whole app touches page/ and others).
          (this.filesSeen = this.filesSeen || new Map()).set(cmd, (this.filesSeen.get(cmd) || new Set()).add(String(f || '')));
          clearTimeout(this.timers.get(cmd));
          this.timers.set(cmd, setTimeout(() => {
            const files = [...(this.filesSeen.get(cmd) || [])]; this.filesSeen.delete(cmd);
            this.cache.delete(cmd);
            this.emit('files', { cmd, file: files.find((x) => /^(page[\\/]|app\.json)/.test(x)) || files[0] || '', files });
          }, 250));
        });
        this.watchers.set(cmd, w);
      } catch (e) { /* gone */ }
    }
    for (const [cmd, w] of this.watchers) if (!seen.has(cmd)) { w.close(); this.watchers.delete(cmd); }
  }
  close() { for (const w of this.watchers.values()) w.close(); this.watchers.clear(); }

  // A new app from the template: app.json, page/index.html and functions.js that work as they are.
  create(cmd, name, about) {
    cmd = String(cmd || '').toLowerCase();
    if (!CMD_RE.test(cmd) || RESERVED.has(cmd)) throw new Error(`“${cmd}” can’t be an app’s command: a short lowercase word that isn’t one of pyl’s own.`);
    if (this.exists(cmd)) throw new Error(`There’s an app “${cmd}” already.`);
    const dir = this.folder(cmd);
    const T = path.join(__dirname, '..', 'templates', 'app');
    fs.mkdirSync(dir, { recursive: true });
    copyDir(T, dir, { '{{cmd}}': cmd, '{{name}}': name || cmd, '{{about}}': about || 'Notes for a day' });
    this.cache.delete(cmd);
    this.watch();
    return dir;
  }
}

function copyDir(from, to, subs) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, subs);
    else {
      let t = fs.readFileSync(a, 'utf8');
      const esc = /\.json$/.test(e.name) ? (v) => JSON.stringify(v).slice(1, -1) : /\.html$/.test(e.name) ? (v) => v.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) : (v) => v;
      for (const [k, v] of Object.entries(subs)) t = t.split(k).join(esc(String(v).replace(/\s+/g, ' ').trim()));
      fs.writeFileSync(b, t);
    }
  }
}

// Arguments from pyl's words (--date 2026-12-05 --text "…" --tag a --tag b --png @shot.png) or a
// page's object, checked against the function's args. Files: { name, bytes } for a path (pyl) or
// bytes as they came (a page's Blob or ArrayBuffer, sent as a Uint8Array).
function argsOf(fn, input, readFile) {
  const out = {};
  const spec = fn.args;
  const given = {};
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i++) {
      const w = String(input[i]);
      const m = /^--([a-z][a-z0-9-]*)(?:=(.*))?$/.exec(w);
      if (!m) {
        // The first required text argument can go without its name (pyl studio show holiday-tree),
        // as most commands take the thing they act on.
        const first = Object.keys(spec).find((k) => !spec[k].optional && spec[k].type === 'text');
        if (first && given[first] === undefined && !input.slice(0, i).some((x) => x === '--' + first || String(x).startsWith('--' + first + '='))) { given[first] = w; continue; }
        throw new Error(`“${w}” isn’t an argument: they’re --<name> <value>.`);
      }
      const k = m[1];
      if (!spec[k]) throw new Error(`It takes no --${k}.${Object.keys(spec).length ? ` It takes ${Object.keys(spec).map((x) => '--' + x).join(', ')}.` : ' It takes no arguments.'}`);
      let v = m[2];
      if (v === undefined) {
        if (spec[k].type === 'boolean' && (i + 1 >= input.length || /^--/.test(input[i + 1]))) v = 'true';
        else { if (i + 1 >= input.length) throw new Error(`--${k} needs a value.`); v = input[++i]; }
      }
      if (spec[k].type === 'list') (given[k] = given[k] || []).push(v);
      else given[k] = v;
    }
  } else Object.assign(given, isObj(input) ? input : {});
  for (const [k, a] of Object.entries(spec)) {
    let v = given[k];
    if (v === undefined || v === null || v === '') { if (!a.optional) throw new Error(`--${k} is needed (${a.type}).`); continue; }
    switch (a.type) {
      case 'number': { const n = typeof v === 'number' ? v : Number(v); if (!isFinite(n)) throw new Error(`--${k} is a number.`); v = n; break; }
      case 'boolean': v = v === true || v === 'true' || v === '1' || v === 'yes' ? true : v === false || v === 'false' || v === '0' || v === 'no' ? false : (() => { throw new Error(`--${k} is true or false.`); })(); break;
      case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new Error(`--${k} is a date: YYYY-MM-DD.`); v = String(v); break;
      case 'list': v = (Array.isArray(v) ? v : [v]).map(String); break;
      case 'json': if (typeof v === 'string') { const s = v.startsWith('@') && readFile ? readFile(v.slice(1)).toString('utf8') : v; try { v = JSON.parse(s); } catch (e) { throw new Error(`--${k} isn’t JSON: ${e.message}`); } } break;
      case 'file':
        if (typeof v === 'string') { if (!readFile) throw new Error(`--${k} is a file.`); const p = v.replace(/^@/, ''); v = { name: path.basename(p), bytes: readFile(p) }; }
        else if (v instanceof Uint8Array || Buffer.isBuffer(v)) v = { name: k, bytes: Buffer.from(v) };
        else if (isObj(v) && (v.bytes instanceof Uint8Array)) v = { name: String(v.name || k), bytes: Buffer.from(v.bytes) };
        else throw new Error(`--${k} is a file.`);
        if (v.bytes.length > 50 * 1024 * 1024) throw new Error(`--${k} is over 50 MB: big files go in assets/.`);
        break;
      default: v = String(v);
    }
    out[k] = v;
  }
  for (const k of Object.keys(given)) if (!spec[k]) throw new Error(`It takes no “${k}”.`);
  return out;
}

// pyl <cmd> help, made from app.json, in the shape of pyl notes help: the thing it acts on first,
// without its name (as argsOf takes it), then the rest, each naming its value. brief: without its
// files (for pyl help all; pyl <cmd> help has them).
function usageOf(app, fn) {
  const f = app.functions[fn];
  const first = Object.keys(f.args).find((k) => !f.args[k].optional && f.args[k].type === 'text');
  const val = (k, a) => (a.type === 'boolean' ? '' : ` <${a.type === 'file' ? 'file' : a.type === 'number' ? 'n' : k}${a.type === 'list' ? ',…' : ''}>`);
  const parts = Object.entries(f.args).map(([k, a]) => {
    const v = k === first ? `<${k}>` : `--${k}${val(k, a)}`;
    return a.optional ? `[${v}]` : v;
  });
  if (first) parts.sort((x, y) => (x === `<${first}>` ? -1 : y === `<${first}>` ? 1 : 0));
  return `pyl ${app.cmd} ${fn} ${parts.join(' ')}`.trimEnd();
}
const riskTag = (f) => (f.does !== 'read' && f.does !== 'change' ? ' (asks the user first)' : '');
function helpOf(app, only, brief) {
  if (only) { const f = app.functions[only]; return `${usageOf(app, only)}\n  ${f.about}${riskTag(f)}`; }
  const lines = Object.entries(app.functions).map(([fn, f]) => {
    const l = '  ' + usageOf(app, fn);
    return l.length < 44 ? l.padEnd(45) + f.about + riskTag(f) : `${l}\n${' '.repeat(45)}${f.about}${riskTag(f)}`;
  });
  const ev = Object.entries(app.events);
  const sch = Object.entries(app.schedule);
  return `pyl ${app.cmd} — ${app.name}: ${app.about}\n\n${lines.join('\n')}` +
    (ev.length ? `\n\nEvents (pyl hooks add "${app.cmd} <event>" "…"):\n${ev.map(([e, a]) => `  ${e.padEnd(28)}${a}`).join('\n')}` : '') +
    (sch.length ? `\n\nOn its own:\n${sch.map(([fn, w]) => `  ${fn.padEnd(28)}${w}`).join('\n')}` : '') +
    (app.data && app.data.length ? (brief ? `\n\nIts files: pyl ${app.cmd} help.` : `\n\nIts files (edit them directly with any tool: pyl apps files ${app.cmd}):\n${app.data.map((d) => `  data/${d.pattern.padEnd(26)}${d.about}`).join('\n')}`) : '') +
    (Object.keys(app.uses).length ? `\n\nUses: ${Object.entries(app.uses).map(([r, u]) => `${r} (${u.kind}${u.like ? ' like ' + u.like : ''}, ${u.access})`).join(', ')}` : '');
}

module.exports = { Apps, check, argsOf, helpOf, exportsOf, CMD_RE, RESERVED, NEEDS, APPS_API };
