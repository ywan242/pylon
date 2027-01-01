'use strict';
// Pins in the left panel: a note, a file or the calendar, kept in a project or a workspace, as a row above its agents
// (src/pins-main.js). app.js draws them with the rest and passes on their clicks and menu; drag.js moves them.
const PINS = (() => {
  const all = () => (S.pins || {}).rows || [];
  const by = (key) => all().find((x) => x.key === key) || null;
  const row = (x, depth) => `<button class="trow ${S.pins.on === x.key ? 'on' : ''} ${menuOn('pin', x.key) ? 'menu' : ''}" style="padding-left:${10 + depth * 16}px" data-d="${depth}" draggable="true" data-pin="${esc(x.key)}" title="${esc(x.name)}"><span class="pico">${ui.kind(x.look)}</span><span class="name">${esc(x.name)}</span>${dots('pin', x.key)}</button>`;
  const err = (e) => sideToast(plainErr(e));
  return { by,
    // Those of a place: a project, or ('') the workspace itself.
    rows: (ws, project) => all().filter((x) => x.ws === ws && x.project === (project || '')).map((x) => row(x, project ? 1 : 0)).join(''),
    menu: (mi, key) => (by(key) ? mi('pin-alone', 'go', 'Open on its own') + mi('pin-drop', 'pin', 'Unpin') : ''),
    open: (key, alone) => api.invoke('pin-open', { key, alone: !!alone }).catch(err),
    drop: (key) => api.invoke('pin-drop', { key }).catch(err) };
})();
// Dragged here from the Files page: onto a project or a workspace, it's pinned there.
{
  const ours = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('pylon/thing'), at = (e) => e.target.closest && e.target.closest('[data-wsl], [data-project]');
  document.addEventListener('dragover', (e) => {
    if (!ours(e)) return;
    const t = at(e), p = t && t.dataset.project && projectBy(t.dataset.project);
    e.preventDefault();
    if (!t || (p && p.there)) { e.dataTransfer.dropEffect = 'none'; return; }
    e.dataTransfer.dropEffect = 'copy';
    t.classList.add('dropf');
  });
  document.addEventListener('drop', (e) => {
    if (!ours(e)) return;
    e.preventDefault();
    const t = at(e), key = e.dataTransfer.getData('pylon/thing'), p = t && t.dataset.project && projectBy(t.dataset.project);
    document.querySelectorAll('.dropf').forEach((x) => x.classList.remove('dropf'));
    if (t && !(p && p.there)) api.invoke('pin-put', { key, ws: p ? p.ws : t.dataset.wsl, project: p ? p.id : '' }).catch((err) => sideToast(plainErr(err)));
  });
}
