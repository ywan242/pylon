'use strict';
// The page of a Pylon in the cloud: browser://cloud/ is where it begins, browser://cloud/?id=<its number at Cloud> is that one's.
// What it says is cloud-words.js's, what's known and what a button does src/cloud-page.js's.
const ID = params.get('id') || '';
const svg = (d, n = 16) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const mark = (id) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${AI_MARK[id]()}</svg>`;
const ICON = {
  clock: '<path d="M8 2.4a5.6 5.6 0 1 0 0 11.2A5.6 5.6 0 0 0 8 2.4zM8 5v3.2l2.1 1.3"/>',
  chip: '<rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M6.5 2v2M9.5 2v2M6.5 12v2M9.5 12v2M2 6.5h2M2 9.5h2M12 6.5h2M12 9.5h2"/>',
  shield: '<path d="M8 1.9l5 1.8v4c0 3.1-2.1 5.3-5 6.4-2.9-1.1-5-3.3-5-6.4v-4z"/>',
  box: '<path d="M8 2.2l5 2.9v5.8l-5 2.9-5-2.9V5.1zM3 5.1l5 2.9 5-2.9M8 8v5.8"/>',
  memory: '<ellipse cx="8" cy="4.2" rx="4.8" ry="1.9"/><path d="M3.2 4.2v7.6c0 1 2.2 1.9 4.8 1.9s4.8-.9 4.8-1.9V4.2M3.2 8c0 1 2.2 1.9 4.8 1.9S12.8 9 12.8 8"/>',
  disk: '<path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3"/>',
  again: '<path d="M2.8 8a5.2 5.2 0 1 0 1.7-3.85M2.8 2.8v2.4h2.4M8 5.2V8l2 1.3"/>',
  key: '<circle cx="5.5" cy="10.5" r="2.5"/><path d="M7.4 8.6 12.5 3.5M10.5 5.5l1.8 1.8"/>',
  mac: '<path d="M3.5 4.2c0-.4.3-.7.7-.7h7.6c.4 0 .7.3.7.7v5.8h-9zM2 12.3h12"/>',
  card: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M2 6.5h12"/>',
  cloud: '<path d="M4.5 12.5h7a2.6 2.6 0 0 0 .4-5.2 4 4 0 0 0-7.7-.6 2.95 2.95 0 0 0 .3 5.8z"/>',
  look: '<path d="M8 2.6l6 10.6H2zM8 6.6v3M8 11.3v.1"/>',
};
const TICK = svg('<path d="M3.5 8.5l3 3 6-7"/>', 14);
const ico = (n) => (n === 'claude' || n === 'codex' ? mark(n) : svg(ICON[n] || ''));

const ui_ = { move: {}, tier: '', sure: '', which: null, paperBack: false, keyBad: '' }; // what's pressed here, and only known here
let V = null, acts = [], paper = null, busy = false, was = '', ordering = false;

const st = (s) => (!s ? '' : `<span class="livt ${s.cls || ''}">${s.work ? '<i class="jcur"></i>' : s.tick ? TICK : '<i></i>'}${esc(s.text)}</span>`);
const button = (a) => { acts.push(a); return `<button class="ui-button ${a.big ? '' : 'sm '}${a.cls || ''}" data-n="${acts.length - 1}"${a.off || a.busy || busy ? ' disabled' : ''}>${esc(a.label)}</button>`; };
function row(r) {
  const two = r.d || r.radio !== undefined || r.box !== undefined, pick = r.radio !== undefined || r.box !== undefined, on = r.radio || r.box;
  const left = pick ? `<span class="cbx${r.radio !== undefined ? ' rad' : ''}${on ? ' on' : ''}">${r.box ? svg('<path d="M4 8.3l2.7 2.7L12 5.6"/>', 12) : ''}</span>` : ico(r.icon);
  const bar = r.bar === undefined ? '' : `<span class="bar ${r.barCls || ''}"><i style="width:${Math.round(Math.max(0, Math.min(1, r.bar)) * 100)}%"></i></span><span class="num${/of \d+$/.test(r.num) ? ' s' : ''}">${esc(r.num)}</span>`;
  const right = `${r.r ? `<span>${esc(r.r)}</span>` : ''}${bar}${st(r.st)}${r.need ? '<span class="livt need"><i></i></span>' : ''}${(r.acts || []).map(button).join('')}`;
  const inner = `<span class="lico">${left}</span><span class="nm">${esc(r.t)}${r.d ? `<small${r.bad ? ' class="badt"' : ''}>${esc(r.d)}</small>` : ''}</span>${r.ab ? `<span class="ab">${esc(r.ab)}</span>` : ''}${right ? `<span class="wh">${right}</span>` : ''}`;
  if (pick) { acts.push({ ui: r.act }); return `<button class="pjrow${two ? ' r2' : ''}" role="${r.radio !== undefined ? 'radio' : 'checkbox'}" aria-checked="${!!on}" data-n="${acts.length - 1}">${inner}</button>`; }
  const f = r.field;
  return `<div class="pjrow${two ? ' r2' : ''}">${inner}</div>${f ? `<div class="pjrow fl"><input class="kfld" name="${esc(f.name)}" placeholder="${esc(f.ph)}" aria-label="${esc(f.ph)}" autocomplete="off" spellcheck="false">${button({ ...f.go, from: f.name })}</div>` : ''}`;
}
const section = (s) => `<section class="ui-section">${s.h ? `<div class="ui-section-head"><h2>${esc(s.h)}</h2><span class="ui-spacer"></span>${s.right ? `<span style="color:var(--text-dim)">${esc(s.right)}</span>` : ''}${(s.acts || []).map(button).join('')}</div>` : ''}<div class="ui-rows">${s.rows.map(row).join('')}</div></section>`;

function head(title, back, live) {
  return `${back ? `<button class="bk" id="back">${svg('<path d="M9.5 4L5.5 8l4 4"/>', 14)}${esc(back)}</button>` : ''}<h1>${esc(title)}</h1><span class="ui-spacer"></span>${st(live)}`;
}
function draw() {
  if (!V) return;
  if (paper) { drawPaper(); return; }
  acts = [];
  const p = cpPage(V, ID, ui_), off = cpOff(V);
  document.title = p.title;
  Frame.set({ title: p.title });
  const h = head(p.title, p.back ? 'Settings' : '', p.live);
  const b = `${off ? `<p class="fine" style="margin:0 0 16px">${esc(off)}</p>` : ''}${p.sections.map(section).join('')}${p.pay ? `<div class="pay"><div><b>${esc(p.pay.t)}</b><small>${esc(p.pay.d)}</small>${p.pay.bad ? `<small class="badt">${esc(p.pay.bad)}</small>` : ''}</div>${button({ ...p.pay.act, big: true })}</div>` : ''}${p.more ? `<p class="fine more">${button({ ...p.more, cls: 'quiet' })}</p>` : ''}${p.fine.length ? `<p class="fine">${p.fine.map(esc).join('<br>')}</p>` : ''}`;
  put(h, b);
}
// Only what changed is drawn again, and what's being typed stays.
function put(h, b) {
  if (was === h + b) return;
  was = h + b;
  const at = document.activeElement, typed = [...$('body').querySelectorAll('input')].map((i) => [i.name, i.value, i === at && [i.selectionStart, i.selectionEnd]]), n = at && at.dataset ? at.dataset.n : undefined;
  $('head').innerHTML = h; $('body').innerHTML = b;
  for (const [name, v, sel] of typed) { const i = [...$('body').querySelectorAll('input')].find((x) => x.name === name); if (i) { i.value = v; if (sel) { i.focus(); i.setSelectionRange(...sel); } } }
  if (n !== undefined) { const e = $('body').querySelector(`[data-n="${n}"]`); if (e) e.focus(); }
}

/* ---------- The paper key ---------- */
// It's in this page only while it's looked at: gone when the page leaves the screen.
function drawPaper() {
  const r = V.list.find((x) => x.id === ID), w = cpPaper(r ? r.title : 'Pylon Cloud');
  acts = [];
  const later = { label: 'Later', cls: 'quiet', ui: ['later'] }, wrote = { label: 'I wrote it down', ui: ['wrote'] }, print = { label: 'Print', cls: 'primary', ui: ['print'] };
  put(head('Paper key', r ? r.title : 'Pylon Cloud', null), `<section class="ui-section"><div class="ui-section-head"><h2>${esc(w.h)}</h2></div><p class="lead">${esc(w.lead)}</p><div class="pkey">${cpGroups(paper.paper).map((g) => `<span>${esc(g)}</span>`).join('')}</div><p class="fine" style="margin:0">${esc(w.fine)}${paper.works ? '' : ' It works once Pylon Cloud has taken it in, in a few minutes.'}</p><div class="pend">${[later, wrote, print].map(button).join('')}</div></section>`);
}
const noPaper = () => { if (paper) { paper = null; was = ''; $('body').textContent = ''; draw(); } };
api.on('seen', (on) => { if (!on) noPaper(); });

/* ---------- What's pressed ---------- */
async function doIt(x) {
  if (busy) return null;
  busy = true; was = ''; draw();
  try {
    const r = (await call('cloud-pylon-do', x)) || {};
    if (r.fault && x.do !== 'key' && !(x.do === 'remove' && ['no_key', 'remove_failed'].includes(r.fault.word)) && x.do !== 'order') toast(r.fault.say);
    return r;
  } catch (e) { return null; } finally { busy = false; was = ''; await load(); }
}
async function press(a) {
  if (a.ui) return here(a.ui);
  const x = { ...a.x };
  if (a.from) {
    const i = [...$('body').querySelectorAll('input')].find((y) => y.name === a.from), v = i ? i.value.trim() : '';
    if (!v) { if (i) i.focus(); return null; }
    x[a.as] = v;
    if (a.as === 'code') i.value = '';
  }
  if (x.do === 'order') { ui_.sure = ''; ordering = true; }
  const r = await doIt(x);
  if (x.do === 'order' && r && r.id) return go(r.id);
  if (x.do === 'key') {
    const f = r && r.fault;
    ui_.which = f && f.word === 'which' ? f.needs.keys : null;
    ui_.keyBad = f && x.paper ? 'These letters don’t open it.' : '';
    if (f && f.word === 'bad_paper') ui_.keyBad = 'That isn’t all of it: it has 28 letters.';
    else if (f && f.word === 'no_key') ui_.paperBack = true;
    else if (f && !x.paper && f.word !== 'which') toast(f.say);
  }
  if (x.do === 'remove') ui_.sure = r && r.fault && ['no_key', 'remove_failed'].includes(r.fault.word) ? 'nokey' : '';
  if (x.do === 'stay') ui_.sure = '';
  was = ''; draw();
  return null;
}
async function here([what, v]) {
  if (what === 'tier') ui_.tier = v;
  if (what === 'move') { const w = V.movable.find((y) => y.ws === v); ui_.move[v] = !cpGoes(w, ui_); }
  if (what === 'sure') ui_.sure = v;
  if (what === 'paperBack') { ui_.paperBack = true; ui_.which = null; }
  if (what === 'begin') return go('');
  if (what === 'none' && await window.ui.confirm('Remove it without a backup?', 'What’s there is gone for good.', 'Remove')) { ui_.sure = ''; await doIt({ do: 'remove', id: ID, keep: false, now: true }); }
  if (what === 'paper') { const r = await call('cloud-pylon-do', { do: 'paper', id: ID }).catch(() => null); if (r && r.fault) toast(r.fault.say); else if (r && api.seen()) paper = r; }
  if (what === 'later') paper = null;
  if (what === 'wrote') { paper = null; await doIt({ do: 'paper-kept', id: ID }); }
  if (what === 'print') { window.print(); return null; }
  was = ''; draw();
  return null;
}
const go = (id) => { location.replace(`browser://cloud/${id ? `?id=${encodeURIComponent(id)}` : ''}`); return null; };
document.addEventListener('click', (e) => {
  if (e.target.closest('#back')) { if (paper) noPaper(); else call('cloud-pylon-settings'); return; }
  const b = e.target.closest('[data-n]');
  if (b && !b.disabled) press(acts[Number(b.dataset.n)]);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('.kfld')) { const a = acts.find((x) => x.from === e.target.name); if (a) press(a); }
  if (e.key === 'Escape' && paper) noPaper();
});

/* ---------- What's known ---------- */
async function load() {
  const v = await api.invoke('cloud-pylon-state').catch(() => null);
  if (!v) return;
  // (what was waited for in the browser is done: its page)
  if (!ID && V && V.order && !v.order && v.last && v.last !== V.last) { go(v.last); return; }
  if (!ID && v.order) ordering = true;
  const r = v.list.find((x) => x.id === ID);
  // It was ordered again from its backup, and has another number now.
  if (ID && ordering && !v.order && v.last && v.last !== ID && (!r || r.state === 'copy')) { go(v.last); return; }
  if (r && r.said && r.said.do === 'remove' && r.said.result !== 'done' && r.state !== 'removing' && ui_.saidAt !== r.said.at) { ui_.saidAt = r.said.at; ui_.sure = 'failed'; }
  V = v; draw();
}
const soon = settle(load, 60);
for (const ev of ['account', 'moves', 'devices']) api.on(ev, soon);
every(60000, load);
load().then(() => call('cloud-pylon-do', { do: 'look', id: ID }).catch(() => {}));
