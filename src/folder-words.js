'use strict';
// What the folder an agent on Claude Code starts in says to it: CLAUDE.md, CLAUDE.local.md and .claude/rules, there and in the
// folders above, and the skills, commands and subagents kept there. Claude Code would read them itself, but with them comes what
// runs: a hook, a key helper or a variable in .claude/settings.json, a hook in a skill. That runs beside Claude Code, outside
// the sandbox of its commands, and any agent may write in another's folder. So it's started with the user's own settings only
// (--setting-sources user, src/claude.js), and the words come from here. Nothing here runs anything.
//
// Only a file that's really there counts: a link to one of another folder would show what's closed to this agent. (A link
// beside it is usual: CLAUDE.md → AGENTS.md.)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { real, within } = require('./keep');

// All of it together, in bytes: more would be paid for with every step, and Linux takes no argument over 128 KB, so a long
// file would keep the agent from starting. A longer one is named, to be read.
const MOST = 40000, FILES = 200;
const own = () => real(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')); // the user's own: Claude Code reads those itself

// root: where it may lead (an import); else only to one beside it.
function text(file, root) {
  try {
    const to = real(file), s = fs.statSync(to);
    if (!s.isFile() || s.nlink > 1 || s.size > 1e6 || !(root ? within(to, root) : path.dirname(to) === real(path.dirname(file)) && (to === path.join(real(path.dirname(file)), path.basename(file)) || /\.md$/i.test(to)))) return null;
    const t = fs.readFileSync(to, 'utf8');
    return t.includes('\0') ? null : t;
  } catch (e) { return null; }
}
// The .md files in a folder and those in it, by name; no links.
function under(dir, most = FILES) {
  const out = [], look = (d) => {
    let l = []; try { l = real(d) === path.join(real(path.dirname(d)), path.basename(d)) ? fs.readdirSync(d, { withFileTypes: true }) : []; } catch (e) { return; }
    for (const e of l.sort((a, b) => (a.name < b.name ? -1 : 1))) { if (out.length >= most) return; if (e.isDirectory()) look(path.join(d, e.name)); else if (/\.md$/i.test(e.name)) out.push(path.join(d, e.name)); }
  };
  look(dir);
  return out;
}
// Its heading (---) apart: { head: { name, description, paths … }, body }. Only plain lines and lists of it.
function parts(t) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(t), head = {};
  let k = '';
  for (const l of m ? m[1].split(/\r?\n/) : []) {
    const a = /^([\w-]+):\s*(.*)$/.exec(l), b = /^\s*-\s+(.+)$/.exec(l), bare = (s) => s.trim().replace(/^(["'])(.*)\1$/, '$2');
    if (a) { k = a[1]; head[k] = /^\[.*\]$/.test(a[2]) ? a[2].slice(1, -1).split(/,(?![^{]*\})/).map(bare) : bare(a[2]); } else if (b && k && (!head[k] || Array.isArray(head[k]))) head[k] = (head[k] || []).concat(bare(b[1]));
  }
  return { head, body: (m ? t.slice(m[0].length) : t).replace(/^<!--[\s\S]*?-->[ \t]*$/gm, '').trim() };
}
const globs = (p) => [].concat(p || []).flatMap((x) => String(x).split(/,(?![^{]*\})/)).map((x) => x.trim()).filter(Boolean);
function fits(glob, rel) {
  const re = glob.replace(/^\.?\//, '').replace(/\/$/, '').replace(/\*\*\/|\*\*|\*|\?|\{|\}|,|[.+^$()|[\]\\]/g, (c) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]', '{': '(?:', '}': ')', ',': '|' }[c] || '\\' + c));
  try { return new RegExp(`^(?:${glob.includes('/') ? '' : '(?:.*/)?'}${re})(?:/.*)?$`).test(rel); } catch (e) { return false; }
}
// A file, and what it takes in (@other.md), from the folder the agent starts in only.
function whole(file, cwd, seen, root, deep = 0) {
  const t = seen.has(real(file)) ? null : text(file, root);
  if (t === null) return [];
  seen.add(real(file));
  const { head, body } = parts(t), out = body ? [{ file, body, paths: globs(head.paths) }] : [];
  if (deep < 5) for (const m of body.replace(/```[\s\S]*?```|`[^`\n]*`/g, '').matchAll(/(?:^|\s)@((?:[^\s\\]|\\ )+)/g)) out.push(...whole(path.resolve(path.dirname(file), m[1].replace(/\\ /g, ' ').replace(/^~(?=\/)/, os.homedir())), cwd, seen, real(cwd), deep + 1));
  return out;
}
// What one folder says: in the order Claude Code reads it.
const says = (dir, cwd, seen) => [path.join(dir, 'CLAUDE.md'), ...(real(path.join(dir, '.claude')) === own() ? [] : [path.join(dir, '.claude', 'CLAUDE.md'), ...under(path.join(dir, '.claude', 'rules'))]), path.join(dir, 'CLAUDE.local.md')].flatMap((f) => whole(f, cwd, seen));
const shown = (l, most) => l.map((x) => { const n = Buffer.byteLength(x.body); if (n > most) return `${x.file} is too long to stand here: read it before you begin.`; most -= n; return `${x.file} says:\n\n${x.body}`; }).join('\n\n');
// alone: only its own folder counts, not those above (one that changes Pylon: any agent may write there).
const chain = (cwd, alone) => { const l = [path.resolve(cwd)]; while (!alone && path.dirname(l[0]) !== l[0]) l.unshift(path.dirname(l[0])); return l; };

// For its instructions, as it starts. tools: it has Claude Code's Skill and subagents now.
function start(cwd, { alone, tools } = {}) {
  const seen = new Set(), dirs = chain(cwd, alone), l = dirs.flatMap((d) => says(d, cwd, seen)).filter((x) => !x.paths.length);
  return [l.length ? `The folder you start in, or one above it, has instructions for who works there. Follow them:\n\n${shown(l, MOST)}` : '', tools ? skills(dirs) : ''].filter(Boolean).join('\n\n');
}
function skills(dirs) {
  const l = dirs.filter((d) => real(path.join(d, '.claude')) !== own()).flatMap((d) => ['skills', 'commands', 'agents'].flatMap((k) => {
    const at = path.join(d, '.claude', k);
    return under(at).filter((f) => k !== 'skills' || (path.basename(f) === 'SKILL.md' && path.dirname(path.dirname(f)) === at)).map((f) => {
      const t = text(f), { head, body } = parts(t || ''), name = typeof head.name === 'string' && head.name ? head.name : path.basename(k === 'skills' ? path.dirname(f) : f, '.md');
      return t === null ? '' : `- ${name.slice(0, 60)} (${k.slice(0, -1)}): ${String(head.description || body.split('\n')[0]).slice(0, 100)}: ${f}`;
    }).filter(Boolean);
  })).slice(0, 50);
  return l.length ? `Skills, commands and subagents kept in this folder, as files. When one is asked for, by name or as /name, read its file and do as it says (a command in it after ! you run yourself); a subagent's is what you tell the one you start:\n${l.join('\n')}` : '';
}
// For a file it just read or changed: what the folders on the way to it say, and the rules for such files. told: what it had.
function near(cwd, file, told, { alone, most = 8000 } = {}) {
  const at = path.resolve(file), dirs = [];
  if (!within(real(path.dirname(at)), real(cwd))) return '';
  for (let d = path.dirname(at); d !== path.resolve(cwd) && within(d, cwd); d = path.dirname(d)) dirs.unshift(d);
  const l = chain(cwd, alone).concat(dirs).flatMap((d) => says(d, cwd, new Set()).filter((x) => (x.paths.length ? x.paths.some((g) => fits(g, path.relative(d, at))) : dirs.includes(d)))).filter((x) => !told.has(x.file) && x.file !== at);
  for (const x of l) told.add(x.file);
  return l.length ? `[Instructions for where that file is. Follow them there:]\n\n${shown(l, most)}` : '';
}

module.exports = { start, near };
