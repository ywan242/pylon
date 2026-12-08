'use strict';
// Cards: the vault's cards, what agents may pay with each (the user's rules), the payments they
// made, and filling a card into a checkout. A checkout's card fields often sit in frames from the
// payment company's own site (Stripe, Shopify): Pylon looks in every frame of the page, and the
// numbers go from the vault into the page without passing through any agent.
const fs = require('fs');
const path = require('path');
const { guess, valueFor, brand } = require('./vault');

const digits = (s) => String(s || '').replace(/\D/g, '');
const money = (n, cur) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(n); } catch (e) { return `${cur || ''} ${Number(n).toFixed(2)}`.trim(); } };
const CARD_KINDS = new Set(['cc-number', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-name']);
// Filled in this order: some forms move on to the next box once one is full.
const ORDER = ['cc-number', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-name'];

// Run in each frame of the page.
const FIELDS = 'document.querySelectorAll(\'input, select\')';
const SCAN = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && !el.disabled; };
  const labelOf = (el) => ((el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label') || el.getAttribute('data-placeholder') || '').slice(0, 80);
  return Array.from(${FIELDS}).map((el, i) => ({ i, tag: el.tagName, type: el.type || '', name: el.name || '', id: el.id || '', ac: el.getAttribute('autocomplete') || '', label: labelOf(el), placeholder: el.placeholder || '', maxLength: el.maxLength, shown: vis(el) }));
})()`;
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
    if (!this.d) { try { this.d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { this.d = {}; } }
    this.d.rules = this.d.rules || {};
    this.d.payments = this.d.payments || [];
    return this.d;
  }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.d, null, 1)); this.onChange(); }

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
      cards: this.cards().map((i) => ({ id: i.id, title: i.title, brand: brand(i.fields.number), last4: digits(i.fields.number).slice(-4), exp: i.fields.exp || '', name: i.fields.name || '', hasCvc: !!i.fields.cvc, rules: this.rules(i.id), spent: this.spent(i.id), used: i.used || 0 })),
      payments: this.data().payments.slice(0, 50),
    };
  }
  removed(id) { const d = this.data(); if (d.rules[id]) { delete d.rules[id]; this.save(); } }

  // The card fields on a tab's page, in every frame: [{ frame, i, g, maxLength }].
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
        if (CARD_KINDS.has(g) && !out.some((x) => x.g === g)) out.push({ frame, i: d.i, g, maxLength: d.maxLength, tag: d.tag });
      }
    }
    return out.sort((a, b) => ORDER.indexOf(a.g) - ORDER.indexOf(b.g));
  }
  // Fill a card into the fields found. cvc: one typed for this payment (else the vault's).
  // typeText: types into the box that has focus, through the browser's own input (the debugger's
  // Input.insertText; WebContents.insertText crashes a page when the box is in another site's frame).
  // Returns the kinds filled and the ones that wouldn't take a value.
  async fill(fields, item, cvc, typeText) {
    const card = Object.assign({}, item, { fields: Object.assign({}, item.fields, cvc ? { cvc } : {}) });
    const done = [], failed = [];
    for (const f of fields) {
      let v = valueFor(card, f.g, { maxLength: f.maxLength });
      if (v === null || v === undefined || v === '') continue;
      const vals = Array.isArray(v) ? v : [String(v)];
      let ok = false;
      try {
        if (f.tag === 'SELECT') ok = await run(f.frame, setIn(f.i, vals), true);
        else {
          // Typed, as a person would: a payment company's box formats and checks what's typed.
          if (typeText && await run(f.frame, focusIn(f.i), true)) {
            await typeText(vals[0]);
            await sleep(150);
            const len = await run(f.frame, lengthIn(f.i));
            ok = f.g === 'cc-name' ? len > 0 : len > 0 && len >= digits(vals[0]).length;
          }
          if (!ok) ok = await run(f.frame, setIn(f.i, vals), true);
        }
      } catch (e) { ok = false; }
      (ok ? done : failed).push(f.g);
      await sleep(120);
    }
    return { done, failed };
  }
}

const WORDS = { 'cc-number': 'number', 'cc-exp': 'expiry', 'cc-exp-month': 'expiry month', 'cc-exp-year': 'expiry year', 'cc-csc': 'security code', 'cc-name': 'name on card' };

module.exports = { Cards, money, WORDS };
