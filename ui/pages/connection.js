'use strict';
// A connection's page: its status, its tasks and schedules, its memo, how you sign in, and what agents
// may do. What agents need (functions, calls, the command line) is in the memo and pyl, not here.
const ID = params.get('id');
const V = { d: null, editing: false, confirm: false, replacing: false, checking: false, test: '', allTasks: false };

// What agents may do here, in plain words (sudo only on a server).
const RULES = [['read', 'Read', 'Pages, screenshots, GET requests, read-only commands'], ['change', 'Change things', 'Clicks, forms, POST and PUT, commands that write'],
  ['sudo', 'Use sudo', 'sudo, and changes on a production host'], ['danger', 'Do risky things', 'Deleting, refunds, payments, sending']];
const KIND = { web: 'Website', api: 'API', ssh: 'SSH', app: 'App' };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const CLOCK = '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.8V8l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const DOC = '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h6l2.5 2.5v8.5H4z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M6 7.5h4.5M6 10h4.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
const DOTS = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2" fill="currentColor"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/><circle cx="12.5" cy="8" r="1.2" fill="currentColor"/></svg>';
const head = (title, right) => `<div class="xhead"><h2>${title}</h2>${right || ''}</div>`;
// One setting on one line: what, its value, and the buttons for it.
const kv = (k, v, btns) => `<div class="xrow kv"><span class="k">${k}</span><span class="v ell">${v}</span>${btns || ''}</div>`;
const btn = (act, label, primary) => `<button class="btn small${primary ? ' primary' : ''}" data-act="${act}">${label}</button>`;

// Sign-in (a site, a server) or Access (an API): only what you'd change yourself.
function signSection(c) {
  let rows = '', hint = '';
  if (c.kind === 'web') {
    rows = kv('Opens', esc((c.home || c.url).replace(/^https?:\/\//, '').replace(/\/$/, '')), btn('open', c.state === 'needs' ? 'Sign in' : 'Open its tab', c.state === 'needs'));
    hint = V.d.twin ? `Its own sign-in, apart from ${esc(V.d.twin)}. Sign in here with the account this connection is for.`
      : c.state === 'needs' ? 'Sign in on its tab. Pylon notices and keeps the session.' : 'When it signs out, Pylon asks you to sign in on its tab and keeps the session.';
  } else if (c.kind === 'api') {
    const s = V.d.secret, t = c.auth.type;
    const what = t === 'aws' ? 'Access key' : t === 'basic' ? 'Login' : t === 'header' ? 'Key' : 'Token';
    if (t === 'none') rows = kv('Sign-in', 'None needed');
    else if (V.replacing) {
      rows = t === 'basic' || t === 'aws'
        ? `<form class="xrow xform" id="secretForm"><input class="field${t === 'aws' ? ' mono' : ''}" name="username" placeholder="${t === 'aws' ? 'Access key ID' : 'Username'}" autocomplete="off" spellcheck="false"><input class="field${t === 'aws' ? ' mono' : ''}" name="password" type="password" placeholder="${t === 'aws' ? 'Secret access key' : 'Password'}" autocomplete="off"><button class="btn small primary">Save</button></form>`
        : `<form class="xrow xform" id="secretForm"><input class="field mono" name="token" type="password" placeholder="New ${what.toLowerCase()}" autocomplete="off" spellcheck="false"><button class="btn small primary">Save</button></form>`;
    } else rows = kv(what, s ? esc(s.title) : '<span class="faint">None</span>', btn('replace', s ? 'Replace' : 'Add', !s));
    if (!s && t !== 'none' && !V.replacing) hint = t === 'aws' ? 'Add an access key, ideally from an IAM user with only the access agents need.' : 'Add a token so agents can use it.';
  } else {
    const open = c.state === 'ok', k = V.d.sshKey, pw = V.d.sshPassword;
    rows = kv('Session', open ? 'Open' : '<span class="faint">Closed</span>', open ? btn('close-session', 'Close') : `<button class="btn small primary" data-act="open" ${V.connecting ? 'disabled' : ''}>${V.connecting ? 'Signing in…' : 'Sign in'}</button>`)
      + kv('Key', k ? `<span title="${esc(`Kept in your vault. ${k.fingerprint || ''}`)}">${esc(k.title)}</span>${k.passphrase ? ' <span class="faint">· has a passphrase</span>' : ''}` : '<span class="faint">None</span>', btn('key', k ? 'Change' : 'Choose file'))
      + (V.pwForm ? `<form class="xrow xform" id="pwForm"><input class="field" name="username" value="${esc(c.user || '')}" placeholder="Username" autocomplete="off" spellcheck="false"><input class="field" name="password" type="password" placeholder="Password" autocomplete="off"><button class="btn small primary">Save</button></form>`
        : kv('Password', pw ? `<span title="Kept in your vault. Pylon types it when you sign in.">${esc(pw.title)}</span>` : '<span class="faint">None</span>', pw ? btn('pw', 'Change') + btn('pw-remove', 'Remove') : btn('pw', 'Add')));
  }
  if (V.test) hint = esc(V.test);
  return `<section>${head(c.kind === 'api' ? 'Access' : 'Sign-in')}<div class="xbox">${rows}</div>${hint ? `<div class="xnote">${hint}</div>` : ''}</section>`;
}

// What agents may do here without asking, and how fast. The one in your defaults is marked on.
function agentsSection(c) {
  const own = c.approval || {}, gate = V.d.gate || {};
  const rules = RULES.filter(([k]) => c.kind === 'ssh' || k !== 'sudo');
  const eff = (k) => (own[k] && own[k] !== 'default' ? own[k] : gate[k] === 'ask' ? 'ask' : 'allow');
  let h = rules.map(([k, name, what]) => `<div class="xrow" title="${esc(what)}"><span class="grow">${name}</span><div class="segbar">${[['allow', 'Go ahead'], ['ask', 'Ask']].map(([x, l]) => {
    const isDefault = (gate[k] === 'ask' ? 'ask' : 'allow') === x;
    return `<button class="${eff(k) === x ? 'on' : ''}" data-rule="${k}" data-v="${isDefault ? 'default' : x}"${isDefault ? ' title="Your default"' : ''}>${l}</button>`;
  }).join('')}</div></div>`).join('');
  const p = V.d.pace;
  if (p) {
    const names = [['careful', 'Careful'], ['normal', 'Normal'], ['fast', 'Fast'], ['off', 'No limit']].concat(p.name === 'custom' ? [['custom', 'Set by an agent']] : []);
    h += `<div class="xrow"><span class="grow" title="How fast scripts may call it">Speed</span><select class="xsel" id="pace" title="${esc(cap(p.words))}" aria-label="Speed">${names.map(([k, l]) => `<option value="${k}"${p.name === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
  }
  const same = rules.every(([k]) => !own[k] || own[k] === 'default') && (!p || p.name === 'normal');
  const note = `${same ? 'Same as your defaults.' : 'Set here, apart from your defaults.'}${p ? ' Pylon slows down by itself when the site asks.' : ''}`;
  const prod = c.kind === 'ssh' ? `<label class="xcheck"><input type="checkbox" id="prod"${c.production ? ' checked' : ''}>Production server: changes always ask</label>` : '';
  return `<section>${head('Agents may', '<button class="link" data-act="approval-settings">Defaults</button>')}<div class="xbox">${h}</div><div class="xnote">${note}</div>${prod}</section>`;
}

// Its tasks, with what runs on a schedule (its triggers) on top.
function workSection() {
  const T = V.d.tasks, R = (V.trig && V.trig.list) || [];
  const count = (st) => T.filter((t) => t.status === st).length;
  const bits = [count('needs') && `${count('needs')} need${count('needs') === 1 ? 's' : ''} you`, count('running') && `${count('running')} running`, count('done') && `${count('done')} done`, R.length && `${R.length} scheduled`].filter(Boolean);
  const when = (t) => (!t.on ? 'Off' : t.last && !t.last.ok ? '<span class="bad">Failed</span>' : t.next ? 'next ' + esc(new Date(t.next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })) : t.last ? esc(ago(t.last.at)) : '');
  const trow = (t) => `<div class="xrow trig${t.on ? '' : ' off'}"><span class="ic">${CLOCK}</span><span class="ttl ell" title="${esc(cap(t.doWords))}">${esc(cap(t.name || t.doWords))}</span><span class="sub ell">${esc(cap(t.whenWords))}${t.ifWords ? `, if ${esc(t.ifWords)}` : ''}</span><span class="w">${when(t)}</span><button class="rd" data-trigmenu="${esc(t.id)}" aria-label="More" title="More">${DOTS}</button></div>`;
  const shown = V.allTasks ? T : T.slice(0, 8);
  const row = (t) => `<button class="xrow task" data-task="${esc(t.id)}"><span class="sdot ${esc(t.status)}"></span><span class="ttl ell">${esc(t.title)}</span><span class="st ${esc(t.status)}">${esc(STATUS[t.status] || t.status)}${t.status === 'needs' && t.waiting ? ' · ' + esc(t.waiting) : ''}</span><span class="w">${esc(ago(t.created))}</span></button>`;
  const body = R.map(trow).join('') + shown.map(row).join('') + (T.length > shown.length ? `<button class="xrow more" data-act="all-tasks">Show all ${T.length}</button>` : '');
  return `<section>${head('Tasks', `<span class="faint">${bits.join(' · ')}</span><span class="grow"></span><button class="link" data-act="new-task">New task</button>`)}<div class="xbox">${body || '<div class="xrow"><span class="faint">No tasks yet. Start one, or ask an agent to do something here on a schedule.</span></div>'}</div></section>`;
}

// The memo is the agents' own notes: here only whether there is one, and a way in.
function memoRow(c) {
  const m = V.d.memo;
  const empty = !(m.functions && m.functions.length) && !['before', 'map', 'pitfalls'].some((k) => m[k] && m[k].length);
  const setup = empty && !V.d.tasks.some((t) => t.setup);
  return `<div class="memorow"><span class="ic">${DOC}</span><div class="grow"><div class="mt">Memo</div><div class="faint ms">${empty ? 'Empty. Agents write down what they learn here as they work.' : `What agents learned about ${esc(c.name)}, so the next task starts ahead${V.d.memoAt ? ' · updated ' + esc(ago(V.d.memoAt)) : ''}`}</div></div>${setup ? btn('setup', 'Set it up') : ''}<button class="link" data-act="memo-open">Open memo</button></div>`;
}

function render() {
  if (!V.d) { $('main').innerHTML = '<div class="faint" style="padding:24px">This connection was removed.</div>'; return; }
  const c = V.d.conn;
  document.title = c.name;
  const where = c.kind === 'web' ? c.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : c.kind === 'api' ? c.baseUrl : `${c.user ? c.user + '@' : ''}${c.host}${c.port && c.port !== 22 ? ':' + c.port : ''}`;
  const st = c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'needs' : 'off';
  let h = `<header class="chead">${chipOf(c, 32)}<div class="who"><div class="nm">${c.kind === 'app' ? `<h1>${esc(c.name)}</h1>` : `<input class="cname" id="cname" value="${esc(c.name)}" spellcheck="false" aria-label="Name" title="Click to rename">`}<span class="ktag">${KIND[c.kind] || esc(c.kind)}</span>${c.production ? '<span class="ktag prod">Production</span>' : ''}<span class="stt ${st}"><span class="dot ${st}"></span>${esc(c.stateNote || (c.kind === 'ssh' ? 'No session' : 'Not checked yet'))}</span>${c.checkedAt ? `<span class="faint when">· checked ${esc(ago(c.checkedAt))}</span>` : ''}</div>`
    + `<div class="namehint">Its pyl name stays ${esc(c.id)}, so agents’ memos and scripts keep working.</div>`
    // What it's for, in a line: how tasks find it among many (pyl list <words>). Edited in place.
    + `<input class="cabout" id="about" value="${esc(c.about || c.usedFor || '')}" placeholder="What it’s for, in a line, so tasks find it" spellcheck="true" aria-label="What it’s for">`
    + (V.addr ? addrForm(c) : `<div class="sub">${esc(where)}${c.kind === 'api' || c.kind === 'ssh' ? ' · <button class="sublink" data-act="edit-addr">Edit address</button>' : ''}</div>`)
    // The workspaces it's in (one sign-in and one memo, shared by all of them): shown once there are two.
    + (V.d.ws && V.d.ws.length > 1 ? `<div class="cws"><span class="lbl">In</span>${V.d.ws.map((w) => `<button class="wchip ${w.on ? 'on' : ''}" data-wsx="${esc(w.id)}" aria-pressed="${w.on}" title="${w.on ? `In ${esc(w.name)}: its tasks can use it. Click to take it out.` : `Add it to ${esc(w.name)}`}">${w.on ? '✓ ' : '+ '}${esc(w.name)}</button>`).join('')}</div>` : '')
    + `</div><div class="hbtns">${c.kind === 'ssh' ? btn('term', 'Open terminal') : `<button class="btn small" data-act="check">${V.checking ? 'Checking…' : 'Check now'}</button>`}${btn('new-task', 'New task', true)}<button class="btn small icon" data-act="more" aria-label="More" title="More" aria-haspopup="menu" aria-expanded="false">${DOTS}</button></div></header>`;
  if (V.confirm) h += `<div class="xconfirm"><span>Remove ${esc(c.name)}? Its memo is set aside${c.secretId ? '; its token is deleted' : ''}.</span><span class="grow"></span><button class="btn small danger" data-act="remove">Remove</button><button class="btn small quiet" data-act="confirm-cancel">Keep it</button></div>`;
  h += `<div class="xgrid"><div class="xmain">${workSection()}${memoRow(c)}</div><div class="xside">${signSection(c)}${agentsSection(c)}</div></div>`;
  $('main').innerHTML = h;
}

// A server's or an API's address, changed in place (a new IP, user or port; a new base URL).
function addrForm(c) {
  const f = (name, ph, value, w) => `<input class="field mono" name="${name}" placeholder="${ph}" value="${esc(value)}" spellcheck="false" autocomplete="off"${w ? ` style="flex:0 0 ${w}px"` : ''}>`;
  return `<form class="inline-form addr" id="addrForm">${c.kind === 'api' ? f('baseUrl', 'https://api.example.com/v1', c.baseUrl)
    : f('user', 'User', c.user || '', 120) + '<span class="sep">@</span>' + f('host', 'Host', c.host) + '<span class="sep">:</span>' + f('port', '22', String(c.port || 22), 64)}<button class="btn small primary">Save</button><button type="button" class="btn small quiet" data-act="addr-cancel">Cancel</button></form>`;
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
  const r = e.target.closest('[data-rule]');
  if (r) { V.d = await call('conn-approval', { id: ID, key: r.dataset.rule, value: r.dataset.v }); render(); return; }
  const wx = e.target.closest('[data-wsx]');
  if (wx) {
    const w = V.d.ws.find((x) => x.id === wx.dataset.wsx);
    if (w.on && V.d.ws.filter((x) => x.on).length === 1) { toast('It stays in at least one workspace.'); return; }
    try { V.d = await call('conn-ws', { id: ID, ws: w.id, on: !w.on }); render(); toast(w.on ? `Taken out of ${w.name}` : `Added to ${w.name}`); } catch (err) { /* shown */ }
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
      else if (id === 'rm' && confirm(`Remove “${t.doWords}”? It won’t run again.`)) call('trigger-remove', t.id);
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
      popMenu(b, [{ id: 'rename', label: 'Rename' }].concat(c.kind === 'ssh' ? [{ id: 'check', label: 'Check now' }] : [], [{ id: 'copy', label: 'Copy pyl name', hint: c.id }, { sep: true }, { id: 'remove', label: 'Remove…' }]), async (id) => {
        if (id === 'rename') { const n = $('cname'); if (n) { n.focus(); n.select(); } }
        else if (id === 'check') { V.checking = true; try { const d = await call('conn-check', ID); V.d = d; V.test = d.test || ''; } finally { V.checking = false; render(); } }
        else if (id === 'copy') { await call('copy', c.id); toast('Copied'); }
        else if (id === 'remove') { V.confirm = true; render(); }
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
    case 'replace': V.replacing = true; render(); setTimeout(() => { const f = document.querySelector('#secretForm input'); if (f) f.focus(); }, 0); break;
    case 'close-session': await call('term-close', ID); await load(); break;
    case 'pw': e.preventDefault(); V.pwForm = true; render(); setTimeout(() => { const f = document.querySelector('#pwForm input[name=password]'); if (f) f.focus(); }, 0); break;
    case 'pw-remove': { e.preventDefault(); const d = await call('conn-ssh-password', { id: ID, password: '' }); V.d = d; render(); toast('The password isn’t used now (it stays in the vault)'); break; }
    case 'key': {
      e.preventDefault();
      V.checking = true; render();
      try { const d = await call('conn-key', ID); V.d = d; V.test = d.test || ''; if (d.test) toast(d.test); } finally { V.checking = false; render(); }
      break;
    }
    case 'copy': await call('copy', b.dataset.text); toast('Copied'); break;
    case 'cli': call('settings', 'cli'); break;
    case 'approval-settings': call('settings', 'approval'); break;
    case 'memo-open': call('memo-open', ID); break;
    case 'setup': b.disabled = true; call('conn-setup', ID); break;
    case 'edit-addr': V.addr = true; render(); setTimeout(() => { const f = document.querySelector('#addrForm input'); if (f) f.focus(); }, 0); break;
    case 'addr-cancel': V.addr = false; render(); break;
    case 'confirm': V.confirm = true; render(); break;
    case 'confirm-cancel': V.confirm = false; render(); break;
    case 'remove': await call('conn-remove', ID); break;
    default: break;
  }
});
document.addEventListener('change', async (e) => {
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
  if (e.key === 'Escape' && (V.editing || V.replacing || V.confirm || V.pwForm || V.addr)) { V.editing = false; V.replacing = false; V.confirm = false; V.pwForm = false; V.addr = false; render(); }
});
// The memo, the tasks and the state change as agents work.
let again = null;
const soon = () => { if (V.editing || V.replacing || V.pwForm || V.addr || (document.activeElement && document.activeElement.id === 'cname')) return; clearTimeout(again); again = setTimeout(load, 150); };
api.on('memo', (id) => { if (id === ID) soon(); });
api.on('triggers', (id) => { if (id === ID) soon(); });
api.on('tasks', soon);
api.on('pyl', (st) => { const c = st.conns.find((x) => x.id === ID); if (V.d && c && (c.state !== V.d.conn.state || c.stateNote !== V.d.conn.stateNote || c.name !== V.d.conn.name)) soon(); });
api.on('gate', soon);
load();
