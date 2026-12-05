'use strict';
// npm run check: every command pyl takes is in pyl help, which agents read and Settings lists
// (commandList in src/pylon.js). A command added to the code but not to HELP fails here; one
// dropped from the code but left in HELP does too.
const fs = require('fs');
const path = require('path');
const { HELP, commandList } = require('../src/pylon');

const src = fs.readFileSync(path.join(__dirname, '../src/pylon.js'), 'utf8');
const words = (re) => [...new Set([...src.matchAll(re)].map((m) => m[1]))];
// Other spellings of a listed command, and the ones bin/pyl.js sends for itself.
const UNLISTED = new Set(['help', '--help', '-h', 'ls', 'rm', 'cal', 'sheets', 'trigger', 'ping', 'run-start', 'run-end', 'call-start']);

const verbs = words(/verb === '([a-z-]+)'/g).concat(['ssh']).filter((v) => !UNLISTED.has(v));
const webBlock = src.slice(src.indexOf('const WEB = {'), src.indexOf('};', src.indexOf('const WEB = {')));
const actions = words(/action === '([a-z-]+)'/g).concat([...webBlock.matchAll(/(\w+): \{ tool:/g)].map((m) => m[1]));

const problems = [];
for (const v of verbs) if (!new RegExp(`^  pyl ${v}\\b`, 'm').test(HELP)) problems.push(`pyl ${v} is a command, but pyl help doesn't list it`);
for (const a of new Set(actions)) if (!new RegExp(`^  pyl web <conn> (?:[a-z| ]*\\b)?${a}\\b`, 'm').test(HELP)) problems.push(`pyl web <conn> ${a} is a command, but pyl help doesn't list it`);
// And the other way: what help lists, the code takes.
for (const m of HELP.matchAll(/^  pyl ([a-z]+)/gm)) if (!verbs.includes(m[1]) && m[1] !== 'list') problems.push(`pyl help lists pyl ${m[1]}, but pyl doesn't take it`);
for (const m of HELP.matchAll(/^  pyl web <conn> ([a-z]+(?: \| [a-z]+)*)/gm)) for (const a of m[1].split(' | ')) if (!actions.includes(a)) problems.push(`pyl help lists pyl web <conn> ${a}, but pyl doesn't take it`);
if (!commandList().length) problems.push('commandList() found no commands in HELP');

if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
