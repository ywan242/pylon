'use strict';
// The daily usage report: what Pylon counts about itself, on this Mac, and sends once a day, for the day before. Numbers,
// and words of a fixed list (usage-words.js): never a name, an address, a path, a command, or an error's own words. What
// comes in here may hold all of those (an error, a command); what's kept is only what the list has, so usage.json holds
// nothing else either. The report shown to the user (today) is made by what makes the one that goes.
//
// usage.json: { v, on, told, first: when Pylon was first used, used: [days], setup, last: { a conversation → its AI's own
// total so far, by model }, sent: [days that went], days: { "2026-12-29": { n, off, … } } }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fileURLToPath } = require('url');
const W = require('./usage-words');
const KEEP = require('./keep');
const TROUBLE = require('./trouble');

const KEPT = 7; // days a report is tried
const SAME = 20; // of one and the same fault a day, so a loud one leaves room for the others
const LASTS = 400; // conversations whose total is kept
const HOUR = 3600000;

/* ---------- Words ---------- */
// pyl's first word → [area, kind of step]. One that isn't here is an app of the user's own, whose name stays here.
const CMD = {};
for (const [words, area, kind] of [
  ['web', 'web', 'web'], ['browse', 'browse', 'browse'], ['api', 'api', 'api'], ['ssh', 'ssh', 'ssh'], ['run run-start run-end call call-start limit', 'scripts', 'scripts'],
  ['list ls memo connect setup access add remove rm about', 'connections', 'connections'], ['vault', 'vault', 'connections'], ['email', 'email', 'email'], ['file files', 'files', 'files'], ['note notes', 'notes', 'notes'], ['sheet sheets', 'sheets', 'sheets'],
  ['design designs', 'designs', 'designs'], ['dashboard dashboards', 'dashboards', 'dashboards'], ['video videos', 'videos', 'videos'], ['cal calendar', 'calendar', 'calendar'], ['card cards', 'cards', 'apps'], ['app apps', 'apps', 'apps'],
  ['image images', 'images', 'images'], ['sound sounds', 'sounds', 'sounds'], ['agent agents task tasks', 'agents', 'agents'], ['crew', 'crew', 'crew'], ['ask', 'asking', 'asking'], ['show', 'files', 'showing'],
  ['hook hooks watch trigger triggers on', 'hooks', 'hooks'], ['project projects product products version versions changes', 'projects', 'projects'], ['workspace workspaces', 'workspaces', 'pylon'], ['devices remote', 'devices', 'pylon'],
  ['tools', 'install', 'pylon'], ['pylon ping screen look skill skills help check-edits', 'pylon', 'pylon'],
]) for (const w of words.split(' ')) CMD[w] = [area, kind];
const NAMED = new Set(['web', 'api', 'ssh', 'memo', 'access', 'setup', 'about']); // the word after these is a connection's name
const ALSO = { ls: 'list', rm: 'remove', cal: 'other', get: 'call', post: 'call', put: 'call', patch: 'call', delete: 'delete' };
const stepOf = (w) => W.pick(W.STEPS, has(ALSO, w) ? ALSO[w] : w);
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

function ofCommand(argv) {
  const [verb, one, two] = (argv || []).map((x) => String(x));
  if (!has(CMD, verb)) return { area: 'apps', kind: 'apps', step: 'run' };
  const [area, kind] = CMD[verb];
  const step = verb === 'api' ? 'call' : verb === 'ssh' ? 'run' : verb === 'web' ? stepOf(two) : NAMED.has(verb) || area === 'scripts' || ['ask', 'show', 'browse', 'list', 'ls', 'connect', 'add', 'remove', 'rm'].includes(verb) ? stepOf(verb === 'run-start' || verb === 'run-end' ? 'run' : verb === 'call-start' ? 'call' : verb) : stepOf(one);
  return { area, kind, step };
}
// An agent's tool → the kind of step.
const TOOLS = { Read: 'reading', NotebookRead: 'reading', Edit: 'editing', MultiEdit: 'editing', Write: 'editing', NotebookEdit: 'editing', Grep: 'searching', Glob: 'searching', LS: 'searching', Task: 'helpers', Agent: 'helpers', WebFetch: 'browse', WebSearch: 'browse', Bash: 'commands', shell: 'commands' };
const PYL = /(?:^|[\s;&|('"/])pyl\s+([a-z][a-z-]*)/;
function kindOf(it) {
  const cmd = it.command || (it.name === 'Bash' && it.input && it.input.command) || '';
  const m = cmd && PYL.exec(String(cmd));
  if (m) return has(CMD, m[1]) ? CMD[m[1]][1] : 'apps';
  return has(TOOLS, it.name) ? TOOLS[it.name] : 'other';
}

// Why, by the error's own code, then by its words: they're read here and go no further.
const BY_CODE = { ENOENT: 'no-file', EACCES: 'no-permission', EPERM: 'no-permission', ENOSPC: 'disk-full', EDQUOT: 'disk-full', EBUSY: 'busy', EAGAIN: 'busy', EMFILE: 'busy', EEXIST: 'file-exists', ETIMEDOUT: 'timeout', ENOTFOUND: 'no-address', EAI_AGAIN: 'offline', ENETUNREACH: 'offline', ENETDOWN: 'offline',
  ECONNREFUSED: 'no-answer', EHOSTUNREACH: 'no-answer', ECONNRESET: 'dropped', EPIPE: 'dropped', UND_ERR_SOCKET: 'dropped', UND_ERR_CONNECT_TIMEOUT: 'timeout', UND_ERR_HEADERS_TIMEOUT: 'timeout', UND_ERR_BODY_TIMEOUT: 'timeout' };
const BY_WORDS = [
  [/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/, 'offline'], [/ERR_NAME_NOT_RESOLVED/, 'no-address'], [/ERR_CERT|ERR_SSL|self[- ]signed|certificate/i, 'certificate'], [/ERR_(CONNECTION_)?TIMED_OUT/, 'timeout'], [/ERR_CONNECTION_REFUSED|ERR_ADDRESS_UNREACHABLE/, 'no-answer'], [/ERR_CONNECTION_|ERR_EMPTY_RESPONSE|socket hang up/, 'dropped'],
  [/sandbox|operation not permitted/i, 'blocked'], [/page crashed|crashed/i, 'page-crash'], [/hasn.t loaded|doesn.t load|didn.t load/i, 'page-stuck'], [/timed? ?out|took too long|too long to|no answer (after|in)|didn.t answer/i, 'timeout'],
  [/prompt is too long|context (window|length)|too many tokens/i, 'too-long'], [/not on the page|nothing on the page|no longer on|isn.t on the page/i, 'not-on-page'], [/unknown model|model\b.*\b(not (found|available|supported)|does not exist|isn.t (there|available))/i, 'model'],
  [/not found|no such|there.s no |isn.t there|doesn.t exist|does not exist|^No [\w ]+ (called|named|with|[“"])/i, 'not-found'], [/called off|cancell?ed|was closed/i, 'cancelled'], [/isn.t (set up|ready|open|connected|signed in)|not (ready|signed in)|sign in first|first:/i, 'not-ready'], [/refused|denied|forbidden|not allowed/i, 'refused'],
  [/in JSON|unexpected (token|end)|isn.t valid JSON/i, 'bad-data'],
];
function http(n) { n = Number(n); return n < 400 || n > 599 ? '' : has(W.CODES, 'http-' + n) ? 'http-' + n : n < 500 ? 'http-4xx' : 'http-5xx'; }
function why(text, err) {
  for (let e = err, i = 0; e && i < 3; e = e.cause, i++) if (has(BY_CODE, e.code)) return BY_CODE[e.code];
  const s = String(text || (err && err.message) || '').slice(0, 2000), h = /\b(?:HTTP|status|error)[ :]{1,2}([45]\d\d)\b/i.exec(s);
  if (h) return http(h[1]);
  if (err && err.name && !['Error', 'SyntaxError', 'AbortError', 'TimeoutError'].includes(err.name)) return 'error'; // (its words are about the code)
  if (err && err.name === 'AbortError') return 'cancelled';
  for (const [r, code] of BY_WORDS) if (r.test(s)) return code;
  return err ? 'error' : 'failed';
}
const typeOf = (e) => W.pick(W.TYPES, String((e && e.name) || 'Error'));

/* ---------- Places in Pylon's own code ---------- */
let ROOT = path.join(__dirname, '..');
let own = null; // the files there really are: "tabs.js" (src), "ui/pages/task.js"; and by name alone, for a page's address
function files() {
  if (own) return own;
  own = { all: new Set(), ui: new Map() };
  const look = (dir, as, deep) => {
    let l = []; try { l = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch (e) { /* none */ }
    for (const x of l) {
      if (x.isDirectory()) { if (deep) look(`${dir}/${x.name}`, `${as}${x.name}/`, deep - 1); } else if (W.AT.test(`${as}${x.name}:1`)) { own.all.add(as + x.name); if (as) own.ui.set(x.name, as + x.name); }
    }
  };
  look('src', '', 0); look('ui', 'ui/', 2);
  return own;
}
// A script's address or path, as one of those; '' for anything else (an app of the user's, a website, node's own).
function ours(at) {
  at = String(at || '').split(/[?#]/)[0];
  if (/^browser:\/\//.test(at)) return files().ui.get(at.slice(at.lastIndexOf('/') + 1)) || '';
  try { if (at.startsWith('file:')) at = fileURLToPath(at); } catch (e) { return ''; }
  const r = path.relative(ROOT, at).split(path.sep).join('/'), f = r.startsWith('src/') ? r.slice(4) : r.startsWith('ui/') ? r : '';
  return files().all.has(f) ? f : '';
}
const FRAME = /^\s*at (?:.*? \()?((?:file:\/\/|browser:\/\/|\/)[^\n]*?):(\d+):\d+\)?$/;
// The first place in a stack that is Pylon's (not: skip, which only passes errors on).
function placeOf(stack, skip) {
  for (const l of String(stack || '').split('\n').slice(0, 60)) {
    const m = FRAME.exec(l), f = m && ours(m[1]);
    if (f && f !== 'usage.js' && !(skip && skip.test(l))) return `${f}:${m[2]}`;
  }
  return '';
}
// The part of Pylon a file belongs to (a piece of main.js as its subject: agents-main.js as agents).
const AREA_BY = [
  ['agents', /^(runner|claude|codex|antigravity|agents|agent-pointer|holder|handover|starts|turns|jobs|find|did|ran|lean|trouble|ai-out|assistant|steps|task|saying|sentmove|stepfile|team|instructions|taskview|ai|run|attach|messages)$/], ['crew', /^(crew|review|crowd)$/], ['signin', /^(accounts|signin|cli-check|saveforms|passkeys)$/], ['install', /^(setup|tools|on-server|git|cli)$/],
  ['web', /^(tabs|page-lib|page-preload|popup-preload|operate|words|words-out|signed-out|signing|signed-as|site.*|chrome.*|says-who|old-page|out-of-sight|ended|readout|away|typed.*|browse)$/], ['connections', /^(connection.*|settingup|catalog|access|services|key-.*|memo|aws-sign)$/], ['vault', /^vault/], ['ssh', /^(ssh-.*|term|terminal)$/],
  ['email', /^(email|place|mail)$/], ['files', /^(files?|app-files|serve-file|thumbs|shelf|disks|pdf.*)$/], ['notes', /^notes?$/], ['sheets', /^(sheet.*|theirs-sheet)$/], ['designs', /^design/], ['dashboards', /^(dash.*)$/], ['videos', /^video/], ['calendar', /^calendar$/], ['cards', /^(cards?|paykey)$/], ['apps', /^(app-.*|apps.*|maker|products|made)$/],
  ['sounds', /^sound/], ['images', /^images?$/], ['voice', /^(voice.*|hear)$/], ['phone', /^(phone.*|push)$/], ['devices', /^(devices|there|remote|link)$/], ['sharing', /^(share.*|guest.*|visit|theirs|comments?.*)$/], ['hooks', /^(hooks|watch.*)$/], ['projects', /^projects?$/], ['workspaces', /^workspaces$/], ['memory', /^memory$/],
  ['asking', /^(asks|needs.*|note|notice|notify)$/], ['updates', /^(updater|improve|boot|leftovers)$/], ['window', /^(screens?|gpu|dock|lights|app|index|unseen|bubble|style|window|layout|state)$/],
];
function areaOf(at) { const n = at.replace(/:\d+$/, '').replace(/^.*\//, '').replace(/\.\w+$/, '').replace(/-main$/, ''); return (AREA_BY.find(([, r]) => r.test(n)) || ['pylon'])[0]; }

/* ---------- The middle one of many numbers ---------- */
// Kept as how many there were of each size (steps of about 5%), so a day takes no more room for being busy.
const put = (m, x) => { const i = Math.round(Math.log(Math.max(0, x) + 1) / Math.log(1.05)); m[i] = (m[i] || 0) + 1; };
function middle(m) {
  const l = Object.entries(m || {}).map(([i, n]) => [Number(i), n]).sort((a, b) => a[0] - b[0]), all = l.reduce((s, x) => s + x[1], 0);
  let n = 0;
  for (const [i, k] of l) { n += k; if (n * 2 >= all) return Math.round(1.05 ** i - 1); }
  return 0;
}

/* ---------- Counting ---------- */
let D = null, o = null, timer = null, sendT = null, sending = false;
const now = () => (o && o.now ? o.now() : Date.now());
const dayOf = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const before = (day, n) => { const [y, m, d] = day.split('-').map(Number); return dayOf(new Date(y, m - 1, d - n, 12).getTime()); };
const at = new Map(); // a conversation → what it's at: { model, after: [{ kind, call, cmd }], open: tool call → { kind, at }, spent }
const of = (id) => { let x = at.get(id); if (!x) { x = { model: '', after: [], open: new Map(), spent: 0 }; at.set(id, x); if (at.size > 500) at.delete(at.keys().next().value); } return x; };
const did = (id, kind, call, cmd) => { const x = of(id); x.after.push({ kind, call, cmd }); if (x.after.length > 20) x.after.shift(); };

// (A day that went and is there again, the clock being set back over midnight, doesn't go twice.)
function today_() {
  const day = dayOf(now());
  if (!D.days[day]) {
    D.days[day] = { n: crypto.randomInt(1, W.MOST.n), off: !D.on || D.sent.includes(day), jobs: { done: 0, stopped: 0, failed: 0 }, signins: { ok: 0, failed: 0, left: 0 }, wrong: [], more: 0, tools: {}, tokens: {}, perJob: {}, starting: {}, short: { n: 0, tokens: {} } };
    for (const d of Object.keys(D.days)) if (d < before(day, KEPT)) delete D.days[d];
    D.used = D.used.filter((d) => d > before(day, KEPT * 2)); D.sent = D.sent.filter((d) => d > before(day, KEPT * 2));
  }
  return D.days[day];
}
// Every call from outside goes through here: counting never gets in the way of what it counts.
const safe = (fn) => (...a) => { if (!D) return undefined; try { return fn(...a); } catch (e) { return undefined; } finally { later(); } };
function later() { if (!timer) { timer = setTimeout(save, 15000); if (timer.unref) timer.unref(); } }
function save() { clearTimeout(timer); timer = null; if (D && o.file) try { KEEP.writeJson(o.file, D, { mode: 0o600 }); } catch (e) { /* a full disk: the next one */ } }

// Something went wrong. w: { area, step, code, model, ms, after, at, type }: whatever isn't on the list goes as "other", or not at all.
function add(w) {
  const d = today_(), x = { area: W.pick(W.AREAS, w.area), step: W.pick(W.STEPS, w.step), code: W.pick(W.CODES, w.code) };
  if (w.model) x.model = W.modelOf(w.model);
  if (Number.isFinite(w.ms) && w.ms >= 0) x.ms = Math.round(w.ms);
  if (w.after && w.after.length) x.after = w.after.slice(-W.MOST.after);
  if (w.at && W.AT.test(w.at)) x.at = w.at;
  if (w.type) x.type = W.pick(W.TYPES, w.type);
  const same = d.wrong.filter((y) => ['area', 'step', 'code', 'at', 'type'].every((k) => y[k] === x[k])).length;
  if (same >= SAME || d.wrong.length >= W.MOST.wrong) d.more++; else d.wrong.push(x);
}
// The kinds of the steps before a fault. argv: the command that failed: the steps before its own, as several may be at work at once.
function beforeIt(id, argv, kind) {
  const x = id && at.get(id), l = x ? x.after : [];
  if (!argv) return l.slice(-W.MOST.after).map((s) => s.kind);
  const mine = l.map((s, i) => [s, i]).filter(([s]) => s.kind === kind && x.open.has(s.call)), words = argv.slice(0, 3).map(String);
  const i = (mine.find(([s]) => words.every((w) => s.cmd.includes(w))) || mine[0] || [null, l.length])[1];
  return l.slice(Math.max(0, i - W.MOST.after), i).map((s) => s.kind);
}

// What Pylon printed as an error (console.error's words): where from, and why. by: the stack of that call.
const PASSES_ON = /console\.error|errorOf|\blog \(/;
function printed(args, by) {
  const err = args.find((a) => a instanceof Error || (a && typeof a === 'object' && typeof a.stack === 'string')), words = args.filter((a) => typeof a === 'string').join(' ');
  if (/^Pylon's own page|^Page crashed|^Unhandled:/.test(words)) return; // counted where it happens
  const place = (err && placeOf(err.stack)) || placeOf(by, PASSES_ON);
  if (!err && /^voice/.test(place)) return; // (voice says all it does this way)
  add({ area: place ? areaOf(place) : 'pylon', step: 'other', code: why(words, err), at: place, type: err ? typeOf(err) : '' });
}
// An error nothing caught, or one a page's request ended in.
function threw(err, more) {
  const e = err && typeof err === 'object' ? err : { message: String(err) }, place = placeOf(e.stack);
  add(Object.assign({ area: place ? areaOf(place) : 'pylon', step: 'other', code: why('', e), at: place, type: typeOf(e) }, more));
}
// An error in one of Pylon's own pages: its script, line and words ("Uncaught TypeError: …").
function inPage(src, line, text) {
  const f = ours(src), t = (/\b([A-Z][A-Za-z]*(?:Error|Exception))\b/.exec(String(text || '').slice(0, 200)) || [])[1];
  if (!f) return;
  add({ area: areaOf(f), step: 'draw', code: t ? 'error' : why(text), at: `${f}:${line}`, type: t || '' });
}
const crashed = (area, code) => add({ area, step: 'other', code });

// A pyl command that ended: r.code, 0 when it did what it was asked. err: what it threw. ms: not when it waited for the user.
const THEIRS = new Set([0, 2, 6, 75, 77, 130]); // done, the user's no or silence, Pylon restarting, a rule's no, stopped
function command(id, argv, r, err, ms) {
  if (!r || typeof r.code !== 'number' || THEIRS.has(r.code)) return;
  const c = ofCommand(argv);
  if (c.area === 'ssh' && !err) return; // the server's own command failed, not the way there
  if (r.code === 64 && c.area === 'apps' && !has(CMD, String((argv || [])[0]))) Object.assign(c, { area: 'other', step: 'other' }); // no such command
  if (argv[0] === 'run-end') return; // the agent's own script failed: that's in its step
  const place = err && placeOf(err.stack), said = why(String(r.out || '').slice(0, 600), err), code = r.code === 64 && !['not-found', 'not-on-page', 'not-ready'].includes(said) ? 'misuse' : said;
  add({ area: c.area, step: c.step, code: code === 'error' && err.name === 'Error' ? 'failed' : code, model: id && at.has(id) ? at.get(id).model : '', ms, after: beforeIt(id, argv, c.kind), at: place, type: err ? typeOf(err) : '' });
}

/* ---------- Agents ---------- */
const key = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16); // a conversation's, in last
// A turn begins; model: by its settings (its program's own word for it, when it says one, counts more).
function begins(id, model) { const x = of(id); x.model = model ? W.modelOf(model) : ''; x.spent = 0; x.open.clear(); did(id, 'message'); }
// What its runner says it did (runner.js).
function item(id, it) {
  const x = of(id);
  if (it.kind === 'session') { if (it.model) x.model = W.modelOf(it.model); if (it.id && it.from === 'new' && !D.last[key(it.id)]) D.last[key(it.id)] = {}; return; } // (new: all it says it took is since now, over a restart too)
  if (it.kind === 'tool') { const kind = kindOf(it); x.open.set(it.id, { kind, at: it.at || now() }); did(id, kind, it.id, String(it.command || (it.input && it.input.command) || '').slice(0, 2000)); return; }
  if (it.kind === 'text') { if (!it.parent) did(id, 'answer'); return; }
  if (it.kind === 'compact') { const s = today_().short; s.n++; if (it.tokens) put(s.tokens, it.tokens); did(id, 'shortened'); return; }
  if (it.kind === 'tokens') tokens(x, it);
}
// A step of it ended. failed left out: counted before Pylon restarted.
function stepped(id, call, failed, ms) {
  const x = of(id), s = x.open.get(call);
  if (!s) return;
  x.open.delete(call);
  if (failed === undefined) return;
  const t = today_().tools, k = t[s.kind] || (t[s.kind] = { n: 0, failed: 0, ms: {} });
  k.n++; if (failed) k.failed++;
  put(k.ms, Number.isFinite(ms) ? ms : now() - s.at);
}
// Claude Code, Codex and Antigravity all tell a conversation's whole total, over restarts too: what's new is what's more
// than last time ('' in last: of a program that doesn't say which model, though the conversation may have had several). it: { session, from: the conversation it went on with ('new': none; not known: undefined), total: by
// model ('' : the one it runs on) { new, again, out }, turn: the same for this turn alone, if told, first: what its first call carried }
function tokens(x, it) {
  const d = today_();
  if (it.first) put(d.starting, it.first);
  if (!it.total) return;
  if (it.model && !x.model) x.model = W.modelOf(it.model);
  const sum = {};
  for (const [m, v] of Object.entries(it.total)) {
    const k = m ? W.modelOf(m) : '', s = sum[k] || (sum[k] = { new: 0, again: 0, out: 0 });
    for (const f of ['new', 'again', 'out']) s[f] += Math.max(0, Math.round(Number(v[f]) || 0));
    if (Number.isSafeInteger(v.writes) && v.writes >= 0 && v.writes <= v.new) s.writes = (s.writes ?? 0) + v.writes;
    else s.writes = NaN; // A merged model needs a complete breakdown.
  }
  for (const v of Object.values(sum)) if (!Number.isFinite(v.writes)) delete v.writes;
  const all = (t) => Object.values(t).reduce((n, v) => n + v.new + v.again + v.out, 0);
  let was = D.last[key(it.session)] || (it.from && it.from !== 'new' && D.last[key(it.from)]) || (it.from === 'new' ? {} : null);
  if (was && all(was) > all(sum)) was = {}; // it began to count anew
  delete D.last[key(it.session)];
  D.last[key(it.session)] = sum;
  for (const k of Object.keys(D.last).slice(0, -LASTS)) delete D.last[k];
  const more = was ? Object.fromEntries(Object.entries(sum).map(([m, v]) => { const w = was[m] || { new: 0, again: 0, out: 0 }; return [m, { new: Math.max(0, v.new - w.new), again: Math.max(0, v.again - w.again), out: Math.max(0, v.out - w.out) }]; }))
    : it.turn ? { '': it.turn } : {};
  for (const [m, v] of Object.entries(more)) {
    if (!(v.new + v.again + v.out)) continue;
    const k = m || x.model || 'other', t = d.tokens[k] || (d.tokens[k] = { new: 0, again: 0, out: 0 });
    // Local diagnostics only. Old baselines lack a split, so leave that input unclassified.
    const prior = was && was[m];
    const writes = was ? sum[m].writes - (prior ? prior.writes : 0) : v.writes;
    if (Number.isSafeInteger(writes) && writes >= 0 && writes <= v.new) {
      const splits = d.inputSplit ||= {};
      const part = splits[k] ||= { fresh: 0, writes: 0 };
      part.fresh += v.new - writes;
      part.writes += writes;
    }
    for (const f of ['new', 'again', 'out']) { t[f] += v[f]; x.spent += v[f]; }
  }
}
// A turn is over. how: 'done' | 'stopped' | 'failed' | 'waits' (for its AI: it goes on, so it's no job yet). text: what it
// says went wrong; kind: the AI's trouble, when that's what it was.
function ended(id, how, text, ms, kind) {
  const x = of(id), d = today_();
  if (has(d.jobs, how)) { d.jobs[how]++; if (x.spent) put(d.perJob, x.spent); }
  if (how === 'done') got('job');
  if (how === 'failed' || how === 'waits') add({ area: 'agents', step: 'turn', code: kind || (TROUBLE.classify(text) || {}).kind || why(text), model: x.model, ms, after: beforeIt(id) });
  x.spent = 0; x.open.clear();
}
// how: 'ok' | 'failed' | 'left' (the user closed it, or it was called off). area: signin (an AI's account), web, ssh.
function signedIn(area, how, code, ms) {
  const s = today_().signins;
  if (has(s, how)) s[how]++;
  if (how === 'ok' && area === 'signin') got('ai');
  if (how === 'failed') add({ area, step: 'sign-in', code: code || 'failed', ms });
}
function got(what) { if (W.has(W.SETUP, what) && !D.setup.includes(what)) D.setup.push(what); }
// The user is at it today.
function used() { const day = dayOf(now()); if (!D.first) D.first = now(); if (!D.used.includes(day)) D.used.push(day); today_(); }

/* ---------- The report ---------- */
const AGE = [[7, 'week'], [31, 'month'], [92, '3 months'], [366, 'year']];
function report(day) {
  const d = D.days[day], old = D.first ? (Date.parse(day) - Date.parse(dayOf(D.first))) / 86400000 : 0;
  const r = { v: 1, day, n: d.n, pylon: o.version, macos: o.macos, chip: o.chip, age: (AGE.find(([n]) => old < n) || [0, 'older'])[1], used: D.used.filter((x) => x <= day && x > before(day, 7)).length, setup: Object.keys(W.SETUP).filter((k) => D.setup.includes(k)),
    jobs: { ...d.jobs }, signins: { ...d.signins }, wrong: d.wrong.map((w) => ({ ...w })), more: d.more, tools: Object.fromEntries(Object.entries(d.tools).map(([k, t]) => [k, { n: t.n, failed: t.failed, ms: middle(t.ms) }])), tokens: Object.fromEntries(Object.entries(d.tokens).map(([k, t]) => [k, { ...t }])) };
  if (Object.keys(d.perJob).length) r.perJob = middle(d.perJob);
  if (Object.keys(d.starting).length) r.starting = middle(d.starting);
  if (d.short.n) r.compacting = { n: d.short.n, tokens: middle(d.short.tokens) };
  while (r.wrong.length && Buffer.byteLength(JSON.stringify(r)) > W.MOST.bytes - 1024) { r.wrong.pop(); r.more++; }
  return r;
}
// The days before today are sent, one after the other; not reached, they're tried again within the hour, for a week. Silent.
async function send() {
  if (!D || sending || !o.url() || !D.on || !D.told) return;
  sending = true;
  try {
    today_();
    const day = dayOf(now());
    for (const d of Object.keys(D.days).sort()) {
      if (d >= day || D.days[d].off || (D.days[d].next || 0) > now()) continue;
      const r = report(d), bad = W.check(r);
      if (bad) { D.days[d].next = now() + 24 * HOUR; if (o.log) o.log(`not sent: ${bad} isn't on the list`); continue; } // (never: but nothing goes that isn't; said by its place alone)
      let code = 0;
      try { code = (await o.post(o.url(), JSON.stringify(r))) || 0; } catch (e) { /* not reached */ }
      if (code === 204) { delete D.days[d]; D.sent.push(d); }
      else if (!code) break; // (no way there: the others neither)
      else if (code >= 400 && code < 500 && code !== 429) D.days[d].next = now() + 24 * HOUR; // it won't take it: another day's Pylon may say it right
      else break;
      if (!D.on) break; // (turned off meanwhile)
    }
  } finally { sending = false; save(); }
}
function look(first) {
  clearTimeout(sendT);
  sendT = setTimeout(() => { send().catch(() => {}).then(() => look()); }, first ? (3 + Math.random() * 12) * 60000 : HOUR * (0.8 + Math.random() * 0.4));
  if (sendT.unref) sendT.unref();
}

// x: { file, root, version, macos, chip, url(): '' sends nothing, post(url, body) → its status, log(words), now: for tests }
function start(x) {
  o = Object.assign({}, x, { chip: W.CHIP.test(x.chip) ? x.chip : 'other' });
  if (x.root && x.root !== ROOT) { ROOT = x.root; own = null; }
  const was = KEEP.readJson(x.file, null, (v) => v && typeof v === 'object' && v.v === 1 && v.days && typeof v.days === 'object');
  D = { v: 1, on: true, told: false, first: 0, used: [], setup: [], last: {}, sent: [], days: {} };
  for (const [k, v] of Object.entries(was || {})) if (!has(D, k) || (v !== null && typeof v === typeof D[k] && Array.isArray(v) === Array.isArray(D[k]))) D[k] = v;
  for (const [d, v] of Object.entries(D.days)) if (!v || !v.jobs || !v.short) delete D.days[d];
  if (was ? typeof was.on !== 'boolean' : fs.existsSync(x.file)) D.on = false; // there, but can't be read: it may have been turned off
  today_();
  look(true);
}
// What was there before Pylon counted: since when it's used, and what was done in it.
const known = safe(({ first, setup }) => { if (Number.isFinite(first) && first > 0 && (!D.first || first < D.first)) D.first = first; for (const k of setup || []) got(k); });

/* ---------- For the window ---------- */
// The report as it stands now: just what would go.
const today = () => { if (!D) return null; today_(); return report(dayOf(now())); };
// Whether today's goes at all: not when it was off at any time today.
const goes = () => { if (!D) return false; today_(); return D.on && !D.days[dayOf(now())].off; };
const state = () => ({ on: !!(D && D.on), told: !!(D && D.told) });
// Off: it goes on counting here, and a day that was off at any time is never sent.
function set(on) { if (!D) return state(); today_(); D.on = !!on; if (!D.on) for (const d of Object.values(D.days)) d.off = true; save(); return state(); }
// The user has seen what's sent: from today on it goes.
function tell() { if (!D || D.told) return state(); const day = dayOf(now()); for (const d of Object.keys(D.days)) if (d < day) delete D.days[d]; D.told = true; today_(); save(); return state(); }

const inputSplit = () => D ? structuredClone(today_().inputSplit || {}) : {};
module.exports = { inputSplit, start, known, today, goes, state, set, tell, send, save, printed: safe(printed), threw: safe(threw), inPage: safe(inPage), crashed: safe(crashed), wrong: safe(add), command: safe(command), begins: safe(begins), item: safe(item), stepped: safe(stepped), ended: safe(ended), signedIn: safe(signedIn), got: safe(got), used: safe(used), why, kindOf, ofCommand };
