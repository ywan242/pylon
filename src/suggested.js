'use strict';
// A command an agent suggested, running in its conversation's own terminal (terminal-main.js, localTermStart): what
// it printed, as it reads on a screen, and whether it waits for the person now.
const ESC = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>78cDEHM]/g;
// What zsh prints after output that didn't end its line: a % and spaces over the rest of it.
const HALF = /(?:\x1b\[[0-9;]*m)*%(?:\x1b\[[0-9;]*m)* {8,}\r \r$/;
// A line drawn over itself (a progress bar) is as it was last.
const plain = (s) => String(s || '').replace(HALF, '').replace(ESC, '').replace(/\r+\n/g, '\n').split('\n').map((l) => {
  let was = '';
  for (const p of l.split('\r')) was = p.length >= was.length ? p : p + was.slice(p.length);
  while (/[^\x08]\x08/.test(was)) was = was.replace(/[^\x08]\x08/g, '');
  return was.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trimEnd();
}).join('\n');
// Its last lines, for a small card.
const tail = (text, n) => String(text || '').replace(/\n{3,}/g, '\n\n').trim().split('\n').slice(-n).map((l) => (l.length > 300 ? l.slice(0, 299) + '…' : l)).join('\n');

// It stands at a question for something secret: what's typed there is for nobody else, shown in the terminal or not.
const SECRET = /(password|passphrase|passcode|\bpin\b|token|secret|api.?key|(verification|one-time|security|login|auth\w*) code)[^\n]*[:?>]$/i;
const secret = (raw) => SECRET.test(plain(String(raw).slice(-2000)).split('\n').pop().trim());
const YESNO = /[[(]\s*(y\/n|yes\/no)\s*[\])]\s*[?:>]?$/i;
// Whether it waits for the person, and for what. raw: what it printed; tty: its terminal's own words
// (stty -a); quiet: ms since it last printed. → null | { kind: 'yesno' | 'password' | 'other', lines, yes, no }
function asks(raw, tty, quiet) {
  const off = (k) => new RegExp(`(^|\\s)-${k}\\b`).test(tty || ''), text = plain(raw), last = text.split('\n').pop().trim(), lines = tail(text, 12);
  // What's typed doesn't show: a password.
  if (off('echo') && !off('icanon')) return quiet > 600 ? { kind: 'password', lines: '' } : null;
  // It draws its own list, or takes one key at a time.
  if (off('icanon')) return quiet > 4000 && /[?❯›]|\[[^\]]+\]\s*$|:\s*$/.test(tail(text, 12)) ? { kind: 'other', lines } : null;
  if (!last || /\n\s*$/.test(text)) return null;
  if (SECRET.test(last)) return quiet > 1200 ? { kind: 'password', lines: '' } : null;
  const m = YESNO.exec(last);
  if (m) return quiet > 900 ? { kind: 'yesno', lines, yes: /yes/i.test(m[1]) ? 'yes' : 'y', no: /yes/i.test(m[1]) ? 'no' : 'n' } : null;
  return quiet > 2500 && /[?:>\])]$/.test(last) ? { kind: 'other', lines } : null;
}
module.exports = { plain, tail, asks, secret };
