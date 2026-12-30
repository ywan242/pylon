'use strict';
// A password, a key or a code the user typed as an answer: what tells one. The history of Needs you doesn't keep it
// (needs-past.js), and an answered card doesn't show it, on this Mac (asks-main.js) or on the phone (phone/app.js).
/* Secrets. What's written on a question that asks for one isn't kept, however long it is. "Code", "token" and "key" are said
   of other things too (which code to change): there only what may be one, a word by itself or one with digits. */
const ASKS = /pass-?(?:word|code|phrase|wort)|passwort|mot de passe|\b(?:pwd?|pass|pin|otp|totp|2fa|mfa|cvc|cvv|iban|ssn)\b|\bpin-?code|one[- ]?time|verification|security (?:code|answer)|(?:recovery|backup|seed|secret) (?:phrase|code|word|key)|card number|credit card|kennwort|contrase|c[oó]digo|senha|wachtwoord|has[łl]o|парол|密码|密碼|口令|验证码|驗證碼|パスワード|暗証|認証コード|비밀번호|인증/i;
const MAYBE = /\b(?:codes?|tokens?|secrets?|api[- ]?keys?|key)\b|text(?:ed)? you|sent you/i;
const likeOne = (s) => !/\s/.test(s) || s.replace(/\D/g, '').length > 2;
// A login is a name with its password. (Not in ASKS: a sentence about a login page is no secret.)
const LOGIN = /\b(?:logins?|credentials?|log-?ons?)\b|\b(?:log|sign)[- ]?(?:in|on)\b[^.?!\n]{0,40}\b(?:with|as)\b|\b(?:with|as)\b[^.?!\n]{0,40}\b(?:log|sign)[- ]?(?:in|on)\b|user ?names?|zugangsdaten|anmeldedaten|identifiants|credenciales|账号|帳號|账户|登录|登入|ログイン|로그인/i;
const LOGINIS = /((?:\b(?:logins?|credentials?|log-?ons?|user ?names?)\b|账号|帳號|登录)\s*(?:\b(?:is|are|was)\b|[:=：]|是)\s*|\b(?:log|sign)[- ]?(?:in|on)\s+(?:with|as)\s+)([^\n,，。]+)/gi;
const asksSecret = (q, said) => ASKS.test(q) || LOGIN.test(q) || (MAYBE.test(q) && likeOne(said));
// In what an agent wants to run or says: a password given to a program, in an address or after its name.
const GIVEN = [
  [/\b([A-Z][A-Z\d_]*(?:PASS|PASSWORD|PASSWD|PWD|KEY|TOKEN|SECRET)\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s;&|]+)/gi, '$1••••'],
  [/((?:^|\s)--?(?:[a-z-]*(?:password|passwd|passphrase|token|secret|api-?key)|pass|pw)(?:\s*=\s*|\s+))(?:"[^"]*"|'[^']*'|[^\s;&|]+)/gi, '$1••••'],
  [/(\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump|sshpass)\b[^\n;|&]*?\s-p)(?:"[^"]*"|'[^']*'|[^\s;&|]+)/g, '$1••••'],
  [/(\b(?:docker|podman|helm)\b[^\n;|&]*?\blogin\b[^\n;|&]*?\s-p\s*)(?:"[^"]*"|'[^']*'|[^\s;&|]+)/g, '$1••••'],
  [/((?:^|\s)(?:-u|--user|--proxy-user|-U)(?:\s*=?\s*)["']?[^\s:"'/]+:)(?:[^\s"']+)/g, '$1••••'],
  [/(\b[a-z][a-z\d+.-]*:\/\/[^\s:/@]*:)[^\s@/]+(?=@)/gi, '$1••••'],
  [/(\b(?:authorization|x-api-key|x-auth-token|cookie)["']?\s*:\s*["']?(?:(?:bearer|basic|token)\s+)?)[^\s"']+/gi, '$1••••'],
  [/(\b(?:password|passwd|passcode|passphrase|passwort|pwd|pw|pin|otp|cvc|cvv|secret|token|api_?key)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&|]+)/gi, '$1••••'],
  [/\b(?:\d[ -]?){12,18}\d\b/g, '••••'], // a card's number
];
const given = (s) => GIVEN.reduce((t, [re, by]) => t.replace(re, by), s);
// In what the user wrote themselves: in a line that speaks of a secret, what may be it: after "is" or ":", and every word with a digit.
const toldIn = (s) => given(s).replace(LOGINIS, '$1••••').split('\n').map((l) => (LOGIN.test(l) || ASKS.test(l) || /\b(?:code|token|key)\b/i.test(l)
  ? l.replace(/((?:\b(?:is|was|ist|es|est|to)\b|[:=：]|是)\s*)[^\s,，。]+/gi, (m, a) => (ASKS.test(l) ? `${a}••••` : m)).replace(/[^\s,;]*\d[^\s,;]*/g, '••••') : l)).join('\n');
/* What's shown is less strict than what's kept: the user goes on seeing their own words when those are no secret. */
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}';
const wordsIn = (s) => s.split(/[\s,;，。、；]+/).filter(Boolean);
// Words of an answer that say nothing secret, alone or together: "yes", "not now", "I'll do it myself".
const PLAIN = new Set(`yes yeah yep sure ok okay no nope not none neither both either all any skip later now never always maybe please thanks thank you i i'll i'd i'm we we'll it it's that this them do does don't did done doing will won't can can't
  myself yourself ourselves need needs needed want wait stop go ahead first next again keep leave it use without with for me us my the a an is as so and or but to on in at by of up same before after still only just here there what when who
  don’t won’t can’t i’ll i’d i’m we’ll it’s good fine right wrong correct required optional empty enough decide choose know sure idea have haven't haven’t one ask set changed gone
  ja nein nicht später oui non pas sí si não sim später 是 是的 对 好 好的 否 不 不是 不用 不要 不需要 需要 要 可以 跳过 以后 稍后 等一下 没有 はい いいえ 後で 네 아니요 나중에`.split(/\s+/));
const isPlain = (w) => PLAIN.has(w.toLowerCase().replace(/^["'“‘(]+|["'”’).!?！？]+$/g, ''));
// The words a wallet or an account is got back with: 12 to 24 of them, nothing between.
const isSeed = (l) => l.length >= 12 && l.length <= 24 && l.length % 3 === 0 && l.every((w) => /^[a-z]{3,8}$/i.test(w));
// Whether what's typed may be the secret itself, no sentence about it. (Chinese has no spaces: two letters count as a word.)
function isIt(s) {
  const l = wordsIn(s), n = l.reduce((k, w) => k + Math.max(1, (w.match(new RegExp(`[${CJK}]`, 'gu')) || []).length / 2), 0);
  return isSeed(l) || (n <= 6 && !l.every(isPlain));
}
const NAME = '(?:pass-?(?:word|code|phrase)|passwort|kennwort|pwd|pin|otp|cvc|cvv|密码|密碼|口令|验证码|驗證碼)';
const AFTER = new RegExp(`((?:\\b(?:is|was|ist|es|est)\\b|[:=：]|是)\\s*)([^\\s,，。]+)`, 'gi');
const CODE = new RegExp(`(${NAME}\\s+|\\b(?:code|token|key)\\s*(?:is|was|[:=：])\\s*)([^\\s,;，。]*\\d[^\\s,;，。]*)`, 'gi');
const APART = /(?<![\w.])\d{1,4}(?:[ -]\d{1,4})+(?![\w])/g; // a code said in parts: 482 913
const DIGITS = new RegExp(`[^\\s,;，。${CJK}]*\\d[^\\s,;，。${CJK}]*`, 'gu');
const few = (w) => /^["'“‘(]*\d{1,3}["'”’).!?:%]*$/.test(w); // "2 tries"
const digits = (s) => s.replace(/\D/g, '').length;
// On a question for a login: which one it is ("the Gmail one"), not a name with its password.
const isWhich = (s) => !ASKS.test(s) && /(?:^|\s)(?:the|my|your|our|same)\s/i.test(s) && !/[\d/:|]|[a-z][A-Z]|[#$%^&*!=]\S/.test(s);
// In words that aren't it: what in them may be. asks: the question asks for a secret; maybe: it speaks of a code, a token or a key.
const dotted = (s, asks, maybe) => given(s).split('\n').map((l) => {
  const own = ASKS.test(l), login = LOGIN.test(l);
  if (login) l = l.replace(LOGINIS, (m, a, w) => (wordsIn(w).length <= 4 && !isWhich(w) && !wordsIn(w).every(isPlain) ? `${a}••••` : m));
  if (!own && !asks && !maybe && !login && !/\b(?:code|token|key)\b/i.test(l)) return l;
  l = l.replace(APART, (m) => (digits(m) >= (m.includes('-') ? 6 : 4) ? '••••' : m));
  if (own || asks) l = l.replace(AFTER, (m, a, w) => (isPlain(w) || (!own && !/\d/.test(w) && !/\b(?:it|this|that|mine|ours)\s+(?:is|was)\s*$/i.test(l.slice(0, l.indexOf(m) + a.length))) ? m : `${a}••••`));
  return l.replace(CODE, '$1••••').replace(DIGITS, (w) => (few(w) ? w : '••••'))
    .replace(/[^\s,;]*[A-Za-z][#$%^&*!][A-Za-z][^\s,;]*/g, (w) => (asks || own ? '••••' : w));
}).join('\n');
// An answer as it may be shown, when there's a secret in what was typed (own): only that it was answered, where the question asks for
// one and this may be it; else its words without it. '' when there's none. said: the whole of it, with what was picked; hide(text): without keys Pylon knows.
function safely(q, own, said, hide = (s) => s) {
  const w = String(own || '').trim(), login = LOGIN.test(String(q || '')), asks = login || ASKS.test(String(q || '')), maybe = MAYBE.test(String(q || '')), less = (s) => dotted(hide(s), asks, maybe);
  if (!w) return '';
  if ((asks && isIt(w) && !(login && !ASKS.test(q) && isWhich(w))) || (maybe && (/^[\d\s-]+$/.test(w) ? digits(w) > 2 : !/\s/.test(w) && isIt(w)))) return 'Answered';
  return less(w) !== w ? less(String(said || w)) : '';
}
module.exports = { ASKS, asksSecret, given, toldIn, safely };
