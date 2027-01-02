'use strict';

// Snapshot the message on opening: a redraw can replace its buttons while we wait.
function pictureViewer(first, { phone, host, load, thumb, close, failed, cross }) {
  const group = first.closest('.youfiles, .outimgs, .fm-atts, .attwrap, .yf') || first.parentElement;
  const items = phone
    ? [...group.querySelectorAll('[data-pic]:not([hidden]), .fm-pic[data-pic]')].filter((b) => b.dataset.pic.split(':')[0] === first.dataset.pic.split(':')[0])
    : [...group.querySelectorAll('[data-attview], [data-outpic], [data-picture]')];
  const box = document.createElement('div');
  box.className = phone ? 'view' : 'picview';
  box.setAttribute('role', 'dialog');
  box.tabIndex = -1;
  if (phone) box.innerHTML = '<button class="ib" aria-label="Close">' + cross + '</button><div class="z"></div>';
  const stage = phone ? box.lastElementChild : box;
  let index, img;
  function arrow(step, label) {
    const b = document.createElement('button');
    b.className = 'picture-arrow ' + (step < 0 ? 'prev' : 'next');
    b.setAttribute('aria-label', label);
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5"/></svg>';
    b.onclick = () => show(index + step);
    box.append(b);
    return b;
  }
  const prev = arrow(-1, 'Previous picture'), next = arrow(1, 'Next picture');
  function show(n) {
    const b = items[n];
    if (!b) return;
    index = n;
    prev.hidden = !n;
    next.hidden = n === items.length - 1;
    if (document.activeElement?.hidden) box.focus();
    const small = b.querySelector('img')?.src || thumb?.(b), current = new Image();
    current.alt = b.dataset.as || b.dataset.name || b.title || '';
    box.setAttribute('aria-label', current.alt || 'Picture');
    if (small) current.src = small;
    else if (phone) {
      current.hidden = true;
      stage.innerHTML = '<span class="spin"></span>';
      current.onload = () => { current.hidden = false; stage.querySelector('.spin')?.remove(); };
    }
    if (img) { img.onload = null; img.remove(); }
    if (current.src && phone) stage.replaceChildren();
    stage.prepend(current);
    img = current;
    load(b).then((src) => {
      if (src && current.isConnected) current.src = src;
    }).catch((e) => {
      if (failed && current.isConnected) failed(e);
    });
  }
  box.onclick = (e) => {
    e.stopPropagation();
    if (!e.target.closest('.picture-arrow') && (!phone || e.target !== img)) close();
  };
  box.pictureKey = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  };
  if (phone) {
    let start;
    stage.ontouchstart = (e) => { start = e.touches.length === 1 && visualViewport.scale === 1 && e.touches[0]; };
    stage.ontouchend = (e) => {
      if (!start || visualViewport.scale !== 1 || stage.scrollWidth > stage.clientWidth) return;
      const end = e.changedTouches[0], dx = end.clientX - start.clientX;
      if (Math.abs(dx) > Math.max(55, 2 * Math.abs(end.clientY - start.clientY))) {
        if (e.cancelable) e.preventDefault();
        show(index + (dx < 0 ? 1 : -1));
      }
    };
  }
  host.append(box);
  show(items.indexOf(first));
  box.focus({ preventScroll: true });
}
// Catch keys before question cards or the composer, even if focus moved after a redraw.
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' && !e.key.startsWith('Arrow')) return;
  const box = document.querySelector('.picture-arrow')?.parentElement;
  if (box) box.pictureKey(e);
}, true);
if (typeof module !== 'undefined') module.exports = { pictureViewer };
