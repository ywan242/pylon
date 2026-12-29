'use strict';
// May a sandboxed command run that Claude Code would ask the user about? (Its PermissionRequest hook, by
// bin/pyl.js.) Nobody answers in a Pylon task, so what isn't a yes here is refused. It asks for three reasons and
// doesn't say which: it can't take the command apart (yes: the sandbox is the boundary), the command deletes the
// home folder or a system folder (no: the sandbox lets an agent write at home, so it wouldn't stop that), or a rule
// of the user's own says ask (no: that's theirs). So the command is looked at here. This is against accidents, a
// variable that's empty or a ~ too many; not against a program that means harm: the sandbox is.
const fs = require('fs');
const os = require('os');
const path = require('path');

const GT = '\x02'; // a > or < inside quotes: mostly text ("=>"), not where output goes
const IN = '\x01'; // a space or separator inside quotes: parts words, doesn't end the command
// Without its quotes and backslashes: 'r'm is rm.
function bare(cmd) {
  let q = '', out = '';
  const s = String(cmd).replace(/\\\r?\n/g, ' ');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && q !== "'") { const n = s[++i] || ''; out += /[\s;&|()]/.test(n) ? IN : /[<>]/.test(n) ? GT : n; continue; }
    if (!q && c === '$' && /["']/.test(s[i + 1] || '')) continue; // $'rm'
    if (q ? c === q : c === '"' || c === "'") { q = q ? '' : c; continue; }
    out += q && /[\s;&|()]/.test(c) ? IN : q && /[<>]/.test(c) ? GT : c;
  }
  return out;
}
// What follows a command's name, without where its output goes (2>&1, &>log): what comes after that is still a word of it.
// Only here, once the command is found: taken out of the whole text, it could take a command along.
const noOut = (s) => s.replace(/(?:\d*|&)(?:>>?|<)[&|]?[ \t]*[^\s;&|()<>\x01\x02]+/g, ' ').replace(/\d*\x02+(?:\x01\d|\x01?\/dev\/null)(?=[\s\x01]|$)/g, ' ');

// Is deleting this word surely something small? Two folders deep at home (five in Pylon's folder, where four is all of
// an agent's; in Library a cache), one in a folder for temporary files, two on another disk; a word with a variable in it (but for HOME, TMPDIR and PWD) could be anything.
function small(word, o, inside) {
  const at = { HOME: o.home, TMPDIR: o.tmp, PWD: o.moves ? '' : o.cwd };
  let unknown = false;
  let w = word.replace(/\$(?:\{(\w+)\}|(\w+))/g, (m, a, b) => { const v = at[a || b]; if (!v || o.sets.has(a || b)) unknown = true; return v || ''; });
  if (unknown) return false;
  if (w === '~' || w.startsWith('~/')) w = o.home + w.slice(1);
  if (!/^[\p{L}\p{N}_.\/+@%,:=*-]+$/u.test(w)) return false;
  if (!w.startsWith('/')) { if (o.moves) return false; w = path.join(o.cwd, w); }
  const parts = path.normalize(w).split('/').filter(Boolean);
  // From the first * on: a name with more in it (*.png) is one thing in its folder, a bare * is the whole folder.
  const star = parts.findIndex((p) => p.includes('*'));
  if (star >= 0) parts.splice(/[^*.]/.test(parts[star]) ? star + 1 : star);
  if (inside) parts.push('x'); // (only some of what's in it)
  const shallow = (p) => {
    const deep = (root, n) => p.startsWith(root + '/') && p.slice(root.length + 1).split('/').length >= n;
    const at = (d) => p === o.home + d || p.startsWith(o.home + d + '/');
    const own = at('/Library') ? deep(o.home + '/Library/Caches', 1) : deep(o.home, at('/Pylon') ? 5 : 2);
    return !(own || deep('/tmp', 1) || deep('/private/tmp', 1) || deep('/var/folders', 4) || deep('/private/var/folders', 4) || deep('/Volumes', 3));
  };
  // Where its folder really is, too: a link may lead home. (The last part may be a link itself: that alone goes.)
  const whole = star >= 0 || /\/\.?$/.test(w), p = '/' + parts.join('/');
  const real = (d) => { try { return fs.realpathSync(d); } catch (e) { return d === '/' ? d : path.join(real(path.dirname(d)), path.basename(d)); } };
  return !shallow(p) && !shallow(whole ? real(p) : path.join(real(path.dirname(p)), path.basename(p)));
}

// The first thing it deletes that isn't surely small, or ''.
function wide(cmd, { cwd, home = os.homedir(), tmp = process.env.TMPDIR || '' } = {}) {
  const s = bare(cmd);
  const E = `[\\s;&|(){}\`${IN}]`;
  const o = { cwd: cwd || '/', home, tmp: tmp.replace(/\/+$/, ''), moves: new RegExp(`(?:^|${E})(?:cd|chdir|pushd|popd|ln)(?:$|${E})|(?:^|${E})env\\b[^;\\n]*\\s(?:-C|--chdir)`).test(s), sets: new Set(['HOME', 'TMPDIR', 'PWD'].filter((n) => new RegExp(`(?:^|[^\\w$])${n}=|(?:for|read|unset)\\b[^;\\n]*\\b${n}\\b`).test(s))) };
  const re = new RegExp(`(^|${E}|[=/])(rm|rmdir|unlink|find)(?=$|${E})`, 'gi');
  for (let m; (m = re.exec(s));) {
    const name = m[2].toLowerCase(); // (macOS runs RM too)
    const start = m.index + m[1].length;
    const before = s.slice(0, start).split(/[;&|\n`(){}]/).pop();
    const rest = noOut(s.slice(start + name.length)).split(/[;&|\n)]/)[0]; // (a ` stays in its word, which then isn't small)
    const words = rest.split(new RegExp(`[\\s${IN}]+`)).filter(Boolean);
    if (name === 'find') {
      if (!words.includes('-delete')) continue;
      const l = words.slice(Math.max(0, words.findIndex((w) => !/^-(?:[EHLPXdsxf]+|O\d)$/.test(w)))); // its options, then its folders, then what to look for
      const n = l.findIndex((w) => /^[-!(]/.test(w)), tests = l.slice(n);
      const some = tests.some((w, i) => /^-i?(?:name|path|regex)$/.test(w) && /[^*?.\/]/.test(tests[i + 1] || '')) && !tests.some((w) => /^(?:-o|-or|-not|!)$/.test(w));
      const bad = (n ? l.slice(0, n) : ['.']).find((w) => !small(w, o, some));
      if (bad) return `find ${bad} -delete`;
      continue;
    }
    if (/\b(?:git|docker|podman|npm|pnpm)\s+$/.test(before)) continue; // git rm: another rm
    if (m[1] === '=') return `a variable that says ${name}`;
    if (/\b(?:xargs|parallel)\b/.test(before)) return `${name} by xargs`;
    const bad = words.filter((w) => !/^-[\w-]*$/.test(w)).find((w) => !small(w, o));
    if (bad) return `${name} ${bad}`;
  }
  return '';
}

// Does a rule of the user's own ask about this command? Where a rule's words are anywhere in it, yes.
function asked(cmd, { cwd, env = process.env } = {}) {
  const s = bare(cmd).replace(new RegExp(IN, 'g'), ' ').replace(new RegExp(GT, 'g'), '>');
  const own = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const dirs = [...new Set([cwd, env.CLAUDE_PROJECT_DIR].filter(Boolean))];
  const files = [path.join(own, 'settings.json'), process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json' : '/etc/claude-code/managed-settings.json', ...dirs.flatMap((d) => ['settings.json', 'settings.local.json'].map((f) => path.join(d, '.claude', f)))];
  return files.some((f) => {
    let ask;
    try { ask = JSON.parse(fs.readFileSync(f, 'utf8')).permissions.ask; } catch (e) { return false; } // none, or not readable: Claude Code has no rule from it either
    return Array.isArray(ask) && ask.some((r) => { const m = /^Bash(?:\((.*)\))?$/s.exec(String(r)); return m && s.includes((m[1] || '').split(/:?\*/)[0].trim()); });
  });
}

module.exports = { wide, asked };
