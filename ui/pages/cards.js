'use strict';
// Cards: your saved cards, and what agents may pay with each. Numbers stay in the vault: this page
// sends a new card's number once, when it's added, and only ever sees the last 4 after that.
const C = { cards: [], payments: [], addresses: [], pick: '' };
const COLORS = { Visa: '#1A1F71', Mastercard: '#252525', Amex: '#2E77BC', Discover: '#B4531F', Card: '#3A4150' };
const SHORT = { Visa: 'VISA', Mastercard: 'MC', Amex: 'AMEX', Discover: 'DISC', Card: 'CARD' };
const money = (n) => (n ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n) : '');
const cur = (p) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency || 'USD' }).format(p.amount); } catch (e) { return String(p.amount); } };
const PAY_STATUS = { paid: 'Paid', filled: 'Filled in', 'over-limit': 'Over limit' };

async function load() {
  const d = await call('cards-list');
  C.cards = d.cards; C.payments = d.payments; C.addresses = d.addresses || [];
  if (!C.cards.some((c) => c.id === C.pick)) C.pick = ''; // the side panel opens when you pick a card
  draw();
}
function mark(c) { return `<span class="mark" style="background:${COLORS[c.brand] || COLORS.Card}">${SHORT[c.brand] || 'CARD'}</span>`; }
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
const HERO = '<div class="hero"><div class="art" aria-hidden="true"><div class="back"></div><div class="front"><div class="chip"></div><div class="dots">•••• •••• •••• ••••</div></div></div>'
  + '<h1>Add a card for agents to pay with</h1><p>When a task reaches a checkout, you get a card to say yes. Pylon fills the card in. Agents never see the number.</p>'
  + '<button class="btn primary" data-add><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add card</button>'
  + `<div class="pts"><span>${TICK}You confirm each payment</span><span>${TICK}Set limits per card</span><span>${TICK}Kept in the vault</span></div></div>`;
function draw() {
  const none = !C.cards.length && !C.payments.length;
  $('head').hidden = none;
  $('paysWrap').hidden = none;
  if (none) { $('list').innerHTML = HERO; drawSide(); return; }
  drawList();
  drawSide();
}
function drawList() {
  $('list').innerHTML = C.cards.length ? C.cards.map((c) => `<button class="card${c.id === C.pick ? ' on' : ''}" data-card="${esc(c.id)}">${mark(c)}`
    + `<span class="grow"><div class="t">${esc(c.title)} ·· ${esc(c.last4)}</div><div class="s">${c.exp ? 'Expires ' + esc(c.exp) : 'No expiry saved'}${c.rules.perPay ? ' · up to ' + money(c.rules.perPay) + ' a payment' : ''}</div></span>`
    + `<span class="tag ${c.rules.agents ? 'yes' : 'no'}">${c.rules.agents ? 'Agents can use' : 'Only you'}</span></button>`).join('')
    : '<div class="empty">No cards yet. Add one, and agents can pay at a checkout when you say yes.</div>';
  $('pays').innerHTML = C.payments.length ? `<div class="pays">${C.payments.slice(0, 20).map((p) => `<div class="pay" title="${esc(new Date(p.at).toLocaleString())}">`
    + `<span class="w">${esc(p.to)}${p.what ? ' · ' + esc(p.what) : ''}</span><span class="k">${esc(p.task || p.who || '')}</span>`
    + `<span class="a">${esc(cur(p))}</span><span class="k" style="width:90px;text-align:right">${esc(p.cardLabel || '')}</span><span class="st ${esc(p.status)}">${esc(PAY_STATUS[p.status] || p.status)}</span></div>`).join('')}</div>`
    : '<div class="empty">None yet. When an agent pays, it shows here.</div>';
}
function drawSide() {
  const c = C.cards.find((x) => x.id === C.pick);
  const side = $('side');
  side.classList.toggle('open', !!c);
  side.setAttribute('aria-hidden', c ? 'false' : 'true');
  document.querySelector('.main').classList.toggle('withside', !!c);
  if (!c) return; // what it showed stays while it slides out
  const r = c.rules;
  $('side').innerHTML = `<div class="top"><b>Card settings</b>${savedTag()}<button class="x" data-act="shut" title="Close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`
    + `<div class="plastic" style="background:${COLORS[c.brand] || COLORS.Card}"><div class="r"><span>${esc(c.title)}</span><b>${SHORT[c.brand] || ''}</b></div>`
    + `<div class="n">•••• •••• •••• ${esc(c.last4)}</div><div class="r"><span>${esc((c.name || 'Name on card').toUpperCase())}</span><span>${esc(c.exp)}</span></div></div>`
    + `<div class="rules">`
    + `<div class="rule"><label for="rAgents">Agents can pay with it</label><input type="checkbox" id="rAgents" data-rule="agents"${r.agents ? ' checked' : ''}></div>`
    + `<div class="rule"><label for="rPer">Most per payment</label><span class="val">${tick('perPay')}<input class="money${C.flash && C.flash.key === 'perPay' && C.flash.ok ? ' ok' : ''}" id="rPer" data-rule="perPay" placeholder="No limit" value="${r.perPay ? esc(money(r.perPay)) : ''}"></span></div>`
    + `<div class="rule"><label for="rMonth">Most a month</label><span class="val">${tick('perMonth')}<input class="money${C.flash && C.flash.key === 'perMonth' && C.flash.ok ? ' ok' : ''}" id="rMonth" data-rule="perMonth" placeholder="No limit" value="${r.perMonth ? esc(money(r.perMonth)) : ''}"></span></div>`
    + `<div class="rule"><label for="rCvc">Ask me for the security code</label><input type="checkbox" id="rCvc" data-rule="askCvc"${r.askCvc || !c.hasCvc ? ' checked' : ''}${c.hasCvc ? '' : ' disabled title="None saved, so you type it each time"'}></div>`
    + `</div><div class="bill"><div class="grow"><div class="k">Billing address</div>${c.address ? `<div>${esc(c.address.title)} · ${esc(c.address.line)}</div>` : '<div class="dim">None yet. Checkouts often ask for the ZIP.</div>'}</div>`
    + `<button class="btn sm" data-act="bill">${c.address ? 'Change' : 'Add'}</button></div>`
    + `<p class="hint">You confirm every payment. Over a limit, agents are told no without asking you.${r.perMonth ? ` Spent this month: ${money(c.spent) || '$0.00'}.` : ''}</p>`
    + `<div class="row"><button class="btn" data-act="edit">Edit card</button><button class="btn bad" data-act="remove">Remove</button></div>`;
}
// Saving shows: a "Saved" tag by the title, and a tick by the amount just changed. Kept in C.flash
// so a redraw while it shows keeps it.
function savedTag() {
  const f = C.flash;
  return `<span class="saved${f ? ' on ' + (f.ok ? 'ok' : 'bad') : ''}" id="saved">${f && !f.ok ? 'Couldn’t save' : TICK + 'Saved'}</span>`;
}
function tick(k) { return `<span class="tick${C.flash && C.flash.ok && C.flash.key === k ? ' on' : ''}">${TICK}</span>`; }
function flash(key, ok) {
  clearTimeout(C.flashT);
  C.flash = { key, ok };
  const tag = $('saved');
  if (tag) tag.outerHTML = savedTag();
  document.querySelectorAll('.rule .tick').forEach((t) => t.classList.remove('on'));
  document.querySelectorAll('.rule .money').forEach((m) => m.classList.toggle('ok', ok && m.dataset.rule === key));
  const el = document.querySelector(`[data-rule="${key}"]`);
  if (ok && el && el.previousElementSibling && el.previousElementSibling.classList.contains('tick')) el.previousElementSibling.classList.add('on');
  C.flashT = setTimeout(() => {
    C.flash = null;
    document.querySelectorAll('#saved, .rule .tick').forEach((t) => t.classList.remove('on'));
    document.querySelectorAll('.rule .money.ok').forEach((m) => m.classList.remove('ok'));
  }, 2000);
}
async function setRule(el) {
  const k = el.dataset.rule;
  const v = el.type === 'checkbox' ? el.checked : el.value;
  try {
    const r = await call('cards-rules', { id: C.pick, patch: { [k]: v } });
    if (el.classList.contains('money')) el.value = r[k] ? money(r[k]) : ''; // 50 shows as $50.00
    const c = C.cards.find((x) => x.id === C.pick);
    if (c) { c.rules = r; drawList(); }
    flash(k, true);
  } catch (e) { flash(k, false); }
}

// Add or edit: a sheet. Editing never shows the number; a security code left empty stays as it is.
// Pick the card's billing address: one saved in the vault, or a new one, saved there for later cards.
function billPicker(c) {
  const cur = c && c.address ? c.address.id : (C.addresses[0] ? C.addresses[0].id : 'new');
  const next = C.addresses.length ? `Address ${C.addresses.length + 1}` : 'Home';
  const opt = (v, inner, cls) => `<label class="opt${cls ? ' ' + cls : ''}"><input type="radio" name="bill" value="${esc(v)}"${v === cur ? ' checked' : ''}>${inner}</label>`;
  const f = (n, ph, extra) => `<input name="a_${n}" placeholder="${ph}" autocomplete="off"${extra || ''}>`;
  return `<div class="billpick${C.addresses.length ? '' : ' only'}"><span class="lbl">Billing address${C.addresses.length ? '' : ' <span class="dim">(optional)</span>'}</span><div class="opts">`
    + C.addresses.map((a) => opt(a.id, `<span><b>${esc(a.title)}</b><span class="dim">${esc(a.line)}</span></span>`)).join('')
    + (C.addresses.length ? opt('new', '<span>New address</span>', 'link') : '<input type="hidden" name="bill" value="new">')
    + `<div class="newaddr" hidden>${f('line1', 'Street address')}${f('line2', 'Apartment, suite (optional)')}`
    + `<div class="three">${f('city', 'City')}${f('region', 'State', ' class="st"')}${f('postal', 'ZIP', ' class="zip"')}</div>`
    + `${f('country', 'Country', ' value="United States"')}<div class="dim small">Saved to the vault as “${esc(next)}”, so the next card can pick it.</div></div>`
    + (c && c.address ? opt('none', '<span class="dim">No billing address</span>') : '')
    + `</div></div>`;
}
let focusBill = false;
function sheet(c, toBill) {
  focusBill = !!toBill;
  const v = $('veil');
  v.hidden = false;
  v.innerHTML = `<form class="sheet" id="sheet"><h2>${c ? 'Edit card' : 'Add a card'}</h2>`
    + `<label>Name for it<input name="title" placeholder="Business Visa" value="${c ? esc(c.title) : ''}" autocomplete="off"></label>`
    + (c ? '' : `<label>Card number<input name="number" inputmode="numeric" autocomplete="off" placeholder="1234 5678 9012 3456"></label>`)
    + `<div class="two"><label>Expiry<input name="exp" placeholder="MM/YY" value="${c ? esc(c.exp) : ''}" autocomplete="off"></label>`
    + `<label>Security code<input name="cvc" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="${c && c.hasCvc ? 'Saved' : 'Optional'}"></label></div>`
    + `<label>Name on card<input name="name" value="${c ? esc(c.name) : ''}" autocomplete="off"></label>`
    + billPicker(c)
    + `<div class="err" id="err"></div><div class="row"><button type="button" class="btn" data-act="cancel">Cancel</button><button class="btn primary">${c ? 'Save' : 'Add card'}</button></div></form>`;
  const f = $('sheet');
  const showNew = () => { const n = f.querySelector('.newaddr'); const b = f.querySelector('[name=bill]:checked') || f.querySelector('[name=bill]'); if (n) n.hidden = !(b && b.value === 'new'); };
  f.addEventListener('change', (e) => { if (e.target.name === 'bill') showNew(); });
  showNew();
  setTimeout(() => (focusBill && f.querySelector('[name=bill]:checked') || f.querySelector('input')).focus(), 30);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const val = (n) => (f.elements[n] ? f.elements[n].value.trim() : '');
    if (val('exp') && !/^(0?[1-9]|1[0-2])\s*\/\s*\d{2}(\d{2})?$/.test(val('exp'))) { $('err').textContent = 'Expiry looks like 08/28.'; return; }
    if (val('cvc') && !/^\d{3,4}$/.test(val('cvc'))) { $('err').textContent = 'The security code is 3 or 4 digits.'; return; }
    // The billing address: a saved one, a new one (saved to the vault too), or none.
    const pickB = ((f.querySelector('[name=bill]:checked') || f.querySelector('[name=bill]')) || {}).value || 'none';
    const nf = { line1: val('a_line1'), line2: val('a_line2'), city: val('a_city'), region: val('a_region'), postal: val('a_postal'), country: val('a_country') };
    let address = null;
    if (pickB === 'new') {
      if (Object.entries(nf).some(([k, v]) => v && k !== 'country') && (!nf.line1 || !nf.postal)) { $('err').textContent = 'Add the street and the ZIP, or leave the address empty.'; return; }
      address = nf.line1 ? { fields: nf } : null;
    } else if (pickB && pickB !== 'none') address = { id: pickB };
    try {
      if (c) await call('cards-update', { id: c.id, title: val('title'), fields: { exp: val('exp'), name: val('name'), cvc: val('cvc') }, address });
      else {
        if (val('number').replace(/\D/g, '').length < 12) { $('err').textContent = 'Type the whole card number.'; return; }
        C.pick = await call('cards-add', { title: val('title'), fields: { number: val('number'), exp: val('exp'), name: val('name'), cvc: val('cvc') }, address });
      }
      close();
      load();
    } catch (err) { $('err').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''); }
  };
}
function close() { $('veil').hidden = true; $('veil').innerHTML = ''; }

document.addEventListener('click', async (e) => {
  const card = e.target.closest('[data-card]');
  if (card) { C.pick = C.pick === card.dataset.card ? '' : card.dataset.card; draw(); return; }
  if (e.target.closest('#add, [data-add]')) { sheet(null); return; }
  const act = e.target.closest('[data-act]');
  if (!act) { if (e.target.id === 'veil') close(); return; }
  const c = C.cards.find((x) => x.id === C.pick);
  if (act.dataset.act === 'cancel') close();
  else if (act.dataset.act === 'shut') { C.pick = ''; draw(); }
  else if (act.dataset.act === 'edit' && c) sheet(c);
  else if (act.dataset.act === 'bill' && c) sheet(c, true);
  else if (act.dataset.act === 'remove' && c) {
    if (act.dataset.sure) { await call('cards-remove', c.id); C.pick = ''; load(); return; }
    act.dataset.sure = '1'; act.textContent = 'Remove for good?';
    setTimeout(() => { if (act.isConnected) { delete act.dataset.sure; act.textContent = 'Remove'; } }, 4000);
  }
});
document.addEventListener('change', (e) => { if (e.target.dataset && e.target.dataset.rule) setRule(e.target); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('money')) { e.target.blur(); return; }
  if (e.key !== 'Escape') return;
  if (!$('veil').hidden) close();
  else if (C.pick) { C.pick = ''; draw(); }
});
api.on('cards', () => { if (!document.activeElement || !document.activeElement.classList.contains('money')) load(); });
load();
