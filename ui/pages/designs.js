'use strict';
// Designs, the app's own page: every design as a card with its first artboard. Agents make and
// change designs (pyl designs); a design opens in a tab of its own, to look at and ask changes of.
const D = { list: [], dir: '', conn: null, filter: 'all', q: '', trig: null };
const theirs = (d) => !!(d.share && d.share.owner);
const boardSrc = (d, b) => `browser://design/board?d=${encodeURIComponent(d.item)}&b=${encodeURIComponent(b.id)}&v=${d.version}`;
const MORE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';

// The first artboard, scaled to fit the card. Its own page, with no scripts (sandbox="").
function thumb(d) {
  const b = d.boards[0];
  if (!b) return '<div class="dthumb"><span class="none">No artboards yet</span></div>';
  const W = 210, H = 156, s = Math.min(W / b.w, 1), h = Math.min(H, Math.round((b.h || 900) * s));
  return `<div class="dthumb"><div class="tframe" style="width:${Math.round(b.w * s)}px;height:${h}px"><iframe sandbox="" scrolling="no" tabindex="-1" aria-hidden="true" loading="lazy" src="${esc(boardSrc(d, b))}" style="width:${b.w}px;height:${Math.ceil(h / s)}px;transform:scale(${s})"></iframe></div></div>`;
}
function card(d) {
  const n = d.boards.length;
  const bits = [`${n} artboard${n === 1 ? '' : 's'}`];
  if (d.needs) bits.push(`<span class="needs">${d.needs} need${d.needs === 1 ? 's' : ''} you</span>`);
  if (d.working) bits.push(`<span class="open">${d.working} working</span>`);
  return `<div class="dcard" data-item="${esc(d.item)}" tabindex="0" role="button" aria-label="${esc(d.title)}">${thumb(d)}
    <button class="more" data-more="${esc(d.item)}" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button>
    <div class="t"><span class="nm">${esc(d.title)}</span>${shareBadge(d.share)}</div>
    <div class="s">${bits.join(' · ')}</div>
    <div class="s">${d.by ? `${d.by === 'You' ? 'Edited by you' : 'Edited by ' + esc(d.by)} · ` : ''}${esc(ago(d.at))}</div></div>`;
}
function render() {
  const c = D.conn;
  const q = D.q.trim().toLowerCase();
  const counts = { all: D.list.length, shared: D.list.filter((d) => d.share).length };
  const shown = D.list.filter((d) => (D.filter === 'all' || d.share) && (!q || d.title.toLowerCase().includes(q)));
  let h = `<header class="nhead">${c ? chipOf(c, 32) : ''}<div class="who"><div class="nm"><h1>Designs</h1><span class="kind">app</span><span class="stt"><span class="dot ok"></span>On this Mac</span></div>
    <div class="sub"><button class="link mono" data-act="folder" title="Show in Finder">${esc(D.dir.replace(/^\/Users\/[^/]+/, '~'))}</button></div></div>
    <label class="search"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg><input id="q" type="search" placeholder="Search designs" value="${esc(D.q)}" aria-label="Search designs"></label></header>`;
  if (!D.list.length) {
    h += `<div class="dempty"><b>No designs yet.</b><span>Ask an agent to design a screen, and it shows up here for you to look at and ask changes of.</span></div>`;
  } else {
    if (counts.shared) h += `<div class="nbar"><div class="segbar" role="group" aria-label="Show">${[['all', 'All'], ['shared', 'Shared']].map(([k, l]) => `<button class="${D.filter === k ? 'on' : ''}" data-filter="${k}">${l} <span class="faint">${counts[k]}</span></button>`).join('')}</div></div>`;
    h += shown.length ? `<div class="dgrid">${shown.map(card).join('')}</div>` : '<p class="faint">No matches.</p>';
  }
  h += triggersSection(D.trig);
  const had = document.activeElement && document.activeElement.id === 'q';
  const pos = had ? document.activeElement.selectionStart : 0;
  $('main').innerHTML = h;
  if (had) { const i = $('q'); i.focus(); i.setSelectionRange(pos, pos); }
}
async function load() {
  const r = await call('designs-list');
  Object.assign(D, { list: r.list || [], dir: r.dir || '', conn: r.conn });
  D.trig = r.conn ? await call('triggers-list', r.conn.id) : null;
  render();
}
document.addEventListener('input', (e) => { if (e.target.id === 'q') { D.q = e.target.value; render(); } });
document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-filter]');
  if (f) { D.filter = f.dataset.filter; render(); return; }
  const a = e.target.closest('[data-act]');
  if (a && a.dataset.act === 'folder') { call('designs-folder'); return; }
  const m = e.target.closest('[data-more]');
  if (m) {
    const item = m.dataset.more, d = D.list.find((x) => x.item === item);
    popMenu(m, [{ id: 'open', label: 'Open' }, { id: 'share', label: 'Share…' }, { sep: true }, { id: 'delete', label: 'Delete design…' }], (id) => {
      if (id === 'open') call('design-open', item);
      else if (id === 'share') sharePop(m, 'designs', item, d ? d.title : item);
      else if (id === 'delete' && confirm(`Move “${d ? d.title : item}” to the Trash?`)) call('design-delete', item);
    });
    return;
  }
  const c = e.target.closest('.dcard[data-item]');
  if (c) call('design-open', c.dataset.item);
});
document.addEventListener('keydown', (e) => { const c = e.target.closest && e.target.closest('.dcard[data-item]'); if (c && e.target === c && e.key === 'Enter') call('design-open', c.dataset.item); });
let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 150); };
api.on('designs', later);
api.on('triggers', later);
api.on('share', later);
load();
