'use strict';
// A connection's memo as a note: type, and it's saved a moment later. When an agent adds to it,
// it updates here, unless you're in the middle of typing (then your words win, and are saved).
const ID = params.get('id');
const M = { saved: '', timer: null, at: 0, head: '' };
// The file starts with "# <name>"; the page shows the name as its title, so that line is kept aside.
const split = (t) => { const m = /^# [^\n]*\n+/.exec(t); return m ? [m[0], t.slice(m[0].length)] : ['', t]; };
const box = $('text');

function status(s) { $('st').textContent = s; }
async function load() {
  const d = await call('memo-get', ID);
  if (!d) { box.value = ''; box.disabled = true; status('This connection was removed.'); return; }
  document.title = `${d.name} · Memo`;
  $('name').textContent = `${d.name} · Memo`;
  $('chip').innerHTML = chipOf(d.look, 24);
  M.at = d.at;
  const typing = document.activeElement === box && box.value !== M.saved;
  if (!typing) {
    const pos = box.selectionStart;
    const [head, body] = split(d.text);
    M.head = head;
    // Nothing in it yet but its empty sections: an empty page saying so, not bare headings. What
    // you type goes above the sections, which stay for agents.
    M.blank = /^(\s*## [^\n]*\s*)*$/.test(body) ? body.trim() : '';
    const shown = M.blank ? '' : body;
    box.value = shown; M.saved = shown;
    if (document.activeElement === box) box.setSelectionRange(pos, pos);
  }
  status(M.at ? 'Changed ' + ago(M.at) : '');
}
async function save() {
  clearTimeout(M.timer);
  if (box.value === M.saved) return;
  const text = box.value;
  status('Saving…');
  await call('memo-set', { id: ID, text: M.head + text + (M.blank && !/^## /m.test(text) ? '\n\n' + M.blank + '\n' : '') });
  M.saved = text;
  M.at = Date.now();
  if (box.value === text) call('unsaved', false).catch(() => {});
  status('Saved');
}
box.addEventListener('input', () => { status('Editing…'); call('unsaved', true).catch(() => {}); clearTimeout(M.timer); M.timer = setTimeout(save, 700); });
box.addEventListener('blur', save);
window.pylonLeave = save; // Pylon waits for it before this page closes
document.addEventListener('keydown', (e) => { if (e.key === 's' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
$('file').addEventListener('click', () => call('memo-reveal', ID));
api.on('memo', (id) => { if (id === ID) load(); });
setInterval(() => { if (M.at && document.activeElement !== box) status('Changed ' + ago(M.at)); }, 30000);
load();
