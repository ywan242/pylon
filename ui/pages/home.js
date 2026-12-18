'use strict';
// Home is Set up: what Pylon needs on this Mac (shown in the side panel only while something's
// missing). With ?view=apps it's Apps: search, yours, more to get;
// with ?view=conns, Connections: all of them in the table.
let S = null, X = null;

const STATE_WORD = (c) => c.stateNote || (c.state === 'ok' ? 'Ready' : c.state === 'needs' ? 'Needs you' : c.kind === 'ssh' ? 'No session' : 'Not checked yet');
const short = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'; };

const VIEW = { apps: 'apps', conns: 'conns' }[new URLSearchParams(location.search).get('view')] || 'home';
const H = { tab: 'yours', cat: '', q: '' };
const apps = () => (S.conns || []).filter((c) => c.kind === 'app');
const catOf = (a) => (a.isTool ? 'Tools' : a.userApp ? (a.shared ? 'Shared with you' : 'Made by you') : 'Pylon’s');
// The page header (ui-page-head): the title, then on the right at most one primary button. With
// several workspaces it's the workspace's name, and its folder is in the ⋯ menu.
const head = (title, extra, all) => {
  const ws = !all && S.ws && S.ws.list.length > 1 ? S.ws.list.find((w) => w.id === S.ws.cur) : null;
  return `<header class="ui-page-head hhead"><h1>${esc(title || (ws ? ws.name : 'Home'))}${title && ws ? `<span class="hws">in ${esc(ws.name)}</span>` : ''}</h1>${!title && ws ? `<button class="ui-button ui-icon-button sm" data-act="ws-more" data-align="start" aria-label="More" aria-haspopup="menu" aria-expanded="false">${DOTS}</button>` : ''}<span class="ui-spacer"></span>${extra}</header>`;
};
const PLUS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
const DOTS = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/></svg>';
// A connection's or app's icon: the small drawing at 16 to 20px, the full one from 28px.
const iconOf = (c, size) => chipOf(c && size < 28 && c.iconSmall ? Object.assign({}, c, { icon: c.iconSmall }) : c, size);
const waitNote = (a) => (a.state === 'needs' ? a.stateNote || 'Needs you' : '');
const KIND_WORD = { web: 'Website', api: 'API', ssh: 'SSH' };
function card(a, action) {
  const note = waitNote(a);
  return `<div class="ui-card appc${a.kind === 'app' ? ' open' : ''}" ${a.kind === 'app' ? `data-conn="${esc(a.id)}" role="button" tabindex="0"` : ''}>${iconOf(a, 40)}<div class="appcol"><span class="an">${esc(a.name)}</span>${a.about ? `<span class="ab">${esc(a.about)}</span>` : ''}${note ? `<span class="wait"><span class="ui-dot agent"></span>${esc(note)}</span>` : ''}</div>${action}</div>`;
}

function render() {
  if (!S) return;
  if (VIEW === 'apps') return renderApps();
  if (VIEW === 'conns') return renderConns();
  renderSetup();
}
// Set up: what Pylon needs on this Mac, each with its state and one button. The side panel shows
// it only while something's missing (main's setupState); the details stay in Settings.
let U = null;
const SICON = {
  agent: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8l1.5 4.7L14.2 8l-4.7 1.5L8 14.2l-1.5-4.7L1.8 8l4.7-1.5z"/></svg>',
  terminal: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2"/><path d="M4.8 6.2l2 1.8-2 1.8M8.6 10h2.6"/></svg>',
  images: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><circle cx="6" cy="6.3" r="1.2"/><path d="M2.5 12l3.8-3.6 2.7 2.4 2-1.8 2.5 2.4"/></svg>',
  chrome: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.4"/><path d="M8 5.6h5.4M5.9 9.2L3.2 4.6M10.1 9.2L7.4 13.9"/></svg>',
  tools: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.8 2.3a3.2 3.2 0 0 0-3.9 4.1L2.3 10a1.3 1.3 0 0 0 1.8 1.8L7.7 8.2a3.2 3.2 0 0 0 4.1-3.9L10 6.1 8.6 5.7 8.2 4.3z"/></svg>',
};
function renderSetup() {
  let h = head('Set up', '') + '<div class="hbody setup">';
  if (!U) { $('main').innerHTML = h + '<p class="ui-hint">Checking…</p></div>'; return; }
  const st = (ok, words, cls) => `<div class="sust"><span class="ui-dot ${cls || (ok ? 'ok' : 'agent')}"></span>${esc(words)}</div>`;
  const btn = (act, label, primary) => `<button class="ui-button${primary ? ' primary' : ' quiet'} sm" data-act="${act}">${esc(label)}</button>`;
  const item = (k, title, about, body, act) => `<div class="suitem"><span class="suic">${SICON[k]}</span><div class="sutx"><div class="sut">${title}</div><div class="sud">${about}</div>${body}</div><div class="suact">${act || ''}</div></div>`;
  const a = U.agent, def = a.agents.find((x) => x.isDefault) || a.agents[0];
  const agents = '<div class="subs">' + a.agents.map((x) => `<div class="sub"><span class="ui-dot ${x.signedIn ? 'ok' : x.found ? 'agent' : 'off'}"></span>${esc(x.name)}<span>${x.signedIn ? ' · signed in' : x.found ? ' · not signed in' : ' · not installed'}${x.isDefault ? ' · runs new tasks' : ''}</span></div>`).join('') + '</div>';
  const im = U.images, via = im.openai.signedIn ? 'OpenAI, through Codex' : im.nanobanana.signedIn ? 'Nano Banana, through Antigravity' : '';
  const t = U.tools;
  const done = 5 - U.needs - (U.chrome.ok ? 0 : 1);
  h += `<p class="lead">${U.needs ? 'What Pylon needs on this Mac.' : 'Everything Pylon needs is set up.'}</p>`
    + `<div class="suprog"><div class="subar"><i style="width:${Math.round(done / 5 * 100)}%"></i></div>${done} of 5 done</div>`
    + '<div class="sugroup">'
    + item('agent', 'Coding agent', 'The agent that runs your tasks.', agents + (a.ok ? '' : st(false, `${def.name} ${def.found ? 'isn’t signed in' : 'isn’t installed'}`)), btn('agent', a.ok ? 'Settings' : def.found ? 'Sign in' : 'Install', !a.ok))
    + item('terminal', 'Your terminal', 'Lets agents in Terminal, Claude Code or Codex use Pylon with <code>pyl</code>.', st(U.terminal.ok, U.terminal.ok ? 'Connected' : U.terminal.other ? `pyl goes to another Pylon (${U.terminal.other})` : U.terminal.taken ? 'Another pyl is on your PATH' : 'Not connected'), U.terminal.ok ? '' : btn('terminal', U.terminal.other ? 'Use this Pylon' : U.terminal.taken ? 'Settings' : 'Connect', true))
    + item('images', 'Images', 'Agents make pictures through your Codex or Antigravity sign-in. No keys.', st(im.ok, via || 'Needs Codex or Antigravity, signed in'), btn('images', im.ok ? 'Settings' : 'Set up', !im.ok))
    + item('chrome', 'Sign in with Chrome', 'For sites that refuse Pylon’s browser: you sign in in Chrome, Pylon brings it over.', st(U.chrome.ok, U.chrome.ok ? `${U.chrome.name} found` : U.chrome.blocked ? `macOS blocks it: turn on ${U.chrome.app} in Full Disk Access` : 'No Chrome found: sign-ins happen in Pylon', U.chrome.ok ? 'ok' : U.chrome.blocked ? 'agent' : 'off'), U.chrome.blocked ? btn('privacy', 'Open Settings', true) : '')
    + item('tools', 'Tools', 'Commands agents use on this Mac. Agents add the ones they install.', st(t.ok, t.busy ? 'Installing…' : t.ok ? `${t.installed} installed` : `${t.missing.length} missing: ${t.missing.join(', ')}`), (t.ok || t.busy ? '' : btn('tools', 'Install all', true)) + btn('tools-show', 'Show'))
    + '</div>'
    + '<p class="ui-hint sumore">Models, approval and the rest are in <a href="#" data-act="settings">Settings</a>.</p></div>';
  $('main').innerHTML = h;
}

/* ---------- Connections (?view=conns) ----------
   Every connection, as the side panel used to list them: a website and its APIs are one service, a
   row that opens to show them; in the order picked (Sort and group), grouped by provider or kind. */
const PROVIDERS = [[/(^|\.)(aws\.amazon\.com|amazonaws\.com)$/, 'AWS'], [/(^|\.)(google\.com|googleapis\.com|gmail\.com)$/, 'Google'], [/(^|\.)(github\.com|githubusercontent\.com)$/, 'GitHub'], [/(^|\.)(microsoft\.com|live\.com|office\.com|azure\.com)$/, 'Microsoft']];
function providerOf(x) {
  if (x.kind === 'ssh') return 'Servers';
  const h = x.site || '';
  for (const [re, name] of PROVIDERS) if (re.test(h)) return name;
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/.test(h) || /\.localhost$/.test(h)) return 'On this Mac';
  if (/^\d+(\.\d+){3}$/.test(h)) return h;
  const parts = h.split('.');
  const base = parts.length > 2 && /^(co|com|org|net|gov|ac)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2] || h;
  return base ? base[0].toUpperCase() + base.slice(1) : 'Other';
}
const KIND_GROUP = { web: 'Websites', api: 'APIs', ssh: 'Servers' };
function ordered(list, p) {
  const by = { name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }), newest: (a, b) => (b.created || 0) - (a.created || 0), used: (a, b) => (b.usedAt || 0) - (a.usedAt || 0) || (b.created || 0) - (a.created || 0) }[p.sideSort];
  let out = list.map((x, i) => Object.assign({}, x, { i }));
  if (by) out.sort((a, b) => by(a, b) || a.i - b.i);
  if (!p.sideGroup || p.sideGroup === 'none') return out;
  for (const x of out) x.grp = p.sideGroup === 'kind' ? KIND_GROUP[x.kind] || 'Other' : providerOf(x);
  // A provider with only one connection goes under Other; groups in the order of their first member.
  if (p.sideGroup === 'provider') {
    const n = {};
    for (const x of out) n[x.grp] = (n[x.grp] || 0) + 1;
    for (const x of out) if (n[x.grp] === 1 && x.kind !== 'ssh') x.grp = 'Other';
  }
  const rank = {};
  out.forEach((x, i) => { x.j = i; if (!(x.grp in rank)) rank[x.grp] = x.grp === 'Other' ? 1e5 : i; });
  return out.sort((a, b) => rank[a.grp] - rank[b.grp] || a.j - b.j);
}
const LOOSE = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-dasharray="2 1.6" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg>';
const CHEV = '<svg class="chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.75 5 6.25l2.5-2.5"/></svg>';
const SORT = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5v11M2 11l2.5 2.5L7 11M11.5 13.5v-11M9 5l2.5-2.5L14 5"/></svg>';
// The workspaces a connection is in: a letter each, filled when it's in, dashed when not; a click
// adds or takes it out. Only with more than one workspace.
const WS_COLORS = ['#3B6FD8', '#1F8A5B', '#7A4E9C', '#B5602B', '#2C6E91', '#9C4E6A', '#5A6B2F', '#4E5A9C'];
const wsList = () => (S.ws ? S.ws.list : []);
function wsChips(members) {
  if (wsList().length < 2) return '';
  const ids = members.map((m) => m.id).join(' ');
  return `<span class="wsc">${wsList().map((w, i) => {
    const on = members.every((m) => (m.ws || []).includes(w.id));
    return `<button class="wsb${on ? ' on' : ''}" data-wst="${esc(w.id)}" data-wids="${esc(ids)}" style="${on ? `background:${WS_COLORS[i % WS_COLORS.length]}` : ''}" title="${esc(on ? `In ${w.name}: click to take it out` : `Add to ${w.name}`)}" aria-pressed="${on}" aria-label="${esc(w.name)}">${esc((w.name[0] || '?').toUpperCase())}</button>`;
  }).join('')}</span>`;
}
async function toggleWs(b) {
  const ws = b.dataset.wst, ids = b.dataset.wids.split(' '), on = !b.classList.contains('on');
  const c = S.conns.filter((x) => ids.includes(x.id));
  if (!on && c.some((x) => (x.ws || []).length < 2 && (x.ws || []).includes(ws))) { toast('A connection is in at least one workspace.'); return; }
  for (const id of ids) await call('conn-ws', { id, ws, on });
}
function connRowHtml(c, sub) {
  const r = X ? X.rows.find((x) => x.id === c.id) : null;
  const st = c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'agent' : 'off';
  const where = r ? r.where.replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
  return `<div class="crow${sub ? ' sub' : ''}${st === 'off' && c.kind === 'ssh' ? ' dimrow' : ''}${SEL.has(c.id) ? ' picked' : ''}" data-conn="${esc(c.id)}" role="button" tabindex="0">
    ${pickBox([c.id], c.name)}${iconOf(c, 18)}<span class="nm">${esc(c.name)}</span>${c.working ? '<span class="ui-caret" title="In use by a task"></span>' : ''}<span class="ckind">${esc(KIND_WORD[c.kind] || c.kind)}</span><span class="where">${esc(where)}</span>
    <span class="ui-spacer"></span>${r && r.lastAt ? `<span class="used" title="Last used">${esc(short(r.lastAt))}</span>` : ''}<span class="stt"><span class="ui-dot ${st}"></span>${esc(STATE_WORD(c))}</span>${wsChips([c])}</div>`;
}
function renderConns() {
  const p = S.prefs || {};
  // All of them, or one workspace's (its ⋯ › Connections in the side panel opens that tab).
  const all = S.conns.filter((x) => x.kind !== 'app'), F = S.connsWs || '';
  const c = ordered(all.filter((x) => !F || (x.ws || []).includes(F)), p);
  const grouped = p.sideGroup && p.sideGroup !== 'none';
  // A website and its APIs: one unit (not when grouped by kind, which keeps them apart).
  const svcs = p.sideGroup === 'kind' ? {} : S.svcs || {};
  const units = [], seen = new Set();
  for (const x of c) {
    if (!svcs[x.svc]) { units.push(x); continue; }
    if (seen.has(x.svc)) continue;
    seen.add(x.svc);
    const m = c.filter((y) => y.svc === x.svc);
    units.push({ svc: x.svc, name: svcs[x.svc], grp: x.grp, members: m.filter((y) => y.kind === 'api').concat(m.filter((y) => y.kind !== 'api')) });
  }
  let last = null;
  const rows = units.map((u) => {
    const gh = grouped && u.grp !== last ? `<div class="cgrp">${esc(u.grp)}</div>` : '';
    last = u.grp;
    if (!u.members) return gh + connRowHtml(u);
    const isOpen = !!(p.svcOpen || {})[u.svc];
    const lead = u.members.find((m) => m.kind === 'web') || u.members[0];
    const needs = u.members.find((m) => m.state === 'needs');
    const st = needs ? 'agent' : u.members.every((m) => m.state === 'ok') ? 'ok' : 'off';
    const kinds = [...new Set(u.members.map((m) => KIND_WORD[m.kind] || m.kind))].join(' + ');
    const ids = u.members.map((m) => m.id);
    return gh + `<div class="crow svc${ids.every((id) => SEL.has(id)) ? ' picked' : ''}" data-svc="${esc(u.svc)}" data-ids="${esc(ids.join(' '))}" role="button" tabindex="0" aria-expanded="${isOpen}">${pickBox(ids, u.name)}${iconOf(lead, 18)}<span class="nm">${esc(u.name)}</span>${u.members.some((m) => m.working) ? '<span class="ui-caret" title="In use by a task"></span>' : ''}<span class="ckind">${esc(kinds)}</span><span class="ccount">${u.members.length}</span>${CHEV}`
      + `<span class="ui-spacer"></span><span class="stt"><span class="ui-dot ${st}"></span>${esc(needs ? STATE_WORD(needs) : st === 'ok' ? 'Ready' : '')}</span>${wsChips(u.members)}</div>`
      + (isOpen ? u.members.map((m) => connRowHtml(m, true)).join('') : '');
  }).join('');
  const needs = c.filter((x) => x.state === 'needs').length;
  const count = c.length ? `${c.length} connection${c.length === 1 ? '' : 's'}${needs ? ` · ${needs} need${needs === 1 ? 's' : ''} you` : ''}` : '';
  ORDER = c.map((x) => x.id);
  for (const id of [...SEL]) if (!ORDER.includes(id)) SEL.delete(id);
  const bar = SEL.size ? `<div class="pickbar"><b>${SEL.size} selected</b><button class="ui-button sm" data-act="pick-add" data-align="start" aria-haspopup="menu" aria-expanded="false">Add to${CHEVRON}</button>${S.connsWs ? `<button class="ui-button sm" data-act="pick-move" data-align="start" aria-haspopup="menu" aria-expanded="false">Move to${CHEVRON}</button>` : ''}<span class="ui-spacer"></span>${SEL.size < ORDER.length ? '<button class="ui-button quiet sm" data-act="pick-all">Select all</button>' : ''}<button class="ui-button quiet sm" data-act="pick-done">Done</button></div>`
    : count ? `<div class="ui-section-head"><span class="ui-count">${count}</span></div>` : '';
  paint(head('Connections', `<button class="ui-button" data-act="order" aria-haspopup="menu" aria-expanded="false" aria-label="Sort and group">${SORT}Sort and group</button><button class="ui-button primary" data-act="add">${PLUS}Add</button>`, true)
    + `<div class="hbody">${wsList().length > 1 ? `<div class="abar"><div class="ui-seg" role="tablist">${[['', 'All', all.length]].concat(wsList().map((w) => [w.id, w.name, all.filter((x) => (x.ws || []).includes(w.id)).length])).map(([k, l, n]) => `<button role="tab" aria-selected="${F === k}" class="${F === k ? 'on' : ''}" data-cws="${esc(k)}">${esc(l)} <span class="n">${n}</span></button>`).join('')}</div></div>` : ''}<section class="ui-section">${bar}`
    + (c.length ? `<div class="ui-rows conns${SEL.size ? ' picking' : ''}">${rows}</div>` : `<p class="ui-hint">${F && all.length ? `None in ${esc(wsName(F))} yet. Click its letter on a connection under All to add it.` : 'No connections yet.'}</p>`) + '</section>'
    // Tabs on sites with no connection: one row, below the connections, that opens them.
    + (S.looseCount ? `<section class="ui-section"><div class="ui-rows conns"><div class="crow" data-act="loose" role="button" tabindex="0"><span class="lico">${LOOSE}</span><span class="nm">Not connected</span><span class="ckind">Pages on sites with no connection</span><span class="ui-spacer"></span><span class="ccount">${S.looseCount}</span></div></div></section>` : '')
    + '</div>');
}
// Picking connections (a box on each row, ⌘- and ⇧-click, or right-click) to add or move them to
// another workspace, as the side panel did.
const SEL = new Set();
let ORDER = [], anchor = '';
const pickBox = (ids, name) => `<input type="checkbox" class="ui-check cpick" data-pick="${esc(ids.join(' '))}"${ids.every((id) => SEL.has(id)) ? ' checked' : ''} aria-label="Select ${esc(name)}" tabindex="-1">`;
function pick(ids, e) {
  if (e && e.shiftKey && anchor && ORDER.includes(anchor)) {
    const at = ORDER.indexOf(anchor), to = Math.max(...ids.map((id) => ORDER.indexOf(id))), from = Math.min(...ids.map((id) => ORDER.indexOf(id)));
    ORDER.slice(Math.min(at, from), Math.max(at, to) + 1).forEach((id) => SEL.add(id));
  } else if (ids.every((id) => SEL.has(id))) ids.forEach((id) => SEL.delete(id));
  else ids.forEach((id) => SEL.add(id));
  anchor = ids[0];
  render();
}
const wsName = (id) => ((S.ws && S.ws.list.find((w) => w.id === id)) || { name: id }).name;
const pickedLabel = (ids) => (ids.length === 1 ? (S.conns.find((c) => c.id === ids[0]) || { name: ids[0] }).name : `${ids.length} connections`);
// The other workspaces, for Add to and Move to; with none, a way to make one.
function wsItems(add) {
  const ids = [...SEL], here = S.connsWs || '';
  const others = S.ws ? S.ws.list.filter((w) => w.id !== here) : [];
  if (!others.length) return [{ id: 'new', label: 'New workspace…' }];
  return others.map((w) => {
    const there = add && ids.every((id) => ((S.conns.find((c) => c.id === id) || {}).ws || []).includes(w.id));
    return { id: w.id, label: w.name, hint: there ? 'Already there' : '', disabled: there };
  });
}
async function addTo(to) {
  const ids = [...SEL];
  const r = await call('conns-ws', { ids, add: [to] });
  SEL.clear(); render();
  if (!r.added.length) { toast(`${ids.length === 1 ? pickedLabel(ids) + ' is' : 'They’re'} already in ${wsName(to)}.`); return; }
  toast(`Added ${pickedLabel(r.added)} to ${wsName(to)}`, { action: 'Undo', run: () => call('conns-ws', { ids: r.added, remove: [to] }) });
}
async function moveTo(to) {
  const ids = [...SEL], from = S.connsWs, label = pickedLabel(ids), one = ids.length === 1;
  const check = await call('conns-ws-check', { ids, from }).catch(() => ({ breaks: [] }));
  if (check.breaks.length && !await ui.confirm(`Move ${label} to ${wsName(to)}?`,
    `${one ? 'It leaves' : 'They leave'} ${wsName(from)}. There, these stop working until you add ${one ? 'it' : 'them'} back: ${check.breaks.map((b) => `${b.name} (${b.what})`).join('; ')}.`, 'Move')) return;
  const r = await call('conns-ws', { ids, add: [to], remove: [from] });
  SEL.clear(); render();
  toast(`Moved ${label} to ${wsName(to)}`, { action: 'Undo', run: async () => { await call('conns-ws', { ids: r.removed, add: [from] }); await call('conns-ws', { ids: r.added, remove: [to] }); } });
}
function wsMenu(anchorEl, add) {
  popMenu(anchorEl, wsItems(add), (id) => { if (id === 'new') call('settings', 'workspaces'); else if (add) addTo(id); else moveTo(id); });
}
const rowIds = (row) => (row.dataset.ids ? row.dataset.ids.split(' ') : [row.dataset.conn]);
document.addEventListener('contextmenu', (e) => {
  const row = VIEW === 'conns' && e.target.closest('.conns [data-conn], .conns [data-ids]');
  if (!row) return;
  e.preventDefault();
  const ids = rowIds(row);
  if (!ids.every((id) => SEL.has(id))) { SEL.clear(); ids.forEach((id) => SEL.add(id)); anchor = ids[0]; render(); }
  const el = document.querySelector(`.conns [data-conn="${CSS.escape(ids[0])}"], .conns [data-ids="${CSS.escape(ids.join(' '))}"]`);
  const items = wsItems(true);
  if (items[0].id === 'new') { popMenu(el, items, () => call('settings', 'workspaces')); return; }
  popMenu(el, items.map((x) => Object.assign({}, x, { id: 'add:' + x.id, label: 'Add to ' + x.label })).concat(S.connsWs ? [{ sep: true }].concat(wsItems(false).map((x) => ({ id: 'move:' + x.id, label: 'Move to ' + x.label }))) : []),
    (id) => { const [k, w] = id.split(':'); if (k === 'add') addTo(w); else moveTo(w); });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && SEL.size && VIEW === 'conns') { SEL.clear(); render(); } });

// A tool: an app with no page, used by agents through pyl. Listed with your apps, not pinned.
const toolCard = (t) => `<div class="ui-card appc tool">${iconOf(t, 40)}<div class="appcol"><span class="an">${esc(t.name)} <span class="ui-badge">Tool</span></span>${t.about ? `<span class="ab">${esc(t.about)}</span>` : ''}<span class="ab mono">Agents use it: pyl ${esc(t.cmd)}</span></div></div>`;
// Apps: yours (and tools), and more to get.
function renderApps() {
  const more = (X && X.apps) || [];
  if (H.tab === 'more' && !more.length) H.tab = 'yours';
  const tools = (S.tools || []).map((t) => Object.assign({ isTool: true }, t));
  const list = H.tab === 'more' ? more : apps().concat(tools);
  const cats = [...new Set(list.map((a) => (H.tab === 'more' ? a.cat : catOf(a))).filter(Boolean))];
  if (H.cat && !cats.includes(H.cat)) H.cat = '';
  const q = H.q.trim().toLowerCase();
  const shown = list.filter((a) => (!H.cat || (H.tab === 'more' ? a.cat : catOf(a)) === H.cat) && (!q || (a.name + ' ' + (a.about || '')).toLowerCase().includes(q)));
  let h = appsHead(more);
  if (cats.length > 1) h += `<div class="abar"><div class="ui-tabs cats">${[''].concat(cats).map((c) => `<button class="${H.cat === c ? 'on' : ''}" aria-pressed="${H.cat === c}" data-cat="${esc(c)}">${esc(c || 'All')}</button>`).join('')}</div></div>`;
  h += shown.length ? `<div class="agrid">${shown.map((a) => (H.tab === 'more'
    ? card(a, `<button class="ui-button sm" data-app="${esc(a.id)}">Get</button>`)
    : a.isTool ? toolCard(a)
    : card(a, ''))).join('')}</div>`
    : `<div class="ui-empty"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/></svg><h2>${q ? 'No apps match' : 'No apps yet'}</h2>${q ? '<p>Try other words.</p>' : ''}</div>`;
  paint(h + '</div>');
}
// The header (search) and the tabs: Yours, Get more. An app is made or changed in a task, as
// anything else is: there's no builder of its own.
function appsHead(more) {
  const tabs = [['yours', 'Yours', apps().length + (S.tools || []).length]].concat(more.length ? [['more', 'Get more', more.length]] : []);
  return head('Apps', `<label class="ui-search"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L13.5 13.5"/></svg><input class="ui-field" id="aq" type="search" placeholder="Search apps" aria-label="Search apps" value="${esc(H.q)}" autocomplete="off" spellcheck="false"></label>`)
    + `<div class="hbody">${tabs.length > 1 ? `<div class="abar"><div class="ui-seg" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${H.tab === k}" class="${H.tab === k ? 'on' : ''}" data-tab="${k}">${l} <span class="n">${n}</span></button>`).join('')}</div></div>` : ''}`;
}
// Only when something changed: the keyboard stays on the row it's on, and hover doesn't flicker.
let painted = '';
function paint(h) {
  if (painted === h) return;
  painted = h;
  const had = document.activeElement && document.activeElement.id === 'aq';
  $('main').innerHTML = h;
  if (had && $('aq')) { const i = $('aq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.matches('.crow, .appc[data-conn]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('input', (e) => { if (e.target.id === 'aq') { H.q = e.target.value; renderApps(); } });
document.addEventListener('click', (e) => {
  const ap = e.target.closest('[data-app]');
  if (ap) { call('app-add', ap.dataset.app); return; }
  const tb = e.target.closest('[data-tab]');
  if (tb) { H.tab = tb.dataset.tab; H.cat = ''; render(); return; }
  const ct = e.target.closest('[data-cat]');
  if (ct) { H.cat = ct.dataset.cat; render(); return; }
  const wb = e.target.closest('[data-wst]');
  if (wb) { e.stopPropagation(); toggleWs(wb).catch((er) => toast(er.message || String(er))); return; }
  const cw = e.target.closest('[data-cws]');
  if (cw) { SEL.clear(); call('conns-filter', cw.dataset.cws); return; }
  const pb = e.target.closest('[data-pick]');
  if (pb) { e.preventDefault(); pick(pb.dataset.pick.split(' '), e); return; }
  // While picking (or with ⌘ or ⇧), a click on a row picks it rather than opening it.
  const pr = VIEW === 'conns' && (SEL.size || e.metaKey || e.shiftKey) && e.target.closest('.conns [data-conn], .conns [data-ids]');
  if (pr) { pick(rowIds(pr), e); return; }
  if (VIEW === 'conns') {
    const pa = e.target.closest('[data-act^="pick-"]');
    if (pa) {
      const a = pa.dataset.act;
      if (a === 'pick-add' || a === 'pick-move') wsMenu(pa, a === 'pick-add');
      else if (a === 'pick-all') { ORDER.forEach((id) => SEL.add(id)); render(); }
      else { SEL.clear(); render(); }
      return;
    }
  }
  const sv = e.target.closest('[data-svc]');
  if (sv) { call('svc-open', { svc: sv.dataset.svc, open: sv.getAttribute('aria-expanded') !== 'true' }).then((pr) => { S.prefs = pr; render(); }); return; }
  const c = e.target.closest('[data-conn]');
  if (c) { call('open-conn', c.dataset.conn); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'add') call('add-conn', {});
  if (act === 'ws-more') popMenu(b, [{ id: 'reveal', label: 'Show in Finder' }], () => call('ws-reveal', S.ws.cur));
  if (act === 'agent') call('settings', 'agents');
  if (act === 'terminal') { if (U && U.terminal.taken && !U.terminal.other) call('settings', 'cli'); else { b.disabled = true; call('cli-install', { replace: !!(U && U.terminal.other) }).then((i) => { if (!i || !i.onPath) call('settings', 'cli'); }).catch(() => call('settings', 'cli')); } }
  if (act === 'images') call('settings', 'images');
  if (act === 'privacy') call('open-privacy');
  if (act === 'tools') { b.disabled = true; call('setup-install-all'); }
  if (act === 'tools-show') call('settings', 'setup');
  if (act === 'settings') { e.preventDefault(); call('settings', ''); }
  if (act === 'allapps') call('show-src', 'allapps');
  if (act === 'allconns') call('show-src', 'allconns');
  if (act === 'loose') call('show-src', 'loose');
  if (act === 'order') {
    const p = S.prefs || {}, sort = p.sideSort || 'added', group = p.sideGroup || 'none';
    popMenu(b, [['sort:added', 'Date added'], ['sort:name', 'Name'], ['sort:newest', 'Newest first'], ['sort:used', 'Recently used']].map(([id, l]) => ({ id, label: 'Sort by ' + l.toLowerCase(), hint: sort === id.slice(5) ? '✓' : '' }))
      .concat([{ sep: true }], [['group:none', 'No groups'], ['group:provider', 'Group by provider'], ['group:kind', 'Group by kind']].map(([id, l]) => ({ id, label: l, hint: group === id.slice(6) ? '✓' : '' }))),
    (id) => { const [k, v] = id.split(':'); call('conns-order', { [k]: v }).then((pr) => { S.prefs = pr; render(); }); });
  }
});
// Apps shown: typing searches.
const toSearch = () => { if ($('aq') && (!document.activeElement || document.activeElement === document.body)) $('aq').focus(); };
window.addEventListener('focus', toSearch);
let soon = null, lastX = 0;
// The table's extra facts, again after changes: at most every few seconds while agents work.
const refresh = () => { clearTimeout(soon); soon = setTimeout(async () => { lastX = Date.now(); X = await call('home-extra'); render(); }, Math.max(300, 4000 - (Date.now() - lastX))); };
api.on('pyl', (st) => { S = st; render(); refresh(); });
api.on('memo', refresh);
api.on('tasks', refresh);
api.on('setupstate', (u) => { U = u; if (VIEW === 'home') render(); });
(async () => { S = await call('home'); render(); if (document.hasFocus()) toSearch(); X = await call('home-extra'); render(); })();
if (VIEW === 'home') call('setup-state').then((u) => { U = u; render(); }).catch(() => {});
