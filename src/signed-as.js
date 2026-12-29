'use strict';
// Whether the user came back as the same account: the name typed in the sign-in form, against the one typed before.
// Never the password. Of the name only a mark, made with a key of this start, and in memory only: nothing of it is on disk,
// so after Pylon restarts it can't tell until they have signed in again.
const crypto = require('crypto');
const { guess, hostOf } = require('./vault');

const KEY = crypto.randomBytes(32);
const mark = (s) => crypto.createHmac('sha256', KEY).update(s).digest('hex').slice(0, 24);
// A box for a password or a code, also one that shows what's typed (pw: it was of type password once, page-preload.js).
const SECRET = /pass|pwd|pswd|secret|\bpin\b|kennwort|contrase|senha|wachtwoord|has[łl]o|парол|密码|密碼|パスワード|비밀번호|otp|one.?time|code/i;
const secret = (f) => f.type === 'password' || !!f.pw || SECRET.test(`${f.name || ''} ${f.id || ''} ${f.ac || ''} ${f.label || ''} ${f.placeholder || ''}`);

// A form one signs in with, by its boxes: not one that makes a password (for oneself, or for someone invited).
const signsIn = (fields) => (fields || []).filter((f) => f.type === 'password' || f.pw).length < 2 && !(fields || []).some((f) => guess(f) === 'new-password');

// url: the form's page; fields: what page-preload.js sends of a form ({ type, name, value… }).
// → { site, kind, full, loose } or null: no name in it.
function nameIn(url, fields) {
  const f = (fields || []).filter((x) => !secret(x)).map((x) => ({ g: guess(x), v: String(x.value || '').trim().toLowerCase() })).find((x) => (x.g === 'username' || x.g === 'email') && x.v);
  if (!f) return null;
  const kind = /^[^@\s]+@[^@\s]+$/.test(f.v) ? 'mail' : /^\+?[\d\s().\/-]+$/.test(f.v) && f.v.replace(/\D/g, '').length > 5 ? 'phone' : 'name';
  return { site: hostOf(url).split('.').slice(-2).join('.'), kind, full: mark(f.v), loose: mark(looser(f.v, kind)) };
}
// What two ways of writing one name have in common: anna.b@gmail.com and annab@gmail.com, SHOP\anna and anna.
function looser(v, kind) {
  if (kind !== 'mail') return v.replace(/^.*\\/, '').replace(/^@/, '');
  const [who, at] = v.split('@'), name = who.replace(/\+.*$/, '');
  return /^(gmail|googlemail)\.com$/.test(at) ? name.replace(/\./g, '') + '@gmail.com' : `${name}@${at}`;
}
// → true, false, or null: can't tell. Another name only when both are of one kind, two e-mail addresses or two user names:
// an account has one of each, and a phone number is written in many ways. Nor when one was typed at another site (with Google now, say).
function sameName(a, b) {
  if (!a || !b || a.site !== b.site) return null;
  if (a.full === b.full) return true;
  return a.kind !== b.kind || a.kind === 'phone' || a.loose === b.loose ? null : false;
}
module.exports = { nameIn, sameName, signsIn };
