'use strict';
// npm run check: what Pylon's pages ask it for and what it answers are the same list. Each `case` of main.js's four
// switches (the window, the pages, the notice, the voice bar) is asked for by something on that side, and each name asked for has its
// case. A button taken away left its case behind, sometimes for months, and nothing said so.
// src/operate.js names commands too (what an agent may press): a name there that no case has is an old one.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const bare = (js) => js.replace(/^\s*\/\/.*$/gm, '').replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/([;,{}]) \/\/ .*$/gm, '$1'); // without its comments, which name commands too

// main.js with its pieces (docs/MAIN.md): the switches are in those.
const main = fs.readdirSync(path.join(root, 'src')).filter((f) => /\.js$/.test(f)).map((f) => read('src/' + f)).filter((t) => /^module\.exports = \{ take\b/m.test(t)).concat(read('src/main.js')).join('\n');
const NAME = /^[a-z][\w-]*$/;
// The names a function's own switch has (four spaces in: not those of a switch inside a case), and those it tests by hand.
function cases(fn) {
  const at = main.search(new RegExp(`^(async )?function ${fn}\\(`, 'm'));
  if (at < 0) throw new Error(`main.js has no ${fn}: say in scripts/check-callers.js where its commands went.`);
  const body = main.slice(at, main.indexOf('\n}\n', at));
  const out = new Set([...body.matchAll(/\bcmd [!=]== '([\w-]+)'/g)].map((m) => m[1]));
  for (const l of body.matchAll(/^ {4}((?:case '[\w-]+': ?)+)/gm)) for (const m of l[1].matchAll(/'([\w-]+)'/g)) out.add(m[1]);
  return out;
}
// A page's scripts, as its HTML loads them, with what's written in the HTML itself.
function scripts(html) {
  const text = read(html), dir = path.dirname(html);
  const l = [...text.matchAll(/<script[^>]*\bsrc="([^":]+)"/g)].map((m) => path.join(dir, m[1].replace(/\?.*/, ''))).filter((f) => fs.existsSync(path.join(root, f)));
  // (And those a module of it brings in from beside it.)
  for (const f of l) for (const m of read(f).matchAll(/^import [^;]*?from '\.\/([^']+)';/gm)) { const g = path.join(path.dirname(f), m[1]); if (!l.includes(g) && fs.existsSync(path.join(root, g))) l.push(g); }
  return [html, ...l];
}
// What's asked for: the first argument of each call, whole, or each side of its ? and :.
function asked(js) {
  const out = new Set();
  for (const m of js.matchAll(/(?:\b(?:api|browser)\.invoke|(?<![\w.$'])(?:call|invoke))\(/g)) {
    let i = m.index + m[0].length, deep = 0, q = '';
    const from = i;
    for (; i < js.length; i++) {
      const c = js[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
      if (c === '\'' || c === '"' || c === '`') q = c;
      else if ('([{'.includes(c)) deep++;
      else if (')]}'.includes(c)) { if (!deep) break; deep--; }
      else if (c === ',' && !deep) break;
    }
    const arg = js.slice(from, i).trim();
    for (const x of arg.matchAll(/(^|[?:]\s*|\|\|\s*)'([^']*)'(?=\s*($|[?:)]))/g)) if (NAME.test(x[2]) && !(x[1] === '' && arg.slice(x[0].length).trim())) out.add(x[2]);
  }
  return out;
}

const PAGES = fs.readdirSync(path.join(root, 'ui/pages')).filter((f) => f.endsWith('.html')).map((f) => 'ui/pages/' + f);
const SIDES = [
  { fn: 'command', what: 'the window', html: ['ui/index.html'], more: ['src/preload.js'] },
  { fn: 'pageCommand', what: 'a page', html: PAGES, more: ['src/page-preload.js'], also: ['pageAsked', 'commentOverCommand'] },
  { fn: 'noteCommand', what: 'the notice', html: ['ui/note.html'], more: ['src/preload.js'] },
  { fn: 'vbarCommand', what: 'the voice bar', html: ['ui/voicebar.html'], more: ['src/preload.js'] },
];
const own = new Set([...bare(main).matchAll(/(?<![\w.$])command\('([\w-]+)'/g)].map((m) => m[1])); // what main.js asks of itself

// Built before the page that asks for them (docs/CLOUD-PYLON.md; Settings and the phone). Out of here once it does.
const SOON = ['account-pylons', 'account-pylons-do', 'cloud-pylon-open', 'cloud-pylon-back', 'cloud-pylon-order'];

// Moving to another Pylon, answered to the window and a page alike (devices-main.js), before either's own.
const moves = cases('movePage');

const bad = [], every = new Set(moves);
for (const s of SIDES) {
  const has = cases(s.fn), files = [...new Set(s.html.flatMap(scripts).concat(s.more))];
  for (const f of s.also || []) for (const x of cases(f)) has.add(x);
  const js = files.map((f) => bare(read(f)));
  const said = new Set(js.flatMap((t) => [...t.matchAll(/['"`]([a-z][\w-]*)['"`]/g)].map((m) => m[1]))); // (also a name kept in a variable first)
  for (const x of has) { every.add(x); if (SOON.includes(x)) { if (said.has(x)) bad.push(`${x} has its page now: take it out of SOON in scripts/check-callers.js`); continue; } if (!x.startsWith('test-') && !said.has(x) && !(s.fn === 'command' && own.has(x))) bad.push(`main.js ${s.fn}() has a case '${x}' that ${s.what} never asks for`); }
  files.forEach((f, i) => { for (const x of asked(js[i])) if (!has.has(x) && !moves.has(x) && !s.more.includes(f) && !elsewhere(x, f, s)) bad.push(`${f} asks for '${x}', which ${s.fn}() in main.js doesn't have`); });
}
// A script that both the window and pages load asks each for its own.
function elsewhere(x, f, s) { return SIDES.some((o) => o !== s && o.html.flatMap(scripts).includes(f) && cases(o.fn).has(x)); }

const OP = require('../src/operate');
for (const x of [...OP.FREE, ...OP.NEVER.keys(), ...OP.HERE]) if (!x.startsWith('test-') && !every.has(x)) bad.push(`src/operate.js names '${x}', which no case in main.js has`);

if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
