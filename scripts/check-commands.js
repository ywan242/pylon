'use strict';
// npm run check: every command pyl takes is in its help, which agents read and Settings lists
// (commandList in src/pylon.js): pyl help (the map) or an area's own (pyl web help…). A command
// added to the code but not to the help fails here; one dropped from the code but left in it does too.
const fs = require('fs');
const path = require('path');
const { HELP, APP_HELP, AREA_HELP, commandList } = require('../src/pylon');
const ALL = [HELP, ...Object.values(AREA_HELP), require('../src/cloud-cmd').HELP].join('\n'); // (the cloud's shows only once it's set up)
const { APPS } = require('../src/connections');

const src = fs.readFileSync(path.join(__dirname, '../src/pylon.js'), 'utf8');
const words = (re) => [...new Set([...src.matchAll(re)].map((m) => m[1]))];
// Other spellings of a listed command, and the ones bin/pyl.js sends for itself.
const UNLISTED = new Set(['help', '--help', '-h', 'ls', 'rm', 'skill', 'cal', 'sheets', 'design', 'dashboard', 'videos', 'trigger', 'triggers', 'hook', 'ping', 'run-start', 'run-end', 'call-start',
  // Older spellings that still work: pyl call is pyl run <conn> <function>; pyl about is pyl memo <conn> about.
  'call', 'about', 'on', 'app', 'card', 'images', 'file', 'note', 'project', 'version', 'versions', 'product', 'tasks',
  // Run by the agent's own hooks after each edit, not by hand.
  'check-edits']);
// Older spellings of web actions: keep is save-secret.
const UNLISTED_ACTIONS = new Set(['keep']);

const verbs = words(/verb === '([a-z-]+)'/g).concat(['ssh']).filter((v) => !UNLISTED.has(v));
const webBlock = src.slice(src.indexOf('const WEB = {'), src.indexOf('};', src.indexOf('const WEB = {')));
const actions = words(/action === '([a-z-]+)'/g).concat([...webBlock.matchAll(/(\w+): \{ tool:/g)].map((m) => m[1])).filter((a) => !UNLISTED_ACTIONS.has(a));

const problems = [];
// No app can take a word of pyl's as its command (src/pyl-words.js).
const WORDS = require('../src/pyl-words');
for (const v of words(/verb === '([a-z-]+)'/g)) if (!WORDS.has(v)) problems.push(`pyl ${v} is a command, but src/pyl-words.js doesn't have it: an app could take it`);
for (const w of WORDS) if (w !== 'guide' && !words(/verb === '([a-z-]+)'/g).includes(w) && !words(/'([a-z-]+)'/g).includes(w)) problems.push(`src/pyl-words.js has “${w}”, which pyl doesn't take`);
// An app's commands are in its own help (pyl <app> help); pyl help lists the app in one line.
const apps = Object.entries(APPS).filter(([, a]) => a.cmd);
for (const [id, a] of apps) {
  if (!APP_HELP[id]) problems.push(`${a.name} has no help of its own: add APP_HELP.${id} in src/pylon.js`);
  else if (!new RegExp(`^  pyl ${a.cmd}\\b`, 'm').test(APP_HELP[id])) problems.push(`APP_HELP.${id} doesn't show pyl ${a.cmd}`);
}
for (const id of Object.keys(APP_HELP)) if (!APPS[id] || !APPS[id].cmd) problems.push(`APP_HELP.${id} is for an app Pylon doesn't have`);
const appCmds = new Set(apps.map(([, a]) => a.cmd));
for (const v of verbs) if (!new RegExp(`^  pyl ${v}\\b`, 'm').test(ALL) && !appCmds.has(v)) problems.push(`pyl ${v} is a command, but no help lists it`);
for (const a of new Set(actions)) if (!new RegExp(`^  pyl web <conn> (?:[a-z| ]*\\b)?${a}\\b`, 'm').test(AREA_HELP.web)) problems.push(`pyl web <conn> ${a} is a command, but pyl web help doesn't list it`);
// And the other way: what help lists, the code takes.
for (const m of ALL.matchAll(/^  pyl ([a-z]+)/gm)) if (!verbs.includes(m[1]) && m[1] !== 'list' && !appCmds.has(m[1])) problems.push(`the help lists pyl ${m[1]}, but pyl doesn't take it`);
for (const m of AREA_HELP.web.matchAll(/^  pyl web <conn> ([a-z-]+(?: \| [a-z-]+)*)/gm)) for (const a of m[1].split(' | ')) if (!actions.includes(a)) problems.push(`pyl web help lists pyl web <conn> ${a}, but pyl doesn't take it`);
// Every area's help is for a command, and the map points at it.
for (const k of Object.keys(AREA_HELP)) {
  if (!verbs.includes(k)) problems.push(`AREA_HELP.${k} is for a command pyl doesn't take`);
  if (!new RegExp(`^  pyl ${k}\\b`, 'm').test(HELP)) problems.push(`pyl help (the map) doesn't point at pyl ${k}`);
}
if (HELP.split('\n').length > 47) problems.push(`pyl help is ${HELP.split('\n').length} lines: keep the map short and put details in an area's help`);
if (!commandList().length) problems.push('commandList() found no commands in HELP');

// What Pylon itself tells agents (their instructions, the lines it adds to messages, its answers)
// names only the commands of now: an older spelling or a refused option there becomes every
// agent's habit (pyl tasks message was used 389 times because Pylon's own message line said it).
const { optionSlip } = require('../src/pylon');
// (pyl tasks is all in pyl agents now; its inbox is Pylon's own, for the agents' hooks.)
const OLD = [[/^tasks\b(?! inbox\b)/, 'pyl agents (or pyl tools workflow)'], [/^(about|call|triggers?|on)\b/, 'its current form (pyl help)'], [/^web \S+ keep\b/, 'save-secret']];
// A command's words as a shell would split them: quotes kept together; it ends at a pipe, a ; or
// the end of a sentence. (Review's pyl-said.js.)
function said(s) {
  const out = []; const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|(\S+)/g; let m;
  while ((m = re.exec(s))) {
    let t = m[1] ?? m[2] ?? m[3] ?? m[4]; const bare = m[5] !== undefined;
    if (bare) { t = m[5]; if (/^(\||;|&&|\|\||→|—|–)$/.test(t) || /^[)\]]/.test(t)) break; t = t.replace(/^\[+|[\]),.:;"'`]+$/g, ''); } // (and the quote a JS string ends with: --bogus";)
    if (bare && /^<.*>$/.test(t)) t = 'X';
    out.push(t);
    if (bare && /[.;:)]$/.test(m[5]) && !/^--/.test(m[5])) break;
  }
  return out;
}
// The helps in src/pylon.js are written for a Mac: on a server they're given out with its own words in place of those, so they're read with them here too.
const { PUT, fit } = require('../src/server-words'), given = (line) => Object.keys(PUT).reduce((l, k) => fit(k, l), line);
const sources = [];
const walk = (p) => { const st = fs.statSync(p); if (st.isDirectory()) { for (const f of fs.readdirSync(p)) if (f !== 'node_modules' && !f.startsWith('.')) walk(path.join(p, f)); } else if (/\.(js|md|html|json)$/.test(p)) sources.push(p); };
for (const d of ['src', 'templates', 'bin']) { const p = path.join(__dirname, '..', d); if (fs.existsSync(p)) walk(p); }
for (const p of sources) {
  const rel = path.relative(path.join(__dirname, '..'), p);
  fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
    if (/\.js$/.test(p) && /^\s*(\/\/|\*)/.test(line)) return; // a comment isn't said to anyone
    if (/\.js$/.test(p)) line = line.replace(/\s\/\/\s.*$/, ''); // nor one at a line's end
    if (rel === path.join('src', 'pylon.js')) line = given(line);
    for (const m of line.matchAll(/(?:^|[\s`'"(:>\[])pyl ([a-z][^\n`]*)/g)) {
      const a = said(m[1]);
      if (!a.length || /\$\{|[?(\\|]/.test(a[0])) continue; // a pattern that reads commands, or a name filled in
      const old = OLD.find(([re]) => re.test(a.join(' ')));
      if (old) problems.push(`${rel}:${i + 1} tells agents “pyl ${a.join(' ').slice(0, 50)}”: say ${old[1]}`);
      let slip = ''; try { slip = optionSlip(a); } catch (e) { slip = 'it throws: ' + e.message; }
      if (slip) problems.push(`${rel}:${i + 1} tells agents “pyl ${a.join(' ').slice(0, 60)}”, which pyl refuses: ${slip.split('.')[0]}`);
    }
  });
}

if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
