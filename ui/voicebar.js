'use strict';
// The voice bar (src/window-main.js places it over the page): how loud, the last thing said (by the user
// or by Pylon), the task it went to, and stop. When voice turns off on its own, a line says so.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const B = { state: 'off', line: '', who: '', task: null, open: false, fade: null, to: null, call: null };
const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function size() {
  const bar = $('bar');
  if (bar.hidden) { api.invoke('vbar-size', { w: 0, h: 0 }); return; }
  const r = document.body.getBoundingClientRect();
  api.invoke('vbar-size', { w: Math.ceil(r.width), h: Math.ceil(r.height) });
}
function render() {
  const on = B.state === 'starting' || B.state === 'live' || !!B.fade;
  $('bar').hidden = !on;
  if (on) {
    const quiet = !!B.fade || B.state === 'starting';
    $('bar').classList.toggle('quiet', quiet);
    $('lv').hidden = quiet;
    $('stop').hidden = quiet;
    $('to').hidden = quiet || !B.to;
    if (B.to) $('to').textContent = B.to.name;
    // What the others do, another agent's question to take, and a card to open: src/voice-call.js says.
    const C = B.call || {}, need = [C.card, C.ask].find((id) => id && id !== B.front) || '';
    $('sub').hidden = quiet || !C.sub; $('sub').textContent = C.sub || '';
    $('take').hidden = quiet || !C.offer;
    $('line').innerHTML = B.fade ? esc(B.fade) : B.state === 'starting' ? 'Connecting…'
      : B.back ? esc(B.back) : B.line ? (B.who === 'user' ? `<em>You:</em> ${esc(B.line)}` : esc(B.line)) : `<em>${C.sub === 'Waiting for its team' ? '' : 'Say what you need.'}</em>`;
    $('line').hidden = !$('line').textContent;
    const other = B.task && !(B.to && B.task.id === B.to.id) && !C.offer && !need;
    $('chip').hidden = quiet || !other;
    if (B.task) $('chip').textContent = (B.who === 'user' ? '→ ' : '') + B.task.name;
    B.opens = need || (B.open && B.task && B.task.id) || '';
    $('open').hidden = quiet || !B.opens || !!C.offer;
  }
  size();
}
function fade(text, ms) {
  B.fade = text; render();
  clearTimeout(fade.t); fade.t = setTimeout(() => { B.fade = null; render(); }, ms);
}

api.on('voice', (e) => {
  if (!e) return;
  if (e.type === 'state') {
    const was = B.state;
    if (e.state === 'off' || e.state === 'error') B.to = null;
    B.state = e.state;
    if (e.state === 'starting') Object.assign(B, { call: null, back: '', line: '', who: '', task: null, open: false, fade: null });
    if (e.state === 'off' && was === 'live' && e.reason === 'idle') fade('Voice is off. ⌥Space to talk again.', 5000);
    else if (e.state === 'error') fade(e.message || 'Voice didn’t start.', 6000);
    else render();
    return;
  }
  // (Their words come written down late: not over what Pylon said to them since.)
  if (e.type === 'said' && e.role === 'user' && Date.now() - (B.tellAt || 0) < 5000) return;
  if (e.type === 'said' && e.text) { B.line = e.text; B.who = e.role === 'user' ? 'user' : 'it'; if (B.who === 'user') { B.task = null; B.open = false; } }
  else if (e.type === 'tool' && e.task) { B.task = e.task; B.open = false; }
  else if (e.type === 'about' && e.task) { B.task = e.task; B.open = !!e.open; }
  else if (e.type === 'to') { B.to = e.task; B.task = null; B.open = false; B.line = ''; }
  else if (e.type === 'front') B.front = e.id;
  else if (e.type === 'picked') B.back = e.picked ? e.words : '';
  else if (e.type === 'call') { B.call = e; B.to = e.to; }
  else if (e.type === 'tell' && e.text) { B.tellAt = Date.now(); if (B.back && B.back !== e.text) B.back = ''; B.line = e.text; B.who = 'it'; }
  else return;
  render();
});
// Louder, taller bars: the user's in green, Pylon's in blue.
const H = [0.55, 1, 0.7, 0.9, 0.5];
api.on('voice-level', (l) => {
  if (!l || $('bar').hidden) return;
  const it = l.it > l.me, v = Math.max(l.me || 0, l.it || 0);
  const lv = $('lv');
  lv.classList.toggle('it', it);
  lv.classList.toggle('idle', v < 0.03);
  [...lv.children].forEach((b, i) => { b.style.height = Math.round(4 + 12 * Math.min(1, v * 1.6) * H[i]) + 'px'; });
});
document.addEventListener('click', (ev) => {
  const q = (s) => ev.target.closest(s);
  if (q('#stop')) api.invoke('voice-stop');
  else if (q('#take')) api.invoke('voice-take');
  else if (q('#open')) { if (B.opens) api.invoke('open-task', B.opens); }
  else if (q('#chip')) { if (B.task && B.task.id) api.invoke('open-task', B.task.id); }
});
render();
