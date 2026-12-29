'use strict';
// The Design page: Pylon's look as tokens (yours over Pylon's), a change an agent suggests with a
// preview to apply or discard, and the history to undo. The preview uses the same components,
// with the change set on it, so you see it before every view takes it.
let S = null, cat = 'Colors', scheme = 'light';

const CATS = ['Colors', 'Type', 'Space', 'Corners', 'Shadows', 'Motion'];
const USE = {
  bg: 'The page', 'bg-soft': 'Sidebar, wells', 'bg-raised': 'Menus, dialogs', text: 'Main text', 'text-dim': 'Second text', 'text-faint': 'Captions, hints',
  'text-off': 'Disabled', line: 'Separators', 'line-strong': 'Borders', hover: 'Under the pointer', pressed: 'Pressed', selected: 'Chosen row',
  solid: 'Main buttons', 'on-solid': 'Text on them', accent: 'Links, focus, selection', 'accent-soft': 'Selection fill', 'accent-text': 'Accent text',
  agent: 'An agent working', 'agent-soft': 'Behind it', ok: 'Done', warn: 'Needs a look', bad: 'Errors, delete', 'bad-soft': 'Behind errors', scrim: 'Behind dialogs',
  'e-0': 'Flat cards', 'e-1': 'Lifted', 'e-2': 'Menus', 'e-3': 'Dialogs, toasts',
  font: 'Text', mono: 'Code', fs: 'Base size', 't-xs': 'Badges', 't-sm': 'Captions', 't-base': 'Body', 't-md': 'Section titles', 't-lg': 'Page titles', 't-xl': 'Big numbers',
  'h-sm': 'Small controls', 'h-md': 'Controls', 'h-lg': 'Large controls', 'r-sm': 'Badges', 'r-md': 'Buttons, fields', 'r-lg': 'Cards, menus', 'r-xl': 'Dialogs', 'r-full': 'Pills',
  'd-fast': 'Hover, leaving', 'd-base': 'Menus, toasts', 'd-slow': 'Dialogs, panels', 'ease-out': 'Arriving', 'ease-in': 'Leaving', 'ease-move': 'Moving',
};
const catOf = (g, k) => (/^e-/.test(k) ? 'Shadows' : g !== 'all' || /^c-/.test(k) ? 'Colors' : /^(font|mono|fs|t-)/.test(k) ? 'Type' : /^(s-|h-)/.test(k) ? 'Space' : /^r-/.test(k) ? 'Corners' : /^(d-|ease-)/.test(k) ? 'Motion' : '');
const isColor = (v) => /^(#|rgb|hsl)/i.test(String(v).trim());

// The values with the change waiting (if any) in place, for one color scheme.
function valuesFor(sc, withProp) {
  const v = Object.assign({}, S.defaults.all, S.mine.all || {}, S.defaults[sc], S.mine[sc] || {});
  if (withProp && S.proposal) Object.assign(v, S.proposal.changes.all || {}, S.proposal.changes[sc] || {});
  return v;
}
const proposed = (g, k) => (S.proposal && S.proposal.changes[g] && k in S.proposal.changes[g] ? S.proposal.changes[g][k] : undefined);

function swatch(k, v) {
  if (/^e-/.test(k)) return `<span class="sw shadow" style="box-shadow:${esc(v)}"></span>`;
  if (/^r-/.test(k)) return `<span class="sw radius" style="border-radius:${esc(v)}"></span>`;
  return isColor(v) ? `<span class="sw" style="background:${esc(v)}"></span>` : '';
}

function render() {
  const changed = S.tokens.filter((t) => t.changed).length;
  $('sum').textContent = changed ? `${changed} change${changed === 1 ? '' : 's'} to Pylon’s look` : 'Pylon’s look';
  $('reset').hidden = !changed;

  // The change waiting.
  const p = S.proposal;
  $('prop').hidden = !p;
  if (p) {
    const n = Object.values(p.changes).reduce((a, o) => a + Object.keys(o || {}).length, 0);
    $('propTitle').textContent = p.title;
    $('propNote').textContent = p.problems && p.problems.length ? p.problems[0] : `${n} value${n === 1 ? '' : 's'} · text stays readable`;
    $('propNote').classList.toggle('bad', !!(p.problems && p.problems.length));
    $('apply').disabled = !!(p.problems && p.problems.length);
  }
  $('working').hidden = !S.ask || !!(p && p.at >= S.ask.at); // (asked for, and not there yet)
  $('prevNote').textContent = p ? 'With the change' : 'Pylon’s look now';

  // Categories, then the tokens in the chosen one (colors and shadows for the scheme shown).
  $('cats').innerHTML = CATS.map((c) => `<button data-cat="${c}" class="${c === cat ? 'on' : ''}">${c}</button>`).join('');
  const rows = S.tokens.filter((t) => catOf(t.group, t.token) === cat && (t.group === 'all' || t.group === scheme));
  $('rows').innerHTML = rows.map((t) => {
    const next = proposed(t.group, t.token);
    const val = next !== undefined
      ? `${swatch(t.token, t.value)}<span class="old">${esc(t.value)}</span><span class="arrow">→</span>${swatch(t.token, next)}<span class="new">${esc(next)}</span>`
      : `${t.changed ? '<span class="ui-badge accent">Changed</span>' : ''}${swatch(t.token, t.value)}<input value="${esc(t.value)}" data-g="${t.group}" data-k="${t.token}" spellcheck="false" aria-label="${esc(t.token)}">`;
    return `<div class="trow"><div class="tname"><code>--${esc(t.token)}</code><span>${esc(USE[t.token] || (t.token.startsWith('c-') ? 'Data color' : t.token.startsWith('s-') ? 'Spacing' : ''))}</span></div><div class="tval">${val}</div></div>`;
  }).join('') || '<div class="empty-line">Nothing here.</div>';

  // History.
  const h = S.history || [];
  $('hist').innerHTML = h.length
    ? h.slice(0, 20).map((x) => `<div class="hrow"><b>${esc(x.title)}</b><span class="ui-hint">${esc(new Date(x.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span><span class="ui-spacer"></span><button class="ui-button quiet sm" data-undo="${esc(x.id)}">Undo</button></div>`).join('')
    : '<div class="empty-line">No changes yet. Ask for one above, or change a value in the list.</div>';

  // The preview: every token, for the scheme shown, with the change in place.
  const v = valuesFor(scheme, true);
  const pv = $('preview');
  pv.classList.toggle('dark', scheme === 'dark');
  pv.style.cssText = Object.entries(v).map(([k, x]) => `--${k}:${x}`).join(';');
  $('pvIcon').src = S.icons.notes || '';
  $('pvIcons').innerHTML = Object.values(S.icons).map((u) => `<img src="${esc(u)}" alt="">`).join('');
}

async function load() { S = await call('look-show'); render(); }

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.cat) { cat = b.dataset.cat; render(); return; }
  if (b.dataset.s) { scheme = b.dataset.s; for (const x of document.querySelectorAll('#scheme button')) x.classList.toggle('on', x === b); render(); return; }
  if (b.dataset.undo) { await call('look-undo', b.dataset.undo); toast('Undone'); return load(); }
  if (b.id === 'apply') { await call('look-apply'); toast('Applied everywhere'); return load(); }
  if (b.id === 'discard') { await call('look-discard'); return load(); }
  if (b.id === 'workingOpen' && S.ask) { call('look-task-open', S.ask.task); return; }
  if (b.id === 'reset') {
    if (!(await ui.confirm('Go back to Pylon’s look?', 'Your changes stay in the history, so you can undo this.', 'Reset'))) return;
    await call('look-reset'); toast('Back to Pylon’s look'); return load();
  }
});
$('ask').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('askText').value.trim();
  if (!text) return $('askText').focus();
  if (await call('look-ask', text)) $('askText').value = '';
  load();
});
// A value changed by hand: checked, then applied (and kept in the history).
document.addEventListener('change', async (e) => {
  const i = e.target.closest('input[data-k]');
  if (!i) return;
  const g = i.dataset.g, k = i.dataset.k, v = i.value.trim();
  try { await call('look-set', { changes: { [g]: { [k]: v } }, title: `--${k}: ${v}` }); toast('Changed everywhere', { action: 'Undo', run: async () => { const h = (await call('look-show')).history[0]; if (h) await call('look-undo', h.id); load(); } }); }
  catch (err) { /* call() shows the reason */ }
  load();
});
document.addEventListener('keydown', (e) => { const i = e.target.closest && e.target.closest('input[data-k]'); if (i && e.key === 'Escape') { i.value = i.defaultValue; i.blur(); } if (i && e.key === 'Enter') i.blur(); });
api.on('design', load);
api.on('comments', (m) => { if (m && m.key === 'look:') load(); });
load();
