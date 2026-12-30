'use strict';
// The daily usage report, for the user to see (src/usage.js makes it): its row with the switch, in Settings › Privacy and on the
// first page, and the window with the whole of it.
//
// The window is made from the very object that is sent. What a line shows is taken out of a copy of it; anything left at the
// end is shown too, under its own name. So nothing can go out that isn't in the window, also a field that is new.

// The report's words (src/usage-words.js) as people say them; one that isn't here is shown as it is.
const USAGE_SAYS = {
  age: { week: 'In the last week', month: 'In the last month', '3 months': 'In the last 3 months', year: 'In the last year', older: 'More than a year ago' },
  setup: { ai: 'AI', message: 'first message', job: 'first job', connection: 'first connection' },
  area: {
    agents: 'agent', crew: 'crew', signin: 'AI account', install: 'installing a tool', web: 'website', browse: 'public web page', api: 'API', ssh: 'server', scripts: 'script', connections: 'connection', vault: 'vault',
    images: 'picture', sounds: 'sound', phone: 'phone', devices: 'other Mac', sharing: 'sharing', memory: 'agents’ memory', asking: 'question', updates: 'Pylon’s update', window: 'Pylon’s window', pylon: 'Pylon',
  },
  code: {
    signedout: 'the AI isn’t signed in', missing: 'the AI’s program isn’t there', limit: 'AI limit reached', offline: 'no internet, or the AI is down', crash: 'stopped without an answer', model: 'the AI model can’t be used', 'too-long': 'the conversation is too long',
    error: 'an error in Pylon', failed: 'failed', misuse: 'command used wrongly', 'not-ready': 'something had to come first', 'not-found': 'not found', 'not-on-page': 'not on the page',
    'page-crash': 'the page crashed', 'page-stuck': 'the page didn’t load or answer', 'gpu-crash': 'the graphics process crashed', 'helper-crash': 'a process of Pylon’s crashed', refused: 'the site or service said no', cancelled: 'given up', blocked: 'macOS or a sandbox didn’t allow it',
    timeout: 'ran out of time', 'no-address': 'the address has no server', 'no-answer': 'the server didn’t answer', dropped: 'the connection broke off', certificate: 'its certificate isn’t right',
    'no-file': 'no such file', 'no-permission': 'not allowed to read or write the file', 'disk-full': 'the disk is full', busy: 'in use by something else', 'file-exists': 'already there', 'bad-data': 'the data couldn’t be read',
  },
  // An agent's kinds of steps, in Tools and in what came before a fault.
  kind: { helpers: 'subagents', web: 'websites', browse: 'public web pages', api: 'APIs', ssh: 'servers', images: 'pictures', agents: 'other agents', asking: 'asking you', showing: 'showing files', pylon: 'Pylon itself', message: 'a message', answer: 'an answer', shortened: 'compacting' },
};
const usageSay = (list, w) => (list && Object.hasOwn(USAGE_SAYS[list], w) ? USAGE_SAYS[list][w] : list === 'code' && /^http-/.test(w) ? `answered ${w.slice(5)}` : String(w).replace(/-/g, ' '));
const usageUp = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// claude-opus-5-6 → Opus 5.6, gpt-6.1-codex → GPT-6.1 codex
const usageModel = (id) => { const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(id); return m ? `${usageUp(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}` : String(id).replace(/^gpt/i, 'GPT'); };
const usageCount = (n) => (typeof n !== 'number' ? String(n) : n < 1000 ? String(n) : n < 999500 ? `${Math.round(n / 1000)}K` : `${(n / 1e6).toFixed(1)}M`);
function usageTime(ms) {
  if (typeof ms !== 'number') return String(ms);
  if (ms < 9950) return `${(ms / 1000).toFixed(1).replace(/\.0$/, '')} s`;
  return ms < 59500 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`;
}
const usageDay = (d) => { const t = new Date(d + 'T12:00:00'); return isNaN(t) ? String(d) : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };

// What nobody took: [['jobs, late', 3], …]
function usageLeft(o, path = []) {
  if (o === null || typeof o !== 'object') return o === undefined ? [] : [[path.join(', '), o]];
  return Object.entries(o).flatMap(([k, v]) => usageLeft(v, [...path, k]));
}

// The report → its HTML.
function usageHtml(report) {
  const R = structuredClone(report || {});
  const take = (o, k) => { const v = o && o[k]; if (o) delete o[k]; return v; };
  const has = (v) => v !== undefined && v !== null && v !== '';
  const full = (v) => (typeof v === 'number' && v >= 1000 ? ` title="${v.toLocaleString('en-US')}"` : ''); // (shown rounded: the number itself on hover)
  const line = (t, v, n) => (has(v) ? `<div class="ul"><span>${esc(t)}</span><b${full(n)}>${esc(v)}</b></div>` : '');
  const part = (h, cls) => (h ? `<div class="up ${cls || ''}">${h}</div>` : '');
  const counts = (o, names) => names.map(([k, said]) => { const n = take(o, k); return has(n) ? `${n} ${said}` : ''; }).filter(Boolean).join(', ');
  const list = (v) => (Array.isArray(v) ? v : has(v) ? [v] : []);

  const macos = take(R, 'macos'), used = take(R, 'used'), n = take(R, 'n'), age = take(R, 'age'), day = take(R, 'day'), chip = take(R, 'chip');
  const top = line('Pylon', [take(R, 'pylon'), has(macos) ? `macOS ${macos}` : '', chip === 'other' ? 'another chip' : chip].filter(has).join(', '))
    + line('Day', has(day) ? usageDay(day) : '')
    + line('Installed', has(age) ? usageSay('age', age) : '')
    + line('Used', has(used) ? `${used} of the last 7 days` : '')
    + line('Set up', list(take(R, 'setup')).map((x) => usageSay('setup', x)).join(', ') || 'Nothing yet')
    + line('Report number', has(n) ? `${n}, a new one every day` : '')
    + line('Report format', take(R, 'v'));
  const did = line('Jobs', counts(R.jobs, [['done', 'finished'], ['stopped', 'stopped'], ['failed', 'failed']]))
    + line('Sign-ins', counts(R.signins, [['ok', 'worked'], ['failed', 'failed'], ['left', 'given up']]));

  const wrong = list(take(R, 'wrong')).map((w) => {
    if (!w || typeof w !== 'object') return line('', w);
    const area = take(w, 'area'), step = take(w, 'step'), code = take(w, 'code'), type = take(w, 'type'), at = take(w, 'at');
    const model = take(w, 'model'), ms = take(w, 'ms'), after = list(take(w, 'after'));
    const err = [type, at].filter(has).join(', '), said = has(code) ? usageUp(usageSay('code', code)) : '';
    const small = [err ? said : '', has(model) ? usageModel(model) : '', has(ms) ? usageTime(ms) : '', after.length ? `after ${after.map((x) => usageSay('kind', x)).join(', ')}` : '',
      ...usageLeft(w).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(' · ');
    return `<div class="uw"><span>${esc([has(area) ? usageUp(usageSay('area', area)) : '', has(step) ? usageSay('', step) : ''].filter(Boolean).join(', '))}</span>`
      + `<div>${err ? `<code>${esc(err)}</code>` : esc(said)}${small ? `<small>${esc(small)}</small>` : ''}</div></div>`;
  }).join('');
  const more = take(R, 'more');
  const tool = take(R, 'tools'), token = take(R, 'tokens'); // (what's left of each is put back below)
  const table = (title, heads, rows) => (rows ? `<table class="ut"><thead><tr><th scope="col">${title}</th>${heads.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>` : '');
  const rows = (o, name, cols) => Object.entries(o && typeof o === 'object' ? o : {}).map(([k, x]) => {
    const cells = cols.map(([c, say]) => { const v = take(x, c); return `<td${full(v)}>${has(v) ? esc(say(v)) : ''}</td>`; }).join('');
    return `<tr><td>${esc(name(k))}</td>${cells}</tr>`;
  }).join('');
  const tools = table('Tools', ['Used', 'Failed', 'Usual time'], rows(tool, (k) => usageUp(usageSay('kind', k)), [['n', String], ['failed', String], ['ms', usageTime]]));
  const tokens = table('Tokens', ['Read new', 'Read again', 'Written'], rows(token, usageModel, [['new', usageCount], ['again', usageCount], ['out', usageCount]]));
  const perJob = take(R, 'perJob'), starting = take(R, 'starting'), times = take(R.compacting, 'n'), compact = take(R.compacting, 'tokens');
  // (All three are the middle one of the day's, as the usual time is.)
  const sums = line('A job, usually', has(perJob) ? usageCount(perJob) : '', perJob) + line('Starting a conversation, usually', has(starting) ? usageCount(starting) : '', starting)
    + line(`Compacting${has(times) ? `, ${times} ${times === 1 ? 'time' : 'times'}` : ''}`, has(compact) ? `usually at ${usageCount(compact)}` : '', compact);
  const rest = usageLeft({ ...R, tools: tool, tokens: token }).map(([k, v]) => line(usageUp(k), String(v))).join('');
  return part(top) + part(did) + part(wrong ? `<h3>What went wrong</h3>${wrong}${more ? `<p class="um">And ${esc(more)} more</p>` : ''}` : line('What went wrong', more ? `${more} more` : 'Nothing'))
    + part(tools || line('Tools', 'None used')) + part((tokens || line('Tokens', 'None')) + (sums ? `<div class="us">${sums}</div>` : '')) + part(rest && `<h3>Also</h3>${rest}`);
}

/* ---------- The row and the window ---------- */
let usageIs = null; // { on }
async function loadUsage() { usageIs = await call('usage-get'); renderPrivacy(); if (WELCOME) renderWelcome(); }
const usageRow = () => (usageIs ? row('Daily usage report', 'Counts of what works and what fails. Never what you write.', btn('See what’s sent', 'usage-see', {}, 'small quiet')
  + `<button class="ui-switch ${usageIs.on ? 'on' : ''}" role="switch" aria-checked="${!!usageIs.on}" aria-label="Daily usage report" data-act="usage-set"></button>`, 'usagerow') : '');
async function usageSet() {
  usageIs = await call('usage-set', { on: !(usageIs && usageIs.on) });
  renderPrivacy(); if (WELCOME) renderWelcome();
}
async function usageSee() {
  if (document.querySelector('.ui-dialog .usage')) return;
  const u = await call('usage-get', { report: true });
  const body = document.createElement('div');
  body.className = 'usage'; body.tabIndex = 0; // (the arrow keys scroll it)
  // (off at any time today: today never goes, also when it's on again)
  body.innerHTML = (!u.on ? '<p>Nothing is sent.</p>' : `<p>${u.goes ? 'This is all of it.' : 'Today isn’t sent. It starts again tomorrow.'} It doesn’t say who you are.<br>Kept on Pylon’s own server in the US: failures 90 days, counts 13 months.</p>`) + usageHtml(u.report);
  if (document.querySelector('.ui-dialog .usage')) return; // (asked for twice at once)
  await ui.dialog({ title: u.on && u.goes ? 'Today’s usage report' : 'Today’s usage', body, wide: true, actions: [{ label: 'Done' }] });
}
