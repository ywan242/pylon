'use strict';
// The side panel hidden: Pylon's full-height pages (a task, Set up, Settings…) are under the
// window's buttons, so their header makes room (page.css), and the button to show the panel sits
// beside them.
(() => {
  const api = window.browser;
  if (new URLSearchParams(location.search).get('float')) return;
  let b = null, was = null;
  function set(on) {
    // Its header makes room as the page slides; not on the page's first look.
    if (was !== null && was !== on) document.body.classList.add('sidemove');
    was = on;
    document.body.classList.toggle('sidehid', on);
    if (on && !b) {
      b = document.createElement('button');
      b.className = 'pyl-side-show'; b.title = 'Show the side panel (⌘\\)'; b.setAttribute('aria-label', 'Show the side panel');
      b.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2"/><path d="M6 2.8v10.4"/></svg>';
      b.onclick = () => api.invoke('side-hidden', { hidden: false });
      document.body.appendChild(b);
    }
    if (b) b.hidden = !on;
  }
  // Only while it has no tab row above it (a connection's page gets one when its site is open too).
  const check = () => api.invoke('prefs').then((p) => set(!!(p && p.panelHidden && p.bare !== false)));
  check();
  api.on('pyl', check);
})();
