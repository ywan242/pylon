'use strict';
// A project (docs/PROJECTS.md): what it makes, to open; its Jobs (project-jobs.js), its Resources, the agents on it, whom they're shared with, and its changes. A place, not
// someone to talk to: a click on an agent opens its conversation.
const ID = params.get('id') || '';
// who: whose panel shows in Sharing ('new': Invite's); ticks: the agents ticked in it.
const P = { who: '', ticks: new Set(), d: null, rel: '', open: '', going: false, more: new Set(), all: false };
const svg = (d, n) => `<svg width="${n || 16}" height="${n || 16}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const I = {
  file: 'M4 2.500h5l3 3v8H4z M9 2.500v3h3',
  right: 'M6 3.500l4.500 4.500L6 12.500',
  folder: 'M2 4.700c0-.7.5-1.200 1.200-1.200h2.900l1.500 1.700h5.200c.7 0 1.200.5 1.200 1.200v5.100c0 .7-.5 1.200-1.200 1.200H3.200c-.7 0-1.200-.5-1.200-1.200z',
  version: 'M2.800 8a5.200 5.200 0 1 0 1.700-3.850M2.800 2.800v2.400h2.400M8 5.200V8l2 1.300',
  made: 'M3.500 3h9A1.500 1.500 0 0 1 14 4.500v7a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500v-7A1.500 1.500 0 0 1 3.500 3z M2 6h12',
  plus: 'M8 3v10M3 8h10',
  link: 'M6.800 9.200a2.600 2.600 0 0 0 3.700 0l2-2a2.600 2.600 0 0 0-3.700-3.700l-.7.7M9.200 6.800a2.600 2.600 0 0 0-3.700 0l-2 2a2.600 2.600 0 0 0 3.700 3.700l.7-.7',
};
const isToday = (t) => new Date(t).toDateString() === new Date().toDateString();
const dayOf = (t) => (!t ? '' : isToday(t) ? 'Today' : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }));
const timeOf = (t) => (isToday(t) ? 'today ' + new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : dayOf(t));
const plainErr = (e) => String((e && e.message) || e);

const row = (attrs, icon, name, right, more) => `<button class="pjrow" ${attrs}>${icon}<span class="nm">${esc(name)}</span><span class="wh">${esc(right || '')}</span>${more || ''}</button>`;
const ico = (d) => `<span class="lico">${svg(d)}</span>`;
const section = (cls, title, n, btn, body) => `<section class="ui-section ${cls}"><div class="ui-section-head"><h2>${title}</h2>${n ? `<span class="ui-count">${n}</span>` : ''}<span class="ui-spacer"></span>${btn}</div>${body}</section>`;
const button = (act, label) => `<button class="ui-button sm" data-act="${act}">${svg(I.plus, 12)}${label}</button>`;
const rowsOr = (rows, none) => (rows.length ? `<div class="ui-rows">${rows.join('')}</div>` : `<p class="pjnone">${none}</p>`);

// What it makes. One product: its versions, the first one's button dark. More: a row each, whose button opens
// its main version, with its others under it.
function openRow(v, o) {
  const wait = v.state === 'opening', about = v.state === 'failed' ? 'Didn’t start' : wait ? 'Opening…' : o.about;
  const b = v.stop ? `<button class="ui-button sm vb" data-stop="${esc(v.id)}">Stop</button>`
    : `<button class="ui-button sm vb${o.dark ? ' primary' : ''}" data-play="${esc(v.id)}" aria-label="${esc(`${v.word} ${o.name}`)}"${wait ? ' disabled' : ''}>${esc(v.word)}</button>`;
  return `<div class="pjrow still">${o.icon ? ico(I.made) : ''}<span class="nm">${esc(o.name)}</span><span class="ab" title="${esc(o.about)}">${esc(about)}</span><span class="wh">${o.more || esc(o.day || '')}</span>${v.fix ? `<button class="ui-button sm" data-fix="${esc(v.id)}">Ask ${esc(v.fix)} to fix it</button>` : ''}${b}</div>`;
}
function madeSection(l) {
  if (l.length < 2) {
    const v = l.length ? l[0].versions : [];
    return section('', l.length && !hasOnline() ? 'Versions' : 'Products', v.length, '', rowsOr(v.map((x, i) => openRow(x, { icon: true, dark: !i, name: x.name, about: x.about || (v.length === 1 ? l[0].what : ''), day: dayOf(x.at) })), 'Nothing to open yet.'));
  }
  return section('', 'Products', l.length, '', rowsOr(l.map((x) => {
    const [v, ...rest] = x.versions, on = P.more.has(x.name), n = rest.length;
    return `<div>${openRow(v, { icon: true, name: x.name, about: x.what || v.about, more: n ? `<button class="more" data-more="${esc(x.name)}" aria-expanded="${on}">${v.name !== x.name ? `${esc(v.name)}, ` : ''}${n} more version${n === 1 ? '' : 's'}${svg(I.right, 12)}</button>` : '' })}${on && n ? `<div class="pjvers">${rest.map((y) => openRow(y, { name: y.name, about: y.about, day: dayOf(y.at) })).join('')}</div>` : ''}</div>`;
  }), ''));
}
// Sharing (src/shared.js): a row per person with the agents they have, then the links nobody opened yet. One panel, for a
// new link and for a person: the agents that stand on their own, a tick each; those under one go along.
const letter = (n) => esc((n.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase());
const TICK = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.500 8.300l3 3 6-6.500"/></svg>`;
const guestOf = (id) => P.d && P.d.share && P.d.share.guests.find((g) => g.id === id);
function panelHtml(d, g) {
  const ticks = d.share.heads.concat(g ? g.more : []).map((a) => { const on = P.ticks.has(a.id); return `<button class="shr" role="menuitemcheckbox" aria-checked="${on}" data-tick="${esc(a.id)}"><span class="cbx${on ? ' on' : ''}">${on ? TICK : ''}</span><span class="ui-mark">${letter(a.name)}</span><span class="nm">${esc(a.name)}</span>${a.team.length ? `<span class="ab">with ${esc(a.team.map((x) => x.name).join(', '))}</span>` : ''}</button>`; }).join('') || '<p class="pjnone shno">No agents to share yet.</p>';
  return `<div class="shp${g ? ' prs' : ''}" role="menu" aria-label="${g ? esc(g.name) : 'Invite'}">${ticks}${g ? `<hr><button class="shr" role="menuitem" data-remove="${esc(g.id)}">Remove ${esc(g.short)}</button>` : `<div class="cpf"><button class="ui-button primary" data-copy="1"${P.ticks.size && !P.copying ? '' : ' disabled'}>${svg(I.link, 14)}${P.copied ? 'Copied' : 'Copy invite link'}</button></div>`}</div>`;
}
function sharingSection(d) {
  const names = (l) => `<span class="ab" title="${esc(l.join(', '))}">${esc(l.join(', '))}</span>`;
  const rows = d.share.guests.map((g) => `<div class="agr"><button class="pjrow gst${P.who === g.id ? ' on' : ''}" data-guest="${esc(g.id)}" aria-expanded="${P.who === g.id}"><span class="ui-face" data-n="${g.n ? (g.n - 1) % 5 + 1 : 0}">${letter(g.name)}</span><span class="nm" title="${esc(g.name)}">${esc(g.name)}</span>${names(g.agents)}</button>${P.who === g.id ? panelHtml(d, g) : ''}</div>`)
    .concat(d.share.links.map((L) => `<div class="pjrow gst still"><span class="lico">${svg(I.link)}</span><span class="nm">Invite link</span>${names(L.agents)}<span class="wh">Not opened yet</span><button class="ui-button sm" data-unlink="${esc(L.id)}">Take back</button></div>`));
  const on = P.who === 'new', n = d.share.guests.length;
  return section('pjshare', 'Sharing', n, `<span class="shw"><button class="ui-button sm shb${on ? ' on' : ''}" data-invite="1" aria-expanded="${on}">${svg(I.plus, 12)}Invite</button>${on ? panelHtml(d) : ''}</span>`, rowsOr(rows, 'Nobody invited yet.'));
}
// Shut, or another one opened. (Whoever has nothing ticked by then is no guest any more: not before, as a tick may still come.)
async function panel(who) {
  const g = guestOf(P.who), none = g && !P.ticks.size;
  P.who = who === P.who ? '' : who; P.copied = false;
  const now = guestOf(P.who);
  P.ticks = new Set(now ? now.has : []);
  draw();
  if (none) { await call('project-share', { id: ID, what: 'remove', key: g.id }); load(); }
}
const setAgents = (g, ids) => call('project-share', { id: ID, what: 'agents', key: g.id, agents: ids }).then(load);
const FIRST = 2; // changes shown before Show all
function versionRow(v, i, d) {
  const open = P.open === v.id;
  const wait = d.busy ? `When ${d.busy} is done` : '';
  const undo = d.pylon ? `<button class="ui-button sm" data-undo="${esc(v.id)}"${P.going ? ' disabled' : ''}>${P.going ? 'Undoing…' : 'Undo and reopen Pylon'}</button>` : '';
  const back = undo || (i ? `<button class="ui-button sm" data-back="${esc(v.id)}"${wait ? ` aria-disabled="true" data-tip="${esc(wait)}" style="opacity:.4"` : P.going ? ' disabled' : ''}>${P.going ? 'Going back…' : 'Go back to this'}</button>` : '');
  return `<div>${row(`data-version="${esc(v.id)}" aria-expanded="${open}"`, ico(I.version), v.name, [v.by, timeOf(v.at)].filter(Boolean).join(', '))}${open ? `<div class="pjopen">${d.pylon && !v.about ? (v.name.length > 60 ? `<p>${esc(v.name)}</p>` : '') : `<p>${esc(v.about || (i ? 'Nothing more was said about it.' : 'What you have now.'))}</p>`}${back}</div>` : ''}</div>`;
}
// Who's on it: names only. What they're at is in Jobs.
const agentsHtml = (d) => (d.agents.length ? `<div class="ui-rows agg">${d.agents.map((a) => `<button class="agc" data-agent="${esc(a.id)}"${d.share ? ' draggable="true"' : ''}><span class="ui-mark">${letter(a.name)}</span><span class="nm">${esc(a.name)}</span>${a.paused ? pauseMark(a.paused) : ''}</button>`).join('')}</div>` : '<p class="pjnone">No agents yet.</p>');
function draw() {
  const d = P.d;
  if (!d) { $('app').innerHTML = '<div class="pjbody"><p class="pjnone">This project isn’t here. It may be archived: Settings › Archived agents brings it back.</p></div>'; return; }
  document.title = d.name;
  const files = d.items.map((f) => row(`${f.folder ? 'data-folder' : 'data-file'}="${esc(f.rel)}"${f.about ? ` title="${esc(f.about)}"` : ''}`, ico(f.folder ? I.folder : I.file), f.name, f.folder ? (f.count === 1 ? '1 file' : `${f.count || 0} files`) : dayOf(f.at), f.folder ? `<span class="lico">${svg(I.right, 12)}</span>` : ''));
  const up = d.rel ? `<div><button class="pjup" data-folder="${esc(d.rel.split('/').slice(0, -1).join('/'))}">Resources</button> <span style="color:var(--text-faint)">/ ${esc(d.rel.split('/').join(' / '))}</span></div>` : '';
  const lost = d.missing ? `<p class="pjnone">Its folder isn’t where it was: ${esc(d.missing)}. It may have been renamed or moved. Put it back, with its name, and everything is here again.</p>` : '';
  const at = document.scrollingElement.scrollTop, focus = document.activeElement && document.activeElement.dataset ? { ...document.activeElement.dataset } : {};
  $('app').innerHTML = `<header class="ui-page-head hhead"><h1>${esc(d.name)}</h1>${onlineHead()}</header><div class="pjbody">`
    + onlineSections()
    + (d.products ? madeSection(d.products) : '')
    + jobsSection()
    + section('pjres', 'Resources', d.items.length, d.missing ? '' : button('add', 'Add files'), lost || up + rowsOr(files, d.rel ? 'Nothing in this folder.' : 'No files yet. Drop them here, or add them.'))
    + section('', 'Agents', d.agents.length, button('agent', 'New agent'), agentsHtml(d))
    + (d.share ? sharingSection(d) : '')
    + section('', 'Changes', d.versions.length, '', (d.trouble ? `<p class="pjnone">The last changes aren’t saved yet: ${esc(d.trouble)}</p>` : '') + rowsOr(d.versions.slice(0, P.all || d.versions.length === FIRST + 1 ? undefined : FIRST).map((v, i) => versionRow(v, i, d))
      .concat(!P.all && d.versions.length > FIRST + 1 ? [`<button class="pjrow" data-all="1"><span class="pjall">Show all ${d.versions.length}</span><span class="wh"></span><span class="lico">${svg(I.right, 12)}</span></button>`] : []), 'No changes yet.'))
    + '</div>';
  document.scrollingElement.scrollTop = at;
  const k = Object.keys(focus)[0], was = k && [...document.querySelectorAll(`[data-${k}]`)].find((x) => x.dataset[k] === focus[k]);
  if (was) was.focus({ preventScroll: true });
}
// Drawn anew while the mouse is down, the row under it would be another one, and the click lost: it waits for the button to go up.
let turn = 0, shown = 0, down = false, late = false;
function show() { if (down) late = true; else { late = false; draw(); } }
document.addEventListener('pointerdown', () => { down = true; }, true);
for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, (e) => (ev !== 'blur' || e.target === window) && setTimeout(() => { down = false; if (late) show(); }), true);
async function load() {
  const n = ++turn, rel = P.rel, d = await call('project-get', { id: ID, rel: P.rel }).catch(() => null);
  if (n < shown || rel !== P.rel) return; // (an older answer; a newer question doesn't make this one wrong)
  shown = n;
  if (d) P.rel = d.rel;
  if (P.who && P.who !== 'new' && !(d && d.share && d.share.guests.some((g) => g.id === P.who))) P.who = ''; // (gone meanwhile)
  const s = JSON.stringify(d);
  if (s === P.was) return;
  P.was = s; P.d = d;
  show();
}
const wentBack = (r) => `Went back. The newer changes are still in the list.${r && r.aside ? ` ${r.aside === 1 ? 'One file that wasn’t saved is' : `${r.aside} files that weren’t saved are`} in the project’s “Set aside” folder.` : ''}`;
const added = (n) => toast(n ? `Added ${n === 1 ? '1 item' : `${n} items`}` : 'Those can’t be added.');

document.addEventListener('click', async (e) => {
  const q = (s) => e.target.closest(s);
  let b;
  try {
    if ((b = q('[data-back]'))) {
      if (b.getAttribute('aria-disabled') || P.going) return;
      P.going = true; draw();
      try { const r = await call('project-back', { id: ID, to: b.dataset.back }); P.open = ''; toast(wentBack(r)); }
      finally { P.going = false; P.was = ''; await load(); }
      return;
    }
    if ((b = q('[data-undo]'))) {
      if (P.going) return;
      P.going = true; draw();
      try { await call('pylon-undo', { id: ID, to: b.dataset.undo }); } catch (err) { P.going = false; draw(); throw err; } // (undone: Pylon reopens in a moment)
      return;
    }
    if ((b = q('[data-play]'))) { b.disabled = true; try { await call('project-play', { id: ID, v: b.dataset.play }); } finally { b.disabled = false; load(); } return; }
    if ((b = q('[data-stop]'))) { await call('project-play', { id: ID, v: b.dataset.stop, stop: true }); return; }
    if ((b = q('[data-fix]'))) { const n = await call('project-fix', { id: ID, v: b.dataset.fix }); if (n) toast(`Asked ${n}.`); return; }
    if ((b = q('[data-more]'))) { const k = b.dataset.more; if (!P.more.delete(k)) P.more.add(k); draw(); return; }
    if (q('[data-invite]')) { await panel('new'); return; }
    if ((b = q('[data-tick]'))) {
      const k = b.dataset.tick, g = guestOf(P.who);
      if (!P.ticks.delete(k)) P.ticks.add(k);
      P.copied = false; draw();
      if (g && P.ticks.size) await setAgents(g, [...P.ticks]);
      return;
    }
    if (q('[data-copy]')) {
      P.copying = true; draw();
      try { P.copied = !!(await call('project-invite', { id: ID, agents: [...P.ticks] })); } finally { P.copying = false; draw(); }
      load(); return;
    }
    if ((b = q('[data-remove]'))) {
      const g = guestOf(b.dataset.remove);
      if (!g || !(await ui.confirm(`Remove ${g.short}?`, `${g.short} can’t open these agents any more. What you both wrote stays.`, 'Remove'))) return;
      P.who = '';
      await call('project-share', { id: ID, what: 'remove', key: g.id }); await load(); return;
    }
    if ((b = q('[data-unlink]'))) { b.disabled = true; await call('project-share', { id: ID, what: 'link', key: b.dataset.unlink }); await load(); return; }
    if ((b = q('[data-guest]'))) { await panel(b.dataset.guest); return; }
    if (await jobClick(e) || await onlineClick(e)) return;
    if (q('[data-all]')) { P.all = true; draw(); return; }
    if ((b = q('[data-version]'))) { P.open = P.open === b.dataset.version ? '' : b.dataset.version; draw(); return; }
    if ((b = q('[data-folder]'))) { P.rel = b.dataset.folder; await load(); return; }
    if ((b = q('[data-file]'))) { await call('project-open', { id: ID, rel: b.dataset.file }); return; }
    if ((b = q('[data-agent]'))) { await call('open-task', b.dataset.agent); return; }
    if ((b = q('[data-act]'))) {
      if (b.dataset.act === 'agent') { await call('project-agent', ID); return; }
      const n = await call('project-add', { id: ID, rel: P.rel, pick: true });
      if (n) { added(n); load(); }
    }
  } catch (err) { toast(plainErr(err)); }
});

// A click beside an open panel, or Escape, shuts it.
document.addEventListener('pointerdown', (e) => { if (P.who && !e.target.closest('.shp, .shb, .ui-dialog, dialog') && !(e.target.closest('[data-guest]') || { dataset: {} }).dataset.guest) panel(P.who).catch((err) => toast(plainErr(err))); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && P.who && !document.querySelector('dialog[open]')) { e.preventDefault(); panel(P.who).catch((err) => toast(plainErr(err))); } });

// An agent dragged here, from its row or the left panel, onto a person gives it to them; onto Invite, ticks it for a new one.
// One under another brings that one, as it's shared with it. Its number is in the type: all that can be read before the drop.
const dragged = (e) => { const t = e.dataTransfer && [...e.dataTransfer.types].find((x) => x.startsWith('pylon/agent-')), id = t && t.slice(12); return (id && P.d && P.d.share && P.d.share.heads.find((h) => h.id === id || h.team.some((x) => x.id === id))) || null; };
const takes = (e) => { const h = dragged(e), at = h && e.target.closest('[data-guest], .shw'), g = at && at.dataset.guest && guestOf(at.dataset.guest); return at && !(g && g.has.includes(h.id)) ? { h, g, at } : null; };
const offTake = () => document.querySelectorAll('.take').forEach((x) => x.classList.remove('take'));
document.addEventListener('dragstart', (e) => {
  const b = e.target.closest && e.target.closest('[data-agent]'), h = b && P.d.share && P.d.share.heads.find((x) => x.id === b.dataset.agent || x.team.some((y) => y.id === b.dataset.agent));
  if (!h) return;
  const under = h.id !== b.dataset.agent, c = document.createElement('div');
  c.className = 'drg';
  c.innerHTML = `<span class="ui-mark">${letter(h.name)}</span>${esc(h.name)}${under ? `<span class="ab">with ${esc(b.querySelector('.nm').textContent)}</span>` : ''}`;
  document.body.append(c); setTimeout(() => c.remove());
  e.dataTransfer.setDragImage(c, 12, 16);
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData(`pylon/agent-${b.dataset.agent}`, b.dataset.agent);
  b.classList.add('drgs');
});
document.addEventListener('dragend', () => { down = false; offTake(); document.querySelectorAll('.drgs').forEach((x) => x.classList.remove('drgs')); if (late) show(); });
document.addEventListener('dragover', (e) => {
  const t = takes(e);
  document.querySelectorAll('.take').forEach((x) => { if (!t || x !== t.at) x.classList.remove('take'); });
  if (!t) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; t.at.classList.add('take');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) offTake(); });
document.addEventListener('drop', async (e) => {
  const t = takes(e);
  offTake();
  if (!t) return;
  e.preventDefault();
  try {
    if (t.g) { if (P.who === t.g.id) P.ticks.add(t.h.id); await setAgents(t.g, t.g.has.concat(t.h.id)); return; }
    if (P.who !== 'new') await panel('new');
    P.ticks.add(t.h.id); P.copied = false; draw();
  } catch (err) { toast(plainErr(err)); }
});

// Files dropped anywhere on the page go into the folder that shows.
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
let off = null;
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e) || !P.d) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  document.body.classList.add('dropping');
  clearTimeout(off); off = setTimeout(() => document.body.classList.remove('dropping'), 200);
});
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e) || !P.d) return;
  e.preventDefault(); clearTimeout(off); document.body.classList.remove('dropping');
  const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  try { added(paths.length ? await call('project-add', { id: ID, rel: P.rel, paths }) : 0); load(); } catch (err) { toast(plainErr(err)); }
});

const later = settle(load, 150, true); // (its files may have changed in the Finder)
api.on('project', (id) => { if (!id || id === ID) { later(); onlineLater(); } });
api.on('account', () => onlineLater());
api.on('tasks', () => { later(); jobsLater(); if (hasOnline()) onlineLater(); }); // (jobs: an agent that's paused, or no longer)
window.addEventListener('focus', () => later()); // renamed or changed in the Finder meanwhile
const first = load(); loadJobs(); loadOnline(); jobAsked();
