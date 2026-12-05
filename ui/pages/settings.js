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
  s: null, search: [], kinds: {}, status: null, login: {}, vault: null, revealed: {}, edit: null, confirm: null,
  memos: null, cli: null, privacy: null, about: null, msg: {},
};

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2200);
}
async function call(cmd, arg) {
  try { return await api.invoke(cmd, arg); } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method 'page': (Error: )?/, '')); throw e; }
}

/* ---------- Bits ---------- */
const seg = (key, options, value) => `<div class="seg" role="radiogroup">${options.map(([v, label]) =>
  `<button role="radio" aria-checked="${String(v) === String(value)}" class="${String(v) === String(value) ? 'on' : ''}" data-set="${esc(key)}" data-value="${esc(JSON.stringify(v))}">${esc(label)}</button>`).join('')}</div>`;
const toggle = (key, on) => `<button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${!!on}" data-set="${esc(key)}" data-value="${esc(JSON.stringify(!on))}"></button>`;
const row = (t, d, r, cls) => `<div class="row ${cls || ''}"><div class="l"><div class="t">${t}</div>${d ? `<div class="d">${d}</div>` : ''}</div>${r !== undefined ? `<div class="r">${r}</div>` : ''}</div>`;
const btn = (label, act, data, cls) => `<button class="btn ${cls || ''}" data-act="${act}"${Object.entries(data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${esc(label)}</button>`;
const state = (cls, text) => `<span class="state ${cls}">${esc(text)}</span>`;
const head = (title, lead) => `<h2>${esc(title)}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}`;
const msg = (key) => { const m = S.msg[key]; return m ? `<div class="msg ${m.bad ? 'bad' : 'ok'}">${esc(m.text)}</div>` : ''; };

/* ---------- Appearance ---------- */
function renderAppearance() {
  const v = S.s;
  $('appearance').innerHTML = head('Appearance')
    + '<div class="group">'
    + row('Theme', 'Websites that support it follow too.', seg('theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']], v.theme))
    + row('Text size', 'Pylon’s own text, not websites.', seg('uiText', [['small', 'Small'], ['default', 'Default'], ['large', 'Large']], v.uiText))
    + row('Page zoom', 'For websites. ⌘+ and ⌘− change one site.', seg('pageZoom', [[90, '90%'], [100, '100%'], [110, '110%'], [125, '125%']], v.pageZoom))
    + row('On opening', '', seg('restoreTabs', [[true, 'Reopen your tabs'], [false, 'Start fresh']], v.restoreTabs))
    + row('Search with', 'When what you type in the address bar isn’t an address.', `<select class="field" data-set-select="search">${S.search.map((x) => `<option value="${x.id}" ${x.id === v.search ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)
    + '</div>';
}

/* ---------- Coding agents ---------- */
function signInBlock(id, a) {
  const L = S.login[id];
  if (L && L.state === 'starting') return `<div class="sub">${state('warn', 'Opening the sign-in page…')}</div>`;
  if (a.signingIn || (L && L.state === 'waiting')) {
    return `<div class="sub"><div>${state('warn', 'Waiting for you')} <span class="d" style="color:var(--dim)">Approve in the sign-in tab that opened next to this one. It closes by itself when you’re done.</span></div>
<div class="codebox"><input class="field" style="flex:1" id="code-${id}" placeholder="If the page shows a code, paste it here" autocomplete="off" spellcheck="false">${btn('Continue', 'login-code', { id }, 'primary small')}</div>
${L && L.note ? `<div class="msg bad">${esc(L.note)}</div>` : ''}
<div class="codebox">${btn('Go to the sign-in tab', 'login-tab', { id }, 'small')}${btn('Cancel', 'login-cancel', { id }, 'small quiet')}</div></div>`;
  }
  if (L && L.state === 'failed') return `<div class="sub"><div class="msg bad">${esc(L.message)}</div></div>`;
  if (L && L.state === 'done-ok') return `<div class="sub"><div class="msg ok">Signed in. The sign-in tab closed by itself.</div></div>`;
  return '';
}

function agentCard(id, a, extra) {
  const name = AGENT[id];
  const using = S.s.agent === id;
  let st;
  if (!a.found) st = state('off', 'Not on this Mac');
  else if (!a.auth.signedIn) st = state('warn', 'Not signed in');
  else st = state('ok', 'Ready' + (a.auth.method ? ' · ' + a.auth.method.replace('claude.ai', 'claude.ai account') : ''));
  const install = id === 'claude' ? 'curl -fsSL https://claude.ai/install.sh | bash' : 'npm install -g @openai/codex';
  let out = `<div class="group">` + row(`${esc(name)}${using ? ' <span class="state ok" style="margin-left:4px">answers your requests</span>' : ''}`, a.found ? `Version ${esc(a.version)} · <span class="mono">${esc(a.path)}</span>` : 'Not installed. Install it, then press Check again.', st, 'head');
  if (!a.found && id === 'antigravity') {
    // The app (the editor) doesn't include the command line tasks need: it's a separate install.
    const cmd = 'curl -fsSL https://antigravity.google/cli/install.sh | bash';
    out += `<div class="sub">${a.app ? '<div class="msg">The Antigravity app is installed, but tasks need its command line (agy), a separate install:</div>' : ''}<div class="codebox"><code>${esc(cmd)}</code>${btn('Copy', 'copy', { text: cmd }, 'small')}${btn('Check again', 'check', {}, 'small')}</div><div class="msg">Then run <code>agy</code> once in Terminal to sign in with Google.</div></div>`;
  }
  else if (!a.found) out += `<div class="sub"><div class="codebox"><code>${esc(install)}</code>${btn('Copy', 'copy', { text: install }, 'small')}${btn('Check again', 'check', {}, 'small')}</div></div>`;
  else if (id === 'antigravity') {
    // agy signs in in its own window (Google, in the browser), the first time it's run.
    out += row('Sign in', a.auth.signedIn ? 'Signed in with Google.' : 'Run <code>agy</code> once in Terminal and sign in with Google, then press Check again.',
      a.auth.signedIn ? '' : `${btn('Copy', 'copy', { text: 'agy' }, 'small')}${btn('Check again', 'check', {}, 'small')}`);
    out += modelRows(id, name);
  } else {
    out += row('Sign in', a.auth.signedIn ? `Signed in${a.auth.method ? ' with ' + esc(a.auth.method) : ''}.` : `Not signed in, so it can’t run tasks yet.`,
      a.auth.signedIn ? btn('Sign in again', 'login', { id }, 'small') : btn('Sign in', 'login', { id }, 'primary small'));
    out += signInBlock(id, a);
    out += extra || '';
    out += modelRows(id, name);
  }
  return out + '</div>';
}

// Model and effort: menus of what the agent offers. "Default" is what its own setup uses (shown).
function modelRows(id, name) {
  const o = (S.status.options || {})[id] || { models: [], efforts: [] };
  const cur = S.s.models[id] || '';
  const eff = (S.s.efforts || {})[id] || '';
  const listed = o.models.some((m) => m.id === cur);
  const other = !!cur && !listed || S.other === id;
  const opt = (v, label, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
  const model = `<select class="field" data-agent-model="${id}">`
    + opt('', `Default${o.model ? ' · ' + o.model : ''}`, !cur && !other)
    + o.models.map((m) => opt(m.id, m.name, m.id === cur)).join('')
    + opt('__other', 'Other…', other) + '</select>'
    + (other ? `<input class="field mono" style="width:170px;margin-left:8px" data-model="${id}" value="${esc(listed ? '' : cur)}" placeholder="model name" spellcheck="false">` : '');
  const m = o.models.find((x) => x.id === (cur || o.model));
  const levels = (m && m.efforts.length ? m.efforts : o.efforts).concat(eff && !(m && m.efforts.length ? m.efforts : o.efforts).includes(eff) ? [eff] : []);
  const effort = `<select class="field" data-agent-effort="${id}">` + opt('', `Default${o.effort ? ' · ' + o.effort : ''}`, !eff)
    + levels.map((l) => opt(l, l === 'xhigh' ? 'Extra high' : l[0].toUpperCase() + l.slice(1), l === eff)).join('') + '</select>';
  return row('Model', `What ${esc(name)} runs tasks with. Default: its own setting.`, model)
    + row('Effort', 'How hard it thinks. Higher is slower and costs more.', effort);
}

function renderAgents() {
  const st = S.status;
  let h = head('Agents', 'Tasks here run Claude Code or Codex on this Mac, with only the <code>pyl</code> command.');
  if (!st) { $('agents').innerHTML = h + '<div class="group"><div class="empty">Checking what’s on this Mac…</div></div>'; return; }
  h += '<div class="group">' + row('Runs new tasks', 'A task can pick another. Memos stay either way.', seg('agent', [['claude', 'Claude Code'], ['codex', 'Codex'], ['antigravity', 'Antigravity']], S.s.agent)) + '</div>';
  h += '<h3>Claude Code</h3>' + agentCard('claude', st.claude, '');
  h += '<h3>Codex</h3>' + agentCard('codex', st.codex, '');
  if (st.antigravity) h += '<h3>Antigravity</h3>' + agentCard('antigravity', st.antigravity, '');
  $('agents').innerHTML = h;
  const needs = !st[S.s.agent].found || !st[S.s.agent].auth.signedIn;
  $('flagAgents').hidden = !needs;
}

/* ---------- Approval ---------- */
function renderApproval() {
  const g = S.s.gate;
  const ga = (k) => seg('gate.' + k, [['allow', 'Go ahead'], ['ask', 'Ask']], g[k]);
  $('approval').innerHTML = head('Approval', 'What agents may do without asking. Each connection can change these on its page.')
    + '<div class="group">'
    + row('Reading', 'Pages, screenshots, GET requests, commands like <code>ls</code>.', ga('read'))
    + row('Changing', 'Clicks, forms, POST and PUT, commands that write.', ga('change'))
    + row('Risky', 'Delete, pay, refund, send; DELETE requests; <code>rm</code> and the like.', ga('danger'))
    + row('sudo, and changes on production servers', '', ga('sudo'))
    + row('First use of a connection', 'Once per agent and connection.', ga('first'))
    + row('Signing in, codes, CAPTCHAs', 'Agents never see these.', '<span class="fixed">Always you</span>')
    + '</div><div class="group" style="margin-top:12px">'
    + row('How long an agent waits for you', '', seg('gate.wait', [[5, '5 min'], [30, '30 min'], [120, '2 hours'], [0, 'Until I answer']], g.wait))
    + '</div>';
}

/* ---------- Memos ---------- */
function renderMemos() {
  const M = S.memos;
  let h = head('Memos', 'What agents learned about each connection: what to know first, a map, functions that worked, and pitfalls. Agents read it before they start.');
  if (!M) { $('memos').innerHTML = h; return; }
  if (!M.length) { $('memos').innerHTML = h + '<div class="group"><div class="empty">No connections yet.</div></div>'; return; }
  h += '<div class="group">' + M.map((m) => row(`${m.icon ? `<span class="chip fav"><img src="${esc(m.icon)}" alt=""></span>` : `<span class="chip" style="background:${esc(m.color)};color:${esc(m.fg || '#fff')}">${esc(m.letter)}</span>`}${esc(m.name)} <span class="fixed" style="font-weight:400">${KIND_LABEL[m.kind] || ''}</span>`,
    `${m.before} to know first · ${m.functions} function${m.functions === 1 ? '' : 's'} · ${m.pitfalls} pitfall${m.pitfalls === 1 ? '' : 's'}`, btn('Open', 'open-conn', { id: m.id }, 'small quiet'))).join('') + '</div>';
  $('memos').innerHTML = h;
}

/* ---------- Workspaces ---------- */
// Separate places for separate work: each has its own folder and apps; connections are shared.
function renderWorkspaces() {
  const W = S.ws;
  let h = head('Workspaces', 'Separate places for separate work. Each has its own folder in ~/Pylon, with its own Files, Notes, Sheets, Calendar and tasks. Connections are shared: a connection’s page says which workspaces it’s in, and a task uses only its own workspace’s.');
  if (!W) { $('workspaces').innerHTML = h; return; }
  h += '<div class="group">' + W.list.map((w) => {
    const cur = w.id === W.cur;
    const name = `<input class="field wsname" data-ws-name="${esc(w.id)}" value="${esc(w.name)}" spellcheck="false" aria-label="Name of ${esc(w.name)}">`;
    const what = `<span class="mono">${esc(w.folder)}</span> · ${w.conns} connection${w.conns === 1 ? '' : 's'} · ${w.tasks} task${w.tasks === 1 ? '' : 's'}`;
    let r = (cur ? state('ok', 'Shown') : btn('Switch to it', 'ws-switch', { id: w.id }, 'small quiet')) + btn('Show in Finder', 'ws-reveal', { id: w.id }, 'small quiet');
    if (W.list.length > 1) r += btn('Remove…', 'confirm', { key: 'ws:' + w.id }, 'small quiet');
    let out = row(name, what, r);
    if (S.confirm === 'ws:' + w.id) {
      const moves = w.only.length ? ` ${w.only.length === 1 ? `${esc(w.only[0])} is` : `${w.only.length} connections (${esc(w.only.slice(0, 4).join(', '))}${w.only.length > 4 ? '…' : ''}) are`} only in it, so ${w.only.length === 1 ? 'it moves' : 'they move'} to ${esc((W.list.find((x) => x.id !== w.id && (cur ? true : x.id === W.cur)) || {}).name || 'another workspace')}.` : '';
      out += `<div class="sub wsconfirm"><span class="confirm">Remove ${esc(w.name)}? Its folder goes to the Trash with its notes, sheets and files${w.tasks ? `, and its ${w.tasks} task${w.tasks === 1 ? ' leaves' : 's leave'} the list` : ''}.${moves}</span>${btn('Remove', 'ws-remove', { id: w.id }, 'small danger')}${btn('Keep it', 'confirm-cancel', {}, 'small quiet')}</div>`;
    }
    return out;
  }).join('') + row(`<input class="field wsname" id="wsAdd" placeholder="New workspace, like Tea shop" spellcheck="false" aria-label="New workspace">`, '', btn('Add', 'ws-add', {}, 'small')) + '</div>' + msg('ws');
  $('workspaces').innerHTML = h;
}
async function loadWs() { S.ws = await call('ws-list'); if (!document.activeElement || !document.activeElement.classList.contains('wsname')) renderWorkspaces(); }
async function wsRename(input) {
  const w = S.ws.list.find((x) => x.id === input.dataset.wsName);
  const name = input.value.trim();
  if (!w || name === w.name) return;
  if (!name) { input.value = w.name; return; }
  try { S.ws = await call('ws-rename', { id: w.id, name }); toast('Renamed'); } catch (e) { input.value = w.name; }
}
async function wsAdd() {
  const i = $('wsAdd'), name = i ? i.value.trim() : '';
  if (!name) { if (i) i.focus(); return; }
  try { S.ws = await call('ws-add', name); renderWorkspaces(); toast(`Added ${name}`); } catch (e) { /* shown */ }
}
document.addEventListener('keydown', (e) => {
  if (e.target.dataset && e.target.dataset.wsName !== undefined) { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { const w = S.ws.list.find((x) => x.id === e.target.dataset.wsName); e.target.value = w ? w.name : ''; e.target.blur(); } }
  if (e.target.id === 'wsAdd' && e.key === 'Enter') wsAdd();
});
document.addEventListener('focusout', (e) => { if (e.target.dataset && e.target.dataset.wsName !== undefined) wsRename(e.target); });

/* ---------- Sharing ---------- */
function renderSharing() {
  let h = head('Sharing', 'Share a sheet or a note with a link. Whoever opens it adds it to their Pylon; you both keep a copy and see each other’s changes.');
  h += '<div class="group">' + row('Your name', 'What people you share with see', `<input class="field" data-set-text="yourName" value="${esc(S.s.yourName)}" placeholder="As on this Mac" spellcheck="false" aria-label="Your name">`)
    + row('Relay', 'Where shared things meet. It passes changes on sealed: it can’t read them. Empty: Pylon’s own.', `<input class="field mono" data-set-text="shareRelay" value="${esc(S.s.shareRelay)}" placeholder="https://relay.pylonapp.dev" spellcheck="false" aria-label="Relay address">`)
    + row('A link someone sent you', 'Opening it in Pylon adds it too', btn('Paste link', 'share-paste', {}, 'small')) + '</div>';
  $('sharing').innerHTML = h;
}
document.addEventListener('focusout', async (e) => {
  const f = e.target.dataset && e.target.dataset.setText;
  if (!f || e.target.value.trim() === (S.s[f] || '')) return;
  try { S.s = await call('settings-set', { key: f, value: e.target.value }); toast('Saved'); } catch (err) { e.target.value = S.s[f] || ''; }
});
document.addEventListener('keydown', (e) => { if (e.target.dataset && e.target.dataset.setText && e.key === 'Enter') e.target.blur(); });

/* ---------- Command line ---------- */
function renderCli() {
  const C = S.cli;
  let h = head('Command line', 'Any agent can use Pylon through one command, <code>pyl</code>. Nothing to configure.');
  if (!C) { $('cli').innerHTML = h; return; }
  h += '<div class="group">';
  if (C.onPath) h += row('<code>pyl</code> is on your PATH', `<span class="mono">${esc(C.onPath)}</span> → <span class="mono">${esc(C.bin)}</span>`, state('ok', 'Ready'));
  else {
    h += row('Put <code>pyl</code> on your PATH', C.taken ? `There’s already a different <span class="mono">pyl</span> at <span class="mono">${esc(C.taken)}</span>. Use the full path below.` : `Adds a link at <span class="mono">${esc(C.link)}</span>.${C.linkDirOnPath ? '' : ' Add that folder to your PATH.'}`,
      C.taken ? '' : btn('Add the link', 'cli-install', {}, 'primary small'));
  }
  h += row('Full path', `<span class="mono">${esc(C.bin)}</span>`, btn('Copy', 'copy', { text: C.bin }, 'small quiet'));
  h += '</div>';
  h += '<h3>Tell your agents<span class="aside">For CLAUDE.md, AGENTS.md, or your agent’s instructions</span></h3>';
  h += `<div class="group"><div class="sub" style="background:transparent"><pre class="snippet">${esc(C.snippet)}</pre><div class="codebox">${btn('Copy', 'copy', { text: C.snippet }, 'small')}</div></div></div>`;
  h += '<h3>Commands<span class="aside"><code>pyl help</code> has every option</span></h3><div class="group keys">' + [
    ['pyl list | about &lt;conn&gt; | remove &lt;conn&gt;', 'The connections and whether they’re ready'],
    ['pyl add web | api | ssh …', 'Save a website, API or server as a connection'],
    ['pyl memo &lt;conn&gt; [add | remove …]', 'What agents learned about it: before, map, function, pitfall'],
    ['pyl web &lt;conn&gt; open | read | text | find | click | type | key | scroll | wait | screenshot', 'A website, in its own tab here'],
    ['pyl web &lt;conn&gt; guide &lt;ref&gt; "&lt;what to do&gt;" …', 'Show you the steps that are yours on the page, and wait'],
    ['pyl web &lt;conn&gt; download | keep …', 'A file or a secret from the page, into the vault or Files'],
    ['pyl web &lt;conn&gt; requests | request | fetch …', 'The API calls the page makes, to use them directly'],
    ['pyl api &lt;conn&gt; &lt;METHOD&gt; &lt;path&gt;', 'An API, with the sign-in added'],
    ['pyl ssh &lt;conn&gt; -- &lt;command&gt; | put | get …', 'A server, over your session; copy files there and back'],
    ['pyl run | call &lt;conn&gt; …', 'Scripts and saved functions that use connections'],
    ['pyl on &lt;conn&gt; "&lt;when&gt;" do task "…" · pyl triggers', 'Start a task when something happens'],
    ['pyl limit &lt;conn&gt; …', 'How fast agents may use a connection'],
    ['pyl browse &lt;url&gt;', 'Any public page: its text, links or a picture'],
    ['pyl notes | files | sheet | calendar …', 'Pylon’s apps'],
    ['pyl ask "&lt;question&gt;"', 'Ask you, with answers to pick'],
    ['pyl vault list | import | use …', 'What’s in the vault (names only), and which connection uses it'],
  ].map(([a, b]) => `<div><code>${a}</code></div><div style="color:var(--dim)">${b}</div>`).join('') + '</div>';
  const st = S.status;
  if (st) {
    h += '<h3>MCP<span class="aside">Optional: the older way in, for agents that only take MCP</span></h3><div class="group">'
      + row('Stdio command', `<span class="mono">${esc(st.bridge)}</span>`, btn('Copy', 'copy', { text: st.bridge }, 'small quiet'))
      + row('Address and token', `<span class="mono">${esc(st.url)}</span>`, btn('Copy both', 'copy', { text: st.httpSetup }, 'small quiet')
        + (S.confirm === 'token' ? `<span class="confirm">pyl keeps working; MCP clients over HTTP need adding again.</span>${btn('New token', 'token-new', {}, 'small danger')}${btn('Cancel', 'confirm-cancel', {}, 'small quiet')}` : btn('New token', 'confirm', { key: 'token' }, 'small quiet')))
      + '</div>';
  }
  $('cli').innerHTML = h;
  $('flagCli').hidden = !!C.onPath;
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
  h += `<label>Name</label><input class="field" name="__title" value="${esc(item ? item.title : '')}" placeholder="${kind === 'login' ? 'The site, if left empty' : kind === 'address' ? 'Home, Work…' : 'Optional'}">`;
  if (kind === 'login') h += `<label>Site</label><input class="field mono" name="__site" value="${esc(item ? item.site : '')}" placeholder="github.com" spellcheck="false" required>`;
  for (const [key, label] of k.fields) {
    const v = item && secretKeys.has(key) && !S.revealed[item.id] ? '' : f[key] || '';
    const ph = item && secretKeys.has(key) && !S.revealed[item.id] ? 'Unchanged' : '';
    if (key === 'text') h += `<label>${esc(label)}</label><textarea class="field" rows="4" name="${key}" placeholder="${ph}">${esc(v)}</textarea>`;
    else h += `<label>${esc(label)}</label><input class="field${secretKeys.has(key) ? ' mono' : ''}" type="${secretKeys.has(key) ? 'password' : 'text'}" name="${key}" value="${esc(v)}" placeholder="${ph}" autocomplete="off" spellcheck="false">`;
  }
  h += `<div class="actions"><button class="btn primary small" type="submit">${item ? 'Save' : 'Add to vault'}</button>${btn('Cancel', 'vault-cancel', {}, 'small quiet')}</div></form></div>`;
  return h;
}

function renderVault() {
  const V = S.vault;
  let h = head('Vault', 'Encrypted with your Mac’s Keychain. Agents see names only, never values.');
  if (!V) { $('vault').innerHTML = h + '<div class="group"><div class="empty">Opening…</div></div>'; return; }
  if (!V.available) { $('vault').innerHTML = h + '<div class="group"><div class="empty">Unavailable: the vault needs your Mac’s Keychain.</div></div>'; return; }
  h += '<div class="group">' + row('Offer to save what you type', 'Passwords, cards and addresses, after a form is sent.', toggle('vaultOffer', S.s.vaultOffer));
  if (V.never && V.never.length) h += row('Never offer on', `<div class="chips" style="margin-top:6px">${V.never.map((n) => `<span class="pill">${esc(n)}<button data-act="never-remove" data-host="${esc(n)}" aria-label="Offer on ${esc(n)} again">×</button></span>`).join('')}</div>`);
  h += row('Add', '', `<div class="adds">${ADDABLE.map((k) => btn('+ ' + S.kinds[k].name, 'vault-new', { kind: k }, 'small')).join('')}</div>`);
  if (S.edit && S.edit.kind && !S.edit.id) h += vaultForm(S.edit.kind, null);
  h += '</div>';
  if (!V.items.length && !(S.edit && S.edit.kind)) h += '<div class="group" style="margin-top:12px"><div class="empty">Empty.</div></div>';
  for (const kind of KIND_ORDER) {
    const items = V.items.filter((i) => i.kind === kind);
    if (!items.length) continue;
    h += `<h3>${KIND_PLURAL[kind]}<span class="aside">${items.length}</span></h3><div class="group">`;
    for (const i of items) {
      const open = !!S.revealed[i.id];
      const confirming = S.confirm === 'vault:' + i.id;
      const acts = confirming
        ? `<span class="confirm">Delete for good?</span>${btn('Delete', 'vault-delete', { id: i.id }, 'small danger')}${btn('Keep', 'confirm-cancel', {}, 'small quiet')}`
        : (kind === 'passkey' || kind === 'sshkey' ? '' : btn(open ? 'Hide' : 'Show', open ? 'vault-hide' : 'vault-show', { id: i.id }, 'small quiet') + btn('Edit', 'vault-edit', { id: i.id }, 'small quiet')) + btn('Delete', 'confirm', { key: 'vault:' + i.id }, 'small quiet');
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
  const clear = (what, label, warn) => (S.confirm === 'clear:' + what
    ? `<span class="confirm">${esc(warn)}</span>${btn(label, 'clear', { what }, 'small danger')}${btn('Cancel', 'confirm-cancel', {}, 'small quiet')}`
    : btn(label, warn ? 'confirm' : 'clear', warn ? { key: 'clear:' + what } : { what }, 'small'));
  $('privacy').innerHTML = head('Privacy', 'What Pylon keeps on your Mac, apart from your other browsers.')
    + '<div class="group">'
    + row('Website sign-ins', 'Cookies.', clear('cookies', 'Sign out everywhere', 'You’ll sign in to every website again.'))
    + row('Site data', 'Local storage, databases, offline files.', clear('storage', 'Clear site data', 'Sites lose what they saved here.'))
    + row('Cache', P ? kb(P.cache) : '…', clear('cache', 'Clear cache'))
    + row('Screenshots agents took', P ? `${P.shots.files} file${P.shots.files === 1 ? '' : 's'}, ${kb(P.shots.bytes)}` : '…', clear('shots', 'Delete them'))
    + row('Activity log', P ? `${P.activity} command${P.activity === 1 ? '' : 's'}` : '…', clear('activity', 'Clear it', 'The log of pyl commands is deleted.'))
    + '</div>';
}

// Installed Pylon (install.sh) updates itself; one run from a checkout updates with git pull.
function updateLine(u) {
  if (!u || !u.installed) return ' · runs this checkout (git pull to update)';
  if (u.checking) return ' · checking for updates…';
  if (u.ready) return ` · ${esc(u.ready)} is ready`;
  if (u.error) return ` · couldn’t check for updates (${esc(u.error)})`;
  return u.latest ? ' · up to date' : '';
}
function updateBtn(u) {
  if (!u || !u.installed) return '';
  return u.ready ? btn('Restart to update', 'update-restart', {}, 'small') : btn('Check for updates', 'update-check', {}, 'small quiet');
}
function renderAbout() {
  const A = S.about;
  if (!A) return;
  $('about').innerHTML = head('About') + '<div class="group">'
    + row('Pylon', `Version ${esc(A.version)} · Electron ${esc(A.electron)} · Chromium ${esc(A.chrome)}${updateLine(A.update)}`, updateBtn(A.update))
    + row('Data folder', `<span class="mono">${esc(A.data)}</span>`, btn('Show in Finder', 'reveal-data', {}, 'small quiet'))
    + row('Shortcuts', 'New task ⌘N · New tab ⌘T (on a website: its signed-in page) · Add a connection ⇧⌘N · Close tab ⌘W · Address ⌘L · Settings ⌘, · Tabs ⌘1–9')
    + '</div>';
}

function renderAll() {
  if (!S.s) return;
  renderAppearance(); renderWorkspaces(); renderSharing(); renderAgents(); renderApproval(); renderMemos(); renderCli(); renderVault(); renderPrivacy(); renderAbout();
}

/* ---------- Loading ---------- */
async function loadStatus() { S.status = await call('status'); renderAgents(); renderCli(); }
async function loadVault() { S.vault = await call('vault-list'); renderVault(); }
async function loadMemos() { S.memos = await call('memos'); renderMemos(); }
async function loadCli() { S.cli = await call('cli-info'); renderCli(); }
async function loadPrivacy() { S.privacy = await call('privacy-info'); renderPrivacy(); }

/* ---------- Doing things ---------- */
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
    case 'copy-token': await call('copy-token'); toast('Token copied'); break;
    case 'update-check': S.about.update = Object.assign({}, S.about.update, { checking: true }); renderAbout(); S.about.update = await call('update-check'); renderAbout(); if (S.about.update && !S.about.update.ready && !S.about.update.error) toast('Pylon is up to date'); break;
    case 'update-restart': await call('update-restart'); break;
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
    case 'cli-install': { try { S.cli = await call('cli-install'); toast('pyl is on your PATH'); } catch (err) { /* shown */ } renderCli(); break; }
    case 'open-conn': call('open-conn', d.id); break;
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
      S.msg[d.id] = r.ok ? { text: d.act === 'agent-add' ? `Added to ${name}. Restart ${name}, or reload its MCP servers, and the browser’s tools appear.` : `Removed from ${name}.` } : { bad: true, text: r.message };
      renderAgents();
      break;
    }
    case 'tabs-mode':
      if (d.mode === 'hidden') S.s = await call('settings-set', { key: 'sideHidden', value: true });
      else { await call('settings-set', { key: 'tabs', value: d.mode }); S.s = await call('settings-set', { key: 'sideHidden', value: false }); }
      renderAll();
      break;
    case 'confirm': S.confirm = d.key; renderAll(); break;
    case 'ws-switch': S.ws = await call('ws-switch', d.id); renderWorkspaces(); break;
    case 'ws-reveal': call('ws-reveal', d.id); break;
    case 'ws-add': wsAdd(); break;
    case 'ws-remove': {
      const w = S.ws.list.find((x) => x.id === d.id);
      try { S.ws = await call('ws-remove', d.id); S.confirm = null; renderWorkspaces(); toast(`Removed ${w ? w.name : 'it'}; its folder is in the Trash`); } catch (e) { S.confirm = null; renderWorkspaces(); }
      break;
    }
    case 'confirm-cancel': S.confirm = null; renderAll(); break;
    case 'token-new': S.confirm = null; S.status = Object.assign({}, S.status, await call('token-new')); renderCli(); renderAgents(); toast('New token made'); break;
    case 'clear': S.confirm = null; toast(await call('clear', d.what)); loadPrivacy(); break;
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
      if (!f) { toast('Not shown: it wasn’t confirmed.'); return; }
      S.revealed[d.id] = f;
      renderVault();
      break;
    }
    case 'vault-hide': delete S.revealed[d.id]; if (S.edit && S.edit.id === d.id) S.edit = null; renderVault(); break;
    case 'vault-copy': if (await call('vault-copy', { id: d.id, field: d.field })) toast('Copied. Cleared from the clipboard in a minute.'); break;
    case 'vault-delete': S.confirm = null; delete S.revealed[d.id]; await call('vault-remove', d.id); await loadVault(); toast('Deleted'); break;
    case 'share-paste': await call('share-paste', {}); break;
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
    toast(am.value ? `${AGENT[id]} will use ${am.options[am.selectedIndex].text}` : `${AGENT[id]} will use its default model`);
    return;
  }
  const ae = e.target.closest('[data-agent-effort]');
  if (ae) {
    const id = ae.dataset.agentEffort;
    S.s = await call('settings-set', { key: 'efforts.' + id, value: ae.value });
    toast(ae.value ? `${AGENT[id]} effort: ${ae.value}` : `${AGENT[id]} will use its default effort`);
    return;
  }
  const model = e.target.closest('[data-model]');
  if (model) { S.s = await call('settings-set', { key: 'models.' + model.dataset.model, value: model.value }); toast(model.value.trim() ? `${AGENT[model.dataset.model]} will use ${model.value.trim()}` : `${AGENT[model.dataset.model]} will use its default model`); }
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
        if (S.edit.kind === 'login' && !String(fd.get('__site') || '').trim()) { toast('Give the site this sign-in is for.'); return; }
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
  if (e.key === 'Escape' && (S.edit || S.confirm)) { S.edit = null; S.confirm = null; renderAll(); }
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

/* ---------- From the browser ---------- */
function prefs(p) {
  if (!p) return;
  document.body.classList.toggle('small', p.uiText === 'small');
  document.body.classList.toggle('large', p.uiText === 'large');
}
api.on('settings', (v) => { S.s = v; api.invoke('prefs').then(prefs); renderAll(); });
api.on('gate', () => {});
api.on('status', (st) => { if (st) { S.status = st; renderAgents(); renderCli(); } });
api.on('vault', () => loadVault());
api.on('ws', () => loadWs());
api.on('memo', () => loadMemos());
api.on('pyl', (st) => { if (S.ws && st && st.ws && st.ws.cur !== S.ws.cur) loadWs(); });
api.on('pyl', () => { clearTimeout(memosTimer); memosTimer = setTimeout(loadMemos, 300); });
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
  loadWs(); loadVault(); loadMemos(); loadCli(); loadPrivacy();
  await loadStatus();
  if (location.hash) goTo(location.hash.slice(1));
})();
