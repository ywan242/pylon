'use strict';
// npm run check: every command pyl takes is in its help, which agents read and Settings lists
// (commandList in src/pylon.js): pyl help (the map) or an area's own (pyl web help…). A command
// added to the code but not to the help fails here; one dropped from the code but left in it does too.
const fs = require('fs');
const path = require('path');
const { HELP, APP_HELP, AREA_HELP, commandList } = require('../src/pylon');
const ALL = [HELP, ...Object.values(AREA_HELP)].join('\n');
const { APPS } = require('../src/connections');

const src = fs.readFileSync(path.join(__dirname, '../src/pylon.js'), 'utf8');
const words = (re) => [...new Set([...src.matchAll(re)].map((m) => m[1]))];
// Other spellings of a listed command, and the ones bin/pyl.js sends for itself.
const UNLISTED = new Set(['help', '--help', '-h', 'ls', 'rm', 'skill', 'cal', 'sheets', 'design', 'dashboard', 'trigger', 'triggers', 'hook', 'ping', 'run-start', 'run-end', 'call-start',
  // Older spellings that still work: pyl call is pyl run <conn> <function>; pyl about is pyl memo <conn> about.
  'call', 'about', 'on', 'app', 'card', 'images', 'file', 'note',
  // Run by the agent's own hooks after each edit, not by hand.
  'check-edits']);
// Older spellings of web actions: keep is save-secret.
const UNLISTED_ACTIONS = new Set(['keep']);

const verbs = words(/verb === '([a-z-]+)'/g).concat(['ssh']).filter((v) => !UNLISTED.has(v));
const webBlock = src.slice(src.indexOf('const WEB = {'), src.indexOf('};', src.indexOf('const WEB = {')));
const actions = words(/action === '([a-z-]+)'/g).concat([...webBlock.matchAll(/(\w+): \{ tool:/g)].map((m) => m[1])).filter((a) => !UNLISTED_ACTIONS.has(a));

const problems = [];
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
if (HELP.split('\n').length > 45) problems.push(`pyl help is ${HELP.split('\n').length} lines: keep the map short and put details in an area's help`);
if (!commandList().length) problems.push('commandList() found no commands in HELP');

// What Pylon itself tells agents (their instructions, the lines it adds to messages, its answers)
// names only the commands of now: an older spelling or a refused option there becomes every
// agent's habit (pyl tasks message was used 389 times because Pylon's own message line said it).
const { optionSlip } = require('../src/pylon');
const OLD = [[/^tasks (message|msg|reply|say)\b/, 'pyl agents message'], [/^(about|call|triggers?|on)\b/, 'its current form (pyl help)']];
const said = (s) => [...s.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'|“([^”]*)”|(\S+)/g)].map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/^\[|\]$/g, ''));
for (const f of ['main.js', 'pylon.js', 'crew.js', 'hooks.js', 'apps-main.js', 'things.js', 'handover.js', 'assistant.js']) {
  const p = path.join(__dirname, '../src', f);
  if (!fs.existsSync(p)) continue;
  fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
    if (/^\s*\/\//.test(line)) return; // a comment isn't said to anyone
    for (const m of line.matchAll(/(?:^|[\s`'"(:])pyl ([a-z][a-z-]*(?: [^\n`'"|;)\\]*)?)/g)) {
      if (/^[a-z-]+[?(\\[]/.test(m[1]) || /\$\{/.test(m[1].split(' ')[0])) continue; // a pattern that reads commands, or a name filled in
      const old = OLD.find(([re]) => re.test(m[1]));
      if (old) problems.push(`src/${f}:${i + 1} tells agents “pyl ${m[1].slice(0, 40)}”: say ${old[1]}`);
      const slip = optionSlip(said(m[1]));
      if (slip) problems.push(`src/${f}:${i + 1} tells agents “pyl ${m[1].slice(0, 50)}”, which pyl refuses: ${slip.split('.')[0]}`);
    }
  });
}

if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
