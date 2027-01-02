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

// What a shell's file runs more of than home-closed.js's named() sees: all in a folder (for f in ~/.zshrc.d/*, when it runs each;
// not ~/projects/*/env.sh, which would close all of ~/projects), and what starts many of its own (oh-my-zsh and the like: its folder). at: the file it names, '' for the file's text itself.
const MANY = /\/(oh-my-zsh\.sh|oh-my-bash\.sh|bash_it\.sh|antigen\.zsh|antidote\.zsh|zinit\.zsh|\.?zprezto\/init\.zsh)$/;
const folderOf = (at) => (MANY.test(at) && path.dirname(at) !== home() ? [path.dirname(at)] : []);
function loops(text, told) {
  const out = [];
  for (const m of text.matchAll(/(?:^|[\s;])for[ \t]+(\w+)[ \t]*(?:in\b|\()([^;\n)]*)/gm)) if (new RegExp(`(?:\\.|source)[ \\t]+["']?\\$\\{?${m[1]}\\b`).test(text.slice(m.index, m.index + 600))) for (const w of m[2].match(/(?:"[^"\n]*"|'[^'\n]*'|[^\s"'])+/g) || []) {
    const s = w.replace(/["']/g, ''), i = s.search(/[*?[]/), d = i > 0 && !s.includes('/', i) && told(s.slice(0, s.lastIndexOf('/', i)), text);
    if (d) out.push(d);
  }
  return out;
}

module.exports = { paths, moved, loops, folderOf, fold, way };
