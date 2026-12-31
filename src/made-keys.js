'use strict';
// Keys and passwords Pylon makes itself (pyl vault new). Often two services must hold the same random key (a Worker's
// secret and the script that calls it), and nobody should have to make one up, copy it or paste it. An agent
// asks for one, sees its name, and writes {{key <name>}} where it goes: in a field of a page, a call's body or header,
// a command on a server. Pylon puts the value there on the way out (fill), and takes it out of all that comes back (hide).
// No card for it: nothing of the user's is given away, and the task needs it. That holds for these alone, and only while
// the value is the one made here (vault.js: changed by hand, it's the user's own). One belongs to a workspace.
// In the vault it's a token with `made`: { ws, about, kind: '48 letters and digits', to: [{ conn, name, what, at }] }.
const { randomInt, randomBytes } = require('crypto');

const UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', LOW = UP.toLowerCase(), NUM = '0123456789';
// Symbols most places take. Never a quote, a backslash or a space: those break what they're written into.
const SYM = '!#$%*+-.=?@^_~';
const NEVER = /[\s"'`\\]|[^\x20-\x7e]/;
const NAME = /^[A-Za-z][A-Za-z0-9_-]{1,79}$/;

// Random, with one of each set at least.
function compose(length, sets) {
  const l = sets.filter(Boolean), all = [...new Set(l.join(''))].join(''), out = l.map((s) => s[randomInt(s.length)]);
  while (out.length < length) out.push(all[randomInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.slice(0, length).join('');
}
const count = (v, what, least, most, usual) => {
  if (v === undefined || v === true) return usual;
  const n = Number(v);
  if (!Number.isInteger(n) || n < least || n > most) throw new Error(`${what} is a number from ${least} to ${most}.`);
  return n;
};
// What was asked for → { value, kind (its make-up, in words) }. o: length, symbols (true, or the ones allowed), hex and base64 (bytes), digits.
function random(o) {
  const ways = ['hex', 'base64', 'digits'].filter((k) => o[k] !== undefined);
  if (ways.length > 1 || (ways.length && o.symbols !== undefined)) throw new Error('One make-up: --symbols, --hex, --base64 or --digits.');
  if (o.length !== undefined && ways.length) throw new Error(`--${ways[0]} takes the number itself: --${ways[0]} ${ways[0] === 'digits' ? 12 : 32}`);
  if (o.hex !== undefined) { const n = count(o.hex, '--hex (bytes)', 16, 256, 32); return { value: randomBytes(n).toString('hex'), kind: `hex of ${n} bytes, ${n * 2} characters` }; }
  if (o.base64 !== undefined) { const n = count(o.base64, '--base64 (bytes)', 16, 256, 32); const value = randomBytes(n).toString('base64'); return { value, kind: `base64 of ${n} bytes, ${value.length} characters` }; }
  if (o.digits !== undefined) { const n = count(o.digits, '--digits', 6, 256, 12); return { value: compose(n, [NUM]), kind: `${n} digits` }; }
  const n = count(o.length, '--length', 12, 512, 48);
  if (o.symbols === undefined) return { value: compose(n, [UP, LOW, NUM]), kind: `${n} letters and digits` };
  const s = o.symbols === true ? SYM : String(o.symbols);
  if (!s || NEVER.test(s) || /[A-Za-z0-9]/.test(s)) throw new Error('--symbols: the ones allowed, together, like --symbols "-_!" (no space, quote or backslash).');
  return { value: compose(n, [UP, LOW, NUM, s]), kind: `${n} letters, digits and symbols${o.symbols === true ? '' : ` (${s})`}` };
}

/* A form's own rules for a password (its fields' minlength, maxlength and passwordrules) */
// passwordrules: "minlength: 12; required: lower; required: upper; required: [-_!]; allowed: digit" → { min, max, sets, more }
function rulesOf(fields) {
  const out = { min: 0, max: 0, sets: [], more: '' };
  const chars = (s) => {
    const own = /\[(.*)\]/.exec(s), named = s.replace(/\[.*\]/, '').toLowerCase();
    return [/upper/.test(named) ? UP : '', /lower/.test(named) ? LOW : '', /digit/.test(named) ? NUM : '', /special|ascii|unicode/.test(named) ? SYM : '',
      /ascii|unicode/.test(named) ? UP + LOW + NUM : '', own ? [...own[1]].filter((c) => !NEVER.test(c)).join('') : ''].join('');
  };
  const least = (n) => { if (n > out.min) out.min = n; }, most = (n) => { if (n > 0 && (!out.max || n < out.max)) out.max = n; };
  for (const f of fields || []) {
    least(f.min || 0); most(f.max || 0);
    for (const m of String(f.rules || '').matchAll(/(minlength|maxlength|required|allowed)\s*:\s*((?:\[(?:[^\]]|\](?=\]))*\]|[^;[])*)/gi)) {
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'minlength') least(parseInt(v, 10) || 0); else if (k === 'maxlength') most(parseInt(v, 10) || 0);
      else { const c = chars(v); if (c && k === 'required' && !out.sets.includes(c)) out.sets.push(c); else if (c) out.more += c; }
    }
  }
  return out;
}
// Does one keep to them?
const takes = (r, v) => v.length >= r.min && (!r.max || v.length <= r.max) && r.sets.every((s) => [...v].some((c) => s.includes(c))) && (!r.more || [...v].every((c) => r.more.includes(c) || r.sets.join('').includes(c)));
// Passwords for a form, the likeliest first: the page says which its pattern takes.
function passwords(rules, usual) {
  const r = rules, n = Math.min(r.max || 200, Math.max(r.min, 20)), l = [];
  if (r.sets.length || r.more) {
    const own = r.sets.concat(r.more || []);
    // (rules that name only what must be in it take letters and digits too)
    l.push(compose(n, r.more ? own : own.concat([UP, LOW, NUM].filter((s) => !own.join('').includes(s[0])))));
  } else if (n === 20) l.push(usual());
  return l.concat(compose(n, [UP, LOW, NUM, '-']), compose(n, [UP, LOW, NUM, '!@#$%']), compose(n, [UP, LOW, NUM]));
}

/* The keys in the vault */
const madeIn = (vault) => { try { return vault.load().filter((i) => i.made && i.fields.value); } catch (e) { return []; } }; // (no Keychain: nothing of it was put anywhere either)
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const find = (vault, ws, name) => madeIn(vault).find((i) => i.made.ws === ws && (i.id === name || same(i.title, name))) || null;
function add(vault, ws, name, about, o) {
  if (!NAME.test(name || '')) throw new Error('A name of letters, digits, - and _, as the services call it: CREW_INGEST_SECRET.');
  const { value, kind } = random(o);
  return vault.add('token', { value }, { title: name, made: { ws, about: String(about || '').trim().slice(0, 200), kind, to: [] } });
}
// Where one was put: a place once, with the last time. Written down at most once an hour for the same place (a script's many calls).
function put(vault, items, conn, what) {
  let news = false;
  for (const i of items) {
    const l = i.made.to || (i.made.to = []), had = l.find((x) => x.conn === conn.id && x.what === what);
    if (had && Date.now() - had.at < 3600000) continue;
    if (had) had.at = Date.now(); else l.push({ conn: conn.id, name: conn.name, what, at: Date.now() });
    i.used = Date.now(); news = true;
  }
  if (news) vault.save();
}
const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// One, for an agent: all but the value.
const say = (i) => [i.id, 'made key', `“${i.title}”`, i.made.kind, i.made.about ? `for: ${i.made.about}` : '', `made ${day(i.created)}`,
  i.made.to && i.made.to.length ? `put in ${i.made.to.map((x) => `${x.conn} (${x.what}, ${day(x.at)})`).join('; ')}` : 'not put anywhere yet'].filter(Boolean).join(' · ');

/* In: {{key NAME}} becomes the value */
// Also as a form or a script's library writes it in an address-coded body: %7B%7Bkey+NAME%7D%7D.
const SPOT = /\{\{\s*key\s+([A-Za-z0-9_-]+)\s*\}\}|%7B%7B(?:\+|%20)*key(?:\+|%20)+([A-Za-z0-9_-]+?)(?:\+|%20)*%7D%7D/gi;
const has = (s) => typeof s === 'string' && s.search(SPOT) >= 0;
// Which quotes a shell command is in at a place.
function quoted(s) {
  let q = '';
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '\\' && q !== "'") i++; else if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; }
  return q;
}
// how: '' as it is, 'form' (an address-coded body), 'shell'. isConn(name): a connection's (handover.js: a temporary key of its own).
// A name nobody knows, where a value stands by itself, is refused: a service would keep the words as its key.
function fill(vault, ws, text, how, isConn) {
  const used = [];
  const out = String(text).replace(SPOT, (raw, a, b, at, whole) => {
    const name = a || b, i = find(vault, ws, name);
    if (!i) {
      const alone = b || !/[^\s"'`=:&,;\\]/.test((whole[at - 1] || '') + (whole[at + raw.length] || ''));
      if (alone && !(isConn && isConn(name))) throw new Error(`No key “${name}” here (pyl vault list). To make it: pyl vault new ${name}`);
      return raw;
    }
    if (!used.includes(i)) used.push(i);
    const v = i.fields.value;
    if (b || how === 'form') return encodeURIComponent(v);
    if (how !== 'shell' || /^[A-Za-z0-9]+$/.test(v)) return v;
    const q = quoted(whole.slice(0, at));
    return q === "'" ? v : q ? `"'${v}'"` : `'${v}'`;
  });
  return { text: out, used };
}

/* Out: a value never comes back */
// Hidden wherever eight characters in a row are a key's (a page or a log often shows only its beginning), in any case, also
// as an address, a page's source or base64 (a Basic sign-in) writes it.
const LEAST = 8;
function spellings(v) {
  const l = new Set([v, encodeURIComponent(v), v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), JSON.stringify(v).slice(1, -1), JSON.stringify(JSON.stringify(v)).slice(3, -3)]);
  // (base64 of it with 0, 1 or 2 characters before it, without the ends those and what follows change)
  if (v.length >= LEAST) for (let n = 0; n < 3; n++) l.add(Buffer.from('x'.repeat(n) + v).toString('base64').replace(/=+$/, '').slice(n ? n + 1 : 0, -1));
  return l;
}
let table = { sig: '', grams: new Map(), size: [] };
function tableOf(vault) {
  const l = madeIn(vault), sig = l.map((i) => `${i.id} ${i.title} ${i.fields.value}`).join('\n');
  if (sig === table.sig) return table;
  const grams = new Map(), size = new Set();
  for (const i of l) {
    for (const f of spellings(i.fields.value)) {
      const s = f.toLowerCase(), g = Math.min(LEAST, s.length);
      size.add(g);
      for (let k = 0; k + g <= s.length; k++) if (!grams.has(s.slice(k, k + g))) grams.set(s.slice(k, k + g), i.title);
    }
  }
  return (table = { sig, grams, size: [...size] });
}
// Where in a text: [from, to, the key's name].
function spots(vault, text) {
  const { grams, size } = tableOf(vault), out = [];
  if (!grams.size) return out;
  const s = text.replace(/[A-Z]+/g, (m) => m.toLowerCase()); // (as long as before, which toLowerCase of all isn't in every language)
  for (let i = 0; i < s.length; i++) for (const g of size) {
    const name = i + g <= s.length && grams.get(s.slice(i, i + g));
    if (!name) continue;
    const last = out[out.length - 1];
    if (last && i <= last[1]) last[1] = Math.max(last[1], i + g); else out.push([i, i + g, name]);
  }
  return out;
}
function hide(vault, text) {
  if (typeof text !== 'string' || !text) return text;
  let out = '', at = 0;
  for (const [a, b, name] of spots(vault, text)) { out += text.slice(at, a) + `•••• (the key ${name})`; at = b; }
  return at ? out + text.slice(at) : text;
}
// In bytes (an answer for a script, a file): stars, as many as there were, so the rest stays as it was.
function hideBuf(vault, buf) {
  if (typeof buf === 'string') buf = Buffer.from(buf);
  if (!Buffer.isBuffer(buf) || !buf.length || !tableOf(vault).grams.size) return buf;
  let out = buf;
  if (buf.length > 8e6) { // (a long file: only the values as they are, or looking takes seconds)
    for (const i of madeIn(vault)) for (let at = buf.indexOf(i.fields.value); at >= 0; at = buf.indexOf(i.fields.value, at + 1)) { if (out === buf) out = Buffer.from(buf); out.fill('*', at, at + i.fields.value.length); }
    return out;
  }
  for (const [a, b] of spots(vault, buf.toString('latin1'))) { if (out === buf) out = Buffer.from(buf); out.fill('*', a, b); }
  return out;
}
const shows = (vault, text) => { const l = spots(vault, String(text || '')); return l.length ? l[0][2] : ''; };
const any = (vault) => madeIn(vault).length > 0;

/* On a page (run in it, and in its frames) */
// All its words and what its fields hold, but for boxes that show dots: does a picture of it show a key? Told here, not in the page.
const WORDS = `(() => { const out = [], into = (d) => {
  const w = (d.ownerDocument || d).createTreeWalker(d, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (n.nodeType === 1 && /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  let s = ''; const roots = [];
  while (w.nextNode()) { const n = w.currentNode; if (n.nodeType === 3) s += n.data; else { if (n.shadowRoot) roots.push(n.shadowRoot); if (/^(INPUT|TEXTAREA)$/.test(n.tagName) && !/^(password|hidden)$/.test(n.type)) out.push(n.value); } }
  out.push(s); roots.forEach(into); };
  into(document); return out.join('\\n'); })()`;
// What stands in its boxes that show dots.
const DOTS = `(() => { const out = [], into = (d) => { for (const e of d.querySelectorAll('*')) { if (e.shadowRoot) into(e.shadowRoot);
  if (e.tagName === 'INPUT' && e.value.length > 3 && (e.type === 'password' || /disc|circle|square/.test(getComputedStyle(e).webkitTextSecurity || ''))) out.push(e.value); } }; into(document); return out; })()`;
async function inPage(tab, code) {
  const late = (p) => Promise.race([p.catch(() => null), new Promise((r) => setTimeout(r, 2000, null))]);
  const frames = tab.wc.mainFrame.framesInSubtree.length > 1 ? (await late(tab.frames(800))) || [] : [];
  return (await Promise.all([late(tab.evalIsolated(code, 'pylon-keys')), ...frames.filter((f) => !f.hung).map((f) => late(tab.evalFrame(f, code, 'pylon-keys')))])).filter(Boolean);
}
const onPage = async (vault, tab) => (any(vault) ? shows(vault, (await inPage(tab, WORDS)).join('\n')) : '');
const typedOn = async (tab) => (await inPage(tab, DOTS)).flat().map(String);

// A card that asks a person to make up a key or a password: that's this file's work. (What stands in quotes is a button's or a box's name.)
const asksOne = (say) => {
  const s = String(say).replace(/“[^”]*”|"[^"]*"/g, ' ');
  return /\b(make up|come up with|think of|invent|generate|choose|pick|create|make|set)\b[^.;]{0,40}\b(random|new|strong|secure|long|same|own|\d+)\b[^.;]{0,40}\b(key|secret|password|passphrase|token|characters|letters|string)\b/i.test(s)
    || /\brandom (letters|characters|digits|string|key|secret|password|token)\b|\bpassword (manager|generator)\b/i.test(s);
};

module.exports = { random, rulesOf, takes, spellings, passwords, find, add, put, say, has, fill, hide, hideBuf, shows, any, onPage, typedOn, asksOne };
