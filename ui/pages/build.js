'use strict';
// A build window's header (browser://build/?id=…): its tabs (Design, App, Files), where the draft
// stands against the live app, and Publish / Update. Under it Pylon shows the tab's page (the
// design in Designs, or the draft running); for Files, for Update, and while there's nothing to show
// yet, this page fills the space.
const ID = params.get('id');
let B = null, back = 'app';
const TABS = [['design', 'Design'], ['app', 'App'], ['files', 'Files']];
function where(b) {
  if (!b.cmd) return 'Not built yet';
  if (!b.live) return 'Draft · not published';
  return b.state === 'changed' ? `Draft · changes since v${b.live}` : `v${b.live} is live`;
}
function head(b) {
  const busy = b.status === 'building';
  const tabs = TABS.map(([k, l]) => `<button class="tab${b.tab === k ? ' on' : ''}" data-tab="${k}">${l}${k === 'files' && b.files.length ? ` <span class="n">${b.files.length}</span>` : ''}</button>`).join('');
  let btn = '';
  if (b.cmd && b.state !== 'empty' && b.tab !== 'publish') {
    const label = !b.live ? 'Publish' : `Update to v${b.live + 1}`;
    const dis = busy || (b.live && b.state === 'same');
    btn = `<button class="btn small primary" data-act="pub"${dis ? ' disabled' : ''}${busy ? ' title="Wait until the agent is done"' : ''}>${label}</button>`;
  }
  return `${tabs}<span class="grow"></span><span class="where">${esc(where(b))}</span>${b.live ? '<button class="btn small quiet" data-act="live">Open live</button>' : ''}${btn}`;
}
function empty(t, s) { return `<div class="empty"><b>${esc(t)}</b><span>${esc(s)}</span></div>`; }
function body(b) {
  if (b.tab === 'publish') {
    const first = !b.live;
    return `<div class="files"><div class="pubsheet">
      <b>${first ? 'Publish ' + esc(b.name) : 'Update ' + esc(b.name) + ' to v' + (b.live + 1)}</b>
      <span class="dim">${first ? 'It shows under Pylon’s apps for everyone in this workspace.' : 'The live app gets the draft’s files. Its data stays.'}</span>
      ${b.problems.length ? `<div class="err">Fix these first:\n- ${b.problems.map(esc).join('\n- ')}</div>` : ''}
      <textarea id="notes" placeholder="What’s new (optional)"></textarea>
      <div class="row"><button class="btn small quiet" data-act="cancel">Cancel</button><button class="btn small primary" data-act="go"${b.problems.length ? ' disabled' : ''}>${first ? 'Publish' : 'Update'}</button></div>
      ${b.versions.length ? `<div class="vers"><span class="faint">Versions</span>${b.versions.slice().reverse().map((v) => `<div><b>v${v.v}</b><span class="faint">${esc(ago(v.at))}</span><span>${esc(v.notes || '')}</span></div>`).join('')}</div>` : ''}
    </div></div>`;
  }
  if (b.tab === 'files') {
    if (!b.cmd) return empty('No files yet.', 'The agent makes them once it starts building.');
    return `<div class="files">
      <div class="bbar"><span class="grow mono dim">${esc(b.dir)}</span><button class="btn small" data-act="folder">Open folder</button></div>
      ${b.problems.length ? `<div class="probs">${b.problems.map(esc).join('<br>')}</div>` : ''}
      <div class="fl">${b.files.map((f) => `<div class="fr"><span>${esc(f)}</span><button class="btn small quiet" data-file="${esc(f)}">Show in Finder</button></div>`).join('')}</div>
      ${b.versions.length ? `<div class="vers"><span class="faint">Versions</span>${b.versions.slice().reverse().map((v) => `<div><b>v${v.v}</b><span class="faint">${esc(ago(v.at))}</span><span>${esc(v.notes || '')}</span></div>`).join('')}</div>` : ''}
    </div>`;
  }
  // Design or App with nothing to show yet (otherwise Pylon shows it under this header).
  if (b.tab === 'design' && !b.design) return empty('No design yet.', 'The agent draws one in Designs after it asks a few questions. It shows here.');
  if (b.tab === 'app' && !b.cmd) return empty('No app yet.', 'The agent builds it after the design. Then you can try it here, point at any part, and ask for a change.');
  return '';
}
async function load() {
  try { B = await api.invoke('build-get', { id: ID }); } catch (e) { return; }
  if (B.tab !== 'publish') back = B.tab;
  const keep = $('notes') ? $('notes').value : null;
  $('hb').innerHTML = head(B);
  $('body').innerHTML = body(B);
  if (keep !== null && $('notes')) $('notes').value = keep;
  document.title = `${B.name} · App Builder`;
}
let timer = null;
const later = () => { clearTimeout(timer); timer = setTimeout(load, 150); };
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
  else if (act === 'live') call('build-live', { id: ID });
});
api.on('builds', later);
api.on('tasks', later);
setInterval(load, 5000);
load();
