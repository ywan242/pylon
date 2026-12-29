'use strict';
// What waits for the user, away from the agent's own page: on Needs you (home.js). Main says what's there
// (needs-list); a card here answers as the one over the message box does (task.js), with nothing picked
// beforehand and no number keys.
const NC = { on: new Map(), at: new Map() }; // what's ticked in one with several to pick; the counting ones
const needKey = (c) => `${c.task} ${c.q}`;
const NTICK = '<svg class="ok" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const NX = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg>';
/* What a card shows: a picture for each answer, and the one thing it's about. Both here and on the agent's own
   page (task.js). A picture opens large, over the page, with its answer under it. */
const NP = new Map(); // a picture Pylon keeps → its image, once it's here
let nIcons = null; // the apps' icons, on Needs you
function askPic(id) {
  if (!NP.has(id)) { NP.set(id, ''); window.browser.invoke('thing-pic', id).then((s) => { NP.set(id, s || ''); if (typeof drawSoon === 'function') drawSoon(); else renderNeeds(); }).catch(() => {}); }
  return NP.get(id) ? `<img src="${esc(NP.get(id))}" alt="">` : '';
}
// A tall one is shown whole: cut to its middle, two phone screens look alike.
document.addEventListener('load', (e) => { const i = e.target; if (i.matches && i.matches('.qpic img')) i.classList.toggle('tall', i.naturalHeight > i.naturalWidth); }, true);
const withPics = (c) => c.options.length > 1 && c.options.every((x) => x.pic);
// attr: the answers' buttons' own (data-qi, data-ni); keys: numbers in front; on: what's ticked.
function askPics(c, attr, keys, on) {
  return `<div class="qpics n${c.options.length}">${c.options.map((x, i) => `<div><button type="button" class="qpic" data-npic="${esc(x.pic)}" data-ni2="${i}" title="Show it large" aria-label="Show ${esc(x.label)} large">${askPic(x.pic)}</button>`
    + `<button type="button" class="ui-button${on && on.has(i) ? ' on' : ''}" ${attr}="${i}"${c.multi ? ` aria-pressed="${!!on && on.has(i)}"` : ''}>${c.multi ? `<span class="k">${on && on.has(i) ? '✓' : ''}</span>` : keys ? `<span class="k">${i + 1}</span>` : ''}<span class="ql">${esc(x.label)}</span></button>${x.desc ? `<small>${esc(x.desc)}</small>` : ''}</div>`).join('')}</div>`;
}
// Answers in words: one list, each with what it means under it, its number (or the seconds it still has) at the end.
const NBOX = '<span class="abox" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg></span>';
// own: the row to type in, at the end of the list.
function askRows(c, attr, keys, on, time, own) {
  return `<div class="qlist">${c.options.map((x, i) => {
    const its = !!on && on.has(i), auto = c.auto && c.auto.pick === x.label;
    return `<button type="button" class="qi${its ? ' on' : ''}" ${attr}="${i}"${c.multi ? ` role="checkbox" aria-checked="${its}"` : ''}>${auto && keys ? '<span class="qfill"></span>' : ''}${c.multi ? NBOX : ''}`
      + `<span class="qx"><span class="ql">${esc(x.label)}</span>${x.desc ? `<span class="d">${esc(x.desc)}</span>` : ''}</span>${auto ? time || '<span class="qt"></span>' : ''}${keys ? `<span class="k">${i + 1}</span>` : ''}</button>`;
  }).join('')}${own || ''}</div>`;
}
/* In your own words, on the card itself: the last row of its answers, or on its own under pictures and
   where there's nothing to pick. What's in it is kept here by its card (the page is drawn again and again),
   and goes with an answer that's clicked. */
const OWN = new Map(); // needKey → { text, files, wait }
const OPLUS = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const OUP = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.3L8 3.3l4 4"/></svg>';
function ownRow(c, key) {
  const n = c.options.length, hint = n ? 'Or reply in your own words' : 'Your answer';
  return `<div class="qown${!n || withPics(c) ? ' alone' : c.multi ? ' many' : ''}" data-own="${esc(key)}"><div class="oatt"></div><div class="oln"><textarea class="otx" rows="1" spellcheck="true" placeholder="${hint}" aria-label="${hint}"></textarea>`
    + `<button type="button" class="opl" aria-label="Add files or photos" data-tip="Add files or photos">${OPLUS}</button><button type="button" class="osd" aria-label="Send" data-tip="Send (↵)" hidden>${OUP}</button></div></div>`;
}
const ownOf = (key) => OWN.get(key) || { text: '', files: [], wait: 0 };
const ownHas = (key) => { const o = ownOf(key); return !!(o.text.trim() || o.files.length || o.wait); };
const ownKeep = (key) => { if (!OWN.has(key)) OWN.set(key, { text: '', files: [], wait: 0 }); return OWN.get(key); };
const ownIn = (box) => box && box.querySelector('.qown');
function ownDraw(row) {
  const o = ownOf(row.dataset.own), t = row.querySelector('.otx'), a = row.querySelector('.oatt');
  if (t.value !== o.text) t.value = o.text;
  t.style.height = ''; if (o.text && t.scrollHeight > t.clientHeight) t.style.height = `${Math.min(t.scrollHeight, 148)}px`;
  row.querySelector('.osd').hidden = !ownHas(row.dataset.own);
  const h = o.files.map((f, i) => (f.thumb ? `<span class="att img" title="${esc(f.name)}"><img src="${esc(f.thumb)}" alt="${esc(f.name)}">` : `<span class="att file" title="${esc(f.name)}"><span class="afi">${NFILE}</span><span class="an"><span class="nm">${esc(f.name)}</span></span>`)
    + `<button type="button" class="attx" data-unown="${i}" aria-label="Remove ${esc(f.name)}">${NX}</button></span>`).join('') + '<span class="att wait"><span class="ui-spinner sm"></span></span>'.repeat(o.wait);
  if (a._h !== h) { a._h = h; a.innerHTML = h; }
}
// Before the page is drawn again: where the keyboard is, when that's in one of these; after it: there again.
const ownAt = () => { const t = document.activeElement; return t && t.matches('.otx') ? { key: t.closest('.qown').dataset.own, a: t.selectionStart, b: t.selectionEnd } : null; };
function ownFill(at) {
  const there = new Set();
  for (const row of document.querySelectorAll('.qown[data-own]')) {
    ownDraw(row); there.add(row.dataset.own);
    const t = row.querySelector('.otx');
    if (at && row.dataset.own === at.key && document.activeElement !== t) { t.focus({ preventScroll: true }); t.setSelectionRange(at.a, at.b); }
  }
  return there;
}
// A card may answer itself (Update Pylon), also later on: Pylon hears when something is being written on one,
// and when it no longer is, or goes with the page. (The agent's own page tells it itself: countQ in task.js.)
const OTOLD = new Map(); // needKey → { id, q }, those it was told of
const ownSay = (x, on) => window.browser.invoke('ask-writing', { id: x.id, q: x.q, on }).catch(() => {});
function ownTold(row) {
  const box = row.closest('.needc'), key = row.dataset.own, on = ownHas(key);
  if (!box || on === OTOLD.has(key)) return;
  const x = { id: box.dataset.nt, q: box.dataset.nq };
  if (on) OTOLD.set(key, x); else OTOLD.delete(key);
  ownSay(x, on);
}
window.addEventListener('pagehide', () => { for (const x of OTOLD.values()) ownSay(x, false); OTOLD.clear(); });
const ownNow = (key) => { for (const row of document.querySelectorAll(`.qown[data-own="${CSS.escape(key)}"]`)) { ownDraw(row); ownTold(row); } };
async function ownAdd(key, list) {
  const o = ownKeep(key);
  for (const f of Array.from(list || [])) {
    if (o.files.length + o.wait >= 20) { toast('Up to 20 files a message.'); break; }
    const where = window.browser.pathOf ? window.browser.pathOf(f) : '';
    if (!where && f.size > 50 * 1024 * 1024) { toast(`${f.name} is over 50 MB.`); continue; }
    o.wait++; ownNow(key);
    try { o.files.push(await call('attach-add', where ? { path: where } : { name: f.name || 'Pasted', type: f.type, data: new Uint8Array(await f.arrayBuffer()) })); } catch (e) { /* call() said why */ } finally { o.wait--; ownNow(key); }
  }
}
async function ownPick(row) {
  const key = row.dataset.own, got = await call('attach-pick').catch(() => []), o = ownKeep(key);
  for (const f of got || []) { if (f.error) toast(f.error); else if (o.files.length < 20) o.files.push(f); }
  ownNow(key);
  const t = document.querySelector(`.qown[data-own="${CSS.escape(key)}"] .otx`);
  if (t) t.focus();
}
// Sent from the row: its words, with what's ticked. (sendQ: the card on the agent's own page, task.js.)
function ownSend(row) { const box = row.closest('.ask'); if (box.matches('.needc')) needDo(box, 'own'); else sendQ(); }
document.addEventListener('input', (e) => {
  if (!e.target.matches('.otx')) return;
  const row = e.target.closest('.qown');
  ownKeep(row.dataset.own).text = e.target.value;
  ownDraw(row); ownTold(row);
});
document.addEventListener('keydown', (e) => {
  if (!e.target.matches || !e.target.matches('.otx') || e.isComposing) return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); ownSend(e.target.closest('.qown')); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); e.target.blur(); } // (out of the row; the question stays)
});
document.addEventListener('click', (e) => {
  const row = e.target.closest('.qown');
  if (!row) return;
  e.stopImmediatePropagation();
  const x = e.target.closest('[data-unown]');
  if (x) { ownKeep(row.dataset.own).files.splice(Number(x.dataset.unown), 1); ownNow(row.dataset.own); } else if (e.target.closest('.opl')) ownPick(row);
  else if (e.target.closest('.osd')) ownSend(row); else row.querySelector('.otx').focus();
});
// Files dropped on the card, or pasted in its row, go with that answer. (Elsewhere on the page: the message box.)
const ownDrop = (e) => { const row = ownIn(e.target.closest && e.target.closest('.ask.qcard')); return row && e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files') ? row : null; };
const ownLit = (row) => { for (const x of document.querySelectorAll('.qown.drop')) if (x !== row) x.classList.remove('drop'); if (row) row.classList.add('drop'); };
document.addEventListener('dragover', (e) => { const row = ownDrop(e); ownLit(row); if (row) { e.preventDefault(); e.stopImmediatePropagation(); e.dataTransfer.dropEffect = 'copy'; document.body.classList.remove('dropping'); } });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) ownLit(null); });
document.addEventListener('drop', (e) => { const row = ownDrop(e); ownLit(null); if (row) { e.preventDefault(); e.stopImmediatePropagation(); document.body.classList.remove('dropping'); ownAdd(row.dataset.own, e.dataTransfer.files); row.querySelector('.otx').focus(); } });
document.addEventListener('paste', (e) => {
  const files = e.target.matches && e.target.matches('.otx') && e.clipboardData ? Array.from(e.clipboardData.files || []) : [];
  if (files.length) { e.preventDefault(); e.stopImmediatePropagation(); ownAdd(e.target.closest('.qown').dataset.own, files); }
});
const NPIC = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><circle cx="6" cy="6.3" r="1.2"/><path d="M2.5 12l3.8-3.6 2.7 2.4 2-1.8 2.5 2.4"/></svg>';
const NFILE = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3"/></svg>';
function askAbout(c) {
  const l = (c.things || []).concat((c.files || []).map((f) => ({ kind: 'file', file: f, title: f.split('/').pop(), sub: 'File' })));
  if (!l.length) return '';
  const icons = nIcons || (typeof T !== 'undefined' && T.task && T.task.thingIcons) || {}, KIND = { design: 'Design', note: 'Note', sheet: 'Sheet' };
  return `<div class="things">${l.map((x) => {
    const img = x.pic ? askPic(x.pic) : '', ic = icons[x.kind];
    const pic = x.pic ? img : x.kind === 'note' ? `<span class="pvnote"><b>${esc(x.title)}</b>${esc(x.snip || '')}</span>` : x.kind === 'sheet' && (x.rows || []).length ? `<table class="pvsheet">${x.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`
      : `<span class="pvfile">${esc(((/\.([a-z0-9]{1,5})$/i.exec(x.title) || [])[1] || 'File').toUpperCase())}</span>`;
    const go = x.kind === 'pic' ? (x.pic ? `data-npic="${esc(x.pic)}"` : 'disabled') : x.file ? `data-nfile="${esc(x.file)}"` : `data-nthing="${esc(`${x.kind}|${x.ws}|${x.item}`)}"`;
    return `<button type="button" class="thing" ${go} title="${esc(x.title)}"><span class="pv">${pic}</span><span class="lb">${ic ? chipOf(ic.iconSmall ? Object.assign({}, ic, { icon: ic.iconSmall }) : ic, 18) : x.pic ? NPIC : NFILE}<span class="ln"><b>${esc(x.title)}</b><small>${esc([KIND[x.kind], x.sub].filter(Boolean).join(' · '))}</small></span></span></button>`;
  }).join('')}</div>`;
}
const askOf = (box) => ({ id: box.dataset.nt || (typeof T !== 'undefined' ? T.id : ''), q: box.dataset.nq || box.dataset.qid });
function askLarge(b) {
  shutLarge();
  const { q } = askOf(b.closest('.ask')), i = b.dataset.ni2, id = b.dataset.npic, v = document.createElement('div'), img = document.createElement('img');
  v.className = 'picview ofask'; v.dataset.q = q; v.dataset.pic = id;
  v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', b.title);
  img.alt = ''; img.src = NP.get(id) || ''; v.append(img);
  const pick = i === undefined ? null : b.parentElement.querySelector('.ui-button').cloneNode(true);
  if (pick) { pick.className = 'ui-button lg'; v.append(pick); }
  v.addEventListener('click', (e) => {
    e.stopPropagation();
    const go = pick && pick.contains(e.target);
    shutLarge();
    const its = go && document.querySelector(`.ask[data-qid="${CSS.escape(q)}"] [data-qi="${i}"], .needc[data-nq="${CSS.escape(q)}"] [data-ni="${i}"]`);
    if (its) its.click();
  });
  document.body.append(v);
  if (pick) pick.focus();
  if (typeof sendPane === 'function') sendPane();
  window.browser.invoke('thing-pic', { id, big: true }).then((s) => { if (s && v.isConnected) img.src = s; }).catch(() => {});
}
function shutLarge() { const v = document.querySelector('.picview.ofask'); if (!v) return false; v.remove(); if (typeof sendPane === 'function') sendPane(); return true; }
// Its card went (answered elsewhere, or taken back): so does the picture.
function largeStays() { const v = document.querySelector('.picview.ofask'); if (v && !document.querySelector(`:is(.ask[data-qid="${CSS.escape(v.dataset.q)}"], .needc[data-nq="${CSS.escape(v.dataset.q)}"]) [data-npic="${CSS.escape(v.dataset.pic)}"]`)) shutLarge(); }
// While it's up, the keys are its own: Esc closes it (not the question), Return answers.
document.addEventListener('keydown', (e) => {
  const v = document.querySelector('.picview.ofask');
  if (!v || e.metaKey || e.ctrlKey) return;
  e.stopImmediatePropagation();
  if (e.key === 'Escape') { e.preventDefault(); shutLarge(); } else if (e.key === 'Enter') { e.preventDefault(); const b = v.querySelector('button'); if (b) b.click(); }
}, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest('.ask :is([data-npic], [data-nthing], [data-nfile])');
  if (!b) return;
  e.stopImmediatePropagation();
  if (b.dataset.npic) { askLarge(b); return; }
  const { id, q } = askOf(b.closest('.ask')), here = typeof T !== 'undefined' ? T.id : '';
  (b.dataset.nfile ? window.browser.invoke('attach-open', { id: here, path: b.dataset.nfile, alone: !here }) : window.browser.invoke('thing-open', { id, q, key: b.dataset.nthing, beside: here }))
    .then((r) => { if (here && r && r.tab) { paneShow(r.tab); } if (here) reload(); })
    .catch((err) => toast(String((err && err.message) || err).replace(/^Error invoking remote method '[\w-]+': (Error: )?/, '')));
});
// Something to do on a page, or a sign-in there: what to do is its first line; under it the page it's on, which a click
// anywhere on the card opens, and what else there is, plain, the likeliest last. there: that page is on show now.
const isTurn = (c) => (c.k === 'signin' ? !c.plain : !!c.acts);
const NGO = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.500L10.500 8L6 12.500"/></svg>';
// → { row, go: whether a click on it goes somewhere }; at: the attribute its buttons have
function turnRow(c, there, at) {
  const name = c.site ? c.site.name : '', go = c.link ? c.link.label : c.noPage || !name || there ? '' : `Open ${name}`;
  const bs = (c.buttons || c.acts || []).filter((b) => b.id !== 'said' || there), chip = name ? chipOf(c.site, 16) : '';
  const where = go ? `<button type="button" class="tn" data-turn>${chip}<span>${esc(go)}</span>${NGO}</button>` : there && name ? `<span class="tn">${chip}<span>${esc(c.watching || name)}</span></span>` : '';
  return { go: !!go, row: where || bs.length ? `<div class="tl">${where}${bs.length ? `<span class="bs">${bs.map((b) => `<button type="button" class="ui-button${b.primary ? ' primary' : ['said', 'chrome-done'].includes(b.id) ? '' : ' plain'}" ${at}="${esc(b.id)}">${esc(b.label)}</button>`).join('')}</span>` : ''}</div>` : '' };
}
// A click on the card itself, not on a button in it or while its words are being selected.
const onTurn = (e) => { const b = e.target.closest('.ask.turn.go'); return b && (e.target.closest('[data-turn]') || (!e.target.closest('button, a, input') && !(String(getSelection()) && b.contains(getSelection().anchorNode)))) ? b : null; };
// c: one card; o.said: what came of it.
function needCard(c, o) {
  o = o || {};
  const from = `<span class="askfrom">${c.risky ? '<b>Risky</b> · ' : ''}</span>`, q = `<div class="askq">${from}${esc(c.title)}</div>`;
  const detail = c.detail ? `<div class="${c.mono ? 'askcmd' : 'askwhat'}">${esc(c.detail)}</div>` : '';
  const btn = (v, label, cls) => `<button type="button" class="ui-button${cls ? ' ' + cls : ''}" data-nd="${esc(v)}">${esc(label)}</button>`;
  const box = (cls, inner, tag) => `<${tag || 'div'} class="ask needc${cls ? ' ' + cls : ''}" role="group" aria-label="${esc(c.title)}" data-nt="${esc(c.task)}" data-nq="${esc(c.q)}" data-nk="${esc(c.k)}">${inner}</${tag || 'div'}>`;
  if (o.said) return box('', `${q}<div class="answered" role="status">${NTICK}<span>${esc(o.said)}</span></div>`);
  if (c.k === 'question') {
    const on = NC.on.get(needKey(c)) || new Set(), own = ownRow(c, needKey(c)), rows = !withPics(c) && c.options.length;
    return box(`qcard${withPics(c) ? ' withpics' : ''}`, `<button type="button" class="askx" data-nd="skip" aria-label="Skip" data-tip="Skip: let the agent decide">${NX}</button>${q}${askAbout(c)}`
      + (withPics(c) ? askPics(c, 'data-ni', false, on) : rows ? askRows(c, 'data-ni', false, on, c.auto && `<span class="qt" data-until="${c.auto.until || 0}">${c.auto.until ? '' : `waits for ${esc(c.auto.waits)}`}</span>`, own) : '') + (rows ? '' : own)
      + (c.multi ? `<div class="opts">${btn('done', 'Done', 'primary')}</div>` : ''));
  }
  if (c.k === 'approve') return box(c.risky ? 'risky' : '', `${q}${detail}${askAbout(c)}<div class="opts">${c.opts.map((x, i) => btn(x.v, x.label, i ? '' : `primary${c.risky ? ' danger' : ''}`)).join('')}</div>`);
  if (c.k === 'key') return box('', `${q}${detail}<div class="keyfields">${c.fields.map((f) => `<input class="ui-field lg mono" name="${esc(f.name)}" type="${f.secret ? 'password' : 'text'}" placeholder="${esc(f.label)}" autocomplete="off" spellcheck="false">`).join('')}</div>`
    + `<div class="opts">${btn('save', 'Save', 'primary')}${c.create ? btn('create', 'Create one for me') : ''}${btn('stop', 'Not now')}</div>`, 'form');
  if (c.k === 'pay') return box('', `${q}${detail}<div class="keyfields">${c.fields.map((f) => (f.options
    ? `<label class="paypick"><span>${esc(f.label)}</span><select class="ui-field lg" name="${esc(f.name)}">${f.options.map((x) => `<option value="${esc(x.value)}"${x.value === f.value ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>`
    : `<input class="ui-field lg mono" name="${esc(f.name)}" type="${f.secret ? 'password' : 'text'}" inputmode="numeric" maxlength="4" placeholder="${esc(f.label)}" autocomplete="off" spellcheck="false">`)).join('')}</div>`
    + `<div class="opts">${btn('pay', c.title.replace(/^Pay (.*) to .*\?$/, 'Pay $1'), 'primary')}${btn('stop', 'Not now')}</div>${c.note ? `<div class="paynote">${esc(c.note)}</div>` : ''}`, 'form');
  if (c.k === 'signin' && c.plain) return box('', `${q}${detail}<div class="opts">${c.buttons.map((b) => btn(b.id, b.label, b.primary ? 'primary' : '')).join('')}</div>`);
  if (isTurn(c)) { const t = turnRow(c, false, 'data-nd'); return box(`turn${t.go ? ' go' : ''}`, q + t.row); }
  return box('', `${q}${detail}<div class="opts">${btn('go', c.go || 'Open', 'primary')}</div>`);
}
// Under an agent's words: how the cards of those it named ended, a line each. (While one waits, it's over the message box: task.js.)
const needsUnder = (l) => (l || []).filter((n) => !n.card).map((n) => `<div class="did needsaid">${NTICK}<span class="dw"><b>${esc(n.name)}</b> · ${esc(n.said)}</span></div>`).join('');

const needHeld = steady('.needc', (x) => `${x.dataset.nt} ${x.dataset.nq}`);
function needDo(box, v, i) {
  const { nt: id, nq: q, nk: k } = box.dataset, key = `${id} ${q}`, on = NC.on.get(key) || new Set(), labels = [...box.querySelectorAll('.ql')].map((x) => x.textContent);
  if (v === 'go') { window.browser.invoke('open-task', id); return; }
  if (v === 'turn') { window.browser.invoke('card-page', { id, q }).catch((e) => toast(String((e && e.message) || e))); return; }
  const values = Object.fromEntries([...box.querySelectorAll('input, select')].map((x) => [x.name, x.value]));
  let cmd = 'task-answer', a = { choice: v };
  if (k === 'question') {
    if (i !== undefined && box.querySelector('[data-nd="done"]')) {
      if (on.has(i)) on.delete(i); else on.add(i);
      NC.on.set(key, on);
      const b = box.querySelector(`[data-ni="${i}"]`);
      b.classList.toggle('on', on.has(i)); b.setAttribute(b.classList.contains('qi') ? 'aria-checked' : 'aria-pressed', on.has(i)); const k = b.querySelector('.k'); if (k) k.textContent = on.has(i) ? '✓' : '';
      return;
    }
    if (v !== 'skip') {
      const o = ownOf(key), own = o.text.trim(), picked = i !== undefined ? [labels[i]] : [...on].sort((x, y) => x - y).map((n) => labels[n]);
      if (o.wait) { toast('Still adding files.'); return; }
      if (!picked.length && !own && !o.files.length) { const f = box.querySelector('.otx'); if (f) f.focus(); return; }
      a = { choice: 'answer', picked, text: own, files: o.files.map((f) => f.path) };
    }
  } else if (k === 'key') { cmd = 'task-key'; a.values = v === 'save' ? values : {}; }
  else if (k === 'pay') { cmd = 'task-pay'; a.values = v === 'pay' ? values : {}; }
  else if (k === 'signin') cmd = 'task-signin';
  else if (k === 'open') cmd = 'task-guide';
  const bs = [...box.querySelectorAll('button, .otx')];
  for (const b of bs) b.disabled = true;
  // (Still there after a moment, as a sign-in's is: it can be used again.)
  setTimeout(() => { for (const b of bs) b.disabled = false; }, 2500);
  window.browser.invoke(cmd, Object.assign({ id, q }, a)).then(() => { OWN.delete(key); OTOLD.delete(key); }).catch((e) => toast(String((e && e.message) || e)));
}
document.addEventListener('click', (e) => {
  const box = e.target.closest('.needc'), b = box && e.target.closest('[data-nd], [data-ni]');
  if (!box) return;
  e.stopImmediatePropagation();
  if (b && !needHeld(box)) needDo(box, b.dataset.nd, b.dataset.ni === undefined ? undefined : Number(b.dataset.ni));
  else if (!b && onTurn(e) && !needHeld(box)) needDo(box, 'turn');
});
document.addEventListener('submit', (e) => {
  const box = e.target.closest('.needc');
  if (!box) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const b = box.querySelector('.opts .primary');
  if (b && !b.disabled) needDo(box, b.dataset.nd);
});
// One that answers itself (Update Pylon): the seconds left.
setInterval(() => { for (const x of document.querySelectorAll('.needc .qt')) { const u = Number(x.dataset.until); if (u) x.textContent = `in ${Math.max(0, Math.ceil((u - Date.now()) / 1000))}s`; } }, 500);
