'use strict';
// A connection's page: its status, its memo (what agents read first), approval, and its tasks.
const ID = params.get('id');
const V = { d: null, editing: false, confirm: false, replacing: false, checking: false, test: '' };

const RULES = [['read', 'Reading', 'Pages, screenshots, GET requests, read-only commands'], ['change', 'Changing', 'Clicks, forms, POST and PUT, commands that write'],
  ['danger', 'Risky', 'Deleting, refunds, payments, sending'], ['sudo', 'sudo', 'sudo, and changes on a production host']];
const word = (v) => (v === 'ask' ? 'Ask' : 'Go ahead');

function statusCard(c) {
  const st = c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'needs' : 'off';
  let h = `<section class="sec"><div class="shead"><h2>${c.kind === 'web' ? 'Sign-in' : c.kind === 'api' ? 'Access' : 'Session'}</h2></div><div class="box pad"><div class="state-line"><span class="dot ${st}"></span>${esc(c.stateNote || (c.kind === 'ssh' ? 'Not signed in' : 'Not checked yet'))}</div>`;
  if (c.kind === 'web') {
    if (V.d.twin) h += `<div class="muted">Its own sign-in, apart from <b style="font-weight:600">${esc(V.d.twin)}</b>. Sign in here with the account this connection is for.</div>`;
    else if (c.state === 'needs') h += '<div class="muted">Sign in on its tab. Pylon notices and keeps the session.</div>';
    if (c.home) h += `<div class="faint" title="Where you land once signed in. Its tab opens here.">Opens ${esc(c.home.replace(/^https?:\/\//, ''))}</div>`;
    h += `<div class="btns"><button class="btn small ${c.state === 'needs' ? 'primary' : ''}" data-act="open">${c.state === 'needs' ? 'Sign in' : 'Open its tab'}</button></div>`;
  } else if (c.kind === 'api') {
    const s = V.d.secret;
    h += `<div class="muted">${c.auth.type === 'none' ? 'No sign-in.' : s ? `Uses <b style="font-weight:500">${esc(s.title)}</b> (${c.auth.type === 'aws' ? 'AWS access key' : c.auth.type === 'basic' ? 'username and password' : c.auth.type === 'header' ? `<span class="mono">${esc(c.auth.header)}</span> header` : 'token'}).` : (c.auth.type === 'aws' ? 'Add an access key, ideally from an IAM user with only the access agents need.' : 'Add a token so agents can use it.')}</div>`;
    if (V.test) h += `<div class="mono faint">${esc(V.test)}</div>`;
    if (V.replacing) {
      h += c.auth.type === 'basic' || c.auth.type === 'aws'
        ? `<form class="inline-form" id="secretForm"><input class="field${c.auth.type === 'aws' ? ' mono' : ''}" name="username" placeholder="${c.auth.type === 'aws' ? 'Access key ID' : 'Username'}" autocomplete="off" spellcheck="false"><input class="field${c.auth.type === 'aws' ? ' mono' : ''}" name="password" type="password" placeholder="${c.auth.type === 'aws' ? 'Secret access key' : 'Password'}" autocomplete="off"><button class="btn primary">Save</button></form>`
        : `<form class="inline-form" id="secretForm"><input class="field mono" name="token" type="password" placeholder="New token" autocomplete="off" spellcheck="false"><button class="btn primary">Save</button></form>`;
    } else if (c.auth.type !== 'none') h += `<div class="btns"><button class="btn" data-act="replace">${c.auth.type === 'aws' ? (s ? 'Replace access key' : 'Add access key') : s ? 'Replace token' : 'Add token'}</button>${c.testPath ? `<button class="btn" data-act="check">${V.checking ? 'Checking…' : `Check (GET ${esc(c.testPath)})`}</button>` : ''}</div>`;
  } else {
    const open = c.state === 'ok';
    h += `<div class="btns">${open ? '<button class="btn" data-act="term">Open terminal</button><button class="btn" data-act="close-session">Close session</button>' : `<button class="btn primary" data-act="open" ${V.connecting ? 'disabled' : ''}>${V.connecting ? 'Signing in…' : 'Sign in'}</button><button class="btn" data-act="term">Open terminal</button>`}<button class="btn" data-act="check">Check now</button></div>`;
    const k = V.d.sshKey;
    if (V.test) h += `<div class="mono faint">${esc(V.test)}</div>`;
    h += `<div class="faint" title="${k ? esc(`Kept in your vault. ${k.fingerprint}`) : ''}">Key: ${k ? `<b style="font-weight:500">${esc(k.title)}</b>${k.passphrase ? ' (has a passphrase)' : ''}` : 'none'} · <a href="#" data-act="key">${k ? 'Change…' : 'Choose file…'}</a></div>`;
    const pw = V.d.sshPassword;
    if (V.pwForm) h += `<form class="inline-form" id="pwForm"><input class="field" name="username" value="${esc(c.user || '')}" placeholder="Username" autocomplete="off" spellcheck="false"><input class="field" name="password" type="password" placeholder="Password" autocomplete="off"><button class="btn primary">Save</button></form>`;
    else h += `<div class="faint" title="${pw ? 'Kept in your vault. Pylon types it when you sign in.' : ''}">Password: ${pw ? `<b style="font-weight:500">${esc(pw.title)}</b> · <a href="#" data-act="pw">Change…</a> · <a href="#" data-act="pw-remove">Remove</a>` : `none · <a href="#" data-act="pw">Add…</a>`}</div>`;
    if (c.production) h += '<div class="faint">Production: changes always ask.</div>';
  }
  return h + '</div></section>';
}

function approvalCard(c) {
  const own = c.approval || {};
  const rules = RULES.filter(([k]) => c.kind === 'ssh' || k !== 'sudo');
  return `<section class="sec"><div class="shead"><h2>Approval</h2><span class="grow"></span><button class="link" data-act="approval-settings">Defaults</button></div><div class="box">${rules.map(([k, name, what]) => {
    const v = own[k] || 'default';
    return `<div class="rule" title="${esc(what)}"><span>${esc(name)}</span><div class="segbar">${[['default', `Default · ${word(V.d.gate[k])}`], ['allow', 'Go ahead'], ['ask', 'Ask']].map(([x, l]) => `<button class="${v === x ? 'on' : ''}" data-rule="${k}" data-v="${x}">${esc(l)}</button>`).join('')}</div></div>`;
  }).join('')}</div></section>`;
}

// How fast scripts (pyl run, pyl call) may call it: Pylon paces them and waits out a site's "slow down".
function paceCard() {
  const p = V.d.pace;
  if (!p) return '';
  const names = [['careful', 'Careful'], ['normal', 'Normal'], ['fast', 'Fast'], ['off', 'No limit']];
  return `<section class="sec"><div class="shead"><h2>Pace for scripts</h2></div><div class="box pad">
    <div class="segbar">${names.map(([k, l]) => `<button class="${p.name === k ? 'on' : ''}" data-pace="${k}" title="${esc(p.presets[k] || 'No limit: only the site’s own “slow down” is waited out')}">${l}</button>`).join('')}</div>
    <div class="faint">${p.name === 'custom' ? 'Set by an agent: ' : ''}${esc(p.words[0].toUpperCase() + p.words.slice(1))}. When the site says to slow down, Pylon waits and tries again.</div></div></section>`;
}

function cliCard(c) {
  const ex = c.kind === 'web' ? [`pyl memo ${c.id}`, `pyl web ${c.id} open`, `pyl web ${c.id} read`, `pyl web ${c.id} screenshot`]
    : c.kind === 'api' ? [`pyl memo ${c.id}`, `pyl api ${c.id} GET ${c.testPath || '/…'}`, `pyl api ${c.id} POST /… --json '{…}'`]
      : [`pyl memo ${c.id}`, `pyl ssh ${c.id} -- uptime`, `pyl ssh ${c.id} -- df -h`];
  return `<section class="sec"><div class="shead"><h2>Command line</h2><span class="grow"></span><button class="link" data-act="copy" data-text="${esc(ex.join('\n'))}">Copy</button></div><div class="term-block">${ex.map((x) => `<span class="p">$ </span>${esc(x)}`).join('\n')}</div></section>`;
}

// The memo is its own page (a note); here, what it knows: its functions (how agents do things),
// one line each, whether each was tried, and the count of the rest.
function memoCard() {
  const m = V.d.memo;
  const n = (k, one, many) => (m[k] && m[k].length ? `${m[k].length} ${m[k].length === 1 ? one : many}` : '');
  const bits = [n('before', 'note', 'notes'), n('map', 'place', 'places'), n('pitfalls', 'pitfall', 'pitfalls')].filter(Boolean);
  const fns = (m.functions || []).map((l) => {
    const f = l.match(/^`?([\w.\-]+)`?\s*:\s*([\s\S]*)$/) || [null, '', l];
    const how = f[2].replace(/\s*\((tested|not tested)[^)]*\)\s*$/i, '');
    return { name: f[1], how, tested: /\(tested/i.test(f[2]) ? 'tested' : /not tested|UNTESTED/.test(f[2]) ? 'untried' : '' };
  });
  let h = `<section class="sec" aria-labelledby="h-memo"><div class="shead"><h2 id="h-memo">Memo</h2><span class="faint">${bits.length ? esc(bits.join(' · ')) : ''}${V.d.memoAt ? `${bits.length ? ' · ' : ''}changed ${ago(V.d.memoAt)}` : ''}</span><span class="grow"></span><button class="link" data-act="memo-open">Open memo</button></div>`;
  if (!fns.length && !bits.length) {
    h += `<div class="box empty"><span class="faint grow">Empty. Agents add what they learn as they work.</span>${!V.d.tasks.some((t) => t.setup) ? '<button class="btn small primary" data-act="setup">Set it up</button>' : ''}</div>`;
  } else if (fns.length) {
    h += `<div class="box">${fns.map((f) => `<div class="fnrow" title="${esc(f.how)}"><code class="fnm">${esc(f.name)}</code><span class="fhow">${esc(f.how)}</span><span class="ftag ${f.tested === 'tested' ? 'okc' : 'faint'}">${f.tested}</span></div>`).join('')}</div>`;
  } else h += '<div class="box empty"><span class="faint">No functions yet: agents add them as they find ways to do things.</span></div>';
  return h + '</section>';
}
function tasksCard() {
  const T = V.d.tasks;
  let h = `<section class="sec" aria-labelledby="h-tasks"><div class="shead"><h2 id="h-tasks">Tasks</h2><span class="grow"></span><button class="link" data-act="new-task">New task</button></div><div class="box">`;
  if (!T.length) h += '<div class="trow2"><span class="faint">No tasks yet.</span></div>';
  for (const t of T.slice(0, 8)) h += `<div class="trow2" data-task="${esc(t.id)}"><span class="grow ell">${esc(t.title)}</span><span class="st ${esc(t.status)}">${esc(STATUS[t.status] || t.status)}${t.status === 'needs' && t.waiting ? ' · ' + esc(t.waiting) : ''}</span><span class="faint n">${t.steps ? `${t.steps} step${t.steps === 1 ? '' : 's'}` : ''}</span><span class="faint w">${ago(t.created)}</span></div>`;
  return h + '</div></section>';
}
function usesCard() {
  if (!V.d.uses.length) return '';
  return `<section class="sec" aria-labelledby="h-uses"><div class="shead"><h2 id="h-uses">Recent use</h2></div><div class="box log">${V.d.uses.map((u) => `<div class="lrow"><span class="faint t">${esc(ago(u.at).replace(' ago', ''))}</span><span class="c" title="${esc(u.cmd)}">${esc(u.cmd)}</span><span class="${u.code ? 'bad' : 'okc'}">${u.code ? 'exit ' + esc(u.code) : 'ok'}</span><span class="faint who">${esc(u.who)}</span></div>`).join('')}</div></section>`;
}

function render() {
  if (!V.d) { $('main').innerHTML = '<div class="faint" style="padding:24px">This connection was removed.</div>'; return; }
  const c = V.d.conn;
  document.title = c.name;
  const where = c.kind === 'web' ? c.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : c.kind === 'api' ? c.baseUrl : `${c.user ? c.user + '@' : ''}${c.host}${c.port && c.port !== 22 ? ':' + c.port : ''}`;
  const st = c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'needs' : 'off';
  let h = `<header class="chead">${chipOf(c, 32)}<div class="who"><div class="nm">${c.kind === 'app' ? `<h1>${esc(c.name)}</h1>` : `<input class="cname" id="cname" value="${esc(c.name)}" spellcheck="false" aria-label="Name" title="Click to rename">`}<span class="kind">${esc(c.kind)}</span><span class="stt ${st}"><span class="dot ${st}"></span>${esc(c.stateNote || (c.kind === 'ssh' ? 'No session' : 'Not checked yet'))}</span></div>`
    + `<div class="namehint">Its pyl name stays ${esc(c.id)}, so agents’ memos and scripts keep working.</div>`
    + (V.addr ? addrForm(c) : `<div class="sub">${esc(where)} · pyl ${esc(c.kind)} ${esc(c.id)}${c.kind === 'api' || c.kind === 'ssh' ? '<button class="sublink" data-act="edit-addr">Edit</button>' : ''}</div>`)
    // What it's for, in a line: how tasks find it among many (pyl list <words>). Edited in place.
    + `<input class="cabout" id="about" value="${esc(c.about || c.usedFor || '')}" placeholder="What it’s for, in a line, so tasks find it" spellcheck="true" aria-label="What it’s for">`
    // The workspaces it's in (one sign-in and one memo, shared by all of them): shown once there are two.
    + (V.d.ws && V.d.ws.length > 1 ? `<div class="cws"><span class="lbl">In</span>${V.d.ws.map((w) => `<button class="wchip ${w.on ? 'on' : ''}" data-wsx="${esc(w.id)}" aria-pressed="${w.on}" title="${w.on ? `In ${esc(w.name)}: its tasks can use it. Click to take it out.` : `Add it to ${esc(w.name)}`}">${w.on ? '✓ ' : '+ '}${esc(w.name)}</button>`).join('')}</div>` : '')
    + `</div>`
    + `<button class="btn small" data-act="check">${V.checking ? 'Checking…' : 'Check now'}</button><button class="btn small primary" data-act="new-task">New task</button></header>`;
  h += `<div class="cgrid"><div class="stack">${statusCard(c)}${approvalCard(c)}${paceCard()}${cliCard(c)}</div><div class="stack wide">${memoCard()}${triggersSection(V.trig)}${usesCard()}${tasksCard()}</div></div>`;
  h += `<div class="danger-zone">${V.confirm ? `<span style="color:var(--bad)">Remove ${esc(c.name)}? Its memo is set aside${c.secretId ? '; its token is deleted' : ''}.</span><button class="btn small danger" data-act="remove">Remove</button><button class="btn small quiet" data-act="confirm-cancel">Keep it</button>` : '<button class="btn small quiet" data-act="confirm">Remove this connection…</button>'}</div>`;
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
  const pc = e.target.closest('[data-pace]');
  if (pc) { V.d = await call('conn-pace', { id: ID, value: pc.dataset.pace }); render(); return; }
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
