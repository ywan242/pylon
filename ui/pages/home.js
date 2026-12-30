'use strict';
// With ?view=apps it's Apps: Pylon's and the ones made for you, each with what's in it; with
// ?view=conns, Connections: all of them in the table; with ?view=needs, Needs you: everything that
// waits for you, in every workspace, to answer right there, and what came of all that did before.
let S = null;

const STATE_WORD = (c) => c.stateNote || (c.state === 'ok' ? 'Ready' : c.state === 'needs' ? 'Needs you' : c.kind === 'ssh' ? 'No session' : 'Not checked yet');

const VIEW = { apps: 'apps', needs: 'needs' }[new URLSearchParams(location.search).get('view')] || 'conns';
const H = { q: '' };
const apps = () => (S.conns || []).filter((c) => c.kind === 'app');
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

function render() {
  if (!S) return;
  if (VIEW === 'needs') return renderNeeds();
  if (VIEW === 'apps') return renderApps();
  if (!DRAG) renderConns();
}
/* Needs you: what waits now, each card with whose it is, newest first; answered, one says what you chose for two
   seconds, then goes (one that was taken back just goes). Under them what came of those before, by day: some at
   a time, more as it's scrolled. Each of the two is drawn only when it changed. */
let N = null, nAsk = 0;
const HELD = new Map(); // answered a moment ago: key → { c, i, said }
const PAST = { list: [], more: false, newest: '', busy: false, again: false, ver: 0, drawn: '', got: null };
const PART = 50;
const dayAt = (at) => { const d = (Date.now() - at) / 86400000; return d < 1 ? ago(at) : new Date(at).toLocaleDateString('en-US', d < 6 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }); };
async function loadNeeds() {
  if (VIEW !== 'needs') return;
  const no = ++nAsk, first = !N, [r] = await Promise.all([call('needs-list').catch(() => null), PAST.got || (PAST.got = loadPast())]);
  if (!r || no !== nAsk) return;
  const there = new Set(r.list.map(needKey)), went = (N || []).some((c) => !there.has(needKey(c)));
  (N || []).forEach((c, i) => {
    const k = needKey(c), said = r.said[k];
    if (there.has(k) || HELD.has(k) || !said) return;
    HELD.set(k, { c, i, said });
    setTimeout(() => { HELD.delete(k); renderNeeds(); }, 2000);
  });
  N = r.list; nIcons = r.icons || {};
  renderNeeds();
  if (went || r.past !== PAST.newest) { PAST.newest = r.past; if (!first) loadPast().then(renderNeeds); }
}
// The newest of the history, before those that are here; older: the ones after them.
async function loadPast(older) {
  if (PAST.busy) { if (!older) PAST.again = true; return; }
  PAST.busy = true;
  try {
    const last = older && PAST.list[PAST.list.length - 1], r = await call('needs-past', { before: last ? last.id : '', n: PART }).catch(() => null);
    if (!r) return;
    const ids = new Set(r.list.map((e) => e.id));
    if (last) { PAST.list = PAST.list.filter((e) => !ids.has(e.id)).concat(r.list); PAST.more = r.more; } else {
      // The rest goes on after the last of these. (By when it ended too: one that ended again has moved up. Not here:
      // more came than one part, so those that are here may not be the next.)
      const end = r.list[r.list.length - 1], at = end ? PAST.list.findIndex((e) => e.id === end.id && e.end.at === end.end.at) : -1, rest = at < 0 || !r.more ? [] : PAST.list.slice(at + 1).filter((e) => !ids.has(e.id));
      PAST.list = r.list.concat(rest); PAST.more = rest.length ? PAST.more : r.more;
    }
    PAST.ver++;
  } finally { PAST.busy = false; }
  if (PAST.again) { PAST.again = false; await loadPast(); }
}
// Near the end of what's here: the next part.
function pastMore() {
  const el = document.documentElement;
  if (!N || !PAST.more || PAST.busy || el.scrollHeight - el.scrollTop - el.clientHeight > 1200) return;
  loadPast(true).then(() => { renderNeeds(); });
}
const pastDay = (at) => {
  const d = new Date(at), n = new Date(), k = Math.round((new Date(n).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  return k <= 0 ? 'Today' : k === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', k < 7 ? { weekday: 'long' } : Object.assign({ day: 'numeric', month: 'long' }, d.getFullYear() === n.getFullYear() ? {} : { year: 'numeric' }));
};
// What came of one, in a few words: what was picked or written, else how it ended. (What isn't kept, a password say, isn't here either.)
const PAST_SAID = { 'It took this back': 'Taken back', 'You signed in': 'Signed in', 'You saved the key': 'Key saved', 'You said yes to paying': 'You said yes', 'You wrote to it instead': 'You wrote instead' };
function cameOf(e) {
  const x = e.end, own = x.wrote ? `“${x.wrote}”` : '', by = e.k === 'approve' && (e.opts || []).find((o) => o.v === x.choice);
  if (e.k === 'question' && !x.hidden && !x.how && ((x.picked || []).length || own)) return (x.picked || []).concat(own || []).join(', ');
  return by && !x.how ? by.label : PAST_SAID[x.said] || String(x.said || '').replace(/^You chose /, '');
}
function pastRow(e) {
  const q = e.title.slice(0, 300), a = cameOf(e).slice(0, 300), t = new Date(e.end.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const inner = `<span class="q">${esc(q)}</span><span class="a${e.end.did && e.end.how !== 'wrote' ? '' : ' no'}">${esc(a)}</span><span class="hw">${esc(e.name)}</span><time>${esc(t)}</time>`, tip = esc(`${q}\n${a}`);
  return e.gone ? `<div class="nhr" title="${tip}\nIts conversation is gone">${inner}</div>` : `<button type="button" class="nhr" data-past="${esc(e.id)}" title="${tip}">${inner}</button>`;
}
// A card as its row knows it. (Those of a page an agent waits on all have one number: by when it came too.)
const rowKey = (c) => needKey(c) + (c.q === 'needs' ? ` ${c.at}` : '');
function pastHtml(on) {
  let h = '', day = '';
  for (const e of PAST.list) {
    if (on.has(rowKey(e))) continue; // (its card is still there)
    const d = pastDay(e.end.at);
    if (d !== day) { h += `${day ? '</section>' : ''}<section><h2>${esc(d)}</h2>`; day = d; }
    h += pastRow(e);
  }
  return h + (day ? '</section>' : '');
}
const NFLAG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14V2.6M4 3.2c2.7-1.2 5 1.2 8.5 0v5.6c-3.5 1.2-5.8-1.2-8.5 0"/></svg>';
function renderNeeds() {
  if (!N) return;
  const l = N.map((c) => ({ c })), was = ownAt();
  for (const h of [...HELD.values()].sort((a, b) => a.i - b.i)) l.splice(h.i, 0, h);
  if (!$('nnow')) {
    document.documentElement.classList.add('needspage');
    $('main').innerHTML = head('Needs you', '', true) + '<div class="hbody needs"><div id="nnow"></div><div id="npast" class="nh"></div></div>';
  }
  const on = new Set(l.map(({ c }) => rowKey(c))), key = `${PAST.ver} ${new Date().toDateString()} ${[...on].join(' ')}`;
  if (key !== PAST.drawn) { PAST.drawn = key; patch($('npast'), pastHtml(on)); }
  patch($('nnow'), l.map(({ c, said }) => `<section class="nyi" data-key="${esc(needKey(c))}"><div class="nyh"><span class="ui-mark">${esc((c.name.trim()[0] || '?').toUpperCase())}</span><button class="nyn" data-open="${esc(c.task)}" title="Open the conversation">${esc(c.name)}</button><i>${esc(c.ws)}</i><time>${esc(dayAt(c.at))}</time></div>${needCard(c, { said })}</section>`).join('')
    || ($('npast').firstChild ? '<p class="nh0">Nothing needs you now.</p>' : `<div class="ui-empty page">${NFLAG}<h2>Nothing needs you</h2><p>What your agents ask you shows up here.</p></div>`));
  ownFill(was);
  largeStays();
  pastMore();
}

/* ---------- Connections (?view=conns) ----------
   Every connection: what needs you first, then everything else, the latest used first. A website and
   its APIs are one row that opens to show them. The workspace picker shows one workspace's. */
// The order is made when the page opens and kept while it's on screen (agents use connections all
// the time, and a row shouldn't move under the pointer); a new one goes on top.
let RANK = null, TOP = 0;
function ordered(list) {
  if (!RANK) RANK = new Map(list.slice().sort((a, b) => (b.usedAt || b.created || 0) - (a.usedAt || a.created || 0)).map((c, i) => [c.id, i]));
  for (const c of list) if (!RANK.has(c.id)) RANK.set(c.id, --TOP);
  return list.slice().sort((a, b) => RANK.get(a.id) - RANK.get(b.id));
}
const LOOSE = '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-dasharray="2 1.6" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg>';
const CHEV = '<svg class="chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.75 5 6.25l2.5-2.5"/></svg>';
const wsList = () => (S.ws ? S.ws.list : []);
// The workspaces a row's connections are in, by name; a click changes them. Only with more than one.
function wsNames(members) {
  const all = wsList();
  if (all.length < 2) return '';
  const on = all.filter((w) => members.some((m) => (m.ws || []).includes(w.id)));
  const words = on.length === all.length ? 'All workspaces' : on.map((w) => w.name).join(', ');
  return `<button class="cws" data-wids="${esc(members.map((m) => m.id).join(' '))}" data-align="start" aria-haspopup="menu" aria-expanded="false" title="${esc(words)}"><span>${esc(words)}</span>${CHEVRON}</button>`;
}
function wsPick(b) {
  const ids = b.dataset.wids.split(' '), c = S.conns.filter((x) => ids.includes(x.id));
  const inAll = (w) => c.every((x) => (x.ws || []).includes(w));
  popMenu(b, wsList().map((w) => ({ id: w.id, label: w.name, hint: inAll(w.id) ? '✓' : '' })), async (w) => {
    const on = !inAll(w);
    if (!on && c.some((x) => (x.ws || []).length < 2)) { toast('A connection is in at least one workspace.'); return; }
    try { for (const id of ids) await call('conn-ws', { id, ws: w, on }); } catch (e) { /* shown */ }
  });
}
// What to say of one's state, in two or three words, and the button that goes with it.
const SHORT = [[/^Needs you to sign in$/, 'Not signed in'], [/^Token refused/, 'Token refused'], [/^Client ID or secret refused$/, 'Key refused'], [/driving its tab/, 'You’re driving']];
function stateOf(c) {
  const s = c.setup;
  const b = (act, label) => `<button class="ui-button sm" data-go="${act}" data-id="${esc(c.id)}">${label}</button>`;
  if (s && s.state === 'running') return { mark: '<span class="ui-caret"></span>', words: s.agent ? `${s.who} is setting it up` : 'Setting up', btn: '' };
  const dot = (k) => `<span class="ui-dot ${k}"></span>`;
  if (s && s.state === 'needs') {
    const q = s.ask || {};
    const [words, label] = q.question ? ['Has a question', 'Answer'] : q.why === 'sign-in' ? ['Not signed in', 'Sign in'] : ['Waits for you', 'Open'];
    return { mark: dot('agent'), words, btn: b('talk', label) };
  }
  if (s && s.state === 'stopped' && (s.list || (!s.was && c.state !== 'ok'))) return { mark: dot('agent'), words: s.short || 'Not finished', title: s.problem, btn: b('again', 'Retry') };
  if (s && s.state === 'ready' && !c.state) return { mark: dot('ok'), words: 'Ready', btn: '' }; // it works as it is, signed in or not
  const word = STATE_WORD(c), m = SHORT.find(([re]) => re.test(word));
  return { mark: dot(c.state === 'ok' ? 'ok' : c.state === 'needs' && c.need ? 'agent' : 'off'), words: m ? m[1] : word,
    btn: c.state !== 'needs' ? '' : c.kind === 'web' ? b('open', /driving/.test(word) ? 'Open' : 'Sign in') : b('page', 'Open') };
}
const whereOf = (c) => (c.where || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
// One row: its name and kind, where it is, its state, and its workspaces. Picked rows can be dragged
// onto a workspace.
const rowHtml = (cls, attrs, box, icon, name, kind, where, st, ws) => `<div class="crow${cls}" ${attrs} role="button" tabindex="0" draggable="${wsList().length > 1}">${box}${icon}<span class="cn"><span class="nm">${name}</span>${kind}</span><span class="where">${esc(where)}</span><span class="stt">${st.mark}<span class="ell" title="${esc(st.title || st.words)}">${esc(st.words)}${st.note ? `<span class="sttn">${esc(st.note)}</span>` : ''}</span>${st.btn}</span>${ws}</div>`;
const kindHtml = (k) => `<span class="ckind">${esc(k)}</span>`;
const inUse = (m) => (m.some((x) => x.working && !(x.setup && x.setup.state === 'running')) ? '<span class="ui-caret" title="In use by an agent"></span>' : '');
function connRowHtml(c, sub) {
  return rowHtml(`${sub ? ' csub' : ''}${SEL.has(c.id) ? ' picked' : ''}${FLASH.has(c.id) ? ' flash' : ''}`, `data-conn="${esc(c.id)}"`, pickBox([c.id], c.name), iconOf(c, 18), esc(c.name), kindHtml(KIND_WORD[c.kind] || c.kind) + inUse([c]), whereOf(c), stateOf(c), wsNames([c]));
}
function kindsOf(m) {
  const n = {};
  for (const x of m) n[x.kind] = (n[x.kind] || 0) + 1;
  const bit = (k, one, many) => n[k] && (n[k] === 1 ? one : `${n[k]} ${many}`);
  return [bit('web', 'Website', 'websites'), bit('api', 'API', 'APIs'), bit('ssh', 'SSH', 'servers')].filter(Boolean).join(' and ');
}
const setting = (x) => !!x.setup && x.setup.list; // being set up, or stopped before it was ready
const fine = (x) => x.state === 'ok' || (!x.state && !!x.setup && x.setup.state === 'ready');
function unitHtml(u) {
  if (!u.members) return connRowHtml(u);
  const m = u.members, open = !!((S.prefs || {}).svcOpen || {})[u.svc], ids = m.map((x) => x.id);
  const lead = m.find((x) => x.kind === 'web') || m[0];
  const busy = m.find((x) => x.setup && x.setup.state === 'needs') || m.find((x) => x.setup && x.setup.state === 'running') || m.find((x) => x.need) || m.find(setting);
  // Its API works, only the website is signed out: agents can go on.
  const part = !busy && m.some((x) => x.kind !== 'web' && fine(x)) && m.every((x) => fine(x) || (x.kind === 'web' && x.state === 'needs'));
  const st = busy ? stateOf(busy) : part && !m.every(fine) ? { mark: '<span class="ui-dot ok"></span>', words: 'Ready', note: 'Website signed out', btn: '' } : m.every(fine) ? { mark: '<span class="ui-dot ok"></span>', words: 'Ready', btn: '' } : stateOf(m.find((x) => !fine(x)));
  return rowHtml(` svc${ids.every((id) => SEL.has(id)) ? ' picked' : ''}${ids.some((id) => FLASH.has(id)) ? ' flash' : ''}`, `data-svc="${esc(u.svc)}" data-ids="${esc(ids.join(' '))}" aria-expanded="${open}"`, pickBox(ids, u.name), iconOf(lead, 18), esc(u.name),
    kindHtml(kindsOf(m)) + CHEV + inUse(m), open ? '' : whereOf(lead), st, wsNames(m))
    + (open ? m.map((x) => connRowHtml(x, true)).join('') : '');
}
function renderConns() {
  // All of them, or one workspace's (the picker in the header; its ⋯ › Connections in the left panel).
  const all = S.conns.filter((x) => x.kind !== 'app'), F = S.connsWs || '', svcs = S.svcs || {};
  const q = H.q.trim().toLowerCase();
  const units = [], seen = new Set();
  const c = ordered(all.filter((x) => !F || (x.ws || []).includes(F)));
  for (const x of c) {
    if (!svcs[x.svc]) { units.push(x); continue; }
    if (seen.has(x.svc)) continue;
    seen.add(x.svc);
    const m = c.filter((y) => y.svc === x.svc);
    units.push({ svc: x.svc, name: svcs[x.svc], members: m.filter((y) => y.kind === 'web').concat(m.filter((y) => y.kind !== 'web')) });
  }
  const wordsOf = (x) => [x.name, KIND_WORD[x.kind], whereOf(x), x.site, (x.ws || []).map(wsName).join(' ')].join(' ').toLowerCase();
  const hit = (u) => !q || q.split(/\s+/).every((w) => ((u.svc && u.members ? u.name.toLowerCase() + ' ' : '') + (u.members || [u]).map(wordsOf).join(' ')).includes(w));
  const shown = units.filter(hit), setUp = shown.filter((u) => (u.members || [u]).some(setting)), need = shown.filter((u) => !setUp.includes(u) && (u.members || [u]).some((x) => x.need)), rest = shown.filter((u) => !setUp.includes(u) && !need.includes(u));
  ORDER = setUp.concat(need, rest).flatMap((u) => (u.members || [u]).map((x) => x.id));
  for (const id of [...SEL]) if (!ORDER.includes(id)) SEL.delete(id);
  const rows = (l) => `<div class="ui-rows conns${SEL.size ? ' picking' : ''}">${l.map(unitHtml).join('')}</div>`;
  const section = (title, n, l) => (l.length ? `<section class="ui-section">${title ? `<div class="ui-section-head"><h2>${title}</h2>${n ? `<span class="ui-count">${n}</span>` : ''}</div>` : ''}${rows(l)}</section>` : '');
  const none = q ? `No connection matches “${esc(H.q.trim())}”.` : F && all.length ? `None in ${esc(wsName(F))} yet.` : 'No connections yet. Add a website, an API or a server for your agents to use.';
  paint(`<header class="ui-page-head hhead chh"><h1>Connections</h1>${c.length && wsList().length < 2 ? `<span class="ui-count">${c.length}</span>` : ''}<span class="ui-spacer"></span><label class="ui-search"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L13.5 13.5"/></svg><input class="ui-field" id="cq" type="search" placeholder="Search connections" aria-label="Search connections" value="${esc(H.q)}" autocomplete="off" spellcheck="false"></label><button class="ui-button primary" data-act="add">${PLUS}Add</button></header>`
    + `<div class="hbody cbody${wsList().length > 1 ? '' : ' onews'}">${wsRow(all, F)}`
    + (shown.length ? section('Being set up', setUp.length, setUp) + section('Needs you', need.length, need) + section(setUp.length || need.length ? 'Everything else' : '', 0, rest) : `<p class="ui-hint">${none}</p>`)
    // Tabs on sites with no connection: one row, below the connections, that opens them.
    + (S.looseCount && !q ? `<section class="ui-section"><div class="ui-rows conns"><div class="crow loose" data-act="loose" role="button" tabindex="0"><span class="lico">${LOOSE}</span><span class="cn"><span class="nm">Not connected</span><span class="ckind">Pages on sites with no connection</span></span><span class="ccount">${S.looseCount}</span></div></div></section>` : '')
    + '</div>');
}
// Every workspace in one row, with how many connections each has: a click shows that one's, and
// picked rows dropped on one are added to it. Picking says what it's for, at the row's end.
function wsRow(all, F) {
  const many = wsList().length > 1;
  const n = SEL.size, hint = `<span class="cwhint">${n ? `<b>${n} selected</b>` : ''}</span>`;
  if (!many) return n ? `<nav class="cwsr">${hint}</nav>` : '';
  const chip = (id, name, k) => `<button class="${id === F ? 'on' : ''}${GREW.has(id) ? ' grew' : ''}" data-wsf="${esc(id)}" aria-pressed="${id === F}">${esc(name)}<span class="n">${k}</span></button>`;
  return `<nav class="cwsr" aria-label="Workspaces"><div class="ui-tabs cwtabs">${chip('', 'All', all.length)}${wsList().map((w) => chip(w.id, w.name, all.filter((x) => (x.ws || []).includes(w.id)).length)).join('')}</div>${hint}</nav>`;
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
// The other workspaces, for Add to (and a new one, with these in it) and Move to.
function wsItems(add) {
  const ids = [...SEL], here = S.connsWs || '';
  const others = S.ws ? S.ws.list.filter((w) => w.id !== here) : [];
  const fresh = { id: 'new', label: 'New workspace…' };
  if (!others.length) return [fresh];
  return others.map((w) => {
    const there = add && ids.every((id) => ((S.conns.find((c) => c.id === id) || {}).ws || []).includes(w.id));
    return { id: w.id, label: w.name, hint: there ? 'Already there' : '', disabled: there };
  }).concat(add ? [{ sep: true }, fresh] : []);
}
// Just added: those rows and the workspace's count light up for a moment.
const FLASH = new Set(), GREW = new Set();
let lit = null;
function lightUp(ids, ws) {
  FLASH.clear(); GREW.clear();
  ids.forEach((id) => FLASH.add(id));
  if (ids.length) GREW.add(ws);
  render();
  clearTimeout(lit); lit = setTimeout(() => { FLASH.clear(); GREW.clear(); render(); }, 1600);
}
// A new workspace with the picked ones checked; they stay picked until it's made.
let wsWas = 0;
const newWs = () => { wsWas = S.ws.list.length; call('new-ws', { conns: [...SEL] }); };
async function addTo(to) {
  const ids = [...SEL];
  const r = await call('conns-ws', { ids, add: [to] });
  lightUp(r.added, to);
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
const rowIds = (row) => (row.dataset.ids ? row.dataset.ids.split(' ') : [row.dataset.conn]);
document.addEventListener('contextmenu', (e) => {
  const row = VIEW === 'conns' && e.target.closest('.conns [data-conn], .conns [data-ids]');
  if (!row) return;
  e.preventDefault();
  const ids = rowIds(row);
  if (!ids.every((id) => SEL.has(id))) { SEL.clear(); ids.forEach((id) => SEL.add(id)); anchor = ids[0]; render(); }
  const el = document.querySelector(`.conns [data-conn="${CSS.escape(ids[0])}"], .conns [data-ids="${CSS.escape(ids.join(' '))}"]`);
  const items = wsItems(true);
  if (items[0].id === 'new') { popMenu(el, items, newWs); return; }
  popMenu(el, items.map((x) => (x.sep || x.id === 'new' ? x : Object.assign({}, x, { id: 'add:' + x.id, label: 'Add to ' + x.label }))).concat(S.connsWs ? [{ sep: true }].concat(wsItems(false).map((x) => ({ id: 'move:' + x.id, label: 'Move to ' + x.label }))) : []),
    (id) => { const [k, w] = id.split(':'); if (k === 'new' || w === 'new') newWs(); else if (k === 'add') addTo(w); else moveTo(w); });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && SEL.size && VIEW === 'conns') { SEL.clear(); render(); } });
document.addEventListener('keydown', (e) => {
  if (VIEW !== 'conns' || !(e.metaKey || e.ctrlKey) || e.key !== 'a' || (e.target.matches && e.target.matches('input, textarea'))) return;
  e.preventDefault(); ORDER.forEach((id) => SEL.add(id)); render();
});
// Dragging rows onto a workspace adds them to it; a row that isn't picked is picked as it goes. The
// page isn't drawn again while dragging (the row dragged would go), so this changes it in place.
let DRAG = null;
const fresh = (w) => DRAG.filter((id) => !((S.conns.find((c) => c.id === id) || {}).ws || []).includes(w));
function dragCard(row, n) {
  const d = document.createElement('div');
  d.className = 'cdrag' + (n > 1 ? ' many' : '');
  const icon = row.querySelector('.cpick + *');
  d.innerHTML = `<div class="cdc">${icon ? icon.outerHTML : ''}<span>${esc(row.querySelector('.nm').textContent)}</span>${n > 1 ? `<small>and ${n - 1} more</small><span class="cdn">${n}</span>` : ''}</div>`;
  document.body.appendChild(d);
  return d;
}
// A fade at an end of the workspace row where some are hidden.
function edges() {
  const t = document.querySelector('.cwtabs');
  if (!t) return;
  t.classList.toggle('cutl', t.scrollLeft > 1);
  t.classList.toggle('cutr', t.scrollLeft + t.clientWidth < t.scrollWidth - 1);
}
document.addEventListener('scroll', (e) => { if (e.target.classList && e.target.classList.contains('cwtabs')) edges(); }, true);
window.addEventListener('resize', edges);
function overChip(ch) {
  for (const b of document.querySelectorAll('[data-wsf].over')) if (b !== ch) { b.classList.remove('over'); b.querySelector('.n').textContent = b.dataset.n; }
  const hint = document.querySelector('.cwhint');
  if (!ch) { if (hint && hint.dataset.was !== undefined) hint.innerHTML = hint.dataset.was; return; }
  const k = fresh(ch.dataset.wsf).length, name = wsName(ch.dataset.wsf);
  if (!ch.classList.contains('over')) { ch.classList.add('over'); ch.dataset.n = ch.querySelector('.n').textContent; ch.querySelector('.n').textContent = k ? `+${k}` : '✓'; }
  if (hint) { if (hint.dataset.was === undefined) hint.dataset.was = hint.innerHTML; hint.textContent = k ? `Add ${k === 1 ? pickedLabel(fresh(ch.dataset.wsf)) : k} to ${name}` : `${DRAG.length === 1 ? 'Already' : 'All already'} in ${name}`; }
}
document.addEventListener('dragstart', (e) => {
  const row = VIEW === 'conns' && wsList().length > 1 && e.target.closest && e.target.closest('.conns [data-conn], .conns [data-ids]');
  if (!row) return;
  const ids = rowIds(row);
  if (!ids.every((id) => SEL.has(id))) { SEL.clear(); ids.forEach((id) => SEL.add(id)); anchor = ids[0]; }
  DRAG = [...SEL];
  const card = dragCard(row, DRAG.length);
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('application/x-pylon-conns', DRAG.join(' ')); // not text: a search box would take it
  e.dataTransfer.setDragImage(card, 16, 17);
  setTimeout(() => card.remove());
  for (const r of document.querySelectorAll('.conns [data-conn], .conns [data-ids]')) { const on = rowIds(r).every((id) => SEL.has(id)); r.classList.toggle('picked', on); r.classList.toggle('lift', on); const box = r.querySelector('.cpick'); if (box) box.checked = on; }
  for (const l of document.querySelectorAll('.conns')) l.classList.add('picking', 'dragging');
  for (const b of document.querySelectorAll('[data-wsf]')) if (b.dataset.wsf) b.classList.add('can');
});
document.addEventListener('dragover', (e) => {
  if (!DRAG) return;
  const ch = e.target.closest && e.target.closest('[data-wsf]');
  const to = ch && ch.dataset.wsf ? ch : null;
  overChip(to);
  // Near the workspace row's ends it scrolls, to reach the ones hidden.
  const tabs = document.querySelector('.cwtabs'), r = tabs && tabs.getBoundingClientRect();
  if (r && e.clientY >= r.top && e.clientY <= r.bottom) { const by = e.clientX < r.left + 48 ? -12 : e.clientX > r.right - 48 ? 12 : 0; if (by) { tabs.scrollLeft += by; edges(); } }
  if (to) { e.preventDefault(); e.dataTransfer.dropEffect = fresh(to.dataset.wsf).length ? 'copy' : 'none'; }
});
document.addEventListener('dragleave', (e) => { if (DRAG && !e.relatedTarget) overChip(null); });
document.addEventListener('drop', (e) => {
  const ch = DRAG && e.target.closest && e.target.closest('[data-wsf]');
  if (!ch || !ch.dataset.wsf) return;
  e.preventDefault();
  const to = ch.dataset.wsf;
  DRAG = null; painted = '';
  addTo(to).catch(() => render());
});
document.addEventListener('dragend', () => { if (!DRAG) return; DRAG = null; painted = ''; render(); });

// Apps: Pylon's, saying what's in them in the workspace shown; yours, from every workspace; and the
// catalog's you don't have (Get more). No bar, tabs or search: the left panel already says Apps, and
// agents make and change apps when asked.
let G = null; // apps-glance: what's in each of Pylon's apps
const CHEVR = '<svg class="go" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';
const PYLONS = ['notes', 'sheets', 'files', 'calendar', 'designs', 'dashboards', 'videos'];
function glanceOf(a) {
  const g = (G || {})[a.id];
  if (!g) return { line: a.about || '', st: '' };
  const st = a.id === 'calendar' ? (g.n ? `${g.n} this week` : '') : g.n ? [g.n, g.at ? ago(g.at).replace('just now', 'now') : ''].filter(Boolean).join(' · ') : '';
  return { line: g.line || a.about || '', st };
}
let MINE = null; // apps-mine: your apps, and what there is to get
const rowOf = (a, line, end, attrs, name) => `<div class="ui-row arow"${attrs || ''}>${iconOf(a, 28)}<span class="ui-name"><b>${esc(a.name)}</b>${name ? ' ' + name : ''}<small><span class="aline">${line}</span></small></span>${end}</div>`;
const OPENS = ' role="button" tabindex="0"';
const pylonRow = (a) => { const g = glanceOf(a), note = waitNote(a); return rowOf(a, note ? `<span class="ui-dot agent"></span> ${esc(note)}` : esc(g.line), `<span class="st">${esc(g.st)}</span>${CHEVR}`, ` data-conn="${esc(a.id)}"${OPENS}`); };
function mineRow(a) {
  // One without a page is for agents, through pyl: nothing to open.
  const line = a.note ? `<span class="ui-dot agent"></span> ${esc(a.note)}` : esc([a.about, a.tool ? `agents use it: pyl ${a.cmd}` : a.shared ? 'shared with you' : a.by ? `made by ${a.by}` : ''].filter(Boolean).join(' · '));
  const st = a.fresh ? '<span class="anew"><span class="ui-dot"></span>New</span>' : esc(a.at ? ago(a.at) : '');
  return rowOf(a, line, `<span class="st">${st}</span>${a.tool ? '' : CHEVR}`,
    a.tool ? '' : ` data-app="${esc(a.cmd)}" data-ws="${esc(a.ws)}"${OPENS}${a.where ? ` title="Opens in ${esc(a.where)}"` : ''}`, a.where ? `<span class="ui-badge">${esc(a.where)}</span>` : '');
}
const moreRow = (a) => rowOf(a, a.failed ? 'Couldn’t get it.' : esc(a.about), a.getting ? '<span class="st aget"><span class="ui-spinner sm"></span>Getting…</span>' : `<button type="button" class="ui-button" data-get="${esc(a.id)}" aria-label="${a.failed ? 'Try again' : 'Get'}: ${esc(a.name)}">${a.failed ? 'Try again' : 'Get'}</button>`);
function renderApps() {
  if (!G) { G = {}; call('apps-glance').then((g) => { G = g || {}; painted = ''; render(); }).catch(() => {}); }
  if (!MINE) { MINE = { mine: [], more: [], ws: '' }; mineAgain(); }
  const all = apps().filter((a) => !a.userApp), pylons = PYLONS.map((id) => all.find((a) => a.id === id)).filter(Boolean).concat(all.filter((a) => !PYLONS.includes(a.id)));
  const group = (title, l, row, note) => (l.length ? `<section class="ui-section"><div class="ui-section-head"><h2>${title}</h2>${note ? `<span class="aws">${esc(note)}</span>` : ''}</div><div class="ui-rows apps">${l.map(row).join('')}</div></section>` : '');
  paint(`<div class="hbody acol">${group('Pylon’s', pylons, pylonRow, MINE.ws && `${MINE.ws} workspace`)}${group('Your apps', MINE.mine, mineRow)}${group('Get more', MINE.more, moreRow)}</div>`);
}
// Asked at most once a second (a page behind another may still count as visible), and not while hidden.
let mineSoon = null, mineAt = 0;
function mineAgain() {
  if (VIEW !== 'apps' || mineSoon || document.visibilityState !== 'visible') return;
  mineSoon = setTimeout(() => { mineSoon = null; mineAt = Date.now(); call('apps-mine').then((m) => { if (m) { MINE = m; render(); } }).catch(() => {}); }, Math.max(60, 1000 - (Date.now() - mineAt)));
}
document.addEventListener('visibilitychange', mineAgain);
// What's in the apps changes as agents work: looked at again when Pylon says something changed.
function glanceAgain() { if (VIEW === 'apps' && G) call('apps-glance').then((g) => { G = g || {}; render(); }).catch(() => {}); }
// Only when something changed: the keyboard stays on the row it's on, and hover doesn't flicker.
let painted = '';
function paint(h) {
  if (painted === h) return;
  painted = h;
  const had = ['cq'].find((id) => document.activeElement && document.activeElement.id === id), at = had && [$(had).selectionStart, $(had).selectionEnd];
  $('main').innerHTML = h;
  edges();
  if (had && $(had)) { const i = $(had); i.focus(); i.setSelectionRange(...at); }
}
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.matches('.crow, .arow[role=button]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('input', (e) => { if (e.target.id === 'cq') { H.q = e.target.value; render(); } });
document.addEventListener('click', (e) => {
  const wb = e.target.closest('.cws');
  if (wb && !SEL.size) { wsPick(wb); return; }
  const nm = e.target.closest('[data-open]');
  if (nm) { const c = nm.closest('.nyi') && nm.closest('.nyi').querySelector('.needc'); call('open-task', c ? { id: nm.dataset.open, q: c.dataset.nq } : nm.dataset.open); return; }
  const past = e.target.closest('[data-past]');
  if (past) { call('needs-past-open', past.dataset.past); return; }
  const go = e.target.closest('[data-go]');
  if (go && !SEL.size) { call({ talk: 'conn-setup-open', again: 'conn-setup-go', page: 'open-conn', open: 'conn-open' }[go.dataset.go], go.dataset.id); return; }
  const pb = e.target.closest('[data-pick]');
  if (pb) { e.preventDefault(); pick(pb.dataset.pick.split(' '), e); return; }
  // While picking (or with ⌘ or ⇧), a click on a row picks it rather than opening it.
  const pr = VIEW === 'conns' && (SEL.size || e.metaKey || e.shiftKey) && e.target.closest('.conns [data-conn], .conns [data-ids]');
  if (pr) { pick(rowIds(pr), e); return; }
  const wf = VIEW === 'conns' && e.target.closest('[data-wsf]');
  if (wf) { SEL.clear(); call('conns-filter', wf.dataset.wsf); return; }
  const sv = e.target.closest('[data-svc]');
  if (sv) { call('svc-open', { svc: sv.dataset.svc, open: sv.getAttribute('aria-expanded') !== 'true' }).then((pr) => { S.prefs = pr; render(); }); return; }
  const get = e.target.closest('[data-get]');
  if (get) { call('app-get', get.dataset.get); return; }
  const ap = e.target.closest('[data-app]');
  if (ap) { call('app-open', { ws: ap.dataset.ws, cmd: ap.dataset.app }); return; }
  const c = e.target.closest('[data-conn]');
  if (c) { call('open-conn', c.dataset.conn); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'add') call('add-conn', {});
  if (act === 'ws-more') popMenu(b, [{ id: 'reveal', label: 'Show in Finder' }], () => call('ws-reveal', S.ws.cur));
  if (act === 'allapps') call('show-src', 'allapps');
  if (act === 'allconns') call('show-src', 'allconns');
  if (act === 'loose') call('show-src', 'loose');
});
// Connections shown: typing searches.
const toSearch = () => { if ($('cq') && (!document.activeElement || document.activeElement === document.body)) $('cq').focus(); };
window.addEventListener('focus', toSearch);
api.on('pyl', (st) => { S = st; if (wsWas && st.ws.list.length > wsWas) { wsWas = 0; SEL.clear(); } render(); mineAgain(); });
api.on('tasks', () => glanceAgain());
let nSoon = null;
for (const ev of VIEW === 'needs' ? ['needs', 'tasks', 'pyl'] : []) api.on(ev, () => { clearTimeout(nSoon); nSoon = setTimeout(loadNeeds, 60); });
if (VIEW === 'needs') { setInterval(renderNeeds, 30000); document.addEventListener('scroll', pastMore, { passive: true }); window.addEventListener('resize', pastMore); }
loadNeeds();
(async () => { S = await call('home'); render(); if (document.hasFocus()) toSearch(); })();
