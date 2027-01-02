'use strict';
// What went wrong with a file, as an agent can use it: “No file at /x.csv.” rather than Node's ENOENT line.
const NO = (p) => `The ${require('./where').server ? 'server' : 'Mac'} doesn’t let Pylon open ${p}.`;
const WHY = { ENOENT: (p) => `No file at ${p}.`, EISDIR: (p) => `${p === 'it' ? 'That' : p} is a folder, not a file.`, EACCES: NO, EPERM: NO, ENOSPC: (p) => `The disk is full: ${p} wasn’t written.`, EROFS: (p) => `Nothing can be written at ${p}.` };
function fileWords(s) {
  const m = /^(E[A-Z]+): [^\n]*?, (\w+)(?: '([^'\n]*)')?(?: -> '[^'\n]*')?$/.exec(String(s));
  if (!m) return s;
  const p = m[3] || 'it';
  if (m[1] === 'ENOENT' && /^(mkdir|write|copyfile|rename)$/.test(m[2])) return `There’s no such place: ${p}.`;
  return WHY[m[1]] ? WHY[m[1]](p) : s;
}
// JSON an agent gave, or what's wrong with it and where it came from.
function jsonOf(text, from) {
  try { return JSON.parse(text); } catch (e) { throw Object.assign(new Error(`${from} isn’t valid JSON (${e.message.split('\n')[0]}).`), { code: 64 }); }
}
// One of several a name could be: they're named, so the next try can say which.
const which = (what, q, all) => Object.assign(new Error(`“${q}” could be ${all.length} ${what}: ${all.slice(0, 8).join(', ')}${all.length > 8 ? ` and ${all.length - 8} more` : ''}. Say which, by its path.`), { code: 64 });
module.exports = { fileWords, jsonOf, which };
