'use strict';
// Home: what needs you, every connection in one table (its status, what its memo knows, what
// agents must ask about), and the apps you can add.
let S = null, X = null;
const H = { filter: 'all' };

const STATE_WORD = (c) => c.stateNote || (c.state === 'ok' ? 'Ready' : c.state === 'needs' ? 'Needs you' : c.kind === 'ssh' ? 'No session' : 'Not checked yet');
function memoWord(r) {
  if (!r) return '';
  if (r.fns) return `${r.fns} function${r.fns === 1 ? '' : 's'}`;
  const bits = [r.places && `${r.places} place${r.places === 1 ? '' : 's'}`, r.facts && 'notes'].filter(Boolean);
  return bits.length ? bits.join(' · ') : '';
}
const asksWord = (r) => (!r ? '' : !r.asks.length ? 'Nothing' : r.asks.length === 1 ? r.asks[0][0].toUpperCase() + r.asks[0].slice(1) : r.asks.map((a, i) => (i ? a : a[0].toUpperCase() + a.slice(1))).join(', '));
const short = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'; };

function render() {
  if (!S) return;
  const conns = S.conns;
  const row = (id) => (X ? X.rows.find((r) => r.id === id) : null);
  // Home is the shown workspace's: once there are two, it says which, and where its folder is.
  const ws = S.ws && S.ws.list.length > 1 ? S.ws.list.find((w) => w.id === S.ws.cur) : null;
  let h = `<header class="hhead"><h1>${ws ? esc(ws.name) : 'Home'}</h1>${ws ? `<button class="wsfolder" data-act="ws-folder" title="Show in Finder">${esc(ws.folder)}</button>` : ''}<span class="grow"></span>
    <button class="btn small" data-act="add"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v8M2 6h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>Add connection</button>
    <button class="btn small primary" data-act="task">New task<span class="kbd">⌘N</span></button></header>`;
  h += '<div class="hbody">';

  // What needs you shows in the table's Status column, not as a banner.
  const needs = conns.filter((c) => c.state === 'needs');

  // Getting started, only while something is missing. The built-in apps are always there, so
  // they don't count as a connection the user added.
  const noCli = X && X.cli && !X.cli.onPath;
  const added = conns.some((c) => c.kind !== 'app');
  if (!added || noCli) {
    const gs = (done, text, act, label) => `<div class="gs-row${done ? ' done' : ''}">
      <span class="gs-mark" aria-label="${done ? 'Done' : 'To do'}">${done ? '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5.2l2 2 4-4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</span>
      <span class="grow">${text}</span>${done ? '' : `<button class="btn small" data-act="${act}">${label}</button>`}</div>`;
    h += `<section class="gs" aria-label="Getting started">
      ${gs(added, 'Add the websites, APIs and servers agents may use', 'add', 'Add a connection')}
      ${gs(!noCli, 'Put <span class="mono">pyl</span> on your PATH, so agents in your terminal can use it', 'cli', 'Set it up')}
    </section>`;
  }

  if (conns.length) {
    const kinds = [['all', 'All'], ['app', 'Apps'], ['web', 'Web'], ['api', 'API'], ['ssh', 'SSH']].filter(([k]) => k === 'all' || conns.some((c) => c.kind === k));
    const shown = conns.filter((c) => H.filter === 'all' || c.kind === H.filter);
    h += `<section aria-labelledby="h-conn"><div class="shead"><h2 id="h-conn">Connections &amp; apps</h2><span class="faint">${conns.length}${needs.length ? ` · ${needs.length} need${needs.length === 1 ? 's' : ''} you` : ''}</span><span class="grow"></span>
      <div class="segbar" role="group" aria-label="Show">${kinds.map(([k, l]) => `<button class="${H.filter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</div></div>
      <div class="tbl"><table><thead><tr><th>Name</th><th class="w-kind">Kind</th><th class="w-st">Status</th><th class="w-memo">Memo</th><th class="w-ask">Agents ask about</th><th class="w-last">Used</th></tr></thead><tbody>
      ${shown.map((c) => {
        const r = row(c.id);
        const st = c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'needs' : 'off';
        return `<tr data-conn="${esc(c.id)}" class="${st === 'off' && c.kind === 'ssh' ? 'dimrow' : ''}">
          <td><div class="nmcell">${chipOf(c)}<span class="nm">${esc(c.name)}</span>${c.working ? '<span class="wk" title="A task is working with it"></span>' : ''}<span class="where">${esc(r ? r.where.replace(/^https?:\/\//, '').replace(/\/$/, '') : '')}</span></div></td>
          <td class="mono k">${esc(c.kind)}</td>
          <td><span class="stt ${st}"><span class="dot ${st}"></span>${esc(STATE_WORD(c))}</span></td>
          <td class="dim">${esc(memoWord(r)) || '<span class="faint">Empty</span>'}</td>
          <td class="dim">${esc(asksWord(r))}</td>
          <td class="faint">${r && r.lastAt ? esc(short(r.lastAt)) : '—'}</td></tr>`;
      }).join('')}</tbody></table></div></section>`;
  }

  // Pylon's own apps not added yet.
  if (X && X.apps && X.apps.length) {
    h += `<section aria-labelledby="h-apps"><div class="shead"><h2 id="h-apps">Add an app</h2></div>
      <div class="apps">${X.apps.map((a) => `<div class="appcard"><span class="chip fav" style="width:24px;height:24px;border-radius:6px"><img src="${esc(a.icon)}" alt=""></span><b class="grow">${esc(a.name)}</b><button class="btn small" data-app="${esc(a.id)}">Add</button></div>`).join('')}</div></section>`;
  }
  h += '</div>';
  $('main').innerHTML = h;
}
document.addEventListener('click', (e) => {
  const ap = e.target.closest('[data-app]');
  if (ap) { call('app-add', ap.dataset.app); return; }
  const f = e.target.closest('[data-filter]');
  if (f) { H.filter = f.dataset.filter; render(); return; }
  const c = e.target.closest('[data-conn]');
  if (c) { call('open-conn', c.dataset.conn); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'add') call('add-conn', {});
  if (act === 'cli') call('settings', 'cli');
  if (act === 'task') call('task-new', '');
  if (act === 'ws-folder') call('ws-reveal', S.ws.cur);
});
let soon = null, lastX = 0;
// The table's extra facts, again after changes: at most every few seconds while agents work.
const refresh = () => { clearTimeout(soon); soon = setTimeout(async () => { lastX = Date.now(); X = await call('home-extra'); render(); }, Math.max(300, 4000 - (Date.now() - lastX))); };
api.on('pyl', (st) => { S = st; render(); refresh(); });
api.on('memo', refresh);
api.on('tasks', refresh);
(async () => { S = await call('home'); render(); X = await call('home-extra'); render(); })();
