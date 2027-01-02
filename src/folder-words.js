'use strict';
// What the folder an agent on Claude Code starts in says to it: CLAUDE.md, CLAUDE.local.md and .claude/rules, there and in the
// folders above, and the skills, commands and subagents kept there. Claude Code would read them itself, but with them comes what
// runs: a hook, a key helper or a variable in .claude/settings.json, a hook in a skill. That runs beside Claude Code, outside
// the sandbox of its commands, and any agent may write in another's folder. So it's started with the user's own settings only
// (--setting-sources user, src/claude.js), and the words come from here. Nothing here runs anything.
//
// Only a file that's really there counts: a link to one of another folder would show what's closed to this agent. (A link
// beside it is usual: CLAUDE.md → AGENTS.md.) Swapped for a link just as it's read, it's src/guard.js that refuses it.
//
// Pylon itself reads this, and any agent may have written it: so nothing here may take long, whatever it says. No pattern
// that goes back over what it read (a RegExp made from a rule held all of Pylon up), and a limit to each count.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { real, within } = require('./keep');

// All of it together, in bytes: more would be paid for with every step, and Linux takes no argument over 128 KB, so a long
// file would keep the agent from starting. A longer one is named, to be read. NAMES: and so much for those names.
// FILES: how many are looked at for one start or step. GLOBS: signs of its rules' patterns, together.
const MOST = 40000, NAMES = 4000, FILES = 200, GLOBS = 20000;
const own = () => real(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')); // the user's own: Claude Code reads those itself

// root: where it may lead (an import); else only to one beside it.
function text(file, root) {
  try {
    const to = real(file), s = fs.statSync(to);
    if (!s.isFile() || s.nlink > 1 || !(root ? within(to, root) : path.dirname(to) === real(path.dirname(file)) && (to === path.join(real(path.dirname(file)), path.basename(file)) || /\.md$/i.test(to)))) return null;
    if (s.size > 1e6) return ' '.repeat(MOST + 1); // (only named: whole, below)
    const t = fs.readFileSync(to, 'utf8');
    return t.includes('\0') ? null : t;
  } catch (e) { return null; }
}
// The .md files in a folder and those in it, by name; no links.
function under(dir) {
  const out = []; let most = FILES * 10;
  const look = (d) => {
    let l = []; try { l = real(d) === path.join(real(path.dirname(d)), path.basename(d)) ? fs.readdirSync(d, { withFileTypes: true }) : []; } catch (e) { return; }
    for (const e of l.sort((a, b) => (a.name < b.name ? -1 : 1))) { if (out.length >= FILES || most-- <= 0) return; if (e.isDirectory()) look(path.join(d, e.name)); else if (/\.md$/i.test(e.name)) out.push(path.join(d, e.name)); }
  };
  look(dir);
  return out;
}
// At each comma that's in no { }.
function commas(s) {
  const out = ['']; let deep = 0;
  for (const c of s) { if (c === '{') deep++; else if (c === '}' && deep) deep--; if (c === ',' && !deep) out.push(''); else out[out.length - 1] += c; }
  return out;
}
// Without the comments (<!-- -->) that have their lines to themselves.
function said(t) {
  let out = '', at = 0;
  for (let i = t.startsWith('<!--') ? 0 : t.indexOf('\n<!--') + 1 || -1; i >= 0;) {
    const end = t.indexOf('-->', i), nl = end < 0 ? -1 : t.indexOf('\n', end), stop = nl < 0 ? t.length : nl;
    if (end < 0) break;
    if (!t.slice(end + 3, stop).trim()) { out += t.slice(at, i); at = stop; }
    i = t.indexOf('\n<!--', stop) + 1 || -1;
  }
  return (out + t.slice(at)).trim();
}
// Its heading (---) apart: { head: { name, description, paths … }, body }. Only plain lines and lists of it.
function parts(t) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(t), head = {};
  let k = '';
  for (const l of m ? m[1].split(/\r?\n/) : []) {
    const a = /^([\w-]+):\s*(.*)$/.exec(l), b = /^\s*-\s+(.+)$/.exec(l), bare = (s) => s.trim().replace(/^(["'])(.*)\1$/, '$2');
    if (a) { k = a[1]; head[k] = /^\[.*\]$/.test(a[2]) ? commas(a[2].slice(1, -1)).map(bare) : bare(a[2]); } else if (b && k && (!head[k] || Array.isArray(head[k]))) head[k] = (head[k] || []).concat(bare(b[1]));
  }
  return { head, body: said(m ? t.slice(m[0].length) : t) };
}
const globs = (p) => [].concat(p || []).flatMap((x) => commas(String(x))).map((x) => x.trim()).filter(Boolean);
// {a,b} as patterns of their own.
function spread(glob) {
  const out = [], on = [glob];
  while (on.length && out.length + on.length <= 100) {
    const g = on.pop(), b = g.indexOf('}'), a = b < 0 ? -1 : g.lastIndexOf('{', b);
    if (a < 0) out.push(g); else for (const x of g.slice(a + 1, b).split(',').slice(0, 100)) on.push(g.slice(0, a) + x + g.slice(b + 1));
  }
  return out;
}
// Does the pattern name this file, or a folder it's in? Sign by sign, with every place in the pattern it may be at by then
// (at): as long as the one times the other, never more. left: how many signs of patterns may still be looked at.
function fits(glob, rel, left) {
  return glob.length <= 1000 && spread(glob.replace(/^\.?\//, '').replace(/\/$/, '')).some((g) => {
    const w = (g.includes('/') ? g : '**/' + g).match(/\*\*\/|\*\*|[^]/g) || [], n = w.length;
    if ((left.globs -= n) < 0) return false;
    let at = new Uint8Array(n + 1), deep = new Uint8Array(n + 1); // deep: inside what a **/ stands for, up to its next /
    const on = () => { for (let i = 0; i < n; i++) if (at[i] && /^\*/.test(w[i])) at[i + 1] = 1; };
    at[0] = 1; on();
    for (const c of rel) {
      if (at[n] && c === '/') return true;
      const a = new Uint8Array(n + 1), d = new Uint8Array(n + 1);
      for (let i = 0; i < n; i++) {
        if (w[i] === '**/') { if (at[i] || deep[i]) { d[i] = 1; if (c === '/') a[i + 1] = 1; } } else if (!at[i]) continue;
        else if (w[i] === '**' || (w[i] === '*' && c !== '/')) a[i] = 1; else if (w[i] !== '*' && (w[i] === c || (w[i] === '?' && c !== '/'))) a[i + 1] = 1;
      }
      at = a; deep = d; on();
    }
    return !!at[n];
  });
}
// A file, and what it takes in (@other.md), from the folder the agent starts in only. x: what one start or step has looked at.
const look = () => ({ seen: new Set(), files: FILES, globs: GLOBS });
function whole(file, cwd, x, root, deep = 0) {
  if (x.files <= 0) return [];
  const to = real(file), t = x.seen.has(to) ? null : text(file, root);
  if (root || t !== null) x.files--;
  if (t === null) return [];
  x.seen.add(to);
  if (Buffer.byteLength(t) > MOST) return [{ file, long: true, paths: globs(parts(t.slice(0, NAMES)).head.paths) }];
  const { head, body } = parts(t), out = body ? [{ file, body, paths: globs(head.paths) }] : [];
  if (deep < 5) for (const m of body.replace(/```[\s\S]*?```|`[^`\n]*`/g, '').matchAll(/(?:^|\s)@((?:[^\s\\]|\\ )+)/g)) { if (x.files <= 0) break; out.push(...whole(path.resolve(path.dirname(file), m[1].replace(/\\ /g, ' ').replace(/^~(?=\/)/, os.homedir())), cwd, x, real(cwd), deep + 1)); }
  return out;
}
// What one folder says: in the order Claude Code reads it.
const says = (dir, cwd, x) => [path.join(dir, 'CLAUDE.md'), ...(real(path.join(dir, '.claude')) === own() ? [] : [path.join(dir, '.claude', 'CLAUDE.md'), ...under(path.join(dir, '.claude', 'rules'))]), path.join(dir, 'CLAUDE.local.md')].flatMap((f) => whole(f, cwd, x));
const named = (x) => `${x.file} is too long to stand here: read it before you begin.`, shown = (x) => `${x.file} says:\n\n${x.body}`;
function all(l) {
  let most = MOST, names = NAMES, more = 0;
  const out = l.map((x) => { const n = x.long ? Infinity : Buffer.byteLength(shown(x)); if (n <= most) { most -= n; return shown(x); } names -= Buffer.byteLength(named(x)); if (names < 0) more++; return names < 0 ? '' : named(x); }).filter(Boolean);
  return out.concat(more ? `${more} more are in the same folders (CLAUDE.md, .claude/rules): look there before you begin.` : []).join('\n\n');
}
// alone: only its own folder counts, not those above (one that changes Pylon: any agent may write there).
const chain = (cwd, alone) => { const l = [path.resolve(cwd)]; while (!alone && path.dirname(l[0]) !== l[0]) l.unshift(path.dirname(l[0])); return l; };

// For its instructions, as it starts. tools: it has Claude Code's Skill and subagents now.
function start(cwd, { alone, tools } = {}) {
  const x = look(), dirs = chain(cwd, alone), l = dirs.flatMap((d) => says(d, cwd, x)).filter((x) => !x.paths.length);
  return [l.length ? `The folder you start in, or one above it, has instructions for who works there. Follow them:\n\n${all(l)}` : '', tools ? skills(dirs) : ''].filter(Boolean).join('\n\n');
}
function skills(dirs) {
  const l = dirs.filter((d) => real(path.join(d, '.claude')) !== own()).flatMap((d) => ['skills', 'commands', 'agents'].flatMap((k) => {
    const at = path.join(d, '.claude', k);
    return under(at).filter((f) => k !== 'skills' || (path.basename(f) === 'SKILL.md' && path.dirname(path.dirname(f)) === at)).map((f) => {
      const t = text(f), { head, body } = parts((t || '').slice(0, MOST)), name = typeof head.name === 'string' && head.name ? head.name : path.basename(k === 'skills' ? path.dirname(f) : f, '.md');
      return t === null ? '' : `- ${name.slice(0, 60)} (${k.slice(0, -1)}): ${String(head.description || body.split('\n')[0]).slice(0, 100)}: ${f}`;
    }).filter(Boolean);
  })).slice(0, 50);
  return l.length ? `Skills, commands and subagents kept in this folder, as files. When one is asked for, by name or as /name, read its file and do as it says (a command in it after ! you run yourself); a subagent's is what you tell the one you start:\n${l.join('\n')}` : '';
}
// For a file it just read or changed: what the folders on the way to it say, and the rules for such files. told: what it had.
// room: how many signs go along with this step. What doesn't fit isn't told yet: it comes with the next such step.
const ONE = 7000;
function near(cwd, file, told, { alone, room = ONE + 1500 } = {}) {
  const at = path.resolve(file), dirs = [], head = '[Instructions for where that file is. Follow them there:]', x = look();
  if (!within(real(path.dirname(at)), real(cwd))) return '';
  for (let d = path.dirname(at); d !== path.resolve(cwd) && within(d, cwd); d = path.dirname(d)) dirs.unshift(d);
  const l = dirs.slice().reverse().concat(chain(cwd, alone).reverse()).flatMap((d) => says(d, cwd, x).filter((y) => !told.has(y.file) && y.file !== at && (y.paths.length ? y.paths.some((g) => fits(g, path.relative(d, at), x)) : dirs.includes(d))));
  const out = [];
  room -= head.length;
  for (const y of l) { const t = y.long || y.body.length > ONE ? named(y) : shown(y); if (t.length + 2 > room) break; room -= t.length + 2; told.add(y.file); out.push(t); }
  return out.length ? [head, ...out].join('\n\n') : '';
}

module.exports = { start, near };
