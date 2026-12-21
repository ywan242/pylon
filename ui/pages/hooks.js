'use strict';
// An agent's hooks (docs/HOOKS.md), as a page in the panel beside its conversation: a row each,
// with its switch. A row opens to say where it comes from and when it came lately. The agent
// adds, changes and removes them; the user only turns them on and off.
const FOR = params.get('for') || '';
const H = { list: null, agent: '', open: params.get('open') || '' };
const ICON = {
  bolt: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M9 1.8L3.5 9h4l-1 5.2L12.5 7h-4z"/></svg>',
  clock: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.4"/></svg>',
  loop: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.8 6.5A5 5 0 0 0 3.6 5.2M3.2 9.5a5 5 0 0 0 9.2 1.3"/><path d="M3.4 2.6v2.8h2.8M12.6 13.4v-2.8H9.8"/></svg>',
};
const clockAt = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
// When it last came, or for a timer that hasn't yet, when it comes: Today, Tomorrow 8:00.
const day = (at) => { const d = new Date(at), n = new Date(), t = clockAt(at), k = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(n).setHours(0, 0, 0, 0)) / 86400000); return k === 0 ? t : k === 1 ? `Tomorrow ${t}` : k === -1 ? 'Yesterday' : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
const when = (h) => (h.kind === 'loop' && h.on ? `Round ${h.rounds} of ${h.max}` : !h.on ? 'Off' : h.last ? day(h.last) : h.next ? day(h.next) : 'Never yet');

async function load() {
  const d = await call('hooks-list', FOR).catch(() => null);
  H.list = d ? d.list : [];
  H.agent = d ? d.agent : '';
  draw();
}
function row(h) {
  const open = H.open === h.id;
  const from = h.src ? (h.src.watch && h.event !== 'signed_out' ? `${h.src.name}’s watch, ${h.src.watch.every}${h.src.watch.on ? '' : ' (off)'}` : h.src.name) : h.kind === 'time' ? 'Its time' : h.kind === 'loop' ? 'Your finishing a turn' : '';
  const more = open ? `<div class="hmore">${from ? `<div><span class="k">From</span><span>${esc(from)}</span></div>` : ''}${h.if ? `<div><span class="k">Only if</span><span>${esc(h.if)}</span></div>` : ''}<div><span class="k">Lately</span><span>${h.lately.length ? esc(h.lately.map((x) => clockAt(x.at)).join(', ')) : 'Not yet'}</span></div>${h.event ? `<div><span class="k">Event</span><span class="mono">${esc(h.event)}</span></div>` : ''}${h.src && h.src.kind !== 'app' && h.src.id ? `<div class="hacts"><button class="ui-button sm" data-hconn="${esc(h.src.id)}">Open ${esc(h.src.name)}</button></div>` : ''}</div>` : '';
  return `<div class="hrow${h.on ? '' : ' off'}${open ? ' open' : ''}"><button class="hmain" data-hrow="${esc(h.id)}" aria-expanded="${open}"><span class="hic">${ICON[h.kind === 'loop' ? 'loop' : h.kind === 'time' ? 'clock' : 'bolt']}</span><span class="hw"><b>${esc(h.name)}</b><small>Tell me: ${esc(h.tell)}</small></span><span class="hwhen">${esc(when(h))}</span></button><button class="ui-switch" role="switch" data-hookon="${esc(h.id)}" aria-checked="${h.on}" aria-label="${esc(h.name)}"></button>${more}</div>`;
}
function draw() {
  const l = H.list || [], name = H.agent || 'the agent';
  Frame.set({ title: 'Hooks', meta: l.length ? String(l.length) : '' });
  $('body').innerHTML = H.list === null ? '' : `${l.length ? `<div class="hrows">${l.map(row).join('')}</div>` : '<div class="hnone">No hooks yet.</div>'}<p class="hnote">Ask ${esc(name)} to add, change or remove one.</p>`;
}
document.addEventListener('click', (e) => {
  let b;
  if ((b = e.target.closest('[data-hookon]'))) { const on = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(on)); call('hook-set', { id: b.dataset.hookon, on }).catch(() => {}).then(load); return; }
  if ((b = e.target.closest('[data-hrow]'))) { H.open = H.open === b.dataset.hrow ? '' : b.dataset.hrow; draw(); return; }
  if ((b = e.target.closest('[data-hconn]'))) call('open-conn', b.dataset.hconn);
});
api.on('hooks', load);
load();
