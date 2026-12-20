'use strict';
// Settings. Everything here goes through window.browser, which only the browser's own pages get.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = (t) => { if (!t) return 'never'; const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const kb = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
const AGENT = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const KIND_LABEL = { web: 'Website', api: 'API', ssh: 'SSH', app: 'App' };

const S = {
  s: null, search: [], kinds: {}, status: null, login: {}, vault: null, revealed: {}, edit: null,
  memos: null, cli: null, privacy: null, about: null, msg: {}, setup: null, images: null,
};

// A toast: the shared one (ui.toast in ui.js).
const toast = (text) => window.ui.toast(text);
// A path in the home folder, shortened: ~/Pylon/…
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+/, '~');
const CALLS = new Set(); // on their way to Pylon
async function call(cmd, arg) {
  const p = api.invoke(cmd, arg);
  CALLS.add(p);
  try { return await p; } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method 'page': (Error: )?/, '')); throw e; } finally { CALLS.delete(p); }
}

/* ---------- Bits ---------- */
const seg = (key, options, value) => `<div class="ui-seg" role="radiogroup">${options.map(([v, label]) =>
  `<button role="radio" aria-checked="${String(v) === String(value)}" class="${String(v) === String(value) ? 'on' : ''}" data-set="${esc(key)}" data-value="${esc(JSON.stringify(v))}">${esc(label)}</button>`).join('')}</div>`;
const toggle = (key, on) => `<button class="ui-switch ${on ? 'on' : ''}" role="switch" aria-checked="${!!on}" data-set="${esc(key)}" data-value="${esc(JSON.stringify(!on))}"></button>`;
const row = (t, d, r, cls) => `<div class="row ${cls || ''}"><div class="l"><div class="t">${t}</div>${d ? `<div class="d">${d}</div>` : ''}</div>${r !== undefined ? `<div class="r">${r}</div>` : ''}</div>`;
const btn = (label, act, data, cls) => `<button class="ui-button ${(cls || '').replace(/\bsmall\b/, '').trim()}" data-act="${act}"${Object.entries(data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${esc(label)}</button>`;
const DOT = { ok: 'ok', warn: 'agent', off: 'off' };
const state = (cls, text) => `<span class="state"><span class="ui-dot ${DOT[cls] || ''}"></span>${esc(text)}</span>`;
const head = (title, lead) => `<h2>${esc(title)}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const msg = (key) => { const m = S.msg[key]; return m ? `<div class="msg ${m.bad ? 'bad' : 'ok'}">${esc(m.text)}</div>` : ''; };

/* ---------- Appearance ---------- */
function renderAppearance() {
  const v = S.s;
  $('appearance').innerHTML = head('Appearance')
    + '<div class="group">'
    + row('Theme', '', seg('theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']], v.theme))
    + row('Text size', 'Pylon’s own text, not websites.', seg('uiText', [['small', 'Small'], ['default', 'Default'], ['large', 'Large']], v.uiText))
    + row('Design', 'Colors, type and corners for every page and app.', btn('Open', 'look-open'))
    + row('Page zoom', 'For websites. ⌘+ and ⌘− change one site.', seg('pageZoom', [[90, '90%'], [100, '100%'], [110, '110%'], [125, '125%']], v.pageZoom))
    + row('On opening', '', seg('restoreTabs', [[true, 'Reopen your tabs'], [false, 'Start fresh']], v.restoreTabs))
    + row('Search with', '', `<select class="ui-field" data-set-select="search" aria-label="Search with">${S.search.map((x) => `<option value="${x.id}" ${x.id === v.search ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)
    + '</div>';
}

/* ---------- Coding agents ---------- */
function signInBlock(id, a) {
  const L = S.login[id];
  if (L && L.state === 'starting') return `<div class="sub">${state('warn', 'Opening sign-in…')}</div>`;
  if (a.signingIn || (L && L.state === 'waiting')) {
    return `<div class="sub"><div>${state('warn', 'Finish signing in in your browser')}</div>
<div class="codebox"><input class="ui-field" id="code-${id}" aria-label="Code" placeholder="Code, if the page shows one" autocomplete="off" spellcheck="false">${btn('Continue', 'login-code', { id }, 'primary small')}</div>
${L && L.note ? `<div class="msg bad">${esc(L.note)}</div>` : ''}
<div class="codebox">${btn('Open it again', 'login-tab', { id }, 'small')}${btn('Cancel', 'login-cancel', { id }, 'small quiet')}</div></div>`;
  }
  if (L && L.state === 'failed') return `<div class="sub"><div class="msg bad">${esc(L.message)}</div></div>`;
  if (L && L.state === 'done-ok') return `<div class="sub"><div class="msg ok">Signed in.</div></div>`;
  return '';
}

// One row per agent: its state, and its model and effort. Installing or signing in opens below it,
// only when it needs that.
function agentRow(id, a) {
  const name = AGENT[id];
  const dot = (cls, why) => `<span class="ui-dot ${DOT[cls] || ''}" title="${esc(why)}"></span>`;
  let st, line;
  const inst = (S.setup || []).find((t) => t.id === id) || {};
  if (!a.found && (inst.state === 'installing' || inst.state === 'waiting')) { st = dot('warn', 'Installing'); line = 'Installing…'; }
  else if (!a.found) { st = dot('off', 'Not installed'); line = 'Not installed'; }
  else if (!a.auth.signedIn) { st = dot('warn', 'Not signed in'); line = `${esc(a.version)} · not signed in`; }
  else { st = dot('ok', 'Ready'); line = `${esc(a.version)} · signed in${a.auth.method ? ' with ' + esc(a.auth.method.replace('claude.ai', 'claude.ai')) : ''}`; }
  const ready = a.found && a.auth.signedIn;
  let out = `<div class="row agent"><div class="l">${st}<div><div class="t">${esc(name)}</div><div class="d" title="${esc(a.path || '')}">${line}</div></div></div>`
    + `<div class="r">${a.found ? modelSelects(id) : inst.state === 'installing' ? '' : btn('Install', 'setup-install', { id }, 'primary small')}</div></div>`;
  if (!a.found) {
    if (inst.state === 'failed') out += `<div class="sub"><div class="msg bad">${esc(inst.message)}</div></div>`;
    else if (id === 'antigravity' && a.app && !inst.state) out += '<div class="sub"><div class="msg">Tasks need the Antigravity command line (agy).</div></div>';
  } else if (!ready && id === 'antigravity') {
    out += `<div class="sub"><div class="msg">Run <code>agy</code> in Terminal to sign in.</div><div class="codebox">${btn('Copy', 'copy', { text: 'agy' }, 'small')}${btn('Check again', 'check', {}, 'small')}</div></div>`;
  } else if (!ready || S.login[id] || a.signingIn) {
    out += (ready ? '' : `<div class="sub"><div class="codebox">${btn('Sign in', 'login', { id }, 'primary small')}</div></div>`) + signInBlock(id, a);
  }
  return out;
}

// Model and effort: menus of what the agent offers. "Default" is what its own setup uses (shown).
function modelSelects(id) {
  const o = (S.status.options || {})[id] || { models: [], efforts: [] };
  const cur = S.s.models[id] || '';
  const eff = (S.s.efforts || {})[id] || '';
  const listed = o.models.some((m) => m.id === cur);
  const other = !!cur && !listed || S.other === id;
  const opt = (v, label, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
  const model = (other ? `<input class="ui-field mono" style="width:150px" data-model="${id}" value="${esc(listed ? '' : cur)}" placeholder="Model name" spellcheck="false" aria-label="Model name">` : '')
    + `<select class="ui-field" data-agent-model="${id}" aria-label="Model">`
    + opt('', `${o.modelName || o.model || 'Default'} · your default`, !cur && !other)
    + o.models.map((m) => opt(m.id, m.name, m.id === cur)).join('')
    + opt('__other', 'Other…', other) + '</select>';
  const m = o.models.find((x) => x.id === (cur || o.model));
  const base = m && m.efforts.length ? m.efforts : o.efforts;
  // Antigravity's effort is part of its model's name ("… (High)"): no menu of its own.
  if (!base.length || id === 'antigravity') return model;
  const levels = base.concat(eff && !base.includes(eff) ? [eff] : []);
  const name = (l) => (l === 'xhigh' ? 'Higher' : l[0].toUpperCase() + l.slice(1));
  const effort = `<select class="ui-field" data-agent-effort="${id}" aria-label="Effort" title="Higher is slower and costs more">` + opt('', `${o.effortName ? name(o.effortName) : 'Default'} · your default`, !eff)
    + levels.map((l) => opt(l, name(l), l === eff)).join('') + '</select>';
  return model + effort;
}

function renderAgents() {
  const st = S.status;
  let h = head('Agents');
  if (!st) { $('agents').innerHTML = h + '<div class="group"><div class="empty">Checking…</div></div>'; return; }
  h += '<div class="group">' + row('Coding agent', 'What new agents run on.', seg('agent', [['claude', 'Claude Code'], ['codex', 'Codex'], ['antigravity', 'Antigravity']], S.s.agent))
    + agentRow('claude', st.claude) + agentRow('codex', st.codex) + (st.antigravity ? agentRow('antigravity', st.antigravity) : '') + '</div>';
  // Crew members (pyl crew): other agents a task brings in. They run on Claude Code.
  if (st.claude && st.claude.found) {
    const o = (S.status.options || {}).claude || { models: [] };
    const cur = S.s.crewModel || '';
    const opt = (v, label) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    const listed = !cur || o.models.some((m) => m.id === cur);
    h += '<div class="group">' + row('Crew members', 'The model for agents a task brings in to debate, review or test its work.',
      `<select class="ui-field" data-set-select="crewModel" aria-label="Crew members' model">${opt('', 'Sonnet · default')}${o.models.filter((m) => m.id !== 'sonnet').map((m) => opt(m.id, m.name)).join('')}${listed ? '' : opt(cur, cur)}</select>`)
      // A Claude Code task's own subagents (its side jobs, run at once): a lighter model by default.
      + (() => {
        const sub = S.s.subagentModel || '';
        const sopt = (v, label) => `<option value="${esc(v)}" ${v === sub ? 'selected' : ''}>${esc(label)}</option>`;
        const known = !sub || sub === 'task' || o.models.some((m) => m.id === sub);
        return row('Subagents', 'The default for side jobs a Claude Code task hands out, like reading many files at once. The agent can still pick another for one job.',
          `<select class="ui-field" data-set-select="subagentModel" aria-label="Subagents' model">${sopt('', 'Sonnet · default')}${o.models.filter((m) => m.id !== 'sonnet').map((m) => sopt(m.id, m.name)).join('')}${sopt('task', 'Same as the task')}${known ? '' : sopt(sub, sub)}</select>`);
      })() + '</div>';
  }
  $('agents').innerHTML = h;
  const needs = !st[S.s.agent].found || !st[S.s.agent].auth.signedIn;
  $('flagAgents').hidden = !needs;
}

/* ---------- Images ---------- */
// Pictures come from the coding agents' own sign-ins (src/images.js): no keys.
const IMG = [['openai', 'OpenAI', 'Codex', 'codex', 'ChatGPT'], ['nanobanana', 'Nano Banana', 'Antigravity', 'antigravity', 'Google']];
function renderImages() {
  const R = S.images;
  let h = head('Images', 'What agents use to make pictures. No keys: Pylon uses your coding agents’ sign-ins, so pictures come out of the plans you already have.');
  if (!R) { $('images').innerHTML = h + '<div class="group"><div class="empty">Checking…</div></div>'; return; }
  h += '<div class="group">' + row('Make images with', 'Automatic picks one that’s signed in.', seg('imageWith', [['auto', 'Automatic'], ['openai', 'OpenAI'], ['nanobanana', 'Nano Banana']], S.s.imageWith));
  for (const [k, name, via, agent, sign] of IMG) {
    const r = R[k] || {};
    const inst = (S.setup || []).find((t) => t.id === agent) || {};
    const busy = inst.state === 'installing' || inst.state === 'waiting';
    const cls = r.signedIn ? 'ok' : r.installed || busy ? 'warn' : 'off';
    const line = r.signedIn ? `Through ${via} · signed in with ${sign}` : busy ? `Installing ${via}…` : r.installed ? `${via} isn’t signed in` : `Needs ${via}, signed in with ${sign}`;
    const act = r.signedIn || busy ? '' : !r.installed ? btn('Install', 'setup-install', { id: agent }, 'primary small') : btn('Sign in', 'img-signin', { id: agent }, 'primary small');
    h += `<div class="row agent"><div class="l"><span class="ui-dot ${DOT[cls] || ''}"></span><div><div class="t">${name}</div><div class="d">${line}</div></div></div><div class="r">${act}</div></div>`;
  }
  $('images').innerHTML = h + '</div>';
}
async function loadImages() { S.images = await call('images-ready'); renderImages(); }

/* ---------- Setup ---------- */
// Tools agents expect on a Mac. Pylon keeps the list; agents add what they install.
function renderSetup() {
  const L = S.setup && S.setup.filter((t) => t.kind === 'tool');
  let h = head('Tools', 'Tools agents use on this Mac. When an agent installs one, it’s added here, so another Mac sets up the same way.');
  if (!L) { $('setup').innerHTML = h + '<div class="group"><div class="empty">Checking…</div></div>'; return; }
  const missing = L.filter((t) => !t.ok && !t.onDemand); // on demand: installed when a task needs one
  const busy = L.find((t) => t.state === 'installing' || t.state === 'waiting');
  h += '<div class="group">';
  if (missing.length) h += row(`${missing.length} tool${missing.length === 1 ? '' : 's'} missing`, missing.some((t) => t.id === 'brew') ? 'Homebrew asks for your Mac’s password once. The rest install without it.' : '',
    busy ? '' : btn('Install all', 'setup-all', {}, 'primary small'));
  else h += row('Everything’s installed', '', btn('Check again', 'setup-check', {}, 'small quiet'));
  for (const t of L) {
    const cls = t.ok ? 'ok' : t.state === 'installing' || t.state === 'waiting' ? 'warn' : 'off';
    const d = t.state === 'installing' ? 'Installing…' : t.state === 'waiting' ? esc(t.message) : t.state === 'failed' ? `<span style="color:var(--bad)">${esc(t.message)}</span>`
      : (t.ok ? esc(t.version || 'Installed') : t.onDemand ? 'Installed when a task needs it' : t.needs.length ? `Needs ${esc(t.needs.join(', '))} first` : 'Not installed') + (t.about ? ' · ' + esc(t.about) : '') + (t.added ? ` · added${t.by ? ' by ' + esc(t.by) : ''}` : '');
    const r = t.ok ? (t.added ? btn('Remove', 'setup-remove', { id: t.id }, 'small quiet') : '') : t.state === 'installing' || t.state === 'waiting' ? '' : btn(t.state === 'failed' ? 'Try again' : 'Install', 'setup-install', { id: t.id }, 'small') + (t.added ? btn('Remove', 'setup-remove', { id: t.id }, 'small quiet') : '');
    h += `<div class="row agent"><div class="l"><span class="ui-dot ${DOT[cls] || ''}"></span><div><div class="t">${esc(t.name)}</div><div class="d">${d}</div></div></div><div class="r">${r}</div></div>`;
  }
  h += `<div class="row"><div class="l"><input class="ui-field" id="setupAdd" style="width:100%" placeholder="Add a Homebrew package, like ffmpeg" spellcheck="false" autocomplete="off"></div><div class="r">${btn('Add', 'setup-add', {}, 'small')}</div></div>`;
  h += '</div>';
  $('setup').innerHTML = h;
  $('flagSetup').hidden = !missing.length;
}

/* ---------- Approval ---------- */
function renderApproval() {
  const g = S.s.gate;
  $('approval').innerHTML = head('Approval', 'Risky steps: delete, pay, refund, send, sudo and changes on production servers. A connection can ask before more on its own page.')
    + '<div class="group">'
    + row('Mode for new agents', 'You can change it for each agent.', seg('mode', [['auto', 'Auto'], ['risky', 'Careful'], ['changes', 'Ask']], S.s.mode))
    + row('Signing in, codes, CAPTCHAs', 'Agents never see these.', '<span class="fixed">Always you</span>')
    + row('Filling in from your vault, adding or removing connections, triggers', '', '<span class="fixed">Always asks</span>')
    + '</div><div class="group">'
    + row('How long agents wait', '', seg('gate.wait', [[5, '5 min'], [30, '30 min'], [120, '2 hours'], [0, 'Until I answer']], g.wait))
    + '</div>';
}

/* ---------- Workspaces ---------- */
// Separate places for separate work: each has its own folder and apps; connections are shared.
const NEWPLUS = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';
function renderWorkspaces() {
  const W = S.ws;
  let h = `<div class="headrow">${head('Workspaces')}<button class="ui-button" data-act="ws-new">${NEWPLUS}New workspace</button></div>`;
  if (!W) { $('workspaces').innerHTML = h; return; }
  h += '<div class="group">' + W.list.map((w) => {
    const cur = w.id === W.cur;
    const name = `<input class="ui-field wsname" data-ws-name="${esc(w.id)}" value="${esc(w.name)}" spellcheck="false" aria-label="Name of ${esc(w.name)}">`;
    const what = `<span class="mono">${esc(tilde(w.folder))}</span> · ${w.conns} connection${w.conns === 1 ? '' : 's'} · ${w.tasks} task${w.tasks === 1 ? '' : 's'}`;
    let r = (cur ? '<span class="ui-badge">Current</span>' : btn('Switch', 'ws-switch', { id: w.id }, 'small quiet')) + btn('Show in Finder', 'ws-reveal', { id: w.id }, 'small quiet');
    if (W.list.length > 1) r += btn('Archive…', 'confirm', { key: 'ws:' + w.id }, 'small quiet');
    return row(name, what, r);
  }).join('') + '</div>'
    + msg('ws');
  $('workspaces').innerHTML = h;
}
/* ---------- Archived ---------- */
// Pylon deletes nothing: an archived workspace or agent is kept as it was, and Restore brings
// it back (a workspace with the agents archived along with it; an agent with its team).
function renderArchived() {
  const W = S.ws, A = S.archived || [];
  let h = head('Archived', 'Nothing in Pylon is deleted. What you archive is kept here as it was.');
  const ws = (W && W.archived) || [];
  if (!ws.length && !A.length) { $('archived').innerHTML = h + '<div class="group">' + row('Nothing archived', '') + '</div>'; return; }
  const when = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  if (ws.length) h += '<div class="group">' + ws.map((w) => row(esc(w.name), `Workspace · <span class="mono">${esc(tilde(w.folder))}</span>`, btn('Restore', 'ws-restore', { id: w.id }, 'small quiet'))).join('') + '</div>';
  if (A.length) h += '<div class="group">' + A.map((t) => row(esc(t.name), `${t.agent ? `Agent · ${esc(t.ws)}` : 'Conversation'} · archived ${esc(when(t.at))}`, t.agent ? btn('Restore', 'task-restore', { id: t.id }, 'small quiet') : btn('Open', 'task-read', { id: t.id }, 'small quiet'))).join('') + '</div>';
  $('archived').innerHTML = h;
}
async function loadArchived() { S.archived = await call('archived-list').catch(() => []); renderArchived(); }
async function loadWs() { S.ws = await call('ws-list'); if (!document.activeElement || !document.activeElement.classList.contains('wsname')) renderWorkspaces(); loadArchived(); }
async function wsRename(input) {
  const w = S.ws.list.find((x) => x.id === input.dataset.wsName);
  const name = input.value.trim();
  if (!w || name === w.name) return;
  if (!name) { input.value = w.name; return; }
  try { S.ws = await call('ws-rename', { id: w.id, name }); } catch (e) { input.value = w.name; }
}
document.addEventListener('keydown', (e) => {
  if (e.target.dataset && e.target.dataset.wsName !== undefined) { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { const w = S.ws.list.find((x) => x.id === e.target.dataset.wsName); e.target.value = w ? w.name : ''; e.target.blur(); } }
});
document.addEventListener('focusout', (e) => { if (e.target.dataset && e.target.dataset.wsName !== undefined) wsRename(e.target); });

/* ---------- Sharing ---------- */
function renderSharing() {
  let h = head('Sharing');
  h += '<div class="group">' + row('Your name', 'Shown to people you share with.', `<input class="ui-field" data-set-text="yourName" value="${esc(S.s.yourName)}" placeholder="As on this Mac" spellcheck="false" aria-label="Your name">`)
    + row('Relay', 'Leave empty to use Pylon’s.', `<input class="ui-field mono" data-set-text="shareRelay" value="${esc(S.s.shareRelay)}" placeholder="https://relay.pylonapp.dev" spellcheck="false" aria-label="Relay address">`)
    + row('Open a shared link', '', btn('Paste link', 'share-paste', {}, 'small')) + '</div>';
  $('sharing').innerHTML = h;
}
/* ---------- Devices: this Pylon on another Mac, another Mac's here ---------- */
const PHONE = '<svg class="dvi" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.6" y="1.8" width="6.8" height="12.4" rx="1.6"/><path d="M7.2 12.2h1.6"/></svg>';
const LAPTOP = '<svg class="dvi" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="3.2" width="9.6" height="6.8" rx="1.2"/><path d="M1.8 12.6h12.4"/></svg>';
const lastUsed = (t) => { if (!t) return 'Not used yet'; const d = new Date(t); return `Last used ${d.toDateString() === new Date().toDateString() ? 'today' : d.toLocaleDateString([], { day: 'numeric', month: 'long' })} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; };
function renderDevices() {
  const D = S.devices;
  let h = head('Devices', 'Use one Pylon from several devices. Agents, files and sign-ins stay on the Mac they’re on.');
  if (!D) { $('devices').innerHTML = h; return; }
  const one = (x, kind, sub) => (S.unplug === x.id
    ? row(`Disconnect ${esc(x.name)}?`, kind === 'device' ? `It can’t open this Pylon again until you add it with a new ${x.phone ? 'QR code' : 'code or link'}.` : 'This Mac can’t open its Pylon again until you type a new code or open a new link.', btn('Cancel', 'dev-keep', {}, 'quiet') + btn('Disconnect', 'dev-off', { id: x.id, kind }, 'danger'))
    : `<div class="row dev">${x.phone ? PHONE : LAPTOP}<div class="l"><div class="t">${esc(x.name)}</div><div class="d">${sub}</div></div><div class="r">${btn('Disconnect', 'dev-ask', { id: x.id })}</div></div>`);
  if (D.devices.length) h += `<div class="group">${D.devices.map((x) => one(x, 'device', x.now ? 'Using this Pylon now' : lastUsed(x.last))).join('')}</div>`;
  if (D.homes.length) h += `<div class="group">${D.homes.map((x) => one(x, 'home', `Its Pylon opens here. ${lastUsed(x.last)}`)).join('')}</div>`;
  h += `<div class="group">${row(D.on ? `Use ${esc(D.mac)}’s Pylon on your phone` : 'Use this Pylon on your phone', 'Shows a QR code to scan. Agents, approvals and what they show.', btn('Show QR code', 'dev-phone'))}${row(D.on ? `Use ${esc(D.mac)}’s Pylon on another Mac` : 'Use this Pylon on another Mac', 'Shows a code to type on the other Mac.', btn('Show code', 'dev-code'))}${row('Use another Mac’s Pylon here', 'Type the code the other Mac shows. Nothing is copied.', btn('Type code', 'dev-type'))}</div>`;
  if (D.devices.length) h += `<div class="group">${row(D.on ? `Keep ${esc(D.mac)} awake` : 'Keep this Mac awake', 'So your devices can always reach it. Only while it’s plugged in.', toggle('keepAwake', D.awake))}</div>`;
  $('devices').innerHTML = h;
}
const loadDevices = async () => { const first = !S.devices; S.devices = await call('devices-state'); renderDevices(); if (first && location.hash === '#devices') $('devices').scrollIntoView(); };
api.on('devices', () => { loadDevices().catch(() => {}); });
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act^="dev-"]');
  if (!b) return;
  const a = b.dataset.act;
  if (a === 'dev-code' || a === 'dev-phone' || a === 'dev-type') call('devices-open', a.slice(4));
  else if (a === 'dev-off') { S.unplug = ''; await call(b.dataset.kind === 'home' ? 'devices-forget' : 'devices-disconnect', b.dataset.id); loadDevices(); }
  else { S.unplug = a === 'dev-ask' ? b.dataset.id : ''; renderDevices(); }
});
document.addEventListener('focusout', async (e) => {
  const f = e.target.dataset && e.target.dataset.setText;
  if (!f || e.target.value.trim() === (S.s[f] || '')) return;
  try { S.s = await call('settings-set', { key: f, value: e.target.value }); } catch (err) { e.target.value = S.s[f] || ''; }
});
document.addEventListener('keydown', (e) => { if (e.target.dataset && e.target.dataset.setText && e.key === 'Enter') e.target.blur(); });

/* ---------- Command line ---------- */
// What pyl does, as a few tags (the parts of pyl help; hover one for its commands), not the syntax.
const CMD_TAG = { Connections: 'Memos' };
function renderCli() {
  const C = S.cli;
  let h = head('Command line');
  if (!C) { $('cli').innerHTML = h; return; }
  h += '<div class="group">';
  if (C.onPath) h += `<div class="row agent"><div class="l"><span class="ui-dot ok"></span><div><div class="t"><code>pyl</code> is ready</div><div class="d mono" title="${esc(C.bin)}">${esc(C.onPath.replace(/^\/Users\/[^/]+/, '~'))}</div></div></div><div class="r">${btn('Copy path', 'copy', { text: C.bin }, 'small quiet')}</div></div>`;
  else {
    if (C.other) h += row('Use this Pylon\'s <code>pyl</code>', `The <span class="mono">pyl</span> at <span class="mono">${esc(C.taken.replace(/^\/Users\/[^/]+/, '~'))}</span> is another Pylon's (<span class="mono">${esc(C.other)}</span>), so agents reach that one's commands. This puts this Pylon's in its place.`, btn('Use this Pylon', 'cli-install', { replace: true }, 'primary small'));
    else h += row('Put <code>pyl</code> on your PATH', C.taken ? `Another <span class="mono">pyl</span> is at <span class="mono">${esc(C.taken)}</span>. Agents can use the full path.` : `Adds a link at <span class="mono">${esc(C.link)}</span>.${C.linkDirOnPath ? '' : ' Add that folder to your PATH.'}`,
      C.taken ? btn('Copy path', 'copy', { text: C.bin }, 'small quiet') : btn('Add link', 'cli-install', {}, 'primary small'));
  }
  h += row('Tell your agents', 'Lines for CLAUDE.md or AGENTS.md.', btn('Copy', 'copy', { text: C.snippet }, 'small'));
  const tags = [];
  for (const p of C.commands || []) {
    const name = CMD_TAG[p.title] || p.title;
    const t = tags.find((x) => x.name === name);
    if (t) t.cmds.push(...p.commands); else tags.push({ name, cmds: p.commands.slice() });
  }
  h += `<div class="row tags"><div class="l"><div class="d">What it does · more in <code>pyl help</code></div><div class="tagset">${tags.map((t) => `<span class="ui-badge" title="${esc(t.cmds.join('\n'))}">${esc(t.name)}</span>`).join('')}</div></div></div>`;
  const st = S.status;
  if (st) {
    h += `<details class="fold"><summary class="row"><div class="l"><div class="t">MCP</div><div class="d">For agents that only use MCP.</div></div><div class="r"><span class="chev"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 3l3 3-3 3"/></svg></span></div></summary>`
      + row('Stdio command', `<span class="mono">${esc(st.bridge)}</span>`, btn('Copy', 'copy', { text: st.bridge }, 'small quiet'))
      + row('Address and token', `<span class="mono">${esc(st.url)}</span>`, btn('Copy both', 'copy', { text: st.httpSetup }, 'small quiet')
        + btn('New token', 'confirm', { key: 'token' }, 'small quiet'))
      + '</details>';
  }
  h += '</div>';
  const open = $('cli').querySelector('details.fold[open]');
  $('cli').innerHTML = h;
  if (open) { const d = $('cli').querySelector('details.fold'); if (d) d.open = true; }
  $('flagCli').hidden = !!C.onPath;
}
/* ---------- Memos ---------- */
// Memos: one line for them all; each is on its connection's page. "Show all" lists them here.
function renderMemos() {
  const M = S.memos;
  let h = head('Memos');
  if (!M) { $('memos').innerHTML = h; return; }
  if (!M.length) { $('memos').innerHTML = h + '<p class="ui-hint lead">No connections yet.</p>'; return; }
  const sum = (k) => M.reduce((n, m) => n + (m[k] || 0), 0);
  const fn = sum('functions'), pf = sum('pitfalls');
  h += '<div class="group">' + row(`${M.length} memo${M.length === 1 ? '' : 's'}`, `${fn} function${fn === 1 ? '' : 's'} · ${pf} pitfall${pf === 1 ? '' : 's'}`, btn(S.memosAll ? 'Hide' : 'Show all', 'memos-all', {}, 'small quiet'));
  if (S.memosAll) h += M.map((m) => row(`${m.icon ? `<span class="chip fav"><img src="${esc(m.icon)}" alt=""></span>` : `<span class="chip" style="background:${esc(m.color)};color:${esc(m.fg || '#fff')}">${esc(m.letter)}</span>`}${esc(m.name)} <span class="fixed" style="font-weight:400">${KIND_LABEL[m.kind] || ''}</span>`,
    `${m.before} to know first · ${m.functions} function${m.functions === 1 ? '' : 's'} · ${m.pitfalls} pitfall${m.pitfalls === 1 ? '' : 's'}`, btn('Open', 'open-conn', { id: m.id }, 'small quiet'), 'inner')).join('');
  $('memos').innerHTML = h + '</div>';
}
/* ---------- Vault ---------- */
const KIND_ORDER = ['login', 'passkey', 'sshkey', 'token', 'card', 'address', 'identity', 'note'];
const ADDABLE = ['login', 'card', 'address', 'identity', 'note']; // passkeys are made by sites, not typed in
const KIND_PLURAL = { login: 'Sign-ins', passkey: 'Passkeys', sshkey: 'SSH keys', token: 'Tokens', card: 'Cards', address: 'Addresses', identity: 'Personal info', note: 'Secure notes' };
function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
const vchip = (i) => {
  const letter = { login: (i.site || i.title || '?').replace(/^www\./, '')[0], passkey: '⚿', sshkey: '⌁', token: '#', card: '▭', address: '⌂', identity: '◉', note: '¶' }[i.kind] || '?';
  return `<span class="chip" style="background:hsl(${hue(i.site || i.kind)} 30% 32%)">${esc(String(letter).toUpperCase())}</span>`;
};

function vaultForm(kind, item) {
  const k = S.kinds[kind];
  const f = item ? (S.revealed[item.id] || item.fields) : {};
  const secretKeys = new Set(k.fields.filter((x) => x[2]).map((x) => x[0]));
  let h = `<div class="sub"><form class="form" data-vault-form="${esc(item ? item.id : kind)}">`;
  h += `<label>Name</label><input class="ui-field" name="__title" value="${esc(item ? item.title : '')}" placeholder="${kind === 'login' ? 'Defaults to the site' : 'Optional'}">`;
  if (kind === 'login') h += `<label>Site</label><input class="ui-field mono" name="__site" value="${esc(item ? item.site : '')}" placeholder="example.com" spellcheck="false" required>`;
  for (const [key, label] of k.fields) {
    const v = item && secretKeys.has(key) && !S.revealed[item.id] ? '' : f[key] || '';
    const ph = item && secretKeys.has(key) && !S.revealed[item.id] ? 'Unchanged' : '';
    if (key === 'text') h += `<label>${esc(label)}</label><textarea class="ui-field" rows="4" name="${key}" placeholder="${ph}">${esc(v)}</textarea>`;
    else h += `<label>${esc(label)}</label><input class="ui-field${secretKeys.has(key) ? ' mono' : ''}" type="${secretKeys.has(key) ? 'password' : 'text'}" name="${key}" value="${esc(v)}" placeholder="${ph}" autocomplete="off" spellcheck="false">`;
  }
  h += `<div class="actions"><button class="ui-button primary" type="submit">${item ? 'Save' : 'Add'}</button>${btn('Cancel', 'vault-cancel', {}, 'small quiet')}</div></form></div>`;
  return h;
}

function renderVault() {
  const V = S.vault;
  let h = head('Vault');
  if (!V) { $('vault').innerHTML = h + '<div class="group"><div class="empty">Opening…</div></div>'; return; }
  if (!V.available) { $('vault').innerHTML = h + '<div class="group"><div class="empty">The vault can’t open without your Mac’s Keychain.</div></div>'; return; }
  h += '<div class="group">' + row('Offer to save what you type', 'Passwords, cards and addresses.', toggle('vaultOffer', S.s.vaultOffer));
  if (V.never && V.never.length) h += row('Never offer on', `<div class="chips" style="margin-top:6px">${V.never.map((n) => `<span class="pill">${esc(n)}<button class="ui-button ui-icon-button sm" data-act="never-remove" data-host="${esc(n)}" aria-label="Offer on ${esc(n)} again">×</button></span>`).join('')}</div>`);
  h += row('Sign in with', 'Automatic: Pylon fills in saved passwords. Otherwise you sign in in Chrome, and Pylon brings the sign-in over.',
    seg('signInWith', [['auto', 'Automatic'], ['chrome', 'Chrome'], ['pylon', 'Pylon itself']], S.s.signInWith));
  if ((S.s.chromeSites || []).length) h += row('Always in Chrome', `<div class="chips" style="margin-top:6px">${S.s.chromeSites.map((n) => `<span class="pill">${esc(n)}<button class="ui-button ui-icon-button sm" data-act="chrome-site-remove" data-host="${esc(n)}" aria-label="Try ${esc(n)} in Pylon again">×</button></span>`).join('')}</div>`);
  h += row('Add', '', `<div class="adds">${ADDABLE.map((k) => btn('+ ' + S.kinds[k].name, 'vault-new', { kind: k }, 'small')).join('')}</div>`);
  if (S.edit && S.edit.kind && !S.edit.id) h += vaultForm(S.edit.kind, null);
  h += '</div>';
  if (!V.items.length && !(S.edit && S.edit.kind)) h += '<p class="ui-hint lead">Nothing saved yet.</p>';
  for (const kind of KIND_ORDER) {
    const items = V.items.filter((i) => i.kind === kind);
    if (!items.length) continue;
    h += `<h3>${KIND_PLURAL[kind]}<span class="aside">${items.length}</span></h3><div class="group">`;
    for (const i of items) {
      const open = !!S.revealed[i.id];
      const acts = (kind === 'passkey' || kind === 'sshkey' ? '' : btn(open ? 'Hide' : 'Show', open ? 'vault-hide' : 'vault-show', { id: i.id }, 'small quiet') + btn('Edit', 'vault-edit', { id: i.id }, 'small quiet')) + btn('Delete', 'confirm', { key: 'vault:' + i.id }, 'small quiet');
      h += `<div class="row vitem">${vchip(i)}<div class="l"><div class="t">${esc(i.title)}</div><div class="d">${esc(i.sub)}${i.used ? ` · ${kind === 'passkey' ? 'used' : 'filled'} ${ago(i.used)}` : ''}</div></div><div class="r">${acts}</div></div>`;
      if (open && !(S.edit && S.edit.id === i.id)) {
        const f = S.revealed[i.id];
        h += `<div class="sub"><dl class="reveal">${S.kinds[kind].fields.filter(([k]) => f[k]).map(([k, label]) => `<dt>${esc(label)}</dt><dd>${esc(f[k])}</dd><span>${btn('Copy', 'vault-copy', { id: i.id, field: k }, 'small quiet')}</span>`).join('')}</dl></div>`;
      }
      if (S.edit && S.edit.id === i.id) h += vaultForm(kind, i);
    }
    h += '</div>';
  }
  $('vault').innerHTML = h;
}


/* ---------- Privacy ---------- */
function renderPrivacy() {
  const P = S.privacy;
  const clear = (what, label, warn) => btn(label, warn ? 'confirm' : 'clear', warn ? { key: 'clear:' + what, label, warn } : { what }, 'small');
  $('privacy').innerHTML = head('Privacy')
    + '<div class="group">'
    + row('Website sign-ins', '', clear('cookies', 'Sign out everywhere', 'You’ll sign in to every website again.'))
    + row('Site data', '', clear('storage', 'Clear site data', 'Sites lose what they saved here.'))
    + row('Cache', P ? kb(P.cache) : '…', clear('cache', 'Clear cache'))
    + row('Agent screenshots', P ? `${P.shots.files} file${P.shots.files === 1 ? '' : 's'}, ${kb(P.shots.bytes)}` : '…', clear('shots', 'Delete'))
    + row('Activity log', P ? `${P.activity} command${P.activity === 1 ? '' : 's'}` : '…', clear('activity', 'Clear log', 'Deletes the log of pyl commands.'))
    + '</div>';
}

// Installed Pylon (install.sh) updates itself; one run from a checkout updates with git pull.
function updateLine(u) {
  if (!u) return '';
  if (!u.installed) return u.checking ? ' · checking for updates…' : u.latest ? ' · up to date' : '';
  if (u.checking) return ' · checking for updates…';
  if (u.downloading) return ` · downloading ${esc(u.latest)}…`;
  if (u.ready) return ` · ${esc(u.ready)} is ready`;
  if (u.error) return ` · couldn’t check for updates (${esc(u.error)})`;
  return u.latest ? ' · up to date' : '';
}
function updateBtn(u) {
  // Always there. One click gets the newest: it checks, downloads if needed, and restarts into it.
  // Checks; updates and restarts only when there's something new.
  if (!u) return btn('Check for updates', 'update-now', {}, 'small');
  if (u.checking || u.downloading) return btn(u.downloading ? 'Updating…' : 'Checking…', 'none', {}, 'small');
  return u.ready ? btn('Update now', 'update-now', {}, 'primary small') : btn('Check for updates', 'update-now', {}, 'small');
}
function renderAbout() {
  const A = S.about;
  if (!A) return;
  $('about').innerHTML = head('About') + '<div class="group">'
    + row('Pylon', `Version ${esc(A.version)} · Electron ${esc(A.electron)} · Chromium ${esc(A.chrome)}${updateLine(A.update)}`, updateBtn(A.update))
    + row('Data folder', `<span class="mono" title="${esc(A.data)}">${esc(tilde(A.data))}</span>`, btn('Show in Finder', 'reveal-data', {}, 'small quiet'))
    + row('Shortcuts', 'New tab ⌘T · Add a connection ⇧⌘N · Close tab ⌘W · Address ⌘L · Settings ⌘, · Tabs ⌘1–9')
    + '</div>';
}

function renderAll() {
  if (!S.s) return;
  renderAppearance(); renderWorkspaces(); renderArchived(); renderSharing(); renderDevices(); renderAgents(); renderImages(); renderSetup(); renderApproval(); renderMemos(); renderCli(); renderVault(); renderPrivacy(); renderAbout();
}

/* ---------- Loading ---------- */
async function loadStatus() { S.status = await call('status'); renderAgents(); renderCli(); }
async function loadSetup(fresh) { S.setup = await call('setup-list', fresh ? 1 : 0); renderSetup(); renderAgents(); }
async function loadVault() { S.vault = await call('vault-list'); renderVault(); }
async function loadMemos() { S.memos = await call('memos'); renderMemos(); }
async function loadCli() { S.cli = await call('cli-info'); renderCli(); }
loadDevices().catch(() => {});
async function loadPrivacy() { S.privacy = await call('privacy-info'); renderPrivacy(); }

/* ---------- Doing things ---------- */
// A confirm (ui.confirm) for what can't be undone; on yes, the button's own act.
async function confirmThen(d) {
  const [kind, id] = d.key.split(/:(.*)/);
  if (kind === 'ws') {
    const W = S.ws, w = W.list.find((x) => x.id === id);
    if (!w) return;
    if (!(await ui.confirm(`Archive ${w.name}?`, `It leaves the list${w.tasks ? ` with its ${w.tasks === 1 ? 'task' : 'tasks'} and agents` : ''}. Nothing is deleted: its folder stays where it is, and it can be brought back.`, 'Archive'))) return;
    try { S.ws = await call('ws-remove', w.id); renderWorkspaces(); loadArchived(); toast(`Archived ${w.name}`); } catch (e) { renderWorkspaces(); }
  } else if (kind === 'vault') {
    const i = S.vault.items.find((x) => x.id === id);
    if (!i || !(await ui.confirm(`Delete “${i.title}”?`, 'It can’t be undone.', 'Delete'))) return;
    delete S.revealed[id]; await call('vault-remove', id); await loadVault(); toast('Deleted');
  } else if (kind === 'token') {
    if (!(await ui.confirm('Make a new token?', 'HTTP MCP clients will need the new token.', 'New token'))) return;
    S.status = Object.assign({}, S.status, await call('token-new')); renderCli(); renderAgents(); toast('New token made');
  } else if (kind === 'clear') {
    if (!(await ui.confirm(`${d.label}?`, d.warn, d.label))) return;
    toast(await call('clear', id)); loadPrivacy();
  }
}

document.addEventListener('click', async (e) => {
  const set = e.target.closest('[data-set]');
  if (set) {
    const key = set.dataset.set, value = JSON.parse(set.dataset.value);
    try { S.s = await call('settings-set', { key, value }); } catch (err) { return; }
    renderAll();
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const d = b.dataset;
  switch (d.act) {
    case 'copy': await call('copy', d.text); toast('Copied'); break;
    case 'look-open': call('look-open'); break;
    case 'copy-token': await call('copy-token'); toast('Token copied'); break;
    case 'update-check': S.about.update = Object.assign({}, S.about.update, { checking: true }); renderAbout(); S.about.update = await call('update-check'); renderAbout(); break;
    case 'update-restart': await call('update-restart'); break;
    case 'update-now': {
      S.about.update = Object.assign({}, S.about.update, { checking: true }); renderAbout();
      const r = await call('update-now');
      S.about.update = await call('about').then((a) => a.update);
      renderAbout();
      if (r && !r.ok) toast(r.message || 'Pylon is up to date');
      break;
    }
    case 'check': S.status = null; renderAgents(); await loadStatus(); break;
    case 'login':
      S.login[d.id] = { state: 'starting' }; renderAgents();
      try {
        const r = await call('login-start', d.id);
        if (!r.ok) S.login[d.id] = { state: 'failed', message: r.message };
        else if (S.login[d.id].state === 'starting') S.login[d.id] = { state: 'waiting' };
      } catch (err) { S.login[d.id] = { state: 'failed', message: String(err.message || err) }; }
      renderAgents();
      break;
    case 'login-code': {
      const v = ($('code-' + d.id) || {}).value || '';
      if (!v.trim()) { $('code-' + d.id).focus(); return; }
      b.disabled = true; b.textContent = 'Checking…';
      await call('login-code', { id: d.id, code: v.trim() });
      break;
    }
    case 'login-tab': await call('login-tab', d.id); break;
    case 'login-cancel': await call('login-cancel', d.id); break;
    case 'cli-install': { try { S.cli = await call('cli-install', { replace: d.replace === 'true' || d.replace === true }); toast('pyl is on your PATH'); } catch (err) { /* shown */ } renderCli(); break; }
    case 'open-conn': call('open-conn', d.id); break;
    case 'memos-all': S.memosAll = !S.memosAll; renderMemos(); break;
    case 'connect-add': {
      b.disabled = true; b.textContent = 'Adding…';
      const r = await call('connect-add');
      S.status = r.status;
      S.msg.claudeAdd = r.ok ? { text: 'Added.' } : { bad: true, text: r.message };
      renderAgents(); renderCli();
      break;
    }
    case 'agent-add': case 'agent-remove': {
      b.disabled = true; b.textContent = d.act === 'agent-add' ? 'Adding…' : 'Removing…';
      const r = await call(d.act, d.id);
      S.status = Object.assign({}, S.status, await call('status'));
      const name = d.id === 'codex' ? 'Codex' : ((S.status.others.find((x) => x.id === d.id) || {}).name || '');
      S.msg[d.id] = r.ok ? { text: d.act === 'agent-add' ? `Added to ${name}. Restart ${name} to see the tools.` : `Removed from ${name}.` } : { bad: true, text: r.message };
      renderAgents();
      break;
    }
    case 'confirm': confirmThen(d); break;
    case 'ws-switch': S.ws = await call('ws-switch', d.id); renderWorkspaces(); break;
    case 'ws-restore': S.ws = await call('ws-restore', d.id); renderWorkspaces(); loadArchived(); toast('Restored'); break;
    case 'task-read': call('open-task', d.id); break;
    case 'task-restore': await call('task-restore', d.id); loadArchived(); toast('Restored'); break;
    case 'ws-reveal': call('ws-reveal', d.id); break;
    case 'ws-new': call('new-ws', {}); break;
    case 'clear': toast(await call('clear', d.what)); loadPrivacy(); break;
    case 'reveal-data': call('reveal-data'); break;
    // Vault
    case 'vault-new': S.edit = { kind: d.kind }; renderVault(); setTimeout(() => { const f = document.querySelector('[data-vault-form] input'); if (f) f.focus(); }, 0); break;
    case 'vault-cancel': S.edit = null; renderVault(); break;
    case 'vault-edit': {
      const i = S.vault.items.find((x) => x.id === d.id);
      S.edit = { id: d.id, kind: i.kind };
      renderVault();
      break;
    }
    case 'vault-show': {
      const f = await call('vault-reveal', d.id);
      if (!f) { toast('Not shown. It wasn’t confirmed.'); return; }
      S.revealed[d.id] = f;
      renderVault();
      break;
    }
    case 'vault-hide': delete S.revealed[d.id]; if (S.edit && S.edit.id === d.id) S.edit = null; renderVault(); break;
    case 'vault-copy': if (await call('vault-copy', { id: d.id, field: d.field })) toast('Copied. Clears in a minute.'); break;
    case 'share-paste': await call('share-paste', {}); break;
    case 'chrome-site-remove': S.s = await call('settings-set', { key: 'chromeSites', value: S.s.chromeSites.filter((h) => h !== d.host) }); renderVault(); break;
    case 'setup-install': b.disabled = true; { const r = await call('setup-install', d.id); if (r && !r.ok && r.message) toast(r.message); } break;
    // Signing in happens where it does for the agent: Codex here, Antigravity in its own command line.
    case 'img-signin': goTo('agents'); if (d.id === 'codex') { const sb = document.querySelector('[data-act="login"][data-id="codex"]'); if (sb) sb.click(); } break;
    case 'setup-all': b.disabled = true; await call('setup-install-all'); break;
    case 'setup-check': S.setup = null; renderSetup(); await loadSetup(true); break;
    case 'setup-remove': await call('setup-remove', d.id); await loadSetup(); break;
    case 'setup-add': {
      const v = ($('setupAdd').value || '').trim();
      if (!v) { $('setupAdd').focus(); return; }
      try { await call('setup-add', v); $('setupAdd').value = ''; await loadSetup(); } catch (err) { /* shown */ }
      break;
    }
    case 'never-remove': S.s = await call('settings-set', { key: 'vaultNever', value: S.s.vaultNever.filter((h) => h !== d.host) }); await loadVault(); break;
    default: break;
  }
});

document.addEventListener('change', async (e) => {
  const sel = e.target.closest('[data-set-select]');
  if (sel) { S.s = await call('settings-set', { key: sel.dataset.setSelect, value: sel.value }); renderAll(); return; }
  const am = e.target.closest('[data-agent-model]');
  if (am) {
    const id = am.dataset.agentModel;
    if (am.value === '__other') { S.other = id; renderAgents(); const f = document.querySelector(`[data-model="${id}"]`); if (f) f.focus(); return; }
    S.other = null;
    S.s = await call('settings-set', { key: 'models.' + id, value: am.value });
    renderAgents();
    return;
  }
  const ae = e.target.closest('[data-agent-effort]');
  if (ae) {
    const id = ae.dataset.agentEffort;
    S.s = await call('settings-set', { key: 'efforts.' + id, value: ae.value });
    return;
  }
  const model = e.target.closest('[data-model]');
  if (model) S.s = await call('settings-set', { key: 'models.' + model.dataset.model, value: model.value });
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  if (form.dataset.vaultForm) {
    const id = form.dataset.vaultForm;
    const fd = new FormData(form);
    const fields = {};
    for (const [k, v] of fd.entries()) if (!k.startsWith('__')) fields[k] = String(v);
    const editing = S.edit && S.edit.id;
    try {
      if (editing) {
        // Secret fields left empty mean “unchanged”.
        const item = S.vault.items.find((x) => x.id === id);
        for (const [k, , secret] of S.kinds[item.kind].fields) if (secret && !fields[k] && !S.revealed[id]) delete fields[k];
        await call('vault-update', { id, patch: { title: fd.get('__title'), site: fd.get('__site') || undefined, fields } });
        if (S.revealed[id]) S.revealed[id] = Object.assign({}, S.revealed[id], fields);
      } else {
        if (S.edit.kind === 'login' && !String(fd.get('__site') || '').trim()) { toast('Enter the site.'); return; }
        await call('vault-add', { kind: S.edit.kind, fields, site: fd.get('__site'), title: fd.get('__title') });
      }
    } catch (err) { return; }
    S.edit = null;
    await loadVault();
    toast(editing ? 'Saved' : 'Added to the vault');
    return;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id && e.target.id.startsWith('code-')) { const b = document.querySelector(`[data-act="login-code"][data-id="${e.target.id.slice(5)}"]`); if (b) b.click(); }
  if (e.key === 'Escape' && S.edit && !document.querySelector('.ui-dialog')) { S.edit = null; renderAll(); }
});

/* ---------- The section you're in ---------- */
function goTo(section) {
  const el = $(section);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const seen = new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('on', a.dataset.s === en.target.id);
}, { rootMargin: '-10% 0px -80% 0px' });
for (const s of document.querySelectorAll('main section')) seen.observe(s);

/* ---------- What you're typing ---------- */
// These are drawn again when something changes elsewhere (an agent signs in, a key is saved).
renderAgents = ui.keeping('agents', renderAgents);
renderImages = ui.keeping('images', renderImages);
renderSetup = ui.keeping('setup', renderSetup);
renderWorkspaces = ui.keeping('workspaces', renderWorkspaces);
renderSharing = ui.keeping('sharing', renderSharing);
renderVault = ui.keeping('vault', renderVault);
// Closing Settings counts as leaving the box you're in: it is saved first (src/tabs.js).
document.addEventListener('input', () => { api.invoke('unsaved', true).catch(() => {}); });
document.addEventListener('focusout', () => setTimeout(() => Promise.allSettled([...CALLS]).then(() => api.invoke('unsaved', false)).catch(() => {}), 0));
window.pylonLeave = async () => { if (document.activeElement) document.activeElement.blur(); await Promise.allSettled([...CALLS]); };

/* ---------- From the browser ---------- */
function prefs(p) {
  if (!p) return;
  document.body.classList.toggle('small', p.uiText === 'small');
  document.body.classList.toggle('large', p.uiText === 'large');
}
api.on('settings', (v) => { S.s = v; api.invoke('prefs').then(prefs); renderAll(); });
api.on('gate', () => {});
api.on('status', (st) => { if (st) { S.status = st; renderAgents(); renderCli(); loadImages(); } });
api.on('vault', () => loadVault());
api.on('setup', (l) => { S.setup = l; renderSetup(); renderAgents(); renderImages(); });
api.on('ws', () => loadWs());
api.on('memo', () => loadMemos());
api.on('pyl', (st) => { if (S.ws && st && st.ws && st.ws.cur !== S.ws.cur) loadWs(); });
api.on('pyl', () => { clearTimeout(memosTimer); memosTimer = setTimeout(loadMemos, 300); });
// pyl put on the PATH (or taken off) elsewhere, like Set up's Connect: the
// Command line section and its dot follow.
api.on('pyl', (st) => { if (st && typeof st.pylOnPath === 'boolean' && S.cli && !!S.cli.onPath !== st.pylOnPath) loadCli(); });
let memosTimer = null;
api.on('focus', (f) => { if (f && f.section) goTo(f.section); });
api.on('login', (m) => {
  if (m.state === 'waiting') S.login[m.id] = { state: 'waiting', url: m.url, note: m.note || '' };
  else if (m.state === 'done') S.login[m.id] = m.ok ? { state: 'done-ok' } : m.cancelled ? null : { state: 'failed', message: m.message };
  renderAgents();
  if (m.state === 'done' && m.ok) setTimeout(() => { if (S.login[m.id] && S.login[m.id].state === 'done-ok') { S.login[m.id] = null; renderAgents(); } }, 8000);
});

(async () => {
  const g = await call('settings-get');
  S.s = g.settings; S.search = g.search; S.kinds = g.kinds;
  prefs(await call('prefs'));
  renderAll();
  S.about = await call('about'); renderAbout();
  loadWs(); loadVault(); loadMemos(); loadCli(); loadPrivacy(); loadSetup(true); loadImages();
  await loadStatus();
  if (location.hash) goTo(location.hash.slice(1));
})();
