'use strict';
// main.js stays small, and its pieces stay apart (docs/MAIN.md): it has no more lines than MOST; every piece gets what it says
// it needs, from one owner, and uses it; no piece loads another; and no more names go up than UP (a piece that needs one later
// in ORDER). What main.js takes from a piece is what that piece gives. The pieces load after the data folder is set, a value that
// changes isn't handed over as it is, and nothing handed in is used while a piece loads.
// Whoever moves code out lowers MOST and UP. By itself: node scripts/check-pieces.js [<src>]
const fs = require('fs'), path = require('path');
let acorn, scopes;
try { acorn = require('acorn'); scopes = require('eslint-scope'); } catch (e) {
  console.error('The check of the pieces needs acorn and eslint-scope (devDependencies): run npm install where node_modules is.'); process.exit(1);
}
const MOST = 800;
const UP = 256;
const ORDER = 'ground sites layout ai aiusage things tabs workspaces attach asks farsign mail paykey messages shelf cli saveforms projects pins serve window instructions made run projectjobs agents comments export oldchanges share guests talk state notify signin hooks terminal taskview improve browse connections test screen phone voice passkeys media commands operate pages-commands moving devices'.split(' ');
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
for (const f of fs.readdirSync(src).filter((x) => /\.js$/.test(x) && x !== 'main.js')) for (const m of read(f).matchAll(/require\(['"]\.\/([\w-]+)(?:\.js)?['"]\)/g)) {
  const to = m[1] + '.js';
  if (!pieces.includes(to) || (to === 'ground.js' && pieces.includes(f))) continue;
  bad.push(`${f} loads ${to}: only main.js ${to === 'ground.js' ? 'and the pieces do, as an ordinary module may load before the data folder is set' : "does, and gives what's needed"}.`);
}

/* ---------- What only shows when it's read as code ---------- */
const isFn = (n) => !!n && /^(Function|Arrow)/.test(n.type);
const AT_ONCE = /^(map|filter|forEach|flatMap|some|every|find|findIndex|reduce|sort|from|replace)$/; // (these call what they're given right away)
const needed = (n) => { const m = n && n.type === 'CallExpression' && n.callee.name === 'require' && n.arguments[0] && /^\.\/([\w-]+?)(?:\.js)?$/.exec(n.arguments[0].value); return m ? m[1] + '.js' : null; };
const parsed = new Map();
function code(f) {
  if (parsed.has(f)) return parsed.get(f);
  const ast = acorn.parse(read(f), { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, ranges: true, locations: true });
  const sm = scopes.analyze(ast, { ecmaVersion: 2022, sourceType: 'commonjs', ignoreEval: true }), top = sm.globalScope.childScopes[0], of = new Map();
  for (const s of sm.scopes) for (const r of s.references) if (r.resolved) of.set(r.identifier, r.resolved);
  const m = /^function take\(o\) \{\s*\(\{([^}]*)\} = o\);\s*\}$/m.exec(read(f));
  const c = { f, ast, top, of, taken: new Set(m && f !== 'main.js' ? list(m[1]).map((x) => x.split(' = ')[0]) : []) };
  parsed.set(f, c); return c;
}
// What a name stands for: a function or class here, or in the piece it's taken from.
function meant(c, v) {
  const d = v && v.defs.length === 1 && v.defs[0];
  if (!d) return null;
  if (d.type === 'FunctionName' || d.type === 'ClassName') return [c, d.node];
  if (d.type !== 'Variable') return null;
  if (d.node.id.type === 'Identifier') return isFn(d.node.init) || (d.node.init && d.node.init.type === 'ClassExpression') ? [c, d.node.init] : null;
  let from = d.node.init;
  if (from && from.type === 'Identifier') { const b = c.of.get(from); from = b && b.defs[0] && b.defs[0].node.init; }
  const to = needed(from), p = to && pieces.includes(to) && d.node.id.type === 'ObjectPattern' && d.node.id.properties.find((x) => x.value === d.name);
  return p ? meant(code(to), code(to).top.set.get(p.key.name)) : null;
}
// Follows what runs as the file loads: not into a function, unless it's called.
function atLoad(c, nodes) {
  const been = new Set();
  const call = (k, n, at) => { // (a function or class that's called there)
    if (been.has(n)) return;
    been.add(n);
    if (isFn(n)) { n.params.forEach((x) => go(k, x, at)); go(k, n.body, at); } else for (const x of n.body.body) if (x.kind === 'constructor') call(k, x.value, at); else if (x.type === 'PropertyDefinition' && !x.static) x.value && go(k, x.value, at);
  };
  const go = (k, n, at) => {
    if (isFn(n)) return;
    const here = at || n.loc.start.line;
    if (n.type === 'Identifier') {
      const v = k.of.get(n);
      if (v && v.scope === k.top && k.taken.has(v.name)) bad.push(`${c.f}:${here} uses ${v.name}${k === c ? '' : ` (in ${k.f})`} while it loads: it's handed in later, so there's nothing in it yet.`);
      return;
    }
    if (n.type === 'CallExpression' || n.type === 'NewExpression') {
      const run = [n.callee].concat(n.callee.type === 'MemberExpression' && AT_ONCE.test(n.callee.property.name) ? n.arguments : []);
      for (const x of run) { const m = isFn(x) || x.type === 'ClassExpression' ? [k, x] : x.type === 'Identifier' ? meant(k, k.of.get(x)) : null; if (m) call(m[0], m[1], here); }
    }
    if (/^Class/.test(n.type)) { if (n.superClass) go(k, n.superClass, at); for (const x of n.body.body) if (x.type === 'StaticBlock' || (x.type === 'PropertyDefinition' && x.static)) (x.type === 'StaticBlock' ? x.body : [x.value]).forEach((y) => y && go(k, y, at)); return; }
    for (const key in n) { const v = n[key]; if (key === 'loc' || key === 'range') continue; for (const x of Array.isArray(v) ? v : [v]) if (x && x.type) go(k, x, at); }
  };
  for (const n of nodes) go(c, n);
}
for (const f of pieces) {
  const c = code(f);
  atLoad(c, c.ast.body);
  for (const v of c.top.variables) if (owner.get(v.name) === f) for (const r of v.references) if (r.isWrite() && !r.init) { bad.push(`${f}:${r.identifier.loc.start.line} changes ${v.name}, which it hands over: the others keep the old value. Give a function that says it (isQuitting) and one that sets it.`); break; }
}
{ // main.js: the data folder first, then the pieces; and what it gives, it gives again each time it changes.
  const c = code('main.js'), body = c.ast.body, isSet = (n) => /^app\.setPath\(\s*['"]userData['"]/.test(main.slice(...n.range)), set = body.findIndex(isSet);
  if (set < 0) bad.push("main.js doesn't set the data folder (app.setPath('userData', …)) at its top.");
  for (const m of main.matchAll(/require\(['"]\.\/([\w-]+)(?:\.js)?['"]\)/g)) if (pieces.includes(m[1] + '.js') && set >= 0 && m.index < body[set].range[1]) bad.push(`main.js loads ${m[1]}.js before app.setPath('userData', …): it would look in the user's own data folder.`);
  const end = body.findIndex((n) => n.type === 'ForOfStatement' && n.right.name === 'PARTS');
  if (end < 0) bad.push('main.js has no "for (const p of PARTS) give(p)" at its top.');
  atLoad(c, body.slice(0, end < 0 ? body.length : end));
  const gives = c.top.set.get('give'), fnOf = (r) => r.from.variableScope;
  const given = gives ? gives.references.map((r) => ({ fn: fnOf(r), at: r.identifier.range[0], names: list((/^give\(\{([^}]*)\}\)/.exec(main.slice(r.identifier.range[0])) || ['', ''])[1]) })) : [];
  for (const v of c.top.variables) if (owner.get(v.name) === 'main.js') for (const r of v.references) if (r.isWrite() && !r.init && !given.some((g) => g.names.includes(v.name) && g.fn === fnOf(r) && g.at > r.identifier.range[0])) bad.push(`main.js:${r.identifier.loc.start.line} changes ${v.name} and doesn't give it after: the pieces keep the old value.`);
}
if (up > UP) bad.push(`${up} names go up, at most ${UP}: let the piece below say that it happened, rather than call the one above.`);
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log(`main.js: ${lines} lines, ${pieces.length} pieces, ${up} names go up.`);
