'use strict';
// The history of Needs you: every card that waited for the user (needs.js), with what it showed and how it ended.
// Kept in needs-past.jsonl in Pylon's data folder: a line when one comes and one when it ends; the last of a card counts.
// It goes by the list itself: what's on it now and wasn't is new, what's gone from it has ended. So a card of a new kind
// is in it by itself. What the user did with it comes from where they did it (did); else why it went (went).
// Never in it: what was typed for a key, a sign-in or a payment, a code to type elsewhere, and what looks like a key.
const fs = require('fs');
const crypto = require('crypto');
const KEEP = require('./keep');

const AGAIN = 1000; // a card shown afresh ("Pick a card first") is the same one
const SEEN = 1500; // one that's gone sooner by itself, nobody saw
const BACK = 60000; // after a start, for the cards of before to be asked again
const TURN = 5000; // a menu in the terminal asks anew at each move of the arrows: the same command so soon after is the same card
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
const WORDS = { back: 'It took this back', time: 'No answer in time', stopped: 'You stopped it', archived: 'You archived it', cut: 'Pylon closed before you answered' };

// o: { file, hide(text): without keys, wait(e): it waits all the same, though it isn't on the list just now,
//      why(e): why one went with nothing said ('stopped', 'archived' or ''), rests(task): its agent does nothing now, before(): cards from before
//      there was a history, moved(): one ended }
function past(o) {
  const all = new Map(), told = new Map(), from = Date.now(); // id → entry; "task q" → { …what the user did, at }
  let size = 0, bad = false, off = false, newest = '';
  const key = (x) => `${x.task} ${x.q}`;
  const hide = (s) => given(o.hide(String(s || '')));

  function whole() { const text = [...all.values()].map((e) => JSON.stringify(e) + '\n').join(''); KEEP.write(o.file, text, { mode: 0o600 }); size = Buffer.byteLength(text); bad = false; }
  function put(e, gone) {
    if (gone) all.delete(e.id); else all.set(e.id, e);
    if (off) return;
    const text = JSON.stringify(gone ? { id: e.id, gone: true } : e) + '\n';
    // (Not written, a full disk say: all of it goes with the next one.)
    try { if (bad) whole(); else { KEEP.append(o.file, text, size); size += Buffer.byteLength(text); } } catch (err) { if (!bad) console.error('The history of Needs you:', err.message); bad = true; }
  }
  const isEntry = (e) => !!e && typeof e.id === 'string' && (e.gone === true || (typeof e.task === 'string' && (!e.end || typeof e.end.at === 'number')));
  function read() {
    let text = '';
    try { text = KEEP.readText(o.file); } catch (e) {
      if (e.code !== 'ENOENT') { off = true; console.error('The history of Needs you couldn’t be read, so it isn’t written either:', e.message); return; }
      for (const x of o.before()) { x.id = crypto.randomBytes(6).toString('hex'); x.title = hide(x.title); all.set(x.id, clean(x)); }
      try { whole(); } catch (err) { bad = true; }
      return;
    }
    const lines = text.split('\n'), last = lines.pop();
    let lost = 0;
    for (const l of lines) try { const e = JSON.parse(l); if (!isEntry(e)) lost++; else if (e.gone) all.delete(e.id); else all.set(e.id, e); } catch (e) { lost++; }
    if (lost) try { fs.copyFileSync(o.file, `${o.file}.damaged-${Date.now()}`); } catch (e) { /* as it is */ }
    size = Buffer.byteLength(text);
    // (last: a line cut off as Pylon was)
    if (last || lost || lines.length > all.size * 3 + 100) try { whole(); } catch (e) { bad = true; }
    for (const e of all.values()) if (!e.end) e.old = true; // it waited when Pylon closed
  }
  read();
  const ended = () => [...all.values()].filter((e) => e.end).sort((a, b) => b.end.at - a.end.at || (a.id < b.id ? 1 : -1));
  newest = (ended()[0] || { id: '' }).id;

  // What the user wrote on a question, without a secret in it.
  function clean(x) {
    if (x.end.picked) x.end.picked = x.end.picked.map(hide);
    const w = x.end.wrote;
    if (!w) return x;
    x.end.wrote = toldIn(hide(w));
    if (asksSecret(`${x.title} ${x.detail || ''}`, w.trim())) { delete x.end.wrote; x.end.hidden = true; }
    if (x.end.wrote !== w) x.end.said = (x.end.picked || []).length ? `You chose ${x.end.picked.join(', ')}, and wrote an answer` : 'You wrote an answer';
    return x;
  }
  // What a card shows, to keep. A code to type elsewhere is in its words (c.code), or in what a
  // command printed before it asks, so those stay out.
  const shown = (c) => ({ k: c.k, title: hide(c.title), ...(c.detail && !c.code && !(c.k === 'open' && (ASKS.test(c.detail) || /\bcode\b/i.test(c.detail))) ? { detail: hide(c.detail) } : {}), ...(c.mono ? { mono: true } : {}), ...(c.risky ? { risky: true } : {}), ...(c.why ? { why: hide(c.why) } : {}),
    ...(c.options && c.options.length ? { options: c.options.map((x) => Object.assign({}, x, { label: hide(x.label), desc: hide(x.desc) })) } : {}), ...(c.multi ? { multi: true } : {}), ...(c.opts ? { opts: c.opts.map((x) => Object.assign({}, x, { label: hide(x.label) })) } : {}),
    ...(c.things ? { things: c.things } : {}), ...(c.files ? { files: c.files } : {}), ...(c.conn ? { conn: c.conn } : {}), ...(c.site ? { site: c.site.name } : {}) });
  const runOf = (c) => (c.k === 'open' && (/^run-\w+-/.exec(c.q) || [])[0]) || ''; // the command in the terminal that asks
  const same = (e, c) => e.task === c.task && e.k === c.k && ((!!runOf(c) && runOf(c) === runOf(e)) || e.at === c.at || ((e.old || ['key', 'pay'].includes(c.k)) && e.title === hide(c.title)) || (c.k === 'signin' && !!c.conn && e.conn === c.conn));

  // list: the cards that wait now (main.js, needsList).
  function saw(list) {
    const now = Date.now(), on = new Set(list.map(key)), open = new Map();
    let moved = false;
    for (const e of all.values()) if (!e.end) open.set(key(e), e);
    for (const c of list) {
      const was = open.get(key(c));
      if (was) { delete was.old; continue; }
      // The same card under another number: asked again, or shown afresh.
      const again = [...all.values()].reverse().find((e) => !on.has(key(e)) && (!e.end || now - e.end.at < (runOf(c) ? TURN : AGAIN)) && same(e, c))
        // It was gone for a while: its agent archived and brought back, the other Mac out of reach.
        || (c.k !== 'open' && [...all.values()].reverse().find((e) => e.end && !e.end.did && key(e) === key(c)));
      if (again) { const e = Object.assign({}, again, { q: c.q }); delete e.end; delete e.old; put(e); open.delete(key(again)); open.set(key(e), e); moved = true; continue; }
      const e = Object.assign({ id: crypto.randomBytes(6).toString('hex'), q: c.q, task: c.task, name: c.name, ws: c.ws, at: c.at || now }, shown(c));
      put(e); open.set(key(e), e);
    }
    for (const [k, e] of open) {
      if (on.has(k) || o.wait(e)) continue;
      const d = told.get(k), own = d && d.said;
      if (e.old && !own && (now - from < BACK || !o.rests(e.task))) continue;
      const how = own ? '' : (d && d.how) || (e.old ? 'cut' : o.why(e)) || '';
      if (!own && !how && now - e.at < SEEN) { put(e, true); continue; }
      const { said, how: h, at, ...did } = d || {};
      const x = Object.assign({}, e, { end: { at: (own && at) || now, said: hide(own ? said : WORDS[how] || (e.k === 'open' ? 'It went on' : 'No longer needed')), ...(own ? { did: true } : {}), ...(how ? { how } : {}), ...did } });
      delete x.old;
      put(clean(x)); newest = x.id; moved = true;
    }
    for (const [k, d] of told) if (!open.has(k) ? now - d.at > 60000 : on.has(k) && now - d.at > 5000) told.delete(k);
    if (moved) o.moved();
  }
  return {
    saw,
    // What the user did with a card. more: { picked, wrote, files, choice, auto } of a question or a yes and no.
    did: (task, q, said, more) => { if (said) told.set(`${task} ${q}`, Object.assign({}, more, { said, at: Date.now() })); },
    went: (task, q, how) => { const k = `${task} ${q}`; if (!(told.get(k) || {}).said) told.set(k, { how, at: Date.now() }); },
    newest: () => newest,
    one: (id) => all.get(id) || null,
    // Newest end first, n at a time. before: the id of the last one it has. → { list, more }
    page: (before, n) => { const l = ended(), at = before ? l.findIndex((e) => e.id === before) + 1 : 0, list = before && !at ? [] : l.slice(at, at + n); return { list, more: at + list.length < l.length && list.length > 0 }; },
  };
}

// Cards from before there was a history, as far as the conversations tell: a question or a yes and no the user answered
// is there with what was asked (re). Not what else there was to choose, nor one nobody answered.
function fromSteps(tasks) {
  const out = [];
  for (const t of tasks) {
    const ends = (t.closed || []).filter((c) => ['question', 'approve'].includes(c.kind));
    for (const s of t.steps || []) {
      if (s.kind !== 'you' || !s.re || !s.at || s.who || s.by) continue;
      const c = ends.find((x) => Math.abs(x.at - s.at) < 1500);
      const say = String(s.text || '').replace(/\s+/g, ' ').trim();
      out.push({ q: c ? c.id : '', task: t.id, k: c ? c.kind : 'question', title: String(s.re), at: s.at, before: true,
        end: { at: s.at, did: true, said: c ? c.said : say ? `You answered “${say.length > 160 ? say.slice(0, 159) + '…' : say}”` : 'You sent files', ...(s.text ? { wrote: String(s.text) } : {}), ...((s.files || []).length ? { files: s.files.length } : {}) } });
    }
  }
  return out;
}
module.exports = { past, fromSteps };
