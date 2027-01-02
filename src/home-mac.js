'use strict';
// The home folder's closed files (home-closed.js) as a Mac's sandbox takes them: by path, there or not, and nothing is made
// or moved. macOS itself sees to another case (~/.ZSHRC), another way there (/System/Volumes/Data/…) and a hard link.
const fs = require('fs');
const os = require('os');
const path = require('path');
const KEEP = require('./keep');

const home = () => os.homedir();
const there = (p) => { try { return fs.lstatSync(p); } catch (e) { return null; } };
// Two names a Mac's disk takes for one: also ſ for s, and ﬁ for fi.
const fold = (p) => String(p).normalize('NFC').toLowerCase().toUpperCase();

// Where it leads, and each link on the way: those could be given to another.
function way(p) {
  const links = [];
  let at = '/', rest = p.split('/').filter(Boolean);
  while (rest.length) {
    const x = path.join(at, rest.shift()), s = there(x);
    if (!s || !s.isSymbolicLink() || links.length > 40) { at = x; continue; }
    links.push(x);
    rest = path.resolve(at, fs.readlinkSync(x)).split('/').filter(Boolean).concat(rest); at = '/';
  }
  return { end: at, links };
}
// → { shut: closed with all in it, names: only that name: a link on the way, or the outermost folder that isn't there }.
// That folder can't be made either: an agent could make it elsewhere, with a file of these in it, and give it that name.
function paths(list) {
  const shut = new Set(), names = new Set(), base = KEEP.real(home());
  for (const p of list) {
    const w = way(p.startsWith(home() + '/') ? path.join(base, path.relative(home(), p)) : p);
    shut.add(w.end);
    for (const l of w.links) names.add(l);
    let top = '';
    for (let d = path.dirname(w.end); d !== '/' && !there(d); d = path.dirname(d)) top = d;
    if (top) names.add(top);
  }
  return { shut: [...shut], names: [...names] };
}

// The person's own place for these, when they gave one (env: their login shell's).
const MOVED = { '.config': 'XDG_CONFIG_HOME', '.claude': 'CLAUDE_CONFIG_DIR', '.codex': 'CODEX_HOME' };
const ofZsh = /^\.z(shenv|profile|shrc|login|logout|compdump|sh_sessions)/;
function moved(list, env, zdot) {
  const out = [];
  for (const at of list) {
    const [top, ...rest] = at.split('/'), d = rest.length && env[MOVED[top]];
    if (d && path.isAbsolute(d)) out.push(path.join(d, ...rest));
    if (at === '.claude.json' && env.CLAUDE_CONFIG_DIR) out.push(path.join(env.CLAUDE_CONFIG_DIR, at));
    if (ofZsh.test(at)) for (const z of [env.ZDOTDIR, zdot]) if (z && path.isAbsolute(z)) out.push(path.join(z, at));
  }
  for (const d of new Set([home(), env.ZDOTDIR, zdot].filter(Boolean))) try { out.push(...fs.readdirSync(d).filter((n) => /^\.zcompdump/i.test(n)).map((n) => path.join(d, n))); } catch (e) { /* not there */ }
  return out;
}

// What starts many of its own (oh-my-zsh and the like): its folder. at: the file a shell's file names.
const MANY = /\/(oh-my-zsh\.sh|oh-my-bash\.sh|bash_it\.sh|antigen\.zsh|antidote\.zsh|zinit\.zsh|\.?zprezto\/init\.zsh)$/;
const folderOf = (at) => (MANY.test(at) && path.dirname(at) !== home() ? [path.dirname(at)] : []);

// The folders agents and their AIs write in all day: never closed whole.
const WIDE = ['', '.config', '.local', '.local/share', '.local/state', '.cache', '.claude', '.codex', '.gemini', '.gemini/config', '.gemini/antigravity-cli', 'Library', 'Library/Application Support'];
function wide(d, env) {
  const r = fold(KEEP.real(d)), l = WIDE.map((n) => path.join(home(), n)).concat(Object.values(MOVED).map((n) => env[n]).filter((p) => p && path.isAbsolute(p)));
  return l.some((p) => { const q = fold(KEEP.real(p)); return q === r || q.startsWith(r + '/'); });
}
// The files there now that a pattern finds in folder d, as the shell would: one level for each *, and for ** none or one. This
// runs before every agent's start, so it looks at LOOK names a level and takes FOUND files at most. An agent gains nothing by
// making more than that: one it makes itself is open anyway.
const LOOK = 1000, FOUND = 200;
function found(d, pattern) {
  const parts = pattern.split('/').filter(Boolean);
  let at = [d];
  parts.forEach((part, n) => {
    if (!/[*?[]/.test(part)) { at = at.map((a) => path.join(a, part)); return; }
    const as = new RegExp(`^${part.replace(/\[[^\]]+\]|[*?]|[.+^${}()|[\]\\]/g, (m) => (m === '*' ? '.*' : m === '?' || m.length > 1 ? '.' : '\\' + m))}$`), out = part === '**' ? [...at] : [];
    for (const a of at) {
      if (out.length >= LOOK) break;
      try { for (const e of fs.readdirSync(a, { withFileTypes: true })) if (as.test(e.name) && (e.name[0] !== '.' || part[0] === '.') && (n === parts.length - 1 || e.isDirectory() || e.isSymbolicLink())) out.push(path.join(a, e.name)); } catch (e) { /* no folder */ }
    }
    at = out.slice(0, LOOK);
  });
  // (A link that leads nowhere too: what it leads to could be made.)
  return at.filter((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return !!there(p); } }).slice(0, FOUND);
}
// ~/.{path,extra} as the shell takes it: each of them, NAMES at most.
const NAMES = 200, BRACE = /(?<!\$)\{((?:\$\{[^{}]*\}|[^{},])*,(?:\$\{[^{}]*\}|[^{}])*)\}/;
function braces(s, out = []) {
  const m = s.length < 5000 && BRACE.exec(s);
  if (!m) out.push(s);
  else for (const x of m[1].split(',')) if (out.length < NAMES) braces(s.slice(0, m.index) + x + s.slice(m.index + m[0].length), out);
  return out;
}
// One named so is closed there or not, but no folder is, nor one of the wide ones that isn't there yet.
function byName(p, env) {
  let top = p;
  while (!there(path.dirname(top))) top = path.dirname(top);
  try { if (fs.statSync(p).isDirectory()) return []; } catch (e) { /* not there */ }
  return wide(top, env) ? [] : [p, p + '.zwc'];
}
// What a shell's file runs in a loop (for f in ~/.zshrc.d/*, when it runs each): that folder, with what's put there later. For one
// that's wide, or the person's work (~/projects/*/env.sh), only the files there now, and zsh's compiled ones beside them.
function loops(text, told, env) {
  const out = [];
  for (const m of text.matchAll(/(?:^|[\s;])for[ \t]+(\w+)[ \t]*(?:in\b|\()([^;\n)]*)/gm)) if (new RegExp(`(?:\\.|source)[ \\t]+["']?\\$\\{?${m[1]}\\b`).test(text.slice(m.index, m.index + m[0].length + 600))) for (const w of m[2].match(/(?:"[^"\n]*"|'[^'\n]*'|[^\s"'])+/g) || []) for (const s of braces(w.replace(/["']/g, '').replace(/\(.*$/, ''))) {
    const p = s !== w && !/[*?[]|\/$/.test(s) && BRACE.test(w) && told(s, text);
    if (p && p.startsWith(home() + '/')) { out.push(...byName(p, env)); continue; }
    const i = s.search(/[*?[]/), cut = s.lastIndexOf('/', i) + 1, d = i > 0 && cut && told(s.slice(0, cut), text).replace(/(.)\/$/, '$1');
    if (!d || !(d + '/').startsWith(home() + '/')) continue;
    const rest = s.slice(cut), whole = (!rest.includes('/') || rest.includes('**') || path.relative(home(), d)[0] === '.') && !wide(d, env);
    out.push(...(whole ? [d] : found(d, rest).flatMap((p) => [p, p + '.zwc'])));
  }
  return out;
}

module.exports = { paths, moved, loops, folderOf, fold, way };
