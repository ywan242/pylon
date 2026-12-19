'use strict';
// A build window's header (browser://build/?id=…): its tabs (Design, App, Files), where the draft
// stands against the live app, and Publish / Update. Under it Pylon shows the tab's page (the
// design in Designs, or the draft running); for Files, for Update, and while there's nothing to show
// yet, this page fills the space.
const ID = params.get('id');
let B = null, back = 'app';
const last = { h: null, b: null };
const TABS = [['design', 'Design'], ['app', 'App'], ['files', 'Files']];
function where(b) {
  if (!b.cmd) return 'Not built yet';
  if (!b.live) return 'Draft · not published';
  return b.state === 'changed' ? `Draft · changes since v${b.live}` : `v${b.live} is live`;
}
function head(b) {
  const busy = b.status === 'building';
  const tabs = '<div class="ui-tabs" role="tablist">' + TABS.map(([k, l]) => `<button role="tab" aria-selected="${b.tab === k}" class="${b.tab === k ? 'on' : ''}" data-tab="${k}">${l}${k === 'files' && b.files.length ? `<span class="n">${b.files.length}</span>` : ''}</button>`).join('') + '</div>';
  const c = b.tab === 'app' && b.comment;
  let btn = c ? `<button class="ui-button sm cbtn" data-act="comment" aria-pressed="${c.on}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z"/></svg>${esc(c.label)}${c.key ? ` <span class="ui-kbd">${esc(c.key)}</span>` : ''}</button>` : '';
  if (b.cmd && b.state !== 'empty' && b.tab !== 'publish') {
    const label = !b.live ? 'Publish' : `Update to v${b.live + 1}`;
    const dis = busy || (b.live && b.state === 'same');
    btn += `<button class="ui-button primary sm" data-act="pub"${dis ? ' disabled' : ''}${busy ? ' title="Wait until the agent is done"' : ''}>${label}</button>`;
  }
  return `${tabs}<span class="grow"></span><span class="where">${esc(where(b))}</span>${b.live ? '<button class="ui-button quiet sm" data-act="live">Open live</button>' : ''}${btn}`;
}
const ICONS = {
  files: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5a1 1 0 011-1h3l1.5 1.5h4.5a1 1 0 011 1v6a1 1 0 01-1 1h-9a1 1 0 01-1-1z"/></svg>',
  design: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="0.5"/><path d="M4.5 1.5v2M11.5 1.5v2M4.5 12.5v2M11.5 12.5v2M1.5 4.5h2M12.5 4.5h2M1.5 11.5h2M12.5 11.5h2"/></svg>',
  app: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 2 13.5 5v6L8 14 2.5 11V5zM2.5 5 8 8l5.5-3M8 8v6"/></svg>',
};
function empty(icon, t, s) { return `<div class="ui-empty">${ICONS[icon]}<h2>${esc(t)}</h2><p>${esc(s)}</p></div>`; }
const versions = (b) => (b.versions.length ? `<div class="vers"><h2>Versions</h2>${b.versions.slice().reverse().map((v) => `<div><b>v${v.v}</b><span class="faint">${esc(ago(v.at))}</span><span>${esc(v.notes || '')}</span></div>`).join('')}</div>` : '');
function body(b) {
  if (b.tab === 'publish') {
    const first = !b.live;
    return `<div class="files"><div class="pubsheet">
      <h1>${first ? 'Publish ' + esc(b.name) : 'Update ' + esc(b.name) + ' to v' + (b.live + 1)}</h1>
      <p>${first ? 'It shows under Apps for everyone in this workspace.' : 'The live app gets the draft’s files. Its data stays.'}</p>
      ${b.problems.length ? `<div class="probs">Fix these first:\n- ${b.problems.map(esc).join('\n- ')}</div>` : ''}
      <textarea class="ui-field" id="notes" placeholder="What’s new (optional)"></textarea>
      <div class="row"><button class="ui-button quiet" data-act="cancel">Cancel</button><button class="ui-button primary" data-act="go"${b.problems.length ? ' disabled' : ''}>${first ? 'Publish' : 'Update'}</button></div>
      ${versions(b)}
    </div></div>`;
  }
  if (b.tab === 'files') {
    if (!b.cmd) return empty('files', 'No files yet', 'The agent makes them once it starts building.');
    return `<div class="files">
      <div class="bar"><span class="grow mono dim">${esc(b.dir)}</span><button class="ui-button sm" data-act="folder">Open folder</button></div>
      ${b.problems.length ? `<div class="probs">${b.problems.map(esc).join('\n')}</div>` : ''}
      <div class="ui-rows">${b.files.map((f) => `<div class="fr"><span>${esc(f)}</span><button class="ui-button quiet sm" data-file="${esc(f)}">Show in Finder</button></div>`).join('')}</div>
      ${versions(b)}
    </div>`;
  }
  // Design or App with nothing to show yet (otherwise Pylon shows it under this header).
  if (b.tab === 'design' && !b.design) return empty('design', 'No design yet', 'The agent draws one in Designs after it asks a few questions. It shows here.');
  if (b.tab === 'app' && !b.cmd) return empty('app', 'No app yet', 'The agent builds it after the design. Then you can try it here, and comment on any part.');
  return '';
}
let gone = false;
async function load() {
  if (gone) return;
  // A build that's gone (removed, or its workspace left): stop asking, on every change too.
  try { B = await api.invoke('build-get', { id: ID }); } catch (e) { if (/No such app/.test(e.message)) { gone = true; clearInterval(poll); } return; }
  if (B.tab !== 'publish') back = B.tab;
  const keep = $('notes') ? $('notes').value : null;
  // Redraw only what changed, so the page doesn't rise in again on every refresh.
  const h = head(B), bd = body(B);
  if (h !== last.h) $('hb').innerHTML = last.h = h;
  if (bd !== last.b) $('body').innerHTML = last.b = bd;
  if (keep !== null && $('notes')) $('notes').value = keep;
  document.title = `${B.name} · App Builder`;
}
let timer = null;
const later = () => { if (gone) return; clearTimeout(timer); timer = setTimeout(load, 150); };
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-tab]');
  if (t) { await call('build-tab', { id: ID, tab: t.dataset.tab }); return; }
  const f = e.target.closest('[data-file]');
  if (f) { call('build-file', { id: ID, file: f.dataset.file }); return; }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const act = a.dataset.act;
  if (act === 'pub') { await call('build-tab', { id: ID, tab: 'publish' }); setTimeout(() => $('notes') && $('notes').focus(), 200); }
  else if (act === 'cancel') call('build-tab', { id: ID, tab: back });
  else if (act === 'go') {
    a.disabled = true;
    try { const r = await call('build-publish', { id: ID, notes: $('notes').value }); toast(r.v === 1 ? 'Published v1.' : `Updated to v${r.v}.`); await call('build-tab', { id: ID, tab: 'app' }); }
    catch (err) { a.disabled = false; }
  } else if (act === 'folder') call('build-folder', { id: ID });
  else if (act === 'comment') call('build-comment', { id: ID });
  else if (act === 'live') call('build-live', { id: ID });
});
api.on('builds', later);
api.on('tasks', later);
const poll = setInterval(load, 5000);
load();
