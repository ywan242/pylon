'use strict';
// PDFs in Pylon's own viewer (PDF.js): pages one under another on a quiet background, text you
// can select and find, and a thin bar for the page, zoom and find, in the app's own style.
// mountPdf(host, url, { page, onInfo({ pages }) }) → { close }
window.mountPdf = async function mountPdf(host, url, o) {
  o = o || {};
  if (!document.querySelector('link[data-pdfjs]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/pdfjs/web/pdf_viewer.css'; l.dataset.pdfjs = '1';
    document.head.appendChild(l);
  }
  const lib = await import('/pdfjs/build/pdf.min.mjs');
  globalThis.pdfjsLib = lib;
  lib.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs';
  const V = await import('/pdfjs/web/pdf_viewer.mjs');
  const I = (d) => `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  host.classList.add('pdfhost');
  host.innerHTML = `<div class="pdfbar">
      <span class="pgs"><input class="pgn" value="1" aria-label="Page" inputmode="numeric"><span class="pgt">of …</span></span>
      <span class="grow"></span>
      <button class="pb" data-z="out" title="Zoom out" aria-label="Zoom out">${I('<path d="M3.5 8h9"/>')}</button>
      <button class="pb zl" data-z="fit" title="Fit to width">Fit</button>
      <button class="pb" data-z="in" title="Zoom in" aria-label="Zoom in">${I('<path d="M3.5 8h9M8 3.5v9"/>')}</button>
      <span class="sep"></span>
      <span class="pfind">${I('<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L13.5 13.5"/>')}<input class="pq" placeholder="Find" aria-label="Find in this PDF"><span class="pn"></span>
        <button class="pb sm" data-f="prev" title="Previous" aria-label="Previous match">${I('<path d="M4 10l4-4 4 4"/>')}</button><button class="pb sm" data-f="next" title="Next" aria-label="Next match">${I('<path d="M4 6l4 4 4-4"/>')}</button></span>
    </div><div class="pdfwrap"><div class="pdfViewer"></div></div>`;
  const $q = (s) => host.querySelector(s);
  const container = $q('.pdfwrap');
  const bus = new V.EventBus();
  const link = new V.PDFLinkService({ eventBus: bus, externalLinkTarget: V.LinkTarget.BLANK });
  const find = new V.PDFFindController({ eventBus: bus, linkService: link });
  const viewer = new V.PDFViewer({ container, eventBus: bus, linkService: link, findController: find, textLayerMode: 1 });
  link.setViewer(viewer);
  let fit = true;
  bus.on('pagesinit', () => {
    viewer.currentScaleValue = 'page-width';
    if (o.page > 1) viewer.currentPageNumber = Math.min(o.page, viewer.pagesCount);
  });
  bus.on('pagechanging', (e) => { if (document.activeElement !== $q('.pgn')) $q('.pgn').value = e.pageNumber; });
  bus.on('scalechanging', () => { $q('.zl').textContent = fit ? 'Fit' : Math.round(viewer.currentScale * 100) + '%'; });
  bus.on('updatefindmatchescount', (e) => { const m = e.matchesCount || {}; $q('.pn').textContent = $q('.pq').value ? (m.total ? `${m.current} of ${m.total}` : 'None') : ''; });
  bus.on('updatefindcontrolstate', (e) => { const m = e.matchesCount || {}; if ($q('.pq').value) $q('.pn').textContent = m.total ? `${m.current} of ${m.total}` : (e.state === 1 ? 'None' : ''); });
  const doc = await lib.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/' }).promise;
  viewer.setDocument(doc);
  link.setDocument(doc);
  $q('.pgt').textContent = `of ${doc.numPages}`;
  if (o.onInfo) o.onInfo({ pages: doc.numPages });

  const zoom = (k) => {
    if (k === 'fit') { fit = true; viewer.currentScaleValue = 'page-width'; return; }
    fit = false;
    const s = viewer.currentScale * (k === 'in' ? 1.2 : 1 / 1.2);
    viewer.currentScale = Math.min(5, Math.max(0.25, s));
  };
  const search = (again, prev) => bus.dispatch('find', { source: null, type: again ? 'again' : '', query: $q('.pq').value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: !!prev, matchDiacritics: false });
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.z) zoom(b.dataset.z);
    if (b.dataset.f) search(true, b.dataset.f === 'prev');
  });
  $q('.pq').addEventListener('input', () => search(false));
  $q('.pq').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(true, e.shiftKey); } if (e.key === 'Escape') { $q('.pq').value = ''; search(false); $q('.pq').blur(); } });
  $q('.pgn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const n = parseInt($q('.pgn').value, 10); if (n >= 1 && n <= doc.numPages) viewer.currentPageNumber = n; else $q('.pgn').value = viewer.currentPageNumber; $q('.pgn').blur(); } });
  $q('.pgn').addEventListener('blur', () => { $q('.pgn').value = viewer.currentPageNumber; });
  const onKey = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $q('.pq').focus(); $q('.pq').select(); }
    if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoom('in'); }
    if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); zoom('out'); }
    if ((e.metaKey || e.ctrlKey) && e.key === '0') { e.preventDefault(); zoom('fit'); }
  };
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => { if (fit) viewer.currentScaleValue = 'page-width'; });
  ro.observe(container);
  return { close() { ro.disconnect(); document.removeEventListener('keydown', onKey); doc.destroy(); }, viewer };
};
