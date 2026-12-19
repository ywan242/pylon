'use strict';
// browser://away/?state=…: opening, lost, far, gone (another Mac's Pylon, shown here), taken (in use
// on another Mac; here=1: this Pylon is the one used), web (a website, which stays on its Mac).
const q = new URLSearchParams(location.search), state = q.get('state');
const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const name = esc(q.get('name')), by = esc(q.get('by')), what = esc(q.get('what'));
const MAC = '<svg class="mac" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="2.8" width="11.6" height="7.8" rx="1.3"/><path d="M6 13.4h4M8 10.6v2.8"/></svg>';
const last = () => {
  const t = Number(q.get('last'));
  if (!t) return '';
  const d = new Date(t), today = d.toDateString() === new Date().toDateString();
  return `Last reached ${today ? 'today' : d.toLocaleDateString([], { day: 'numeric', month: 'long' })} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
};
const page = (title, text, buttons, foot) => `<div class="away"><div>${MAC}<h2>${title}</h2><p>${text}</p><div class="b">${buttons.map(([act, label], i) => `<button class="ui-button${i || state === 'web' ? '' : ' primary'}" data-act="${act}">${label}</button>`).join('')}</div>${foot ? `<div class="f">${foot}</div>` : ''}</div></div>`;
const HTML = {
  opening: () => `<div class="note" role="status"><span class="ui-spinner sm"></span>Opening ${name}…</div>`,
  lost: () => '<div class="note" role="status"><span class="ui-spinner sm"></span>Connection lost. Trying again…</div>',
  far: () => page(`${name} can’t be reached`, 'It may be asleep, off or offline. Pylon keeps trying and opens it as soon as it answers.', [['away-local', 'Use this Mac’s Pylon'], ['away-try', 'Try now']], last()),
  gone: () => page(`${name} can’t be reached`, 'It may be asleep, off or offline, or this Mac was disconnected there. Pylon keeps trying.', [['away-local', 'Use this Mac’s Pylon'], ['away-try', 'Try now']], last()),
  taken: () => (q.get('here') ? page(`In use on ${by}`, `Agents go on working. Use it here and it stops showing on ${by}.`, [['away-here', 'Use it here']])
    : page(`In use on ${by}`, `Agents go on working. Use it here and it stops showing on ${by}.`, [['away-here', 'Use it here'], ['away-local', 'Use this Mac’s Pylon']])),
  web: () => page(`Websites open on ${by}`, `Agents can still use ${what || 'it'}, and you can ask one to. To see the page itself, go to ${by}.`, [['away-back', 'Back']]),
};
document.body.className = state;
document.getElementById('page').innerHTML = (HTML[state] || HTML.opening)();
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) { b.disabled = b.dataset.act !== 'away-try'; window.browser.invoke(b.dataset.act); } });
const first = document.querySelector('.ui-button.primary');
if (first) first.focus({ focusVisible: false });
