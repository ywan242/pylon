'use strict';
(() => { // its own scope: Settings loads this beside settings.js
// Cards: your saved cards, and what agents may pay with each. Numbers stay in the vault: this page
// sends a new card's number once, when it's added, and only ever sees the last 4 after that.
const C = { cards: [], payments: [], addresses: [], pick: '' };
// A card's tile takes a data color by brand (like an app's icon tile); it never means state.
const COLORS = { Visa: 'var(--c-indigo)', Mastercard: 'var(--c-orange)', Amex: 'var(--c-teal)', Discover: 'var(--c-yellow)', Card: 'var(--c-gray)' };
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
function mark(c) { return `<span class="brand" style="background:${COLORS[c.brand] || COLORS.Card}">${SHORT[c.brand] || 'CARD'}</span>`; }
const TICK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const PLUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const CARD = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M2 6.5h12M4.5 10h2"/></svg>';
const CLOSE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
// No cards yet: one empty state, which carries the page's primary button.
const EMPTY = `<div class="ui-empty rise">${CARD}<h2>No cards yet</h2><p>Add one for agents to pay with. You say yes to each payment, and agents never see the number.</p>`
  + `<button class="ui-button primary" data-add>${PLUS}Add card</button></div>`;
function draw() {
  const none = !C.cards.length && !C.payments.length;
  $('add').hidden = none;
  $('paysWrap').hidden = none;
  if (none) { if (!$('list').querySelector('.ui-empty')) $('list').innerHTML = EMPTY; drawSide(); return; }
  drawList();
  drawSide();
}
function drawList() {
  $('list').innerHTML = C.cards.length ? C.cards.map((c) => `<button class="ccard ui-card open${c.id === C.pick ? ' on' : ''}" data-card="${esc(c.id)}">${mark(c)}`
    + `<span class="grow"><div class="t">${esc(c.title)} ·· ${esc(c.last4)}</div><div class="s">${c.exp ? 'Expires ' + esc(c.exp) : 'No expiry saved'}${c.rules.perPay ? ' · up to ' + money(c.rules.perPay) + ' a payment' : ''}</div></span>`
    + `<span class="ui-badge${c.rules.agents ? ' ok' : ''}">${c.rules.agents ? 'Agents can use' : 'Only you'}</span></button>`).join('')
    : '<div class="ui-hint">No cards yet. Add one, and agents can pay at a checkout when you say yes.</div>';
  $('pays').innerHTML = C.payments.length ? `<div class="ui-rows">${C.payments.slice(0, 20).map((p) => `<div class="pay" title="${esc(new Date(p.at).toLocaleString())}">`
    + `<span class="w">${esc(p.to)}${p.what ? ' · ' + esc(p.what) : ''}</span><span class="k">${esc(p.task || p.who || '')}</span>`
    + `<span class="a">${esc(cur(p))}</span><span class="k c">${esc(p.cardLabel || '')}</span><span class="st ${esc(p.status)}">${esc(PAY_STATUS[p.status] || p.status)}</span></div>`).join('')}</div>`
    : '<div class="ui-hint">None yet. When an agent pays, it shows here.</div>';
}
function drawSide() {
  const c = C.cards.find((x) => x.id === C.pick);
  const side = $('side');
  side.classList.toggle('open', !!c);
  side.setAttribute('aria-hidden', c ? 'false' : 'true');
  document.querySelector('.main').classList.toggle('withside', !!c);
  if (!c) return; // what it showed stays while it slides out
  const r = c.rules;
  $('side').innerHTML = `<div class="top"><h2>Card settings</h2>${savedTag()}<button class="ui-button ui-icon-button" data-cact="shut" aria-label="Close">${CLOSE}</button></div>`
    + `<div class="plastic" style="background:${COLORS[c.brand] || COLORS.Card}"><div class="r"><span>${esc(c.title)}</span><b>${SHORT[c.brand] || ''}</b></div>`
    + `<div class="n">•••• •••• •••• ${esc(c.last4)}</div><div class="r"><span>${esc(c.name || 'Name on card')}</span><span>${esc(c.exp)}</span></div></div>`
    + `<div class="ui-rows">`
    + `<div class="rule"><label for="rAgents">Agents can pay with it</label><input type="checkbox" class="ui-switch" id="rAgents" data-rule="agents"${r.agents ? ' checked' : ''}></div>`
    + `<div class="rule"><label for="rPer">Most per payment</label><span class="val">${tick('perPay')}<input class="ui-field money${C.flash && C.flash.key === 'perPay' && C.flash.ok ? ' ok' : ''}" id="rPer" data-rule="perPay" placeholder="No limit" value="${r.perPay ? esc(money(r.perPay)) : ''}"></span></div>`
    + `<div class="rule"><label for="rMonth">Most a month</label><span class="val">${tick('perMonth')}<input class="ui-field money${C.flash && C.flash.key === 'perMonth' && C.flash.ok ? ' ok' : ''}" id="rMonth" data-rule="perMonth" placeholder="No limit" value="${r.perMonth ? esc(money(r.perMonth)) : ''}"></span></div>`
    + `<div class="rule"><label for="rCvc">Ask me for the security code</label><input type="checkbox" class="ui-switch" id="rCvc" data-rule="askCvc"${r.askCvc || !c.hasCvc ? ' checked' : ''}${c.hasCvc ? '' : ' disabled title="None saved, so you type it each time"'}></div>`
    + `</div><div class="bill ui-rows"><div class="grow"><div class="k">Billing address</div>${c.address ? `<div>${esc(c.address.title)} · ${esc(c.address.line)}</div>` : '<div class="dim">None yet. Checkouts often ask for the ZIP.</div>'}</div>`
    + `<button class="ui-button sm" data-cact="bill">${c.address ? 'Change' : 'Add'}</button></div>`
    + `<p class="ui-hint">You confirm every payment. Over a limit, agents are told no without asking you.${r.perMonth ? ` Spent this month: ${money(c.spent) || '$0.00'}.` : ''}</p>`
    + `<div class="acts"><button class="ui-button" data-cact="edit">Edit card</button><button class="ui-button danger" data-cact="remove">Remove</button></div>`;
}
// Saving shows: a "Saved" tag by the title, and a tick by the amount just changed. Kept in C.flash
// so a redraw while it shows keeps it.
function savedTag() {
  const f = C.flash;
  return `<span class="ui-badge saved${f ? ' on ' + (f.ok ? 'ok' : 'bad') : ' ok'}" id="saved">${f && !f.ok ? 'Couldn’t save' : TICK + 'Saved'}</span>`;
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
  const opt = (v, inner, cls) => `<label class="opt${cls ? ' ' + cls : ''}"><input type="radio" class="ui-check" name="bill" value="${esc(v)}"${v === cur ? ' checked' : ''}>${inner}</label>`;
  const f = (n, ph, extra) => `<input class="ui-field${extra && extra.cls ? ' ' + extra.cls : ''}" name="a_${n}" placeholder="${ph}" autocomplete="off"${extra && extra.value ? ` value="${extra.value}"` : ''}>`;
  return `<div class="billpick${C.addresses.length ? '' : ' only'}"><span class="ui-label">Billing address${C.addresses.length ? '' : ' (optional)'}</span><div class="ui-rows">`
    + C.addresses.map((a) => opt(a.id, `<span><b>${esc(a.title)}</b><span class="dim">${esc(a.line)}</span></span>`)).join('')
    + (C.addresses.length ? opt('new', '<span>New address</span>', 'link') : '<input type="hidden" name="bill" value="new">')
    + `<div class="newaddr" hidden>${f('line1', 'Street address')}${f('line2', 'Apartment, suite (optional)')}`
    + `<div class="three">${f('city', 'City')}${f('region', 'State', { cls: 'st' })}${f('postal', 'ZIP', { cls: 'zip' })}</div>`
    + `${f('country', 'Country', { value: 'United States' })}<div class="dim small">Saved to the vault as “${esc(next)}”, so the next card can pick it.</div></div>`
    + (c && c.address ? opt('none', '<span class="dim">No billing address</span>') : '')
    + `</div></div>`;
}
// Add or edit a card: a dialog (ui.dialog). Its primary button checks the fields and saves; on a
// problem it says what's wrong under the fields and the dialog stays.
function sheet(c, toBill) {
  const field = (label, input) => `<label><span class="ui-label">${label}</span>${input}</label>`;
  const f = document.createElement('form');
  f.className = 'cform'; f.id = 'sheet'; f.autocomplete = 'off';
  f.innerHTML = field('Name for it', `<input class="ui-field" name="title" placeholder="Business Visa" value="${c ? esc(c.title) : ''}" autocomplete="off">`)
    + (c ? '' : field('Card number', '<input class="ui-field" name="number" inputmode="numeric" autocomplete="off" placeholder="1234 5678 9012 3456">'))
    + `<div class="two">${field('Expiry', `<input class="ui-field" name="exp" placeholder="MM/YY" value="${c ? esc(c.exp) : ''}" autocomplete="off">`)}`
    + `${field('Security code', `<input class="ui-field" name="cvc" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="${c && c.hasCvc ? 'Saved' : 'Optional'}">`)}</div>`
    + field('Name on card', `<input class="ui-field" name="name" value="${c ? esc(c.name) : ''}" autocomplete="off">`)
    + billPicker(c)
    + '<div class="ui-error" id="err" role="alert"></div>';
  const showNew = () => { const n = f.querySelector('.newaddr'); const b = f.querySelector('[name=bill]:checked') || f.querySelector('[name=bill]'); if (n) n.hidden = !(b && b.value === 'new'); };
  f.addEventListener('change', (e) => { if (e.target.name === 'bill') showNew(); });
  f.addEventListener('submit', (e) => e.preventDefault());
  showNew();
  const err = (t) => { f.querySelector('#err').textContent = t; return false; };
  const save = async () => {
    const val = (n) => (f.elements[n] ? f.elements[n].value.trim() : '');
    if (val('exp') && !/^(0?[1-9]|1[0-2])\s*\/\s*\d{2}(\d{2})?$/.test(val('exp'))) return err('Expiry looks like 08/28.');
    if (val('cvc') && !/^\d{3,4}$/.test(val('cvc'))) return err('The security code is 3 or 4 digits.');
    // The billing address: a saved one, a new one (saved to the vault too), or none.
    const pickB = ((f.querySelector('[name=bill]:checked') || f.querySelector('[name=bill]')) || {}).value || 'none';
    const nf = { line1: val('a_line1'), line2: val('a_line2'), city: val('a_city'), region: val('a_region'), postal: val('a_postal'), country: val('a_country') };
    let address = null;
    if (pickB === 'new') {
      if (Object.entries(nf).some(([k, v]) => v && k !== 'country') && (!nf.line1 || !nf.postal)) return err('Add the street and the ZIP, or leave the address empty.');
      address = nf.line1 ? { fields: nf } : null;
    } else if (pickB && pickB !== 'none') address = { id: pickB };
    try {
      if (c) await call('cards-update', { id: c.id, title: val('title'), fields: { exp: val('exp'), name: val('name'), cvc: val('cvc') }, address });
      else {
        if (val('number').replace(/\D/g, '').length < 12) return err('Type the whole card number.');
        C.pick = await call('cards-add', { title: val('title'), fields: { number: val('number'), exp: val('exp'), name: val('name'), cvc: val('cvc') }, address });
      }
    } catch (e) { return err(String(e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')); }
    load();
    return true;
  };
  ui.dialog({ title: c ? 'Edit card' : 'Add a card', body: f, actions: [{ label: 'Cancel' }, { label: c ? 'Save' : 'Add card', primary: true, run: save }] });
  if (toBill) setTimeout(() => { const r = f.querySelector('[name=bill]:checked'); if (r) r.focus(); }, 30);
}

document.addEventListener('click', async (e) => {
  const card = e.target.closest('[data-card]');
  if (card) { C.pick = C.pick === card.dataset.card ? '' : card.dataset.card; draw(); return; }
  if (e.target.closest('#add, [data-add]')) { sheet(null); return; }
  const act = e.target.closest('[data-cact]');
  if (!act) return;
  const c = C.cards.find((x) => x.id === C.pick);
  if (act.dataset.cact === 'shut') { C.pick = ''; draw(); }
  else if (act.dataset.cact === 'edit' && c) sheet(c);
  else if (act.dataset.cact === 'bill' && c) sheet(c, true);
  else if (act.dataset.cact === 'remove' && c) {
    if (await ui.confirm(`Remove “${c.title}”?`, 'It leaves the vault, and agents can’t pay with it.', 'Remove', { danger: true })) { await call('cards-remove', c.id); C.pick = ''; load(); }
  }
});
document.addEventListener('change', (e) => { if (e.target.dataset && e.target.dataset.rule) setRule(e.target); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('money')) { e.target.blur(); return; }
  // Escape closes a dialog first (ui.js handles that one); then the side panel.
  if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.ui-scrim')) return;
  if (C.pick) { C.pick = ''; draw(); }
});
api.on('cards', () => { if (!document.activeElement || !document.activeElement.classList.contains('money')) load(); });
load();
})();
