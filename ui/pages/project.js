'use strict';
// A project (docs/PROJECTS.md): what it makes, to open; its Resources, the agents on it, and its changes. A place, not
// someone to talk to: a click on an agent opens its conversation.
const ID = params.get('id') || '';
const P = { view: '', d: null, rel: '', open: '', going: false, more: new Set(), all: false };
const svg = (d, n) => `<svg width="${n || 16}" height="${n || 16}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const I = {
  file: 'M4 2.500h5l3 3v8H4z M9 2.500v3h3',
  right: 'M6 3.500l4.500 4.500L6 12.500',
  folder: 'M2 4.700c0-.7.5-1.200 1.200-1.200h2.900l1.500 1.700h5.200c.7 0 1.200.5 1.200 1.200v5.100c0 .7-.5 1.200-1.200 1.200H3.200c-.7 0-1.200-.5-1.200-1.200z',
  version: 'M2.800 8a5.200 5.200 0 1 0 1.700-3.850M2.800 2.800v2.400h2.400M8 5.200V8l2 1.300',
  made: 'M3.500 3h9A1.500 1.500 0 0 1 14 4.500v7a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500v-7A1.500 1.500 0 0 1 3.500 3z M2 6h12',
  plus: 'M8 3v10M3 8h10',
  back: 'M10 4L6 8l4 4',
  x: 'M4 4l8 8M12 4l-8 8',
  link: 'M6.800 9.200a2.600 2.600 0 0 0 3.700 0l2-2a2.600 2.600 0 0 0-3.700-3.700l-.7.7M9.200 6.800a2.600 2.600 0 0 0-3.700 0l-2 2a2.600 2.600 0 0 0 3.700 3.700l.7-.7',
  share: 'M6.200 7.500a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600zM2 13c0-2.200 1.900-3.700 4.200-3.700s4.200 1.500 4.200 3.700M12.200 5.200v4M10.200 7.200h4',
};
const isToday = (t) => new Date(t).toDateString() === new Date().toDateString();
const dayOf = (t) => (!t ? '' : isToday(t) ? 'Today' : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }));
const timeOf = (t) => (isToday(t) ? 'today ' + new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : dayOf(t));
const plainErr = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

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
    return section('', l.length ? 'Versions' : 'Products', v.length, '', rowsOr(v.map((x, i) => openRow(x, { icon: true, dark: !i, name: x.name, about: x.about || (v.length === 1 ? l[0].what : ''), day: dayOf(x.at) })), 'Nothing to open yet.'));
  }
  return section('', 'Products', l.length, '', rowsOr(l.map((x) => {
    const [v, ...rest] = x.versions, on = P.more.has(x.name), n = rest.length;
    return `<div>${openRow(v, { icon: true, name: x.name, about: x.what || v.about, more: n ? `<button class="more" data-more="${esc(x.name)}" aria-expanded="${on}">${v.name !== x.name ? `${esc(v.name)}, ` : ''}${n} more version${n === 1 ? '' : 's'}${svg(I.right, 12)}</button>` : '' })}${on && n ? `<div class="pjvers">${rest.map((y) => openRow(y, { name: y.name, about: y.about, day: dayOf(y.at) })).join('')}</div>` : ''}</div>`;
  }), ''));
}
// Share (src/shared.js): what guests get, each thing with its switch; and one guest's page under it. P.view: '' | 'share' | a guest's id.
const letter = (n) => esc((n.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase());
const head = (title, back, btn, of) => `${back ? `<button class="cback pjback" data-view="${esc(back.to)}">${svg(I.back)}${esc(back.name)}</button>` : ''}<header class="ui-page-head hhead"><h1>${esc(title)}${of ? `<span class="hof">${esc(of)}</span>` : ''}</h1>${btn ? `<span class="ui-spacer"></span>${btn}` : ''}</header>`;
const switchRow = (what, x, icon, more) => `<div class="pjrow still${x.on ? '' : ' off'}">${icon}<span class="nm">${esc(x.name)}</span>${more ? `<span class="ab">${esc(more)}</span>` : ''}<button class="ui-switch wh2${x.on ? ' on' : ''}" role="switch" aria-checked="${x.on}" aria-label="${esc(x.name)}" data-share="${what}" data-key="${esc(x.id)}"></button></div>`;
const caret = '<span class="ui-caret" role="img" aria-label="Working"></span>', more = `<span class="lico">${svg(I.right, 12)}</span>`;
function shareHtml(d) {
  const s = d.share;
  return head('Share', { to: '', name: d.name }) + `<div class="pjbody"><p class="pjnone pjlead">Guests get this project’s files, versions and changes, and the agents and connections that are on here.</p>`
    + section('', 'Guests', s.guests.length, `<button class="ui-button sm" id="invite"${P.inviting ? ' disabled' : ''}>${svg(I.link, 12)}${P.copied ? 'Copied' : 'Copy invite link'}</button>`, rowsOr(s.guests.map((g) => row(`data-view="${esc(g.id)}"`, `<span class="pjwho">${letter(g.name)}</span>`, g.name, g.busy.length ? `Working with ${g.busy.join(' and ')}` : g.talks.length ? dayOf(g.talks[0].at) : 'No conversations yet', (g.busy.length ? caret : '') + more)).concat(s.invited ? [`<div class="pjrow still"><span class="pjwho e">${svg(I.link, 13)}</span><span class="nm">Invite link</span><span class="wh">Not opened yet</span><button class="ui-button quiet sm" data-share="invite" data-key="" aria-label="Take the invite link back">${svg(I.x, 12)}</button></div>`] : []), 'Nobody yet. A link lets in one person.'))
    + section('', 'Agents', 0, '', rowsOr(s.agents.map((a) => switchRow('agents', a, `<span class="ui-mark">${letter(a.name)}</span>`, a.with.length ? `with ${a.with.join(', ')}` : '')), 'No agents yet.'))
    + section('', 'Connections', 0, '', rowsOr(s.conns.map((c) => switchRow('conns', c, chipOf(c, 18))), 'No connections in this workspace.'))
    + (s.shared ? '<div><button class="ui-button danger quiet pjstop" data-share="stop">Stop sharing</button></div>' : '') + '</div>';
}
function guestHtml(d, g) {
  const end = ` for ${g.name}`, did = d.versions.filter((v) => v.by.endsWith(end));
  return head(g.name, { to: 'share', name: 'Share' }, `<button class="ui-button danger quiet" data-share="guest" data-key="${esc(g.id)}">Remove</button>`) + '<div class="pjbody">'
    + section('', 'Conversations', g.talks.length, '', rowsOr(g.talks.map((t) => row(`data-agent="${esc(t.id)}"`, `<span class="ui-mark">${letter(t.name)}</span>`, t.name, dayOf(t.at), (t.busy ? caret : '') + more)), 'None yet.'))
    + section('', 'Changes', did.length, '', rowsOr(did.map((v) => `<div class="pjrow still">${ico(I.version)}<span class="nm">${esc(v.name)}</span><span class="wh">${esc(`${v.by.slice(0, -end.length)}, ${timeOf(v.at)}`)}</span></div>`), 'No changes yet.')) + '</div>';
}
const FIRST = 2; // changes shown before Show all
function versionRow(v, i, d) {
  const open = P.open === v.id;
  const wait = d.there && !d.there.on ? `When ${d.there.from}’s Mac is on` : d.busy ? `When ${d.busy} is done` : '';
  const undo = d.pylon ? `<button class="ui-button sm" data-undo="${esc(v.id)}"${P.going ? ' disabled' : ''}>${P.going ? 'Undoing…' : 'Undo and reopen Pylon'}</button>` : '';
  const back = undo || (i ? `<button class="ui-button sm" data-back="${esc(v.id)}"${wait ? ` aria-disabled="true" data-tip="${esc(wait)}" style="opacity:.4"` : P.going ? ' disabled' : ''}>${P.going ? 'Going back…' : 'Go back to this'}</button>` : '');
  return `<div>${row(`data-version="${esc(v.id)}" aria-expanded="${open}"`, ico(I.version), v.name, [v.by, timeOf(v.at)].filter(Boolean).join(', '))}${open ? `<div class="pjopen">${d.pylon && !v.about ? (v.name.length > 60 ? `<p>${esc(v.name)}</p>` : '') : `<p>${esc(v.about || (i ? 'Nothing more was said about it.' : 'What you have now.'))}</p>`}${back}</div>` : ''}</div>`;
}
// What an agent is doing, or that it waits for the user.
const doing = (a) => (a.status === 'needs' ? 'Needs you' : a.line || '');
const working = (a) => a.busy && a.status !== 'needs';
function draw() {
  const d = P.d;
  if (!d) { $('app').innerHTML = '<div class="pjbody"><p class="pjnone">This project isn’t here. It may be archived: Settings › Archived brings it back.</p></div>'; return; }
  document.title = d.name;
  if (P.view && d.share) {
    const g = d.share.guests.find((x) => x.id === P.view), key = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : '';
    if (!g) P.view = 'share'; // (one that was removed too)
    $('app').innerHTML = g ? guestHtml(d, g) : shareHtml(d);
    const was = key && [...document.querySelectorAll('[data-key]')].find((x) => x.dataset.key === key);
    if (was) was.focus({ preventScroll: true });
    return;
  }
  const files = d.items.map((f) => row(`${f.folder ? 'data-folder' : 'data-file'}="${esc(f.rel)}"${f.about ? ` title="${esc(f.about)}"` : ''}`, ico(f.folder ? I.folder : I.file), f.name, f.folder ? (f.count === 1 ? '1 file' : `${f.count || 0} files`) : dayOf(f.at), f.folder ? `<span class="lico">${svg(I.right, 12)}</span>` : ''));
  const up = d.rel ? `<div><button class="pjup" data-folder="${esc(d.rel.split('/').slice(0, -1).join('/'))}">Resources</button> <span style="color:var(--text-faint)">/ ${esc(d.rel.split('/').join(' / '))}</span></div>` : '';
  const lost = d.missing ? `<p class="pjnone">Its folder isn’t where it was: ${esc(d.missing)}. It may have been renamed or moved. Put it back, with its name, and everything is here again.</p>` : '';
  const at = document.scrollingElement.scrollTop, focus = document.activeElement && document.activeElement.dataset ? { ...document.activeElement.dataset } : {};
  const T = d.there, off = !!T && !T.on; // someone else's, shared with the user: read-only while their Mac is off
  $('app').innerHTML = head(d.name, null, d.share ? `<button class="ui-button sm" data-view="share">${svg(I.share, 14)}Share${d.share.guests.length ? `<span class="ui-count">${d.share.guests.length}</span>` : ''}</button>` : '', T && (off ? 'Offline' : `${T.from}’s`)) + '<div class="pjbody">'
    + (d.products ? madeSection(d.products) : '')
    + section('pjres', 'Resources', d.items.length, d.missing || off ? '' : button('add', 'Add files'), lost || up + rowsOr(files, d.rel ? 'Nothing in this folder.' : 'No files yet. Drop them here, or add them.'))
    + section('', 'Agents', d.agents.length, T ? '' : button('agent', 'New agent'), rowsOr(d.agents.map((a) => row(`data-agent="${esc(a.id)}"`, `<span class="ui-mark">${esc((a.name.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase())}</span>`, a.name, doing(a), working(a) ? '<span class="ui-caret" role="img" aria-label="Working"></span>' : '')), 'No agents yet.'))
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
    if ((b = q('[data-view]'))) { P.view = b.dataset.view; draw(); document.scrollingElement.scrollTop = 0; return; }
    if (q('#invite')) {
      if (P.inviting) return;
      P.inviting = true; draw();
      try { await call('project-invite', { id: ID }); P.copied = true; setTimeout(() => { P.copied = false; show(); }, 2000); } finally { P.inviting = false; show(); }
      load();
      return;
    }
    if ((b = q('[data-share]'))) {
      const what = b.dataset.share, key = b.dataset.key || '', l = P.d.share.guests, names = what === 'guest' ? l.filter((g) => g.id === key).map((g) => g.name) : l.map((g) => g.name), who = names.length > 2 ? 'Your guests' : names.join(' and ');
      const stays = who ? `${who} can’t open it any more. What the agents did for ${names.length > 2 ? 'them' : who} stays in the project.` : 'What’s on here is forgotten.';
      if (what === 'stop' && !(await ui.confirm(`Stop sharing ${P.d.name}?`, stays, 'Stop sharing'))) return;
      if (what === 'guest' && !(await ui.confirm(`Remove ${who}?`, stays, 'Remove'))) return;
      await call('project-share', { id: ID, what, key, on: b.getAttribute('aria-checked') !== 'true' });
      if (what === 'stop') P.view = ''; else if (what === 'guest') P.view = 'share';
      await load(); return;
    }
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

// Files dropped anywhere on the page go into the folder that shows.
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
let off = null;
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e) || !P.d || (P.d.there && !P.d.there.on)) return;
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

let soon = null;
const later = () => { clearTimeout(soon); soon = setTimeout(load, 150); };
api.on('project', (id) => { if (!id || id === ID) later(); });
api.on('tasks', later);
window.addEventListener('focus', later); // renamed or changed in the Finder meanwhile
document.addEventListener('visibilitychange', () => { if (!document.hidden) later(); });
load();
