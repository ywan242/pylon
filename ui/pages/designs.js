'use strict';
// Designs, the app's own page: every design as a card with its first artboard. Agents make and
// change designs (pyl designs); a design opens in a tab of its own, to look at and ask changes of.
const D = { list: [], dir: '', conn: null, filter: 'all', q: '', trig: null };
const theirs = (d) => !!(d.share && d.share.owner);
const boardSrc = (d, b) => `browser://design/board?d=${encodeURIComponent(d.item)}&b=${encodeURIComponent(b.id)}&v=${d.version}`;
const MORE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>';
const SEARCH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25 13.5 13.5"/></svg>';
const FRAME = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="1"/><path d="M5 1.5v2M15 1.5v2M5 16.5v2M15 16.5v2M1.5 5h2M1.5 15h2M16.5 5h2M16.5 15h2"/></svg>';

// The first artboard, scaled to fit its card (fit() sizes it once the card is laid out). Its own
// page, with no scripts (sandbox="").
function thumb(d) {
  const b = d.boards[0];
  if (!b) return '<div class="dthumb"><span class="none">No artboards yet</span></div>';
  return `<div class="dthumb" data-w="${b.w}" data-h="${b.h || 900}"><div class="tframe"><iframe sandbox="" scrolling="no" tabindex="-1" aria-hidden="true" loading="lazy" src="${esc(boardSrc(d, b))}"></iframe></div></div>`;
}
function fit() {
  for (const t of document.querySelectorAll('.dthumb[data-w]')) {
    const bw = +t.dataset.w, bh = +t.dataset.h;
    const W = t.clientWidth - 48, H = t.clientHeight - 12;
    if (W <= 0) continue;
    const s = Math.min(W / bw, 1), h = Math.min(H, Math.round(bh * s));
    const f = t.querySelector('.tframe'), i = t.querySelector('iframe');
    Object.assign(f.style, { width: Math.round(bw * s) + 'px', height: h + 'px' });
    Object.assign(i.style, { width: bw + 'px', height: Math.ceil(h / s) + 'px', transform: `scale(${s})` });
  }
}
new ResizeObserver(() => fit()).observe(document.body);
function badges(d) {
  let h = '';
  if (d.needs) h += `<span class="ui-badge accent">${d.needs} need${d.needs === 1 ? 's' : ''} you</span>`;
  else if (d.working) h += '<span class="ui-badge"><span class="ui-caret" aria-hidden="true"></span>Working</span>';
  if (!h && d.share && !theirs(d)) h += `<span class="ui-badge accent" title="Shared with ${d.share.people} ${d.share.people === 1 ? 'person' : 'people'}">Shared</span>`;
  return h;
}
function card(d) {
  const n = d.boards.length;
  const bits = [`${n} artboard${n === 1 ? '' : 's'}`];
  if (theirs(d)) bits.push(`${esc(d.share.owner)}’s`);
  if (d.by) bits.push(d.by === 'You' ? 'By you' : 'By ' + esc(d.by));
  bits.push(esc(ago(d.at)));
  return `<div class="dcard ui-card open" data-item="${esc(d.item)}" tabindex="0" role="button" aria-label="${esc(d.title)}">${thumb(d)}
    <button class="more ui-button ui-icon-button sm" data-more="${esc(d.item)}" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button>
    <div class="dfoot"><div class="who"><span class="nm">${esc(d.title)}</span><span class="s">${bits.join(' · ')}</span></div>${badges(d)}</div></div>`;
}
function render() {
  const q = D.q.trim().toLowerCase();
  const counts = { all: D.list.length, shared: D.list.filter((d) => d.share).length };
  const shown = D.list.filter((d) => (D.filter === 'all' || d.share) && (!q || d.title.toLowerCase().includes(q)));
  let h = `<header class="ui-page-head"><h1>Designs</h1>${D.list.length ? `<span class="ui-count">${D.list.length}</span>` : ''}<span class="ui-spacer"></span>
    ${D.list.length ? `<label class="ui-search">${SEARCH}<input class="ui-field" id="q" type="search" placeholder="Search designs" value="${esc(D.q)}" aria-label="Search designs"></label>` : ''}
    <button class="ui-button ui-icon-button" data-act="more" aria-label="More" aria-haspopup="menu" aria-expanded="false">${MORE}</button></header>`;
  if (!D.list.length) {
    h += `<div class="ui-empty page">${FRAME}<h2>No designs yet</h2><p>Ask an agent in a task to design a screen. It shows up here to review.</p></div>`;
  } else {
    h += '<div class="dbody">';
    if (counts.shared) h += `<div class="ui-seg" role="group" aria-label="Show">${[['all', 'All'], ['shared', 'Shared']].map(([k, l]) => `<button class="${D.filter === k ? 'on' : ''}" data-filter="${k}" aria-pressed="${D.filter === k}">${l}<span class="n">${counts[k]}</span></button>`).join('')}</div>`;
    h += shown.length ? `<div class="dgrid">${shown.map(card).join('')}</div>` : '<p class="nomatch">No matches.</p>';
    h += triggersSection(D.trig) + '</div>';
  }
  if (!D.list.length && D.trig) h += `<div class="dbody" style="flex:none">${triggersSection(D.trig)}</div>`;
  const had = document.activeElement && document.activeElement.id === 'q';
  const pos = had ? document.activeElement.selectionStart : 0;
  $('main').innerHTML = h;
  if (had) { const i = $('q'); i.focus(); i.setSelectionRange(pos, pos); }
  fit();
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
  if (f) { e.stopPropagation(); D.filter = f.dataset.filter; render(); return; }
  const a = e.target.closest('[data-act]');
  if (a && a.dataset.act === 'more') { popMenu(a, [{ id: 'folder', label: 'Show in Finder' }], () => call('designs-folder')); return; }
  const m = e.target.closest('[data-more]');
  if (m) {
    const item = m.dataset.more, d = D.list.find((x) => x.item === item);
    pinChoice('design', item).then((pin) => popMenu(m, [{ id: 'open', label: 'Open' }, pin, { id: 'share', label: 'Share…' }, { sep: true }, { id: 'delete', label: 'Delete…', danger: true }], async (id) => {
      if (id === 'open') call('design-open', item);
      else if (id === 'pin') pin.run();
      else if (id === 'share') sharePop(m, 'designs', item, d ? d.title : item);
      else if (id === 'delete' && await ui.confirm(`Delete “${d ? d.title : item}”?`, 'It goes to the Trash.', 'Delete', { danger: true })) call('design-delete', item);
    }));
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
