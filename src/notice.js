'use strict';
// What a notification on a phone says (notify-main.js, pingOut): the title who and what they want, the text what it's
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
// Phrasings of a secret can't all be listed, in every language. So it goes the other way: a word for one, or
// anything that looks like one, and nothing is shown. An ordinary answer now and then loses its words by it.
// (One said in plain words, "The new one is tulip", still can't be told.)
const clean = (s) => String(s || '').slice(0, 3000).normalize('NFKC').replace(/&#(x[\da-f]{1,6}|\d{1,7});/gi, (m, n) => { const c = n[0] === 'x' || n[0] === 'X' ? parseInt(n.slice(1), 16) : Number(n); return c < 0x110000 ? String.fromCodePoint(c) : ' '; }).replace(/&[a-z]+;/gi, ' ')
  .normalize('NFD').replace(/[\p{Cf}\u0300-\u036f\ufe0e\ufe0f\u20e3]/gu, '').normalize('NFC')
  .replace(/\p{Nd}/gu, (c) => { if (c <= '9') return c; let n = c.codePointAt(0), i = 0; while (i < 9 && /\p{Nd}/u.test(String.fromCodePoint(n - 1))) { n--; i++; } return String(i); });
const WORD = new RegExp([
  // password
  'pass[ -]?(?:words?|codes?|phrases?|wort|keys?)', '\\bpass(?:wd)?\\s*[:=]', '\\bp(?:ass)?wd?\\b', 'kennw[oö]rt', 'wachtwoord', 'mots? de passe', 'contrase[nñ]', 'clave', '\\bsenhas?\\b', 'palavra[ -]passe', 'parola', 'l[oö]senord', 'adgangskode', 'passord', 'salasana', 'has[lł][oałe]', 'hesl[oa]', 'jelsz', '[sş]ifre', 'парол', 'κωδικ', 'm[aậ]t kh[aẩ]u', 'รหัส', '密码', '密碼', '口令', 'パスワード', '暗証', '비밀번호', '암호', 'पासवर्ड', 'كلمة (?:ال)?(?:مرور|سر)', 'סיסמ', 'kata (?:sandi|laluan)', 'lozink', 'лозинк', '\\bgeslo', 'slaptazod', '\\bparol(?:e|es|i|u)?\\b', 'parool', 'lykilor', 'wagwoord', 'nenosiri', 'pasahitz', 'پاس ?ورڈ', 'পাসওয়ার্ড', 'கடவுச்சொல்', 'პაროლ', 'գաղտնաբառ', '\\bmdp\\b', '\\bidentifiants?\\b', 'zugangsdaten', '密钥', '密鑰', '暗号', '合言葉', 'รหัสผ่าน',
  // a code sent to them, a PIN
  '(?:\\w+(?:ion|ity|time|up|ery|ess|in|door|gate|alarm|pin|sms|text)|unlock|2fa|mfa)[ -]codes?\\b', '\\b(?!bar|en|de|uni|vs|x|open|re|post|zip|trans|byte|source|min|hard|no|low|g|q|qr)\\p{L}+codes?\\b', '\\bcodes?\\b[^.!?\\n]{0,60}?(?::|=|["“\'‘]|\\b(?:is|are|was|to|est|es|lautet|ist|są|är|er)\\b|[èé]\\s)', '\\bc[oó]digos?\\b', '\\bcodic[ei]\\b', '\\bkod[ue]?\\b', '\\bk[oó]d\\b', '(?<!\\p{L})код(?!\\p{L}{3})', '验证码', '驗證碼', '校验码', '認証コード', '確認コード', 'コード', '인증', 'कोड', 'رمز', '(?<!\\p{L})m[aã] (?:x|o|b)', 'קוד', '\\botp\\b', '\\b2fa\\b', '\\bone[ -]time\\b', '\\bpin\\s*(?:[:=]|is\\b|code)', '\\bcv[vc]2?\\b', '\\biban\\b', '\\bssn\\b', '\\bbsn\\b', 'social security',
  // keys, sign-ins, wallets
  '\\bsecrets?\\b', '\\btoken\\b(?! (?:counts?|limits?|budget|usage|window)\\b)', 'credential', '\\bbearer\\b', '\\b(?:user|login|account)\\b[^.!?\\n]{0,40}\\bpass\\b', '\\b(?:api|secret|access|private|licen[sc]e|signing|encryption|recovery|ssh|security)[ -]?keys?\\b', '\\bkeys?\\s*(?:[:=]|(?:is|are)\\b)', '\\blog(?:ged)?[ -]?in (?:as|with)\\b', '\\bsign(?:ed)?[ -]in (?:as|with)\\b', '\\b(?:log-?in|user ?name)s?\\s*(?:[:=]|(?:is|are)\\b)', '\\b(?:recovery|seed|wallet|backup|mnemonic) (?:phrase|words?|codes?|keys?)', 'wi-?fi', 'wlan', '\\bgift ?cards?\\b', '\\bvouchers?\\b', '\\bpadlock',
].join('|'), 'iu');
const PINS = /\bPINs?\b|\b[Cc]odes?\s+[A-Z][A-Z\d]{3,}\b/;
const COMMAND = new RegExp([
  '(?:^|[\\s:“"(])(?:sudo|curl|wget|rm|ssh|scp|rsync|chmod|chown|launchctl|psql|mysql|kubectl|defaults|xattr|killall|kill)\\s+[-\\w~/.]',
  '\\bexport\\s+\\w+=', '(?:^|\\s)\\.{1,2}/[\\w.-]+', '\\b(?:systemctl|mkdir|chroot|dd|nohup)\\s+\\S', '\\bmake\\s+(?:install|build|all|clean|test|deploy)(?=\\s*(?:$|[.,;:&]))', '\\b(?:DROP|ALTER|TRUNCATE|CREATE) (?:TABLE|DATABASE|USER)\\b', '\\bDELETE FROM\\b', '\\b(?:git|npm|npx|pnpm|yarn|pip3?|brew|docker|node|python3?|cargo|pyl|gh|aws)\\s+(?:-|run|install|i|push|pull|clone|commit|checkout|reset|exec|start|build|add|rm|login|[\\w./-]+\\.\\w+)(?=\\s|$)',
  '(?:^|\\s)--?[a-zA-Z][\\w-]*(?=[\\s=]|$)', '&&', '\\$\\(', '(?:^|\\s)~/',
].join('|'));
const DIGITS = 'zero|one|two|three|four|five|six|seven|eight|nine';
const SPELLED = new RegExp(`\\b(?:${DIGITS})(?:[\\s,-]+(?:${DIGITS})){3,}\\b`, 'i');
const UNIT = /^\s?(?:%|°|€|\$|£|k?[mg]i?b\b|px\b|km\b|(?:usd|eur|rows|words|steps|orders|files|tokens|letters|users|people|customers|lines|views|visits|visitors|times|pictures|photos|products|records|pieces|items|units|images|samples|epochs|tests|hours|minutes|seconds|tokens?)\b)/i;
const COUNTED = /(?:#|\b(?:steps?|orders?|PR|issues?|invoices?|tickets?|epochs?|rows?|lines?)\s#?|\d of )$/i; // Order #10482, step 8000 of 20000
// A loose number of four or more that is no year, amount or count; two groups of three; what's long enough for a card.
function number(s) {
  if (/(?<!\d)\d(?:[./ -]\d){3,}(?!\d)|(?<!\d)\d\d\/\d\d\/\d\d(?!\d)|[零〇一二三四五六七八九]{4,}/.test(s)) return true;
  for (const m of s.matchAll(/\d+(?:[ .,-]\d+)*/g)) {
    const before = s.slice(Math.max(0, m.index - 2), m.index), after = s.slice(m.index + m[0].length), n = m[0].replace(/\D/g, '').length;
    if (n >= 9 || (n >= 6 && /^\d+(?:[ -]\d+){2,}$/.test(m[0]) && !/^(?:(?:19|20)\d\d-\d\d?-\d\d?|\d\d?-\d\d?-(?:19|20)\d\d)$/.test(m[0])) || /(?:^|\D)\d{3}[ -]\d{3}(?!\d)/.test(m[0])) return true;
    if (/[€$£¥]\s?$/.test(before) || COUNTED.test(s.slice(Math.max(0, m.index - 12), m.index)) || (/^[2-5]0[5-9]0$/.test(m[0]) && /\b(?:[RG]TX|the|an?) $/i.test(s.slice(Math.max(0, m.index - 5), m.index))) || UNIT.test(after)) continue;
    if ((m[0].match(/\d+/g) || []).some((x) => x.length > 4 || (x.length === 4 && !/^(?:19|20)\d\d$/.test(x)))) return true;
  }
  return false;
}
const FILE = /^[\p{L}\d_][\p{L}\d_.-]*\.(?:[cm]?[jt]sx?|json|html?|css|md|txt|pdf|csv|xlsx?|docx?|pptx?|png|jpe?g|gif|svg|webp|mp[34]|mov|wav|zip|dmg|py|sh|rs|go|swift|java|rb|php|sql|ya?ml|toml|ipynb|safetensors|gguf)$/iu;
// A word made as nobody writes one: letters among digits or signs, capitals here and there, a very long one.
function odd(w) {
  w = w.replace(/^[^\p{L}\d]+|[^\p{L}\d=]+$/gu, '');
  if (w.length < 5 || FILE.test(w) || /^[\w-]+(?:\/[\w.-]+)*\/[\w-]+(?:\.[a-z]{1,4})?$/i.test(w) && !/\d{3}|[a-z]\d[a-z]/i.test(w)) return false;
  if (/^[\w-]+(?:\.[\w-]+)+\/\S/.test(w)) return true; // an address with a path
  if (/[a-z]\p{Script=Cyrillic}|\p{Script=Cyrillic}[a-z]/iu.test(w)) return true; // letters that only look alike
  if (w.length < 8 && (w.match(/[A-Za-z](?=\d)|\d(?=[A-Za-z])/g) || []).length >= 2) return true; // A7X2Q9
  const L = /\p{L}/u.test(w), D = /\d/.test(w);
  if (/\p{L}[!#$%^*+=~?|\\<>{}[\]]+[\p{L}\d]|\d[!#$^*+=~?|\\<>{}[\]]+\p{L}/u.test(w)) return true;
  if (/^\p{Lu}{8,}$/u.test(w) || /^[A-Z\d]{3,}(?:-[A-Z\d]{3,})+$/.test(w)) return true;
  if ((w.match(/[a-z\d][A-Z]/g) || []).length >= 3 && w.length >= 12) return true;
  if (/^[\x21-\x7e]{24,}$/.test(w) && !/[-/]/.test(w)) return true;
  return w.length >= 8 && L && D && /[A-Za-z]/.test(w) && !/^\d+[-–]?[a-z-]+$/i.test(w) && !/^[a-z]+-\d{1,2}$/i.test(w);
}
const odds = (s) => s.split(/[\s,;“”"()|，。：；、]+/u).some(odd);
const VAR = /\b[A-Z][A-Z\d_]*(?:PASS|PASSWORD|PWD|KEY|TOKEN|SECRET)\b/; // PGPASS, API_KEY
const NAMED = /\b\w*(?:key|token|secret|pass\w*|pwd|auth|sig|signature|otp|session|code)["'`]?\s?[=:]\s?\S/i; // API_KEY=…, ?token=…
const PREFIX = /-----BEGIN |\b(?:sbp_|sb_secret_|sk-|sk_|rk_|pk_|whsec_|gh[a-z]_|github_pat_|glpat-|xox[a-z]-|AIza|AKIA|ASIA|ya29\.|npm_|pypi-|shp[a-z]{2}_|dop_v1_|hf_|vercel_|lin_api_)\w|\beyJ[\w-]{6,}/;
const PAIR = /\S@\S+\s*[/|:]\s*\S|\S:\S+@\S|:\/\//; // an address and what goes with it; a link still in it
const value = (s) => PREFIX.test(s) || NAMED.test(s) || PAIR.test(s) || SPELLED.test(s) || number(s) || odds(s);
const secret = (s) => { const c = clean(s).replace(/\b(?:Claude|VS|source) Code\b/gi, ''); return WORD.test(c) || PINS.test(c) || VAR.test(c) || COMMAND.test(c) || value(c); };
// A name (an agent, a project, a website) may well be "Code review": only what looks like a secret itself.
const badName = (s) => { const c = clean(s); return value(c) || COMMAND.test(c) || (/[:=]|\b(?:is|with)\b/.test(c) && WORD.test(c)); };

/* ---------- An answer's first words ---------- */
const HIDDEN = '\u0001'; // stands where code was: its sentence isn't shown
const OPENERS = /^(?:(?:all )?done|sure(?: thing)?|ok(?:ay)?|got it|yes|great|perfect|of course|certainly|absolutely|finished|all set|thanks?(?: you)?|good (?:news|question))\s*[.!:,–—-]*$/i;
const LINK = /\b[a-z][a-z0-9+.-]{0,20}:\/\/([^\s/?#]*@)?([^\s/?#)>\]]+)[^\s)>\]]*/gi;
const inline = (l) => l
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/`+([^`]*)`+/g, (m, c) => (FILE.test(c) ? c : HIDDEN))
  .replace(LINK, (m, who, host) => (who ? HIDDEN : host))
  .replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|[\s(“"])[*_]([^*_\s][^*_]*)[*_](?=$|[\s.,;:!?)”"])/g, '$1$2')
  .replace(/<\/?[a-z][^>]*>/gi, '');
// Its own words, without headings, tables, quotes and code; a list after a line that ends in ":" goes on in it.
function prose(text) {
  const src = String(text || '').slice(0, 6000).replace(/<(pre|code)\b[\s\S]*?(?:<\/\1>|$)/gi, HIDDEN).replace(/(^|\n)[ \t]*(```|~~~)[\s\S]*?(\n[ \t]*\2|$)/g, '\n\n').replace(/`[^`\n]+\n[^`\n]+`/g, HIDDEN);
  const says = [], items = [];
  let list = false, blank = true, seen = '', size = 0;
  for (const raw of src.split('\n')) {
    if (size > TEXT + 80) break;
    const inset = blank && !list && /^(?: {4}|\t)/.test(raw); blank = !raw.trim();
    if (inset) { blank = true; continue; } // code, set in
    // As it's written too, but for where its links go.
    seen += `${raw.replace(/\]\([^)]*\)/g, ']').replace(LINK, (m, who, host) => (who ? HIDDEN : host))}\n`;
    const l = raw.trim(), item = /^(?:[-*•+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(l);
    // (Nor what says nothing alone: a number, an aside in brackets.)
    if (/^[\d\W]*$/.test(l.replace(/\p{L}/gu, 'a')) || /^\([^)]*\)$/.test(l)) continue;
    if (!l || /^(#{1,6}\s|>|\||[-=*_]{3,}$|\[[^\]]+\]:)/.test(l) || / \| |^[-:]+\|/.test(l) || /^\*\*[^*]+\*\*:?$/.test(l) && !/[.!?]\*\*$/.test(l)) { if (!item && l) list = false; continue; }
    if (item) {
      const it = line(inline(item[1])); size += it.length;
      if (list) says.push({ item: true, text: it }); else if (!says.length) items.push(it);
      continue;
    }
    const t = line(inline(l));
    list = /[:：]$/.test(t);
    says.push({ text: t }); size += t.length;
  }
  let out = '';
  for (const x of says.length ? says : items.map((t) => ({ text: t }))) {
    if (x.item) out += `${/[:：]$/.test(out) ? ' ' : '; '}${x.text.replace(/[.;,]$/, '')}`;
    else out += `${out && !/[.!?…:。！？：]$/.test(out) ? '.' : ''}${out ? ' ' : ''}${x.text}`;
  }
  return { text: out, seen };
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
  // Looked at past the cut too: half a key is one.
  return !said || secret(p.seen) || secret(all) ? '' : said;
}

/* ---------- One task ---------- */
// What it asks of them, in a word or two after its name, and in a list of several.
const WANT = {
  question: ['asks', 'has a question'], approval: ['needs your OK'], 'sign-in': ['needs a sign-in'], password: ['needs a password'],
  key: ['needs a key'], hand: ['needs a hand'], pay: ['needs a payment'], you: ['needs you'],
};
const plainly = (x) => { const s = String(x || '').slice(0, 1000); const t = line(inline(s)); return t.includes(HIDDEN) || secret(s) || secret(t) ? '' : t; };
// t: the task as a phone has it (phone-main.js, phoneTask). → { want, text }
function wants(t) {
  const a = t.ask, s = t.signin, r = t.runAsk;
  if (a && a.type === 'question') {
    // (The question and its choices together: "Which code?" and a bare number are nothing alone.)
    const q = plainly(a.ask), opts = (a.options || []).map((o) => plainly(o.label));
    if (!q || !opts.every(Boolean) || secret([a.ask, ...(a.options || []).map((o) => o.label)].join(' '))) return { want: 'question', text: 'Open it to read the question.' };
    const said = cut(q, TEXT), l = opts.join(' · ');
    return { want: 'question', text: l && said.length + l.length < TEXT ? `${said}\n${l}` : said };
  }
  if (a) return { want: 'approval', text: cut(plainly(a.ask || a.title), TEXT) || 'Open it to see what for.' };
  const on = (n) => (n && !badName(n) ? line(n) : '');
  if (t.key) return { want: (t.key.fields || []).some((f) => /password/i.test(f.label)) ? 'password' : 'key', text: on(t.key.name) ? `${t.key.refused ? `${on(t.key.name)} refused the one it has` : `For ${on(t.key.name)}`}.` : 'Open it to see what for.' };
  if (t.pay) { const sum = plainly(String(t.pay.title || '').replace(/^Pay /, '').replace(/\?$/, '')), what = plainly(t.pay.detail); return { want: 'pay', text: sum ? cut(what ? `${sum}. ${what}` : `${sum}.`, TEXT) : 'Open it to see what for.' }; }
  if (s) return { want: 'sign-in', text: !on(s.name) ? 'Open it to see where.' : s.code ? `${on(s.name)} asks for the code it sent you.` : `Sign in to ${on(s.name)}. It goes on once you’re in.` };
  if (t.guide) {
    const g = t.guide, one = on(g.name) && plainly(g.say);
    return { want: 'hand', text: one ? cut(`On ${g.name}: ${one}`, TEXT) : on(g.name) ? `Your turn on ${on(g.name)}.` : 'Open it to see what for.' };
  }
  if (r) return r.kind === 'password' ? { want: 'password', text: `The command you ran asks for it, on ${require('./where').YOURS}.` } : { want: 'hand', text: 'The command you ran asks something. Open it to answer.' };
  if (t.waiting === 'manual' || t.waiting === 'sign-in') return { want: 'sign-in', text: t.site && on(t.site.name) ? `On ${on(t.site.name)}.` : 'Open it to see where.' };
  return { want: 'you', text: 'Open it to see what for.' };
}
// Why it couldn't finish, in Pylon's own words only: what a program printed may hold anything.
const WHY = [[/isn’t signed in/, 'Its AI isn’t signed in.'], [/isn’t set up/, 'Its AI isn’t set up.'], [/usage limit|rate limit|quota|out of credit/i, 'Its AI has reached its limit.'], [/stopped without an answer/, 'It stopped without an answer.'], [/^It couldn’t start/, 'It couldn’t start.']];
const reason = (e) => (WHY.find(([r]) => r.test(String(e || ''))) || [0, ''])[1];
function ended(t) {
  if (t.status === 'failed') return { after: 'couldn’t finish', text: reason(t.error) || 'Something went wrong. Open it to see what.' };
  // It ends with a command for them to run: what's said before it.
  const said = ((t.steps || []).filter((s) => s.kind === 'text' && !s.sub).pop() || {}).at, cmds = STEPS.shells(t.answer).filter((c) => c.cmd && !STEPS.runFor((t.runs || {})[c.cmd], said));
  if (cmds.length) return { after: 'has a command', text: firstWords(String(t.answer).split('```')[0]).replace(/[:：]$/, '.') || 'Open it to read it and run it.' };
  return { after: '', text: firstWords(t.answer) || 'Finished. Open it to read the answer.' };
}
// The name with what they want after it, the name cut so that shows. project: when another agent has the same name.
function title(name, project, after) {
  if (project && badName(project)) project = '';
  const n = badName(name) || !line(name) ? 'A task' : line(name), room = TITLE - (after ? after.length + 1 : 0);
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
