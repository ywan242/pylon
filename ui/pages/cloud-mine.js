'use strict';
// "Cloud" in Settings: what the user has there, with its health and fee, the next bill, the card, earlier bills and the limit
// (settings.js draws the page; the words are in cloud-say.js, what's known comes from src/cloud-mine.js). Nothing of it shows until
// the cloud is set up and they're signed in. What has a page of its own opens it: a Pylon, a project.
const C = { v: { on: false }, past: false, all: false, bills: {}, edit: null, busy: false };
const CLOUD_ICON = {
  pylon: '<path d="M4.500 12.500h7a2.600 2.600 0 0 0 .4-5.200 4 4 0 0 0-7.700-.6 2.950 2.950 0 0 0 .3 5.800z"/>',
  project: '<path d="M8 2.200l5 2.900v5.800l-5 2.900-5-2.900V5.100zM3 5.100l5 2.900 5-2.900M8 8v5.800"/>',
  website: '<circle cx="8" cy="8" r="5.500"/><path d="M2.500 8h11M8 2.500c4 3.600 4 7.400 0 11M8 2.500c-4 3.600-4 7.400 0 11"/>',
  server: '<rect x="2.500" y="3" width="11" height="4.200" rx="1.200"/><rect x="2.500" y="8.800" width="11" height="4.200" rx="1.200"/><path d="M5 5.100h.01M5 10.900h.01"/>',
  database: '<ellipse cx="8" cy="4.300" rx="4.800" ry="1.900"/><path d="M3.200 4.300v7.400c0 1 2.100 1.900 4.800 1.900s4.800-.9 4.800-1.900V4.300M3.200 8c0 1 2.100 1.900 4.800 1.900s4.800-.9 4.800-1.900"/>',
  storage: '<rect x="2.500" y="3" width="11" height="3.200" rx="1"/><path d="M3.500 6.200v5.600a1.200 1.200 0 0 0 1.200 1.200h6.600a1.200 1.200 0 0 0 1.200-1.200V6.200M6.500 8.800h3"/>',
  bill: '<path d="M2.800 8a5.200 5.200 0 1 0 1.700-3.850M2.800 2.800v2.400h2.400M8 5.200V8l2 1.300"/>',
  card: '<rect x="2" y="3.500" width="12" height="9" rx="1.500"/><path d="M2 6.500h12"/>',
  past: '<path d="M4 2.500h5l3 3v8H4zM9 2.500v3h3"/>',
  limit: '<path d="M8 1.900l5 1.800v4c0 3.100-2.100 5.300-5 6.400-2.900-1.100-5-3.300-5-6.400v-4z"/>',
};
const cIcon = (k) => `<span class="cico">${aico(CLOUD_ICON[k] || CLOUD_ICON.project, 16, 1.2)}</span>`;
const GO = '<svg class="go" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.500 10.500 8 6 12.500"/></svg>';
const cBtn = (label, what, data, cls = 'small') => btn(label, 'cloud-do', { what, ...data }, cls);
// A row; open: what a click on it does (its name is then a button, for the keyboard).
function cRow(icon, t, d, r, { open, cls = '', on } = {}) {
  const act = open ? ` data-act="cloud-do"${Object.entries(open).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')} role="button" tabindex="0"${on === undefined ? '' : ` aria-expanded="${on}"`}` : '';
  return `<div class="row ${open ? 'open' : ''} ${cls}"${act}>${icon ? cIcon(icon) : ''}<div class="l"><div class="t">${t}</div>${d ? `<div class="d">${d}</div>` : ''}</div><div class="r">${r || ''}</div></div>`;
}
const cBar = (part, cls = '') => `<span class="cbar ${cls}" aria-hidden="true"><i style="width:${part}%"></i></span>`;
const cState = (s) => (s ? `<span class="livt ${s.cls}">${s.cls ? '<i></i>' : '<span class="ui-caret"></span>'}${esc(s.text)}</span>` : '');
const named = () => Object.fromEntries(C.v.things.map((x) => [x.id, x.name]));

/* ---------- Its groups ---------- */
function cloudAsksRow(a) {
  const b = C.v.browser ? (a.cancel ? cBtn('Cancel', 'not-now', {}, 'small quiet') : '') + cBtn(a.label, a.act, a.id ? { id: a.id } : {}, a.act === 'card' ? 'primary' : 'small') : '';
  return cRow(a.icon, esc(a.t), esc(a.d), b);
}
function cloudThingRow(x) {
  const t = cloudThing(x), page = x.opens && !t.back;
  const r = t.back ? cBtn('Bring it back', 'back', { id: t.id }) : (t.used === null ? cState(t.state) : `${cBar(t.used, 'wa')}<span class="num">${t.used}%</span>`) + (t.fee ? `<span class="fee">${esc(t.fee)}</span>` : '') + (page ? GO : C.v.things.some((y) => y.opens && y.state !== 'copy') ? '<span class="nogo"></span>' : '');
  return cRow(x.kind, esc(t.t), esc(t.d), r, { open: page ? { what: 'page', id: t.id } : null });
}
function cloudPast() {
  const l = C.v.pay.past, show = C.all || l.length <= 7 ? l : l.slice(0, 6);
  if (!l.length) return '';
  return cRow('past', 'Earlier bills', '', `<span class="num">${l.length}</span><span class="chev">${GO}</span>`, { open: { what: 'past' }, cls: C.past ? 'on' : '', on: C.past })
    + (!C.past ? '' : show.map((b) => {
      const full = C.bills[b.number], what = [full && cloudFor(full, named()), CLOUD_PAST[b.state]].filter(Boolean).join('. ');
      return `<div class="row cpast">${cIcon('past')}<div class="l"><div class="t">${esc(cloudDay(b.date))}<span class="cwhat">${esc(what)}</span></div></div><div class="r"><span class="fee">${cloudMoney(b.total)}</span>${cBtn('Open', 'bill', { number: b.number }, 'small quiet')}</div></div>`;
    }).join('') + (show.length < l.length ? `<button class="row open all" data-act="cloud-do" data-what="all"><span class="l">Show all ${l.length}</span>${GO}</button>` : ''));
}
function cloudLimitRow() {
  const v = C.v, l = cloudLimit(v), w = v.waits && !v.waits.id && v.waits.to !== undefined;
  if (!l) return '';
  const t = 'The most it may cost a month';
  if (w) return cRow('limit', 'Finish in your browser', `Confirm ${cloudMoney(v.waits.to)} a month there.`, cBtn('Open again', 'again', {}, 'small quiet') + cBtn('Cancel', 'not-now', {}, 'small quiet'));
  if (C.edit !== null) return cRow('limit', t, 'Agents can’t order past it.', `<label class="cfield"><span>$</span><input class="ui-field" id="cloudLimit" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="The most it may cost a month, in dollars"></label>${cBtn('Cancel', 'keep', {}, 'small quiet')}<button class="ui-button sm" data-act="cloud-do" data-what="save"${C.busy || Number.isNaN(cloudTyped(C.edit)) ? ' disabled' : ''}>Save</button>`);
  return cRow('limit', t, 'Agents can’t order past it.', `${l.part === null ? '' : cBar(l.part, l.part >= 100 ? 'wa' : '')}<span class="num">${esc(l.text)}</span>${v.browser ? cBtn('Change', 'edit') : ''}`);
}
function cloudMoneyRows() {
  const v = C.v, p = v.pay, n = cloudNext(v), u = cloudUnpaid(v);
  if (!p) return '';
  const change = v.browser ? cBtn(p.card ? 'Change' : 'Add card', 'card') : '';
  const card = u ? cRow('card', esc(cloudCard(p.card)), `<span class="bad">${esc(u.d)}</span>`, `<span class="fee">${u.total}</span>${GO}`, { open: { what: 'unpaid' } }) : cRow('card', esc(cloudCard(p.card)), '', change);
  return `<div class="group">${n ? cRow('bill', esc(n.t), esc(n.d), `<span class="fee">${n.total}</span>${GO}`, { open: { what: 'next' } }) : ''}${card}${cloudPast()}${cloudLimitRow()}</div>`;
}

function renderCloud() {
  const v = C.v, el = $('cloud'), none = v.on && v.known && !v.things.length, off = v.on ? cloudOff(v) : '';
  const first = none && v.offer ? `<div class="group">${cRow('pylon', 'Run Pylon in the cloud', `Agents work on with this Mac closed. ${cloudFee(v.offer.month)}.`, cBtn('Look', 'order'))}</div>` : '';
  const asks = v.on ? cloudAsks(v) : [], body = !v.on ? '' : [asks.length ? `<div class="group">${asks.map(cloudAsksRow).join('')}</div>` : '',
    v.things.length ? `<div class="group">${v.things.map(cloudThingRow).join('')}</div>` : first, v.known ? cloudMoneyRows() : '', off && (v.known ? v.things.length || v.pay : true) ? note(esc(off)) : ''].join('');
  el.innerHTML = body ? head('Cloud') + body + (v.pay && v.pay.pretend ? note('A trial: the money is pretend.') : '') : '';
  $('navCloud').hidden = !body;
  $('flagCloud').hidden = !asks.some((a) => a.act === 'card');
  const f = $('cloudLimit');
  if (f && f.value !== C.edit) f.value = C.edit;
}
// Drawn only when something changed; a field that's in use keeps its value, and a button that's pressed stays until it's let go.
let cloudWas = '', cloudAt = false;
function cloudTook(v) {
  const now = JSON.stringify({ ...v, at: v.down ? v.at : 0 });
  C.v = v;
  if (v.waits) C.edit = null;
  if (now === cloudWas) return;
  cloudWas = now;
  if (C.past) cloudBills();
  cloudDraw();
  if (!cloudAt && v.known && location.hash === '#cloud' && $('cloud').offsetHeight) { cloudAt = true; goTo('cloud'); }
}
let cloudHeld = false, cloudLate = false;
addEventListener('pointerdown', (e) => { cloudHeld = !!(e.target.closest && e.target.closest('#cloud')); }, true);
addEventListener('click', () => { cloudHeld = false; }, true); // (what it does draws by itself)
for (const k of ['pointerup', 'pointercancel', 'blur']) addEventListener(k, () => setTimeout(() => { cloudHeld = false; if (cloudLate) cloudDraw(); }), true); // (after its click)
function cloudDraw() {
  if (cloudHeld) { cloudLate = true; return; }
  cloudLate = false;
  const a = document.activeElement, id = a && a.id === 'cloudLimit', at = id ? [a.selectionStart, a.selectionEnd] : null, key = a && a.closest && a.closest('#cloud') && a.dataset.what ? [a.dataset.what, a.dataset.id, a.dataset.number] : null;
  renderCloud();
  if (id && $('cloudLimit')) { $('cloudLimit').focus(); $('cloudLimit').setSelectionRange(...at); }
  else if (key) { const b = [...document.querySelectorAll('#cloud [data-what]')].find((x) => x.dataset.what === key[0] && x.dataset.id === key[1] && x.dataset.number === key[2]); if (b) b.focus({ preventScroll: true }); }
}
async function loadCloud() { cloudTook(await api.invoke('account-cloud')); }
// While the page is seen: what's on its way is followed, and what was done elsewhere (another Mac, the browser) comes within a minute.
let cloudLast = 0;
function cloudAgain(now) {
  if (WELCOME || !C.v.on || document.visibilityState !== 'visible' || (!now && Date.now() - cloudLast < (C.v.down || C.v.things.some((x) => CLOUD_STATE[x.state]) ? 10000 : 60000))) return;
  cloudLast = Date.now(); loadCloud().catch(() => {});
}
setInterval(() => cloudAgain(), 5000);
addEventListener('focus', () => cloudAgain(true));

/* ---------- Bills ---------- */
async function cloudGet(number) {
  if (C.bills[number]) return C.bills[number];
  const r = await call('account-cloud-do', { do: 'bill', number });
  if (r.fault) { toast(r.fault); return null; }
  return C.bills[number] = r.bill;
}
// What each was for, once they're unfolded.
async function cloudBills() {
  const l = C.v.pay ? (C.all ? C.v.pay.past : C.v.pay.past.slice(0, 7)) : [], left = l.filter((b) => !C.bills[b.number] || C.bills[b.number].state !== b.state);
  for (const b of left) { delete C.bills[b.number]; if (!await cloudGet(b.number).catch(() => null)) return; }
  if (left.length) cloudDraw();
}
function cloudShow(b, next) {
  const x = cloudBill(b, next, named()), el = document.createElement('div');
  el.className = 'cbill';
  el.innerHTML = [...x.lines, { t: 'Total', amount: x.total }].map((l) => `<div class="cline"><span>${esc(l.t)}${l.tier ? `<small>${esc(l.tier)}</small>` : ''}</span><span class="fee">${esc(l.amount)}</span></div>`).join('');
  ui.dialog({ title: x.title, body: el, actions: [{ label: 'Done', primary: true }] });
}

/* ---------- What its buttons do ---------- */
async function cloudDo(what, d) {
  if (what === 'page') { const x = C.v.things.find((y) => y.id === d.id); return x && call(x.opens, { id: x.id }); }
  if (what === 'order') return call(C.v.offer.opens, {});
  if (what === 'back') { const x = C.v.things.find((y) => y.id === d.id); return x && call(x.back, { id: x.id }); }
  if (what === 'next') return cloudShow(C.v.pay.next, true);
  if (what === 'bill') { const b = await cloudGet(d.number); return b && cloudShow(b, false); }
  if (what === 'unpaid') { const b = await cloudGet(C.v.pay.unpaid.number); return b && cloudShow(b, false); }
  if (what === 'past' || what === 'all') { if (what === 'past') C.past = !C.past; else C.all = true; cloudDraw(); return C.past ? cloudBills() : undefined; }
  if (what === 'edit') { const l = C.v.limit.limit; C.edit = l === null ? '' : String(l / 1e6); cloudDraw(); $('cloudLimit').focus(); $('cloudLimit').select(); return; }
  if (what === 'keep') { C.edit = null; cloudDraw(); return; }
  if (C.busy) return;
  const to = what === 'save' ? cloudTyped(C.edit) : 0;
  if (Number.isNaN(to)) return;
  if (what === 'save' && C.v.limit && to === C.v.limit.limit) { C.edit = null; cloudDraw(); return; }
  C.busy = true;
  try {
    const r = await call('account-cloud-do', what === 'save' ? { do: 'limit', to } : { do: what, id: d.id });
    if (r.fault) { toast(r.fault); return; }
    if (what === 'save') C.edit = null;
    await loadCloud();
  } finally { C.busy = false; cloudDraw(); }
}
document.addEventListener('input', (e) => { if (e.target.id === 'cloudLimit') { C.edit = e.target.value; const b = document.querySelector('#cloud [data-what="save"]'); if (b) b.disabled = C.busy || Number.isNaN(cloudTyped(C.edit)); } });
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.target.id === 'cloudLimit' && e.key === 'Enter') cloudDo('save').catch(() => {});
  else if (e.target.id === 'cloudLimit' && e.key === 'Escape') cloudDo('keep').catch(() => {});
  else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#cloud .row[role="button"]')) { e.preventDefault(); e.target.click(); }
});
