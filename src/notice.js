'use strict';
// What a notification on a phone says (main.js, pingOut): the title who and what they want, the text what it's
// about: the first words of an answer, a question with its choices. A lock screen shows it, so what may hold a
// code, a password, a key, a card number or a command is left out whole, not only that part.
const STEPS = require('../ui/pages/steps.js');

const TITLE = 28, TEXT = 180; // letters: an iPhone cuts a longer title, and shows about 80 of the text
const line = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// Cut at the end of a word, with "…".
function cut(s, n) {
  if (s.length <= n) return s;
  const c = s.slice(0, n - 1).replace(/[\ud800-\udbff]$/, ''), at = c.search(/\s\S*$/);
  return (at > n / 2 ? c.slice(0, at) : c).replace(/[\s.,;:·–—-]+$/, '') + '…';
}

/* ---------- What must not be shown ---------- */
const KEYS = /-----BEGIN |\b(?:sbp_|sb_secret_|sk-|sk_|rk_|pk_|whsec_|gh[a-z]_|github_pat_|glpat-|xox[a-z]-|AIza|AKIA|ASIA|ya29\.|npm_|pypi-|shp[a-z]{2}_|dop_v1_|hf_|vercel_|lin_api_|key-)[\w.-]{8,}|\beyJ[\w-]{10,}\./;
const NAMED = /\b\w*(?:key|token|secret|passw\w*|pwd|auth|sig|signature|otp|session|code)["'`]?=\S/i; // API_KEY=…, ?token=…
const PASS = /\b(?:pass(?:word|phrase|code)s?|pwd|(?:recovery|seed|secret) (?:phrase|words?))\b[^.!?\n]{0,30}?(?:\b(?:is|are|to|was)\b|[:=→])\s*\S/i;
const LOGIN = /\b(?:log-?ins?|credentials?|username)\b[^.!?\n]{0,30}?(?:\b(?:is|are|to|was)\b|[:=→])[^.!?\n]{0,30}\d/i;
const VALUE = /\b(?:codes?|pin|otp|2fa|keys?|tokens?|secrets?)\b[^.!?\n]{0,30}?(?:\b(?:is|are|to|was)\b|[:=→])\s*["'“‘(]?(?=[^\s]*\d)[\w-]{4,}/i;
const NEAR = /\b(?:codes?|pin|otp|2fa|passcode|verif\w+|one-time)\b[^\n]{0,40}?(?<![\w.,€$£#-])\d(?:[ -]?\d){3,7}(?![\w%])|(?<![\w.,€$£#-])\d(?:[ -]?\d){3,7}(?![\w%])[^\n]{0,40}?\b(?:codes?|pin|otp|2fa|passcode|verif\w+|one-time)\b/i;
const RANDOM = /(?<![A-Za-z0-9])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z0-9]{20,}|(?<![\w-])(?=[\w-]*[A-Z])(?=[\w-]*[a-z])(?=[\w-]*\d)[\w-]{24,}/;
const card = (s) => (s.match(/\d(?:[ -]?\d){12,18}/g) || []).some((m) => { const d = m.replace(/\D/g, ''); let n = 0; for (let i = 0; i < d.length; i++) { let x = +d[d.length - 1 - i]; if (i % 2 && (x *= 2) > 9) x -= 9; n += x; } return n % 10 === 0; });
const secret = (s) => [KEYS, NAMED, PASS, LOGIN, VALUE, NEAR, RANDOM].some((r) => r.test(s)) || card(s);

/* ---------- An answer's first words ---------- */
const HIDDEN = '\u0001'; // stands where code was: its sentence isn't shown
const OPENERS = /^(?:(?:all )?done|sure(?: thing)?|ok(?:ay)?|got it|yes|great|perfect|of course|certainly|absolutely|finished|all set|thanks?(?: you)?|good (?:news|question))\s*[.!:,–—-]*$/i;
const inline = (l) => l
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/`+([^`]*)`+/g, (m, c) => (/^[\w.@/-]{1,40}$/.test(c) ? c : HIDDEN))
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/([^\s/?#]*@)?([^\s/?#)>\]]+)[^\s)>\]]*/gi, (m, who, host) => (who ? HIDDEN : host))
  .replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|[\s(“"])[*_]([^*_\s][^*_]*)[*_](?=$|[\s.,;:!?)”"])/g, '$1$2')
  .replace(/<\/?[a-z][^>]*>/gi, '');
// Its own words, without headings, tables, quotes and code; a list after a line that ends in ":" goes on in it.
function prose(text) {
  const src = String(text || '').slice(0, 6000).replace(/(^|\n)[ \t]*(```|~~~)[\s\S]*?(\n[ \t]*\2|$)/g, '\n\n');
  // A link with a key in it is told by what's in it, before it's taken out.
  const bad = (src.match(/[a-z][a-z0-9+.-]*:\/\/[^\s)>\]]+/gi) || []).some((u) => NAMED.test(u));
  const says = [], items = [];
  let list = false;
  for (const raw of src.split('\n')) {
    const l = raw.trim(), item = /^(?:[-*•+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(l);
    // (Nor what says nothing alone: a number, an aside in brackets.)
    if (/^[\d\W]*$/.test(l.replace(/\p{L}/gu, 'a')) || /^\([^)]*\)$/.test(l)) continue;
    if (!l || /^(#{1,6}\s|>|\||[-=*_]{3,}$)/.test(l) || /^\*\*[^*]+\*\*:?$/.test(l) && !/[.!?]\*\*$/.test(l)) { if (!item && l) list = false; continue; }
    if (item) {
      const it = line(inline(item[1]));
      if (list) says.push({ item: true, text: it }); else if (!says.length) items.push(it);
      continue;
    }
    const t = line(inline(l));
    list = /[:：]$/.test(t);
    says.push({ text: t });
  }
  let out = '';
  for (const x of says.length ? says : items.map((t) => ({ text: t }))) {
    if (x.item) out += `${/[:：]$/.test(out) ? ' ' : '; '}${x.text.replace(/[.;,]$/, '')}`;
    else out += `${out && !/[.!?…:。！？：]$/.test(out) ? '.' : ''}${out ? ' ' : ''}${x.text}`;
    if (out.length > 1200) break;
  }
  return { text: out, bad };
}
// → its first words, or '' when it has none that can be shown.
function firstWords(text) {
  const p = prose(text);
  let l = (p.text.match(/[^.!?。！？]*(?:[.!?](?!\s|$)[^.!?。！？]*)*(?:[.!?。！？]+["”’)]*\s*|$)/g) || []).filter((s) => s.trim());
  while (l.length > 1 && OPENERS.test(l[0].trim())) l = l.slice(1);
  // (Up to a sentence that can't be shown; what comes after one would miss its half.)
  const at = l.findIndex((s) => s.includes(HIDDEN));
  if (at >= 0) l = l.slice(0, at);
  const all = l.join('').trim(), said = cut(all, TEXT);
  // Looked at a little past the cut too: half a key is one.
  return !said || p.bad || secret(all.slice(0, TEXT + 80)) ? '' : said;
}

/* ---------- One task ---------- */
// What it asks of them, in a word or two after its name, and in a list of several.
const WANT = {
  question: ['asks', 'has a question'], approval: ['needs your OK'], 'sign-in': ['needs a sign-in'], password: ['needs a password'],
  key: ['needs a key'], hand: ['needs a hand'], pay: ['needs a payment'], you: ['needs you'],
};
const plainly = (s) => { const t = line(inline(String(s || ''))); return t.includes(HIDDEN) || NAMED.test(String(s)) || secret(t) ? '' : t; };
const stop = (s) => (s && !/[.!?…]$/.test(s) ? `${s}.` : s);
// t: the task as a phone has it (main.js, phoneTask). → { want, text }
function wants(t) {
  const a = t.ask, s = t.signin, r = t.runAsk;
  if (a && a.type === 'question') {
    const q = plainly(a.ask), opts = (a.options || []).map((o) => plainly(o.label));
    if (!q) return { want: 'question', text: 'Open it to read the question.' };
    const said = cut(q, TEXT), l = opts.every(Boolean) ? opts.join(' · ') : '';
    return { want: 'question', text: l && said.length + l.length < TEXT ? `${said}\n${l}` : said };
  }
  if (a) return { want: 'approval', text: cut(plainly(a.ask || a.title), TEXT) || 'Open it to see what for.' };
  if (t.key) return { want: (t.key.fields || []).some((f) => /password/i.test(f.label)) ? 'password' : 'key', text: cut(stop(plainly(t.key.title)), TEXT) || 'Open it to see what for.' };
  if (t.pay) return { want: 'pay', text: cut(plainly([String(t.pay.title || '').replace(/^Pay /, '').replace(/\?$/, ''), t.pay.detail].filter(Boolean).join('. ')), TEXT) || 'Open it to see what for.' };
  if (s) return { want: 'sign-in', text: s.code ? `${s.name} asks for the code it sent you.` : `${stop(s.title || `Sign in to ${s.name}`)} It goes on once you’re in.` };
  if (t.guide) {
    const g = t.guide, left = g.steps.filter((x, i) => !(g.done || [])[i]), one = plainly(left[0]), more = left.length - 1;
    return { want: 'hand', text: one ? cut(`On ${g.name}: ${one}`, TEXT - 20) + (more > 0 ? ` (and ${more} more)` : '') : `A step on ${g.name}.` };
  }
  if (r) return r.kind === 'password' ? { want: 'password', text: 'The command you ran asks for it, on your Mac.' } : { want: 'hand', text: 'The command you ran asks something. Open it to answer.' };
  if (t.waiting === 'manual' || t.waiting === 'sign-in') return { want: 'sign-in', text: t.site ? `On ${t.site.name}.` : 'Open it to see where.' };
  return { want: 'you', text: 'Open it to see what for.' };
}
// A reason a person can read; not what a program printed.
function reason(e) {
  const s = line(e);
  if (!s || s.length > 220 || !/^[A-Z“]/.test(s) || !/\s/.test(s) || /[{}<>\\=]|\b\w*(?:Error|Exception)\b|\bat \S+:\d|\/\w+\/|\b[a-z]+_[a-z]|\(exit |\b[45]\d\d\b/.test(s)) return '';
  return plainly(s);
}
function ended(t) {
  if (t.status === 'failed') return { after: 'couldn’t finish', text: cut(reason(t.error), TEXT) || 'Something went wrong. Open it to see what.' };
  // It ends with a command for them to run: what's said before it.
  const cmds = STEPS.shells(t.answer).filter((c) => c.cmd && !(t.runs || {})[c.cmd]);
  if (cmds.length) return { after: 'has a command', text: firstWords(String(t.answer).split('```')[0]) || 'Open it to read it and run it.' };
  return { after: '', text: firstWords(t.answer) || 'Finished. Open it to read the answer.' };
}
// The name with what they want after it, the name cut so that shows. project: when another agent has the same name.
function title(name, project, after) {
  const n = secret(line(name)) || !line(name) ? 'A task' : line(name), room = TITLE - (after ? after.length + 1 : 0);
  const full = project && n.length + 3 < room ? (`${n} · ${line(project)}`.length > room ? `${`${n} · ${line(project)}`.slice(0, room - 1).trim()}…` : `${n} · ${line(project)}`) : cut(n, room);
  return after ? `${full} ${after}` : full;
}
// → { name, text }: the title and the words under it.
function noticeOf(t, { project, done } = {}) {
  if (done) { const e = ended(t); return { name: title(t.name, project, e.after), text: e.text }; }
  const w = wants(t);
  return { name: title(t.name, project, WANT[w.want][0]), text: w.text };
}
// Several at the same moment: one, with who wants what.
function severalOf(list) {
  const l = list.map((t) => { const w = WANT[wants(t).want]; return `${title(t.name, '', '')} ${w[1] || w[0]}`; });
  let n = Math.min(l.length, 4);
  const say = () => l.slice(0, n).join(', ') + (l.length > n ? `, and ${l.length - n} more` : '') + '.';
  while (n > 1 && say().length > TEXT) n--;
  return { name: `${list.length} agents need you`, text: say() };
}
module.exports = { noticeOf, severalOf, firstWords, secret };
