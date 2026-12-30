'use strict';
// Never take a word out: older Pylons go on sending it. A new one goes on the server before the Pylon that sends it.
// Every word a daily usage report can have in it (src/usage.js makes it, the server keeps it), and check(), which both
// use: the report goes out, and is taken in, only when there's nothing else in it. No Electron, no files, nothing
// required: the server has this very file.
//
// A report:
//   v 1 · day "2026-12-29" (on that Mac) · n: a number made anew every day; (day, n) sent twice counts once
//   pylon "0.1.29" · macos "27.2" · chip "Apple M4 Pro", "Intel" or "other" · age, one of AGES · used: days used of the last 7
//   setup: which of SETUP were ever done · jobs { done, stopped, failed } (a job: an agent's turn) · signins { ok, failed, left }
//   wrong: what went wrong, 200 at most · more: how many there were beyond those
//     { area, step, code } always; and where it's known: model, ms (how long it had taken), after (the kinds of the up
//     to three steps before it, the last one last), at ("tabs.js:412", "ui/pages/task.js:88"), type ("TypeError")
//   tools: by kind { n, failed, ms } (ms: the middle one)
//   tokens: by model { new, again, out } (again: read once more from the model's cache)
//   perJob: tokens a job took, all together, the middle one · starting: what a new conversation's first call carried, the
//   middle one · compacting { n, tokens }: how often a conversation was shortened, and how long it was then, the middle one
// What isn't known is left out: perJob, starting and compacting too. What's on no list goes as "other".
const list = (s) => s.trim().split(/\s+/);

const AGES = ['week', 'month', '3 months', 'year', 'older']; // since its first day: up to 7 days, 31, 92, 366, more
const SETUP = { ai: 'An AI account is connected', message: 'A first message was sent', job: 'A first job was done', connection: 'A first connection was added' };

// The part of Pylon it went wrong in.
const AREAS = {
  agents: 'Agents: a turn, a message, going on after a restart', crew: 'Crew members', signin: 'The AI accounts', install: 'Tools Pylon installs',
  web: 'Websites', browse: 'Public web pages', api: 'APIs', ssh: 'Servers', scripts: 'Scripts (pyl run)', connections: 'Connections: adding, setting up, access', vault: 'The vault',
  email: 'Email', files: 'Files', notes: 'Notes', sheets: 'Sheets', designs: 'Designs', dashboards: 'Dashboards', videos: 'Videos', calendar: 'Calendar', cards: 'Cards', apps: 'Apps made by or for the user',
  images: 'Pictures', sounds: 'Sounds', voice: 'Voice', phone: 'The phone', devices: 'Other Macs', sharing: 'Sharing and guests', hooks: 'Hooks and watches', projects: 'Projects and their code',
  workspaces: 'Workspaces', memory: 'Agents’ memory', asking: 'Questions and approvals', updates: 'Pylon’s own updates', window: 'Pylon’s window and pages', pylon: 'The rest of Pylon', other: 'Other',
};

// What it was at. The words of pyl's own commands, and what Pylon does by itself.
const STEPS = list(`
  start turn tool resume queue shorten load draw save sign-in sign-up install update restart undo sync quit
  open read text find click type select key scroll screenshot wait requests request fetch guide download do dialog pay save-secret new-password manual back reload tabs
  list show new add write edit append set insert delete clear fill sort format tab calc info remove rename move restore archive
  run check test logs export import search look shot board changes done reply comments tile words files
  call memo limit access connect setup share use make say message send ask answer cancel confirm publish build status help
  other`);

// Why.
const CODES = {
  // the AI's own (src/trouble.js)
  signedout: 'Its AI isn’t signed in', missing: 'Its AI’s program isn’t there', limit: 'Its plan’s limit is reached', offline: 'No internet, or the service is down', crash: 'It stopped without an answer',
  model: 'The model isn’t there or can’t be used', 'too-long': 'The conversation or the message is too long',
  // Pylon's own
  error: 'An error in Pylon’s code (at, type)', failed: 'It said it failed; no more is known', misuse: 'The command was used wrongly', 'not-ready': 'Something had to come first', 'not-found': 'What it named isn’t there',
  'not-on-page': 'Not on the page (any more)', 'page-crash': 'A page crashed', 'page-stuck': 'A page didn’t load or answer', 'gpu-crash': 'The graphics process crashed', 'helper-crash': 'Another process of Pylon’s crashed',
  refused: 'The site or service said no', cancelled: 'Given up on the way', blocked: 'macOS or a sandbox didn’t allow it',
  // the network
  timeout: 'It took too long', 'no-address': 'The address has no server (DNS)', 'no-answer': 'The server didn’t answer', dropped: 'The connection broke off', certificate: 'Its certificate isn’t right',
  'http-400': '', 'http-401': '', 'http-403': '', 'http-404': '', 'http-409': '', 'http-422': '', 'http-429': '', 'http-4xx': '', 'http-500': '', 'http-502': '', 'http-503': '', 'http-504': '', 'http-5xx': '',
  // the disk
  'no-file': 'No such file', 'no-permission': 'Not allowed to read or write it', 'disk-full': 'The disk is full', busy: 'In use by something else', 'file-exists': 'It’s there already', 'bad-data': 'What was read makes no sense (JSON)',
  other: 'Other',
};

// The kinds of an agent's steps: in tools, and in a fault's after (which also has the last three).
const KINDS = {
  reading: 'Reading files', editing: 'Writing files', searching: 'Searching files', commands: 'Commands', helpers: 'Subagents',
  web: 'Websites', browse: 'Public web pages', api: 'APIs', ssh: 'Servers', scripts: 'Scripts (pyl run)', connections: 'Connections', email: 'Email',
  files: 'Files', notes: 'Notes', sheets: 'Sheets', designs: 'Designs', dashboards: 'Dashboards', videos: 'Videos', calendar: 'Calendar', apps: 'Apps', images: 'Pictures', sounds: 'Sounds',
  agents: 'Other agents', crew: 'Crew', asking: 'Asking the user', showing: 'Showing files', hooks: 'Hooks', projects: 'Projects', pylon: 'Pylon itself', other: 'Other',
};
const MOMENTS = { message: 'A message to the agent', answer: 'The agent’s words', shortened: 'The conversation was shortened' };

// JavaScript's own names for errors.
const TYPES = list('Error TypeError RangeError ReferenceError SyntaxError URIError EvalError AggregateError AssertionError AbortError TimeoutError NotFoundError NotAllowedError InvalidStateError DataCloneError QuotaExceededError NetworkError SecurityError other');

// A model by its maker's own name: the family is one of these words, the rest is a version. Anything else is "other".
const MODEL = [
  /^claude-(fable|opus|sonnet|haiku)-\d{1,2}(-\d{1,2})?$/,
  /^gpt-\d{1,2}(\.\d{1,2})?(-(astra|sol|luna|terra|codex|pro|max|mini|nano|spark)){0,3}$/,
  /^gemini-\d{1,2}(\.\d{1,2})?-(neon|hydrogen|carbon|ultra|pro|flash|flash-lite)$/,
];
// Its name without what only says how it's used: a date, an effort, a longer memory.
function modelOf(name) {
  const m = String(name || '').toLowerCase().trim().replace(/\[\w+\]$/, '').replace(/-(latest|\d{8}|\d{4}-\d{2}-\d{2})$/, '').replace(/^((?:gemini|claude)-.*)-(minimal|low|medium|high|xhigh|max)$/, '$1');
  return MODEL.some((r) => r.test(m)) ? m : 'other';
}

const has = (words, w) => typeof w === 'string' && (Array.isArray(words) ? words.includes(w) : Object.prototype.hasOwnProperty.call(words, w));
const pick = (words, w) => (has(words, w) ? w : 'other');

// A place in Pylon's own code. (That the file really is Pylon's, usage.js sees to.)
const AT = /^(ui\/([a-z][a-z0-9]{0,20}\/){0,2})?[a-z][a-z0-9-]{0,40}\.(js|html):[1-9]\d{0,5}$/;
const CHIP = /^(Intel|other|Apple M\d{1,2}( (Pro|Max|Ultra))?)$/;
const VERSION = /^\d{1,3}(\.\d{1,4}){1,2}$/;
const MOST = { wrong: 200, after: 3, bytes: 64 * 1024, models: 60, n: 2 ** 31 };

// '' when a report has only what's above in it, else the first thing that doesn't belong, by its place ("wrong[3].step"):
// never by its value.
function check(r) {
  const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const num = (x, max = 1e13) => Number.isSafeInteger(x) && x >= 0 && x <= max;
  const day = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x);
  // Each of its fields, by a test: those in must have to be there; none that isn't named.
  const fields = (x, at, tests, must) => {
    if (!obj(x)) return at || 'report';
    for (const k of Object.keys(x)) if (!has(tests, k)) return `${at ? at + ': ' : ''}a field of no list`;
    for (const k of Object.keys(tests)) {
      const here = (at ? at + '.' : '') + k;
      if (x[k] === undefined) { if (must.includes(k)) return here; continue; }
      const bad = tests[k](x[k], here);
      if (bad !== true && bad !== '') return typeof bad === 'string' ? bad : here;
    }
    return '';
  };
  const counts = (...names) => (x, at) => fields(x, at, Object.fromEntries(names.map((k) => [k, (v) => num(v)])), names);
  const byName = (ok, each, most) => (x, at) => {
    if (!obj(x) || Object.keys(x).length > most) return at;
    for (const [k, v] of Object.entries(x)) { if (!ok(k)) return `${at}: a name of no list`; const bad = each(v, `${at}.${k}`); if (bad) return bad; }
    return '';
  };
  const wrong = (x, at) => fields(x, at, {
    area: (v) => has(AREAS, v), step: (v) => has(STEPS, v), code: (v) => has(CODES, v), model: (v) => v === 'other' || (typeof v === 'string' && modelOf(v) === v), ms: (v) => num(v),
    after: (v) => Array.isArray(v) && v.length <= MOST.after && v.every((k) => has(KINDS, k) || has(MOMENTS, k)), at: (v) => typeof v === 'string' && AT.test(v), type: (v) => has(TYPES, v),
  }, ['area', 'step', 'code']);
  return fields(r, '', {
    v: (x) => x === 1, day, n: (x) => num(x, MOST.n) && x > 0, pylon: (x) => typeof x === 'string' && VERSION.test(x), macos: (x) => typeof x === 'string' && VERSION.test(x), chip: (x) => typeof x === 'string' && CHIP.test(x),
    age: (x) => has(AGES, x), used: (x) => num(x, 7), setup: (x) => Array.isArray(x) && new Set(x).size === x.length && x.every((k) => has(SETUP, k)),
    jobs: counts('done', 'stopped', 'failed'), signins: counts('ok', 'failed', 'left'),
    wrong: (x, at) => (!Array.isArray(x) || x.length > MOST.wrong ? at : x.reduce((bad, w, i) => bad || wrong(w, `${at}[${i}]`), '')), more: (x) => num(x),
    tools: byName((k) => has(KINDS, k), counts('n', 'failed', 'ms'), 100), tokens: byName((k) => k === 'other' || modelOf(k) === k, counts('new', 'again', 'out'), MOST.models),
    perJob: (x) => num(x), starting: (x) => num(x), compacting: counts('n', 'tokens'),
  }, ['v', 'day', 'n', 'pylon', 'macos', 'chip', 'age', 'used', 'setup', 'jobs', 'signins', 'wrong', 'more', 'tools', 'tokens']);
}

module.exports = { AGES, SETUP, AREAS, STEPS, CODES, KINDS, MOMENTS, TYPES, AT, CHIP, VERSION, MOST, modelOf, has, pick, check };
