'use strict';
// Videos, the app's own page: every video as a card with its picture. Agents make them (pyl video);
// a video opens in a tab of its own.
const D = { list: [], covers: new Map() };
const VID = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6.75 6v4L10 8z"/></svg>';

// Its picture, as large as fits in the card.
function pic(d) {
  const [W, H] = d.size, k = Math.min(270 / W, 182 / H), at = D.covers.get(d.item);
  return `<div class="tp0" style="width:${Math.round(W * k)}px;height:${Math.round(H * k)}px">${at && at.src ? `<img src="${at.src}" alt="" draggable="false">` : ''}</div>`;
}
const card = (d) => `<div class="dcard" data-item="${esc(d.item)}" data-part="${esc(d.item)}" data-label="${esc(`Video “${d.title}”`)}" tabindex="0" role="button" aria-label="${esc(d.title)}"><div class="dthumb">${pic(d)}</div><div class="dfoot"><span class="nm">${esc(d.title)}</span><span class="s when">${esc([d.length ? VideoPlan.clock(d.length, true) : '', whenAt(d.at)].filter(Boolean).join(' · '))}</span></div></div>`;
function render() {
  const n = D.list.length;
  putList(pageBar({ title: 'Videos', count: n || '', comment: !!n, more: !!n && !window.ui.server }), n ? `<div class="icol"><div class="dgrid">${D.list.map(card).join('')}</div></div>` : emptyState(VID, 'No videos yet', 'Ask any agent for one, or to cut one you have.'));
  if (CM) CM.get();
}
let turn = 0;
async function load() {
  const my = ++turn, r = await call('videos-list');
  if (my !== turn) return;
  D.list = r.list || [];
  render();
  // Their pictures, one after another (each is drawn when it isn't there yet).
  for (const d of D.list) {
    const had = D.covers.get(d.item);
    if (had && had.of === `${d.version}|${d.at}`) continue;
    let src = '';
    try { src = await api.invoke('video-cover', d.item); } catch (e) { /* without one */ }
    if (my !== turn) return;
    D.covers.set(d.item, { of: `${d.version}|${d.at}`, src });
    const at = document.querySelector(`.dcard[data-item="${CSS.escape(d.item)}"] .dthumb`);
    if (at) at.innerHTML = pic(d);
  }
}
const open = (e) => { const c = e.target.closest && e.target.closest('.dcard[data-item]'); if (c) call('video-open', c.dataset.item); };
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('.dcard')) open(e); });
document.addEventListener('click', (e) => {
  const m = e.target.closest('#pbMore');
  if (m) { window.ui.menu(m, [{ label: 'Show in Finder', run: () => call('video-reveal', {}) }]); return; }
  if (CM && CM.mode && !e.target.closest('.pgbar')) return;
  open(e);
});
let soon = null;
api.on('videos', (ev) => { if (ev && ['export', 'go', 'edited', 'words'].includes(ev.what)) return; clearTimeout(soon); soon = setTimeout(load, 200); });
load();
// Comment: on a video's card (ownPage in comments-main.js).
const CM = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'videos:' }) : null;
