'use strict';
// A PDF's pages as pictures, in a window nobody sees (src/phone-view.js): for a phone.
let doc = null;
window.openPdf = async (url) => {
  const lib = await import('/pdfjs/build/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs';
  doc = await lib.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/' }).promise;
  return doc.numPages;
};
window.pagePic = async (n, wide, dots) => {
  const p = await doc.getPage(n), one = p.getViewport({ scale: 1 });
  const viewport = p.getViewport({ scale: Math.min(wide / one.width, Math.sqrt(dots / (one.width * one.height))) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
  // ('print' draws without waiting for the screen: a window nobody sees has none.)
  await p.render({ canvas, viewport, intent: 'print' }).promise;
  p.cleanup();
  return canvas.toDataURL('image/jpeg', 0.85);
};
