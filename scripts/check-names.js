'use strict';
// npm run check: a name that's used but defined nowhere, one that two scripts of a page both have, and one taken from
// another of our files that doesn't give it.
// Reading as JavaScript doesn't find those: they only show when that line runs, on someone's screen.
// A page's scripts share their names, so each page (html) is read as a whole. No guesses: what it can't tell, it leaves.
const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');
const { execFileSync } = require('child_process');
let acorn, scopes, G;
try { acorn = require('acorn'); scopes = require('eslint-scope'); G = require('globals'); } catch (e) {
  console.error('The check of names needs acorn, eslint-scope and globals (devDependencies): run npm install where node_modules is.'); process.exit(1);
}
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const git = (g) => execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', g], { cwd: root, encoding: 'utf8' }).split('\0').filter((f) => f && fs.existsSync(path.join(root, f)));
const OTHERS = /^(lib\/|relay\/phone\/app\.js$)/; // someone else's, or put together from phone/ and src/ (build-phone.js)
const files = git('*.js').filter((f) => !OTHERS.test(f)), pages = git('*.html');

/* ---------- What's there without anyone defining it ---------- */
const names = (...l) => new Set(l.flatMap((o) => Object.keys(o)));
// A window's own, but words we'd use ourselves: one that's left over (status, name, find) would read as the window's and
// never be found. Written as window.… when the window's is meant.
const OURS = ['blur', 'close', 'closed', 'event', 'external', 'find', 'focus', 'frames', 'length', 'moveBy', 'moveTo', 'name', 'open', 'opener', 'origin', 'parent', 'print',
  'resizeBy', 'resizeTo', 'screen', 'screenX', 'screenY', 'scroll', 'scrollBy', 'scrollTo', 'self', 'status', 'stop', 'toolbar', 'top', 'when', 'fence', 'crashReport', 'credentialless', 'menubar', 'statusbar', 'personalbar', 'locationbar', 'scrollbars', 'model', 'offscreenBuffering', 'styleMedia', 'defaultStatus', 'defaultstatus'];
const ES = names(G.builtin), NODE = names(G.builtin, G.node), PAGE = names(G.builtin, G.browser), WORKER = names(G.builtin, G.serviceworker);
for (const n of OURS) { PAGE.delete(n); NODE.delete(n); }

/* ---------- Each file ---------- */
const bad = [], seen = new Set();
const say = (f, node, text) => { const at = `${f}:${node.loc.start.line}`, l = `${at}  ${text}`; if (!seen.has(l)) { seen.add(l); bad.push(l); } };
function walk(n, fn, up) {
  if (fn(n, up) === false) return;
  for (const k in n) {
    if (k === 'loc' || k === 'range') continue;
    const v = n[k];
    if (Array.isArray(v)) { for (const x of v) if (x && x.type) walk(x, fn, n); } else if (v && v.type) walk(v, fn, n);
  }
}
const parsed = new Map();
function read(f) {
  if (parsed.has(f)) return parsed.get(f);
  const src = fs.readFileSync(path.join(root, f), 'utf8'), o = { ecmaVersion: 'latest', locations: true, ranges: true, allowHashBang: true }, comments = [];
  o.onComment = (block, text) => { if (block) comments.push(text); };
  let ast, esm = false;
  try { ast = acorn.parse(src, Object.assign({ sourceType: 'script', allowReturnOutsideFunction: true }, o)); } catch (e) {
    try { ast = acorn.parse(src, Object.assign({ sourceType: 'module' }, o)); esm = true; } catch (e2) { parsed.set(f, null); return null; } // (check.js says it doesn't read)
  }
  ast.comments = comments;
  const sm = scopes.analyze(ast, { ecmaVersion: 2025, sourceType: esm ? 'module' : 'script', ignoreEval: true });
  const top = sm.globalScope, later = [], asked = new Set(), onWindow = new Set();
  const all = [], members = new Map(); // (all: each thing in it with what it's in, walked once)
  walk(ast, (n, up) => {
    all.push([n, up]);
    if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier') members.set(n.object, [n, up]);
    if (n.type === 'UnaryExpression') { // it asks first whether it's there
      if (n.operator === 'typeof' && n.argument.type === 'Identifier') asked.add(n.argument.name);
      if (n.operator === '!' && n.argument.type === 'MemberExpression' && n.argument.object.name === 'window') asked.add(n.argument.property.name);
    }
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Object' && n.arguments.length > 1 && /^(window|globalThis)$/.test(n.arguments[0].name || '')) {
      if (n.callee.property.name === 'assign' && n.arguments[1].type === 'ObjectExpression') for (const p of n.arguments[1].properties) if (p.key) onWindow.add(p.key.name);
      if (n.callee.property.name === 'defineProperty') later.push([n.arguments[1], up]);
    }
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && !n.left.computed && n.left.object.type === 'Identifier' && /^(window|globalThis|self|global)$/.test(n.left.object.name)) onWindow.add(n.left.property.name);
  });
  // for (const n of NAMES) Object.defineProperty(globalThis, n, …) (screens.js): the list's words.
  for (const [k] of later) {
    if (k.type === 'Literal') { onWindow.add(k.value); continue; }
    const loop = all.find(([n]) => n.type === 'ForOfStatement' && n.range[0] <= k.range[0] && n.range[1] >= k.range[1]), l = loop && loop[0].right;
    const v = l && l.type === 'Identifier' && top.set.get(l.name), list = v && v.defs[0] && v.defs[0].node.init;
    if (list && list.type === 'ArrayExpression') for (const x of list.elements) onWindow.add(x.value);
  }
  const elsewhere = new Set(ast.comments.flatMap((c) => (/^\s*global /.test(c) ? c.replace(/^\s*global /, '').split(',').map((x) => x.trim()) : [])));
  const r = { f, ast, all, members, elsewhere, esm, sm, asked, onWindow, own: new Set(top.variables.filter((v) => v.defs.length).map((v) => v.name)), loose: top.through.filter((x) => !asked.has(x.identifier.name)) };
  parsed.set(f, r); return r;
}
const missing = (r, has, where) => { for (const x of r.loose) if (!has(x.identifier.name, x.identifier)) say(r.f, x.identifier, `${x.identifier.name} is defined nowhere${where}`); };

/* ---------- Pages ---------- */
const onPages = new Set(), found = new Map();
const EXPOSED = new Set(files.filter((f) => /preload\.js$/.test(f)).flatMap((f) => [...fs.readFileSync(path.join(root, f), 'utf8').matchAll(/exposeInMainWorld\('(\w+)'/g)].map((m) => m[1])));
const near = (page, src) => [path.join(path.dirname(page), src), path.join('ui/system', path.basename(src)), src.replace(/^\/phone\//, 'phone/')].find((p) => files.includes(p));
for (const p of pages) {
  const l = [...fs.readFileSync(path.join(root, p), 'utf8').matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => near(p, m[1])).filter(Boolean).map(read).filter(Boolean);
  for (const r of l) for (const n of r.ast.body) { const t = r.esm && n.source && find(r.f, n.source.value), m = t && files.includes(t) && read(t); if (m && !l.includes(m)) l.push(m); } // (what it imports is on the page too)
  const all = new Set([...PAGE, ...EXPOSED]);
  for (const r of l) for (const n of [...r.onWindow, ...(r.esm ? [] : r.own)]) all.add(n);
  // Two scripts of a page with the same name at their top: the later one takes it from the first, without a word.
  const whose = new Map();
  for (const r of new Set(l)) if (!r.esm) for (const n of r.own) { const a = whose.get(n); if (a) say(r.f, r.sm.globalScope.set.get(n).defs[0].name, `${n} is also in ${a} (both on ${p})`); else whose.set(n, r.f); }
  for (const r of l) {
    onPages.add(r.f);
    for (const n of r.elsewhere) if (all.has(n)) (found.get(r.f) || found.set(r.f, new Set()).get(r.f)).add(n);
    const both = r.asked.has('module') || /^phone\//.test(r.f); // (it's a file of Node's too, or put together for the phone)
    missing(r, (n) => all.has(n) || r.elsewhere.has(n) || (both && /^(require|module|exports)$/.test(n)), ` (on ${p})`);
  }
}
// /* global x */: only some of the pages it's on have x, and it asks. One of them has to.
for (const f of onPages) for (const n of read(f).elsewhere) if (!(found.get(f) || new Set()).has(n)) bad.push(`${f}  ${n} (/* global */) is defined on none of its pages`);

/* ---------- What each file gives ---------- */
// → { names: Set, open: it may give more than can be read here }
const given = new Map();
const isExports = (n) => n.type === 'MemberExpression' && !n.computed && n.object.name === 'module' && n.property.name === 'exports';
const need = (n) => (n && n.type === 'CallExpression' && n.callee.name === 'require' && n.arguments.length === 1 && typeof n.arguments[0].value === 'string' ? n.arguments[0].value : null);
function find(from, name) {
  if (!/^\.{1,2}(\/|$)/.test(name)) return null;
  const p = path.join(path.dirname(from), name);
  return [p, p + '.js', p + '.json', p + '/index.js'].find((x) => fs.existsSync(path.join(root, x)) && fs.statSync(path.join(root, x)).isFile()) || '';
}
function gives(f) {
  if (given.has(f)) return given.get(f);
  const g = { names: new Set(), open: false }; given.set(f, g);
  const r = /\.js$/.test(f) && !OTHERS.test(f) && read(f);
  if (!r) { g.open = true; return g; }
  let any = r.esm;
  const pour = (v) => {
    any = true;
    if (v.type === 'AssignmentExpression') return pour(v.right);
    if (v.type !== 'ObjectExpression') { g.open = true; return; }
    for (const p of v.properties) {
      if (p.type === 'SpreadElement' || p.computed) { const m = p.type === 'SpreadElement' && need(p.argument), t = m && find(f, m), o = t && gives(t); if (o && !o.open) for (const n of o.names) g.names.add(n); else g.open = true; } else g.names.add(p.key.name || String(p.key.value));
    }
  };
  for (const [n, up] of r.all) {
    if (n.type === 'AssignmentExpression') {
      if (isExports(n.left)) pour(n.right);
      else if (n.left.type === 'MemberExpression' && (n.left.object.name === 'exports' || isExports(n.left.object))) { any = true; if (n.left.computed) g.open = true; else g.names.add(n.left.property.name); }
    } else if (n.type === 'CallExpression' && n.arguments[0] && (isExports(n.arguments[0]) || n.arguments[0].name === 'exports') && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Object' && n.callee.property.name === 'assign') n.arguments.slice(1).forEach(pour);
    else if (isExports(n) && !(up.type === 'CallExpression' && up.arguments[0] === n && up.callee.type === 'MemberExpression' && up.callee.object.name === 'Object' && up.callee.property.name === 'assign') && !(up.type === 'MemberExpression' && up.object === n) && !(up.type === 'AssignmentExpression' && up.left === n)) g.open = true; // (handed to something, that may add to it)
    else if (n.type === 'ExportAllDeclaration') g.open = true;
    else if (n.type === 'ExportDefaultDeclaration') g.names.add('default');
    else if (n.type === 'ExportNamedDeclaration') {
      for (const s of n.specifiers) g.names.add(s.exported.name || s.exported.value);
      if (n.declaration) for (const v of r.sm.getDeclaredVariables(n.declaration)) g.names.add(v.name);
    }
  }
  if (!any) g.open = true;
  return g;
}
const BUILTIN = new Set(builtinModules);
const giving = (f, name) => {
  const b = name.replace(/^node:/, '');
  if (BUILTIN.has(b)) { const m = require(b); return { has: (n) => n in m, of: name }; }
  const t = find(f, name);
  if (t === null) return null;
  if (t === '') return { has: () => true, none: true };
  const g = gives(t);
  return g.open ? null : { has: (n) => g.names.has(n) || n in Object.prototype, of: t, g };
};

/* ---------- Every file by itself, and what it takes from the others ---------- */
const inside = (x, n) => n.range[0] <= x.range[0] && n.range[1] >= x.range[1];
const MAIN = files.filter((f) => /^src\//.test(f)).map(read).filter(Boolean).flatMap((r) => [...r.onWindow]); // (what one of them puts there, all have)
const adds = []; // X.name = … on what another file gives: that makes it, for everyone
const takes = [];
for (const f of files) {
  const r = read(f);
  if (!r) continue;
  if (!onPages.has(f)) {
    const page = /^(ui|phone|templates\/app\/page)\//.test(f) || /preload\.js$/.test(f), has = f === 'relay/phone/sw.js' ? WORKER : page ? new Set([...PAGE, ...NODE, ...EXPOSED, ...r.onWindow]) : new Set([...NODE, ...MAIN]);
    // A function that's sent to a page (executeJavaScript) is written among the others: it has the page's names.
    const sent = page ? [] : r.all.filter(([n]) => /Function/.test(n.type) && r.loose.some((x) => /^(document|window)$/.test(x.identifier.name) && inside(x.identifier, n))).map(([n]) => n);
    missing(r, (n, x) => has.has(n) || (PAGE.has(n) && sent.some((s) => inside(x, s))), '');
  }
  const take = (src, node, n) => takes.push({ f, src, node, n });
  for (const [n, up] of r.all) {
    const src = need(n);
    if (src !== null) {
      const g = giving(f, src);
      if (g && g.none) say(f, n, `there is no file ${src}`);
      if (up.type === 'MemberExpression' && up.object === n && !up.computed) take(src, up.property, up.property.name);
      if (up.type === 'VariableDeclarator' && up.init === n && up.id.type === 'ObjectPattern') for (const p of up.id.properties) if (p.type === 'Property' && !p.computed) take(src, p, p.key.name || p.key.value);
    } else if (n.type === 'ImportDeclaration') {
      const g = giving(f, n.source.value);
      if (g && g.none && !/^\.\/(marked|turndown|turndown-gfm|mediabunny)\.js$/.test(n.source.value)) say(f, n, `there is no file ${n.source.value}`);
      for (const s of n.specifiers) if (s.type === 'ImportSpecifier') take(n.source.value, s, s.imported.name || s.imported.value); else if (s.type === 'ImportDefaultSpecifier') take(n.source.value, s, 'default');
    }
  }
  // crypto without its require is the browser's, which Node has too: it has none of what we use of Node's.
  if (/^(src|bin|relay|scripts|server)\//.test(f)) for (const x of r.loose) {
    const [n] = (x.identifier.name === 'crypto' && r.members.get(x.identifier)) || [];
    if (n && !(n.property.name in globalThis.crypto)) say(f, n, `crypto.${n.property.name}: crypto isn't required here`);
  }
  // let x; that's read and never gets a value. (At the top of a page's script, another one may give it.)
  for (const sc of r.sm.scopes) for (const v of sc.variables) {
    const d = v.defs[0];
    if (d && v.defs.length === 1 && d.type === 'Variable' && !d.node.init && v.references.length && !v.references.some((x) => x.isWrite()) && !(sc === r.sm.globalScope && onPages.has(f))) say(f, v.references[0].identifier, `${v.name} never gets a value`);
  }
  // const X = require('./x'), import * as X: each X.name.
  for (const sc of r.sm.scopes) for (const v of sc.variables) {
    if (v.defs.length !== 1) continue;
    const d = v.defs[0], w = v.references.filter((x) => x.isWrite()), from = w.map((x) => need(x.writeExpr)); // (also: let X; … X = require('./x'))
    const src = d.type === 'Variable' && d.node.id.type === 'Identifier' ? (from.every((x) => x === from[0]) ? from[0] : null) : d.type === 'ImportBinding' && d.node.type === 'ImportNamespaceSpecifier' ? d.parent.source.value : null;
    if (src === null || src === undefined) continue;
    for (const x of v.references) {
      const [n, up] = r.members.get(x.identifier) || [];
      if (!n) continue;
      if (up.type === 'AssignmentExpression' && up.left === n) adds.push({ f, src, n: n.property.name }); else take(src, n.property, n.property.name);
    }
  }
}
for (const a of adds) { const g = giving(a.f, a.src); if (g && g.g) g.g.names.add(a.n); }
for (const t of takes) { const g = giving(t.f, t.src); if (g && !g.has(t.n)) say(t.f, t.node, `${t.n} isn't given by ${g.of}`); }

if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
