'use strict';
// Home: your apps as a launcher, new apps to get, and your connections in a table (status, when
// last used). With ?view=apps it's All apps: search, yours (on the sidebar or not), more to get.
let S = null, X = null;

const STATE_WORD = (c) => c.stateNote || (c.state === 'ok' ? 'Ready' : c.state === 'needs' ? 'Needs you' : c.kind === 'ssh' ? 'No session' : 'Not checked yet');
const short = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'; };

const VIEW = new URLSearchParams(location.search).get('view') === 'apps' ? 'apps' : 'home';
const H = { filter: 'all', connsAll: false, tab: 'yours', cat: '', q: '' };
const CONN_ROWS = 8, LAUNCH = 16;
const apps = () => (S.conns || []).filter((c) => c.kind === 'app');
// Pinned apps first (as the sidebar has them), then the rest.
const appsOrdered = () => { const off = new Set((S.prefs || {}).unpinned || []); const a = apps(); return a.filter((x) => !off.has(x.id)).concat(a.filter((x) => off.has(x.id))); };
const catOf = (a) => (a.userApp ? (a.shared ? 'Shared with you' : 'Made by you') : 'Pylon’s');
const head = (title, extra) => {
  const ws = S.ws && S.ws.list.length > 1 ? S.ws.list.find((w) => w.id === S.ws.cur) : null;
  return `<header class="hhead"><h1>${esc(title || (ws ? ws.name : 'Home'))}</h1>${!title && ws ? `<button class="wsfolder" data-act="ws-folder" title="Show in Finder">${esc(ws.folder)}</button>` : ''}<span class="grow"></span>${extra}</header>`;
};
const newTask = '<button class="btn small primary" data-act="task">New task<span class="kbd">⌘N</span></button>';
const PLUS = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v8M2 6h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const PIN = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5h4l-.6 4 2.1 2.1v1.2h-7V8.6L6.6 6.5zM8 9.8v3.7"/></svg>';
const waitNote = (a) => (a.state === 'needs' ? a.stateNote || 'Needs you' : '');
function card(a, action) {
  const note = waitNote(a);
  return `<div class="appc" ${a.kind === 'app' ? `data-conn="${esc(a.id)}"` : ''}>${chipOf(a, 40)}<div class="appcol"><b>${esc(a.name)}</b>${a.about ? `<span class="ab">${esc(a.about)}</span>` : ''}${note ? `<span class="wait">${esc(note)}</span>` : ''}</div>${action}</div>`;
}

function render() {
  if (!S) return;
  if (VIEW === 'apps') return renderApps();
  let h = head('', newTask) + '<div class="hbody">';

  // Your apps: a launcher. An app that needs you has a dot and says why.
  const mine = appsOrdered();
  if (mine.length) {
    h += `<section aria-labelledby="h-apps"><div class="shead"><h2 id="h-apps">Your apps</h2><span class="faint">${mine.length}</span><span class="grow"></span><button class="link" data-act="allapps">All apps</button></div>
      <div class="launch">${mine.slice(0, LAUNCH).map((a) => { const note = waitNote(a); return `<button class="lapp" data-conn="${esc(a.id)}" title="${esc(a.about || a.name)}"><span class="lic">${chipOf(a, 48)}${note ? '<span class="ldot" aria-label="Needs you"></span>' : ''}</span><span class="lnm">${esc(a.name.replace(/ · .*$/, ''))}</span>${!note && / · /.test(a.name) ? `<span class="lfrom">${esc(a.name.split(' · ').pop())}</span>` : ''}${note ? `<span class="lnote">${esc(note)}</span>` : ''}</button>`; }).join('')}</div></section>`;
  }
  // New apps: Pylon's apps not added yet.
  if (X && X.apps && X.apps.length) {
    h += `<section aria-labelledby="h-new"><div class="shead"><h2 id="h-new">New apps</h2><span class="grow"></span>${X.apps.length > 3 ? '<button class="link" data-act="allapps">See all</button>' : ''}</div>
      <div class="agrid">${X.apps.slice(0, 3).map((a) => card(a, `<button class="btn small" data-app="${esc(a.id)}">Get</button>`)).join('')}</div></section>`;
  }

  const conns = S.conns.filter((c) => c.kind !== 'app');
  const needs = conns.filter((c) => c.state === 'needs');
  const row = (id) => (X ? X.rows.find((r) => r.id === id) : null);
  const kinds = [['all', 'All'], ['web', 'Web'], ['api', 'API'], ['ssh', 'SSH']].filter(([k]) => k === 'all' || conns.some((c) => c.kind === k));
  if (!kinds.some(([k]) => k === H.filter)) H.filter = 'all';
  const shown = conns.filter((c) => H.filter === 'all' || c.kind === H.filter);
  const cut = H.connsAll ? shown : shown.slice(0, CONN_ROWS);
  h += `<section aria-labelledby="h-conn"><div class="shead"><h2 id="h-conn">Connections</h2><span class="faint">${conns.length}${needs.length ? ` · ${needs.length} need${needs.length === 1 ? 's' : ''} you` : ''}</span><span class="grow"></span>
    ${kinds.length > 2 ? `<div class="segbar" role="group" aria-label="Show">${kinds.map(([k, l]) => `<button class="${H.filter === k ? 'on' : ''}" aria-pressed="${H.filter === k}" data-filter="${k}">${l}</button>`).join('')}</div>` : ''}
    <button class="btn small" data-act="add">${PLUS}Add</button></div>`;
  h += conns.length ? `<div class="tbl"><table><thead><tr><th>Name</th><th class="w-kind">Kind</th><th class="w-st">Status</th><th class="w-last">Used</th></tr></thead><tbody>
      ${cut.map((c) => {
        const r = row(c.id);
        const st = c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'needs' : 'off';
        return `<tr data-conn="${esc(c.id)}" class="${st === 'off' && c.kind === 'ssh' ? 'dimrow' : ''}">
          <td><div class="nmcell">${chipOf(c)}<span class="nm">${esc(c.name)}</span>${c.working ? '<span class="wk" title="In use by a task"></span>' : ''}<span class="where">${esc(r ? r.where.replace(/^https?:\/\//, '').replace(/\/$/, '') : '')}</span></div></td>
          <td class="mono k">${esc(c.kind)}</td>
          <td><span class="stt ${st}"><span class="dot ${st}"></span>${esc(STATE_WORD(c))}</span></td>
          <td class="faint">${r && r.lastAt ? esc(short(r.lastAt)) : '—'}</td></tr>`;
      }).join('')}</tbody></table></div>${shown.length > CONN_ROWS ? `<button class="link showall" data-act="conns-all">${H.connsAll ? 'Show fewer' : `Show all ${shown.length}`}</button>` : ''}`
    : '<p class="faint">No connections yet.</p>';
  h += '</section></div>';
  $('main').innerHTML = h;
}

// All apps: yours (pin each to the sidebar or not) and, when there are any, more to get.
function renderApps() {
  const more = (X && X.apps) || [];
  if (!more.length) H.tab = 'yours';
  const list = H.tab === 'more' ? more : appsOrdered();
  const cats = [...new Set(list.map((a) => (H.tab === 'more' ? a.cat : catOf(a))).filter(Boolean))];
  if (H.cat && !cats.includes(H.cat)) H.cat = '';
  const q = H.q.trim().toLowerCase();
  const shown = list.filter((a) => (!H.cat || (H.tab === 'more' ? a.cat : catOf(a)) === H.cat) && (!q || (a.name + ' ' + (a.about || '')).toLowerCase().includes(q)));
  const off = new Set((S.prefs || {}).unpinned || []);
  const builder = apps().find((a) => /builder/i.test(a.name) && !a.userApp);
  let h = head('Apps', `<label class="asearch"><span class="sr">Search apps</span><input id="aq" type="search" placeholder="Search apps" value="${esc(H.q)}" autocomplete="off" spellcheck="false"></label>${builder ? `<button class="btn small" data-conn="${esc(builder.id)}">${PLUS}Build one</button>` : ''}`) + '<div class="hbody">';
  if (more.length || cats.length > 1) {
    h += '<div class="abar">';
    if (more.length) h += `<div class="segbar" role="tablist">${[['yours', 'Yours', apps().length], ['more', 'Get more', more.length]].map(([k, l, n]) => `<button role="tab" aria-selected="${H.tab === k}" class="${H.tab === k ? 'on' : ''}" data-tab="${k}">${l} <span class="faint">${n}</span></button>`).join('')}</div>`;
    if (cats.length > 1) h += `<div class="cats">${[''].concat(cats).map((c) => `<button class="catb ${H.cat === c ? 'on' : ''}" aria-pressed="${H.cat === c}" data-cat="${esc(c)}">${esc(c || 'All')}</button>`).join('')}</div>`;
    h += '</div>';
  }
  h += shown.length ? `<div class="agrid">${shown.map((a) => (H.tab === 'more'
    ? card(a, `<button class="btn small" data-app="${esc(a.id)}">Get</button>`)
    : card(a, `<button class="pinb ${off.has(a.id) ? '' : 'on'}" data-pin="${esc(a.id)}" aria-pressed="${!off.has(a.id)}" title="${off.has(a.id) ? 'Add to sidebar' : 'Remove from sidebar'}" aria-label="${off.has(a.id) ? 'Add to sidebar' : 'Remove from sidebar'}">${PIN}</button>`))).join('')}</div>`
    : `<p class="faint">${q ? 'No app matches.' : 'Nothing here yet.'}</p>`;
  h += '</div>';
  const had = document.activeElement && document.activeElement.id === 'aq';
  $('main').innerHTML = h;
  if (had) { const i = $('aq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
document.addEventListener('input', (e) => { if (e.target.id === 'aq') { H.q = e.target.value; renderApps(); } });
document.addEventListener('click', (e) => {
  const ap = e.target.closest('[data-app]');
  if (ap) { call('app-add', ap.dataset.app); return; }
  const pin = e.target.closest('[data-pin]');
  if (pin) { call('app-pin', { id: pin.dataset.pin, on: pin.getAttribute('aria-pressed') !== 'true' }); return; }
  const tb = e.target.closest('[data-tab]');
  if (tb) { H.tab = tb.dataset.tab; H.cat = ''; render(); return; }
  const ct = e.target.closest('[data-cat]');
  if (ct) { H.cat = ct.dataset.cat; render(); return; }
  const f = e.target.closest('[data-filter]');
  if (f) { H.filter = f.dataset.filter; render(); return; }
  const c = e.target.closest('[data-conn]');
  if (c) { call('open-conn', c.dataset.conn); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'add') call('add-conn', {});
  if (act === 'task') call('task-new', '');
  if (act === 'ws-folder') call('ws-reveal', S.ws.cur);
  if (act === 'allapps') call('show-src', 'allapps');
  if (act === 'conns-all') { H.connsAll = !H.connsAll; render(); }
});
let soon = null, lastX = 0;
// The table's extra facts, again after changes: at most every few seconds while agents work.
const refresh = () => { clearTimeout(soon); soon = setTimeout(async () => { lastX = Date.now(); X = await call('home-extra'); render(); }, Math.max(300, 4000 - (Date.now() - lastX))); };
api.on('pyl', (st) => { S = st; render(); refresh(); });
api.on('memo', refresh);
api.on('tasks', refresh);
(async () => { S = await call('home'); render(); X = await call('home-extra'); render(); })();
