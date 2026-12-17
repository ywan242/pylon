'use strict';
// A shell line as it runs, for finding the pyl commands in it: what only stands in quotes or in a
// heredoc (a test's text, a message, a script being written) is not a command, so a "pyl " there
// is blanked out to "pyl·". A command inside $( … ) or ` … ` does run, also within double quotes, and
// so does what sh -c "…" is given. What a pyl command is given stays as it was, its quoted names too.
const kept = new Map(); // line → as it runs (pages ask for the same ones again and again)
function ran(cmd) {
  cmd = String(cmd || '');
  if (!/pyl/.test(cmd)) return cmd;
  let r = kept.get(cmd);
  if (r === undefined) {
    if (kept.size > 4000) kept.clear();
    kept.set(cmd, r = work(cmd));
  }
  return r;
}
function work(s) {
  let out = '';
  const stack = []; // what we're inside: "'", '"', '(' for $( … ), '`'
  const docs = []; // heredocs whose text starts on the next line
  const quoted = () => { const t = stack[stack.length - 1]; return t === "'" || t === '"' || t === "$'"; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i], t = stack[stack.length - 1];
    // sh -c "…": what it's given is a shell line of its own.
    if ((c === '"' || c === "'") && !quoted() && /(?:^|[\s/])(?:ba|z|da)?sh(?:\s+-\w+)*\s+-\w*c\s+$/.test(out.slice(-60))) {
      let e = i + 1;
      while (e < s.length && s[e] !== c) e += c === '"' && s[e] === '\\' ? 2 : 1;
      const inner = s.slice(i + 1, e);
      out += c + (c === '"' ? work(inner.replace(/\\(["\\$`])/g, '$1')) : work(inner)) + (e < s.length ? c : '');
      i = e;
      continue;
    }
    if (c === '\\' && t !== "'" && t !== "$'") { out += c + (s[++i] || ''); continue; }
    if (t === "$'") { if (c === '\\') { out += c + (s[++i] || ''); continue; } if (c === "'") stack.pop(); }
    else if (c === '$' && s[i + 1] === "'" && t !== '"' && t !== "'") { stack.push("$'"); out += "$'"; i++; continue; }
    else if (t === "'") { if (c === "'") stack.pop(); }
    else if (c === "'" && t !== '"') stack.push("'");
    else if (c === '"') { if (t === '"') stack.pop(); else stack.push('"'); }
    else if (c === '$' && s[i + 1] === '(' && s[i + 2] === '(') { const e = s.indexOf('))', i); if (e > 0) { out += s.slice(i, e + 2); i = e + 1; continue; } stack.push('('); out += '$('; i++; continue; }
    else if (c === '$' && s[i + 1] === '(') { stack.push('('); out += '$('; i++; continue; }
    else if (c === '(' && t !== '"') stack.push('(');
    else if (c === ')' && t === '(') stack.pop();
    else if (c === '`') { if (t === '`') stack.pop(); else stack.push('`'); }
    else if (c === '#' && !quoted() && (!i || /[\s;]/.test(s[i - 1]))) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; continue; }
    else if (c === '<' && s[i + 1] === '<' && s[i + 2] !== '<' && s[i - 1] !== '<' && !quoted()) {
      const m = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(s.slice(i, i + 80));
      if (m) { docs.push(m[2]); out += m[0]; i += m[0].length - 1; continue; }
    } else if (c === '\n' && docs.length && !quoted()) {
      out += c;
      while (docs.length) {
        const end = docs.shift();
        for (;;) {
          const n = s.indexOf('\n', i + 1), line = s.slice(i + 1, n < 0 ? s.length : n);
          out += line.replace(/pyl /g, 'pyl·');
          i = n < 0 ? s.length : n;
          if (n >= 0) out += '\n';
          if (n < 0 || line.trim() === end) break;
        }
      }
      continue;
    }
    if (quoted() && c === 'p' && s.startsWith('pyl ', i)) { out += 'pyl·'; i += 3; continue; }
    out += c;
  }
  return out;
}
module.exports = { ran };
