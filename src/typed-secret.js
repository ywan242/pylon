'use strict';
// A password, a key or a code the user typed as an answer: what tells one. The history of Needs you doesn't keep it
// (needs-past.js), and an answered card doesn't show it, on this Mac (main.js) or on the phone (phone/app.js).
/* Secrets. What's written on a question that asks for one isn't kept, however long it is. "Code", "token" and "key" are said
   of other things too (which code to change): there only what may be one, a word by itself or one with digits. */
const ASKS = /pass-?(?:word|code|phrase|wort)|passwort|mot de passe|\b(?:pwd?|pass|pin|otp|totp|2fa|mfa|cvc|cvv|iban|ssn)\b|\bpin-?code|one[- ]?time|verification|security (?:code|answer)|(?:recovery|backup|seed|secret) (?:phrase|code|word|key)|card number|credit card|kennwort|contrase|c[oó]digo|senha|wachtwoord|has[łl]o|парол|密码|密碼|口令|验证码|驗證碼|パスワード|暗証|認証コード|비밀번호|인증/i;
const MAYBE = /\b(?:codes?|tokens?|secrets?|api[- ]?keys?|key|login|credentials?)\b|text(?:ed)? you|sent you/i;
const likeOne = (s) => !/\s/.test(s) || s.replace(/\D/g, '').length > 2;
const asksSecret = (q, said) => ASKS.test(q) || (MAYBE.test(q) && likeOne(said));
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
const toldIn = (s) => given(s).split('\n').map((l) => (ASKS.test(l) || /\b(?:code|token|key)\b/i.test(l)
  ? l.replace(/((?:\b(?:is|was|ist|es|est|to)\b|[:=：]|是)\s*)[^\s,，。]+/gi, (m, a) => (ASKS.test(l) ? `${a}••••` : m)).replace(/[^\s,;]*\d[^\s,;]*/g, '••••') : l)).join('\n');
// An answer as it may be shown, when there's a secret in what was typed (own): only that it was answered, where the question asks for
// one; else its words without it. '' when there's none. said: the whole of it, with what was picked; hide(text): without keys Pylon knows.
function safely(q, own, said, hide = (s) => s) {
  const w = String(own || '').trim(), less = (s) => toldIn(given(hide(s)));
  if (!w) return '';
  return asksSecret(String(q || ''), w) ? 'Answered' : less(w) !== w ? less(String(said || w)) : '';
}
module.exports = { ASKS, asksSecret, given, toldIn, safely };
