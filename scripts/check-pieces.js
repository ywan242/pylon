'use strict';
// main.js stays small, and its pieces stay apart (docs/MAIN.md): it has no more lines than MOST; every piece gets what it says
// it needs, from one owner, and uses it; no piece loads another; and no more names go up than UP (a piece that needs one later
// in ORDER). What main.js takes from a piece is what that piece gives. Whoever moves code out lowers MOST and UP. Plain Node: node scripts/check-pieces.js [<src>]
const fs = require('fs'), path = require('path');
const MOST = 800;
const UP = 256;
const ORDER = 'ground sites layout ai things tabs workspaces attach asks mail paykey messages shelf cli saveforms projects serve window instructions made run agents comments export oldchanges share guests state notify signin hooks terminal taskview improve browse connections test screen phone voice passkeys media commands operate pages-commands devices'.split(' ');
const src = path.resolve(process.argv[2] || path.join(__dirname, '..', 'src')), read = (f) => fs.readFileSync(path.join(src, f), 'utf8');
const bad = [], short = (f) => f.replace(/(-main)?\.js$/, ''), list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const main = read('main.js'), lines = main.split('\n').length - 1;
if (lines > MOST) bad.push(`main.js has ${lines} lines, at most ${MOST}: something new goes in the piece it's about (docs/MAIN.md says which), not in main.js.`);

const pieces = fs.readdirSync(src).filter((f) => /\.js$/.test(f) && f !== 'main.js' && /^module\.exports = \{ take\b/m.test(read(f)));
const owner = new Map(), own = (n, by) => { if (owner.has(n)) bad.push(`${n} is given twice: by ${owner.get(n)} and ${by}.`); else owner.set(n, by); };
for (const f of pieces) for (const n of list((/^module\.exports = \{ take,?([^}]*)\};/m.exec(read(f)) || ['', ''])[1])) own(n, f);
for (const n of new Set([...main.matchAll(/^\s*give\(\{([^}]*)\}\);/gm)].flatMap((m) => list(m[1])))) own(n, 'main.js');
for (const [, id, f] of main.matchAll(/^const (\w+_) = require\('\.\/([\w-]+)'\)/gm)) {
  if (!new RegExp(`^  ${id},$`, 'm').test(main)) bad.push(`main.js loads ${f}.js and gives it nothing: ${id} isn't in PARTS.`);
  for (const n of list((new RegExp(`\\{([^}]*)\\} = ${id};`).exec(main) || ['', ''])[1])) if (owner.get(n) !== f + '.js') bad.push(`main.js takes ${n} from ${f}.js, which doesn't give it.`);
}
let up = 0;
for (const f of pieces) {
  const t = read(f), m = /^function take\(o\) \{\s*\(\{([^}]*)\} = o\);\s*\}$/m.exec(t), at = ORDER.indexOf(short(f));
  if (at < 0) bad.push(`${f} isn't in ORDER.`);
  if (!main.includes(`require('./${f.replace('.js', '')}')`)) bad.push(`main.js doesn't load ${f}.`);
  for (const n of m ? list(m[1]).map((x) => x.split(' = ')[0]) : []) {
    if (!owner.has(n)) bad.push(`${f} needs ${n}, which nobody gives.`);
    else if (ORDER.indexOf(short(owner.get(n))) > at) up++;
    if (!new RegExp(`(?<![\\w$]|[^.]\\.)${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(t.slice(m.index + m[0].length))) bad.push(`${f} asks for ${n} and doesn't use it.`);
  }
}
for (const f of fs.readdirSync(src).filter((x) => /\.js$/.test(x) && x !== 'main.js')) for (const m of read(f).matchAll(/require\('\.\/([\w-]+)'\)/g)) {
  const to = m[1] + '.js';
  if (pieces.includes(to) && to !== 'ground.js') bad.push(`${f} loads ${to}: only main.js does, and gives what's needed.`);
}
if (up > UP) bad.push(`${up} names go up, at most ${UP}: let the piece below say that it happened, rather than call the one above.`);
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log(`main.js: ${lines} lines, ${pieces.length} pieces, ${up} names go up.`);
