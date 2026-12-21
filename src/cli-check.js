// What pyl says when a command has a slip in it: an option it doesn't know, a command or a name
// that's one letter off. An agent that gets no word believes it worked, so each slip is refused
// with the nearest right one.

// How many letters apart two words are (insert, delete, change one, or swap two side by side:
// shpo → shop is one).
function distance(a, b) {
  a = String(a).toLowerCase(); b = String(b).toLowerCase();
  if (a === b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// The words closest to `word`, nearest first: one or two letters off (one for short words), or
// one starting with the other (superbase → supabase is 1; "aws" → "aws-prod").
function nearest(word, words, n = 5) {
  const w = String(word || '').toLowerCase();
  if (!w) return [];
  const max = w.length <= 4 ? 1 : 2;
  return [...new Set(words)]
    .map((x) => ({ x, d: distance(w, x), pre: String(x).toLowerCase().startsWith(w) || w.startsWith(String(x).toLowerCase()) }))
    .filter((e) => e.d <= max || (e.pre && w.length >= 3))
    .sort((a, b) => a.d - b.d || String(a.x).length - String(b.x).length)
    .slice(0, n).map((e) => e.x);
}

// The options a help text names (--folder, --text…).
const optionsIn = (text) => [...new Set([...String(text || '').matchAll(/--([a-z][a-z0-9-]*)/g)].map((m) => m[1]))];

// A sub-command's own options, from its lines in the help ("  pyl notes list [--folder x]" and the
// lines under it until the next command), for saying which ones it has.
function subOptions(help, verbs, sub) {
  if (!sub || sub.startsWith('-')) return [];
  const lines = String(help || '').split('\n');
  const re = new RegExp(`^\\s*pyl (?:${verbs.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}) (?:<[^>]+> )?\\[?${sub.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  const out = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (!re.test(lines[i])) continue;
    optionsIn(lines[i]).forEach((x) => out.add(x));
    for (let j = i + 1; j < lines.length && /^\s{6,}\S/.test(lines[j]) && !/^\s*pyl /.test(lines[j]); j++) optionsIn(lines[j]).forEach((x) => out.add(x));
  }
  return [...out];
}

// The first option in argv that the command doesn't take, worded as the answer; '' when all are
// known. Stops at "--" (what follows is another program's: pyl ssh <conn> -- ls --all).
// known: every option the command takes (its help's, and the ones it takes without saying).
function unknownOption({ argv, known, said, help, verbs }) {
  const ok = new Set(known);
  for (const a of argv) {
    if (a === '--') break;
    const m = /^--([a-zA-Z][a-zA-Z0-9-]*)(?:=|$)/.exec(a);
    if (!m || ok.has(m[1])) continue;
    const sub = argv[1] && !argv[1].startsWith('-') ? argv[1] : '';
    const own = subOptions(help, verbs, sub);
    const near = nearest(m[1], [...ok].filter((x) => x !== 'help' && x !== 'ws'), 1)[0];
    const list = (own.length ? own : optionsIn(help)).map((x) => '--' + x);
    return `${said} has no --${m[1]}.${near ? ` Did you mean --${near}?` : ''}${list.length ? ` Its options: ${list.join(', ')}.` : ' It takes no options.'} (pyl ${verbs[0]} help)`;
  }
  return '';
}

module.exports = { distance, nearest, optionsIn, subOptions, unknownOption };
