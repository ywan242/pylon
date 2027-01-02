'use strict';
// Designs, the app's own page: every design as a card with its first artboard. Agents make and
// change designs (pyl designs); a design opens in a tab of its own, to look at and ask changes of.
const D = { list: [], dir: '', conn: null, filter: 'all', q: '', trig: null };
const theirs = (d) => !!(d.share && d.share.owner);
const boardSrc = (d, b) => `browser://design/board?d=${encodeURIComponent(d.item)}&b=${encodeURIComponent(b.id)}&v=${d.version}`;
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
    const W = t.clientWidth - 56, H = t.clientHeight - 32;
    if (W <= 0) continue;
    // All of it, unless it's a long page: that one shows its top.
    const s = Math.min(W / bw, bh > bw * 2.2 ? 1 : H / bh, 1), h = Math.min(H, Math.round(bh * s));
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
  const bits = n ? [`${n} artboard${n === 1 ? '' : 's'}`] : [];
  if (theirs(d)) bits.push(`${d.share.owner}’s`);
  return `<div class="dcard open" data-item="${esc(d.item)}" data-part="${esc(d.item)}" data-label="${esc(`Design “${d.title}”`)}" tabindex="0" role="button" aria-label="${esc(d.title)}">${thumb(d)}
    <div class="dfoot"><span class="nm">${esc(d.title)}</span><span class="s">${esc(bits.join(' · '))}</span>${badges(d) || `<span class="s when">${esc(whenAt(d.at))}</span>`}</div></div>`;
}
function render() {
  const n = D.list.length;
  putList(pageBar({ title: 'Designs', count: n || '', comment: !!n, more: !!n && !window.ui.server }),
    n ? `<div class="icol"><div class="dgrid">${D.list.map(card).join('')}</div></div>` : emptyState(FRAME, 'No designs yet', 'Ask any agent to design a screen, a card or a page.'));
  fit();
  if (CM) CM.get();
}
async function load() {
  const r = await call('designs-list');
  Object.assign(D, { list: r.list || [], dir: r.dir || '', conn: r.conn });
  render();
}
document.addEventListener('click', (e) => {
  const m = e.target.closest('#pbMore');
  if (m) { window.ui.menu(m, [{ label: 'Show in Finder', run: () => call('design-reveal', {}) }]); return; }
  if (CM && CM.mode && !e.target.closest('.pgbar, .fbar2')) return;
  const c = e.target.closest('.dcard[data-item]');
  if (c) call('design-open', c.dataset.item);
});
document.addEventListener('keydown', (e) => { const c = e.target.closest && e.target.closest('.dcard[data-item]'); if (c && e.target === c && e.key === 'Enter') call('design-open', c.dataset.item); });
let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 150); };
api.on('designs', later);
load();
// Comment: on a design's card; it goes to the agent that made it, else Assistant (ownPage in comments-main.js).
const CM = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'designs:' }) : null;
