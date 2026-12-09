'use strict';
// A connection's page: its status, its tasks and schedules, its memo, how you sign in, and what agents
// may do. What agents need (functions, calls, the command line) is in the memo and pyl, not here.
const ID = params.get('id');
const V = { d: null, replacing: false, checking: false, test: '', allTasks: false };

// What agents ask before here, besides the task's mode: only ever more.
const ASK_BEFORE = [['', 'Task’s mode'], ['risky', 'Risky steps'], ['changes', 'Changes']];
const KIND = { web: 'Website', api: 'API', ssh: 'SSH', app: 'App' };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const CLOCK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.4"/></svg>';
const DOC = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h6l2.5 2.5v8.5H4z"/><path d="M6 7.5h4.5M6 10h4.5"/></svg>';
const DOTS = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/></svg>';
// A section: its title (ui-section), then its rows in a card.
const head = (title, right, count) => `<div class="ui-section-head"><h2>${title}</h2>${count ? `<span class="ui-count">${count}</span>` : ''}${right ? '<span class="ui-spacer"></span>' + right : ''}</div>`;
// A task's state as a mark: the caret while an agent works, a dot otherwise.
const MARK = (st) => (st === 'running' ? '<span class="ui-caret"></span>' : `<span class="ui-dot${st === 'needs' ? ' agent' : st === 'done' ? ' ok' : st === 'failed' ? ' bad' : ''}"></span>`);
// One setting on one line: what, its value, and the buttons for it.
const kv = (k, v, btns) => `<div class="xrow kv"><span class="k">${k}</span><span class="v ell">${v}</span>${btns || ''}</div>`;
const btn = (act, label, primary) => `<button class="ui-button sm${primary ? ' primary' : ''}" data-act="${act}">${label}</button>`;

// Sign-in (a site, a server) or Access (an API): only what you'd change yourself.
function signSection(c) {
  let rows = '', hint = '';
  if (c.kind === 'web') {
    rows = kv('Opens', esc((c.home || c.url).replace(/^https?:\/\//, '').replace(/\/$/, '')), btn('open', c.state === 'needs' ? 'Sign in' : 'Open tab', c.state === 'needs'));
    hint = V.d.twin ? `Separate from ${esc(V.d.twin)}. Sign in with this connection’s account.`
      : c.state === 'needs' ? 'Sign in on its tab.' : '';
  } else if (c.kind === 'api') {
    const s = V.d.secret, t = c.auth.type;
    const what = t === 'aws' ? 'Access key' : t === 'basic' ? 'Login' : t === 'client' ? 'Client ID' : t === 'header' ? 'Key' : 'Token';
    if (t === 'none') rows = kv('Sign-in', 'None needed');
    else if (V.replacing) {
      const two = { aws: ['Access key ID', 'Secret access key'], client: ['Client ID', 'Client secret'], basic: ['Username', 'Password'] }[t];
      rows = two
        ? `<form class="xrow xform" id="secretForm"><input class="ui-field${t !== 'basic' ? ' mono' : ''}" name="username" placeholder="${two[0]}" aria-label="${two[0]}" autocomplete="off" spellcheck="false"><input class="ui-field${t !== 'basic' ? ' mono' : ''}" name="password" type="password" placeholder="${two[1]}" aria-label="${two[1]}" autocomplete="off"><button class="ui-button sm primary">Save</button></form>`
        : `<form class="xrow xform" id="secretForm"><input class="ui-field mono" name="token" type="password" placeholder="New ${what.toLowerCase()}" aria-label="New ${what.toLowerCase()}" autocomplete="off" spellcheck="false"><button class="ui-button sm primary">Save</button></form>`;
    } else {
      rows = kv(what, s ? esc(s.title) : '<span class="ui-hint">None</span>', btn('replace', s ? 'Replace' : 'Add', !s));
      // A client ID's token: Pylon gets it, and a new one when it runs out.
      if (t === 'client' && s) {
        const k = V.d.token, ago = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
        const lasts = k ? Math.round((k.until - k.at) / 3600000) : 0;
        rows += kv('Token', k ? `<span title="Lasts ${lasts >= 1 ? lasts + ' h' : Math.round((k.until - k.at) / 60000) + ' min'}. Pylon gets a new one when it runs out.">Renewed ${ago(Date.now() - k.at)}</span>` : '<span class="ui-hint">Got on first use</span>', btn('renew', 'Renew now'));
      }
    }
    if (!s && t !== 'none' && !V.replacing) hint = t === 'aws' ? 'Use an IAM user with only the access agents need.' : '';
  } else {
    const open = c.state === 'ok', k = V.d.sshKey, pw = V.d.sshPassword;
    rows = kv('Session', open ? 'Open' : '<span class="ui-hint">Closed</span>', open ? btn('close-session', 'Close') : `<button class="ui-button sm primary" data-act="open" ${V.connecting ? 'disabled' : ''}>${V.connecting ? 'Signing in…' : 'Sign in'}</button>`)
      + kv('Key', k ? `<span title="${esc(`In your vault. ${k.fingerprint || ''}`)}">${esc(k.title)}</span>${k.passphrase ? ' <span class="ui-hint">· has a passphrase</span>' : ''}` : '<span class="ui-hint">None</span>', btn('key', k ? 'Change' : 'Choose file'))
      + (V.pwForm ? `<form class="xrow xform" id="pwForm"><input class="ui-field" name="username" value="${esc(c.user || '')}" placeholder="Username" aria-label="Username" autocomplete="off" spellcheck="false"><input class="ui-field" name="password" type="password" placeholder="Password" aria-label="Password" autocomplete="off"><button class="ui-button sm primary">Save</button></form>`
        : kv('Password', pw ? `<span title="In your vault">${esc(pw.title)}</span>` : '<span class="ui-hint">None</span>', pw ? btn('pw', 'Change') + btn('pw-remove', 'Remove') : btn('pw', 'Add')));
  }
  if (V.test) hint = esc(V.test);
  return `<section class="ui-section">${head(c.kind === 'api' ? 'Access' : 'Sign-in')}<div class="ui-rows xbox">${rows}</div>${hint ? `<div class="xnote">${hint}</div>` : ''}</section>`;
}

// What agents ask before here (stricter than the task's mode, never looser), and how fast.
function agentsSection(c) {
  const always = Object.keys(c.always || {}).filter((k) => c.always[k]);
  let h = `<div class="xrow" title="Stricter than the task’s mode, never looser"><span class="grow">Ask before</span><select class="ui-field xsel" id="askBefore" aria-label="Ask before">${ASK_BEFORE.map(([k, l]) => `<option value="${k}"${(c.askBefore || '') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
  const p = V.d.pace;
  if (p) {
    const names = [['careful', 'Careful'], ['normal', 'Normal'], ['fast', 'Fast'], ['off', 'No limit']].concat(p.name === 'custom' ? [['custom', 'Set by an agent']] : []);
    h += `<div class="xrow"><span class="grow" title="How fast scripts may call it">Speed</span><select class="ui-field xsel" id="pace" title="${esc(cap(p.words))}" aria-label="Speed">${names.map(([k, l]) => `<option value="${k}"${p.name === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
  }
  const note = always.length ? `Changes here go ahead: you chose Always allow.` : c.askBefore ? 'Asks before more than the task’s mode.' : 'Follows the task’s mode.';
  const prod = c.kind === 'ssh' ? `<label class="xcheck"><input class="ui-check" type="checkbox" id="prod"${c.production ? ' checked' : ''}>Production server: changes count as risky</label>` : '';
  return `<section class="ui-section">${head('Agents', '<button class="ui-button quiet sm" data-act="approval-settings">Approval settings</button>')}<div class="ui-rows xbox">${h}</div><div class="xnote">${note}</div>${prod}</section>`;
}

// Its tasks, with what runs on a schedule (its triggers) on top.
function workSection() {
  const T = V.d.tasks, R = (V.trig && V.trig.list) || [];
  const count = (st) => T.filter((t) => t.status === st).length;
  const bits = [count('needs') && `${count('needs')} need${count('needs') === 1 ? 's' : ''} you`, count('running') && `${count('running')} running`, count('done') && `${count('done')} done`, R.length && `${R.length} scheduled`].filter(Boolean);
  const when = (t) => (!t.on ? 'Off' : t.last && !t.last.ok ? '<span class="bad">Failed</span>' : t.next ? 'next ' + esc(new Date(t.next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })) : t.last ? esc(ago(t.last.at)) : '');
  const trow = (t) => `<div class="xrow trig${t.on ? '' : ' off'}"><span class="ic">${CLOCK}</span><span class="ttl ell" title="${esc(cap(t.doWords))}">${esc(cap(t.name || t.doWords))}</span><span class="sub ell">${esc(cap(t.whenWords))}${t.ifWords ? `, if ${esc(t.ifWords)}` : ''}</span><span class="w">${when(t)}</span><button class="ui-button ui-icon-button sm rd" data-trigmenu="${esc(t.id)}" aria-label="More" aria-haspopup="menu">${DOTS}</button></div>`;
  const shown = V.allTasks ? T : T.slice(0, 8);
  const row = (t) => `<button class="xrow task" data-task="${esc(t.id)}">${MARK(t.status)}<span class="ttl ell">${esc(t.title)}</span><span class="st ${esc(t.status)}">${esc(STATUS[t.status] || t.status)}${t.status === 'needs' && t.waiting ? ' · ' + esc(t.waiting) : ''}</span><span class="w">${esc(ago(t.created))}</span></button>`;
  const body = R.map(trow).join('') + shown.map(row).join('') + (T.length > shown.length ? `<button class="xrow more" data-act="all-tasks">Show all ${T.length}</button>` : '');
  return `<section class="ui-section">${head('Tasks', '', bits.join(' · '))}${body ? `<div class="ui-rows xbox">${body}</div>` : '<p class="ui-hint">No tasks yet.</p>'}</section>`;
}

// The memo is the agents' own notes: here only whether there is one, and a way in.
function memoRow(c) {
  const m = V.d.memo;
  const empty = !(m.functions && m.functions.length) && !['before', 'map', 'pitfalls'].some((k) => m[k] && m[k].length);
  const setup = empty && !V.d.tasks.some((t) => t.setup);
  return `<section class="ui-section">${head('Memo')}<div class="ui-rows xbox"><div class="xrow memo" data-act="memo-open" role="button" tabindex="0"><span class="ic">${DOC}</span><span class="ttl ell">${empty ? 'Empty. Agents add what they learn.' : `What agents learned${V.d.memoAt ? ' · updated ' + esc(ago(V.d.memoAt)) : ''}`}</span>${setup ? btn('setup', 'Set it up') : ''}<button class="ui-button quiet sm" data-act="memo-open">Open</button></div></div></section>`;
}

function render() {
  if (!V.d) { $('main').innerHTML = '<div class="ui-empty"><h2>Connection removed</h2><p>Its memo was set aside.</p></div>'; return; }
  const c = V.d.conn;
  document.title = c.name;
  const where = c.kind === 'web' ? c.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : c.kind === 'api' ? c.baseUrl : `${c.user ? c.user + '@' : ''}${c.host}${c.port && c.port !== 22 ? ':' + c.port : ''}`;
  const st = c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'agent' : 'off';
  let h = `<header class="chead">${chipOf(c, 32)}<div class="who"><div class="nm">${c.kind === 'app' ? `<h1>${esc(c.name)}</h1>` : `<input class="cname" id="cname" value="${esc(c.name)}" spellcheck="false" aria-label="Name" title="Rename">`}<span class="ui-badge">${KIND[c.kind] || esc(c.kind)}</span>${c.production ? '<span class="ui-badge bad">Production</span>' : ''}</div>`
    + `<div class="namehint">Its pyl name stays ${esc(c.id)}.</div>`
    // What it's for, in a line: how tasks find it among many (pyl list <words>). Edited in place.
    + `<input class="cabout" id="about" value="${esc(c.about || c.usedFor || '')}" placeholder="What it’s for" spellcheck="true" aria-label="What it’s for">`
    + (V.addr ? addrForm(c) : `<div class="sub"><span class="stt"><span class="ui-dot ${st}"></span>${esc(c.stateNote || (c.kind === 'ssh' ? 'No session' : 'Not checked yet'))}${c.checkedAt ? ` · checked ${esc(ago(c.checkedAt))}` : ''}</span><span class="sep">·</span><span class="mono ell">${esc(where)}</span>${c.kind === 'api' || c.kind === 'ssh' ? '<button class="ui-button quiet sm" data-act="edit-addr">Edit address</button>' : ''}</div>`)
    // The workspaces it's in (one sign-in and one memo, shared by all of them): shown once there are two.
    + (V.d.ws && V.d.ws.length > 1 ? `<div class="cws"><span class="lbl">In</span>${V.d.ws.map((w) => `<button class="ui-button sm wchip ${w.on ? 'on' : ''}" data-wsx="${esc(w.id)}" aria-pressed="${w.on}" title="${w.on ? `Remove from ${esc(w.name)}` : `Add to ${esc(w.name)}`}">${w.on ? '✓ ' : '+ '}${esc(w.name)}</button>`).join('')}</div>` : '')
    + `</div><div class="hbtns">${c.kind === 'ssh' ? '<button class="ui-button" data-act="term">Open terminal</button>' : `<button class="ui-button" data-act="check">${V.checking ? 'Checking…' : 'Check'}</button>`}<button class="ui-button primary" data-act="new-task">New task</button><button class="ui-button ui-icon-button" data-act="more" aria-label="More" aria-haspopup="menu" aria-expanded="false">${DOTS}</button></div></header>`;
  h += `<div class="xgrid"><div class="xmain">${workSection()}${memoRow(c)}</div><div class="xside">${signSection(c)}${agentsSection(c)}</div></div>`;
  $('main').innerHTML = h;
}

// A server's or an API's address, changed in place (a new IP, user or port; a new base URL).
function addrForm(c) {
  const f = (name, ph, value, w) => `<input class="ui-field mono" name="${name}" placeholder="${ph}" aria-label="${ph}" value="${esc(value)}" spellcheck="false" autocomplete="off"${w ? ` style="flex:0 0 ${w}px"` : ''}>`;
  return `<form class="addrform" id="addrForm">${c.kind === 'api' ? f('baseUrl', 'Base URL', c.baseUrl)
    : f('user', 'User', c.user || '', 120) + '<span class="sep">@</span>' + f('host', 'Host', c.host) + '<span class="sep">:</span>' + f('port', '22', String(c.port || 22), 64)}<button class="ui-button sm primary">Save</button><button type="button" class="ui-button sm quiet" data-act="addr-cancel">Cancel</button></form>`;
}
// The name: click it to rename; saved when you leave it or press Return, Esc puts it back.
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'cname') return;
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape') { e.target.value = V.d.conn.name; e.target.blur(); }
});
document.addEventListener('focusout', async (e) => {
  if (e.target.id !== 'cname') return;
  const name = e.target.value.replace(/\s+/g, ' ').trim();
  if (!name || name === V.d.conn.name) { e.target.value = V.d.conn.name; return; }
  try { V.d = await call('conn-rename', { id: ID, name }); render(); toast('Renamed'); } catch (err) { e.target.value = V.d.conn.name; }
});

// The line on what it's for: saved when you leave the box or press Return; Esc puts it back.
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'about') return;
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape') { e.target.value = V.d.conn.about || V.d.conn.usedFor || ''; e.target.blur(); }
});
document.addEventListener('focusout', async (e) => {
  if (e.target.id !== 'about') return;
  const text = e.target.value.replace(/\s+/g, ' ').trim();
  if (text === (V.d.conn.about || V.d.conn.usedFor || '')) return;
  V.d.conn.about = text;
  await call('conn-about', { id: ID, about: text });
});

async function load() { V.d = await call('conn-get', ID); V.trig = await call('triggers-list', ID); render(); }

document.addEventListener('click', async (e) => {
  const wx = e.target.closest('[data-wsx]');
  if (wx) {
    const w = V.d.ws.find((x) => x.id === wx.dataset.wsx);
    if (w.on && V.d.ws.filter((x) => x.on).length === 1) { toast('A connection needs at least one workspace.'); return; }
    try { V.d = await call('conn-ws', { id: ID, ws: w.id, on: !w.on }); render(); toast(w.on ? `Removed from ${w.name}` : `Added to ${w.name}`); } catch (err) { /* shown */ }
    return;
  }
  const task = e.target.closest('[data-task]');
  if (task) { call('open-task', task.dataset.task); return; }
  const tm = e.target.closest('[data-trigmenu]');
  if (tm) {
    const t = V.trig.list.find((x) => x.id === tm.dataset.trigmenu);
    if (!t) return;
    popMenu(tm, [{ id: 'run', label: 'Run now' }, { id: 'on', label: t.on ? 'Turn off' : 'Turn on' }, { sep: true }, { id: 'rm', label: 'Remove…' }], async (id) => {
      if (id === 'run') { toast('Running…'); const r = await call('trigger-run', t.id); toast(r && r.ok ? (r.result || 'Ran') : (r && r.result) || 'Didn’t run'); }
      else if (id === 'on') call('trigger-set', { id: t.id, on: !t.on });
      else if (id === 'rm' && await ui.confirm(`Remove “${cap(t.name || t.doWords)}”?`, 'It won’t run again.', 'Remove')) call('trigger-remove', t.id);
    });
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  switch (b.dataset.act) {
    case 'open': {
      if (V.d.conn.kind !== 'ssh') { call('conn-open', ID); break; }
      V.connecting = true; render();
      try { const r = await call('conn-open', ID); if (r === 'open') toast('Signed in'); } finally { V.connecting = false; await load(); }
      break;
    }
    case 'term': call('term-open', ID); break;
    case 'more': {
      const c = V.d.conn;
      popMenu(b, [{ id: 'rename', label: 'Rename' }].concat(c.kind === 'ssh' ? [{ id: 'check', label: 'Check' }] : [], [{ id: 'copy', label: 'Copy pyl name', hint: c.id }, { sep: true }, { id: 'remove', label: 'Remove…' }]), async (id) => {
        if (id === 'rename') { const n = $('cname'); if (n) { n.focus(); n.select(); } }
        else if (id === 'check') { V.checking = true; try { const d = await call('conn-check', ID); V.d = d; V.test = d.test || ''; } finally { V.checking = false; render(); } }
        else if (id === 'copy') { await call('copy', c.id); toast('Copied'); }
        else if (id === 'remove' && await ui.confirm(`Remove ${c.name}?`, `Its memo is set aside${c.secretId ? ' and its token is deleted' : ''}.`, 'Remove')) await call('conn-remove', ID);
      });
      break;
    }
    case 'all-tasks': V.allTasks = true; render(); break;
    case 'new-task': call('task-new', ID); break;
    case 'check': {
      V.checking = true; render();
      try { const d = await call('conn-check', ID); V.d = d; V.test = d.test || ''; } finally { V.checking = false; render(); }
      break;
    }
    case 'renew': { const d = await call('conn-renew', ID); V.d = d; V.test = d.test || ''; render(); if (!d.test) toast('Token renewed'); break; }
    case 'replace': V.replacing = true; render(); setTimeout(() => { const f = document.querySelector('#secretForm input'); if (f) f.focus(); }, 0); break;
    case 'close-session': await call('term-close', ID); await load(); break;
    case 'pw': e.preventDefault(); V.pwForm = true; render(); setTimeout(() => { const f = document.querySelector('#pwForm input[name=password]'); if (f) f.focus(); }, 0); break;
    case 'pw-remove': { e.preventDefault(); const d = await call('conn-ssh-password', { id: ID, password: '' }); V.d = d; render(); toast('Password removed. It’s still in the vault.'); break; }
    case 'key': {
      e.preventDefault();
      V.checking = true; render();
      try { const d = await call('conn-key', ID); V.d = d; V.test = d.test || ''; if (d.test) toast(d.test); } finally { V.checking = false; render(); }
      break;
    }
    case 'approval-settings': call('settings', 'approval'); break;
    case 'memo-open': call('memo-open', ID); break;
    case 'setup': b.disabled = true; call('conn-setup', ID); break;
    case 'edit-addr': V.addr = true; render(); setTimeout(() => { const f = document.querySelector('#addrForm input'); if (f) f.focus(); }, 0); break;
    case 'addr-cancel': V.addr = false; render(); break;
    default: break;
  }
});
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.xrow.memo')) { e.preventDefault(); call('memo-open', ID); } });
document.addEventListener('change', async (e) => {
  if (e.target.id === 'askBefore') { V.d = await call('conn-ask', { id: ID, value: e.target.value }); render(); return; }
  if (e.target.id === 'pace' && e.target.value !== 'custom') { V.d = await call('conn-pace', { id: ID, value: e.target.value }); render(); }
  if (e.target.id === 'prod') { V.d = await call('conn-production', { id: ID, on: e.target.checked }); render(); toast(e.target.checked ? 'Changes here always ask' : 'Not a production server'); }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id === 'pwForm') {
    const fd = new FormData(e.target);
    V.checking = true;
    try { const d = await call('conn-ssh-password', { id: ID, username: String(fd.get('username') || ''), password: String(fd.get('password') || '') }); V.d = d; V.test = d.test || ''; V.pwForm = false; toast(d.test || 'Saved to the vault'); } catch (err) { /* shown */ } finally { V.checking = false; render(); }
    return;
  }
  if (e.target.id === 'addrForm') {
    const arg = { id: ID };
    for (const [k, v] of new FormData(e.target).entries()) arg[k] = String(v).trim();
    try { V.d = await call('conn-address', arg); V.addr = false; render(); toast('Saved'); } catch (err) { /* shown */ }
    return;
  }
  if (e.target.id !== 'secretForm') return;
  const fd = new FormData(e.target);
  const arg = { id: ID };
  for (const [k, v] of fd.entries()) arg[k] = String(v);
  try { const d = await call('conn-secret', arg); V.d = d; V.test = d.test || ''; V.replacing = false; render(); toast('Saved to the vault'); } catch (err) { /* shown */ }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (V.replacing || V.pwForm || V.addr)) { V.replacing = false; V.pwForm = false; V.addr = false; render(); }
});
// The memo, the tasks and the state change as agents work.
let again = null;
const soon = () => { if (V.replacing || V.pwForm || V.addr || (document.activeElement && document.activeElement.id === 'cname')) return; clearTimeout(again); again = setTimeout(load, 150); };
api.on('memo', (id) => { if (id === ID) soon(); });
api.on('triggers', (id) => { if (id === ID) soon(); });
api.on('tasks', soon);
api.on('pyl', (st) => { const c = st.conns.find((x) => x.id === ID); if (V.d && c && (c.state !== V.d.conn.state || c.stateNote !== V.d.conn.stateNote || c.name !== V.d.conn.name)) soon(); });
api.on('gate', soon);
load();
