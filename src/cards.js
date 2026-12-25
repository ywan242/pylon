'use strict';
// Cards: the vault's cards, what agents may pay with each (the user's rules), the payments they
// made, and filling a card into a checkout. A checkout's card fields often sit in frames from the
// payment company's own site (Stripe, Shopify): Pylon looks in every frame of the page, and the
// numbers go from the vault into the page without passing through any agent.
const fs = require('fs');
const KEEP = require('./keep');
const path = require('path');
const { guess, valueFor, brand } = require('./vault');

const digits = (s) => String(s || '').replace(/\D/g, '');
const money = (n, cur) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(n); } catch (e) { return `${cur || ''} ${Number(n).toFixed(2)}`.trim(); } };
const CARD_KINDS = new Set(['cc-number', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-name']);
// Filled in this order: some forms move on to the next box once one is full.
const ORDER = ['cc-number', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-name'];
// The card's billing address, filled into boxes the checkout leaves empty (never a shipping one).
const ADDR_KINDS = ['line1', 'line2', 'city', 'region', 'postal', 'country'];
const US_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const COUNTRIES = [['US', 'USA', 'United States', 'United States of America'], ['CA', 'CAN', 'Canada'], ['GB', 'UK', 'United Kingdom', 'Great Britain'], ['AU', 'Australia'], ['DE', 'Germany'], ['FR', 'France'], ['JP', 'Japan'], ['CN', 'China'], ['IN', 'India'], ['MX', 'Mexico']];
// The ways a page may write a state or country: "CA" or "California"; "US" or "United States".
function addrVals(g, v) {
  const s = String(v || '').trim();
  if (!s) return [];
  if (g === 'region') {
    const up = s.toUpperCase();
    if (US_STATES[up]) return [up, US_STATES[up]];
    const code = Object.keys(US_STATES).find((k) => US_STATES[k].toLowerCase() === s.toLowerCase());
    return code ? [US_STATES[code], code] : [s];
  }
  if (g === 'country') { const row = COUNTRIES.find((r) => r.some((x) => x.toLowerCase() === s.toLowerCase())); return row ? [s].concat(row.filter((x) => x !== s)) : [s]; }
  return [s];
}

// Run in each frame of the page.
const FIELDS = 'document.querySelectorAll(\'input, select\')';
const SCAN = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && !el.disabled; };
  const labelOf = (el) => ((el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label') || el.getAttribute('data-placeholder') || '').slice(0, 80);
  return Array.from(${FIELDS}).map((el, i) => ({ i, tag: el.tagName, type: el.type || '', name: el.name || '', id: el.id || '', ac: el.getAttribute('autocomplete') || '', label: labelOf(el), placeholder: el.placeholder || '', maxLength: el.maxLength, shown: vis(el), filled: el.tagName !== 'SELECT' && !!el.value, ship: /ship|deliver/i.test((el.getAttribute('autocomplete') || '') + ' ' + el.name + ' ' + el.id) }));
})()`;
// Web components keep their own part of the page (a shadow root), which the page's text leaves out: read too.
const SAYS = `(() => {
  const roots = [], look = (r) => { for (const el of r.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); look(el.shadowRoot); } };
  look(document);
  const text = [document.body ? document.body.innerText : ''].concat(roots.map((r) => Array.from(r.children).filter((el) => !/^(STYLE|SCRIPT|TEMPLATE|SLOT)$/.test(el.tagName) && el.innerText).map((el) => el.innerText).join('\\n'))).join('\\n');
  const amounts = text.match(/(?:[$€£¥₹]|\\b[A-Z]{3}\\b)\\s?\\d[\\d.,' \\u00a0\\u202f]*|\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+(?:[.,]\\d{1,2})?\\s?(?:[€£¥₹$]|\\b(?:USD|EUR|GBP|CAD|AUD|JPY|CHF|CNY|kr|zł)\\b)|\\d[\\d.,']*\\s?(?:[€£¥₹$]|\\b(?:USD|EUR|GBP|CAD|AUD|JPY|CHF|CNY|kr|zł)\\b)|\\d[\\d.,']*[.,]\\d{2}(?!\\d)/g) || [];
  // Every other number too (a total may have no currency), but a clock's, which never stands still.
  const numbers = text.replace(/\\d{1,3}(?::\\d{2}){1,2}/g, ' ').replace(/\\d+\\s?(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?)\\b/gi, ' ').match(/\\d{1,3}(?:[\\u00a0\\u202f]\\d{3})+(?:[.,]\\d{1,2})?|\\d(?:[\\d.,']*\\d)?/g) || [];
  const card = /\\bcc-|card|cvc|cvv|csc|expir/i;
  const filled = [document].concat(roots).flatMap((r) => Array.from(r.querySelectorAll('input, select, textarea'))).filter((el) => !['hidden', 'password', 'submit', 'button', 'image', 'file'].includes(el.type) && !card.test([el.name, el.id, el.autocomplete, el.placeholder].join(' ')))
    .map((el) => (['checkbox', 'radio'].includes(el.type) ? (el.checked ? el.name + '=' + el.value : '') : el.value ? (el.name || el.id) + ':' + String(el.value).slice(0, 200) : '')).filter(Boolean);
  return { amounts: amounts.map((x) => x.trim()), numbers, filled };
})()`;
// A number as a page writes it: "1,234.50", "1.234,50", "1 234", "39". The last mark is the decimal one when one or two digits follow it.
function valueOf(x) {
  const s = String(x).replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, ''), m = /^([\d.,]*?)[.,](\d{1,2})$/.exec(s);
  return m ? Number(`${digits(m[1]) || 0}.${m[2]}`) : Number(digits(s));
}
// Whether the page shows this amount anywhere.
const shows = (says, amount) => says.amounts.concat(says.numbers).some((x) => Math.abs(valueOf(x) - amount) < 0.005);
const count = (l) => { const m = new Map(); for (const x of l) m.set(x, (m.get(x) || 0) + 1); return m; };
const without = (a, b) => { const m = count(b); return a.filter((x) => { const n = m.get(x) || 0; if (n) m.set(x, n - 1); return !n; }); };
// Numbers that move by themselves (how many are looking at this, a countdown): seen by reading the page twice, and
// left out of what's compared. Never one with a currency (those are amounts), nor the one that's to be paid.
function moving(a, b, amount) {
  return a.numbers.length !== b.numbers.length ? [] : b.numbers.map((x, i) => (x !== a.numbers[i] && valueOf(x) !== amount && valueOf(a.numbers[i]) !== amount ? i : -1)).filter((i) => i >= 0);
}
const still = (says, l, n) => (says.numbers.length === n ? Object.assign({}, says, { numbers: says.numbers.map((x, i) => (l.includes(i) ? '0' : x)) }) : says);
// Which numbers are different, in words for the agent.
function moved(was, now) {
  const gone = without(was.numbers, now.numbers).slice(0, 4), come = without(now.numbers, was.numbers).slice(0, 4);
  return gone.length || come.length ? ` (${[gone.length ? `gone: ${gone.join(', ')}` : '', come.length ? `new: ${come.join(', ')}` : ''].filter(Boolean).join('; ')})` : '';
}
// With the card filled in: an amount that's another one, or a number that went. (A new number alone may be the
// card's own, drawn on the page as it's typed; the 0000 or 1234 5678 9012 3456 that stood there for it may go.)
function otherTotal(was, now) {
  const gone = without(was.numbers, now.numbers).filter((x) => !/^0+$/.test(x));
  return JSON.stringify(was.amounts) !== JSON.stringify(now.amounts) || (gone.length > 0 && !(gone.length > 2 && gone.every((x) => /^\d{4}$/.test(x))));
}
const focusIn = (i) => `(() => { const el = ${FIELDS}[${i}]; if (!el) return false; el.focus(); if (el.select) { try { el.select(); } catch (e) { /* not text */ } } return document.activeElement === el; })()`;
const lengthIn = (i) => `(() => { const el = ${FIELDS}[${i}]; return el ? String(el.value || '').replace(/\\s/g, '').length : -1; })()`;
// The page's own value setter and events, for a box that didn't take typing, and for selects.
const setIn = (i, vals) => `(() => {
  const el = ${FIELDS}[${i}]; if (!el) return false;
  const want = ${JSON.stringify(vals)};
  let v = want[0];
  if (el.tagName === 'SELECT') {
    const o = Array.from(el.options).find((o) => want.some((w) => String(w).toLowerCase() === o.value.toLowerCase() || String(w).toLowerCase() === o.text.trim().toLowerCase()));
    if (!o) return false; v = o.value;
  }
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A frame's script, with a time limit: a frame that's loading or gone never answers.
const run = (frame, code, gesture) => Promise.race([frame.executeJavaScript(code, !!gesture), sleep(4000).then(() => { throw new Error('No answer from the frame'); })]);

class Cards {
  constructor({ vault, dir }) {
    this.vault = vault;
    this.file = path.join(dir, 'cards.json');
    this.d = null;
    this.onChange = () => {};
  }
  data() {
    if (!this.d) { this.d = KEEP.readJson(this.file, {}, KEEP.isMap); }
    this.d.rules = this.d.rules || {};
    this.d.payments = this.d.payments || [];
    return this.d;
  }
  save() { KEEP.writeJson(this.file, this.d); this.onChange(); }

  // What the user lets agents do with a card. A new card: agents may use it, every payment asks.
  rules(id) { return Object.assign({ agents: true, perPay: 0, perMonth: 0, askCvc: false }, this.data().rules[id] || {}); }
  setRules(id, patch) {
    this.vault.get(id);
    const r = this.rules(id), p = patch || {};
    if (p.agents !== undefined) r.agents = !!p.agents;
    if (p.askCvc !== undefined) r.askCvc = !!p.askCvc;
    for (const k of ['perPay', 'perMonth']) if (p[k] !== undefined) r[k] = Math.max(0, Math.round((Number(String(p[k]).replace(/[^0-9.]/g, '')) || 0) * 100) / 100);
    this.data().rules[id] = r;
    this.save();
    return r;
  }
  cards() { return this.vault.load().filter((i) => i.kind === 'card'); }
  label(i) { return `${i.title} ·· ${digits(i.fields.number).slice(-4)}`; }
  short(i) { return `${brand(i.fields.number)} ${digits(i.fields.number).slice(-4)}`; }
  spent(id) {
    const now = new Date();
    return this.data().payments.filter((p) => p.card === id && p.status === 'paid' && new Date(p.at).getMonth() === now.getMonth() && new Date(p.at).getFullYear() === now.getFullYear())
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  }
  // Why this card can't pay this much, or '' when it can.
  over(i, amount) {
    const r = this.rules(i.id);
    if (!r.agents) return 'agents can’t use it';
    if (r.perPay && amount > r.perPay) return `up to ${money(r.perPay)} a payment`;
    if (r.perMonth && this.spent(i.id) + amount > r.perMonth) return `${money(r.perMonth)} a month, ${money(this.spent(i.id))} spent`;
    return '';
  }
  record(p) {
    const d = this.data();
    d.payments.unshift(Object.assign({ id: 'pay' + Date.now().toString(36), at: Date.now() }, p));
    d.payments = d.payments.slice(0, 300);
    this.save();
  }
  forUser() {
    return {
      cards: this.cards().map((i) => ({ id: i.id, title: i.title, brand: brand(i.fields.number), last4: digits(i.fields.number).slice(-4), exp: i.fields.exp || '', name: i.fields.name || '', hasCvc: !!i.fields.cvc, rules: this.rules(i.id), spent: this.spent(i.id), used: i.used || 0,
        address: ((a) => (a ? { id: a.id, title: a.title, line: Cards.line(a) } : null))(this.billingOf(i.id)) })),
      addresses: this.addresses().map((a) => ({ id: a.id, title: a.title, line: Cards.line(a) })),
      payments: this.data().payments.slice(0, 50),
    };
  }
  removed(id) { const d = this.data(); delete d.rules[id]; if (d.billing) delete d.billing[id]; this.save(); }
  // A card's billing address: an address item in the vault, so other cards can use it too.
  addresses() { return this.vault.load().filter((i) => i.kind === 'address'); }
  billingOf(id) { const a = (this.data().billing || {})[id]; return a ? this.addresses().find((i) => i.id === a) || null : null; }
  setBilling(id, addressId) {
    const d = this.data();
    d.billing = d.billing || {};
    if (addressId) { this.vault.get(addressId); d.billing[id] = addressId; } else delete d.billing[id];
    this.save();
  }
  static line(a) { const f = a.fields || {}; return [[f.line1, f.line2].filter(Boolean).join(', '), f.city, [f.region, f.postal].filter(Boolean).join(' '), f.country].filter(Boolean).join(', '); }

  // The card fields on a tab's page, in every frame: [{ frame, i, g, maxLength }].
  // What the page asks for, in every frame: the amounts it shows, and what's filled in or ticked (never the
  // card's own boxes). To tell whether it is still the page the user said yes to.
  async pageSays(wc) {
    const out = { amounts: [], numbers: [], filled: [] };
    let frames = [];
    try { frames = wc.mainFrame.framesInSubtree; } catch (e) { return out; }
    for (const frame of frames) {
      let r;
      try { r = await run(frame, SAYS); } catch (e) { continue; }
      out.amounts.push(...r.amounts); out.numbers.push(...r.numbers); out.filled.push(...r.filled);
    }
    return out;
  }
  async fieldsOn(wc) {
    const out = [];
    let frames = [];
    try { frames = wc.mainFrame.framesInSubtree; } catch (e) { return out; }
    for (const frame of frames) {
      let list;
      try { list = await run(frame, SCAN); } catch (e) { continue; } // still loading, or gone
      for (const d of list || []) {
        if (!d.shown) continue;
        const g = guess(d);
        if (out.some((x) => x.g === g)) continue;
        if (CARD_KINDS.has(g)) out.push({ frame, i: d.i, g, maxLength: d.maxLength, tag: d.tag });
        else if (ADDR_KINDS.includes(g) && !d.ship && !d.filled) out.push({ frame, i: d.i, g, maxLength: d.maxLength, tag: d.tag, addr: true });
      }
    }
    const at = (g) => (ORDER.includes(g) ? ORDER.indexOf(g) : 10 + ADDR_KINDS.indexOf(g));
    return out.sort((a, b) => at(a.g) - at(b.g));
  }
  // Fill a card into the fields found. cvc: one typed for this payment (else the vault's).
  // typeText: types into the box that has focus, through the browser's own input (the debugger's
  // Input.insertText; WebContents.insertText crashes a page when the box is in another site's frame).
  // addr: the card's billing address, for the address boxes. Returns the kinds filled, the card
  // boxes that wouldn't take a value, and the address boxes left empty (none saved, or refused).
  async fill(fields, item, cvc, typeText, addr) {
    const card = Object.assign({}, item, { fields: Object.assign({}, item.fields, cvc ? { cvc } : {}) });
    const done = [], failed = [], noAddr = [];
    for (const f of fields) {
      let vals;
      if (f.addr) {
        vals = addr ? addrVals(f.g, addr.fields[f.g]) : [];
        if (!vals.length) { if (f.g === 'postal' || f.g === 'line1') noAddr.push(f.g); continue; }
      } else {
        const v = valueFor(card, f.g, { maxLength: f.maxLength });
        if (v === null || v === undefined || v === '') continue;
        vals = Array.isArray(v) ? v : [String(v)];
      }
      let ok = false;
      try {
        if (f.tag === 'SELECT') ok = await run(f.frame, setIn(f.i, vals), true);
        else {
          // Typed, as a person would: a payment company's box formats and checks what's typed.
          if (typeText && await run(f.frame, focusIn(f.i), true)) {
            await typeText(vals[0]);
            await sleep(150);
            const len = await run(f.frame, lengthIn(f.i));
            ok = f.g === 'cc-name' || f.addr ? len > 0 : len > 0 && len >= digits(vals[0]).length;
          }
          if (!ok) ok = await run(f.frame, setIn(f.i, vals), true);
        }
      } catch (e) { ok = false; }
      if (ok) done.push(f.g); else if (f.addr) noAddr.push(f.g); else failed.push(f.g);
      await sleep(120);
    }
    return { done, failed, noAddr };
  }
}

const WORDS = { 'cc-number': 'number', 'cc-exp': 'expiry', 'cc-exp-month': 'expiry month', 'cc-exp-year': 'expiry year', 'cc-csc': 'security code', 'cc-name': 'name on card',
  line1: 'street', line2: 'apartment', city: 'city', region: 'state', postal: 'ZIP', country: 'country' };

module.exports = { Cards, money, WORDS, shows, moving, still, moved, otherTotal };
