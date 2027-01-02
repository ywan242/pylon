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
    if (had) had.at = Date.now(); else l.push({ conn: conn.id, name: conn.name, site: siteOf(conn.url || conn.baseUrl), what, at: Date.now() });
    i.used = Date.now(); news = true;
  }
  if (news) vault.save();
}
// (a service's website and its API are one: a key put in a sheet by the API shows on the sheet's page)
const siteOf = (u) => { try { return new URL(u).hostname.split('.').slice(-2).join('.').replace('googleapis.com', 'google.com'); } catch (e) { return ''; } };
const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// One, for an agent: all but the value.
const say = (i) => [i.id, 'made key', `“${i.title}”`, i.made.kind, i.made.about ? `for: ${i.made.about}` : '', `made ${day(i.created)}`,
  i.made.to && i.made.to.length ? `put in ${i.made.to.map((x) => `${x.conn} (${x.what}, ${day(x.at)})`).join('; ')}` : 'not put anywhere yet'].filter(Boolean).join(' · ');

/* In: {{key NAME}} becomes the value */
// Also as a form or a script's library writes it in an address-coded body: %7B%7Bkey+NAME%7D%7D.
const SPOT = /\{\{\s*key\s+([A-Za-z0-9_-]+)\s*\}\}|%7B%7B(?:\+|%20)*key(?:\+|%20)+([A-Za-z0-9_-]+?)(?:\+|%20)*%7D%7D/gi;
const has = (s) => typeof s === 'string' && s.search(SPOT) >= 0;
// Where in a shell's script a place is → { q: the quotes it's in, here: in a text given with << ('raw', or 'open': its $ are filled in),
// twice: a shell reads what stands there a second time (bash -c '…', "$(…)", ssh … <<), so no quotes of ours are sure to be right }.
const SHELL = /\b(?:ba|z|da|k|a)?sh\b/;
function placeIn(s, at) {
  let q = '', from = 0, docs = [];
  for (let i = 0; i < at; i++) {
    const c = s[i];
    if (q) {
      if (c === '\\' && q === '"') i++;
      else if (c === q) q = '';
      else if (q === '"' && (c === '`' || s.startsWith('$(', i))) { // (a command within the quotes, with quotes of its own)
        let k = i + 1;
        if (c === '`') k = s.indexOf('`', k); else for (let deep = 0; k < s.length; k++) if (s[k] === '(') deep++; else if (s[k] === ')' && !--deep) break;
        if (k < 0 || k >= at) return { q, here: '', twice: true };
        i = k;
      }
      continue;
    }
    if (c === '\\') i++;
    else if (c === '$' && s[i + 1] === "'") { // ($'…': a \' doesn't end it, and \ means something in it)
      let k = i + 2; while (k < s.length && s[k] !== "'") k += s[k] === '\\' ? 2 : 1;
      if (k >= at) return { q: "'", here: '', twice: true };
      i = k;
    } else if (c === '"' || c === "'") { q = c; from = i; }
    else if (c === '#' && (!i || /[\s;(&|]/.test(s[i - 1]))) { while (i + 1 < at && s[i + 1] !== '\n') i++; }
    else if (s.startsWith('<<<', i)) i += 2;
    else if (s.startsWith('<<', i)) {
      const m = /^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|(\\?)([\w.-]+))/.exec(s.slice(i, i + 200));
      if (m) { docs.push({ tab: !!m[1], end: m[2] || m[3] || m[5], raw: !m[5] || !!m[4], twice: SHELL.test(s.slice(s.lastIndexOf('\n', i) + 1, (s.indexOf('\n', i) + 1 || s.length + 1) - 1)) }); i += m[0].length - 1; } else i++;
    } else if (c === '\n' && docs.length) {
      let k = i + 1;
      for (const d of docs) {
        let stop = k, over = -1;
        while (stop <= s.length) { const e = s.indexOf('\n', stop), line = s.slice(stop, e < 0 ? s.length : e); if ((d.tab ? line.replace(/^\t+/, '') : line) === d.end) { over = stop; break; } if (e < 0) break; stop = e + 1; }
        if (over < 0) continue; // (never ended: it was no text, as in $((1<<2)))
        if (at < over) return { q: '', here: d.raw ? 'raw' : 'open', twice: d.twice };
        k = over;
      }
      docs = []; i = k - 1;
    }
  }
  // (bare, too: eval echo {{key K}}, sh -c echo\\ {{key K}}. And "${X:-{{key K}}}", where quotes of ours would stay in it.)
  const before = s.slice(0, q ? from : at);
  return { q, here: '', twice: q ? /(?:^|\s)-\w*c\s*$|\beval\b[^|;&\n]*$|\b(?:ssh|watch)\b[^|;&\n]*$/.test(before) || (q === '"' && /\$\{[^}]*$/.test(s.slice(from, at)))
    : /\beval\b[^|;&\n]*$|\b(?:ba|z|da|k|a)?sh\s+(?:-\w+\s+)*-\w*c\s+(?:\\.|[^\s'"\\])*$/.test(before) };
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
    if (how !== 'shell' || /^[A-Za-z0-9+/=]+$/.test(v)) return v; // (letters, digits, hex and base64 are the same to a shell, wherever they stand)
    const p = placeIn(whole, at);
    if (p.twice) throw new Error(`The key “${i.title}” has symbols, and a shell would read them its own way there. Write the command without a shell in the shell, or make a key without symbols (pyl vault new <NAME>, or --base64).`);
    if (p.here) return p.here === 'open' ? v.replace(/\$/g, '\\$&') : v;
    return p.q === "'" ? v : p.q ? `"'${v}'"` : `'${v}'`;
  });
  return { text: out, used };
}

/* Out: a value never comes back */
// Hidden wherever eight characters in a row are a key's (a page or a log often shows only its beginning), in any case, also
// as an address, a page's source, hex or base64 (a Basic sign-in) writes it. That keeps one from being shown by accident; an agent
// set on it could still have a server say it backwards.
const LEAST = 8;
function spellings(v) {
  const l = new Set([v, encodeURIComponent(v), encodeURIComponent(v).replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()), v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), JSON.stringify(v).slice(1, -1), JSON.stringify(JSON.stringify(v)).slice(3, -3)]);
  // (base64 of it with 0, 1 or 2 characters before it, without the ends those and what follows change)
  if (v.length >= LEAST) l.add(Buffer.from(v).toString('hex'));
  if (v.length >= LEAST) for (let n = 0; n < 3; n++) l.add(Buffer.from('x'.repeat(n) + v).toString('base64').replace(/=+$/, '').slice(n ? n + 1 : 0, -1));
  return l;
}
let table = { sig: '', grams: new Map(), size: [], digits: [] };
function tableOf(vault) {
  const l = madeIn(vault), sig = l.map((i) => `${i.id} ${i.title} ${i.fields.value}`).join('\n');
  if (sig === table.sig) return table;
  const grams = new Map(), size = new Set(), digits = [];
  for (const i of l) {
    // Digits only: just the whole of it, with no digit beside it, or ordinary numbers would be starred.
    if (/^\d+$/.test(i.fields.value)) { digits.push([i.fields.value, i.title]); continue; }
    const hex = Buffer.from(i.fields.value).toString('hex');
    for (const f of spellings(i.fields.value)) {
      // (hex is mostly digits: sixteen, or ordinary numbers would be starred)
      const s = f.toLowerCase(), g = Math.min(f === hex ? 16 : LEAST, s.length);
      size.add(g);
      for (let k = 0; k + g <= s.length; k++) if (!grams.has(s.slice(k, k + g))) grams.set(s.slice(k, k + g), i.title);
    }
  }
  return (table = { sig, grams, size: [...size], digits });
}
// Where in a text: [from, to, the key's name].
function spots(vault, text) {
  const { grams, size, digits } = tableOf(vault), out = [], num = (c) => c >= '0' && c <= '9';
  for (const [v, name] of digits) for (let a = text.indexOf(v); a >= 0; a = text.indexOf(v, a + 1)) if (!num(text[a - 1]) && !num(text[a + v.length])) out.push([a, a + v.length, name]);
  if (!grams.size) return out.sort((x, y) => x[0] - y[0]);
  const whole = out.splice(0);
  const s = text.replace(/[A-Z]+/g, (m) => m.toLowerCase()); // (as long as before, which toLowerCase of all isn't in every language)
  for (let i = 0; i < s.length; i++) for (const g of size) {
    const name = i + g <= s.length && grams.get(s.slice(i, i + g));
    if (!name) continue;
    const last = out[out.length - 1];
    if (last && i <= last[1]) last[1] = Math.max(last[1], i + g); else out.push([i, i + g, name]);
  }
  // (a number that stands within one of the others is hidden with it)
  return whole.length ? out.concat(whole.filter(([a, b]) => !out.some((x) => a < x[1] && b > x[0]))).sort((x, y) => x[0] - y[0]) : out;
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
  if (!Buffer.isBuffer(buf) || !buf.length || !any(vault)) return buf;
  let out = buf;
  if (buf.length > 8e6) { // (a long file: only the values as they are, or looking takes seconds)
    for (const i of madeIn(vault)) for (let at = buf.indexOf(i.fields.value); at >= 0; at = buf.indexOf(i.fields.value, at + 1)) { if (out === buf) out = Buffer.from(buf); out.fill('*', at, at + i.fields.value.length); }
    return out;
  }
  for (const [a, b] of spots(vault, buf.toString('latin1'))) { if (out === buf) out = Buffer.from(buf); out.fill('*', a, b); }
  return out;
}
// What the user typed in boxes that show dots, during a guide (typedOn): out of what's told of the page for ten minutes, or until it
// goes on to another. In answers only from eight characters: a PIN is a number like any other there. In what the page sent
// (sent), shorter ones too, where they stand alone.
const TYPED_MS = 600000;
// noted: a call as the page makes it, which may carry them however late the form is sent.
function typedIn(tab, sent, noted) {
  const t = tab.guideTyped;
  if (!t || (!noted && Date.now() - t.at > TYPED_MS)) return [];
  return [...t.boxes.values()].filter((v) => v.length >= (sent ? 4 : LEAST));
}
// (what an address or JSON writes for a sign, %22 or \n, is no letter beside it)
const lone = (s, a, b) => (!/[A-Za-z0-9]/.test(s[a - 1] || '') || /(?:%[0-9a-f]{2}|\\[a-z]|\\u[0-9a-f]{4})$/i.test(s.slice(Math.max(0, a - 6), a))) && !/[A-Za-z0-9]/.test(s[b] || '');
// A call of the page's, as it's noted (tabs.js): the words it carries, kept with it, so they stay hidden in it and its answer after
// the tab has forgotten them. null: none.
function typedNow(tab, r) {
  const l = typedIn(tab, true, true); if (!l.length) return null;
  const all = [r.url, r.postData || '', ...Object.values(r.headers || {})].map(String), in_ = l.filter((v) => all.some((s) => hideTyped(tab, s, true, [v]) !== s));
  return in_.length ? in_ : null;
}
// words: those of one call (typedNow), instead of the tab's.
function hideTyped(tab, x, sent, words) {
  const l = words ? words.filter((v) => v.length >= (sent ? 4 : LEAST)) : typedIn(tab, sent);
  if (!l.length) return x;
  if (Buffer.isBuffer(x)) {
    const s = x.toString('latin1'); let out = x;
    for (const v of l) for (const f of spellings(v)) { const k = Buffer.from(f).toString('latin1'); for (let a = s.indexOf(k); k && a >= 0; a = s.indexOf(k, a + 1)) { if (out === x) out = Buffer.from(x); out.fill('*', a, a + k.length); } }
    return out;
  }
  let s = x;
  for (const v of l) for (const f of spellings(v)) for (let a = s.indexOf(f); f && a >= 0; a = s.indexOf(f, a)) { if (v.length >= LEAST || lone(s, a, a + f.length)) { s = s.slice(0, a) + '•••• (typed by the user)' + s.slice(a + f.length); a += 24; } else a++; }
  return s;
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
// What stands in its boxes that show dots: [the box, its words]. (Its own number, so words half typed give way to the whole.)
const DOTS = `(() => { const ids = globalThis.__pylonBoxes || (globalThis.__pylonBoxes = new WeakMap()), out = [], into = (d) => { for (const e of d.querySelectorAll('*')) { if (e.shadowRoot) into(e.shadowRoot);
  if (e.tagName === 'INPUT' && e.value.length > 3 && (e.type === 'password' || /disc|circle|square/.test(getComputedStyle(e).webkitTextSecurity || ''))) { if (!ids.has(e)) ids.set(e, String(Math.random())); out.push([ids.get(e), e.value]); } } }; into(document); return out; })()`;
async function inPage(tab, code) {
  const late = (p) => Promise.race([p.catch(() => null), new Promise((r) => setTimeout(r, 2000, null))]);
  const frames = tab.wc.mainFrame.framesInSubtree.length > 1 ? (await late(tab.frames(800))) || [] : [];
  return (await Promise.all([late(tab.evalIsolated(code, 'pylon-keys')), ...frames.filter((f) => !f.hung).map((f) => late(tab.evalFrame(f, code, 'pylon-keys')))])).filter(Boolean);
}
// A page that draws its words (a sheet of Google's) can't be read here: is a part of it drawn, larger than an icon?
const DRAWN = `(() => { let n = 0; for (const c of document.querySelectorAll('canvas')) { const r = c.getBoundingClientRect(); n += Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)); } return n > 20000 ? 'drawn' : ''; })()`;
// Why there's no picture of a page: “shows the key X”, or ''. On a drawn one, any key that was put at that service may be in it.
async function onPage(vault, tab) {
  if (!any(vault)) return '';
  const k = shows(vault, (await inPage(tab, WORDS)).join('\n'));
  if (k) return `shows the key ${k}`;
  const site = siteOf(tab.wc.getURL()), i = madeIn(vault).find((x) => (x.made.to || []).some((t) => (tab.conn && t.conn === tab.conn) || (site && t.site === site)));
  return i && (await inPage(tab, DRAWN)).length ? `draws its words instead of writing them, and may show the key ${i.title}` : '';
}
// Kept on the tab while the user does their part (hideTyped).
async function typedOn(tab) {
  const l = (await inPage(tab, DOTS)).flat();
  if (l.length) { const t = tab.guideTyped || (tab.guideTyped = { boxes: new Map() }); t.at = Date.now(); for (const [id, v] of l) t.boxes.set(id, String(v)); }
}

// A card that asks a person to make up a key or a password: that's this file's work. (What stands in quotes is a button's or a box's name.)
const asksOne = (say) => {
  const s = String(say).replace(/“[^”]*”|"[^"]*"/g, ' ');
  return /\b(make up|come up with|think of|invent|generate|choose|pick|create|make|set)\b[^.;]{0,40}\b(random|new|strong|secure|long|same|own|\d+)\b[^.;]{0,40}\b(key|secret|password|passphrase|token|characters|letters|string)\b/i.test(s)
    || /\brandom (letters|characters|digits|string|key|secret|password|token)\b|\bpassword (manager|generator)\b/i.test(s);
};

module.exports = { random, rulesOf, takes, spellings, passwords, find, add, put, say, has, fill, hide, hideBuf, hideTyped, typedNow, shows, any, onPage, typedOn, asksOne };
