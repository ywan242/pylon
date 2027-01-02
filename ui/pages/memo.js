'use strict';
// A connection's memo as a note: type, and it's saved a moment later. When an agent adds to it,
// it updates here, unless you're in the middle of typing (then your words win, and are saved).
const ID = params.get('id');
// An agent's memory (?agent=<id>), beside its conversation: the same page, the whole file kept as written.
const AGENT = params.get('agent') || '';
const M = { saved: '', timer: null, at: 0, head: '' };
// The file starts with "# <name>"; the page shows the name as its title, so that line is kept aside.
const split = (t) => { const m = /^# [^\n]*\n+/.exec(t); return m ? [m[0], t.slice(m[0].length)] : ['', t]; };
const box = $('text');

function status(s) { $('st').textContent = s; }
async function load() {
  const d = AGENT ? await api.invoke('mem-get', AGENT).catch((e) => ({ error: String(e.message || e) })) : await call('memo-get', ID);
  if (d && d.error) { box.value = ''; box.disabled = true; status(d.error); return; }
  if (!d) { box.value = ''; box.disabled = true; status(AGENT ? 'This agent was removed.' : 'This connection was removed.'); return; }
  document.title = AGENT ? 'Memory' : `${d.name} · Memo`;
  $('name').textContent = document.title;
  $('chip').innerHTML = AGENT ? '' : chipOf(d.look, 24);
  box.disabled = false; // there again (it may have been a link a moment ago)
  M.at = d.at;
  // Typed since the last save: left alone. Otherwise shown, the cursor where it was.
  const typing = document.activeElement === box && box.value !== M.saved;
  if (!typing) {
    const pos = box.selectionStart;
    const [head, body] = split(d.text);
    M.head = head;
    // Nothing in it yet but its empty sections: an empty page saying so, not bare headings. What
    // you type goes above the sections, which stay for agents.
    M.blank = !AGENT && /^(\s*## [^\n]*\s*)*$/.test(body) ? body.trim() : '';
    M.full = d.text;
    const shown = M.blank ? '' : body;
    // The cursor stays after what was before it: the nearest match from where it was (lines merged in
    // above only move it later), else by what's after it, else where it was.
    let to = -1;
    for (const n of [40, 16, 6]) { const tail = box.value.slice(Math.max(0, pos - n), pos), at = tail ? shown.indexOf(tail, Math.max(0, pos - tail.length)) : -1; if (at >= 0) { to = at + tail.length; break; } }
    const after = box.value.slice(pos);
    if (to < 0) to = after && shown.endsWith(after) ? shown.length - after.length : Math.min(pos, shown.length);
    box.value = shown; M.saved = shown;
    if (document.activeElement === box) box.setSelectionRange(to, to);
  }
  status(M.at ? 'Changed ' + ago(M.at) : '');
  if (AGENT) Frame.set({ title: 'Memory', meta: $('st').textContent, actions: window.ui.finder({ id: 'reveal', icon: 'finder', title: 'Show in Finder' }) });
}
async function save() {
  clearTimeout(M.timer);
  if (box.value === M.saved) return;
  const text = box.value;
  status('Saving…');
  // An agent's: with the text it began from, so what the agent wrote meanwhile is kept too.
  let merged = false;
  if (AGENT) { const full = M.head + text; const r = await call('mem-save', { id: AGENT, text: full, base: M.full }); M.full = full; merged = !!(r && r.merged); }
  else await call('memo-set', { id: ID, text: M.head + text + (M.blank && !/^## /m.test(text) ? '\n\n' + M.blank + '\n' : '') });
  M.saved = text;
  M.at = Date.now();
  if (box.value === text) call('unsaved', false).catch(() => {});
  status('Saved');
  // The agent's lines written meanwhile went in too: shown, unless you've typed on since.
  if (merged && box.value === text) load();
}
box.addEventListener('input', () => { status('Editing…'); call('unsaved', true).catch(() => {}); clearTimeout(M.timer); M.timer = setTimeout(save, 700); });
box.addEventListener('blur', save);
window.pylonLeave = save; // Pylon waits for it before this page closes
document.addEventListener('keydown', (e) => { if (e.key === 's' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
const reveal = () => (AGENT ? call('agent-open', { id: AGENT, what: 'memory-reveal' }) : call('memo-reveal', ID));
$('file').addEventListener('click', reveal);
if (window.ui.server) $('file').remove();
Frame.on((id) => { if (id === 'reveal') reveal(); });
api.on('memo', (id) => { if (!AGENT && id === ID) load(); });
api.on('notes', (d) => { if (AGENT && d && d.mem === AGENT) load(); });
if (AGENT) box.placeholder = 'What this agent should remember.';
every(30000, () => { if (M.at && document.activeElement !== box) status('Changed ' + ago(M.at)); });
load();
