'use strict';
// Where a command line writes: the files after a > and after tee, as they're written there. Only where the shell itself
// would: not in quotes, a comment or the text of a << (a README that says echo x >> ~/.zshrc, ssh box "echo x >> ~/.zshrc").
// It only chooses words for an agent (home-closed.js), and the sandbox refuses the real ones anyway: in doubt, nothing.

// From just after a quote that opens (or a $( inside one) to just after the one that closes it. In $'…' a \ goes before one that doesn't.
function past(s, i, end, ansi) {
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === end) return i + 1;
    if (end === "'") { if (ansi && c === '\\') i++; continue; }
    if (c === '\\') i++;
    else if (c === '$' && s[i + 1] === '(') i = past(s, i + 2, ')') - 1;
    else if (c === '`' && end !== '`') i = past(s, i + 1, '`') - 1;
    else if (end !== '"' && (c === '"' || c === "'")) i = past(s, i + 1, c) - 1;
    else if (end === ')' && c === '(') i = past(s, i + 1, ')') - 1;
  }
  return i;
}
// One word of it, from i: its text without the quotes, '' when what's in them isn't to be taken as it stands ("~/x", '$HOME/x').
function word(s, i) {
  let text = '', plain = true;
  while (i < s.length && !/[\s;&|<>()`]/.test(s[i])) {
    const c = s[i];
    if (c === '$' && s[i + 1] === "'") { plain = false; i = past(s, i + 2, "'", true); } else if (c === '"' || c === "'") {
      const to = past(s, i + 1, c), in_ = s.slice(i + 1, to - 1);
      if ((!text && in_[0] === '~') || (c === "'" ? /\$/ : /[\\`]|\$\(/).test(in_)) plain = false;
      text += in_; i = to;
    } else if (c === '\\') { text += s[i + 1] || ''; if (/[$~]/.test(s[i + 1] || '')) plain = false; i += 2; } else if (c === '$' && s[i + 1] === '(') { plain = false; i = past(s, i + 2, ')'); } else { text += c; i++; }
  }
  return { text: plain ? text : '', i };
}
const blank = (s, i) => { while (s[i] === ' ' || s[i] === '\t') i++; return i; };

function writes(command) {
  const s = String(command || '').replace(/\\\n/g, ''), out = [], texts = [];
  let first = true; // (at a command's first word)
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\n') {
      i++; first = true;
      // The texts of the << on this line: each to a line with its own word.
      for (const t of texts.splice(0)) for (let on = true; on && i < s.length;) { const e = s.indexOf('\n', i), l = s.slice(i, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 1; on = (t.tabs ? l.replace(/^\t+/, '') : l) !== t.end; }
    } else if (c === ' ' || c === '\t') i++;
    else if (c === '#' && (!i || /[\s;&|(]/.test(s[i - 1]))) { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e; } else if (c === '<' && s[i + 1] === '<') {
      if (s[i + 2] === '<') { i += 3; continue; }
      const tabs = s[i + 2] === '-', from = blank(s, i + (tabs ? 3 : 2)), w = word(s, from);
      texts.push({ tabs, end: s.slice(from, w.i).replace(/["'\\]/g, '') }); i = w.i;
    } else if (c === '>') {
      i++;
      if (s[i] === '>') i++;
      if (s[i] === '(') continue; // (a command's, not a file)
      if (s[i] === '|' || s[i] === '&' || s[i] === '!') i++;
      const w = word(s, blank(s, i)); if (w.text) out.push(w.text);
      i = Math.max(w.i, i);
    } else if (/[;&|(){}`<]/.test(c)) { first = c !== '<'; i++; } else {
      const w = word(s, i), tee = first && w.text === 'tee'; i = Math.max(w.i, i + 1); first = first && /^(then|do|else|sudo|command|time|!|\w+=.*)$/.test(w.text);
      if (tee) for (i = blank(s, i); i < s.length && !/[\s;&|<>()`#]/.test(s[i]); i = blank(s, i)) { const f = word(s, i); if (f.text && f.text[0] !== '-') out.push(f.text); i = Math.max(f.i, i + 1); }
    }
  }
  return out;
}

module.exports = { writes };
