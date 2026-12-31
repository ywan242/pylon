'use strict';
// The vault: sign-ins, cards, addresses and personal details, encrypted with a key the macOS
// Keychain keeps (Electron's safeStorage). Agents see only names and which fields an item has;
// the browser itself puts the values into the page, so they never pass through an agent.
const fs = require('fs');
const KEEP = require('./keep');
const MK = require('./made-keys');
const path = require('path');
const crypto = require('crypto');

const KINDS = {
  login: { name: 'Sign-in', fields: [['username', 'Username or email'], ['password', 'Password', true]] },
  card: { name: 'Card', fields: [['name', 'Name on card'], ['number', 'Card number', true], ['exp', 'Expiry (MM/YY)'], ['cvc', 'Security code', true]] },
  address: { name: 'Address', fields: [['name', 'Full name'], ['line1', 'Street address'], ['line2', 'Apartment, suite'], ['city', 'City'], ['region', 'State or region'], ['postal', 'Postal code'], ['country', 'Country'], ['phone', 'Phone'], ['email', 'Email']] },
  identity: { name: 'Personal info', fields: [['first', 'First name'], ['last', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['birthday', 'Birthday'], ['company', 'Company']] },
  note: { name: 'Secure note', fields: [['text', 'Note', true]] },
  token: { name: 'API token', fields: [['value', 'Token', true]] },
  // A passkey Pylon made for a site (see passkeys-main.js). Its site is the passkey's
  // relying party (rpId); the private key never leaves the vault except into the tab's
  // authenticator, for one request the user approved with Touch ID.
  // An SSH key Pylon keeps for connections (see ssh-keys.js); agents never see it.
  sshkey: { name: 'SSH key', fields: [['key', 'Private key', true], ['fingerprint', 'Fingerprint'], ['from', 'Imported from'], ['passphrase', 'Has a passphrase']] },
  passkey: { name: 'Passkey', fields: [['user', 'Account'], ['credentialId', 'Credential ID'], ['userHandle', 'User handle'], ['displayName', 'Display name'], ['key', 'Private key', true], ['signCount', 'Times used']] },
};

/* ---------- What a form field is for ---------- */
// d: { type, name, id, ac (autocomplete), label, placeholder, tag }
const AC = {
  username: 'username', 'current-password': 'password', password: 'password', 'new-password': 'new-password', email: 'email',
  tel: 'tel', 'tel-national': 'tel', 'tel-country-code': 'tel-cc', 'tel-area-code': 'tel-area', 'tel-local': 'tel-local', name: 'name', 'given-name': 'given-name', 'family-name': 'family-name',
  'cc-name': 'cc-name', 'cc-number': 'cc-number', 'cc-exp': 'cc-exp', 'cc-exp-month': 'cc-exp-month', 'cc-exp-year': 'cc-exp-year',
  'cc-csc': 'cc-csc', 'street-address': 'line1', 'address-line1': 'line1', 'address-line2': 'line2', 'address-level2': 'city',
  'address-level1': 'region', 'postal-code': 'postal', country: 'country', 'country-name': 'country', organization: 'organization', bday: 'bday',
  'one-time-code': 'otp',
};
function guess(d) {
  const type = String(d.type || '').toLowerCase();
  if (['hidden', 'submit', 'button', 'reset', 'checkbox', 'radio', 'file', 'image', 'search', 'range', 'color'].includes(type)) return null;
  const ac = String(d.ac || '').toLowerCase().split(/\s+/).filter((t) => t && !/^(section-|shipping|billing|home|work|mobile|fax|pager|webauthn|on|off)/.test(t)).pop();
  if (ac && AC[ac]) return AC[ac];
  if (type === 'password') return /new|confirm|repeat|again/i.test(`${d.name} ${d.id} ${d.ac} ${d.label}`) ? 'new-password' : 'password';
  // Names as words: shippingCity and shipping_city are both "shipping city".
  const hay = `${d.name || ''} ${d.id || ''} ${d.label || ''} ${d.placeholder || ''}`.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  if (/one.?time|otp|verification.?code|2fa|totp/.test(hay)) return 'otp';
  if (/card.?num|cc.?num|cardnumber|ccnum|\bcard no\b|credit.?card/.test(hay)) return 'cc-number';
  if (/\bcvc|\bcvv|\bcsc|security.?code|card.?code|card.?verification/.test(hay)) return 'cc-csc';
  if (/name.?on.?card|card.?holder|cc.?name|cardholder/.test(hay)) return 'cc-name';
  if (/exp/.test(hay) && /month|\bmm\b/.test(hay) && !/yy/.test(hay)) return 'cc-exp-month';
  if (/exp/.test(hay) && /year|\byy(yy)?\b/.test(hay) && !/mm/.test(hay)) return 'cc-exp-year';
  if (/expir|\bexp\b|exp.?date|mm.?\/?.?yy/.test(hay)) return 'cc-exp';
  if (type === 'email' || /e.?mail/.test(hay)) return 'email';
  // A phone split in two (AWS: "Country code" and "Number"): the code is its own part.
  if (/phone|mobile|\btel\b/.test(hay) && /country.?code|dial.?code|calling.?code/.test(hay)) return 'tel-cc';
  if (type === 'tel' || /phone|mobile|\btel\b/.test(hay)) return 'tel';
  if (/user.?name|\blogin\b|user.?id|\buser\b|account.?name/.test(hay)) return 'username';
  if (/first.?name|given.?name|\bf.?name\b|forename/.test(hay)) return 'given-name';
  if (/last.?name|surname|family.?name|\bl.?name\b/.test(hay)) return 'family-name';
  if (/full.?name|your.?name|^\s*name\s*$|\bname\b/.test(hay) && !/user|company|business|card/.test(hay)) return 'name';
  if (/address.?(line)?.?2|\bapt\b|apartment|suite|\bunit\b/.test(hay)) return 'line2';
  if (/address|street|addr/.test(hay) && !/e.?mail/.test(hay)) return 'line1';
  if (/\bcity\b|town|locality|suburb/.test(hay)) return 'city';
  if (/\bstate\b|province|region|county/.test(hay)) return 'region';
  if (/\bzip|postal|post.?code|postcode/.test(hay)) return 'postal';
  if (/country/.test(hay)) return 'country';
  if (/company|organi[sz]ation|business.?name/.test(hay)) return 'organization';
  if (/birth|bday|\bdob\b/.test(hay)) return 'bday';
  return null;
}

const digits = (s) => String(s || '').replace(/\D/g, '');
function brand(num) {
  const n = digits(num);
  if (/^4/.test(n)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(n)) return 'Mastercard';
  if (/^3[47]/.test(n)) return 'Amex';
  if (/^6(011|5)/.test(n)) return 'Discover';
  return 'Card';
}
function expParts(exp) {
  const m = String(exp || '').match(/(\d{1,2})\s*[/\-.\s]\s*(\d{2,4})/);
  if (!m) return null;
  const mm = m[1].padStart(2, '0');
  const yyyy = m[2].length === 2 ? '20' + m[2] : m[2];
  return { mm, yy: yyyy.slice(-2), yyyy };
}

// A phone number from a form's parts: "+1 404 555 0100" from a country code box and a number box.
function phoneOf(by) {
  const num = (by.tel || [by['tel-area'], by['tel-local']].filter(Boolean).join(' ')).trim();
  const cc = digits(by['tel-cc']);
  if (!num) return '';
  return cc && !num.startsWith('+') ? `+${cc} ${num}` : num;
}
// "+1 404 555 0100" → { cc: '1', national: '404 555 0100' }; a number without a + has no code.
function phoneParts(p) {
  const m = /^\+(\d{1,3})[\s.-]*(.*)$/.exec(String(p || '').trim());
  return m ? { cc: m[1], national: m[2] } : { cc: '', national: String(p || '').trim() };
}

// What someone typed into a form, as vault items worth offering to save.
function fromForm(fields) {
  const by = {};
  for (const f of fields) {
    const k = guess(f);
    if (!k || !String(f.value || '').trim()) continue;
    if (!by[k]) by[k] = String(f.value).trim();
  }
  const offers = [];
  // A password being changed: the new one is what to keep; the old one says which sign-in it is.
  const pw = by['new-password'] || by.password;
  if (pw) offers.push({ kind: 'login', fields: { username: by.username || by.email || '', password: pw }, was: by.password && by.password !== pw ? by.password : '' });
  if (by['cc-number'] && digits(by['cc-number']).length >= 12) {
    let exp = by['cc-exp'] || '';
    if (!exp && by['cc-exp-month'] && by['cc-exp-year']) exp = `${by['cc-exp-month'].padStart(2, '0')}/${by['cc-exp-year'].slice(-2)}`;
    offers.push({ kind: 'card', fields: { name: by['cc-name'] || by.name || '', number: digits(by['cc-number']), exp, cvc: '' } });
  }
  if (by.line1 || (by.postal && by.city)) {
    const name = by.name || [by['given-name'], by['family-name']].filter(Boolean).join(' ');
    offers.push({ kind: 'address', fields: { name, line1: by.line1 || '', line2: by.line2 || '', city: by.city || '', region: by.region || '', postal: by.postal || '', country: by.country || '', phone: phoneOf(by), email: by.email || '' } });
  } else if (!pw && !by['cc-number']) {
    const id = { first: by['given-name'] || '', last: by['family-name'] || '', email: by.email || '', phone: phoneOf(by), birthday: by.bday || '', company: by.organization || '' };
    if (!id.first && by.name) { const p = by.name.split(/\s+/); id.first = p.shift(); id.last = p.join(' '); }
    if (Object.values(id).filter(Boolean).length >= 3) offers.push({ kind: 'identity', fields: id });
  }
  return offers;
}

// Which value goes in a field of this kind: an item's value, or a list of choices for selects.
function valueFor(item, g, input) {
  const f = item.fields || {};
  const split = (s) => { const p = String(s || '').trim().split(/\s+/); return { first: p.shift() || '', last: p.join(' ') }; };
  // On a form that splits the phone (input.splitPhone), the code and the number go in their own boxes.
  const phone = (p) => {
    if (g === 'tel-cc') return phoneParts(p).cc || null;
    if (g === 'tel') return input && input.splitPhone ? phoneParts(p).national : p;
    return undefined;
  };
  switch (item.kind) {
    case 'login':
      if (g === 'username' || g === 'email') return f.username;
      if (g === 'password') return f.password;
      return null;
    case 'card': {
      const e = expParts(f.exp);
      if (g === 'cc-number') return f.number;
      if (g === 'cc-csc') return f.cvc;
      if (g === 'cc-name') return f.name;
      if (g === 'cc-exp') return e ? (Number(input.maxLength) >= 7 ? `${e.mm}/${e.yyyy}` : `${e.mm}/${e.yy}`) : f.exp;
      if (g === 'cc-exp-month' && e) return [e.mm, String(Number(e.mm)), new Date(2000, Number(e.mm) - 1, 1).toLocaleString('en', { month: 'long' })];
      if (g === 'cc-exp-year' && e) return [e.yyyy, e.yy];
      return null;
    }
    case 'address': {
      const ph = phone(f.phone);
      if (ph !== undefined) return ph;
      const map = { line1: f.line1, line2: f.line2, city: f.city, region: f.region, postal: f.postal, country: f.country, tel: f.phone, email: f.email, name: f.name };
      if (g === 'given-name') return split(f.name).first;
      if (g === 'family-name') return split(f.name).last;
      return map[g] === undefined ? null : map[g];
    }
    case 'identity': {
      const ph = phone(f.phone);
      if (ph !== undefined) return ph;
      const map = { 'given-name': f.first, 'family-name': f.last, email: f.email, tel: f.phone, bday: f.birthday, organization: f.company, name: [f.first, f.last].filter(Boolean).join(' ') };
      return map[g] === undefined ? null : map[g];
    }
    default: return null;
  }
}

const hostOf = (s) => { try { return new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };
// A sign-in for example.com also works on accounts.example.com, and the other way round.
const sameSite = (a, b) => !!a && !!b && (a === b || a.endsWith('.' + b) || b.endsWith('.' + a));

class Vault {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'vault.bin');
    this.safe = safeStorage;
    this.items = null;
  }

  // Words to be kept somewhere, without the keys Pylon made.
  bare(s) { return MK.hide(this, s); }

  available() { try { return this.safe.isEncryptionAvailable(); } catch (e) { return false; } }

  load() {
    if (this.items) return this.items;
    if (!fs.existsSync(this.file)) { this.items = []; return this.items; }
    if (!this.available()) throw new Error('The vault can’t be opened: the Keychain isn’t available.');
    this.items = JSON.parse(this.safe.decryptString(fs.readFileSync(this.file)));
    return this.items;
  }

  save() {
    if (!this.available()) throw new Error('The vault can’t be saved: the Keychain isn’t available, so nothing would be encrypted.');
    KEEP.write(this.file, this.safe.encryptString(JSON.stringify(this.items)), { mode: 0o600 });
  }

  title(kind, fields, site) {
    if (kind === 'login') return site || 'Sign-in';
    if (kind === 'card') return brand(fields.number);
    const n = this.load().filter((i) => i.kind === kind).length + 1;
    if (kind === 'address') return n === 1 ? 'Home' : 'Address ' + n;
    if (kind === 'identity') return n === 1 ? 'Me' : 'Person ' + n;
    if (kind === 'token') return 'API token ' + n;
    return 'Note ' + n;
  }

  clean(kind, fields) {
    const out = {};
    for (const [k] of KINDS[kind].fields) out[k] = String((fields || {})[k] || '').slice(0, 200000); // long enough for any key or note
    if (kind === 'card') out.number = digits(out.number);
    return out;
  }

  add(kind, fields, o) {
    if (!KINDS[kind]) throw new Error('No kind ' + kind);
    const opts = o || {};
    const site = kind === 'login' ? hostOf(opts.site || '') : kind === 'passkey' ? String(opts.site || '').toLowerCase() : '';
    const clean = this.clean(kind, fields);
    const item = { id: 'v' + crypto.randomBytes(3).toString('hex'), kind, site, title: String(opts.title || '').trim().slice(0, 80) || this.title(kind, clean, site), fields: clean, created: Date.now(), updated: Date.now(), used: 0 };
    if (opts.made) item.made = opts.made; // one Pylon made itself (made-keys.js)
    this.load().push(item);
    this.save();
    return item;
  }

  update(id, patch) {
    const item = this.get(id);
    if (patch.title !== undefined) item.title = String(patch.title).trim().slice(0, 80) || item.title;
    if (patch.site !== undefined && item.kind === 'login') item.site = hostOf(patch.site);
    if (patch.fields) {
      const was = item.fields.value;
      item.fields = this.clean(item.kind, Object.assign({}, item.fields, patch.fields));
      if (item.made && item.fields.value !== was) delete item.made; // the user's own now
    }
    item.updated = Date.now();
    this.save();
    return item;
  }

  remove(id) { this.get(id); this.items = this.items.filter((i) => i.id !== id); this.save(); return true; }
  get(id) { const i = this.load().find((x) => x.id === id); if (!i) throw new Error('No vault item ' + id); return i; }
  // Pylon's passkeys for a relying party.
  passkeys(rpId) { return this.load().filter((i) => i.kind === 'passkey' && i.site === String(rpId || '').toLowerCase()); }
  touch(id) { try { this.get(id).used = Date.now(); this.save(); } catch (e) { /* gone */ } }

  // For the settings page: values that aren't secret are shown; secret ones only as dots.
  forUser() {
    return this.load().map((i) => {
      const fields = {};
      for (const [k, , secret] of KINDS[i.kind].fields) fields[k] = secret ? (i.fields[k] ? '•'.repeat(Math.min(12, Math.max(6, i.fields[k].length))) : '') : i.fields[k];
      let sub = '';
      if (i.made) sub = ['Made by Pylon', i.made.about, (i.made.to || []).length ? `in ${[...new Set(i.made.to.map((x) => x.name))].join(', ')}` : ''].filter(Boolean).join(' · ');
      else if (i.kind === 'login') sub = [i.site, i.fields.username].filter(Boolean).join(' · ');
      else if (i.kind === 'card') sub = `${brand(i.fields.number)} ending ${digits(i.fields.number).slice(-4)}${i.fields.exp ? ' · ' + i.fields.exp : ''}`;
      else if (i.kind === 'address') sub = [i.fields.line1, i.fields.city, i.fields.postal].filter(Boolean).join(', ');
      else if (i.kind === 'sshkey') sub = [i.fields.fingerprint, i.fields.from ? 'from ' + i.fields.from : '', i.fields.passphrase ? 'has a passphrase' : ''].filter(Boolean).join(' · ');
      else if (i.kind === 'passkey') sub = [i.site, i.fields.user].filter(Boolean).join(' · ');
      else if (i.kind === 'identity') sub = [[i.fields.first, i.fields.last].filter(Boolean).join(' '), i.fields.email].filter(Boolean).join(' · ');
      else if (i.kind === 'token') sub = [i.site, 'API token'].filter(Boolean).join(' · ');
      else sub = 'Secure note';
      return { id: i.id, kind: i.kind, title: i.title, site: i.site, sub, fields, used: i.used, updated: i.updated };
    });
  }

  // For agents: names and which fields are filled in. Never values.
  forAgent(host) {
    return this.load().filter((i) => i.kind !== 'passkey' && i.kind !== 'sshkey').map((i) => ({
      id: i.id, kind: i.kind, kindName: KINDS[i.kind].name, title: i.title, site: i.site,
      fields: KINDS[i.kind].fields.filter(([k]) => i.fields[k]).map(([k]) => k),
      matches: i.kind === 'login' ? sameSite(hostOf(host), i.site) : i.kind !== 'note',
    }));
  }

  // A form someone submitted: what's new, what would update a saved item, what's already kept.
  consider(offer, host) {
    const items = this.load();
    if (offer.kind === 'login') {
      const here = items.filter((i) => i.kind === 'login' && sameSite(i.site, host)), pw = offer.fields.password;
      if (items.some((i) => i.made && i.fields.value === pw)) return null; // a key Pylon made, typed in by an agent
      let same = here.find((i) => i.fields.username === offer.fields.username);
      // No name on the form: the one this password is (or was) of.
      if (!same && !offer.fields.username) same = here.find((i) => i.fields.password === pw) || (offer.was && here.find((i) => i.fields.password === offer.was));
      if (same) return same.fields.password === offer.fields.password ? null : { update: same.id };
      return { add: true };
    }
    const key = { card: 'number', address: 'line1', identity: 'email' }[offer.kind];
    const same = items.find((i) => i.kind === offer.kind && key && i.fields[key] && i.fields[key] === offer.fields[key]);
    return same ? null : { add: true };
  }
}

module.exports = { Vault, KINDS, guess, fromForm, valueFor, sameSite, hostOf, brand };
