'use strict';
// What an agent may use (src/access.js), as a page in the panel beside its conversation: connections, folders and
// other agents, each with its switch. Every click counts at once; a folder's from the agent's next turn.
const FOR = params.get('for') || '';
const A = { d: null, moved: false }; // moved: a folder changed while it works
const svg = (d, w = 16, s = 1.2) => `<svg width="${w}" height="${w}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${s}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MAC = svg('<rect x="3" y="3" width="10" height="7.5" rx="1"/><path d="M1.5 12.8h13"/>'), FOLDER = svg('<path d="M1.8 4.2h4.4l1.4 1.6h6.6v7.4H1.8z"/>'), DOWN = svg('<path d="M4.5 6.5L8 10l3.5-3.5"/>', 12, 1.4);
const mark = (n) => `<span class="ui-mark">${esc(((n.match(/[\p{L}\p{N}]/u) || ['?'])[0]).toUpperCase())}</span>`;

async function load() { A.d = await call('access-get', FOR).catch(() => null); if (A.d && !A.d.busy) A.moved = false; draw(); }
const row = (what, key, name, icon, x, more, title) => `<div class="ar${x.on ? '' : ' off'}"${title ? ` title="${esc(title)}"` : ''}>${icon}<span class="aw">${esc(name)}${more ? `<small>${esc(more)}</small>` : ''}</span>${x.can && x.on ? `<button class="ui-button quiet sm can" data-can="${esc(key)}" aria-haspopup="menu">${x.can === 'view' ? 'Can view' : 'Can edit'}${DOWN}</button>` : ''}<button class="ui-switch${x.on ? ' on' : ''}" role="switch" aria-checked="${x.on}" aria-label="${esc(name)}" data-what="${what}" data-key="${esc(key)}"></button></div>`;
const section = (title, add, rows, none, note) => `<section class="ui-section"><div class="ui-section-head"><h2>${title}</h2><span class="ui-spacer"></span><button class="ui-button quiet sm" data-add="${add}" aria-label="Add to ${title.toLowerCase()}">Add</button></div>${rows.length ? `<div class="ui-rows">${rows.join('')}</div>` : `<p class="anone">${none}</p>`}${note ? `<p class="anote">${esc(note)}</p>` : ''}</section>`;
function draw() {
  const d = A.d;
  if (!d) { $('body').innerHTML = '<p class="anone">This agent isn’t here any more.</p>'; return; }
  const twice = new Set(d.conns.map((c) => c.name).filter((n, i, l) => l.indexOf(n) !== i));
  const kind = { web: 'Website', api: 'API', ssh: 'Server' };
  $('body').innerHTML = section('Connections', 'conns', d.conns.map((c) => row('conns', c.id, c.name, chipOf(c, 18), { on: c.on }, twice.has(c.name) ? kind[c.kind] : '')), 'None')
    + section('Folders', 'folders', [row('mac', '', window.ui.server ? 'This server' : 'This Mac', `<span class="ai">${MAC}</span>`, d.mac)].concat(d.folders.map((f) => row('folder', f.path, f.name, `<span class="ai">${FOLDER}</span>`, f, f.gone ? 'Not there now' : f.tight ? 'All of it: too many files to leave some open' : '', f.where))), '', A.moved ? `Folders change once ${d.name} is done with what it’s doing.` : '')
    + section('Agents', 'agents', d.agents.map((x) => row('agents', x.id, x.name, mark(x.name), { on: x.on })), 'None');
}
const at = (b) => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
document.addEventListener('click', (e) => {
  let b;
  if ((b = e.target.closest('[data-what]'))) {
    const on = b.getAttribute('aria-checked') !== 'true', what = b.dataset.what, file = what === 'mac' || what === 'folder';
    if (file && A.d.busy) A.moved = true;
    call('access-set', { id: FOR, what, key: b.dataset.key, to: file ? { on } : on }).catch(() => {}).then(load);
  } else if ((b = e.target.closest('[data-can]'))) { if (A.d.busy) A.moved = true; call('access-menu', { id: FOR, menu: 'can', key: b.dataset.can, rect: at(b) }); }
  else if ((b = e.target.closest('[data-add]'))) call('access-menu', { id: FOR, menu: b.dataset.add, rect: at(b) });
});
api.on('access', (id) => { if (!id || id === FOR) load(); });
const later = settle(load, 150);
api.on('tasks', () => later());
load();
