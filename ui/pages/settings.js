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
  memos: null, cli: null, privacy: null, about: null, msg: {}, setup: null,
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
const btn = (label, act, data, cls) => `<button class="ui-button ${(cls || '').replace(/\bsmall\b/, 'sm').trim()}" data-act="${act}"${Object.entries(data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${esc(label)}</button>`;
const DOT = { ok: 'ok', warn: 'agent', off: 'off' };
const state = (cls, text) => `<span class="state"><span class="ui-dot ${DOT[cls] || ''}"></span>${esc(text)}</span>`;
const head = (title, act) => `<div class="ui-section-head"><h2>${esc(title)}</h2>${act || ''}</div>`;
// A quiet line under a group.
const note = (t) => `<p class="note">${t}</p>`;
const msg = (key) => { const m = S.msg[key]; return m ? `<div class="msg ${m.bad ? 'bad' : 'ok'}">${esc(m.text)}</div>` : ''; };

/* ---------- Appearance ---------- */
// Page zoom, On opening and Search with are gone from here (20 Dec 2026): their prefs stay, at
// their defaults, and an agent sets them when asked.
function renderAppearance() {
  const v = S.s;
  $('appearance').innerHTML = head('Appearance')
    + '<div class="group">'
    + row('Theme', '', seg('theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']], v.theme))
    + row('Text size', '', seg('uiText', [['small', 'Small'], ['default', 'Default'], ['large', 'Large']], v.uiText))
    + '</div>';
}

/* ---------- AI: accounts and models ---------- */
// The AIs agents think with, by the name people know them by (the tool's own name is under For
// developers). Gemini is Google's Antigravity (agy), which signs in like the others.
const AI_NAME = { claude: 'Claude', codex: 'ChatGPT', antigravity: 'Gemini' };
// Their own logos (paths from @lobehub/icons-static-svg, MIT). Gemini's colors are gradients, named
// anew each time: two on a page must not share one.
let gems = 0;
const AI_MARK = {
  claude: () => '<path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" fill="#D97757" fill-rule="nonzero"></path>',
  codex: () => '<path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"></path>',
  antigravity: (n = '-' + ++gems) => '<path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="#3186FF"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#gem0-ID)"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#gem1-ID)"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#gem2-ID)"></path><defs><linearGradient gradientUnits="userSpaceOnUse" id="gem0-ID" x1="7" x2="11" y1="15.5" y2="12"><stop stop-color="#08B962"></stop><stop offset="1" stop-color="#08B962" stop-opacity="0"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="gem1-ID" x1="8" x2="11.5" y1="5.5" y2="11"><stop stop-color="#F94543"></stop><stop offset="1" stop-color="#F94543" stop-opacity="0"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="gem2-ID" x1="3.5" x2="17.5" y1="13.5" y2="12"><stop stop-color="#FABC12"></stop><stop offset=".46" stop-color="#FABC12" stop-opacity="0"></stop></linearGradient></defs>'.replace(/-ID/g, n),
};
const mark = (id) => `<svg class="aimark" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">${AI_MARK[id]()}</svg>`;
const TICK = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const word = (t, ok) => `<span class="st">${ok ? `<span class="ok">${TICK}</span>` : ''}${esc(t)}</span>`;
const AIS = ['claude', 'codex', 'antigravity'];
// Where an account is: 'connected', 'none' (Connect: installs what's missing and signs in, ai-connect), on its way
// there ('installing', 'opening', 'waiting' for you in your browser), 'failed', or '' (being looked up).
function acct(id) {
  const a = (S.status || {})[id], L = S.login[id], inst = (S.setup || []).find((t) => t.id === id) || {};
  if (!a) return { at: '' };
  if (a.found && a.auth.signedIn) return { at: 'connected' };
  if (!a.found && (inst.state === 'installing' || inst.state === 'waiting')) return { at: 'installing', words: 'Installing…', text: inst.message };
  if (L && L.state === 'starting') return a.found ? { at: 'opening', words: 'Opening sign-in…' } : { at: 'installing', words: 'Installing…' };
  if (L && L.state === 'done-ok') return { at: 'connected' };
  if (a.signingIn || (L && L.state === 'waiting')) return { at: 'waiting', words: 'Signing in…', text: 'Finish signing in in your browser', note: L && L.note };
  const said = L && L.state === 'failed' ? L.message : !a.found && inst.state === 'failed' ? inst.message : '';
  if (said) return { at: 'failed', text: `Couldn’t ${a.found ? 'sign in' : 'install'}. ${navigator.onLine ? said : 'This Mac is offline.'}` };
  return { at: 'none' };
}
const on = (id) => acct(id).at === 'connected';
const onWay = (id) => ['installing', 'opening', 'waiting'].includes(acct(id).at);
function aiRow(id) {
  const x = acct(id), name = AI_NAME[id];
  // Claude's page can show a code to bring back; the other two always come back by themselves.
  const coding = id === 'claude' && x.at === 'waiting' && S.coding;
  const r = x.at === 'connected' ? word('Connected', true)
    : x.at === 'waiting' ? (id === 'claude' && !coding ? btn('Paste code', 'login-paste', {}, 'small quiet') : '') + btn('Open again', 'login-tab', { id }, 'small quiet') + btn('Cancel', 'login-cancel', { id }, 'small quiet')
      : x.at === 'none' || x.at === 'failed' ? `<button class="ui-button sm" data-act="connect" data-id="${id}" aria-label="${x.at === 'none' ? 'Connect' : 'Try again:'} ${name}">${x.at === 'none' ? 'Connect' : 'Try again'}</button>`
        : word(x.words || '…');
  // The one agents think with, missing: they wait for it.
  const waits = x.at === 'none' && id === S.s.agent && !WELCOME;
  return `<div class="row ai">${mark(id)}<div class="l"><div class="t">${name}</div>${x.text ? `<div class="d">${esc(x.text)}</div>` : waits ? '<div class="d waits"><span class="ui-dot agent"></span>Agents wait until it’s connected.</div>' : ''}${x.note ? `<div class="d bad">${esc(x.note)}</div>` : ''}</div><div class="r">${r}</div></div>`
    + (coding ? `<div class="coderow"><input class="ui-field" id="code-claude" aria-label="Code" placeholder="Code from the page" autocomplete="off" spellcheck="false">${btn('Continue', 'login-code', { id }, 'small')}</div>` : '');
}

// A job's account isn't connected: what it needs, and Connect right there (which of them, when more than one will do).
function needs(ids, job) {
  const going = ids.find(onWay);
  if (going) return word(`Connecting ${AI_NAME[going]}…`);
  const names = ids.map((id) => AI_NAME[id]), said = names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : names[0];
  return word(`Needs ${said}`) + (ids.length > 1 ? `<button class="ui-button sm" data-act="connect-one" data-job="${job}" data-align="end" aria-haspopup="menu">Connect${DOWN}</button>` : btn('Connect', 'connect', { id: ids[0], job }, 'small'));
}
const DOWN = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
// A choice: its label says what it is and what's chosen (an agent reads it too).
const picker = (key, label, text, id) => `<button class="pick" data-act="pick" data-pick="${key}" data-align="end" aria-haspopup="listbox" aria-label="${esc(`${label}: ${text}`)}">${id ? mark(id) : ''}${esc(text)}${DOWN}</button>`;

/* Models and efforts, as each account's tool offers them. '' is the tool's own default, which may change with it.
   Gemini's effort is part of its models' names: options.families has them apart (src/antigravity.js). */
const levelName = (l) => (l === 'xhigh' ? 'Higher' : l ? l[0].toUpperCase() + l.slice(1) : 'Default');
const opts = (id) => ((S.status || {}).options || {})[id] || { models: [], efforts: [] };
const listOf = (id) => (id === 'antigravity' && opts(id).families) || opts(id).models;
const famOf = (m) => listOf('antigravity').find((f) => f.id === m || f.at === m || Object.values(f.efforts).includes(m));
const levelOf = (m) => { const f = famOf(m); return f ? Object.keys(f.efforts).find((l) => f.efforts[l] === m) || '' : ''; };
function defaultName(id) { const o = opts(id); return (id === 'antigravity' && listOf(id)[0] ? listOf(id)[0].name : o.modelName || o.model) || 'Default'; }
function chosen(id) {
  const m = S.s.models[id] || '', x = m && (id === 'antigravity' ? famOf(m) : listOf(id).find((y) => y.id === m));
  return { id: x ? x.id : m, name: x ? x.name : m || defaultName(id), listed: !m || !!x };
}
// The efforts to choose from now, the one chosen ('' the default) and what the default is.
function effortsOf(id) {
  const o = opts(id), m = S.s.models[id] || '', kept = (S.s.efforts || {})[id] || '';
  if (id === 'antigravity' && (!m || famOf(m))) {
    const f = m ? famOf(m) : listOf(id)[0], levels = f ? Object.keys(f.efforts) : [];
    return m ? { levels, cur: levelOf(m) } : { levels, cur: levels.includes(kept) ? kept : '', def: f ? levelOf(f.at) : '' };
  }
  const x = o.models.find((y) => y.id === (m || o.model)), base = x && x.efforts.length ? x.efforts : o.efforts;
  return { levels: base.concat(kept && !base.includes(kept) ? [kept] : []), cur: kept, def: o.effortName || '' };
}
// The helpers' model (crew members, and the side jobs of a Claude Code agent): one choice for both. Two that were set
// apart before stay apart, and are said, until one is picked here.
const helperName = (v) => (v === 'task' ? 'Same as the agent' : (opts('claude').models.find((m) => m.id === (v || 'sonnet')) || {}).name || v || 'Sonnet');
function helpers() { const c = S.s.crewModel || 'sonnet', s = S.s.subagentModel || 'sonnet'; return { crew: c, sub: s, same: c === s }; }

function renderModels() {
  const me = S.s.agent, ready = AIS.filter(on), e = effortsOf(me);
  let r = '';
  if (!ready.length) r = needs(onWay(me) ? [me] : AIS, 'agents');
  else r = (on(me) ? '' : onWay(me) ? needs([me]) : word(`Needs ${AI_NAME[me]}`)) + picker('agents', 'Agents’ model', chosen(me).name, me)
    + (on(me) && e.levels.length ? picker('effort', 'Effort', levelName(e.cur || e.def)) : '');
  let h = '<div id="models">' + head('Models') + '<div class="group">' + row('Agents', '', r);
  if (on('claude')) {
    const x = helpers();
    h += row('Helpers', x.same ? 'Side jobs an agent hands out' : `Crew members: ${esc(helperName(x.crew))}. Subagents: ${x.sub === 'task' ? 'same as the agent' : esc(helperName(x.sub))}`, picker('helpers', 'Helpers’ model', x.same ? helperName(x.crew) : 'Two models', 'claude'));
  }
  h += row('Voice', '', on('codex') ? `<span class="fixed">${mark('codex')}${esc(S.status.voice || 'GPT-Live')}</span>` : needs(['codex']));
  const w = { openai: 'codex', nanobanana: 'antigravity' }[S.s.imageWith], can = on('codex') || on('antigravity');
  h += row('Pictures', '', (w ? (on(w) ? '' : needs([w])) : can ? '' : needs(['codex', 'antigravity'], 'pictures')) + (w || can ? picker('pictures', 'Pictures', w ? AI_NAME[w] : 'Automatic', w) : ''));
  return h + '</div></div>';
}

/* The list a choice opens: groups of { head (an account), items: { name, detail, on, run } }. find: with a field that
   narrows it down, and own(typed), the items for a name that isn't in it. */
let picking = null;
function openPick(key, groups, find) {
  const up = picking && picking.pop.isConnected && !picking.pop.classList.contains('leaving'), again = up && picking.key === key;
  if (up) picking.pop.close();
  picking = null;
  const at = () => document.querySelector(`[data-pick="${key}"]`);
  if (again || !at()) return;
  const box = document.createElement('div');
  box.innerHTML = (find ? '<label class="find"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="M10.200 10.200L13.500 13.500"/></svg><input placeholder="Find a model" aria-label="Find a model" autocomplete="off" spellcheck="false"></label>' : '') + '<div class="picks" role="listbox"></div>';
  const list = box.querySelector('.picks'), input = box.querySelector('input');
  let runs = [];
  const light = (b) => { for (const x of list.querySelectorAll('.on')) x.classList.remove('on'); if (b) { b.classList.add('on'); b.scrollIntoView({ block: 'nearest' }); } };
  const draw = () => {
    const q = input ? input.value.trim() : '', words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (g, i) => words.every((w) => `${g.head ? AI_NAME[g.head] : ''} ${i.name} ${i.id || ''}`.toLowerCase().includes(w));
    let left = groups.map((g) => ({ head: g.head, items: g.items.filter((i) => fits(g, i)) })).filter((g) => g.items.length);
    if (q && (!left.length || q.includes('-')) && !groups.some((g) => g.items.some((i) => i.id === q || i.name.toLowerCase() === q.toLowerCase()))) left = left.concat(find(q));
    runs = [];
    list.innerHTML = left.map((g) => (g.head ? `<div class="of">${mark(g.head)}${AI_NAME[g.head]}</div>` : '') + g.items.map((i) => `<button type="button" role="option" class="${g.head ? 'in' : ''}" aria-selected="${!!i.on}" data-n="${runs.push(i.run) - 1}"><span class="n">${esc(i.name)}</span>${i.detail ? `<span class="x">${esc(i.detail)}</span>` : ''}${i.on ? TICK : ''}</button>`).join('')).join('');
    light(q ? list.querySelector('button') : list.querySelector('[aria-selected="true"]'));
  };
  const back = () => { const b = at(); if (b) b.focus({ preventScroll: true }); };
  const close = () => { pop.close(); back(); };
  const take = (b) => { const run = runs[b.dataset.n]; close(); run(); };
  list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) take(b); });
  list.addEventListener('mousemove', (e) => { const b = e.target.closest('button'); if (b && !b.classList.contains('on')) { for (const x of list.querySelectorAll('.on')) x.classList.remove('on'); b.classList.add('on'); } });
  box.addEventListener('keydown', (e) => {
    const all = [...list.querySelectorAll('button')], i = all.findIndex((b) => b.classList.contains('on'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); light(all[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + all.length) % all.length]); }
    else if (e.key === 'Enter' && all[i]) { e.preventDefault(); take(all[i]); }
    else if (e.key === 'Escape') back(); // (ui.popover closes it)
  });
  draw();
  const pop = ui.popover(at(), box);
  pop.classList.add('pickpop');
  ui.place(pop, at());
  picking = { key, pop };
  light(list.querySelector('.on'));
  if (input) { input.addEventListener('input', () => { draw(); list.scrollTop = 0; }); input.focus({ preventScroll: true }); } else { list.tabIndex = -1; list.focus({ preventScroll: true }); }
}
async function setAI(pairs) { for (const [key, value] of pairs) S.s = await call('settings-set', { key, value }); renderAgents(); }
function pickModel(id, m) {
  // Gemini: the model in the effort there is now, where it comes in it.
  const f = id === 'antigravity' && listOf(id).find((x) => x.id === m), e = f && effortsOf(id);
  return setAI([['models.' + id, f ? f.efforts[e.cur || e.def] || f.at : m], ['agent', id]]);
}
const PICK = {
  agents() {
    const me = S.s.agent, ready = AIS.filter(on);
    const groups = ready.map((id) => {
      const cur = chosen(id), is = (m) => id === me && cur.id === m, item = (m, name, detail) => ({ id: m, name, detail, on: is(m), run: () => pickModel(id, m) });
      return { head: id, items: [item('', 'Default', defaultName(id) === 'Default' ? '' : defaultName(id)), ...listOf(id).map((m) => item(m.id, m.name)), ...(cur.listed ? [] : [item(cur.id, cur.name)])] };
    });
    // A name that isn't listed: with the account it sounds like, else any of them.
    openPick('agents', groups, (q) => {
      const like = /claude|fable|opus|sonnet|haiku/i.test(q) ? 'claude' : /gemini/i.test(q) ? 'antigravity' : /gpt|codex|^o\d/i.test(q) ? 'codex' : '';
      return (ready.includes(like) ? [like] : ready).map((id) => ({ head: id, items: [{ name: `Use “${q}”`, run: () => pickModel(id, q) }] }));
    });
  },
  effort() {
    const id = S.s.agent, m = S.s.models[id] || '', e = effortsOf(id), f = id === 'antigravity' && m && famOf(m);
    const item = (l, name, detail) => ({ name, detail, on: l === e.cur, run: () => setAI([f ? ['models.' + id, f.efforts[l]] : ['efforts.' + id, l]]) });
    openPick('effort', [{ items: [...(f ? [] : [item('', 'Default', e.def ? levelName(e.def) : '')]), ...e.levels.map((l) => item(l, levelName(l)))] }]);
  },
  helpers() {
    const x = helpers(), had = opts('claude').models, known = ['task', 'sonnet', ...had.map((m) => m.id)];
    const item = (v, detail) => ({ name: helperName(v), detail, on: x.same && x.crew === v, run: () => setAI([['crewModel', v === 'sonnet' ? '' : v], ['subagentModel', v === 'sonnet' ? '' : v]]) });
    openPick('helpers', [{ items: [item('task'), ...had.map((m) => item(m.id, m.id === 'sonnet' ? 'Default' : '')), ...[...new Set([x.crew, x.sub])].filter((v) => !known.includes(v)).map((v) => item(v))] }]);
  },
  pictures() {
    const item = (v, name, id) => ({ name, detail: id && !on(id) ? 'Not connected' : '', on: v === S.s.imageWith, run: () => setAI([['imageWith', v]]) });
    openPick('pictures', [{ items: [item('auto', 'Automatic'), item('openai', 'ChatGPT', 'codex'), item('nanobanana', 'Gemini', 'antigravity')] }]);
  },
};
// A newer Pylon, ready: a row on top with its button, and a blue dot at the gear and at About. The AI agents think
// with, missing, is said at its own row (aiRow) and by the dot at AI; the gear counts it (src/main.js settingsNeeds).
function renderNeeds() {
  const x = acct(S.s.agent), u = S.about && S.about.update;
  let h = '';
  if (u && u.ready && !u.restarting) h += `<div class="row"><span class="ui-dot new"></span><div class="l"><div class="t">Pylon ${esc(u.ready)} is ready</div><div class="d">Your agents carry on after.</div></div><div class="r">${btn('Restart to update', 'update-now', { go: 1 }, 'small')}</div></div>`;
  $('needs').innerHTML = h ? `<div class="group">${h}</div>` : '';
  $('flagAi').hidden = !x.at || x.at === 'connected';
  $('flagAbout').hidden = !(u && u.ready);
}
function renderAgents() {
  if (WELCOME) renderWelcome();
  renderNeeds();
  if (S.coding && acct('claude').at !== 'waiting') S.coding = false;
  // Connected from the Agents row: agents think with it from now on. Not once it ended and another is connected.
  if (S.agentWants && !on(S.agentWants) && !onWay(S.agentWants) && AIS.some(on)) S.agentWants = '';
  if (S.agentWants && on(S.agentWants)) { const id = S.agentWants; S.agentWants = ''; if (id !== S.s.agent) setAI([['agent', id]]); }
  $('ai').innerHTML = head('AI') + (S.status ? `<div class="group">${AIS.map(aiRow).join('')}</div>` + renderModels() : '<div class="group"><div class="empty">Checking…</div></div>');
}

/* ---------- Welcome: a fresh Pylon's first page (src/main.js openWelcome) ----------
   The whole window: connect an AI right here (install and sign in, as in AI above), keep the Mac
   awake, and Start once one is connected. */
const WELCOME = new URLSearchParams(location.search).has('welcome');
if (WELCOME) { document.body.classList.add('welcome'); $('welcome').hidden = false; api.invoke('welcome-icon').then((svg) => { S.icon = svg; renderWelcome(); }).catch(() => {}); }
function renderWelcome() {
  if (!S.s) return;
  const st = S.status, ready = !!st && AIS.some(on);
  $('welcome').innerHTML = `<div class="ob">${S.icon ? `<span class="ic">${S.icon}</span>` : '<span class="ic"></span>'}<h1>Welcome to Pylon</h1><p class="lead">Agents that work on this Mac for you.</p>`
    + head('Connect your AI') + `<div class="group">${st ? AIS.map(aiRow).join('') : '<div class="empty">Checking…</div>'}</div>`
    + head('Email') + `<div class="group">${emailRow()}</div>` + note((S.email && S.email.me ? '' : 'Optional. ') + AGENTS_DO)
    + head('This Mac') + '<div class="group">' + row('Keep it awake while plugged in', '', toggle('keepAwake', S.s.keepAwake)) + usageRow() + '</div>'
    + `<div class="go">${ready ? btn('Start', 'welcome-start', {}, 'primary') : ''}</div></div>`;
}

/* ---------- Email ----------
   Signed in to once (src/email.js): agents sign up for services with it. The same row on the first
   page; while you sign in, it says where that is. */
const GOOGLE = '<svg class="goog" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z"/><path fill="#4285F4" d="M46.980 24.550c0-1.570-.150-3.090-.380-4.550H24v9.020h12.940c-.580 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z"/><path fill="#FBBC05" d="M10.530 28.590c-.480-1.450-.760-2.990-.760-4.590s.270-3.140.760-4.590l-7.980-6.190C.920 16.460 0 20.120 0 24c0 3.880.920 7.540 2.560 10.780l7.970-6.190z"/><path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z"/></svg>';
const AGENTS_DO = 'Agents sign up for services with it, accept their terms, and can read and write your mail. They can open Drive, Photos and other Google sites too.';
function emailRow() {
  const E = S.email, s = E && E.state, b = E ? E.browser : '', does = (label, what, arg, cls) => btn(label, 'email-do', { what, ...(arg ? { arg } : {}) }, 'small' + (cls || ''));
  const line = (t, d, r) => `<div class="row"><span class="gmark">${GOOGLE}</span><div class="l"><div class="t">${esc(t)}</div>${d ? `<div class="d">${esc(d)}</div>` : ''}</div><div class="r">${r}</div></div>`;
  if (!E) return line('Your email', '', '');
  if (s && s.at === 'looking') return line('Your email', '', '<span class="st">Checking…</span>' + does('Stop', 'cancel'));
  if (s && s.at === 'waiting' && E.here) return line('Sign in to Google', 'On the page that opened. This goes on once you’re in.', does('Show it', 'again') + does('Stop', 'cancel'));
  if (s && s.at === 'refused') return line('Google didn’t let you sign in here', s.browser ? `Sign in with ${s.browser} instead. Pylon brings the sign-in over.` : 'Install Chrome to sign in with, then try again.', s.browser ? does(`Sign in with ${s.browser}`, 'chrome') : does('Try again', 'start'));
  if (s && s.at === 'waiting') return line(`Finish signing in in ${b}${E.where || ''}`, E.fresh ? `In the new ${b} window. It closes once you’re in.` : `If macOS asks about ${b}’s sign-ins, choose Always Allow.`, does('Open again', 'again') + does('Stop', 'cancel'));
  if (s && s.at === 'pick') return line('Which email should agents use?', '', does('Another account', 'other')) + s.accounts.map((a) => row(esc(a.address), esc(a.name), does('Use', 'choose', a.address))).join('');
  if (s && s.at === 'failed') return line('Couldn’t sign in to Google', s.message, does('Try again', 'start'));
  // The user's own Google connections in the same sign-in: signing out of the email leaves Google signed in for them.
  const o = E.others || [], names = o.length > 2 ? `${o[0]}, ${o[1]} and ${o.length - 2} more` : o.join(' and ');
  if (!E.me) return line('Your email', names && `Google stays signed in for ${names}.`, does('Sign in with Google', 'start'));
  return line(E.me.name || E.me.address, E.me.name ? `${E.me.address}. Agents fill in sign-up forms with both.` : 'Agents fill in sign-up forms with it.', does(o.length ? 'Stop using it' : 'Sign out', 'signout'));
}
function renderEmail() {
  if (WELCOME) return renderWelcome();
  const me = S.email && S.email.me;
  $('email').innerHTML = head('Email') + `<div class="group">${emailRow()}${me ? row('Confirm sign-ups by email', 'Pylon opens only the service’s message, for its code or link.', toggle('emailConfirm', S.s.emailConfirm))
    + row('Agents can work with your mail', S.s.emailMail ? 'They read, sort and write it. Adds Gmail to Connections.' : 'Only through a Gmail connection you added yourself.', toggle('emailMail', S.s.emailMail)) : ''}</div>`
    + note(me ? 'Agents sign up for the services they need and accept their terms. They ask before anything that costs money. They can open Drive, Photos and other Google sites too.' : AGENTS_DO);
}
async function loadEmail() { S.email = await call('email'); renderEmail(); }

/* ---------- This Mac ---------- */
function renderMac() {
  if (WELCOME) renderWelcome();
  $('mac').innerHTML = head('This Mac') + '<div class="group">'
    + (S.atLogin ? row('Start when you log in', 'In the background, without opening its window.', `<button class="ui-switch ${S.atLogin.on ? 'on' : ''}" role="switch" aria-checked="${S.atLogin.on}" aria-label="Start when you log in" data-login="${!S.atLogin.on}"></button>`) : '')
    + row('Keep it awake while plugged in', '', toggle('keepAwake', S.s.keepAwake)) + '</div>';
}

// As macOS has it: also changed in System Settings, so read again when the user comes back here. (None: not a Mac's Pylon.)
async function loadLogin(on) { S.atLogin = await call('login-item', on === undefined ? {} : { on }); renderMac(); }
addEventListener('focus', () => { if (S.s && !WELCOME) loadLogin().catch(() => {}); });

/* ---------- Tools ---------- */
// Tools agents expect on a Mac. Pylon keeps the list; agents add what they install.
function renderSetup() {
  const L = S.setup && S.setup.filter((t) => t.kind === 'tool');
  let h = head('Tools');
  if (!L) { $('setup').innerHTML = h + '<div class="group"><div class="empty">Checking…</div></div>'; return; }
  const missing = L.filter((t) => !t.ok && !t.onDemand); // on demand: installed when a task needs one
  const busy = L.find((t) => t.state === 'installing' || t.state === 'waiting');
  h += '<div class="group">';
  if (missing.length) h += row(`${missing.length} tool${missing.length === 1 ? '' : 's'} missing`, missing.some((t) => t.id === 'brew') ? 'Homebrew asks for your Mac’s password once. The rest install without it.' : '',
    busy || missing.every((t) => t.asks) ? '' : btn('Install all', 'setup-all', {}, 'small'));
  else h += row(`${L.filter((t) => t.ok).length + AIS.filter((id) => ((S.status || {})[id] || {}).found).length} installed`, 'Agents add the ones they install.', btn(S.toolsAll ? 'Hide' : 'Show all', 'tools-all', {}, 'small quiet') + btn('Check again', 'setup-check', {}, 'small quiet'));
  // The AIs' own tools, which AI installs and Pylon keeps current: their versions, among the rest.
  if (S.toolsAll) for (const id of AIS) { const a = (S.status || {})[id]; if (a && a.found) h += `<div class="row agent" title="${esc(a.path || '')}"><div class="l"><span class="ui-dot ok"></span><div><div class="t">${AGENT[id]}</div><div class="d">${esc([a.version || 'Installed', a.auth.signedIn && a.auth.method].filter(Boolean).join(' · '))}</div></div></div></div>`; }
  if (missing.length || S.toolsAll) for (const t of L) {
    const cls = t.ok ? 'ok' : t.state === 'installing' || t.state === 'waiting' ? 'warn' : 'off';
    const d = t.state === 'installing' ? 'Installing…' : t.state === 'waiting' ? esc(t.message) : t.state === 'failed' ? `<span style="color:var(--bad)">${esc(t.message)}</span>${t.asks ? ` · runs <code>${esc(t.runs)}</code>` : ''}`
      : (t.ok ? esc(t.version || 'Installed') : t.onDemand ? 'Installed when an agent needs it' : t.needs.length ? `Needs ${esc(t.needs.join(', '))} first` : 'Not installed') + (t.asks && !t.ok ? ` · runs <code>${esc(t.runs)}</code>` : t.about ? ' · ' + esc(t.about) : '') + (t.added ? ` · added${t.by ? ' by ' + esc(t.by) : ''}` : '');
    const r = t.ok ? (t.added ? btn('Remove', 'setup-remove', { id: t.id }, 'small quiet') : '') : t.state === 'installing' || t.state === 'waiting' ? '' : btn(t.state === 'failed' ? 'Try again' : 'Install', 'setup-install', { id: t.id, ...(t.added ? { runs: t.runs } : {}) }, 'small') + (t.added ? btn('Remove', 'setup-remove', { id: t.id }, 'small quiet') : '');
    h += `<div class="row agent"><div class="l"><span class="ui-dot ${DOT[cls] || ''}"></span><div><div class="t">${esc(t.name)}</div><div class="d">${d}</div></div></div><div class="r">${r}</div></div>`;
  }
  if (missing.length || S.toolsAll) h += `<div class="row"><div class="l"><input class="ui-field" id="setupAdd" style="width:100%" placeholder="Add a Homebrew package, like ffmpeg" spellcheck="false" autocomplete="off"></div><div class="r">${btn('Add', 'setup-add', {}, 'small')}</div></div>`;
  h += '</div>';
  $('setup').innerHTML = h;
}

/* ---------- Workspaces ---------- */
// Separate places for separate work: each has its own folder and apps; connections are shared.
const NEWPLUS = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9"/></svg>';
function renderWorkspaces() {
  const W = S.ws;
  let h = head('Workspaces', `<button class="ui-button quiet sm" data-act="ws-new">${NEWPLUS}New workspace</button>`);
  if (!W) { $('workspaces').innerHTML = h; return; }
  h += '<div class="group">' + W.list.map((w) => {
    const cur = w.id === W.cur;
    const name = `<input class="ui-field wsname" data-ws-name="${esc(w.id)}" value="${esc(w.name)}" spellcheck="false" aria-label="Name of ${esc(w.name)}">`;
    const what = `${w.conns} connection${w.conns === 1 ? '' : 's'} · ${w.tasks} task${w.tasks === 1 ? '' : 's'}`;
    let r = (cur ? '<span class="st">Current</span>' : btn('Switch', 'ws-switch', { id: w.id }, 'small quiet')) + btn('Show in Finder', 'ws-reveal', { id: w.id }, 'small quiet');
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
  let h = head('Archived');
  const after = note('Nothing in Pylon is deleted. What you archive is kept here as it was.');
  const ws = (W && W.archived) || [];
  if (!ws.length && !A.length) { $('archived').innerHTML = h + '<div class="group">' + row('Nothing archived', '') + '</div>' + after; return; }
  const when = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  if (ws.length) h += '<div class="group">' + ws.map((w) => row(esc(w.name), `Workspace · <span class="mono">${esc(tilde(w.folder))}</span>`, btn('Restore', 'ws-restore', { id: w.id }, 'small quiet'))).join('') + '</div>';
  if (A.length) h += '<div class="group">' + A.map((t) => row(esc(t.name), `${t.project ? `Project · ${esc(t.ws)}` : t.agent ? `Agent · ${esc(t.ws)}` : 'Conversation'} · archived ${esc(when(t.at))}`, t.project ? btn('Restore', 'project-restore', { id: t.id }, 'small quiet') : t.agent ? btn('Restore', 'task-restore', { id: t.id }, 'small quiet') : btn('Open', 'task-read', { id: t.id }, 'small quiet'))).join('') + '</div>';
  $('archived').innerHTML = h + after;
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
  let h = head('Devices');
  if (!D) { $('devices').innerHTML = h; return; }
  const one = (x, kind, sub) => (S.unplug === x.id
    ? row(`Disconnect ${esc(x.name)}?`, kind === 'device' ? `It can’t open this Pylon again until you add it with a new ${x.phone ? 'QR code' : 'code or link'}.` : 'This Mac can’t open its Pylon again until you type a new code or open a new link.', btn('Cancel', 'dev-keep', {}, 'small quiet') + btn('Disconnect', 'dev-off', { id: x.id, kind }, 'small danger'))
    : `<div class="row dev">${x.phone ? PHONE : LAPTOP}<div class="l"><div class="t">${esc(x.name)}</div><div class="d">${sub}</div></div><div class="r">${btn('Disconnect', 'dev-ask', { id: x.id }, 'small quiet')}</div></div>`);
  h += '<div class="group">' + D.devices.map((x) => one(x, 'device', x.now ? 'Using this Pylon now' : lastUsed(x.last))).join('')
    + D.homes.map((x) => one(x, 'home', `Its Pylon opens here. ${lastUsed(x.last)}`)).join('')
    + row(D.on ? `Use ${esc(D.mac)}’s Pylon on your phone` : 'Use on your phone', '', btn('Show QR code', 'dev-phone', {}, 'small'))
    + row(D.on ? `Use ${esc(D.mac)}’s Pylon on another Mac` : 'Use on another Mac', 'Or <a href="#" data-act="dev-type">type a code</a> from one', btn('Show code', 'dev-code', {}, 'small'))
    + '</div>';
  $('devices').innerHTML = h;
}
const loadDevices = async () => { const first = !S.devices; S.devices = await call('devices-state'); renderDevices(); if (first && location.hash === '#devices') $('devices').scrollIntoView(); };
api.on('devices', () => { if (!WELCOME) loadDevices().catch(() => {}); });
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act^="dev-"]');
  if (!b) return;
  e.preventDefault();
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
  $('flagDev').hidden = !!C.onPath;
}
/* ---------- Memos ---------- */
// Memos: one line for them all; each is on its connection's page. "Show all" lists them here.
function renderMemos() {
  const M = S.memos;
  let h = head('Memos');
  if (!M) { $('memos').innerHTML = h; return; }
  if (!M.length) { $('memos').innerHTML = h + '<div class="group">' + row('No memos yet', 'What agents learn about each connection.') + '</div>'; return; }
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

const CHEVR = '<span class="chev"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 3l3 3-3 3"/></svg></span>';
// One section: Open Vault (everything saved, cards among it) and Offer to save. "Sign in with" is
// gone from here (20 Dec 2026): Automatic stays, and Chrome is used when a site refuses Pylon.
function renderVault() {
  const V = S.vault;
  let h = head('Vault');
  if (!V) { $('vaultTop').innerHTML = h + '<div class="group"><div class="empty">Opening…</div></div>'; return; }
  if (!V.available) { $('vaultTop').innerHTML = h + '<div class="group"><div class="empty">The vault can’t open without your Mac’s Keychain.</div></div>'; return; }
  const n = V.items.length;
  $('vaultTop').innerHTML = h + '<div class="group">'
    + `<div class="row open${S.vaultOpen ? ' on' : ''}" data-act="vault-open" role="button" tabindex="0" aria-expanded="${!!S.vaultOpen}"><div class="l"><div class="t">Open Vault</div><div class="d">Passwords, cards, addresses, keys and notes</div></div><div class="r"><span class="st">${n} saved</span>${CHEVR}</div></div>`
    + row('Offer to save what you type', '', toggle('vaultOffer', S.s.vaultOffer))
    + '</div>' + note('Agents never see what’s in it. You say yes each time one is used.');
  $('vaultMore').hidden = !S.vaultOpen;
  if (!S.vaultOpen) return;
  let L = '<div class="group">';
  if (V.never && V.never.length) L += row('Never offer on', `<div class="chips" style="margin-top:6px">${V.never.map((x) => `<span class="pill">${esc(x)}<button class="ui-button ui-icon-button sm" data-act="never-remove" data-host="${esc(x)}" aria-label="Offer on ${esc(x)} again">×</button></span>`).join('')}</div>`);
  L += row('Add', '', `<div class="adds">${ADDABLE.map((k) => btn('+ ' + S.kinds[k].name, 'vault-new', { kind: k }, 'small')).join('')}</div>`);
  if (S.edit && S.edit.kind && !S.edit.id) L += vaultForm(S.edit.kind, null);
  L += '</div>';
  for (const kind of KIND_ORDER) {
    const items = V.items.filter((i) => i.kind === kind);
    if (!items.length) continue;
    L += `${head(KIND_PLURAL[kind], `<span class="st">${items.length}</span>`)}<div class="group">`;
    for (const i of items) {
      const open = !!S.revealed[i.id];
      const acts = (kind === 'passkey' || kind === 'sshkey' ? '' : btn(open ? 'Hide' : 'Show', open ? 'vault-hide' : 'vault-show', { id: i.id }, 'small quiet') + btn('Edit', 'vault-edit', { id: i.id }, 'small quiet')) + btn('Delete', 'confirm', { key: 'vault:' + i.id }, 'small quiet');
      L += `<div class="row vitem">${vchip(i)}<div class="l"><div class="t">${esc(i.title)}</div><div class="d">${esc(i.sub)}${i.used ? ` · ${kind === 'passkey' ? 'used' : 'filled'} ${ago(i.used)}` : ''}</div></div><div class="r">${acts}</div></div>`;
      if (open && !(S.edit && S.edit.id === i.id)) {
        const f = S.revealed[i.id];
        L += `<div class="sub"><dl class="reveal">${S.kinds[kind].fields.filter(([k]) => f[k]).map(([k, label]) => `<dt>${esc(label)}</dt><dd>${esc(f[k])}</dd><span>${btn('Copy', 'vault-copy', { id: i.id, field: k }, 'small quiet')}</span>`).join('')}</dl></div>`;
      }
      if (S.edit && S.edit.id === i.id) L += vaultForm(kind, i);
    }
    L += '</div>';
  }
  $('vaultList').innerHTML = L;
}


/* ---------- Privacy ---------- */
function renderPrivacy() {
  const P = S.privacy;
  const clear = (what, label, warn) => btn(label, 'confirm', { key: 'clear:' + what, label: label === 'Clear' ? 'Clear ' + what.replace('browsing', 'browsing data').replace('seen', 'what agents saw') : label, warn }, 'small');
  $('privacy').innerHTML = head('Privacy')
    + '<div class="group">'
    + usageRow()
    + row('Sign out of every website', '', clear('cookies', 'Sign out', 'You’ll sign in to every website again.'))
    + row('Browsing data', `Site data and cache${P ? ' · ' + kb(P.cache) : ''}`, clear('browsing', 'Clear', 'Sites lose what they saved here.'))
    + row('What agents saw', `Screenshots and the activity log${P ? ' · ' + kb(P.shots.bytes) : ''}`, clear('seen', 'Clear', 'Deletes agents’ screenshots and the log of pyl commands.'))
    + '</div>';
}

// While it checks or downloads, About follows it.
let aboutTimer = null;
function followUpdate() {
  clearTimeout(aboutTimer);
  aboutTimer = setTimeout(async () => { try { S.about = await call('about'); } catch (e) { return; } renderAbout(true); }, 400);
}

function renderAbout(following) { // following: only its own row is drawn again, while the download goes on
  const A = S.about;
  if (!A) return;
  const u = A.update || {};
  const pc = Math.floor((u.progress || 0) * 100);
  const st = u.downloading ? (pc < 100 ? `Downloading ${esc(u.latest)} <span class="ui-progress" role="progressbar" aria-label="Downloading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pc}"><div style="width:${pc}%"></div></span><span class="pc">${pc}%</span>` : 'Installing…') : u.restarting ? 'Restarting…' : u.checking ? 'Checking…' : u.ready ? `${esc(u.ready)} is ready` : `${esc(A.version)}${u.latest && !u.error ? ' · up to date' : ''}`;
  const b = u.checking || u.downloading || u.restarting ? '' : u.ready ? btn('Restart to update', 'update-now', { go: 1 }, 'primary small') : btn('Check for updates', 'update-now', {}, 'small quiet');
  $('about').innerHTML = head('About') + '<div class="group">'
    + `<div class="row"><div class="l"><div class="t" title="Electron ${esc(A.electron)} · Chromium ${esc(A.chrome)}">Pylon</div></div><div class="r"><span class="st">${st}</span>${b}</div></div>`
    + '</div>';
  if (u.checking || u.downloading) { followUpdate(); if (following) return; }
  renderNeeds();
  // For developers: the design system and the data folder.
  $('devmore').innerHTML = head('More') + '<div class="group">'
    + row('Design system', 'Colors, type and corners for every page and app.', btn('Open', 'look-open', {}, 'small quiet'))
    + row('Data folder', `<span class="mono" title="${esc(A.data)}">${esc(tilde(A.data))}</span>`, btn('Show in Finder', 'reveal-data', {}, 'small quiet'))
    + '</div>';
}

function renderAll() {
  if (!S.s) return;
  renderAgents(); renderEmail(); renderMac(); renderDevices(); renderWorkspaces(); renderVault(); renderAppearance(); renderPrivacy(); renderArchived(); renderAbout(); renderCli(); renderSetup(); renderMemos(); renderSharing();
}

/* ---------- Loading ---------- */
async function loadStatus() { S.status = await call('status'); renderAgents(); renderCli(); if (S.setup) renderSetup(); }
async function loadSetup(fresh) { S.setup = await call('setup-list', fresh ? 1 : 0); renderSetup(); renderAgents(); }
async function loadVault() { S.vault = await call('vault-list'); renderVault(); }
async function loadMemos() { S.memos = await call('memos'); renderMemos(); }
async function loadCli() { S.cli = await call('cli-info'); renderCli(); }
if (!WELCOME) loadDevices().catch(() => {});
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
  const log = e.target.closest('[data-login]');
  if (log) { loadLogin(log.dataset.login === 'true').catch(() => {}); return; }
  const set = e.target.closest('[data-set]');
  if (set) {
    const key = set.dataset.set, value = JSON.parse(set.dataset.value);
    try { took(await call('settings-set', { key, value })); } catch (err) { return; }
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
      const go = !!d.go; // (Restart to update, not Check for updates)
      S.about.update = Object.assign({}, S.about.update, go ? { restarting: true } : { checking: true }); renderAbout();
      const r = await call('update-now', { restart: go });
      if (go && r && r.ok) break;
      S.about.update = await call('about').then((a) => a.update);
      renderAbout();
      if (r && !r.ok) toast(r.message || 'Pylon is up to date');
      break;
    }
    case 'usage-see': usageSee(); break;
    case 'usage-set': usageSet().catch(() => {}); break;
    case 'welcome-start': b.disabled = true; try { await call('welcome-start'); } catch (err) { b.disabled = false; } break;
    case 'check': S.status = null; renderAgents(); await loadStatus(); break;
    case 'connect-one': ui.menu(b, (d.job === 'pictures' ? ['codex', 'antigravity'] : AIS).map((id) => ({ label: AI_NAME[id], icon: mark(id), run: () => connect(id, d.job) }))); break;
    case 'connect': connect(d.id, d.job); break;
    case 'pick': PICK[d.pick](); break;
    case 'login-paste': S.coding = true; renderAgents(); $('code-claude').focus(); break;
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
    case 'tools-all': S.toolsAll = !S.toolsAll; renderSetup(); break;
    case 'vault-open': S.vaultOpen = !S.vaultOpen; renderVault(); break;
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
    case 'project-restore': await call('project-restore', d.id); loadArchived(); toast('Restored'); break;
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
    case 'email-do': await call('email-do', { what: d.what, arg: d.arg }); break;
    case 'chrome-site-remove': S.s = await call('settings-set', { key: 'chromeSites', value: S.s.chromeSites.filter((h) => h !== d.host) }); renderVault(); break;
    case 'setup-install': b.disabled = true; { const r = await call('setup-install', d.runs ? { id: d.id, runs: d.runs } : d.id); if (r && !r.ok && r.message) toast(r.message); } break;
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

// Installs what's missing, then signs in (ai-connect). What it does meanwhile comes from the setup list and 'login'.
async function connect(id, job) {
  if (onWay(id)) return;
  if (job === 'agents') S.agentWants = id;
  S.login[id] = { state: 'starting' }; renderAgents();
  try {
    const r = await call('ai-connect', id), now = S.login[id] || {};
    if (!r.ok) S.login[id] = { state: 'failed', message: r.message || (S.status[id].found ? 'Try again.' : 'It didn’t install.') };
    else if (now.state === 'starting') S.login[id] = r.signedIn ? null : { state: 'waiting' };
  } catch (err) { S.login[id] = { state: 'failed', message: String(err.message || err).replace(/^Error invoking remote method 'page': (Error: )?/, '') }; }
  await loadStatus();
}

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
// Older names (Set up's buttons, a connection's page, pyl) land where those rows are now.
const MOVED = { agents: 'ai', accounts: 'ai', images: 'models', pictures: 'models', voice: 'models', crew: 'models', helpers: 'models', devai: 'models', approval: 'ai', setup: 'setup', tools: 'setup', cli: 'cli', memos: 'memos', sharing: 'sharing', cards: 'vault', appearance: 'appearance' };
const IN_DEV = new Set(['cli', 'setup', 'memos', 'sharing', 'devmore', 'dev']);
function goTo(section) {
  if (section === 'usage') { usageSee().catch(() => {}); section = 'privacy'; } // (the note to a Pylon already in use: See what's sent)
  section = MOVED[section] || section;
  if (IN_DEV.has(section)) $('devFold').open = true;
  if (section === 'vault') { S.vaultOpen = true; renderVault(); }
  const el = $(section);
  if (el) { picked = el.closest('main > section') ? el.closest('main > section').id : ''; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); lightNav(); }
}
// The one lit in the list: the last section begun above a fifth of the window (sections grow as
// they load, so it's worked out on each scroll and resize rather than once).
// One picked in the list stays lit until you scroll yourself: the last few can't reach the top.
let picked = '';
function lightNav() {
  let on = picked;
  if (!on) for (const s of document.querySelectorAll('main > section')) if (s.offsetHeight && s.getBoundingClientRect().top <= innerHeight * 0.2) on = s.id;
  if (on === 'needs' || !on) on = 'ai';
  for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('on', a.dataset.s === on);
}
addEventListener('scroll', lightNav, { passive: true });
for (const ev of ['wheel', 'touchmove', 'keydown']) addEventListener(ev, () => { picked = ''; }, { passive: true });
$('nav').addEventListener('click', (e) => { const a = e.target.closest('a[data-s]'); if (a) { e.preventDefault(); goTo(a.dataset.s); history.replaceState(null, '', '#' + a.dataset.s); } });
addEventListener('resize', lightNav);
new ResizeObserver(lightNav).observe(document.querySelector('main'));

/* ---------- What you're typing ---------- */
// These are drawn again when something changes elsewhere (an agent signs in, a key is saved).
renderAgents = ui.keeping('ai', renderAgents);
renderWelcome = ui.keeping('welcome', renderWelcome);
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
// Settings as they are now, drawn once: a switch here comes twice, as its answer and as the word to every page.
let had = '';
function took(v) {
  const now = JSON.stringify(v);
  S.s = v;
  if (now !== had) { had = now; renderAll(); }
}
api.on('settings', (v) => { took(v); api.invoke('prefs').then(prefs); });
api.on('gate', () => {});
api.on('email', () => loadEmail());
api.on('usage', () => loadUsage().catch(() => {}));
api.on('status', (st) => { if (st) { S.status = st; renderAgents(); renderCli(); if (S.setup) renderSetup(); } });
api.on('vault', () => { if (!WELCOME) loadVault(); });
api.on('setup', (l) => { S.setup = l; renderSetup(); renderAgents(); });
api.on('ws', () => { if (!WELCOME) loadWs(); });
api.on('memo', () => { if (!WELCOME) loadMemos(); });
// Pylon's state, told at every change anywhere: only what a section here shows is asked for again. (The first page has
// none of these.)
let connsWere = '';
api.on('pyl', (st) => {
  if (!st || WELCOME) return;
  // A newer Pylon ready (or gone): About, and the row on top.
  if (S.about && (st.update || '') !== ((S.about.update || {}).ready || '')) call('about').then((a) => { S.about = a; renderAbout(); }).catch(() => {});
  if (S.ws && st.ws && st.ws.cur !== S.ws.cur) loadWs();
  // pyl put on the PATH (or taken off) elsewhere, like Set up's Connect: the Command line section and its dot follow.
  if (typeof st.pylOnPath === 'boolean' && S.cli && !!S.cli.onPath !== st.pylOnPath) loadCli();
  // A connection added, removed, named or drawn differently: the memos' rows. What's in a memo is told by itself (memo).
  const conns = JSON.stringify((st.conns || []).map((c) => [c.id, c.name, c.icon, c.color, c.letter]));
  if (conns !== connsWere) { connsWere = conns; loadMemos(); }
});
api.on('focus', (f) => { if (f && f.section) goTo(f.section); });
api.on('login', (m) => {
  if (m.state === 'waiting') S.login[m.id] = { state: 'waiting', url: m.url, note: m.note || '' };
  else if (m.state === 'done' && S.status) S.status[m.id].signingIn = null; // (the next status says so too, a moment later)
  if (m.state === 'done' && m.cancelled && S.agentWants === m.id) S.agentWants = '';
  if (m.state === 'done') S.login[m.id] = m.ok ? { state: 'done-ok' } : m.cancelled ? null : { state: 'failed', message: m.message };
  renderAgents();
  if (m.state === 'done' && m.ok) setTimeout(() => { if (S.login[m.id] && S.login[m.id].state === 'done-ok') { S.login[m.id] = null; renderAgents(); } }, 8000);
});

$('devFold').addEventListener('toggle', () => { $('devNote').hidden = $('devFold').open; });
(async () => {
  const g = await call('settings-get');
  S.search = g.search; S.kinds = g.kinds;
  prefs(await call('prefs'));
  took(g.settings); loadEmail(); loadUsage().catch(() => {});
  if (!WELCOME) loadLogin().catch(() => {});
  // Its window at once, not after the AIs are looked at (seconds); not again on a reload.
  if (location.hash === '#usage') { history.replaceState(null, '', '#privacy'); usageSee().catch(() => {}); }
  if (!WELCOME) { S.about = await call('about'); renderAbout(); loadWs(); loadVault(); loadMemos(); loadCli(); loadPrivacy(); }
  loadSetup(true);
  await loadStatus();
  if (location.hash) goTo(location.hash.slice(1));
})();
