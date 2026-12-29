'use strict';
// Does a page have words in it that would be gone with it: a letter half written, a form half filled in? Any at all count,
// also those the page came with (a page's scripts write what's typed where its own go, so they can't be told apart).
const HAS_WORDS = `(() => {
  const OTHER = /^(hidden|submit|button|reset|image|checkbox|radio|range|color)$/;
  const has = (root) => [...root.querySelectorAll('*')].some((e) => {
    if (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !OTHER.test(e.type))) return !!String(e.value).trim();
    if (e.isContentEditable) return !!String(e.innerText || '').trim();
    if (e.shadowRoot && has(e.shadowRoot)) return true;
    if (e.tagName !== 'IFRAME') return false;
    const r = e.getBoundingClientRect();
    if (r.width < 50 || r.height < 20) return false;
    try { const d = e.contentDocument; return !d || d.designMode === 'on' || has(d); } catch (x) { return true; }
  });
  return !!document.body && has(document);
})()`;
// (One that can't be asked may have some.)
const hasWords = (tab) => (tab.wc.isDestroyed() ? Promise.resolve(false)
  : Promise.race([tab.evalIsolated(HAS_WORDS, 'pylon-words').then((x) => x !== false, () => true), new Promise((r) => setTimeout(() => r(true), 4000))]));
module.exports = { hasWords };
