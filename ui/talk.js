'use strict';
// Talking to Pylon, the window's side: a call begins and ends here (voice.js carries it). It's begun by the mark in a
// conversation's message box (to: that agent), or with ⌥Space and View › Talk to Pylon. The voice bar says how it goes.
(() => {
  let state = 'off', asking = false;
  const soon = (st, message) => api.invoke('voice-soon', { state: st, message });
  // Only when ChatGPT is there for it: else nothing begins, no microphone either, and the bar says what it needs. Pylon only
  // just open, and still looking: that's waited for first.
  async function begin(to) {
    if (asking) return;
    asking = true;
    try {
      const t = S && S.talk && S.talk.ready !== null ? S.talk : await api.invoke('talk-ready');
      if (t && t.ready === false) { soon('error', t.line); return; }
      state = 'starting'; soon(state);
      await Voice.start({ to });
    } catch (e) { state = 'error'; soon(state, e.message); } finally { asking = false; }
  }
  api.on('voice-toggle', (o) => {
    const off = state === 'off' || state === 'error';
    if (off && !(o && o.stop)) begin((o && o.to) || ''); else if (!off && !(o && o.to)) Voice.stop();
  });
  document.addEventListener('pylon-voice', (ev) => { if (ev.detail && ev.detail.type === 'state') state = ev.detail.state; });
})();
