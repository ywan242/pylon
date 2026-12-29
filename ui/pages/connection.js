'use strict';
// A connection's page, laid out as Settings: groups of rows, each a label and a line on the left and
// its control on the right. Its name and what it's for, how you sign in, what agents may do, its memo
// and its tasks. What agents need (functions, calls, the command line) is in the memo and pyl, not here.
const ID = params.get('id');
const V = { d: null, replacing: false, checking: false, test: '', allTasks: false, edit: '', more: '' };

// What agents ask before here, besides the task's mode: only ever more.
const KIND = { web: 'Website', api: 'API', ssh: 'SSH', app: 'App' };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const XMARK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
// A group: its title (and a count or a button), then its rows in a card.
const group = (title, rows, aside, right) => `<section class="cgroup">${title ? `<h2>${title}${aside ? `<span class="aside">${aside}</span>` : ''}${right ? '<span class="ui-spacer"></span>' + right : ''}</h2>` : ''}<div class="cbox">${rows}</div></section>`;
// A setting: what it is and a line on it, then its control.
const row = (t, d, r) => `<div class="setrow"><div class="l"><div class="t">${t}</div>${d ? `<div class="d">${d}</div>` : ''}</div>${r ? `<div class="r">${r}</div>` : ''}</div>`;
// A task's state as a mark: the caret while an agent works, a dot otherwise.
const MARK = (st) => (st === 'running' ? '<span class="ui-caret"></span>' : `<span class="ui-dot${st === 'needs' ? ' agent' : st === 'done' ? ' ok' : st === 'failed' ? ' bad' : ''}"></span>`);
const btn = (act, label, primary) => `<button class="ui-button sm${primary ? ' primary' : ''}" data-act="${act}">${label}</button>`;
const cancel = '<button type="button" class="ui-button sm quiet" data-act="cancel">Cancel</button>';
const where = (c) => (c.kind === 'web' ? (c.home || c.url).replace(/^https?:\/\//, '').replace(/\/$/, '') : c.kind === 'api' ? c.baseUrl : `${c.user ? c.user + '@' : ''}${c.host}${c.port && c.port !== 22 ? ':' + c.port : ''}`);

// How long ago it began, for a setup still going.
const soFar = (at) => { const m = Math.floor((Date.now() - at) / 60000); return m < 1 ? 'just started' : m < 60 ? `${m} min so far` : `${Math.floor(m / 60)} h ${m % 60} min so far`; };
const TICK = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const SEND = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4"/></svg>';
// Who set it up, or is at it: how far it is, what it asks, and once it's ready what it can do, what
// nobody tried, and a box to ask for more. It's the same conversation all along.
function setupBox(c) {
  const s = V.d.setup;
  if (!s) return '';
  const open = s.open ? `<button class="ui-button" data-act="talk">Open conversation</button>` : '';
  const top = (mark, title, sub, right) => `<div class="suhead">${mark}<div class="w"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>${right}</div>`;
  const box = (h) => `<section class="subox">${h}</section>`;
  const col = (title, list, cls, mark) => (list.length ? `<div class="${cls}"><h3>${title}</h3><ul>${list.map((x) => `<li>${mark}<span>${esc(x)}</span></li>`).join('')}</ul></div>` : '');
  const lists = s.was ? `<div class="sucols">${col('What it can do now', s.works, 'yes', TICK)}${col('Not tested', s.untested, 'no', '')}</div>` : '';
  const atIt = `${esc(s.who)} is ${s.was ? 'working on it' : 'setting it up'}`;
  if (s.state === 'running') return box(top('<span class="ui-caret"></span>', atIt, `${esc(s.now || (s.was && s.more) || 'Looking around')} <i>· ${soFar(s.at)}</i>`, open));
  if (s.state === 'needs') {
    const q = s.ask || {};
    const [said, label] = q.question ? [`It asks: “${esc(q.text)}”`, 'Answer'] : q.why === 'sign-in' ? ['It needs you to sign in.', 'Sign in'] : [q.text ? `It asks: “${esc(q.text)}”` : 'It waits for you.', q.text ? 'Answer' : 'Open conversation'];
    return box(top('<span class="ui-dot agent"></span>', atIt, said, `<button class="ui-button primary" data-act="talk">${label}</button>`));
  }
  if (s.state === 'stopped') return box(top(`<span class="ui-dot ${s.problem ? 'bad' : 'off'}"></span>`, s.was ? 'What you asked for isn’t finished' : 'The setup isn’t finished', esc(s.problem || `${s.who} stopped before saying it’s ready.`), `${open}<button class="ui-button primary" data-act="carry-on">Carry on</button>`) + lists);
  return box(top(`<span class="sutick">${TICK}</span>`, 'Ready for your agents', `Set up by ${esc(s.who)} · ${esc(ago(s.doneAt))}`, open)
    + lists
    + `<form class="sumorebox" id="moreForm"><input id="more" maxlength="2000" value="${esc(V.more)}" placeholder="Ask for more: “${c.kind === 'web' && s.untested.some((x) => /sign/i.test(x)) ? 'Sign in, so it can see my past orders' : 'Test what’s left, and say what works'}”" aria-label="Ask for more" autocomplete="off"><button class="ui-button ui-icon-button primary susend" aria-label="Send"${V.more.trim() ? '' : ' disabled'}>${SEND}</button></form>`);
}

// General: its name, what it's for, where it is, and the workspaces it's in. Change turns a line into
// its box: saved when you leave it or press Return.
function generalGroup(c) {
  const text = (id, value, input) => (V.edit === id ? [input, ''] : [value, `<button class="ui-button sm" data-edit="${id}">Change</button>`]);
  const pair = (t, [v, r]) => row(t, v, r);
  let h = c.kind === 'app' ? '' : pair('Name', text('cname', `<span title="Agents call it ${esc(c.id)}">${esc(c.name)}</span>`, `<input class="ui-field" id="cname" value="${esc(c.name)}" spellcheck="false" aria-label="Name">`));
  // What it's for, in a line: how tasks find it among many (pyl list <words>).
  h += pair('What it’s for', text('about', esc(c.about || c.usedFor || '') || 'Nothing yet', `<input class="ui-field" id="about" value="${esc(c.about || c.usedFor || '')}" placeholder="Agents read this to pick the right connection" spellcheck="true" aria-label="What it’s for">`));
  if (c.kind === 'api' || c.kind === 'ssh') h += V.addr ? `<div class="setrow">${addrForm(c)}</div>` : row('Address', `<span class="mono">${esc(where(c))}</span>`, btn('edit-addr', 'Change'));
  else if (c.kind === 'web') h += row('Address', `<span class="mono">${esc(where(c))}</span>`, btn('open', 'Open'));
  // The workspaces it's in (one sign-in and one memo, shared by all of them): shown once there are two.
  if (V.d.ws && V.d.ws.length > 1) { const on = V.d.ws.filter((w) => w.on); h += row('Workspaces', esc(on.length === V.d.ws.length ? 'All workspaces' : on.map((w) => w.name).join(', ')), '<button class="ui-button sm" data-act="workspaces" aria-haspopup="menu" aria-expanded="false">Change</button>'); }
  return group('General', h);
}

// Sign-in (a site, a server) or Access (an API): only what you'd change yourself.
function signGroup(c) {
  const test = V.test ? row('Last check', esc(V.test)) : '';
  if (c.kind === 'web') {
    const hint = V.d.twin ? `Separate from ${esc(V.d.twin)}. Sign in with this connection’s account.` : c.state === 'needs' ? 'Sign in on its tab.' : 'You sign in on its tab; agents use that sign-in.';
    return group('Sign-in', row('Account', hint, c.state === 'needs' ? btn('open', 'Sign in', true) : '') + test);
  }
  let rows = '';
  if (c.kind === 'api') {
    const s = V.d.secret, t = c.auth.type;
    const what = t === 'aws' ? 'Access key' : t === 'basic' ? 'Login' : t === 'client' ? 'Client ID' : t === 'header' ? 'Key' : 'Token';
    if (t === 'none') rows = row('Sign-in', 'None needed.');
    else if (V.replacing) {
      const two = { aws: ['Access key ID', 'Secret access key'], client: ['Client ID', 'Client secret'], basic: ['Username', 'Password'] }[t];
      rows = two
        ? `<form class="setrow xform" id="secretForm"><input class="ui-field${t !== 'basic' ? ' mono' : ''}" name="username" placeholder="${two[0]}" aria-label="${two[0]}" autocomplete="off" spellcheck="false"><input class="ui-field${t !== 'basic' ? ' mono' : ''}" name="password" type="password" placeholder="${two[1]}" aria-label="${two[1]}" autocomplete="off"><button class="ui-button sm primary">Save</button>${cancel}</form>`
        : `<form class="setrow xform" id="secretForm"><input class="ui-field mono" name="token" type="password" placeholder="New ${what.toLowerCase()}" aria-label="New ${what.toLowerCase()}" autocomplete="off" spellcheck="false"><button class="ui-button sm primary">Save</button>${cancel}</form>`;
    } else {
      rows = row(what, s ? `${esc(s.title)} · in your vault. Agents never see it.` : t === 'aws' ? 'None yet. Use an IAM user with only the access agents need.' : 'None yet.', btn('replace', s ? 'Replace' : 'Add', !s));
      // A client ID's token: Pylon gets it, and a new one when it runs out.
      if (t === 'client' && s) {
        const k = V.d.token, mins = k ? Math.round((k.until - k.at) / 60000) : 0;
        rows += row('Token', k ? `Renewed ${esc(ago(k.at))}. Lasts ${mins >= 60 ? Math.round(mins / 60) + ' h' : mins + ' min'}; Pylon gets a new one when it runs out.` : 'Got on first use.', btn('renew', 'Renew now'));
      }
    }
    return group('Access', rows + test);
  }
  const open = c.state === 'ok', k = V.d.sshKey, pw = V.d.sshPassword;
  rows = row('Session', open ? 'Open.' : 'Closed.', open ? btn('close-session', 'Close') : `<button class="ui-button sm primary" data-act="open" ${V.connecting ? 'disabled' : ''}>${V.connecting ? 'Signing in…' : 'Sign in'}</button>`)
    + row('Key', k ? `<span title="${esc(k.fingerprint || '')}">${esc(k.title)}</span> · in your vault${k.passphrase ? ' · has a passphrase' : ''}` : 'None yet.', btn('key', k ? 'Change' : 'Choose file'))
    + (V.pwForm ? `<form class="setrow xform" id="pwForm"><input class="ui-field" name="username" value="${esc(c.user || '')}" placeholder="Username" aria-label="Username" autocomplete="off" spellcheck="false"><input class="ui-field" name="password" type="password" placeholder="Password" aria-label="Password" autocomplete="off"><button class="ui-button sm primary">Save</button>${cancel}</form>`
      : row('Password', pw ? `${esc(pw.title)} · in your vault` : 'None.', pw ? btn('pw', 'Change') + btn('pw-remove', 'Remove') : btn('pw', 'Add')));
  return group('Sign-in', rows + test);
}

// How fast agents may use it, and for a server, whether it's production (every change asks).
// Nothing else asks here: agents go ahead (sign-ins and the vault ask wherever they are).
function agentsGroup(c) {
  let h = '';
  const p = V.d.pace;
  if (p) {
    const names = [['careful', 'Careful'], ['normal', 'Normal'], ['fast', 'Fast'], ['off', 'No limit']].concat(p.name === 'custom' ? [['custom', 'Set by an agent']] : []);
    h += row('Speed', p.words ? esc(cap(p.words)) + '.' : 'How fast agents may call it.', `<select class="ui-field" id="pace" aria-label="Speed">${names.map(([k, l]) => `<option value="${k}"${p.name === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`);
  }
  if (c.kind === 'ssh') h += row('Production server', 'Every change here asks you first.', `<input class="ui-switch" type="checkbox" id="prod"${c.production ? ' checked' : ''} aria-label="Production server">`);
  return h ? group('Agents', h) : '';
}

// Keys handed over: where agents may send keys from here without asking, and each temporary key
// they sent (to a Runpod pod, a server), which can be taken back until it ends.
function handoverGroup() {
  const H = V.d.handover;
  if (!H) return '';
  const now = Date.now();
  const left = (t) => { const h = Math.round((t - now) / 3600000); return h >= 48 ? `${Math.round(h / 24)} days` : h >= 1 ? `${h} h` : `${Math.max(1, Math.round((t - now) / 60000))} min`; };
  const live = H.handed.filter((r) => !r.taken && r.until > now);
  const ended = H.handed.filter((r) => r.taken || r.until <= now).slice(0, 5);
  const chips = H.to.map((t) => `<span class="hochip">${esc(t.name)}<button class="ui-button ui-icon-button sm" data-forget="${esc(t.site)}" aria-label="Ask again before keys go to ${esc(t.name)}">${XMARK}</button></span>`).join('');
  let h = row('Can receive keys', H.to.length ? 'Agents may send keys from here to these without asking. Anywhere else asks you first.' : 'Nowhere yet. Agents ask you the first time keys from here go somewhere.', chips);
  const rec = (r, on) => `<div class="setrow${on ? '' : ' gone'}"><div class="l"><div class="t">${esc(r.toName)} <span class="mono">${esc(r.via)}</span></div>`
    + `<div class="d">Temporary · ${esc(r.what)}${r.taskName ? ` · by <button class="linkish" data-task="${esc(r.task)}">${esc(r.taskName)}</button>` : ''}, ${esc(ago(r.at))} · ${on ? 'ends in ' + left(r.until) : r.taken ? 'taken back' : 'ended'}</div></div>`
    + (on ? `<div class="r"><button class="ui-button sm" data-takeback="${esc(r.id)}">Take back</button></div>` : '') + '</div>';
  h += live.map((r) => rec(r, true)).join('') + ended.map((r) => rec(r, false)).join('');
  return group('Keys handed over', h, live.length ? `${live.length} active` : '');
}

// The memo is the agents' own notes: here only what's in it, and a way in.
function memoGroup() {
  const m = V.d.memo, n = (k) => (m[k] && m[k].length) || 0;
  const empty = !n('functions') && !['before', 'map', 'pitfalls'].some(n);
  const setup = empty && !V.d.setup && !V.d.tasks.some((t) => t.setup);
  const plural = (k, w) => n(k) && `${n(k)} ${w}${n(k) === 1 ? '' : 's'}`;
  const bits = [V.d.memoAt && 'Updated ' + ago(V.d.memoAt), plural('functions', 'function'), plural('pitfalls', 'pitfall')].filter(Boolean);
  return group('Memo', row(empty ? 'Empty' : 'What agents learned', empty ? 'Agents add what they learn as they work.' : esc(bits.join(' · ')), (setup ? btn('setup', 'Set it up') : '') + btn('memo-open', 'Open')));
}

// What it sends agents' hooks: its watch (a function Pylon runs at its refresh rate, without AI), the
// events, each with the agents that listen, and lately. Agents set all of it up; nothing to press here.
const evWords = (e) => (e === 'signed_out' ? 'Signed out' : cap(String(e).replace(/[._]+/g, ' ')));
const hm = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function eventsGroup(c) {
  const H = V.hooks;
  if (!H || c.kind === 'app') return '';
  const w = H.watch;
  let h = '';
  if (w) h += group('Watch', row(esc(cap(w.about || w.fn)), `${w.by && w.by !== 'You' ? `Written by ${esc(w.by)} · ` : ''}Runs without AI · ${esc(w.every)}${w.on ? '' : ' · off'}${w.last ? ` · ${w.last.error ? `<span class="bad">failed ${esc(hm(w.last.at))}</span>` : esc(hm(w.last.at))}` : ''}`) + '<div class="setrow item none">Ask an agent to watch something else here, or to look more or less often.</div>');
  const by = (e) => H.listen.filter((x) => x.event === e);
  const evs = H.events.map((e) => { const l = by(e); return `<div class="setrow"><div class="l"><div class="t">${esc(evWords(e))}</div><div class="d mono">${esc(e)}</div></div><div class="r">${l.length ? l.map((x) => `<button class="linkish" data-task="${esc(x.agent)}" title="${esc(x.name)}${x.on ? '' : ' (off)'}">${esc(x.agentName)}</button>`).join(', ') : '<span class="ui-hint">No one listens</span>'}</div></div>`; });
  if (evs.length) h += group('Events it sends', evs.join(''));
  const late = w ? w.lately || [] : [];
  if (late.length) h += group('Lately', late.slice(0, 6).map((l) => row(esc(l.title || evWords(l.event)), esc(evWords(l.event)), `<span class="ui-hint">${esc(hm(l.at))}</span>`)).join(''));
  return h;
}
// Its tasks.
function tasksGroup() {
  const T = V.d.tasks;
  const count = (st) => T.filter((t) => t.status === st).length;
  const bits = [count('needs') && `${count('needs')} need${count('needs') === 1 ? 's' : ''} you`, count('running') && `${count('running')} running`, count('done') && `${count('done')} done`].filter(Boolean);
  const task = (t) => `<button class="setrow item" data-task="${esc(t.id)}">${MARK(t.status)}<span class="ttl ell">${esc(t.title)}</span><span class="st ${esc(t.status)}">${esc(STATUS[t.status] || t.status)}${t.status === 'needs' && t.waiting ? ' · ' + esc(t.waiting) : ''}</span><span class="w">${esc(ago(t.created))}</span></button>`;
  const shown = V.allTasks ? T : T.slice(0, 8);
  const body = shown.map(task).join('') + (T.length > shown.length ? `<button class="setrow item more" data-act="all-tasks">Show all ${T.length}</button>` : '');
  return group('Tasks', body || '<div class="setrow item none">No tasks yet.</div>', bits.join(' · '));
}

// While the mouse is down the page stays as it is: a button drawn again between press and release
// would lose its click (leaving a box saves it, just as another button is pressed).
let DOWN = false, LATER = false;
const up = () => { if (!DOWN) return; DOWN = false; if (LATER) setTimeout(() => { if (LATER && !DOWN) render(); }, 0); };
window.addEventListener('mousedown', (e) => { DOWN = !(e.target.closest && e.target.closest('select')); }, true); // a list keeps the release to itself
window.addEventListener('mouseup', up, true);
window.addEventListener('dragend', up, true);
window.addEventListener('blur', (e) => { if (e.target === window) up(); });
function render() {
  if (DOWN) { LATER = true; return; }
  LATER = false;
  if (!V.d) { V.html = ''; $('main').innerHTML = '<div class="ui-empty"><h2>Connection removed</h2><p>Its memo was set aside.</p></div>'; return; }
  const c = V.d.conn;
  document.title = c.name;
  const s = V.d.setup, ready = !s || s.state === 'ready' || s.was;
  const [dot, word] = s && s.state === 'running' && !s.was ? ['off', 'Not ready yet'] : s && s.state === 'needs' ? ['agent', 'Needs you'] : s && s.state === 'stopped' && !s.was ? ['off', 'Not finished']
    : s && c.state !== 'needs' ? ['ok', 'Ready'] : [c.state === 'ok' ? 'ok' : c.state === 'needs' ? 'agent' : 'off', c.stateNote || (c.kind === 'ssh' ? 'No session' : 'Not checked yet')];
  let h = `<button class="cback" data-act="back"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4L6 8l4 4"/></svg>${c.kind === 'app' ? 'Apps' : 'Connections'}</button>`
    + `<header class="chead">${chipOf(c, 40)}<div class="who"><h1 class="ell">${esc(c.name)}</h1>`
    + `<div class="sub">${KIND[c.kind] || esc(c.kind)}${c.production ? ' · <span class="bad">Production</span>' : ''}<span>·</span><span class="ui-dot ${dot}"></span><span class="ell"${c.checkedAt ? ` title="Checked ${esc(ago(c.checkedAt))}"` : ''}>${esc(word)}</span></div></div>`
    + (ready ? `<div class="hbtns">${c.kind === 'ssh' ? '<button class="ui-button" data-act="term">Open terminal</button>' : `<button class="ui-button" data-act="check"${V.checking ? ' disabled' : ''}>${V.checking ? 'Checking…' : 'Check'}</button>`}</div>` : '') + '</header>';
  h += setupBox(c) + generalGroup(c) + (c.kind === 'app' ? '' : signGroup(c)) + handoverGroup() + agentsGroup(c) + eventsGroup(c) + memoGroup() + tasksGroup();
  h += group('', row('Remove', `Its memo is set aside${c.secretId ? ' and its token is deleted' : c.kind === 'web' && !/^https?:\/\/([^/]+\.)?google\.com(\/|$)/i.test(c.url) ? ' and Pylon signs out of it' : ''}.`, '<button class="ui-button sm danger" data-act="remove">Remove…</button>'));
  // Only when something's different: drawing it again closes an open list and drops a click halfway.
  if (h === V.html) return;
  V.html = h;
  const i = document.activeElement && document.activeElement.id === 'more' ? document.activeElement : null, at = i && [i.selectionStart, i.selectionEnd];
  $('main').innerHTML = h;
  if (i && $('more')) { $('more').focus(); $('more').setSelectionRange(...at); }
}

// A server's or an API's address, changed in place (a new IP, user or port; a new base URL).
function addrForm(c) {
  const f = (name, ph, value, w) => `<input class="ui-field mono" name="${name}" placeholder="${ph}" aria-label="${ph}" value="${esc(value)}" spellcheck="false" autocomplete="off"${w ? ` style="flex:0 0 ${w}px"` : ''}>`;
  return `<form class="addrform" id="addrForm">${c.kind === 'api' ? f('baseUrl', 'Base URL', c.baseUrl)
    : f('user', 'User', c.user || '', 120) + '<span class="sep">@</span>' + f('host', 'Host', c.host) + '<span class="sep">:</span>' + f('port', '22', String(c.port || 22), 64)}<button class="ui-button sm primary">Save</button>${cancel}</form>`;
}

// The name and the line on what it's for: saved when you leave the box or press Return; Esc puts it back.
const FIELDS = { cname: () => V.d.conn.name, about: () => V.d.conn.about || V.d.conn.usedFor || '' };
document.addEventListener('keydown', (e) => {
  if (!FIELDS[e.target.id]) return;
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape') { e.target.value = FIELDS[e.target.id](); e.target.blur(); }
});
document.addEventListener('focusout', async (e) => {
  if (FIELDS[e.target.id]) V.edit = '';
  if (e.target.id === 'cname') {
    const name = e.target.value.replace(/\s+/g, ' ').trim();
    if (!name || name === V.d.conn.name) { render(); return; }
    try { V.d = await call('conn-rename', { id: ID, name }); render(); } catch (err) { render(); }
  } else if (e.target.id === 'about') {
    const text = e.target.value.replace(/\s+/g, ' ').trim();
    if (text === FIELDS.about()) { render(); return; }
    V.d.conn.about = text; render();
    await call('conn-about', { id: ID, about: text });
  }
});

async function load() { V.d = await call('conn-get', ID); V.hooks = await call('conn-hooks', ID); render(); }
const check = async () => {
  V.checking = true; render();
  try { const d = await call('conn-check', ID); V.d = d; V.test = d.test || ''; } finally { V.checking = false; render(); }
};

document.addEventListener('click', async (e) => {
  const ed = e.target.closest('[data-edit]');
  if (ed) { V.edit = ed.dataset.edit; render(); const i = $(V.edit); if (i) { i.focus(); i.select(); } return; }
  const task = e.target.closest('[data-task]');
  if (task) { call('open-task', task.dataset.task); return; }
  const tb = e.target.closest('[data-takeback]');
  if (tb) {
    if (!(await ui.confirm('Take this key back?', 'It stops working now, wherever it went. A job using it may fail.', 'Take back'))) return;
    tb.disabled = true;
    try { V.d = await call('conn-takeback', { id: ID, key: tb.dataset.takeback }); render(); toast('Taken back'); } catch (err) { tb.disabled = false; }
    return;
  }
  const fg = e.target.closest('[data-forget]');
  if (fg) { V.d = await call('conn-handover-forget', { id: ID, site: fg.dataset.forget }); render(); toast('It asks again next time'); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const c = V.d.conn;
  switch (b.dataset.act) {
    case 'open': {
      if (c.kind !== 'ssh') { call('conn-open', ID); break; }
      V.connecting = true; render();
      try { const r = await call('conn-open', ID); if (r === 'open') toast('Signed in'); } finally { V.connecting = false; await load(); }
      break;
    }
    case 'talk': call('conn-setup-open', ID); break;
    case 'carry-on': b.disabled = true; try { V.d = await call('conn-setup-more', { id: ID, text: 'Carry on setting it up.' }); render(); } catch (err) { b.disabled = false; } break;
    case 'back': call('show-src', c.kind === 'app' ? 'allapps' : 'allconns'); break;
    case 'workspaces':
      popMenu(b, V.d.ws.map((w) => ({ id: w.id, label: w.name, hint: w.on ? '✓' : '' })), async (id) => {
        const w = V.d.ws.find((x) => x.id === id);
        if (w.on && V.d.ws.filter((x) => x.on).length === 1) { toast('A connection needs at least one workspace.'); return; }
        try { V.d = await call('conn-ws', { id: ID, ws: w.id, on: !w.on }); render(); toast(w.on ? `Removed from ${w.name}` : `Added to ${w.name}`); } catch (err) { /* shown */ }
      });
      break;
    case 'term': call('term-open', ID); break;
    case 'remove':
      if (await ui.confirm(`Remove ${c.name}?`, `Its memo is set aside${c.secretId ? ' and its token is deleted' : c.kind === 'web' && !/^https?:\/\/([^/]+\.)?google\.com(\/|$)/i.test(c.url) ? ' and Pylon signs out of it' : ''}.`, 'Remove')) await call('conn-remove', ID);
      break;
    case 'all-tasks': V.allTasks = true; render(); break;
    case 'check': await check(); break;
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
    case 'cancel': V.replacing = false; V.pwForm = false; V.addr = false; render(); break;
    default: break;
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.id === 'pace' && e.target.value !== 'custom') { V.d = await call('conn-pace', { id: ID, value: e.target.value }); render(); }
  if (e.target.id === 'prod') { V.d = await call('conn-production', { id: ID, on: e.target.checked }); render(); toast(e.target.checked ? 'Changes here always ask' : 'Not a production server'); }
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'more') return;
  V.more = e.target.value;
  document.querySelector('.susend').disabled = !V.more.trim();
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id === 'moreForm') {
    const text = V.more.trim();
    if (!text || V.sending) return;
    V.sending = true;
    try { const d = await call('conn-setup-more', { id: ID, text }); V.more = ''; V.d = d; render(); } catch (err) { /* shown; the words stay */ } finally { V.sending = false; }
    return;
  }
  if (e.target.id === 'pwForm') {
    const fd = new FormData(e.target);
    V.checking = true;
    try { const d = await call('conn-ssh-password', { id: ID, username: String(fd.get('username') || ''), password: String(fd.get('password') || '') }); V.d = d; V.test = d.test || ''; V.pwForm = false; toast(d.test || 'Saved to the vault'); } catch (err) { /* shown */ } finally { V.checking = false; render(); }
    return;
  }
  if (e.target.id === 'addrForm') {
    const arg = { id: ID };
    for (const [k, v] of new FormData(e.target).entries()) arg[k] = String(v).trim();
    try { V.d = await call('conn-address', arg); V.addr = false; render(); } catch (err) { /* shown */ }
    return;
  }
  if (e.target.id !== 'secretForm') return;
  const arg = { id: ID };
  for (const [k, v] of new FormData(e.target).entries()) arg[k] = String(v);
  try { const d = await call('conn-secret', arg); V.d = d; V.test = d.test || ''; V.replacing = false; render(); toast('Saved to the vault'); } catch (err) { /* shown */ }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (V.replacing || V.pwForm || V.addr)) { V.replacing = false; V.pwForm = false; V.addr = false; render(); }
});
// The memo, the tasks and the state change as agents work; not while you type.
let again = null;
const filling = () => V.replacing || V.pwForm || V.addr || !!FIELDS[(document.activeElement || {}).id];
// Meanwhile only the box at the top is kept up to date: it says when the setup needs them.
async function loadBox() {
  const d = await call('conn-get', ID), was = document.querySelector('.subox');
  if (!d || !V.d || !filling()) { load(); return; }
  V.d.setup = d.setup;
  if (DOWN || !was || was.contains(document.activeElement)) return;
  const t = document.createElement('div');
  t.innerHTML = setupBox(V.d.conn);
  if (t.firstElementChild) was.replaceWith(t.firstElementChild);
}
const soon = () => { clearTimeout(again); again = setTimeout(() => (filling() ? loadBox() : load()), 150); };
// They're at something here: Pylon asks before it brings the conversation forward (comeForward, main.js).
function atIt() {
  const a = document.activeElement;
  return !!(DOWN || filling() || V.edit || V.checking || V.connecting || V.more.trim() || (a && a.matches('input:not([type=checkbox]), textarea, select')) || document.querySelector('dialog[open], [role=dialog]:not([hidden]), [role=menu]:not([hidden])'));
}
api.on('memo', (id) => { if (id === ID) soon(); });
api.on('hooks', () => soon()); // a watch looked, or a hook on it changed
api.on('tasks', soon);
api.on('pyl', (st) => { const c = st.conns.find((x) => x.id === ID); if (V.d && c && (c.state !== V.d.conn.state || c.stateNote !== V.d.conn.stateNote || c.name !== V.d.conn.name || JSON.stringify(c.setup) !== JSON.stringify(V.d.setup))) soon(); });
setInterval(() => { if (V.d && V.d.setup && V.d.setup.state === 'running' && !filling()) render(); }, 20000); // “4 min so far”
api.on('gate', soon);
load();
