'use strict';
// A task. With ?conn= (or nothing) it's a new one: the connections to use in the middle, checked,
// and the box to say what to do at the bottom. With ?id= it's one that's running or done: the
// conversation, as in Claude Code, with an approval above the reply box when it asks, and
// the page it works in beside it.
const T = {
  off: null, waits: [], // its Mac can't be reached (offTask); what was written here meanwhile
  had: 0, ahead: null, want: null, wants: [], old: '', older: false, // the steps it has: from this one on; from where they're asked for, and who waits (stepsFrom)
  runOpen: new Set(), // the suggested commands opened (sayHtml)
  from: null, // the step its page begins with (stepsHtml); null: to be chosen
  member: null, // the crew member whose view is open (its name), or null for the task
  id: params.get('id'), task: null, ready: null,
  going: [], // messages on their way: { id, text, files, at }
  card: null, cardKey: '', qs: new Map(), vals: new Map(), sent: new Set(), // the card that's open; by card: what's ticked, what's typed in its fields, those answered
  recent: [], start: null, expanded: new Set(), groups: new Set(), cmds: new Set(), shots: {}, opt: 0, saidNo: false,
  pane: { open: null, pick: '', sent: '', earlier: false, find: '', mine: '', hands: null }, built: '', expand: false, fopen: true, fneeds: false,
  msgs: new Set(), allCards: new Set(), cards: {}, // messages from agents: the open ones, those with all their cards out, and the cards' pictures
  doing: { open: false, on: new Set(), cmds: new Set(), got: {} }, // what runs now, opened (doingRow)
  openChanges: new Set(), att: [], attWait: 0, thumbs: {}, // files for the message being written, and their thumbnails
};
// The floating conversation over an expanded panel (?float=1): a view of its own that main lays
// over the page; it draws the pill or the card, and the same dock as here.
const FLOAT = params.get('float') === '1';
const ICONS = {
  shield: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.9l5 1.8v4c0 3.1-2.1 5.3-5 6.4-2.9-1.1-5-3.3-5-6.4v-4z"/></svg>',
  bolt: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M9 1.8L3.5 9h4l-1 5.2L12.5 7h-4z"/></svg>',
  clock: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.4"/></svg>',
  loop: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.8 6.5A5 5 0 0 0 3.6 5.2M3.2 9.5a5 5 0 0 0 9.2 1.3"/><path d="M3.4 2.6v2.8h2.8M12.6 13.4v-2.8H9.8"/></svg>',
  mem: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M6.2 8h4M6.2 10.6h4"/></svg>',
  folder: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 4.2h4.4l1.4 1.6h6.6v7.4H1.8z"/></svg>',
  dots: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12" cy="8" r="1.1"/></svg>',
  file: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/></svg>',
  plus: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 2.5v11M2.5 8h11"/></svg>',
  go: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg>',
  up: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5"/></svg>',
  check: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>',
  chev: '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>',
  computer: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3" width="11" height="8" rx="1.5"/><path d="M1.5 13.5h13"/></svg>',
  x: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  clip: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 7.5l-5.3 5.3a3.3 3.3 0 0 1-4.7-4.7l5.6-5.6a2.2 2.2 0 0 1 3.1 3.1l-5.5 5.5a1.1 1.1 0 0 1-1.6-1.6L9.7 4.4"/></svg>',
  at: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="2.6"/><path d="M10.6 8v1a1.9 1.9 0 0 0 3.8 0V8A6.4 6.4 0 1 0 12 13"/></svg>',
  back: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>',
  reload: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3"/></svg>',
  expand: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9"/></svg>',
  shrink: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 6.5h-4v-4M9.5 6.5l4.5-4.5M2.5 9.5h4v4M6.5 9.5L2 14"/></svg>',
  min: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9"/></svg>',
  out: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M11.5 9.5V13H3V4.5h3.5"/></svg>',
  split: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2"/><path d="M9.5 3v10"/></svg>',
  bubble: '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3h11v8H7l-3 2.5V11H2.5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  files: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.5c0-.8.7-1.5 1.5-1.5h3l1.5 1.5h4.5c.8 0 1.5.7 1.5 1.5v6c0 .8-.7 1.5-1.5 1.5h-9c-.8 0-1.5-.7-1.5-1.5z"/></svg>',
};
// Only touch what changed, so scrolling, focus and images stay put.
function put(el, html) { if (el && el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; } }
// An empty box is one line (its own CSS height), whatever height it had or however long its gray text.
function grow(el) { el.style.height = 'auto'; if (!el.value) { el.style.height = ''; return; } el.style.height = Math.min(el.scrollHeight, 168) + 'px'; }
// How long it took: seconds under a minute, then minutes, then hours and minutes.
const took = (ms) => { const s = Math.round(ms / 1000), m = Math.round(s / 60); return s < 60 ? `${s} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
// A connection's icon at 14 to 20px: the app's small drawing when it has one.
const small = (c) => (c && c.iconSmall ? Object.assign({}, c, { icon: c.iconSmall }) : c);
const MARK = (st) => (st === 'running' ? '<span class="ui-caret"></span>' : st === 'needs' ? '<span class="ui-dot agent"></span>' : `<span class="ui-dot${st === 'failed' ? ' bad' : ''}"></span>`);

/* ---------- A workspace with no agent yet ---------- */
function buildStart() {
  document.body.className = 'taskpage';
  $('main').innerHTML = '<div class="nt"><div class="thead"><span class="dragfill"></span></div><div class="mid"><div class="pick start"><h1 id="pickHead"></h1><div id="pick"></div></div></div></div>';
  renderPick();
}
// The box to write in: the keyboard goes there when the page shows, and after a menu or button by it.
function toBox() { const b = attBox(); if (b && !b.disabled) b.focus(); }
// A page shown with the keyboard on nothing: the box gets it, unless a question is up (its answers
// take 1, 2, 3 and Return).
function keysToBox() { if (!FLOAT && (!document.activeElement || document.activeElement === document.body) && !(T.card && T.card.task === T.id && (T.q || T.opts))) toBox(); }
window.addEventListener('focus', keysToBox);
// Under the box: the model and effort this task uses. Settings › AI has the defaults; a change
// here is for this task only.
const EFFORT_NAME = { auto: 'Auto', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Higher', max: 'Max' };
const EFFORT_NOTE = { max: 'Slowest, most thorough' };
// The default: what Settings › AI sets, or else the agent's own.
function howDefault(agent) {
  const R = T.ready || {}, o = (R.options || {})[agent] || {};
  const m = (R.models || {})[agent] || '', e = (R.efforts || {})[agent] || '';
  const named = (id) => ((o.models || []).find((x) => x.id === id) || {}).name || id;
  return { model: m ? named(m) : o.modelName || 'Default', effort: e ? EFFORT_NAME[e] || e : EFFORT_NAME[o.effortName] || 'Default',
    modelNote: m ? '' : o.modelNote || '', effortNote: e ? '' : o.effortName === 'auto' ? (agent === 'claude' ? 'Claude picks per step' : 'The agent picks') : '' };
}
// By the AI's name people know (Settings › AI says the same); the tool's own name is for developers.
const AGENTS = [['claude', 'Claude'], ['codex', 'ChatGPT'], ['antigravity', 'Gemini']];
const AGENT_NAME = Object.fromEntries(AGENTS);
function howPicker(agent, model, effort) {
  if (!T.ready || !T.ready.options) return ''; // until the agents are found (seconds, when Pylon opens)
  const o = ((T.ready || {}).options || {})[agent] || { models: [], efforts: [] };
  const d = howDefault(agent);
  const mName = model ? ((o.models.find((x) => x.id === model) || {}).name || model) : d.model;
  const m = o.models.find((x) => x.id === (model || ((T.ready || {}).models || {})[agent] || o.model));
  const levels = agent === 'antigravity' ? [] : (m && m.efforts.length ? m.efforts : o.efforts || []);
  // The model, then its effort, each with its own menu. Auto is the agent picking it per step, said
  // as "Auto effort" so it isn't read as the approval mode.
  const eff = levels.length ? (effort ? EFFORT_NAME[effort] || effort : d.effort) : '';
  const item = (kind, v, n, note, on, ag) => `<button role="menuitemradio" aria-checked="${on}" data-how="${kind}" data-v="${esc(v)}"${ag ? ` data-agent="${esc(ag)}"` : ''}><span class="mt"><span>${esc(n)}</span>${note ? `<span class="md">${esc(note)}</span>` : ''}</span>${on ? ICONS.check : '<i class="nochk"></i>'}</button>`;
  const hd = (t) => `<div class="mhd">${t}</div>`;
  // Every coding agent that's ready, each with its models: picking another's switches the agent
  // (a task carries on with it, handed the conversation so far).
  const R = T.ready || {};
  const ready = AGENTS.filter(([k]) => k === agent || R[k]);
  const listOf = (k) => {
    const ok = (R.options || {})[k] || { models: [] }, dd = howDefault(k), mine = k === agent;
    return (ready.length > 1 ? hd(AGENT_NAME[k]) : hd('Model'))
      + item('model', '', dd.model, ['Your default', dd.modelNote].filter(Boolean).join(' · '), mine && !model, k)
      + ok.models.filter((x) => x.name !== dd.model).map((x) => item('model', x.id, x.name, x.note || '', mine && x.id === model, k)).join('');
  };
  const foot = '<div class="mfoot">Just this conversation. Defaults are in Settings › AI.</div></div>';
  const menu = T.howOpen !== 'model' ? '' : `<div class="modemenu howmenu boxmenu" role="menu" aria-label="Agent and model">${ready.map(([k]) => listOf(k)).join('')}${foot}`;
  const effMenu = T.howOpen !== 'effort' || !levels.length ? '' : `<div class="modemenu howmenu boxmenu" role="menu" aria-label="Effort">`
    + (item('effort', '', d.effort, ['Your default', d.effortNote].filter(Boolean).join(' · '), !effort)
      + levels.filter((l) => EFFORT_NAME[l] !== d.effort).map((l) => item('effort', l, EFFORT_NAME[l] || l, EFFORT_NOTE[l] || '', l === effort)).join(''))
    + foot;
  return `<span class="howone"><button class="it modebtn" data-act="how" aria-haspopup="menu" aria-expanded="${T.howOpen === 'model'}" title="Agent and model"><span class="agn">${esc(AGENT_NAME[agent] || agent)}</span>${esc(mName)}${ICONS.chev}</button>${menu}</span>`
    + (eff ? `<span class="howone"><button class="it modebtn" data-act="effort" aria-haspopup="menu" aria-expanded="${T.howOpen === 'effort'}" title="Effort">${esc(eff)} effort${ICONS.chev}</button>${effMenu}</span>` : '');
}
function setHow(kind, v, ag) {
  T.howOpen = false;
  setTimeout(toBox, 0);
  if (!T.task) return;
  // Another agent's model: the task moves to that agent.
  if (kind === 'model' && ag && ag !== (T.task.agent || 'claude')) {
    T.task.agent = ag; T.task.model = v; T.task.effort = ''; call('task-how', { id: T.task.id, agent: ag, model: v, effort: '' }); renderTask();
    return;
  }
  T.task[kind] = v;
  call('task-how', { id: T.task.id, model: T.task.model || '', effort: T.task.effort || '' });
  renderTask();
}
function toggleHow(which) {
  T.howOpen = which && T.howOpen !== which ? which : '';
  if (T.task) renderTask();
  fitMenu();
  const on = T.howOpen && document.querySelector('.howmenu [aria-checked="true"]');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
// An open menu sits above the box, never over what's being written, and in a narrow column moves
// right until all of it shows.
function fitMenu() {
  const m = document.querySelector('.modemenu'), box = document.querySelector('.bar2');
  if (!m || !box) return;
  const by = m.offsetParent.getBoundingClientRect(), top = box.getBoundingClientRect().top;
  m.style.bottom = `${Math.round(by.bottom - top + 8)}px`;
  if (m.classList.contains('howmenu')) m.style.maxHeight = `${Math.round(Math.min(480, top - 16))}px`;
  m.style.right = `${Math.min(-6, Math.round(by.right - 8 - m.offsetWidth))}px`;
}
const ran = (from) => (from ? lasting(Date.now() - from) : ''); // (from: when it began)
// What the row of the work going on says: the step running, else what the agent is doing between steps.
function nowText(t) {
  if (t.compacting) return { ...nowOf(t), clock: ran };
  const run = [...t.steps].reverse().find((s) => s.kind === 'cmd' && !s.sub && s.state === 'run');
  const several = run && t.steps.filter((s) => s.kind === 'cmd' && !s.sub && s.state === 'run').length > 1;
  if (run && !several && !/^pyl\s+crew\b/.test(pylPart(run.cmd))) {
    const ids = (t.stepUses || {})[t.steps.indexOf(run)] || [], u = (t.used || {})[ids[ids.length - 1]];
    const said = ing(describe(run.cmd, run.out, run.desc).text);
    return { text: u && !u.app && !said.toLowerCase().includes(u.name.toLowerCase()) ? `${said} · ${u.name}` : said, since: run.at || 0, clock: ran, mark: u ? useChips(t, [t.steps.indexOf(run)]).replace(/^.*(<span class="ause")/, '$1') : '' };
  }
  // A crew member at work: its face, and what it's doing.
  if (run && t.live) {
    const m = ((t.crew && t.crew.members) || []).find((x) => x.now);
    return { text: t.live.label, since: t.live.since || 0, clock: ran, mark: m ? `<span class="ause" data-member="${esc(m.name)}" title="Open ${esc(m.name)}">${crewFace(m.name, 'busy')}</span>` : '' };
  }
  const n = nowOf(t) || { text: 'Thinking', since: 0 }, kb = t.live && !n.over && n.text === String(t.live.label).replace(/…$/, '') ? t.live.kb : '';
  return { text: n.text, over: n.over, since: n.since, clock: (from) => [kb, ran(from)].filter(Boolean).join(' · ') };
}
/* ---------- Files attached to a message ---------- */
// Dropped, pasted or picked: main keeps a copy and the agent gets its path. Images show small.
const fsize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const IS_IMG = /\.(png|jpe?g|gif|webp|heic|bmp|tiff?)$/i;
const attBox = () => $('replyText');
function attHtml() {
  if (!T.att.length && !T.attWait) return '';
  const x = (i, f) => `<button type="button" class="attx" data-unatt="${i}" aria-label="Remove ${esc(f.name)}">${ICONS.x}</button>`;
  return T.att.map((f, i) => (f.thumb
    ? `<span class="att img" title="${esc(f.name)}" data-attview="${esc(f.path)}" data-thumb="${esc(f.thumb)}" role="button" tabindex="0" aria-label="Show ${esc(f.name)} large"><img src="${esc(f.thumb)}" alt="${esc(f.name)}">${x(i, f)}</span>`
    : `<span class="att file" title="${esc(f.name)}"><span class="afi">${ICONS.file}</span><span class="an"><span class="nm">${esc(f.name)}</span><span class="as">${fsize(f.size)}</span></span>${x(i, f)}</span>`)).join('')
    + '<span class="att wait"><span class="ui-spinner sm"></span></span>'.repeat(T.attWait);
}
function drawAtt() {
  if (T.task) renderTask();
}
async function addFiles(list) {
  for (const f of Array.from(list || [])) {
    if (T.att.length + T.attWait >= 20) { toast('Up to 20 files a message.'); break; }
    const where = api.pathOf ? api.pathOf(f) : '';
    if (!where && f.size > 50 * 1024 * 1024) { toast(`${f.name} is over 50 MB.`); continue; }
    T.attWait++;
    drawAtt();
    try {
      T.att.push(await call('attach-add', where ? { path: where } : { name: f.name || 'Pasted', type: f.type, data: new Uint8Array(await f.arrayBuffer()) }));
    } catch (e) { /* call() said why */ } finally { T.attWait--; drawAtt(); }
  }
  const b = attBox();
  if (b) b.focus();
}
async function pickFiles() {
  const got = await call('attach-pick').catch(() => []);
  for (const r of got || []) { if (r.error) toast(r.error); else if (T.att.length < 20) T.att.push(r); }
  drawAtt();
  const b = attBox();
  if (b) b.focus();
}
function closePic() { const v = document.querySelector('.picview'); if (v) { v.remove(); sendPane(); return true; } return false; }
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && closePic()) { e.preventDefault(); e.stopPropagation(); }
  else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.att.img[data-attview], [data-step]')) { e.preventDefault(); e.target.click(); }
}, true);
// Pictures come in one by one: the page is drawn again once for those that came together.
function drawSoon() { clearTimeout(T.drawT); T.drawT = setTimeout(renderTask, 60); }
const kbOf = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');
// What an agent shows (pyl show), under its answer: pictures as pictures (click: large), other files as links
// (click: open). Right-click either: Show in Finder, and Pin for an agent's.
const baseOf = (n) => String(n).split('/').pop();
// Its sounds: played here (sounds.js), until the user goes to another page or talks to Pylon.
const soundAt = {}; // where each can be asked for: played before its shape is known, too
const soundUrl = (k) => { const x = T.cards[k] && (T.cards[k].sound || T.cards[k]); return x && x.url ? x.url : soundAt[k] ? call(...soundAt[k]) : ''; };
const heard = soundPlayer({ look: true, load: (k) => soundUrl(k) });
api.on('quiet', () => heard.stop());
document.addEventListener('keydown', (e) => { if (heard.keys(e)) e.stopPropagation(); }, true);
function outFiles(files, kb) {
  const pics = files.filter((f) => IS_IMG.test(f.name) && !f.away);
  const heard = files.filter((f) => IS_SOUND.test(f.name) && !f.away);
  const rest = files.filter((f) => f.away || (!IS_IMG.test(f.name) && !IS_SOUND.test(f.name)));
  const sound = (f) => {
    const k = `out:${T.id}/${f.name}:${f.size}:${f.at}`;
    soundAt[k] = ['task-file', { id: T.id, name: f.name, act: 'hear' }];
    return soundRow(k, f.name, cardGet(k, 'task-file', { id: T.id, name: f.name, act: 'sound' }), { attrs: `data-file="${esc(f.name)}"`, open: `data-file="${esc(f.name)}" data-fact="open"`, full: twins(heard.map((x) => x.name), f.name) });
  };
  const pic = (f) => {
    const k = `out:${T.id}/${f.name}:${f.size}:${f.at}`;
    const src = T.thumbs[k];
    if (src === undefined) WANTS.set(k, () => { T.thumbs[k] = ''; call('task-file', { id: T.id, name: f.name, act: 'thumb' }).then((x) => { T.thumbs[k] = x || null; drawSoon(); }).catch(() => { T.thumbs[k] = null; }); });
    return `<button class="oimg"${want(k)} data-outpic="${esc(f.name)}" data-thumbkey="${esc(k)}" data-file="${esc(f.name)}" title="${esc(f.name)}" aria-label="Show ${esc(baseOf(f.name))} large"><span class="pic">${src ? `<img src="${esc(src)}" alt="${esc(f.name)}">` : ''}</span><span class="cap">${esc(baseOf(f.name))}</span></button>`;
  };
  return `<div class="outfiles">${pics.length ? `<div class="outimgs">${pics.map(pic).join('')}</div>` : ''}${soundBox(heard.map(sound))}`
    + attRow(rest.map((f) => ({ name: baseOf(f.name), note: kb(f.size), tip: `Open ${f.name}`, attrs: `data-file="${esc(f.name)}" data-fact="open"` })))
    + '</div>';
}
/* A message between agents (family.js, msgBox). Short: shown whole. Long: folded to two lines and one row of what's
   attached; open: all of it, with its arrow at the top while you read. key: which one it is, for what's open.
   m: { text, at, files, things }; who: { id, name }; o: { to: what this agent sent, queued: the queue's id,
   near: one of several, one after another } */
const clockAt = (at) => { if (!at) return ''; const d = new Date(at), now = new Date(), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === now.toDateString() ? t : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${t}`; };
// What one card's picture is, asked for once: undefined while it comes.
function cardGet(k, cmd, arg) {
  if (!(k in T.cards)) { T.cards[k] = undefined; call(cmd, arg).then((x) => { T.cards[k] = x || null; drawSoon(); }).catch(() => { T.cards[k] = null; }); }
  return T.cards[k];
}
// A picture is asked for once it's on the screen or near it: a long conversation has hundreds. What
// shows it carries data-want, its name here; lookWants asks for those, after a drawing and a scroll.
const WANTS = new Map(); // name → how to ask for it
const want = (k) => (WANTS.has(k) ? ` data-want="${esc(k)}"` : '');
function lookWants() {
  if (T.wantT) return;
  T.wantT = setTimeout(() => {
    T.wantT = 0;
    if (!WANTS.size) return;
    const far = window.innerHeight + 600;
    for (const x of document.querySelectorAll('[data-want]')) {
      const go = WANTS.get(x.dataset.want), r = go && x.getClientRects()[0];
      if (r && r.bottom > -600 && r.top < far) { WANTS.delete(x.dataset.want); go(); }
    }
  }, 50);
}
document.addEventListener('scroll', lookWants, { capture: true, passive: true });
window.addEventListener('resize', lookWants);
// What a message carried: the things it's about, then its files. As family.js draws them (attOne), with want: its picture's name here.
function cardsOf(m) {
  const t = T.task || {};
  const things = (m.things || []).map((x) => {
    const key = `${x.kind}|${x.ws}|${x.item}`, now = (t.thingNow || {})[`${key}|${x.at}`] || { title: x.title, state: '', away: '' };
    const isPic = !!x.pic && (x.kind === 'pic' || IS_IMG.test(x.name || x.item || '')), pk = isPic ? 'pic:' + x.pic : '', src = pk ? T.cards[pk] : '';
    if (pk && !(pk in T.cards)) WANTS.set(pk, () => cardGet(pk, 'thing-pic', t.there ? { there: T.id, id: x.pic } : x.pic));
    const icon = now.icon || (t.thingIcons || {})[x.kind], gone = now.state === 'gone', arch = now.state === 'arch';
    return { name: now.title, note: gone ? 'can’t be found' : arch ? 'archived' : [now.long, now.work && 'in progress', now.away].filter(Boolean).join(' · '), tip: now.state === 'changed' ? `${now.title}, changed since` : now.title, icon: icon ? chipOf(small(icon), 18) : '',
      pic: isPic && !gone && src !== null, img: src ? `<img src="${esc(src)}" alt="">` : '', off: gone, dim: arch, attrs: `data-thing="${esc(key)}"${isPic && !gone && !arch && src !== null ? ` data-picture="${esc(x.pic)}"` : ''} data-name="${esc(now.title)}"${arch ? ' data-arch' : ''}${want(pk)}`,
      act: m.pin && !gone ? { label: now.pinned ? 'Pinned' : 'Pin', attrs: `data-pin="${esc(key)}" aria-pressed="${!!now.pinned}"` } : null };
  });
  const files = (m.files || []).map((p) => {
    const name = p.split('/').pop(), img = IS_IMG.test(p), k = 'file:' + p, c = T.cards[k], gone = c === null;
    if (!(k in T.cards)) WANTS.set(k, () => cardGet(k, 'attach-card', p));
    if (c && c.pic) T.thumbs[p] = T.thumbs[p] || c.pic;
    return { name, note: gone ? 'can’t be found' : '', tip: [name, c && c.sub].filter(Boolean).join(' · '), icon: img ? FAM_ICON.pic : '', pic: img && !gone, img: c && c.pic ? `<img src="${esc(c.pic)}" alt="">` : '', off: gone, attrs: `${img ? 'data-attview' : 'data-attopen'}="${esc(p)}"${want(k)}` };
  });
  return things.concat(files);
}
// more: in one row, with what "+2" does; else all of them (open: the pictures large).
function thingsHtml(m, more, open) {
  // Its sounds as rows of their own, over the rest; one that's gone is a file that says so.
  const file = (p) => IS_SOUND.test(p) && T.cards['file:' + p] !== null;
  const own = (m.files || []).filter(file), ask = own.filter((p) => !(('file:' + p) in T.cards)), sk = 'sounds:' + own.join('|');
  if (ask.length) WANTS.set(sk, () => ask.forEach((p) => cardGet('file:' + p, 'attach-card', p)));
  for (const p of own) soundAt[`file:${p}`] = ['attach-hear', p];
  const heard = soundBox(own.map((p) => soundRow(`file:${p}`, p, (T.cards['file:' + p] || {}).sound, { open: `data-attopen="${esc(p)}"`, full: twins(own, p) }))).replace(/^<\w+/, (x) => x + want(sk));
  return heard + attRow(cardsOf(Object.assign({}, m, { files: (m.files || []).filter((p) => !file(p)) })), { more, big: open });
}
// What it made: one row, and all of them once "+2" was clicked.
const madeHtml = (s, key) => thingsHtml(s, T.allCards.has(key) ? '' : `data-allcards="${esc(key)}"`);
// Who a message is from: an agent's letter, or a hook's mark (a bolt, a clock, Keep going's loop) and name.
const whoMark = (who) => (who && who.hook ? `<span class="fm-mark" aria-hidden="true">${ICONS[who.kind === 'loop' ? 'loop' : who.kind === 'time' ? 'clock' : 'bolt']}</span>` : famMark(who && who.name));
const hookWho = (who) => (who.kind === 'loop' ? 'Keep going' : who.name);
function msgHtml(m, who, key, o) {
  o = o || {};
  const long = o.to || isLong(m.text, o.near ? 2 : 4), open = T.msgs.has(key), g = gist(m.text), at = `data-msg="${esc(key)}"`;
  const name = who.hook ? `<button class="fm-name" data-hookshow="${esc(who.hook)}" title="This agent’s hooks">${esc(hookWho(who))}</button>` : `<button class="fm-name" data-open="${esc(who.id)}" title="Open that conversation">${o.to ? '<i>To</i> ' : ''}${esc(who.name)}</button>`;
  const foot = !o.queued ? '' : `<div class="fm-foot"><span>${T.task && T.task.ai ? `Waits for ${esc(T.task.ai.name)}.` : o.later ? `Not read yet. ${esc((T.task || {}).name || 'It')} reads it with its next work.` : `Queued. ${esc((T.task || {}).name || 'It')} reads it when this step is done.`}</span><button class="ui-button quiet sm" data-sendnow="${esc(o.queued)}">Send now</button></div>`;
  return msgBox({ attrs: `data-mkey="${esc(key)}"`, mark: whoMark(who), name, job: jobName(m.job && T.task && T.task.there ? { name: m.job.name } : m.job), time: clockAt(m.at) + (who.round ? ` · round ${who.round}` : ''), fold: at, long, open,
    html: open || !long ? md(loose(m.text)) : '', first: g.first, rest: g.rest, atts: thingsHtml(m, open ? '' : at, open), foot });
}
// What this agent sent: a line; open, as the one who got it sees it.
function sentHtml(s, key) {
  if (T.msgs.has(key)) return msgHtml(s, s.to, key, { to: true });
  const first = gist(s.text).first || (s.files || []).map((p) => p.split('/').pop()).join(', ');
  return `<button class="fm-row" data-msg="${esc(key)}" data-mkey="${esc(key)}" aria-expanded="false">${FAM_ICON.go}<b>Sent to ${esc(s.to.name)}</b><span class="fm-x">${esc(first)}</span><time>${esc(clockAt(s.at))}</time>${FAM_ICON.down}</button>`;
}
// A job Assistant handed over: who has it, in which workspace, the job in a few words, and how it's
// going, in the same row until it's done. Unfolded, what was sent.
const JOB = { queued: ['off', 'Queued'], running: ['', 'Working'], needs: ['agent', 'Needs you'], done: ['', 'Done'], stopped: ['', 'Stopped'], failed: ['', 'Failed'], quiet: ['', 'No answer yet'] };
const jobFor = (word, ms) => word + (ms >= 60000 ? ` · ${mins(ms)}` : '');
function jobHtml(s, key, j) {
  const open = T.msgs.has(key), took = j.state === 'running' ? Date.now() - j.since : j.state === 'done' ? j.ms : 0, st = JOB[j.state] || JOB.done;
  const mark = j.state === 'running' ? '<span class="ui-caret"></span>' : st[0] ? `<span class="ui-dot ${st[0]}"></span>` : '';
  const row = `<div class="fm-row job" data-mkey="${esc(key)}"><button class="jb" data-msg="${esc(key)}" aria-expanded="${open}">${famMark(s.to.name)}<b>${esc(s.to.name)}</b>${j.ws ? `<span class="in">${esc(j.ws)}</span>` : ''}<span class="fm-x">${esc(gist(s.text).first)}</span><span class="st${j.state === 'failed' ? ' f' : ''}"${j.state === 'running' ? ` data-works="${Number(j.since) || 0}"` : ''}>${mark}${jobFor(st[1], took)}</span></button>${['needs', 'failed', 'quiet'].includes(j.state) ? `<button class="fm-word" data-open="${esc(s.to.id)}">Open</button>` : ''}<button class="fm-fold" data-msg="${esc(key)}" aria-expanded="${open}" tabindex="-1" aria-hidden="true">${FAM_ICON.down}</button></div>`;
  return open ? `<div class="jobon">${row}<div class="fm-body"><div class="rich">${md(loose(s.text))}</div>${thingsHtml(s, '', true)}</div></div>` : row;
}
// One opened or folded: what was clicked stays where it is; folded from further down, its top comes
// back into view, so the page doesn't jump.
function foldMsg(key, seen) {
  const at0 = () => [...document.querySelectorAll('#convo .wlist [data-mkey]')].find((x) => x.dataset.mkey === key);
  if (!seen && at0()) { inView.turn({ key: lineKeyOf(at0()), step: key, el: at0(), get: at0, on: !T.msgs.has(key), draw: () => foldMsg(key, true) }); return; }
  const sc = $('scroller'), at = () => [...document.querySelectorAll('[data-mkey]')].find((x) => x.dataset.mkey === key), top = sc.getBoundingClientRect().top;
  const y = Math.max(at() ? at().getBoundingClientRect().top : top, top + 8);
  if (T.msgs.has(key)) T.msgs.delete(key); else T.msgs.add(key);
  T.still = true; renderTask(); T.still = false;
  const now = at();
  if (!now) return;
  sc.scrollTop += now.getBoundingClientRect().top - y;
  T.atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40;
  const b = now.matches('[data-msg]') ? now : now.querySelector('button[data-msg]');
  if (b) b.focus({ preventScroll: true });
  if (!T.msgs.has(key)) foldSoon();
}
// A card clicked: the real thing beside the conversation. An archived one is brought back first.
async function openThing(b) {
  const back = b.dataset.arch !== undefined;
  if (back && !(await ui.confirm('Bring it back?', `“${b.dataset.name}” is archived. It goes back where it was, and opens.`, 'Bring back'))) return;
  try {
    const r = await call('thing-open', { id: T.id, key: b.dataset.thing, restore: back });
    if (r && r.tab) { paneShow(r.tab); }
  } catch (e) { toast(e.message); }
  reload();
}
// Someone else's message (a guest's, or whose agent it is): their face and name over it. The user's own has none.
const face = (w) => `<span class="ui-face" data-n="${w.n ? (w.n - 1) % 5 + 1 : 0}" aria-hidden="true">${esc((String(w.name).match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase())}</span>`;
const byHtml = (w, h) => (w && h ? `<div class="by"><span class="byn">${face(w)}${esc(w.name)}</span>${h}</div>` : h);
const sameOne = (a, b) => ((a || {}).id || '') === ((b || {}).id || '');
// The words of one that waits: a very long one folded, as an agent's message is.
function waitWords(m, words) {
  const key = 'q' + m.id, at = `data-msg="${esc(key)}"`;
  if (!words && !m.re) return '';
  if (!isLong(words, WAIT_LINES)) return `<div class="you">${youOn(m.re)}${esc(words)}</div>`;
  const open = T.msgs.has(key), g = gist(words), arrow = `<button type="button" class="fm-fold" ${at} aria-expanded="${open}" aria-label="${open ? 'Fold' : 'Show all'}">${FAM_ICON.down}</button>`;
  return `<div class="you wfold" data-mkey="${esc(key)}">${youOn(m.re)}${arrow}${open ? esc(words) : `<p class="fm-cut" ${at}>${esc(g.first)}${g.rest ? ` <span>${esc(g.rest)}</span>` : ''}</p>`}</div>`;
}
// Under a message that waits: after whose turn. It's never sent into someone else's.
const queuedFoot = (m, t) => (t.ai ? `Waits for ${esc(t.ai.name)}` : sameOne(m.who, t.turnOf) ? 'Queued' : `Queued after ${t.turnOf ? `${esc(t.turnOf.name)}’s` : 'yours'}`) + (m.fixed || m.who || t.turnOf ? '' : `<button class="ui-button quiet sm" data-sendnow="${esc(m.id)}">Send now</button>`) + (mayTake(m) ? `<button class="ui-button quiet sm" data-takeback="${esc(m.id)}">Take back</button>` : '');
function youFiles(list, i) {
  if (!list || !list.length) return '';
  return `<div class="youfiles"${i === undefined ? '' : ` data-i="${i}"`}>${list.map((p) => {
    const name = p.split('/').pop();
    if (IS_IMG.test(p)) {
      const src = T.thumbs[p];
      if (src === undefined) WANTS.set('you:' + p, () => { T.thumbs[p] = ''; call('attach-thumb', p).then((x) => { T.thumbs[p] = x || null; drawSoon(); }).catch(() => { T.thumbs[p] = null; }); });
      if (src !== null) return `<button class="yimg"${want('you:' + p)} data-attview="${esc(p)}" title="${esc(name)}" aria-label="Show ${esc(name)} large">${src ? `<img src="${esc(src)}" alt="${esc(name)}">` : ''}</button>`;
    }
    return attOne({ name, tip: `Open ${name}`, attrs: `data-attopen="${esc(p)}"` });
  }).join('')}</div>`;
}
const TASKI = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h10M3 8h10M3 12h6"/></svg>';
const WHEN = (r) => (r.status === 'running' ? `<span class="when live">${MARK('running')}Working</span>` : r.status === 'needs' ? `<span class="when live">${MARK('needs')}Needs you</span>` : r.status === 'failed' ? `<span class="when">${MARK('failed')}Failed</span>` : `<span class="when">${esc(ago(r.created))}</span>`);
// A workspace with nothing in it yet: what to do first, until it has an agent or a task.
const PLUGI = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2v3M10.5 2v3M3 5h10v2a5 5 0 0 1-10 0zM8 12v2"/></svg>';
const CHATI = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7.5L4.5 14v-2.5H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z"/></svg>';
function startRows(st) {
  const line = (ico, title, sub, act, label, main) => `<div><span class="g">${ico}</span><span class="w"><b>${esc(title)}</b><span title="${esc(sub)}">${esc(sub)}</span></span><button class="ui-button${main ? ' primary' : ''}" data-act="${act}">${label}</button></div>`;
  const n = st.conns.length;
  return '<p class="say">Create its first agent.</p><div class="ui-rows first">'
    + line(CHATI, 'Create an agent', 'It keeps one topic, like orders or ads, in one long conversation.', 'first-agent', 'New agent', true)
    + (n ? line(PLUGI, `${n} connection${n === 1 ? '' : 's'}`, st.conns.join(', '), 'first-conns', 'Change')
      : st.any ? line(PLUGI, 'Choose connections', 'Agents here can’t use any yet.', 'first-conns', 'Choose')
      : line(PLUGI, 'Add a connection', 'A website, an API or a server for agents here to use.', 'add', 'Add')) + '</div>';
}
// An agent's page before its first message: what it's for, and a few things to begin with (src/starts.js). A click sends
// one as it stands. Room for three is kept from the start, so the words don't move when they come.
const firstHtml = (f) => (f && f.about ? `<div class="ftry"><p title="${esc(f.about)}">${esc(f.about)}</p>${f.starts.length || f.wait ? `<div class="frows">${f.starts.map((x) => `<button class="frow" data-try="${esc(x.say)}">${makesIcon(x.makes)}<span>${esc(x.say)}</span>${goIcon}</button>`).join('')}</div>` : ''}</div>` : '');
function renderPick() {
  const st = T.start;
  document.title = st.name;
  $('pickHead').textContent = `${st.name} is ready`;
  put($('pick'), startRows(st) + (T.recent.length ? `<div class="pfoot">Recent</div><div class="rlist">${T.recent.map((r) => `<button class="rrow" data-open="${esc(r.id)}" title="${esc(r.prompt)}"><span class="ruses">${(r.uses || []).map((c) => chipOf(small(c))).join('') || TASKI}</span><span class="nm">${esc(r.title)}</span>${WHEN(r)}</button>`).join('')}</div>` : ''));
}
// The menus by the box from the keyboard, as every menu (ui.menu): arrows move, Enter picks, Escape
// closes and the keyboard goes back to the box. First in line, so a question's own keys wait.
document.addEventListener('keydown', (e) => {
  const m = document.querySelector('.boxmenu[role="menu"]:not([hidden])');
  if (!m) return;
  const list = [...m.querySelectorAll('button')], i = list.indexOf(document.activeElement);
  const to = { ArrowDown: list[i + 1] || list[0], ArrowUp: i < 0 ? list[list.length - 1] : list[i - 1] || list[list.length - 1], Home: list[0], End: list[list.length - 1] }[e.key];
  if (to) { e.preventDefault(); to.focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); if (T.howOpen) toggleHow(); toBox(); }
  else if (!(i >= 0 && (e.key === 'Enter' || e.key === ' '))) return;
  e.stopImmediatePropagation();
}, true);
/* ---------- A task ---------- */
function buildTask() {
  document.body.className = 'taskpage';
  $('main').innerHTML = `<div class="tp">
    <div class="left" id="left" data-tips>
      <div class="thead on"><span class="twho" id="twho"></span><span class="tof" id="tof" hidden></span><span class="tlinks" id="tlinks" hidden></span><span class="faces crew-top" id="tfaces" hidden></span><span class="dragfill"></span></div>
      <div class="scroller" id="scroller"><div class="cclip"><div class="convo" id="convo"></div></div><div id="room"></div></div>
      <div class="rowdock" id="rowdock"><div id="rowat"></div></div>
      <div class="plandock" id="plandock"></div>
      <div class="dock" id="dock"></div>
    </div>
    <button class="ui-button ui-icon-button ptoggle" id="ptoggle" data-act="show" aria-label="Show the panel" hidden>${ICONS.split}</button>
    <div class="resizer" id="resizer" role="separator" aria-orientation="vertical" aria-label="Resize the panel"></div>
    <div class="pane" id="pane">
      <div class="ptop"><div class="ptablist" id="ptabs"></div><button class="ptab pearl" id="pearl" data-act="earlier" title="Earlier in this conversation" hidden>${ICONS.clock}<span class="pn">Earlier</span></button><span class="dragfill"></span><button class="ui-button ui-icon-button" id="playout" data-act="playout" aria-haspopup="menu" aria-label="Panel layout">${ICONS.expand}</button></div>
      <div class="paddr"><div class="pbar" id="pbar"></div></div>
      <div class="pbody" id="pbody"><div class="pold" id="pold" hidden><label class="ui-search" id="poldfind">${BAR_ICONS.search}<input class="ui-field" placeholder="Search" aria-label="Search what was used earlier" autocomplete="off" spellcheck="false"></label><div id="poldlist"></div></div><div class="paway" id="paway" hidden></div></div>
    </div>
  </div>`;
  new ResizeObserver(sendPane).observe($('pbody'));
  let fits = 0; // more or less room: more or fewer tabs
  new ResizeObserver(() => { const n = paneRoom(); if (n !== fits) { fits = n; if (T.pane.open && T.task) renderTask(); } }).observe($('ptabs').parentElement);
  $('poldfind').querySelector('input').addEventListener('input', (e) => { T.pane.find = e.target.value; renderTask(); });
  // The divider: drag it to give the conversation or the panel more room (kept for next time);
  // double-click puts it back. The page in the panel is hidden while it moves, and shown after
  // (not from the press on: a click, which moves nothing, would make the page blink).
  const tp = $('main').querySelector('.tp'), rz = $('resizer');
  try { const w = Number(localStorage.getItem('taskLeftW')); if (w) tp.style.setProperty('--leftw', w + 'px'); } catch (e) { /* none kept */ }
  let sizing = false, from = 0;
  const move = (e) => {
    if (!sizing) return;
    if (!T.pane.moving) { if (Math.abs(e.clientX - from) < 3) return; T.pane.moving = true; sendPane(); }
    const w = Math.round(Math.max(300, Math.min(window.innerWidth - 380, e.clientX)));
    tp.style.setProperty('--leftw', w + 'px');
  };
  const done = () => {
    if (!sizing) return;
    sizing = false;
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', done);
    rz.classList.remove('drag');
    tp.classList.remove('sizing');
    if (!T.pane.moving) return;
    T.pane.moving = false;
    T.pane.sent = '';
    sendPane();
    try { localStorage.setItem('taskLeftW', parseInt(tp.style.getPropertyValue('--leftw'), 10) || ''); } catch (e) { /* not kept */ }
  };
  rz.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sizing = true; from = e.clientX;
    rz.classList.add('drag');
    tp.classList.add('sizing');
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', done);
  });
  window.addEventListener('blur', done);
  rz.addEventListener('dblclick', () => { tp.style.removeProperty('--leftw'); try { localStorage.removeItem('taskLeftW'); } catch (e) { /* none */ } T.pane.sent = ''; sendPane(); });
  // Stay at the end while it's there, also when a screenshot comes in and makes it longer.
  const sc = $('scroller');
  T.atEnd = true;
  T.room = deckScroll(sc, $('room'), {
    may: () => !!T.card && !T.heldCard && !(document.activeElement && document.activeElement.matches('#dcard :is(textarea, input, select)')),
    fold: () => { T.atEnd = false; deckDo('fold'); }, end: () => { const top = sc.scrollTop; T.atEnd = true; sc.scrollTop = sc.scrollHeight; glide(sc.scrollTop - top); },
  });
  sc.addEventListener('scroll', () => { const was = T.atEnd; T.atEnd = !T.room.on() && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40; if (T.atEnd && !was) foldSoon(); if (T.from && sc.scrollTop < 1500) showMore(); });
  sc.addEventListener('load', (e) => { if (T.atEnd) sc.scrollTop = sc.scrollHeight; if (e.target.matches('.thumb img')) comeIn(e.target); }, true);
  sc.addEventListener('wheel', (e) => { if (e.deltaY < 0) glideHeld(); }, { passive: true });
  // The row at work isn't in what scrolls: the wheel over it scrolls the conversation all the same.
  $('rowat').addEventListener('wheel', (e) => { if (e.ctrlKey || !e.deltaY) return; sc.dispatchEvent(new WheelEvent('wheel', { deltaY: e.deltaY, deltaMode: e.deltaMode })); sc.scrollTop += e.deltaY; }, { passive: true });
  new ResizeObserver(() => { if (T.atEnd) sc.scrollTop = sc.scrollHeight; }).observe(sc);
  // (For the voice bar, which stands right over it: the box, as tall as what's written in it, and the card above it.)
  new ResizeObserver(() => { const h = $('dock').offsetHeight; if (h !== T.dockH) { T.dockH = h; api.invoke('dock-high', h); } }).observe($('dock'));
  T.built = 'task';
}
// A step, said in a few plain words with an icon, from its pyl command and what it printed:
// "Clicked “Next”", "Typed “s3-gateway”", "Ran uptime". The command and its output are a
// click away. Returns { icon, text, mono, where }.
const ICON_STEP = {
  open: '<path d="M2.5 8h9M8.5 4.5L12 8l-3.5 3.5"/>',
  read: '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z"/><circle cx="8" cy="8" r="1.6"/>',
  click: '<path d="M5 2.5l7 5.2-3 .6 1.8 3.6-1.5.8-1.8-3.6L5.5 11z"/>',
  type: '<rect x="1.8" y="4.5" width="12.4" height="7" rx="1.5"/><path d="M4.5 9.5h7"/>',
  run: '<path d="M3 4.5l3 3.5-3 3.5M8 11.5h5"/>',
  api: '<path d="M5.5 4L2 8l3.5 4M10.5 4L14 8l-3.5 4"/>',
  memo: '<path d="M4 1.8h6l3 3v9.4H4z"/><path d="M6.2 8h4.6M6.2 10.6h4.6"/>',
  vault: '<rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>',
  shot: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><circle cx="8" cy="8" r="2.2"/>',
  add: '<path d="M8 2.5v11M2.5 8h11"/>',
  edit: '<path d="M3 13l.7-2.9 6.9-6.9 2.2 2.2-6.9 6.9z"/>',
  find: '<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L13.5 13.5"/>',
  file: '<path d="M4 1.8h6l3 3v9.4H4z"/>',
  steps: '<path d="M3 4.5h10M3 8h10M3 11.5h6"/>',
  chev: '<path d="M6 4l4 4-4 4"/>',
};
const iconSvg = (k) => `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_STEP[k] || ICON_STEP.run}</svg>`;
// A command the agent suggested for the person to run (a ```sh block in what it said) is a card with Run (runcard.js): it runs in
// the task's terminal beside the task, and the agent gets the result in a new turn.
const unesc = (h) => { const d = document.createElement('textarea'); d.innerHTML = h; return d.value; };
function sayHtml(text, t, said) {
  return md(text).replace(/<pre class="mdpre" data-sh>([\s\S]*?)<\/pre>/g, (all, code) => {
    const shown = unesc(code).trim();
    const cmd = runnable(shown);
    if (!cmd || t.there) return all; // (someone else's agent: nothing it says runs here with a click)
    const r = runFor((t.ran || {})[cmd], said), state = !r ? '' : r.asks || (T.off && r.state === 'running') ? 'waiting' : r.state === 'running' ? 'running' : r.stopped ? 'stopped' : r.code ? 'failed' : 'done';
    const on = state === 'running' || state === 'waiting', since = r ? `<span data-ago="${r.at}">${esc(ago(r.at))}</span>` : '';
    const { look, html } = runHtml({ shown, cmd, state, open: T.runOpen.has(`${r ? 'row' : 'card'} ${said || 0} ${cmd}`), full: T.runOpen.has(`at ${said || 0} ${cmd}`),
      when: state === 'running' ? `<span data-ran="${r.at}">${lasting(Date.now() - r.at)}</span>` : state === 'waiting' ? (T.off ? '' : 'Waiting for you') : state === 'done' ? since : state ? `${state === 'failed' ? 'Failed' : 'Stopped'} · ${since}` : '',
      tip: state === 'failed' ? `Exit code ${r.code}` : '', copy: 'data-runcopy', run: 'data-runcmd', more: 'data-runopen', at: 'data-runat', act: on ? '<button class="rcword" data-runshow>Show</button>' : '', off: T.off ? `Run when ${esc(T.off.name)} is on` : '' });
    return `<div class="runcard" data-look="${look}" data-state="${state}" data-run="${esc(cmd)}" data-said="${said || 0}" data-copy="${esc(shown)}">${html}</div>`;
  });
}
const runMoves = runMover({ holder: () => $('convo'), scroller: () => $('scroller'), key: (x) => `${x.dataset.said} ${x.dataset.run}`, still, takes, fade: FADE });
// Opened or closed: it stays where it is on screen, and what's under it makes way.
function foldRun(b) {
  const at = b.matches('[data-runat]'), c = b.closest('[data-run]'), k = `${at ? 'at' : c.dataset.state ? 'row' : 'card'} ${c.dataset.said} ${c.dataset.run}`, was = runMoves.was(), sc = $('scroller'), y = c.getBoundingClientRect().top, held = document.activeElement === b;
  if (T.runOpen.has(k)) T.runOpen.delete(k); else T.runOpen.add(k);
  T.still = true; renderTask(); T.still = false;
  const now = [...document.querySelectorAll('#convo [data-run]')].find((x) => x.dataset.said === c.dataset.said && x.dataset.run === c.dataset.run);
  if (!now) return;
  if (at) now.querySelector('.rcwords').scrollLeft = 0; // (what came on or off stands at its beginning)
  sc.scrollTop += now.getBoundingClientRect().top - y;
  T.atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40;
  if (held) { const f = now.querySelector(at ? '.rcat' : '.rcwords[role=button], .rcgo'); if (f) f.focus({ preventScroll: true }); }
  runMoves.go(was);
}
// One line of the conversation for a step (n: how many like it in a row, shown as ×n).
// Comments on a page, sent as one message (comment.js): each with its part's picture, number and words.
// Pointing at one outlines its part on the page; a click shows it there.
function partsHtml(c, queued, i) {
  return `<div class="you parts${T.hotPart && T.hotPart.split(':')[0] === c.id ? ' hot' : ''}" data-parts="${esc(c.id)}"${i === undefined ? '' : ` data-i="${i}"`}><small>On ${esc(c.on)}</small>${c.items.map((x) => `<button class="yp" data-part="${esc(c.id)}:${x.n}" title="${esc(x.label)}${x.spot ? `\n${esc(x.spot)}` : ''}">${x.thumb ? `<img src="${esc(x.thumb)}" alt="">` : ''}<span class="ypn">${x.n}</span><span class="ypw">${esc(x.text)}</span></button>`).join('')}${queued ? `<div class="qf"><span>${T.task && T.task.ai ? `Waits for ${esc(T.task.ai.name)}` : 'Goes when this step is done'}</span><span class="ui-spacer"></span><button class="ui-button quiet sm" data-sendnow="${esc(queued)}">Send now</button></div>` : ''}</div>`;
}
// What came of them, with Undo for all of it.
function changedHtml(s, t) {
  const c = (t.comments || {})[s.comment] || {}, n = s.names || [];
  const names = n.length > 3 ? `<b>${n.length} parts</b>` : n.map((x) => `<b>${esc(x)}</b>`).join(', ').replace(/, (?=[^,]*$)/, ' and ');
  return didRow({ sign: 'ok', html: `<span>${names} ${c.undone ? 'put back' : 'changed'}</span>${c.undo ? `<button class="fm-word" data-cback="${esc(s.comment)}">Undo</button>` : s.why ? `<i>${esc(s.why)}</i>` : ''}` });
}
// What the user's words are on: the question they answer, or the thing.
const youOn = (on) => (on ? `<span class="youon" title="${esc(on)}">${esc(on)}</span>` : '');
function stepHtml(s, i, t, n) {
  if (s.kind === 'you' && s.comments) return byHtml(s.who, partsHtml(s.comments, '', i));
  if (s.kind === 'changed') return changedHtml(s, t);
  if (s.kind === 'signup') return didRow({ sign: 'ok', html: `<span>Signed up to ${esc(s.name)}${s.as ? ` as ${esc(s.as)}` : ''}</span>` });
  if (s.kind === 'online') return didRow({ sign: 'ok', press: s.project ? `data-online="${esc(s.project)}"` : '', html: `<b>${esc(s.name)} ${s.what === 'domain' ? 'has its own domain' : 'is online'}</b><i>${esc(s.to)}</i>` });
  if (s.kind === 'setup') return setRow(s, (t.setups || {})[s.task], `data-open="${esc(s.task)}"`);
  if (s.kind === 'compacted') return `<div class="cpl"><span>${compactSays(s.at, clockAt)}</span></div>`;
  if (s.kind === 'hooknote') return `<div class="hooknote">${esc(s.text)}</div>`;
  if (s.kind === 'you' && s.from) return msgHtml(s, s.from, 'm' + i);
  if (s.kind === 'you') return byHtml(s.who, youFiles(s.files, i) + (s.text || s.on || s.re ? `<div class="you" data-i="${i}">${youOn(s.on || s.re)}${esc(s.safe || s.text)}</div>` : ''));
  if (s.kind === 'text' && sayOn(i)) return '<div class="say" data-saying></div>'; // being written: saying.js
  if (s.kind === 'text') return `<div class="say" data-i="${i}">${sayHtml(s.text, t, s.at)}</div>${needsUnder((t.needsIn || {})[i])}`;
  if (s.kind === 'sent') { const j = t.assist && t.assist.jobs[i]; return j ? jobHtml(s, 'm' + i, j) : sentHtml(s, 'm' + i); }
  if (s.kind === 'made') return madeHtml(s, 'm' + i);
  // Under a turn's answer: what the agent showed, or how many files it saved. (Older turns: all it made.)
  if (s.kind === 'files' && s.saved) return `<button class="saved" data-act="saved">${ICONS.file}${s.saved} file${s.saved === 1 ? '' : 's'} saved</button>`;
  if (s.kind === 'files' && s.shown) { const list = s.names.map((n) => (t.files || []).find((f) => f.name === n)).filter(Boolean); return list.length ? outFiles(list, kbOf) : ''; }
  if (s.kind === 'files') { const list = (t.files || []).filter((f) => (s.names || []).includes(f.name)); return list.length ? outFiles(list, kbOf) : ''; }
  const read = s.cmd.match(/^read (\S+)$/);
  if (read && (s.image || IS_SHOT.test(read[1]))) return '';
  const d = describe(s.cmd, s.out, s.desc);
  const open = T.expanded.has(i);
  const err = failedOf(s);
  if (err && d.icon === 'add') d.text = d.text.replace(/^Added /, 'Couldn’t add ');
  const gist = err || (s.state === 'run' ? '' : gistOf(s, d));
  const time = s.state === 'run' ? '<span class="ui-spinner sm"></span>' : s.ms >= 1000 ? `<span class="atm">${mins(s.ms)}</span>` : '';
  return `<div class="srow${open ? ' open' : ''}"><button class="srb" data-exp="${i}" aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} details"><span class="sic">${iconSvg(d.icon)}</span><span class="stx${d.mono ? ' mono' : ''}">${esc(d.text)}</span>${n > 1 ? `<span class="atm">×${n}</span>` : ''}<span class="sgist${err ? ' sbad' : ''}">${esc(gist)}</span>${time}${CHEV}</button>${open ? detHtml(s, i, shotHtml(t, s)) : ''}</div>`;
}
// Why a step failed: the first line that says something ("Exit code 64" doesn't).
const failedOf = (s) => (s.state !== 'error' ? '' : short(String(s.out || '').split('\n').map((l) => l.trim()).find((l) => l && !/^(exit code \d+|error:?)$/i.test(l)) || 'Failed', 110));
// The picture a step took of a page.
function shotHtml(t, s) {
  const shot = /^pyl web (\S+) screenshot/.test(s.cmd) && String(s.out || '').match(SHOT);
  if (!shot) return '';
  const conn = s.cmd.split(' ')[2], pg = (t.pages || []).find((p) => p.conn === conn || p.name.toLowerCase() === conn.toLowerCase()), src = T.shots[shot[1]];
  if (src === undefined) { T.shots[shot[1]] = ''; call('shot', shot[1]).then((x) => { T.shots[shot[1]] = x || null; drawSoon(); }).catch(() => { T.shots[shot[1]] = null; }); }
  return src === null ? '' : `<button class="thumb" ${pg ? `data-ptab="${esc(pg.tab)}" title="Show the page"` : 'title="Screenshot"'}>${src ? `<img src="${esc(src)}" alt="Screenshot">` : '<span class="ph"></span>'}</button>`;
}
// What came of a step, in one line: the last thing it printed that says something. What only reads
// (a file, a page) says how much there was: its last line means nothing by itself.
function gistOf(s, d) {
  const out = String(s.out || '').trim();
  if (!out || /^(read|edit|write|search) /.test(s.cmd)) return '';
  const lines = out.split('\n').map((l) => l.trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));
  if (/^(Read|Looked|Listed|Searched|Found|Asked|Show|List|Find|Get|Check the code)\b/.test(d.text) && (s.lines || lines.length) > 1) return `${s.lines || lines.length} lines`;
  const l = lines[lines.length - 1] || '';
  return /^[\[{<]|[{;]$/.test(l) ? `${s.lines || lines.length} line${(s.lines || lines.length) === 1 ? '' : 's'}` : short(l, 120);
}
const tildes = (x) => String(x || '').replace(/\/Users\/[^/\s'"]+/g, '~');
// A step, opened: what it did, what came back, and the command itself one click further.
function detHtml(s, i, extra) {
  const file = /^(read|edit|write|search) ([\s\S]+)$/.exec(s.cmd);
  const did = file ? [] : didList(s.cmd), cmd = tildes(s.cmd).trim();
  const small = cmd.length <= 140 && !cmd.includes('\n'), shown = small || T.cmds.has(i);
  const out = String(s.out || '').trim();
  let h = '<div class="sdet">';
  if (did.length > 1) h += `<div class="slab">What it did</div><ol class="sdid">${did.slice(0, 8).map((x) => `<li>${esc(x)}</li>`).join('')}${did.length > 8 ? `<li class="more">and ${did.length - 8} more</li>` : ''}</ol>`;
  if (out && !file) h += `<div class="slab">What came back</div><div class="sout${s.state === 'error' ? ' sbad' : ''}">${esc(tildes(out))}</div>`;
  if (shown) h += `<div class="slab">${file ? 'File' : 'Command'}</div><div class="scmd">${esc(file && file[1] !== 'search' ? tildes(file[2]) : cmd)}</div>`;
  h += `${extra}<div class="sfoot">${small ? '' : `<button class="ui-button quiet sm" data-scmd="${i}">${shown ? 'Hide' : 'Show'} the command</button>`}<button class="ui-button quiet sm" data-scopy="${i}">Copy ${file ? 'path' : 'command'}</button></div>`;
  return h + '</div>';
}
// The apps and sites some steps were in, by their icons; a click shows that one beside the task.
function useChips(t, at) {
  const ids = [...new Set(at.flatMap((i) => (t.stepUses || {})[i] || []))].filter((id) => (t.used || {})[id]);
  return ids.slice(0, 4).map((id) => `<span class="ause" data-use="${esc(id)}" title="Show ${esc(t.used[id].name)}">${chipOf(small(t.used[id]), 18)}</span>`).join('');
}
const CHEV = `<span class="schev">${iconSvg('chev')}</span>`;
// What the row at work opens (rowmove.js; the row itself is tickLive's), while something runs: each of those, what it printed so far, and its command
// (T.doing: { open, on: which are open, cmds: whose command shows, got: what came, by key }). Kept up while it's open.
// Its Mac can't be reached: someone else's, or this Pylon's own (T.off: { name, since }, when it's another Mac's that's shown here).
// → { who, from, name: the agent's, both, since }, as offline.js says it, or null.
const offOf = (t) => (T.off ? { who: T.off.name, since: T.off.since, cloud: T.off.cloud } : t.there && !t.there.over && !t.there.on ? { who: `${t.there.from}’s Mac`, since: t.there.since } : null);
const offWords = (t) => Object.assign({ who: T.off ? T.off.name : t.there ? `${t.there.from}’s Mac` : 'it', from: t.there ? t.there.from : '', name: t.name || 'it', both: 'both Macs' });
// This Pylon's own Mac went: the conversation stays as it was last. Nothing is at work in it, as far as anyone can say, and what's written waits (T.waits).
function offTask(t) {
  const went = t.status === 'running' || (t.status === 'needs' && !!t.working);
  return Object.assign({}, t, { midway: went || !!t.midway, working: false, focus: '', status: went ? 'done' : t.status, ...waitAsks(t), queue: waitRows(t) });
}
// What was written here while that Mac was off, after its own queue, till its conversation has it (its number, mid, says so).
function waitRows(t) {
  const has = new Set((t.steps || []).slice(-200).concat(t.queue || []).map((x) => x.mid).filter(Boolean));
  return (t.queue || []).filter((m) => !m.mine).concat((T.waits || []).filter((m) => !has.has(m.id)).map((m) => Object.assign({ mine: true }, m)));
}
// A question whose answer waits, or is on its way, isn't asked again; taken back, it is (t.asked: all that's asked).
function waitAsks(t) {
  const all = t.asked || { ask: t.ask, cards: t.cards || [] }, said = new Set(T.waits.filter((m) => m.q && !m.no && !m.why).map((m) => m.q));
  return { asked: all, ask: all.ask && said.has(all.ask.id) ? null : all.ask, cards: all.cards.filter((c) => !(c.k === 'question' && c.task === T.id && said.has(c.q))) };
}
const asOff = (t) => (!t || !(T.off || T.waits.length || (t.queue || []).some((m) => m.mine)) ? t : T.off ? offTask(t) : Object.assign({}, t, waitAsks(t), { queue: waitRows(t) }));
api.on('off', (d) => {
  const was = T.off;
  T.off = d && d.name ? { name: d.name, since: d.since, cloud: !!d.cloud } : null;
  T.waits = (d && d.waits) || [];
  if (!T.task) return;
  if (was && !T.off) { loadTask(); return; } // (as it was, until what's new is here)
  T.task = asOff(T.task);
  renderTask();
});
for (const ev of ['online', 'offline']) addEventListener(ev, () => { if (T.task && (T.task.queue || []).some((m) => m.out)) renderTask(); });
const GOING_MS = 500; // a message on its way shows after this long: most are there by then
// A message to an agent on a Mac that isn't there, not gone yet.
const outHtml = (m, t, says = waitSays(m, offWords(t))) => `<div class="queued" data-wait="q${esc(m.id)}">${youFiles(m.files)}${m.comments ? partsHtml(m.comments) : waitWords(m, m.text)}<div class="qfoot">${m.out === 'going' ? 'Sending' : `${esc(says.text)}${says.act === 'copy' ? `<button class="ui-button quiet sm" data-waitcopy="${esc(m.id)}">Copy</button>` : `<button class="ui-button quiet sm" data-takeback="${esc(m.id)}">Take back</button>`}`}</div></div>`;
function doingRow(t) {
  if (t.waitsFor) return `<div class="cline wait"><span class="ui-dot"></span><span>Waiting for ${esc(t.waitsFor)}</span>${t.there ? '' : '<button class="fm-word" data-act="stop">Stop</button>'}</div>`;
  const D = T.doing, l = runningOf(t), open = D.open;
  if (!l.length) { D.open = false; D.on.clear(); D.cmds.clear(); D.got = {}; }
  if (!open || !l.length) return '';
  return `<div class="sgroup now gopen"><div class="sbox">${l.map((x) => {
    const on = D.on.has(x.key), g = D.got[x.key];
    let b = '';
    if (on) {
      b = '<div class="sdet">';
      if (!g) b += '<span class="ui-spinner sm"></span>';
      else if (g.did) b += g.did.length ? `<ol class="sdid">${g.did.map((y) => `<li>${esc(y)}</li>`).join('')}</ol>` : '<div class="slab">It’s starting.</div>';
      else b += (g.out ? `<div class="sout" data-end="${esc(x.key)}">${g.cut ? '…\n' : ''}${esc(tildes(g.out))}</div>` : '<div class="slab">Nothing printed yet.</div>')
        + (D.cmds.has(x.key) ? `<div class="slab">Command</div><div class="scmd">${esc(tildes(g.cmd))}</div>` : '')
        + (g.cmd ? `<div class="sfoot"><button class="ui-button quiet sm" data-dcmd="${esc(x.key)}">${D.cmds.has(x.key) ? 'Hide' : 'Show'} the command</button></div>` : '');
      b += '</div>';
    }
    return `<div class="srow${on ? ' open' : ''}"><button class="srb" data-doing="${esc(x.key)}" aria-expanded="${on}"><span class="amk on"><i></i></span><span class="stx">${esc(x.text)}</span><span class="sgist">${esc(x.sub || '')}</span><span class="atm" data-took="${x.since}">${x.since ? lasting(Date.now() - x.since) : ''}</span>${CHEV}</button>${b}</div>`;
  }).join('')}</div></div>`;
}
// What's open there, asked for again: only while it shows.
async function doingLoad() {
  const D = T.doing, id = T.id;
  if (D.busy || !D.open || !D.on.size || !T.task) return;
  const sel = getSelection(), n = !sel.isCollapsed && sel.anchorNode;
  if (n && (n.closest ? n : n.parentElement).closest('[data-end]')) return; // text selected there, to copy: it stays
  D.busy = true;
  let news = false;
  for (const { key } of runningOf(T.task).filter((x) => D.on.has(x.key))) {
    const g = await call('task-doing', { id, one: key }).catch(() => null);
    if (g && JSON.stringify(g) !== JSON.stringify(D.got[key])) { D.got[key] = g; news = true; }
  }
  D.busy = false;
  if (!news) return;
  // What's read at its end stays there as more comes.
  const ends = new Set([...document.querySelectorAll('[data-end]')].filter((e) => e.scrollHeight - e.scrollTop - e.clientHeight > 30).map((e) => e.dataset.end)), was = Object.fromEntries([...document.querySelectorAll('[data-end]')].map((e) => [e.dataset.end, e.scrollTop]));
  renderTask();
  for (const e of document.querySelectorAll('[data-end]')) e.scrollTop = ends.has(e.dataset.end) ? was[e.dataset.end] : e.scrollHeight;
}
every(2000, doingLoad);
// A subagent the agent started: one row, how it's going and what it was asked, and what it does now or how long
// it took. Open, each step and its answer under it.
const mins = (ms) => (ms >= 60000 ? `${Math.round(ms / 60000)} min` : `${Math.max(1, Math.round(ms / 1000))} s`);
function agentHtml(a, i, t) {
  // (Its last words are its answer, shown once, below.)
  const inner = t.steps.map((s, k) => ({ s, k })).filter((x) => x.s.sub === a.id && !(x.s.kind === 'text' && a.out && x.s.text.trim() === a.out.trim()));
  const open = T.groups.has('a' + i), run = a.state === 'run', bad = a.state === 'error', now = run && inner.findLast((x) => x.s.kind === 'cmd');
  const meta = ['Subagent', now ? describe(now.s.cmd, now.s.out, now.s.desc).text : run ? 'Starting' : bad ? 'Failed' : '', !run && a.ms ? mins(a.ms) : ''].filter(Boolean).join(' · ');
  return `<div class="subag">${didRow({ sign: run ? 'run' : bad ? 'bad' : 'ok', open, press: `data-agent="${i}" title="${open ? 'Hide' : 'Show'} steps"`, html: `<b>${esc(a.title)}</b><i>${esc(meta)}</i>` })}`
    + (open ? `<div class="abody">${inner.map((x) => (x.s.kind === 'agent' ? agentHtml(x.s, x.k, t) : stepHtml(x.s, x.k, t, 1))).join('')}${a.out ? `<div class="aans"><div class="aanl">Answer</div><div class="say">${md(a.out)}</div></div>` : ''}</div>` : '') + '</div>';
}
// The dock, under the conversation (and in the floating card): its question, when it has one; else the reply box.
function renderDock(t, cur, busy, working) {
  // A crew member's view: the box talks to that member.
  const mem = T.member && t.crew && (t.crew.members || []).find((m) => m.name === T.member);
  if (mem && !FLOAT) {
    T.card = T.q = T.boxQ = T.opts = null; T.cardKey = '';
    // Its question isn't drawn here, so it doesn't count down.
    clearInterval(T.qTimer);
    if (t.ask && t.ask.auto) { call('ask-writing', { id: T.id, q: t.ask.id, on: true }); }
    const keep = $('mtalkText') ? $('mtalkText').value : '';
    const focused = document.activeElement && document.activeElement.id === 'mtalkText';
    put($('dock'), `<form class="bar2" id="mtalk"><textarea id="mtalkText" rows="1" spellcheck="true"></textarea><button class="send" aria-label="Send" data-tip="Send (↵)"${mem.now ? ' disabled' : ''}>${ICONS.up}</button></form>`);
    const r = $('mtalkText');
    r.placeholder = `Message ${mem.name}`;
    if (r.value !== keep) { r.value = keep; grow(r); }
    if (focused) r.focus();
    return;
  }
  // The dock: the card that's open, with an edge above it for the next one (deck.js); the reply box is always there, so the
  // user can write instead (that answers its own approval, key or payment with Not now, and the message goes).
  const dock = $('dock');
  dock.hidden = !!(t.there && t.there.over); // (not shared with the user any more: to read)
  if (dock.hidden) return;
  if (!dock.querySelector(':scope > #dcard')) { dock.innerHTML = '<div id="dcard"></div><div id="dmove" aria-hidden="true"></div><div id="dbox"></div>'; delete dock.dataset.h; T.cardKey = ''; }
  const came = drawDeck(t, cur), q0 = t.ask && t.ask.type !== 'question' ? t.ask : null;
  // The question its box answers too: its own, when it's the first card, open or folded.
  const qq = !!T.boxQ || T.card && T.card.k === 'question' && T.card.task === T.id && t.ask && t.ask.id === T.card.q;
  T.waitCard = qq ? '' : q0 ? (q0.left ? '' : 'approve') : t.key ? (t.key.left ? '' : 'key') : t.pay ? (t.pay.left ? '' : 'pay') : t.signin ? 'signin' : (t.cards || []).some((c) => c.acts && c.task === T.id) ? 'guide' : ''; // (one whose command has gone stays when they write)
  {
    const keep = $('replyText') ? $('replyText').value : T.draft || ''; // (a box made anew, as the small conversation's when it opens: what was in it)
    const focused = document.activeElement && document.activeElement.id === 'replyText', idle = !document.activeElement || document.activeElement === document.body || (focused && !keep);
    // Replying to a change: the box says which; it goes to that change, even while the task works.
    const rt = T.replyTo && (t.changes || []).find((c) => ckey(c) === T.replyTo.key);
    if (T.replyTo && !rt) T.replyTo = null;
    if (rt || qq) busy = false;
    const hint = rt ? `Reply about change ${rt.n}` : qq || (t.ask && t.ask.type === 'question') ? (t.kind === 'agent' ? `Message ${t.name}` : 'Reply') : T.waitCard ? 'Or tell it what to do instead' : T.saidNo && !busy ? 'Tell it what to do instead' : busy && t.left && t.left.stops ? 'A message stops what’s running' : busy ? 'Add a message. It goes when this step is done' : working ? 'Reply' : t.kind === 'agent' ? `Message ${t.name}` : 'Ask a follow-up';
    // The card and the chip each have a place of their own, so the box stays put as they come and go.
    // Its AI has trouble (signed out, its limit…): one quiet line says so, with what helps.
    const ai = t.ai, aiAct = ai && ai.act ? `<button type="button" class="ailink" data-act="ai" data-ai="${esc(ai.act === 'Sign in' || ai.act === 'Install' ? 'settings' : 'try')}">${esc(ai.act)}</button>` : '';
    patch($('dbox'), `<div>` + (ai ? `<div class="ailine">${ai.needs ? '<span class="ui-dot agent"></span>' : t.paused ? `<span class="ui-pause" role="img" aria-label="${esc(t.paused)}" title="${esc(t.paused)}"></span>` : ''}<span>${esc(ai.line)}</span>${aiAct}</div>` : '') + (rt ? `<div class="rchip"><span class="chg-n">${rt.n}</span>Replying to ${esc(rt.on)}<button type="button" class="ui-button ui-icon-button sm rx" data-act="unreply" aria-label="Stop replying to this change">${ICONS.x}</button></div>` : '') + `</div><form class="bar2${rt ? ' toch' : ''}" id="reply"><div class="attwrap">${attHtml()}</div><button type="button" class="ui-button ui-icon-button ic" data-act="attach" aria-label="Add files or photos">${ICONS.plus}</button><textarea id="replyText" rows="1" spellcheck="true"></textarea>${talkMark(t, !!offOf(t))}${busy ? `<button class="send" id="sendBtn" data-busy="1" aria-label="Send" data-tip="Send when this step is done (↵)">${ICONS.up}</button>${t.nostop ? '' : '<button type="button" class="stopb" data-act="stop" aria-label="Stop" data-tip="Stop"><span></span></button>'}` : `<button class="send" id="sendBtn" aria-label="Send" data-tip="Send (↵)">${ICONS.up}</button>`}</form>`
      + (T.built === 'task' && !t.there ? `<div class="under"><span class="sp"></span><span class="howwrap">${howPicker(t.agent || 'claude', t.model || '', t.effort || '')}</span></div>` : ''));
    const r = $('replyText');
    // A task done: a likely next task, gray in the empty box. Tab puts it in; typing replaces it.
    T.ghost = t.status === 'done' && !rt && t.next ? t.next : '';
    r.placeholder = T.ghost || hint;
    r.closest('.bar2').classList.toggle('ghost', !!T.ghost);
    if (r.value !== keep || !keep) { r.value = keep; grow(r); }
    if (T.ghost && T.suggested !== t.id + '|' + t.next) { T.suggested = t.id + '|' + t.next; r.focus(); }
    if (focused || (T.saidNo && !busy && T.focusReply)) { r.focus(); T.focusReply = false; }
    sendState(r);
    // A card that has just come and takes words: ready to type in.
    const field = came && idle && T.card && (T.card.k === 'key' || (T.card.k === 'question' && !T.card.options.length)) && $('dcard').querySelector('.otx, .ui-field');
    if (field) field.focus({ preventScroll: true });
    markQ();
    countQ();
  }
}
/* The cards over the box: this agent's, and those of the agents it speaks of (asks-main.js, cardsOver). One is open; the edge says which
   is next; folded, one row says what waits. Every one is drawn here, whoever's it is, and its answer goes to whose it is. */
const asks1 = (c) => esc(c.k === 'question' ? deckSplit(c.title).ask : c.title); // (in one row: what it asks)
const FOLD = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';
const deckAt = () => `deck ${T.id}`;
function deckHere() {
  if (T.deck && T.deck.id === T.id) return T.deck;
  T.deck = Object.assign(deckNew(), { id: T.id });
  try { const was = JSON.parse(sessionStorage.getItem(deckAt()) || 'null'); if (was) Object.assign(T.deck, { order: was.order, fold: was.fold }); } catch (e) { /* none kept */ }
  return T.deck;
}
// (Of its own, a page or a terminal that only waits is no card: the conversation says so, and it's beside it.) → whether another card is on show now.
function drawDeck(t, cur) {
  const D = deckHere(), all = (t.cards || []).filter((c) => c.k !== 'open' || c.acts || c.task !== T.id), box = $('dcard');
  let l = deckOrder(D, all);
  if (t.front && t.front.at !== T.frontAt) { T.frontAt = t.front.at; const was = D.fold; deckFront(D, T.id, t.front.q); l = deckOrder(D, all); if (was) T.unfolded = true; }
  try { sessionStorage.setItem(deckAt(), JSON.stringify({ order: D.order, fold: D.fold })); } catch (e) { /* kept in the page */ }
  const there = new Set(l.map(deckKey));
  // Answered elsewhere while something was being written on it: that goes on in the box.
  for (const [k, name] of T.cardsWere || []) {
    if (there.has(k)) continue;
    const lost = OWN.get(k), r = $('replyText');
    if (lost && !lost.sent && r && ownHas(k)) {
      const on = document.activeElement && document.activeElement.matches('.qcard[data-qid] .otx') && T.cardKey === k;
      const words = k.startsWith(`${T.id} `) ? lost.text : `For ${name}: ${lost.text.trim()}`; // (another agent's: whose they were)
      r.value = [r.value, words].filter((x) => x.trim()).join('\n'); T.att.push(...lost.files.slice(0, 20 - T.att.length));
      grow(r); if (on) r.focus();
    }
    if (!lost || !lost.sent) OWN.delete(k);
    T.qs.delete(k); T.vals.delete(k); T.sent.delete(k);
  }
  T.cardsWere = new Map(l.map((c) => [deckKey(c), c.name]));
  l = l.filter((c) => !T.sent.has(deckKey(c))); // (answered: gone at once, whatever the answer still has to do)
  T.boxQ = null;
  if (T.heldCard) return false; // (it says how it was answered, for a moment)
  const c = D.fold ? null : l[0] || null, key = c ? deckKey(c) : '', came = key !== T.cardKey;
  if (came) { box._html = box._was = null; box.replaceChildren(); T.opt = 0; }
  T.card = c; T.cardKey = key; T.q = null; T.opts = null;
  // The first one, its own question: the box answers it, also while it's folded.
  const c0 = l[0], k0 = c0 && c0.k === 'question' ? asked(c0, deckKey(c0)) : null;
  if (k0 && c0.task === T.id && t.ask && t.ask.id === c0.q) T.boxQ = k0;
  if (!c) { patch(box, l.length ? foldHtml(l) : ''); return came; }
  T.q = k0;
  if (c.k === 'approve' && !offOf(t)) { T.opts = c.opts; if (T.opt >= T.opts.length) T.opt = 0; }
  const n = l[1], html = `<div class="stk${c.k === 'question' && withPics(c) ? ' withpics' : ''}" data-k="${esc(key)}">${n ? `<button type="button" class="nx" data-k="${esc(deckKey(n))}" data-act="dnext" aria-label="Show the next: ${esc(n.name)}, ${asks1(n)}"><span class="t"><span>${esc(n.name)} · </span>${asks1(n)}</span>${l.length > 2 ? `<i>${l.length - 2} more</i>` : ''}<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.500L10.500 8L6 12.500"/></svg></button>` : ''}${dockCard(c, cur)}</div>`;
  if (box._html !== html) { patch(box, html); for (const x of box.querySelectorAll('button:disabled')) x.disabled = false; }
  // What was typed in its fields.
  const v = T.vals.get(key);
  if (came && v) for (const i of box.querySelectorAll('.keyfields [name]')) if (v[i.name] !== undefined) i.value = v[i.name];
  cutWords();
  return came;
}
// A question's answer as it's being made: what's ticked, and where it goes.
function asked(c, key) {
  if (!T.qs.has(key)) T.qs.set(key, { sel: 0, on: new Set() });
  return Object.assign(T.qs.get(key), { task: c.task, q: { id: c.q, ask: c.title, options: c.options, multi: c.multi, auto: c.auto } });
}
const foldHtml = (l) => `<button type="button" class="fd" data-k="${esc(deckKey(l[0]))}" data-act="dopen" aria-expanded="false" aria-label="Show what waits: ${esc(l[0].name)}, ${asks1(l[0])}"><span class="ui-dot agent"></span><span class="t"><span>${esc(l[0].name)} · </span>${asks1(l[0])}</span>${l.length > 1 ? `<i>${l.length - 1} more</i>` : ''}<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg></button>`;
// c: a card (src/needs.js, cardsOf). A long question: what it asks first, the rest in two lines with More.
function dockCard(c, cur) {
  const own = c.task === T.id, from = `<span class="askfrom">${c.for ? '' : `${esc(c.name)} · `}${c.risky ? '<b>Risky</b> · ' : ''}</span>`;
  const fold = `<button type="button" class="askx fo" data-act="dfold" aria-label="Fold" data-tip="Fold">${FOLD}</button>`;
  const box = (cls, inner, more) => `<div class="ask dk${cls}" role="dialog" aria-label="${esc(c.title)}" data-qid="${esc(c.q)}"${own ? '' : ` data-nt="${esc(c.task)}"`}${more || ''}>${fold}${inner[0]}<div class="in">${inner.slice(1).join('')}</div></div>`;
  const form = (id, html) => `<form class="ask dk" id="${id}" data-qid="${esc(c.q)}" role="dialog" aria-label="${esc(c.title)}">${fold}${html}</form>`;
  const q = `<div class="askq">${from}${esc(c.title)}</div>`, detail = askDetail(c);
  const word = (at) => (v, label, how) => doWord(label, how, `${at}="${esc(v)}"`), off = offOf(T.task);
  // (Its Mac can't be reached: an answer waits like a message; all else is for when it's there.)
  if (off && c.k !== 'question') return box('', ['', q, `${detail}<div class="opts nd">Answer when ${esc(off.who)} is on</div>`]);
  if (c.k === 'question') {
    // Answers as rows: click or press a number; with several to pick, numbers tick and Done sends. Its last row takes your own words
    // (needs.js), and for its own so does the box.
    const mine = ownRow(c, deckKey(c), 'data-q="submit"'), on = T.q && T.q.on, { ask, rest } = deckSplit(c.title), long = !rest && (c.title.length > DECK_LONG / 2 || c.title.includes('\n'));
    return box(` qcard${withPics(c) ? ' withpics' : ''}`, [`<button type="button" class="askx" data-q="skip" aria-label="Skip" data-tip="Skip: let the agent decide (esc)">${ICONS.x}</button>`,
      `<div class="askq${long ? ' cut3' : ''}">${from}${long ? `<span data-full="${esc(c.title)}"></span>` : esc(ask)}</div>${rest ? `<div class="askrest"><span data-full="${esc(rest)}"></span></div>` : ''}${askAbout(c)}`,
      withPics(c) ? askPics(c, 'data-qi', true, on) : c.options.length ? askRows(c, 'data-qi', true, on, '', mine) : '', withPics(c) || !c.options.length ? mine : '']);
  }
  // The same card as the one in the corner of the window: the question, the one thing it's about, and buttons that say what they
  // do. Keys: 1–3, ←/→ and Return, Esc for no.
  if (c.k === 'approve') return box(c.risky ? ' risky' : '', ['', q, askEnd(detail, askAbout(c), askWords(c, c.opts, (o, i) => `data-answer="${o.v}" data-tip="${i + 1}${o.v === 'deny' ? ' or esc' : ''}"${i === T.opt && T.opt !== 0 ? ' data-lit' : ''}`))], ` title="${esc(c.why || '')}"`);
  // An API's key: typed here, it goes straight to the vault.
  if (c.k === 'key') return form('keyForm', `<div class="in">${q}${detail}${askFields(c)}${cardEnd('', keyWords(c, word('data-key')))}</div>`);
  // Paying at a checkout: who is paid and how much, which card, Pay. The card's number goes from the vault into the page; only a
  // security code, when the card asks for one, is typed here.
  if (c.k === 'pay') return form('payForm', `<div class="in">${payIn(c, q, detail, word('data-pay'))}</div>`);
  if (c.k === 'signin' && c.plain) return box('', ['', q, askParts(c) + (c.rows ? detail : '') + cardEnd(c.rows ? '' : detail, signWords(c, word('data-signin')))]);
  // Something only they can do on a page, or a sign-in (needs.js). On show beside it: that page, or one it opened to sign in with.
  if (isTurn(c)) {
    const there = !!cur && ((!!c.tab && (cur.tab === c.tab || cur.parent === c.tab)) || (!!c.conn && cur.conn === c.conn)), long = c.title.length > DECK_LONG / 2 || c.title.includes('\n');
    const r = turnRow(c, there, c.acts ? 'data-guide' : 'data-signin');
    return box(` turn${r.go ? ' go' : ''}`, ['', `<div class="askq${long ? ' cut3' : ''}">${own ? '' : from}${long ? `<span data-full="${esc(c.title)}"></span>` : esc(c.title)}</div>`, detail, r.row]);
  }
  // Only its own page can settle it.
  return box('', ['', q, cardEnd(detail, word('data-dgo')(c.task, c.go || 'Open', 'yes'))]);
}
function cutWords() {
  const b = $('dcard'), full = !!T.deck && T.deck.more.has(T.cardKey);
  if (!b) return;
  deckCut(b.querySelector('.askrest'), 2, full); deckCut(b.querySelector('.askq.cut3'), 3, full);
}
window.addEventListener('resize', cutWords);
// More: all its words. The card gets as high as they need, and the new ones fade in.
function moreWords() {
  const was = FLOAT ? null : cards.was(), el = $('dcard').querySelector('[data-full]:has(.mo)'), n = el ? el.firstChild.length - 2 : 0, sc = $('scroller'), top = sc ? sc.scrollTop : 0;
  T.deck.more.add(T.cardKey); cutWords();
  if (el) fadeWords(el, n, el.textContent.length);
  if (sc && T.atEnd) { sc.scrollTop = sc.scrollHeight; glide(sc.scrollTop - top); }
  cards.go(was);
}
// Folded or open, the next one: what's read in the conversation stays where it is.
function deckDo(what) {
  if (what === 'next') deckTurn(T.deck); else T.deck.fold = what === 'fold';
  const at = document.activeElement;
  if (at && $('dcard').contains(at)) at.blur();
  if (what === 'open') T.unfolded = true;
  if (what === 'fold' && !T.atEnd && T.room) T.room.stay(renderTask); else renderTask();
}
// It says how it was answered for a moment, then the next one is there.
function holdCard(ms, anew) {
  clearTimeout(T.heldT); T.heldCard = T.cardKey; T.q = T.boxQ = null; T.opts = null;
  T.heldT = setTimeout(() => { T.heldCard = ''; if (anew) T.cardKey = ''; if (T.task) renderTask(); }, ms);
}
const TAB_LATELY = 15000; // a tab's working mark stays this long between two commands there
// The floating conversation (FLOAT): a pill with how it's going, or a card with its latest words,
// the plan and the dock. It opens by itself when the task needs you. It tells main its size.
function renderFloat() {
  const t = T.task;
  const working = t.status === 'running' || t.status === 'needs';
  const busy = t.status === 'running' || (t.status === 'needs' && t.working);
  const needs = t.status === 'needs' || !!t.ask;
  if (needs && !T.fneeds) T.fopen = true;
  T.fneeds = needs;
  document.body.className = 'float';
  const want = T.fopen ? 'fcard' : 'fpill';
  if (T.built !== want) {
    T.built = want; T.cardKey = '';
    $('main').innerHTML = T.fopen
      ? `<div class="fcard" id="fbox"><div class="fhead" id="fhead"></div><div class="fsay" id="fsay"></div><div class="fplan" id="fplan"></div><div class="dock" id="dock"></div></div>`
      : `<button class="fpill" id="fbox" data-act="fopen" aria-label="Show the conversation"></button>`;
    new ResizeObserver(sizeFloat).observe($('fbox'));
  }
  const st = t.status === 'running' ? 'Working' : needs ? 'Needs you' : t.status === 'done' ? 'Done' : t.status === 'failed' ? 'Failed' : t.status === 'waits' ? 'Waiting' : 'Stopped';
  const plan = t.plan || [];
  const done = plan.filter((x) => x.state === 'done').length;
  const now = planStopped(t) ? null : plan.find((x) => x.state === 'run');
  const dot = t.status === 'running' ? '<span class="ui-caret"></span>' : `<span class="ui-dot ${needs ? 'agent' : t.status === 'done' ? 'ok' : t.status === 'failed' ? 'bad' : ''}"></span>`;
  if (!T.fopen) { put($('fbox'), `${dot}${esc([st, plan.length ? `Plan ${done} of ${plan.length}` : ''].filter(Boolean).join(' · '))}`); sizeFloat(); return; }
  put($('fhead'), `${dot}<span class="fst">${esc(st)}</span><span class="fttl">${esc(t.name || t.prompt.split('\n')[0])}</span><button class="ui-button ui-icon-button sm" data-act="fmin" aria-label="Minimize">${ICONS.min}</button>`);
  const said = [...t.steps].reverse().find((x) => x.kind === 'text' && !x.sub);
  put($('fsay'), t.error ? `<div class="err">${esc(t.error)}</div>` : said ? md(said.text) : `<span class="ui-hint">${esc(t.prompt.split('\n')[0])}</span>`);
  put($('fplan'), plan.length ? `Plan · ${done} of ${plan.length}${now ? ` · ${esc(now.text)}` : ''}` : '');
  $('fplan').hidden = !plan.length;
  renderDock(t, null, busy, working);
  largeStays();
  const sc = $('fsay'); sc.scrollTop = sc.scrollHeight;
  sizeFloat();
}
function sizeFloat() {
  const b = $('fbox');
  if (!b) return;
  const r = b.getBoundingClientRect();
  const size = { w: Math.ceil(r.width), h: Math.ceil(r.height) };
  const key = size.w + 'x' + size.h;
  if (key === T.fsize) return;
  T.fsize = key;
  call('float-size', size);
}
// The agent's plan (t.plan): while it works, pinned above the reply box; after, folded where it was made.
// While it works, the plan is pinned over the box: one made after the last message, or still open.
// Otherwise (a finished plan from an earlier message, or not working) it's where it was made.
// A plan left with steps open when a turn ended (planLeft, then planTold once the agent was told):
// stopped, not spinning, and not pinned, until the agent takes it up again.
const planStopped = (t) => !!(t.planLeft || t.planTold) && (t.plan || []).some((x) => x.state !== 'done');
function planPinned(t) {
  if (t.status !== 'running' && t.status !== 'needs') return false;
  if (planStopped(t)) return false;
  const ks = (t.steps || []).map((x) => x.kind);
  return !(ks.lastIndexOf('plan') < ks.lastIndexOf('you') && (t.plan || []).every((x) => x.state === 'done'));
}
function planHtml(t, pinned) {
  const plan = t.plan || [];
  if (!plan.length) return '';
  const done = plan.filter((x) => x.state === 'done').length;
  const all = done === plan.length;
  const open = pinned || T.groups.has('plan');
  const subs = t.steps.filter((s) => s.kind === 'agent' && !s.sub && s.state === 'run').length;
  const stopped = planStopped(t);
  const mark = (x) => (x.state === 'done' ? '<span class="pmk done">✓</span>' : x.state === 'run' && !stopped ? '<span class="pmk run ui-spinner sm"></span>' : '<span class="pmk"></span>');
  const list = open ? `<div class="plist">${plan.map((x) => `<div class="pitem ${esc(x.state)}">${mark(x)}<span class="ptx">${esc(x.text)}${x.state === 'run' && subs && pinned ? `<span class="psub">${subs} subagent${subs === 1 ? '' : 's'} working</span>` : ''}</span></div>`).join('')}</div>` : '';
  if (pinned) return `<div class="plan pinned"><div class="phead">Plan · ${done} of ${plan.length}</div>${list}</div>`;
  return `<div class="plan">${didRow({ sign: all ? 'ok' : '', open, press: 'data-plan', html: `<b>Plan</b><i>${all ? 'All done' : `${done} of ${plan.length}${stopped ? ' · stopped' : ''}`}</i>` })}${list}</div>`;
}
// The steps: the same thing done several times in a row is one line (×n), and two or more lines in a row fold into one summary line that opens.
// A change asked of a design this task drew: a card in the conversation, where it was asked, with
// the agent's replies, Undo and Reply. Each runs on its own (several at once); hovering a card, or
// replying to it, lights its part up on the design beside.
const ckey = (c) => c.item + '|' + c.id;
function changeCard(c) {
  const k = ckey(c);
  const hot = T.replyTo && T.replyTo.key === k || T.hotChange === k;
  // One line, until it's opened: clicked, replied to, its pin clicked, or the agent asks something.
  const open = T.openChanges.has(k) || hot || c.state === 'needs';
  const where = c.on + (c.boards > 1 && c.board ? ` on ${c.board}` : '');
  const pic = c.thumb ? `<img class="chg-pic" src="${esc(c.thumb)}" alt="">` : '<span class="chg-pic none"></span>';
  const last = [...c.msgs].reverse().find((m) => !m.note) || c.msgs[0];
  const stop = `<button class="fm-word" data-cstop="${esc(k)}">${c.state === 'queued' ? 'Cancel' : 'Stop'}</button>`;
  const status = c.state === 'working' ? `<span class="chg-st"><span class="ui-spinner sm"></span>Changing</span>${stop}`
    : c.state === 'queued' ? `<span class="chg-st" title="Waits for the change before it on ${esc(c.board || 'this artboard')}">Waiting</span>${stop}`
    : c.state === 'needs' ? '<span class="chg-st"><span class="ui-dot agent"></span>Asks you</span>'
    : `<span class="chg-st"${['failed', 'stopped'].includes(c.state) ? '' : ` data-changed="${Number(last.at) || 0}"`}>${esc(c.state === 'failed' ? 'Failed' : c.state === 'stopped' ? 'Stopped' : `Done · ${ago(last.at)}`)}</span>`;
  const head = `<div class="chg-line" data-ctoggle="${esc(k)}" role="button" aria-expanded="${open}" title="Change ${c.n} · ${esc(where)}">${pic}<span class="chg-n">${c.n}</span><span class="chg-ask">${esc(c.msgs[0].text)}</span>${status}<span class="chg-chev">${ICONS.chev}</span></div>`;
  if (!open) return `<div class="chg" data-chg="${esc(k)}">${head}</div>`;
  const rest = c.msgs.slice(1).map((m) => (m.note ? `<div class="chg-note">${esc(m.text)}</div>`
    : m.agent ? `<div class="chg-msg${m.undone ? ' undone' : ''}">${esc(m.text)}</div>` : `<div class="chg-you"><span>${esc(m.text)}</span></div>`)).join('');
  const reply = `<button class="fm-word chg-btn${T.replyTo && T.replyTo.key === k ? ' on' : ''}" data-creply="${esc(k)}">${ICONS.bubble}Reply</button>`;
  const foot = c.state === 'working' || c.state === 'queued' ? ''
    : `<div class="chg-foot">${c.undo >= 0 ? `<button class="fm-word quiet" data-cundo="${esc(k)}" data-msg="${c.undo}"${c.undoBusy ? ' disabled title="Wait until the change on that artboard is done"' : ''}>Undo</button>` : ''}${reply}</div>`;
  return `<div class="chg open${hot ? ' hot' : ''}" data-chg="${esc(k)}">${head}${rest}${foot}</div>`;
}
// The crew (pyl crew): who joined, then what they said, under a thin line; a long exchange folds.
const crewTint = (name) => { if (name === 'Moderator') return 'm'; if (name === 'You') return 'y'; let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return String(h % 6); };
const crewFace = (name, cls) => `<span class="face f${crewTint(name)}${cls ? ' ' + cls : ''}" title="${esc(name)}">${esc(String(name).slice(0, 1).toUpperCase())}</span>`;
// A member's face or name: a button to its view (the moderator and you aren't members).
const crewWho = (name, inner) => (name === 'Moderator' || name === 'You' ? inner : `<button class="cwho" data-member="${esc(name)}" title="Open ${esc(name)}">${inner}</button>`);
// One member's view: who it is, what it's doing now, and what it has seen and said (what was said
// to everyone, to it, or by it). The box below talks to it.
function memberHtml(t, m) {
  const c = t.crew;
  const seen = c.msgs.filter((x) => !x.to || x.to === m.name || x.from === m.name);
  const said = seen.filter((x) => x.from === m.name).length;
  const sub = [m.role, m.can === 'work' ? 'Works along' : '', said ? `${said} ${said === 1 ? 'message' : 'messages'}` : ''].filter(Boolean).join(' · ');
  const others = c.members.filter((x) => x.name !== m.name);
  let h = `<div class="mhead"><button class="ui-button quiet sm" data-act="crewback">${ICONS.back}Back</button><span class="sp"></span>${others.length ? `<span class="faces">${others.map((x) => crewWho(x.name, crewFace(x.name))).join('')}</span>` : ''}</div>`
    + `<div class="mwho">${crewFace(m.name, 'lg')}<div><div class="mname">${esc(m.name)}</div><div class="msub">${esc(sub)}</div></div></div>`;
  h += m.now ? `<div class="cline"><span class="ui-caret"></span><span>${esc(m.now)}</span></div>`
    : c.ended ? '<div class="cline meta">The crew is done</div>' : '';
  h += seen.length ? `<div class="mlog">${seen.map((x) => `<div class="cmsg">${crewFace(x.from)}<div class="cbody"><div class="cname">${esc(x.from)}${x.to && x.from !== m.name ? `<span class="cto"> to ${esc(m.name)} only</span>` : x.to ? `<span class="cto"> to ${esc(x.to === 'You' ? 'you' : x.to)} only</span>` : ''}</div><div class="ctext say">${md(x.text)}</div></div></div>`).join('')}</div>`
    : '<div class="cline meta">Nothing said yet.</div>';
  return h;
}
const andList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
function crewHtml(g, t) {
  let html = '', run = [];
  const flush = () => {
    if (!run.length) return;
    const key = 'c' + run[0].i;
    const open = T.groups.has(key);
    let shown = run, more = 0;
    if (run.length > 6 && !open) { shown = run.slice(0, 1).concat(run.slice(-3)); more = run.length - 4; }
    const msg = ({ s }) => `<div class="cmsg">${crewWho(s.from, crewFace(s.from))}<div class="cbody"><div class="cname">${crewWho(s.from, esc(s.from))}${s.to ? `<span class="cto"> to ${esc(s.to === 'You' ? 'you' : s.to)} only</span>` : ''}</div><div class="ctext say">${md(s.text)}</div></div></div>`;
    html += `<div class="crew-thread">${shown.map((x, k) => (more && k === 1 ? `<button class="cmore" data-cgrp="${key}">${more} more</button>` : '') + msg(x)).join('')}${open && run.length > 6 ? `<button class="cmore" data-cgrp="${key}">Show less</button>` : ''}</div>`;
    run = [];
  };
  for (const x of g.steps) {
    const s = x.s;
    if (s.op === 'msg') { run.push(x); continue; }
    flush();
    if (s.op === 'join') html += `<div class="cline crew-join"><span class="faces">${s.names.map((n) => crewFace(n)).join('')}</span><span>Brought in ${andList(s.names.map((n) => `<b>${esc(n)}</b>`))}</span></div>`;
    else if (s.op === 'leave') html += `<div class="cline meta">${esc(andList(s.names))} left</div>`;
    else if (s.op === 'end') html += `<div class="cline meta">The crew is done</div>`;
  }
  flush();
  return `<div class="crew">${html}</div>`;
}
// The command that only sent a message: the message itself is there, right after it.
// Near the top of what's drawn: the part before it comes in above, and what's on screen stays where it is. A part this
// page doesn't have yet is asked for, and comes in then.
const PART = 150;
function showMore(all) {
  if (!T.task || T.member || !T.from) return false;
  const n = all ? 0 : Math.max(0, T.from - PART);
  if (n < T.had) {
    if (!T.older) { T.older = true; stepsFrom(n - (all ? 0 : PART)).then(() => { T.older = false; if (T.had <= n) showMore(all); }); }
    return true;
  }
  const sc = $('scroller'), tall = sc.scrollHeight, top = sc.scrollTop;
  T.from = all ? 0 : startAt(T.task.steps, n);
  sc.style.overflowAnchor = 'none'; // (the browser keeps its place too, now and then: not both)
  T.still = true; renderTask(); T.still = false;
  sc.scrollTop = top + sc.scrollHeight - tall;
  requestAnimationFrame(() => requestAnimationFrame(() => { sc.style.overflowAnchor = ''; }));
  oneAhead();
  return true;
}
// The steps from n on, when this page only has later ones (T.had). They may not come (the connection went): look at T.had.
function stepsFrom(n) {
  const want = Math.max(0, n);
  if (!T.task || T.had <= want) return Promise.resolve();
  T.want = T.want === null ? want : Math.min(T.want, want);
  return new Promise((ok) => { T.wants.push(ok); loadTask('told').catch(() => {}); });
}
// The part before what's drawn is here before it's scrolled to.
function oneAhead() {
  clearTimeout(T.aheadT);
  if (T.from && T.had && T.had > T.from - PART) T.aheadT = setTimeout(() => { if (T.from && !document.hidden) stepsFrom(T.from - 2 * PART); }, 400);
}
function stepsHtml(t) {
  // Only its last part, and more as the user scrolls up (T.from: the step it begins with, showMore): a long
  // conversation's page would take longer at every step otherwise.
  if (T.from === null || T.from > t.steps.length) T.from = Math.max(T.had, startAt(t.steps, t.steps.length - PART));
  const turns = foldTurns(t);
  // The changes go in where they were asked, between the steps.
  const cards = (t.changes || []).slice(), items = [];
  const until = (at, i) => { while (cards.length && at && cards[0].at <= at) items.push({ i, card: changeCard(cards.shift()) }); };
  let last = null, k = 0;
  for (let i = T.from; i < t.steps.length; i++) {
    const s = t.steps[i];
    if (s.sub) continue; // a subagent's step: drawn inside its card
    if (i === T.from && i) { while (cards.length && s.at && cards[0].at <= s.at) cards.shift(); } // (those before are further up)
    while (turns[k + 1] && turns[k + 1].from <= i) { k++; last = null; }
    const x = turns[k];
    // What's in a line that's shut isn't drawn, nor looked at (but for what the user did under its words).
    if (x.fold.has(i) && x.line && !Fold.open.has(x.key) && !(t.needsIn || {})[i]) continue;
    if (s.kind === 'made' && !(s.things || []).length) continue; // (its cards moved under the answer)
    if (s.kind === 'compacted' && !compactedOnce(t.steps, i)) continue;
    if (s.kind === 'cmd' && /^pyl crew\b/.test(s.cmd || '') && s.state !== 'error') continue; // its words show as the crew's
    if (s.kind === 'crew') {
      last = null;
      const g = items[items.length - 1];
      if (g && g.crew) g.steps.push({ s, i }); else { until(s.at, i); items.push({ crew: true, s, i, steps: [{ s, i }] }); }
      continue;
    }
    if (sentHere(t, s, i)) continue;
    if (s.kind !== 'cmd') { last = null; until(s.at, i); items.push({ s, i }); continue; }
    if ((t.status === 'running' || t.midway) && s.state === 'run') continue; // what runs is the row over the box (tickLive)
    const read = s.cmd.match(/^read (\S+)$/);
    if (read && (s.image || IS_SHOT.test(read[1]))) continue;
    const d = describe(s.cmd, s.out, s.desc), key = d.icon + '|' + d.text;
    const same = s.state !== 'error' && s.state !== 'run' && !/screenshot/.test(s.cmd) && !T.expanded.has(i);
    if (same && last && last.key === key) { last.n++; continue; }
    until(s.at, i);
    const it = { cmd: true, s, i, d, n: 1, key };
    items.push(it); last = same ? it : null;
  }
  if (sayOn(t.steps.length) && (place.k() === t.steps.length || !turnGoes(t))) items.push({ s: { kind: 'text', text: '', at: Date.now() }, i: t.steps.length });
  let html = '', j = 0;
  T.liveAt = '';
  turns.forEach((x, n) => {
    const l = [];
    while (j < items.length && (n === turns.length - 1 || items[j].i < x.to)) l.push(items[j++]);
    html += turnHtml(t, x, l);
  });
  html += flowHtml(t, items.slice(j));
  return html + cards.map(changeCard).join('');
}
// (What's being written on a card stays, and the keyboard with it: needs.js.)
function renderTask() {
  const was = ownAt(), card = FLOAT ? null : cards.was();
  T.cardMoves = false;
  drawTask(); ownFill(was);
  if (T.cardMoves) cards.go(card); else cards.end();
}
// How the card over the box moves (cardmove.js).
const cards = cardMover({ card: () => $('dcard'), at: () => $('dmove'), dock: () => $('dock'), scroller: () => $('scroller'), clip: () => $('convo') && $('convo').parentElement, over: () => [$('rowdock'), $('plandock')].filter((x) => x && x.firstChild), beat, takes, nearer, fade: FADE, less });
// A turn that folds into its line (foldmove.js).
const foldMoves = foldMover({ holder: () => $('convo'), clip: () => $('convo').parentElement, view: () => $('scroller'), still, takes, fade: FADE });
const sentMoves = sentMover({ holder: () => $('convo'), rows: () => [...$('convo').children].slice(-8).filter((x) => x.matches('.you, .queued, .by, [data-mkey^="q"]')), now: glideNow, even: glideEven, pace: evenPace, still });
// The row under a message, as it's pointed at (msgrow.js).
const rowWords = (m) => (m.comments ? m.comments.items.map((y) => y.text).join('\n') : m.safe || m.text || m.re || m.on || '');
const ownRows = rowUnder({ hover: true, holder: () => (FLOAT || T.member ? null : $('convo')), still, fade: FADE, said: (ok) => toast(ok ? 'Copied.' : 'Couldn’t copy it.'), of: (el) => {
  const t = T.task, d = el.dataset, key = d.mkey || d.wait || (d.i !== undefined ? `m${d.i}` : el.parentElement.dataset.wst !== undefined ? `m${el.parentElement.dataset.wst}` : d.parts ? `c${d.parts}` : ''), id = key.slice(1);
  const m = !t || !key ? null : key === 'mp' ? { text: t.prompt, at: t.created } : key[0] === 'm' ? t.steps[id] : (t.queue || []).find((q) => (key[0] === 'c' ? q.comments && q.comments.id === id : String(q.id) === id));
  if (!m || m.kind === 'compacted' || (el.matches('.say') && Fold.turns.some((y) => y.on && id >= y.from))) return null; // (at work: not final)
  return { key, when: m.at ? esc(clockAt(m.at)) : '', text: el.matches('.youfiles') ? '' : rowWords(m), html: el.matches('.say, .fm-msg') ? (s) => md(loose(s)) : null };
} });
// (With the button down something is being selected: it stays as it is.)
document.addEventListener('mouseover', (e) => { if (!e.buttons) ownRows.point(e.target); });
document.addEventListener('mouseleave', () => ownRows.point(null));
// The row at work, over the box (rowmove.js).
const rowLive = rowMover({ kind: 'mac', at: () => $('rowat'), arrow: iconSvg('chev'), less, still });
function drawTask() {
  lookWants(); // (a moment later, when it's drawn)
  const t = T.task;
  if (!t) { $('main').innerHTML = '<div class="ui-empty"><h2>Conversation not found</h2><p>It may have been removed.</p></div>'; T.built = ''; return; }
  if (FLOAT) { renderFloat(); return; }
  if (T.built !== 'task') buildTask();
  document.title = t.name || t.prompt.split('\n')[0].slice(0, 60);
  const working = t.status === 'running' || t.status === 'needs';
  const busy = t.status === 'running' || (t.status === 'needs' && t.working);

  // The panel beside it: everything the task works with, as tabs (its websites, notes, a terminal,
  // the file open). The task's files are in the conversation, not here. One button shows or hides
  // it. It shows the tab picked, else the one the agent used last.
  // (docs/PANEL.md: it opens for the user's click, or a page they have something to do on.)
  if (T.pane.open === null) T.pane.open = t.paneOpen === null || t.paneOpen === undefined ? !!(t.panel && t.panel.open) : !!t.paneOpen;
  if (t.hands) handsUp(t.hands.id, t.hands.tab);
  else { if (T.pane.hands) handsDown(); T.pane.up = ''; } // (needed again, for a code after Chrome, say: it opens again)
  const { pages, earlier } = paneFit(t);
  const valid = (id) => pages.some((p) => p.tab === id);
  const last = t.panel && pages.find((p) => p.key === t.panel.key);
  const want = valid(T.pane.pick) ? T.pane.pick : valid(t.paneTab) ? t.paneTab : last ? last.tab : t.focus;
  const paneOpen = T.pane.open && pages.length + earlier.length > 0;
  const old = paneOpen && (T.pane.earlier || !pages.length) && earlier.length > 0; // Earlier's list is what's shown
  const cur = !paneOpen || old ? null : pages.find((p) => p.tab === want) || pages[pages.length - 1] || null;
  // Opened, it fades in where it stands; shut, it's gone. The conversation is at its new width at once, what's read where it was.
  const tp = $('main').querySelector('.tp');
  if (tp.classList.contains('open') !== paneOpen) {
    const seen = T.pane.drawn && !T.still, keep = seen && !T.atEnd && topRow();
    tp.classList.toggle('open', paneOpen);
    $('left').classList.toggle('side2', paneOpen);
    if (keep) keep();
    else if (T.atEnd) $('scroller').scrollTop = $('scroller').scrollHeight;
    if (seen && paneOpen) $('pane').animate([{ opacity: 0 }, { opacity: 1 }], 100); // (--d-fade)
  }
  T.pane.drawn = true;
  // An agent: its name (what it does on pointing at it), then its Memory, Hooks and Files. A task: its title.
  const ttl = t.name || t.prompt.split('\n')[0].slice(0, 80), ag = t.kind === 'agent';
  put($('twho'), `<h1 class="ttl"${ag && t.about ? ` title="${esc(t.about)}"` : ''}>${esc(ttl)}</h1>`);
  $('tlinks').hidden = !ag;
  // Each opens in the panel beside, as a tab there; lit while it's the one shown.
  const ownOn = (w) => !!(cur && cur.own === w), ttlOf = (label, title) => `${label}: ${title}`; // (narrow, only their icons show)
  const own = (w, act, icon, label, title, n) => `<button class="ui-button quiet sm${ownOn(w) ? ' on' : ''}" data-act="${act}" aria-pressed="${ownOn(w)}" title="${ttlOf(label, title)}" aria-label="${label}">${ICONS[icon]}<span class="lb">${label}</span>${n ? `<span class="n">${n}</span>` : ''}</button>`;
  const G = t.guests || [], of = offOf(t) ? offSince(offOf(t).since, offOf(t).cloud && navigator.onLine ? 'Down' : 'Offline') : t.there ? (t.there.over ? '' : `${t.there.from}’s`) : !G.length ? '' : G.length > 2 ? `With ${G.length} guests` : `With ${G.join(' and ')}`; // someone else's agent, or one that's shared
  put($('tof'), esc(of)); $('tof').hidden = !of;
  if (t.there) put($('tlinks'), own('made', 'afiles', 'folder', 'Files', 'What it made'));
  else if (ag) put($('tlinks'), own('memory', 'amem', 'mem', 'Memory', `What ${esc(ttl)} keeps`) + own('hooks', 'ahooks', 'bolt', 'Hooks', 'This agent’s hooks', t.hookCount) + own('made', 'afiles', 'folder', 'Files', 'What it made') + own('access', 'aaccess', 'shield', 'Access', 'What it may use'));
  const crewOn = t.crew && !t.crew.ended && t.crew.members && t.crew.members.length;
  $('tfaces').hidden = !crewOn;
  $('tfaces').innerHTML = crewOn ? t.crew.members.map((m) => crewWho(m.name, crewFace(m.name, m.now ? 'busy' : ''))).join('') : '';
  const member = T.member && t.crew && (t.crew.members || []).find((m) => m.name === T.member);
  if (T.member && !member) T.member = null;
  const toggle = pages.length || earlier.length ? `<button class="ui-button ui-icon-button" data-act="${paneOpen ? 'hide' : 'show'}" aria-label="${paneOpen ? 'Hide the panel' : 'Show the panel'}">${ICONS.split}</button>` : '';
  // The switch: always in the same place, at the top right.
  const tg = $('ptoggle');
  tg.hidden = !toggle;
  tg.dataset.act = paneOpen ? 'hide' : 'show';
  tg.setAttribute('aria-label', paneOpen ? 'Hide the panel' : 'Show the panel');
  tg.classList.toggle('on', paneOpen);
  const dot = paneOpen ? '' : t.hands ? 'hands' : t.fresh ? 'new' : '';
  if (dot) tg.setAttribute('aria-label', dot === 'hands' ? 'Show the page that needs you' : 'Show what’s new');
  put(tg, ICONS.split + (dot ? `<span class="pdot ${dot}"></span>` : ''));
  // The panel's layout button, in its own bar: Expand, Open in new window, Open as a tab.
  const lb = $('playout');
  if (lb.dataset.x !== String(T.expand)) { lb.dataset.x = String(T.expand); lb.innerHTML = T.expand ? ICONS.shrink : ICONS.expand; lb.classList.toggle('on', T.expand); }
  // A page opened in a window of its own: said here, with a way to it and back.
  if (cur) cur.away = (t.away || []).includes(cur.tab);
  T.awayTab = cur && cur.away ? cur.tab : '';
  $('paway').hidden = !T.awayTab;
  if (T.awayTab) put($('paway'), `<div>${esc(cur.name)} is in its own window.</div><div class="pawayb"><button class="ui-button" data-act="pwin">Show window</button><button class="ui-button quiet" data-act="pback">Bring back</button></div>`);
  // The tabs: its pages.
  if (paneOpen) {
    // The agent is at work in one only while a command of it is (or was a moment ago), not for the whole turn.
    const since = t.usedAt ? Date.now() - t.usedAt : 0, busy = t.status === 'running' && since < TAB_LATELY ? t.focus : '';
    clearTimeout(T.tabT);
    if (busy && t.usedAt) T.tabT = setTimeout(() => { if (T.task) renderTask(); }, TAB_LATELY - since + 50);
    const on = cur ? cur.tab : '';
    put($('ptabs'), pages.map((p) => `<button class="ptab ${p.tab === on ? 'on' : ''}" data-ptab="${esc(p.tab)}" title="${esc((p.title || p.name) + (p.tab === busy ? ` · ${t.agentName} is working here` : ''))}">${p.kind === 'term' ? '<span class="chip termchip">›</span>' : p.own ? `<span class="fic">${ICONS[{ memory: 'mem', hooks: 'bolt', made: 'folder', access: 'shield' }[p.own]]}</span>` : p.kind === 'file' ? `<span class="fic">${ICONS.file}</span>` : chipOf(small(p)) /* the connection's own icon: this page can't load the site's from the web */}<span class="pn">${esc(p.name)}</span>${p.tab === busy ? '<span class="ui-caret" aria-label="The agent is working here"></span>' : ''}${p.key ? `<span class="pclose" role="button" data-pclose="${esc(p.tab)}" data-pkey="${esc(p.key)}" aria-label="Close ${esc(p.name)}" title="Close">${ICONS.x}</span>` : ''}</button>`).join(''));
    const eb = $('pearl');
    eb.hidden = !earlier.length; eb.classList.toggle('on', old); eb.setAttribute('aria-pressed', old);
    $('pold').hidden = !old;
    if (old) { $('poldfind').hidden = earlier.length < 10; oldList(earlier); }
    { const on = $('ptabs').querySelector('.ptab.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } // the one in front stays in view
  }

  // The conversation
  const scroller = $('scroller');
  const atEnd = T.atEnd;
  // An agent that has had no turn yet: what it's for, in the middle (its header says who it is).
  const fresh = t.kind === 'agent' && !(t.steps || []).length;
  // Just sent, say, or grown long while it's followed at its end: only the last part again.
  const cut = !T.still && T.from !== null && (T.atEnd || T.stick) && t.steps.length - T.from > (T.stick ? 300 : 500);
  if (cut) T.from = null;
  let h = '';
  if (!T.still && !member) inView.before();
  const words = T.drawnOnce && !T.still && !cut && !member ? place.was() : null, steps = stepsHtml(t); // (where the newest words stood: place.js)
  if (!T.from) h = t.kind === 'agent' && !t.prompt
    ? (fresh ? firstHtml(t.first) : '')
    : t.from ? msgHtml({ text: t.prompt, at: t.created, files: t.attached }, t.from, 'first')
    : byHtml(t.there ? { id: 'o', name: t.there.from, n: 0 } : null, youFiles(t.attached, 'p') + `<div class="you" data-i="p">${esc(t.prompt)}</div>`);
  h += steps;
  // (Its sign-in's card may stay while it's at rest: a watch's.)
  const ended = Fold.turns.length && isFolded(Fold.turns[Fold.turns.length - 1]) ? Fold.turns[Fold.turns.length - 1] : null;
  const w = (t.status === 'needs' ? t.waiting === 'sign-in' : t.signin) ? t.waitingOn : null;
  if (t.status === 'needs' && t.waiting === 'sign-in') {
    // The sign-in itself is the card in the dock; here, only while there's no card.
    if (!t.signin) h += `<div class="cline wait"><span class="ui-dot agent"></span><span>Waiting for you to sign in${w ? ` to <b>${esc(w.name)}</b>` : ''}.</span></div>`;
  } else if (t.status === 'needs' && t.waiting === 'manual') {
    const mp = (t.pages || []).find((p) => p.manual && p.handBack && (!t.waitingOn || p.conn === t.waitingOn.id));
    if (mp) h += `<div class="cline wait"><span class="ui-dot agent"></span><span>You’re driving <button class="fm-word" data-ptab="${esc(mp.tab)}">${esc(mp.name || mp.title)}</button>: sign in on the page. The agent carries on once you’re signed in.</span><button class="fm-word" data-manual="${esc(mp.tab)}" data-on="0" data-back="1">Hand back to agent</button></div>`;
  } else if (t.status === 'running' && !T.liveAt) { h += doingRow(t); T.liveAt = 'end'; }
  if (t.error) h += `<div class="say err">${esc(t.error)}</div>`;
  // From other agents, only to know: read with its next turn (src/news.js).
  for (const m of t.news || []) h += msgHtml(m, m.from, 'q' + m.id, { queued: m.id, later: true });
  // Sent while it worked: waiting for the turn to end (or Send now).
  for (const m of t.queue || []) h += m.from ? msgHtml(m, m.from, 'q' + m.id, { queued: m.id }) : m.out ? outHtml(m, t) : m.comments ? byHtml(m.who, partsHtml(m.comments, m.id)) : `<div class="queued" data-wait="q${esc(m.id)}">${byHtml(m.who, youFiles(m.files) + waitWords(m, m.safe || m.text))}<div class="qfoot">${queuedFoot(m, t)}</div></div>`;
  for (const m of T.going) if (Date.now() - m.at >= GOING_MS - 20) h += outHtml({ id: m.id, text: m.text, files: m.files.map((f) => f.path), out: 'going' }, t);
  // What it shows: each turn's are under that turn's answer (its 'files' step). A task that
  // hasn't had a turn since turns kept them (no turnAt): all its files under the last answer.
  if (t.files && t.files.length && !working && !t.turnAt && t.kind !== 'agent') h += outFiles(t.files, kbOf);
  // Cut off by a restart of Pylon: one click carries on where it was.
  if (t.status === 'stopped' && t.interrupted) h += '<div class="cline">Stopped when Pylon restarted.<button class="fm-word" data-act="resume">Continue</button></div>';
  else if (t.status === 'stopped' && !(ended && ended.stopped)) h += '<div class="cline">Stopped.</div>';
  // Under the last message: how long ago it was sent (kept fresh by tickAgo). A turn that has its line says it there, when pointed at.
  const lastAt = (t.steps || []).reduce((m, x) => (!x.sub && (x.kind === 'text' || x.kind === 'you') && x.at > m ? x.at : m), 0);
  const agoHtml = lastAt ? `<span class="ago" data-ago="${lastAt}" title="${esc(new Date(lastAt).toLocaleString())}">${esc(ago(lastAt))}</span>` : '';
  if (agoHtml && !working && !t.midway && !(t.queue || []).length && !ended) {
    // On the right when the last message is the user's own.
    const lastStep = (t.steps || []).filter((x) => !x.sub && (x.kind === 'text' || x.kind === 'you')).pop();
    h += `<div class="cline meta${lastStep && lastStep.kind === 'you' && !lastStep.from && !lastStep.who ? ' mine' : ''}">${agoHtml}</div>`;
  }
  // The row at work stands over it, always last. Once there its room stays, also when the turn is over: nothing comes down.
  T.rowOn = t.status === 'running' && !!T.liveAt && !t.waitsFor;
  if (T.rowOn) T.rowOf = T.id;
  if (T.rowOf === T.id) h += '<div class="rowroom"></div>';
  if (member) h = memberHtml(t, member);
  $('convo').classList.toggle('mview', !!member);
  if (member || t.status !== 'running') T.liveAt = '';
  // Only what came in moves the rest (moving.js): a picture arriving, or the page drawn again, just stays at the end.
  // (A step that's done gets its row only then: that's one that came in too. So are words that had to wait for their place.)
  const said = `${(t.steps || []).length}/${(t.queue || []).length + (t.news || []).length}/${t.status}/${(t.steps || []).filter((x) => x.kind === 'cmd' && x.state === 'run').length}/${place.k()}`, grew = said !== T.said;
  T.said = said;
  const top = scroller.scrollTop, high = scroller.clientHeight, had = rowsNow(), dcard = () => ($('dcard') ? $('dcard').offsetHeight : 0), cardH = dcard();
  const moves = T.drawnOnce && !T.still && !cut, folds = moves && Fold.now && !member, ran = moves && !folds ? runMoves.was() : null;
  const swap = folds ? null : words, sheets = folds ? foldMoves.was() : null, sent = moves && !folds && !member && atEnd ? sentMoves.was() : null;
  if (folds) { glideEnd(); sentMoves.end(); sentMoves.room(0); }
  patch($('convo'), h);
  heard.paint();
  const come = sayFill(); // (a piece of an answer being written: saying.js)
  foldPast(); place.room(swap);
  if (moves && grew && !folds) rowsCome(had);
  tickLive();
  // Pinned over the box while it works: a plan of this turn, or one still open. A finished plan from an
  // earlier message stays where it was in the conversation.
  ownRows.put();
  put($('plandock'), !member && planPinned(t) ? planHtml(t, true) : '');

  renderDock(t, cur, busy, working);
  glideKeep(working && !member);
  T.cardMoves = moves && !member; // (once it's all drawn: renderTask)
  if (T.unfolded) { T.unfolded = false; deckFresh(); }
  largeStays();

  // The bar under the tabs: one for every page beside the task (docs/PANEL.md). A website's is its
  // address; any other page says what goes in it (Frame.set in common.js); this task's own files list
  // is named here. Pages don't draw a header of their own in here.
  put($('pbar'), cur ? barHtml(cur) : '');
  $('pbar').hidden = !cur;
  T.cur = cur;
  let by = 0, closer = 0;
  if (T.stick || (atEnd && !T.still)) T.room.none();
  if (sent) sentMoves.keep(sent, goesOn(t));
  if ((atEnd && !T.still) || T.stick) { scroller.scrollTop = scroller.scrollHeight; if (moves && !folds && (grew || come || scroller.clientHeight !== high)) { by = scroller.scrollTop - top; const n = runMoves.turned(ran) ? by : dcard() !== cardH ? cardPart(by, high - scroller.clientHeight) : 0; glide(n); closer = rise(by - n); } T.stick = false; T.atEnd = true; }
  if (!T.still && !member && !folds) { if (T.atEnd) inView.after(); else inView.follow(); }
  if (sent) sentMoves.go(sent, closer);
  runMoves.go(ran, by); foldMoves.go(sheets); place.go(swap); if (moves && !folds) piecesCome(come, sayEl());
  T.drawnOnce = true;
  T.room.trim();
  if (T.from && !T.moreT && scroller.clientHeight && scroller.scrollHeight - scroller.clientHeight < 1500) T.moreT = setTimeout(() => { T.moreT = null; showMore(); }, 0); // (many steps can be one row)
  sendPane();
  if (T.howOpen) fitMenu();
}
// Which card is above the box, if any.
const cardEl = () => $('dcard') && $('dcard').querySelector('.ask, .fd');
const askOn = () => { const c = cardEl(); return !c ? '' : c.matches('.fd') ? 'folded' : `${c.dataset.nt || T.id} ${c.dataset.qid}`; };
// The first row in view, and a way to put it back there when the conversation is laid out at another width.
function topRow() {
  const sc = $('scroller'), y = sc.getBoundingClientRect().top, row = [...$('convo').children].find((x) => x.getBoundingClientRect().bottom > y);
  if (!row) return null;
  const at = row.getBoundingClientRect().top;
  return () => { sc.scrollTop += row.getBoundingClientRect().top - at; };
}
// Steps opened or closed under a row: the row stays where it is on screen, also when it was held at
// the top far down a long list; what opens comes in under it. A turn's line, or a step in its list: what opened comes into view (openview.js).
const lineKeyOf = (el) => { const l = el.closest('.wlist'); return l ? Number(l.previousElementSibling.dataset.turn) : null; };
function foldStep(b, sel, on, seen) {
  if (!seen && b.closest('#convo') && b.matches('.sum, .wlist [data-exp], .wlist [data-step]')) {
    const line = b.matches('.sum');
    inView.turn({ key: line ? Number(b.dataset.turn) : lineKeyOf(b), step: line ? undefined : sel, el: b, get: () => document.querySelector(sel), on, draw: () => foldStep(b, sel, on, true) });
    return;
  }
  const sc = $('scroller'), y = b.getBoundingClientRect().top, had = new Set($('convo').children);
  T.still = true; renderTask(); T.still = false;
  const now = document.querySelector(sel);
  if (!now) return;
  sc.scrollTop += now.getBoundingClientRect().top - y;
  T.atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40; // (what opened may have put the end far below: new steps don't pull you there)
  // (All a turn's line opens stands in the conversation itself.)
  const next = now.nextElementSibling, l = !on ? [] : now.matches('.sum') ? [...$('convo').children].filter((x) => !had.has(x) && x !== now && x.matches('.wlist')) : next ? [next] : [];
  for (const x of l) if (x.getBoundingClientRect().top < innerHeight) comeIn(x);
  if (!on) foldSoon();
}
// What the row at work opens is the last thing there, right above it: it shows whole, not behind the message box.
function foldLive(on) {
  T.still = true; renderTask(); T.still = false;
  if (!on) return;
  const sc = $('scroller'), box = document.querySelector('.sgroup.now > .sbox');
  T.atEnd = true; sc.scrollTop = sc.scrollHeight;
  comeIn(box);
}
const BAR_ICONS = {
  comment: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z"/></svg>',
  back: ICONS.back, reload: ICONS.reload, clip: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 7.5l-4.7 4.7a2.7 2.7 0 0 1-3.8-3.8l5-5a1.8 1.8 0 0 1 2.6 2.6l-4.9 4.9a.9.9 0 0 1-1.3-1.3l4.4-4.4"/></svg>',
  fwd: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg>',
  plus: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 2.5v11M2.5 8h11"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
  history: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.6"/></svg>',
  more: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>',
  finder: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.5c0-.8.7-1.5 1.5-1.5h3l1.5 1.5h4.5c.8 0 1.5.7 1.5 1.5v5.5c0 .8-.7 1.5-1.5 1.5h-9C2.7 13 2 12.3 2 11.5z"/></svg>',
  today: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.5h11"/></svg>',
  pin: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5h4l-.5 4 2 2v1h-7v-1l2-2z"/><path d="M8 9.5v4"/></svg>',
};
// The bar's three parts, the same for every page: where you are (back, then the address, the
// folder path or the page's name, and a faint detail), what the page offers (its own buttons and
// menus).
function barHtml(cur) {
  if (!cur) return '';
  if (cur.kind === 'web') {
    let addr = cur.url || '';
    try { const u = new URL(addr); addr = `<span class="host">${esc(u.host)}</span>${esc((u.pathname === '/' ? '' : u.pathname) + u.search)}`; } catch (e) { addr = esc(addr); }
    return `<button class="ui-button ui-icon-button tool" data-nav="back" ${cur.back ? '' : 'disabled'} aria-label="Back">${ICONS.back}</button><button class="ui-button ui-icon-button tool" data-nav="reload" aria-label="Reload">${ICONS.reload}</button>
      <div class="addr"><span class="u">${addr}</span></div>`
      + (cur.handBack ? `<button class="ui-button primary sm bbtn" data-manual="${esc(cur.tab)}" data-on="0" data-back="1">Hand back to agent</button>` : '')
      + (cur.conn ? `<button class="ui-button sm mode-pill${cur.manual ? ' manual' : ''}" data-manual="${esc(cur.tab)}" data-on="${cur.manual ? '0' : '1'}" title="${cur.manual ? 'You’re driving: the agent can’t see or use this page. Click for Auto.' : 'The agent can use this page. Click to drive it yourself.'}">${cur.manual ? 'Manual' : 'Auto'}</button>` : '');
  }
  const f = cur.frame || { title: cur.title || cur.name };
  let h = f.back ? `<button class="ui-button ui-icon-button tool" data-fr="back" aria-label="Back">${ICONS.back}</button>` : '';
  const crumbs = f.crumbs && f.crumbs.length ? f.crumbs.map((c, i) => (i < f.crumbs.length - 1 ? `<button class="bcrumb" data-fr="${esc(c.id)}">${esc(c.text)}</button><span class="bsep">/</span>` : `<span class="btitle">${esc(c.text)}</span>`)).join('') : `<span class="btitle">${esc(f.title || cur.name)}</span>`;
  h += `<div class="bwhere" title="${esc(f.title || '')}">${crumbs}${f.meta ? `<span class="bmeta">${esc(f.meta)}</span>` : ''}</div>`;
  let group = null;
  for (const a of f.actions || []) {
    if (a.group !== group) { if (group) h += '</span>'; group = a.group; if (group) h += '<span class="bseg">'; }
    const label = a.icon ? BAR_ICONS[a.icon] || esc(a.label) : esc(a.label);
    const cls = a.icon && !a.label ? 'ui-button ui-icon-button tool' : a.primary ? 'ui-button primary bbtn' : 'ui-button quiet bbtn';
    h += `<button class="${cls}${a.on ? ' on' : ''}" data-fr="${esc(a.id)}" ${a.disabled ? 'disabled' : ''} title="${esc(a.title || a.label)}" aria-label="${esc(a.title || a.label)}"${a.menu ? ' aria-haspopup="menu"' : ''}>${label}${a.icon && a.label ? esc(a.label) : ''}${a.key ? `<span class="ui-kbd">${esc(a.key)}</span>` : ''}${a.menu && !a.icon ? ICONS.chev : ''}</button>`;
  }
  if (group) h += '</span>';
  return h;
}
// Where the page beside it goes, in this page's own coordinates.
/* ---------- An agent's memory, hooks and files, in the panel beside ---------- */
// Shown already: picked there. Else Pylon opens it beside (agent-open), and it comes as a tab.
function paneShow(tab) {
  T.pane.pick = T.pane.mine = tab; T.pane.open = true; T.pane.earlier = false; T.pane.hands = null;
}
// The user opened or shut it: so it stays for this conversation. (Shut while a page needs them: it doesn't open for that again.)
function paneKeep(tab, seen) {
  const t = T.task, p = t && (t.pages || []).find((x) => x.tab === (tab || (T.cur && T.cur.tab)));
  if (!t) return;
  const no = !T.pane.open && t.hands ? t.hands.id : '', F = t.fresh;
  t.panel = Object.assign({}, t.panel, { open: T.pane.open, no }, p ? { key: p.key } : {});
  if (F && (seen || (p && p.key === F.key))) { t.fresh = null; seen = true; } else seen = false;
  call('pane-keep', { id: T.id, open: T.pane.open, no, seen, ...(p ? { key: p.key } : {}) }).catch(() => {});
}
function paneHide() {
  T.pane.open = false; T.pane.hands = null; T.pane.earlier = false; T.expand = false;
  const tp = $('main').querySelector('.tp'); if (tp) tp.classList.remove('expand');
  paneKeep(); renderTask();
}
// The button: the page that needs them, what's new, else where it was.
function paneOn() {
  const t = T.task, F = t.fresh;
  T.pane.hands = null;
  if (t.hands && (t.pages || []).some((p) => p.tab === t.hands.tab)) { paneShow(t.hands.tab); reload(); return; }
  if (F && F.file) { call('task-file', { id: T.id, name: F.file, act: 'open' }).then((r) => { if (r && r.tab) paneShow(r.tab); else T.pane.open = true; paneKeep('', true); reload(); }).catch(() => { T.pane.open = true; paneKeep('', true); renderTask(); }); return; }
  const p = F && (t.pages || []).find((x) => x.key === F.key);
  if (p) { paneShow(p.tab); reload(); return; }
  if (F) { oldOpen(F.key); return; }
  T.pane.open = true; paneKeep(); renderTask();
}
const paneNarrow = () => window.innerWidth < 720; // it covers the conversation there, so it never opens by itself
// A page needs the user's hands: it opens for that, once, and shuts after if it was shut.
function handsUp(id, tab) {
  const H = T.pane.hands, no = (T.task.panel || {}).no;
  if (H && (H.id === id || H.tab === tab)) { H.id = id; return; }
  if (T.pane.up === id || no === id || paneNarrow()) return;
  if (!(T.task.pages || []).some((p) => p.tab === tab)) return;
  T.pane.up = id;
  T.pane.hands = { id, tab, was: T.pane.open };
  T.pane.pick = tab; T.pane.earlier = false; T.pane.open = true;
}
function handsDown() {
  const was = T.pane.hands.was;
  T.pane.hands = null;
  if (!was) { T.pane.open = false; T.expand = false; $('main').querySelector('.tp').classList.remove('expand'); }
}
// As many tabs as fit at a readable width; those used longest ago stand under Earlier.
const paneRoom = () => { const w = $('ptabs') && $('ptabs').parentElement.offsetWidth; return w ? Math.max(1, Math.floor((w - 100 - 44 - 44 - 20) / 124)) : 99; }; // (Earlier, two buttons, room to drag; that row has its full width also while the panel slides)
function paneFit(t) {
  const all = t.pages || [], n = T.pane.open ? paneRoom() : 99;
  if (all.length <= n) return { pages: all, earlier: t.earlier || [] };
  const last = t.panel && all.find((p) => p.key === t.panel.key); // (the same one as is shown: renderTask)
  const want = [T.pane.pick, t.paneTab, last && last.tab, t.focus].find((id) => all.some((p) => p.tab === id));
  const keep = new Set(all.slice().sort((a, b) => (b.tab === want) - (a.tab === want) || (b.at || Infinity) - (a.at || Infinity)).slice(0, n));
  return { pages: all.filter((p) => keep.has(p)), earlier: all.filter((p) => !keep.has(p) && p.key && !p.own).concat(t.earlier || []).sort((a, b) => (b.at || 0) - (a.at || 0)) };
}
const OLD_KIND = { web: 'Website', term: 'Server', note: 'Note', sheet: 'Sheet', design: 'Design', dashboard: 'Dashboard', userapp: 'App', app: 'Calendar', files: 'Files', file: 'File' };
function oldWhen(at) {
  if (!at) return '';
  const d = new Date(at), day = (x) => new Date(x).setHours(0, 0, 0, 0), n = Math.round((day(Date.now()) - day(at)) / 864e5);
  return n < 1 ? ago(at) : n === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}
function oldList(l) {
  const q = l.length < 10 ? '' : T.pane.find.trim().toLowerCase(), hit = l.filter((p) => !q || `${p.name} ${OLD_KIND[p.kind] || ''}`.toLowerCase().includes(q));
  put($('poldlist'), hit.map((p) => `<button class="poldrow" data-pold="${esc(p.key)}" title="${esc(p.title || p.name)}">${p.kind === 'term' ? '<span class="chip termchip">›</span>' : p.kind === 'file' ? `<span class="fic">${ICONS.file}</span>` : chipOf(small(p))}<span class="nm">${esc(p.name)}</span>${(OLD_KIND[p.kind] || '') === p.name || (p.kind === 'term' && !p.conn) ? '' : `<span class="kd">${OLD_KIND[p.kind] || ''}</span>`}<span class="wh">${esc(oldWhen(p.at))}</span></button>`).join('') || '<p class="ui-hint">Nothing by that name.</p>');
}
function oldOpen(key) {
  const p = (T.task.pages || []).find((x) => x.key === key); // (one that only didn't fit)
  if (p) { paneShow(p.tab); reload(); return; }
  call('pane-earlier', { id: T.id, key }).then((r) => { if (r && r.tab) { paneShow(r.tab); reload(); } else toast('That isn’t there any more.'); }).catch((e) => toast(String((e && e.message) || e)));
}
function ownOpen(what) {
  const p = ((T.task && T.task.pages) || []).find((x) => x.own === what);
  if (!p) { call('agent-open', { id: T.id, what }); return; }
  paneShow(p.tab); T.pane.sent = '';
  renderTask(); sendPane();
}
function sendPane() {
  if (FLOAT) return;
  const cur = T.cur;
  // The page beside is drawn over this one: a dialog here stays on the conversation's side (pyl.css).
  const open = $('main').querySelector('.tp.open:not(.expand) .pane');
  document.body.style.setProperty('--panew', (open ? Math.round(window.innerWidth - $('left').getBoundingClientRect().right) : 0) + 'px');
  let msg;
  // A picture open large: the panel beside (a view of its own, drawn over this page) steps aside.
  if (document.querySelector('.picview')) msg = { open: false, tab: '' };
  else if (cur && !T.pane.moving && $('main').querySelector('.tp.open')) {
    const r = $('pbody').getBoundingClientRect();
    const own = parseFloat($('main').querySelector('.tp').style.getPropertyValue('--leftw'));
    msg = { open: true, tab: cur.tab, expand: T.expand, rect: { x: r.left, y: r.top, width: r.width, height: r.height }, vw: window.innerWidth, col: own ? [own, 0, own] : [340, 0.4, 440] }; // (pyl.css .tp.open .pane)
  } else if (T.expand && $('main').querySelector('.tp.open')) {
    // Expanded on a page that isn't a view (Files, or one in its own window): the float still shows.
    const r = $('pbody').getBoundingClientRect();
    msg = { open: false, tab: '', expand: true, rect: { x: r.left, y: r.top, width: r.width, height: r.height }, vw: window.innerWidth };
  } else msg = { open: false, tab: '' };
  const key = JSON.stringify(msg);
  if (key === T.pane.sent) return;
  T.pane.sent = key;
  // Not taken (this page wasn't in front): said again next time.
  call('pane', msg).then((ok) => { if (ok === false && T.pane.sent === key) T.pane.sent = ''; }).catch(() => {});
}
// Expand: the panel takes the whole task page; the conversation floats over it (FLOAT above).
function setExpand(on) {
  if (!T.task || T.built !== 'task') return;
  if (on && !T.pane.open) { T.pane.open = true; paneKeep(); }
  T.expand = !!on;
  $('main').querySelector('.tp').classList.toggle('expand', T.expand);
  T.pane.sent = '';
  renderTask();
}
const NOT_HERE = Object.freeze({ kind: '', sub: '-' }); // (sub: nothing looks at one inside a subagent)
let loading = false, again = '';
// told: something changed somewhere, maybe not here: drawn only if it did. Only the steps it doesn't have come,
// and at first only the last part (T.had: the step it has them from).
async function loadTask(told) {
  if (T.off && T.task) { T.task = asOff(T.task); renderTask(); return; } // (nothing new comes till it's back)
  if (loading) { again = again === 'draw' || told !== 'told' ? 'draw' : 'told'; return; }
  loading = true;
  try {
    const pick = T.pane.mine; // what the user just opened
    const r = await call('task-get', { id: T.id, have: T.have, from: T.task ? T.had : undefined, want: T.want === null ? undefined : T.want, pick });
    let same = false;
    if (r) {
      // Every step keeps its place: those this page doesn't have (yet) are a NOT_HERE each, but for the few in p.old.
      const p = r.part, was = T.task ? T.task.steps : [], old = JSON.stringify(p.old);
      same = !!T.task && p.keep === was.length && !p.steps.length && old === T.old;
      if (!same || p.from !== T.had) {
        const l = new Array(p.from).fill(NOT_HERE);
        for (const [i, s] of p.old) l[i] = s;
        r.steps = l.concat(p.before, was.slice(p.from + p.before.length, p.keep), p.steps);
      } else r.steps = was;
      T.have = p.have; T.had = p.from; T.old = old; T.ahead = p.ahead || null;
      delete r.part;
    }
    const rest = r ? JSON.stringify(Object.assign({}, r, { steps: 0, stepUses: 0 })) : '';
    const draw = told !== 'told' || !same || rest !== T.rest;
    if (r && T.task && T.drawnOnce) saySteps(r, T.task.steps.length);
    T.task = asOff(r); T.rest = rest;
    if (pick && T.pane.mine === pick) { T.pane.mine = ''; paneKeep(pick); }
    if (draw) renderTask();
    if (!begun) begin();
    if (r && r.place && r.place.at !== T.placeAt) { T.placeAt = r.place.at; if (!FLOAT) setTimeout(() => goPlace(r.place.step), 0); }
    oneAhead();
  } finally {
    loading = false;
    if (T.want !== null && !again) { T.want = null; for (const ok of T.wants.splice(0)) ok(); }
    if (again) { const x = again; again = ''; loadTask(x); }
  }
}
function markQ() {
  if (!T.q) return;
  const inRow = !!document.activeElement && document.activeElement.matches('.qcard[data-qid] .otx'); // (Return sends that, not an answer)
  for (const b of document.querySelectorAll('.qcard[data-qid] [data-qi]')) {
    const i = Number(b.dataset.qi);
    b.classList.toggle('sel', !inRow && i === T.q.sel && (b.classList.contains('qi') || !!T.q.moved)); // (under pictures: once the arrows are used)
    b.classList.toggle('on', T.q.on.has(i));
    // (Answered by voice: ticked for the moment it can still be changed.)
    const said = T.voted && T.voted.q === T.q.q.id && T.voted.picked.includes((T.q.q.options[i] || {}).label), k = b.querySelector('.k');
    b.classList.toggle('said', !!said);
    const row = b.classList.contains('qi'); // (rows have a box to tick; under pictures the tick stands where the number does)
    if (row && T.q.q.multi) b.setAttribute('aria-checked', T.q.on.has(i));
    else if (k && (T.q.q.multi || said || k.textContent === '✓')) k.textContent = said || T.q.on.has(i) ? '✓' : T.q.q.multi ? '' : i + 1;
  }
}
// A question that answers itself (Update Pylon): its row fills as the time runs out. Main keeps
// the clock and decides, also while it's folded or behind another; any key or click starts it over. What's written on it holds it,
// and what's in the box holds the first one.
function countQ() {
  clearInterval(T.qTimer);
  const l = deckOrder(deckHere(), (T.task.cards || []).filter((c) => c.k !== 'open' || c.acts || c.task !== T.id)), autos = l.filter((c) => c.auto), said = new Map();
  if (!autos.length) return;
  const auto = T.q && T.q.q.auto;
  const draw = () => {
    const box = !!(($('replyText') && $('replyText').value.trim()) || T.att.length);
    for (const c of autos) {
      const key = deckKey(c), on = ownHas(key) || (box && c === l[0]);
      if (on !== said.get(key)) { said.set(key, on); call('ask-writing', { id: c.task, q: c.q, on, float: FLOAT }); }
    }
    const f = document.querySelector('.qcard[data-qid] .qfill'), t = document.querySelector('.qcard[data-qid] .qt');
    if (!f || !t || !auto) return;
    if (!auto.until) { f.style.width = '0'; t.textContent = `waits for ${auto.waits}`; return; }
    const left = Math.max(0, auto.until - Date.now());
    f.style.width = `${Math.min(100, 100 * (1 - left / auto.ms)).toFixed(1)}%`;
    t.textContent = `in ${Math.ceil(left / 1000)}s`;
  };
  draw();
  T.qTimer = setInterval(draw, 200);
}
function pickQ(i) {
  if (!T.q) return;
  if (!T.q.q.multi) { sendQ([i]); return; }
  if (T.q.on.has(i)) T.q.on.delete(i); else T.q.on.add(i);
  T.q.sel = i;
  markQ();
}
// What's ticked or clicked, with what's written on the card and in the box: they go together.
// → whether it went.
// box: from the box, so its own question, which may be folded. (Sent from the card, what's in the box for it goes along: boxToo.)
async function sendQ(picked, skip, words, files, box) {
  const was = box ? T.boxQ : T.q;
  if (!was) return false;
  if (!box && !skip && !picked && was === T.boxQ && !T.replyTo && !T.sending && boxHas()) return boxToo();
  const q = was.q, id = was.task, key = `${id} ${q.id}`, own = ownOf(key);
  if (!skip && own.wait) { toast('Still adding files.'); return false; }
  const idx = picked || Array.from(was.on).sort((a, b) => a - b);
  const text = [String(words || '').trim(), own.text.trim()].filter(Boolean).join('\n'), all = (files || []).concat(own.files.map((f) => f.path));
  if (!skip && all.length > 20) { toast('Up to 20 files a message.'); return false; }
  if (!skip && !idx.length && !text && !all.length) { const o = document.querySelector('.qcard[data-qid] .otx') || $('replyText'); if (o) o.focus(); return false; }
  T.sent.add(key); own.sent = true;
  const back = () => { if (T.sent.delete(key) && T.task) renderTask(); }, goes = call('task-answer', skip ? { id, q: q.id, choice: 'skip' } : { id, q: q.id, choice: 'answer', picked: idx.map((i) => q.options[i].label), text, files: all })
    .then(() => { OWN.delete(key); setTimeout(back, 1500); return true; }, () => { own.sent = false; back(); return false; }); // (it didn't go, or it's still asked: it's there again, with all of it)
  renderTask();
  return goes;
}
// What's in the box, as the answer to its question, with all that's on the card. → whether it went.
const boxHas = () => !!$('replyText') && !!($('replyText').value.trim() || T.att.length || T.attWait);
async function boxToo() {
  if (T.attWait) { toast('Still adding files.'); return false; }
  const text = $('replyText').value.trim(), with0 = T.att.slice();
  T.sending = true;
  let went = false;
  try { went = await sendQ(undefined, false, text, with0.map((f) => f.path), true); } finally { T.sending = false; }
  if (!went) return false;
  T.att = T.att.filter((f) => !with0.includes(f));
  if ($('replyText').value.trim() === text) emptyBox('replyText');
  T.stick = true;
  setTimeout(loadTask, 150);
  return true;
}
function answer(v) {
  const c = T.card;
  if (!c || !T.opts) return;
  if (v === 'deny' && c.task === T.id) { T.saidNo = true; T.focusReply = true; }
  for (const b of document.querySelectorAll('[data-answer]')) b.disabled = true;
  call('task-answer', { id: c.task, q: c.q, choice: v });
}

document.addEventListener('click', async (e) => {
  const el = (sel) => e.target.closest(sel);
  let b;
  if (heard.click(e)) return;
  // An artboard an agent speaks of: there, beside the conversation.
  if ((b = el('[data-dlink]'))) { e.preventDefault(); call('design-link', { task: T.id, to: b.dataset.dlink }).catch((err) => toast(String(err.message || err))); return; }
  if ((b = el('[data-try]'))) { if (T.sending) return; T.sending = true; T.stick = true; call('task-reply', { id: T.id, text: b.dataset.try, files: [] }).then(loadTask).catch(() => {}).finally(() => { T.sending = false; }); return; }
  if ((b = el('[data-how]'))) { setHow(b.dataset.how, b.dataset.v || '', b.dataset.agent || ''); return; }
  if ((b = el('[data-manual]'))) { call('tab-manual', { id: b.dataset.manual, on: b.dataset.on === '1', back: b.dataset.back === '1' }).then(reload).catch(() => {}); return; }
  if ((b = el('[data-unatt]'))) { T.att.splice(Number(b.dataset.unatt), 1); drawAtt(); return; }
  if ((b = el('[data-outpic], [data-attview], [data-picture]'))) {
    pictureViewer(b, { host: document.body, close: closePic, thumb: (item) => T.thumbs[item.dataset.attview || item.dataset.thumbkey], load: ({ dataset: d }) => {
      if (d.outpic) return call('task-file', { id: T.id, name: d.outpic, act: 'full' });
      if (d.picture) return call('thing-pic', T.task.there ? { there: T.id, id: d.picture } : { id: d.picture, big: true });
      return call('attach-full', d.attview);
    } });
    sendPane();
    return;
  }
  if ((b = el('[data-attopen]'))) { call('attach-open', { id: T.id, path: b.dataset.attopen }).then((r) => { if (r && r.tab) { paneShow(r.tab); reload(); } }).catch(() => {}); return; }
  if ((b = el('[data-thing]'))) { openThing(b); return; }
  if ((b = el('[data-allcards]'))) { T.allCards.add(b.dataset.allcards); renderTask(); return; }
  if ((b = el('[data-msg]'))) { if (!b.matches('.fm-cut') || getSelection().isCollapsed) foldMsg(b.dataset.msg); return; } // (words picked in it stay so)
  if (T.howOpen && !el('.howwrap')) { toggleHow(); }
  if ((b = el('[data-pclose]'))) { const tab = b.dataset.pclose; if (T.task.hands && T.task.hands.tab === tab) { paneHide(); return; } /* still needs them: only shut, with its dot */ if (T.pane.pick === tab) T.pane.pick = ''; if (T.pane.mine === tab) T.pane.mine = ''; call('task-pane-close', { task: T.id, tab: b.dataset.pclose, key: b.dataset.pkey }).then(reload); return; }
  if ((b = el('[data-runcmd]'))) {
    b.disabled = true;
    call('task-run-cmd', { id: T.id, cmd: b.closest('[data-run]').dataset.run, said: Number(b.closest('[data-run]').dataset.said) }).then((r) => {
      b.disabled = false; // the card stays as it is when nothing in it changed
      if (r && r.busy) toast('The terminal is still running a command.');
      if (r && r.tab) { paneShow(r.tab); }
      reload();
    }).catch(() => { b.disabled = false; });
    return;
  }
  if ((b = el('[data-runshow]'))) { const p = (T.task.pages || []).find((x) => x.key === 'term'); if (p) { paneShow(p.tab); renderTask(); } return; }
  if ((b = el('[data-runcopy]'))) { call('copy', b.closest('[data-run]').dataset.copy); runCopied(b); return; }
  if ((b = el('[data-runat]'))) { foldRun(b); return; }
  if ((b = el('[data-runopen]'))) { if (!runPicked(b)) foldRun(b); return; }
  if ((b = el('[data-pold]'))) { oldOpen(b.dataset.pold); return; }
  if ((b = el('[data-ptab]'))) { paneShow(b.dataset.ptab); renderTask(); reload(); return; }
  if ((b = el('[data-online]'))) { call('project-online-open', { project: b.dataset.online }); return; }
  if ((b = el('[data-open]'))) { call('open-task', b.dataset.open); return; }
  if ((b = el('[data-jobgo]'))) { const [project, job] = b.dataset.jobgo.split(':'); call('project-job-open', { id: project, job }); return; }
  if ((b = el('[data-answer]'))) { answer(b.dataset.answer); return; }
  if ((b = el('[data-qi]'))) { b.blur(); pickQ(Number(b.dataset.qi)); return; } // (the lit row says where the keys are, not a ring left by the click)
  if ((b = el('[data-q]'))) { sendQ(undefined, b.dataset.q === 'skip'); return; }
  if ((b = el('[data-pay]'))) {
    e.preventDefault();
    const f = $('payForm');
    const values = b.dataset.pay === 'pay' && f ? Object.fromEntries([...f.querySelectorAll('input, select')].map((i) => [i.name, i.value])) : {};
    b.disabled = true;
    call('task-pay', { id: T.card.task, q: f ? f.dataset.qid : '', choice: b.dataset.pay, values });
    return;
  }
  if ((b = el('[data-key]'))) {
    e.preventDefault();
    const f = $('keyForm');
    const values = b.dataset.key === 'save' && f ? Object.fromEntries([...f.querySelectorAll('input')].map((i) => [i.name, i.value])) : {};
    b.disabled = true;
    call('task-key', { id: T.card.task, q: f ? f.dataset.qid : '', choice: b.dataset.key, values });
    return;
  }
  if ((b = el('[data-file]')) && !b.matches('.aud')) {
    if (T.task.fresh && T.task.fresh.file === b.dataset.file) { paneKeep('', true); renderTask(); }
    const act = b.dataset.fact;
    call('task-file', { id: T.id, name: b.dataset.file, act }).then((r) => { if (act === 'open' && r && r.tab) { paneShow(r.tab); reload(); } }).catch(() => {});
    return;
  }
  if ((b = el('[data-signin]'))) { const x = b; x.disabled = true; setTimeout(() => { x.disabled = false; }, 2500); call('task-signin', { id: T.card.task, q: T.card.q, choice: x.dataset.signin }); return; }
  if ((b = el('[data-guide]'))) { b.disabled = true; call('task-guide', { id: T.card.task, q: T.card.q, choice: b.dataset.guide }); return; }
  if ((b = el('[data-dgo]'))) { call('open-task', { id: b.dataset.dgo, q: T.card.q }); return; }
  // The card of something to do on a page: that page beside this conversation, also another agent's.
  if (T.card && onTurn(e)) { call('card-page', { id: T.card.task, q: T.card.q, beside: FLOAT ? '' : T.id }).then((r) => { if (r && r.tab) { paneShow(r.tab); renderTask(); reload(); } }).catch((err) => toast(String((err && err.message) || err))); return; }
  if (el('#dcard [data-more]')) { moreWords(); return; }
  if ((b = el('[data-plan]'))) { if (T.groups.has('plan')) T.groups.delete('plan'); else T.groups.add('plan'); renderTask(); return; }
  if ((b = el('[data-agent]'))) { const g = 'a' + b.dataset.agent; if (T.groups.has(g)) T.groups.delete(g); else T.groups.add(g); renderTask(); return; }
  if ((b = el('[data-member]'))) { T.member = b.dataset.member; T.stick = true; renderTask(); const r = $('mtalkText'); if (r) r.focus(); return; }
  if ((b = el('[data-cgrp]'))) { const g = b.dataset.cgrp; if (T.groups.has(g)) T.groups.delete(g); else T.groups.add(g); renderTask(); return; }
  // An app's or site's icon in a row of steps: its page, beside the task.
  if ((b = el('[data-use]'))) { call('task-show', { id: T.id, use: b.dataset.use }).then((r) => { if (r && r.tab) { paneShow(r.tab); reload(); } }).catch((err) => toast(String((err && err.message) || err))); return; }
  if ((b = el('[data-turn]'))) { foldTurn(b); return; }
  if ((b = el('[data-step]'))) { // (words picked in it stay so)
    if (!getSelection().isCollapsed || e.target.closest('a')) return;
    const k = 's' + b.dataset.step, on = !T.groups.has(k);
    if (on) T.groups.add(k); else T.groups.delete(k);
    foldStep(b, `[data-step="${b.dataset.step}"]`, on);
    return;
  }
  if ((b = el('[data-doing]'))) {
    const k = b.dataset.doing, D = T.doing, on = k ? !D.on.has(k) : !D.open;
    if (!k) { D.open = on; const l = runningOf(T.task); if (on && l.length === 1) D.on.add(l[0].key); } else if (on) D.on.add(k); else D.on.delete(k);
    if (k) foldStep(b, `[data-doing="${k}"]`, on); else foldLive(on);
    if (k && on) { const sc = $('scroller'); T.atEnd = true; sc.scrollTop = sc.scrollHeight; } // (it's near the end too: what opened shows whole)
    doingLoad();
    return;
  }
  if ((b = el('[data-dcmd]'))) { const k = b.dataset.dcmd, D = T.doing; if (D.cmds.has(k)) D.cmds.delete(k); else D.cmds.add(k); foldStep(b, `[data-dcmd="${k}"]`, false); return; }
  if ((b = el('[data-scmd]'))) { const i = Number(b.dataset.scmd); if (T.cmds.has(i)) T.cmds.delete(i); else T.cmds.add(i); foldStep(b, `[data-scmd="${i}"]`, false); return; }
  if ((b = el('[data-scopy]'))) {
    const s = T.task.steps[Number(b.dataset.scopy)], f = s && /^(?:read|edit|write) ([\s\S]+)$/.exec(s.cmd);
    if (s) navigator.clipboard.writeText(f ? f[1] : s.cmd).then(() => toast('Copied.'), () => toast('Couldn’t copy it.'));
    return;
  }
  if ((b = el('[data-exp]'))) { const i = Number(b.dataset.exp); const on = !T.expanded.has(i); if (on) T.expanded.add(i); else T.expanded.delete(i); foldStep(b, `[data-exp="${i}"]`, on); return; }
  if ((b = el('[data-nav]'))) { if (T.cur) call('pane-nav', { tab: T.cur.tab, what: b.dataset.nav }); return; }
  if ((b = el('[data-fr]'))) { const r = b.getBoundingClientRect(); if (T.cur) call('frame-act', { tab: T.cur.tab, id: b.dataset.fr, rect: { x: r.left, y: r.top, width: r.width, height: r.height } }); return; }
  if ((b = el('[data-creply]'))) {
    const c = (T.task.changes || []).find((x) => ckey(x) === b.dataset.creply);
    T.replyTo = T.replyTo && T.replyTo.key === b.dataset.creply ? null : c ? { key: ckey(c) } : null;
    if (T.replyTo) T.openChanges.add(T.replyTo.key);
    pointAt(T.replyTo ? T.replyTo.key : '');
    renderTask();
    if (T.replyTo && $('replyText')) $('replyText').focus();
    return;
  }
  if ((b = el('[data-ctoggle]')) && !el('button')) { const k = b.dataset.ctoggle; if (T.openChanges.has(k)) { T.openChanges.delete(k); if (T.replyTo && T.replyTo.key === k) { T.replyTo = null; pointAt(''); } } else T.openChanges.add(k); renderTask(); return; }
  if ((b = el('[data-cback]'))) {
    const id = b.dataset.cback;
    b.disabled = true;
    const undo = (force) => call('comment-undo', { id, force });
    undo(false).then(async (r) => {
      if (r && r.later && await window.ui.confirm(`Put ${r.later.length === 1 ? `“${r.later[0]}”` : 'them'} back?`, `${r.later.length === 1 ? 'It has' : `${r.later.map((x) => `“${x}”`).join(', ')} have`} changed again since. That goes too.`, 'Put back', { danger: true })) await undo(true);
    }).catch(() => {}).then(() => { b.disabled = false; loadTask(); });
    return;
  }
  if ((b = el('[data-part]'))) { call('comment-show', { task: T.id, id: b.dataset.part }).then((r) => { if (r && r.tab) { paneShow(r.tab); renderTask(); reload(); } }).catch(() => {}); return; }
  if ((b = el('[data-waitcopy]'))) { const m = (T.task.queue || []).find((x) => x.id === b.dataset.waitcopy); if (m) { navigator.clipboard.writeText(m.text || ''); toast('Copied'); } return; }
  if ((b = el('[data-takeback]'))) { b.disabled = true; call('task-take-back', { id: T.id, qid: b.dataset.takeback }).then(async (m) => { for (const f of (m && m.files) || []) { try { T.att.push(await call('attach-add', { path: f })); } catch (e) { /* gone */ } } const r = $('replyText'); if (m && r) { r.value = [r.value.trim(), m.text].filter(Boolean).join('\n'); grow(r); sendState(r); r.focus(); } return m; }).catch(() => null).then(async (m) => { await loadTask(); if (!m) toast('It went already'); const Q = m && (m.picked || []).length && T.q && T.q.q.id === m.q && T.q.q.multi && T.q; if (Q) { Q.q.options.forEach((o, i) => { if (m.picked.includes(o.label)) Q.on.add(i); }); markQ(); } }); return; }
  if ((b = el('[data-sendnow]'))) { b.disabled = true; T.stick = true; call('task-send-now', { id: T.id, qid: b.dataset.sendnow }).catch(() => { b.disabled = false; }).then(loadTask); return; }
  if ((b = el('[data-cstop]'))) { const [item, id] = b.dataset.cstop.split('|'); b.disabled = true; call('design-change-stop', { item, id }).then(reload); return; }
  if ((b = el('[data-cundo]'))) { const [item, id] = b.dataset.cundo.split('|'); b.disabled = true; call('design-change-undo', { item, id, msg: Number(b.dataset.msg) }).then(() => { toast('Undone'); reload(); }).catch(reload); return; }
  if ((b = el('[data-hookshow]'))) { call('agent-open', { id: T.id, what: 'hooks', open: b.dataset.hookshow }); return; }
  if ((b = el('[data-pin]'))) { call('shelf-pin', { key: b.dataset.pin, on: b.getAttribute('aria-pressed') !== 'true' }); return; }
  if (!(b = el('[data-act]'))) return;
  const act = b.dataset.act;
  if (act === 'ai') { if (b.dataset.ai === 'settings') call('settings', ((T.task || {}).ai || {}).far ? `ai:${T.task.ai.agent}` : 'ai'); else { b.disabled = true; call('ai-try', (T.task || {}).agent || 'claude').then(reload); } return; }
  if (act === 'talk') { call('talk-begin', T.id).catch((err) => toast(String((err && err.message) || err))); return; }
  if (act === 'unreply') { T.replyTo = null; pointAt(''); renderTask(); return; }
  if (act === 'crewback') { T.member = null; T.stick = true; renderTask(); return; }
  if (act === 'stop') call('task-stop', T.id);
  else if (act === 'resume') { b.disabled = true; call('task-reply', { id: T.id, text: 'Pylon restarted. Continue where you left off (a sign-in you were waiting for may be done by now).' }).catch(() => { b.disabled = false; }); }
  else if (act === 'dnext') deckDo('next');
  else if (act === 'dfold') deckDo('fold');
  else if (act === 'dopen') deckDo('open');
  else if (act === 'hide') paneHide();
  else if (act === 'earlier') { T.pane.earlier = true; T.pane.find = ''; $('poldfind').querySelector('input').value = ''; renderTask(); }
  else if (act === 'saved') call('agent-open', { id: T.id, what: 'files' });
  else if (act === 'amem') ownOpen('memory');
  else if (act === 'afiles') ownOpen('made');
  else if (act === 'ahooks') ownOpen('hooks');
  else if (act === 'aaccess') ownOpen('access');
  else if (act === 'playout') { const r = b.getBoundingClientRect(); call('pane-menu', { x: r.left, y: r.top, height: r.height, vw: window.innerWidth, expand: T.expand, tab: T.cur && !T.cur.away ? T.cur.tab : '' }); }
  else if (act === 'fopen') { T.fopen = true; renderTask(); }
  else if (act === 'fmin') { T.fopen = false; renderTask(); }
  else if (act === 'pback') { if (T.awayTab) call('pane-back', T.awayTab); }
  else if (act === 'pwin') { if (T.awayTab) call('pane-show-window', T.awayTab); }
  else if (act === 'show') paneOn();
  else if (act === 'how') toggleHow('model');
  else if (act === 'effort') toggleHow('effort');
  else if (act === 'add') call('add-conn', {});
  else if (act === 'first-agent') call('new-agent');
  else if (act === 'first-conns') call('choose-conns');
  else if (act === 'attach') pickFiles();
});
// It didn't go: it's in the box again, over what was written since.
const boxAgain = (text, files) => { // (one that didn't go)
  const r = $('replyText');
  T.att = files.concat(T.att);
  if (!r) T.draft = [text, T.draft].filter(Boolean).join('\n');
  else { r.value = [text, r.value].filter(Boolean).join('\n'); r.dispatchEvent(new Event('input', { bubbles: true })); grow(r); }
  drawAtt();
};
// Sent: the box is empty and one line high again.
const emptyBox = (id) => {
  const b = $(id), bar = b && b.closest('.bar2'), h = bar ? bar.offsetHeight : 0, sc = $('scroller'), top = sc ? sc.scrollTop : 0;
  if (!b) return;
  b.value = ''; grow(b); keepDraft();
  const less = h - bar.offsetHeight;
  if (less <= 0 || !sc) return;
  // (It's smaller at once; its top edge and the conversation above come down together.)
  if (T.atEnd) sc.scrollTop = sc.scrollHeight;
  rise(T.atEnd ? sc.scrollTop - top : 0, less);
};
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id === 'payForm') { const b = e.target.querySelector('[data-pay=pay]'); if (b) b.click(); return; }
  if (e.target.id === 'keyForm') { const b = e.target.querySelector('[data-key=save]'); if (b) b.click(); return; }
  if (e.target.id === 'mtalk') {
    const text = $('mtalkText').value.trim(), name = T.member;
    if (!text || !name) return;
    emptyBox('mtalkText');
    T.stick = true;
    call('crew-talk', { id: T.id, name, text }).then(loadTask).catch((err) => toast(String(err && err.message || err)));
    setTimeout(loadTask, 150);
    return;
  }
  if (e.target.id !== 'reply') return;
  const text = $('replyText').value.trim();
  if (T.sending || (!text && !T.att.length)) return;
  if (T.attWait) { toast('Still adding files.'); return; }
  const t = T.task;
  // A question waiting: what's written in the box is the answer, in the user's own words.
  // Files with it go with the answer. (Replying to a change, it's for that change.)
  if (T.boxQ && !T.replyTo) {
    await boxToo();
    return;
  }
  if (T.replyTo) {
    if (!text) return;
    const [item, id] = T.replyTo.key.split('|');
    try { await call('design-change-reply', { item, id, text }); } catch (err) { return; }
    emptyBox('replyText');
    T.replyTo = null;
    pointAt('');
    await loadTask();
    return;
  }
  // The box is free at once: to another Mac it takes a while, and what's written meanwhile is the next message.
  // (Until it's through it stays in what's kept of the box: this page may close.)
  const files = T.att, g = { id: `g${Date.now()}`, text, files, at: Date.now() }, over = () => { clearTimeout(g.t); T.going = T.going.filter((x) => x !== g); };
  T.att = [];
  T.going.push(g);
  emptyBox('replyText');
  keepDraft(true);
  if (files.length) drawAtt();
  g.t = setTimeout(() => { T.stick = true; renderTask(); }, GOING_MS);
  try { await call('task-reply', { id: T.id, text, files: files.map((f) => f.path) }); } catch (err) { over(); boxAgain(text, files); keepDraft(true); renderTask(); toast(String((err && err.message) || err)); return; }
  over();
  keepDraft(true);
  T.saidNo = false;
  T.stick = true;
  await loadTask();
});
// Files dropped anywhere on the page, or pasted into the box, go with the message.
const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
document.addEventListener('dragover', (e) => { if (hasFiles(e) && attBox()) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; document.body.classList.add('dropping'); } });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', (e) => { document.body.classList.remove('dropping'); if (hasFiles(e) && attBox()) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
document.addEventListener('paste', (e) => {
  const files = e.clipboardData && Array.from(e.clipboardData.files || []);
  if (files && files.length && e.target === attBox()) { e.preventDefault(); addFiles(files); }
});
for (const ev of ['focusin', 'focusout']) document.addEventListener(ev, (e) => { if (e.target.matches('.qcard[data-qid] .otx')) setTimeout(markQ); });
document.addEventListener('mouseover', (e) => { const b = e.target.closest && e.target.closest('.qcard .qi'); if (b && T.q && T.q.sel !== Number(b.dataset.qi)) { T.q.sel = Number(b.dataset.qi); markQ(); } });
// (What's typed in a card's fields stays with it, in this page only, until it's settled.)
document.addEventListener('input', (e) => { if (e.target.matches('#dcard .keyfields [name]') && T.cardKey) T.vals.set(T.cardKey, Object.assign(T.vals.get(T.cardKey) || {}, { [e.target.name]: e.target.value })); if (e.target.id === 'mtalkText') grow(e.target); if (e.target.id === 'replyText') { grow(e.target); sendState(e.target); } });
// Send is dimmed with nothing to send; while the task works (Stop beside it) it's hidden instead.
function sendState(r) {
  keepDraft();
  const b = $('sendBtn');
  if (!b) return;
  const empty = !r.value.trim() && !T.att.length;
  const stops = b.dataset.busy && b.nextElementSibling, was = b.classList.contains('hid'); // (empty, it gives its place to Stop, where there's one)
  b.classList.toggle('hid', !!stops && empty); b.classList.toggle('off', !stops && empty);
  if (was !== b.classList.contains('hid')) comeIn(was ? b : b.nextElementSibling);
}
document.addEventListener('keydown', (e) => {
  // Tab in the empty box: the suggested next task goes in, to send or change.
  if (e.target.id === 'replyText' && e.key === 'Tab' && !e.shiftKey && T.ghost && !e.target.value) { e.preventDefault(); e.target.value = T.ghost; grow(e.target); e.target.dispatchEvent(new Event('input', { bubbles: true })); return; }
  if (e.target.id === 'replyText' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('reply').requestSubmit(); return; }
  if (e.target.id === 'mtalkText' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('mtalk').requestSubmit(); return; }
  if (e.key === 'Escape' && T.member && !document.querySelector('.ask')) { T.member = null; T.stick = true; renderTask(); return; }
  // The agent's question: numbers pick (or tick), ↑/↓ move, return answers, esc skips.
  if (T.q && document.querySelector('.qcard')) {
    const n = T.q.q.options.length, otx = document.querySelector('.qcard[data-qid] .otx');
    if (e.target.id === 'replyText') {
      // In the box: ↑ from an empty box goes up to the card's row, and from that one, empty, to the answers.
      if (e.key === 'ArrowUp' && !e.target.value) { e.preventDefault(); otx.focus(); }
      return;
    }
    if (e.target === otx) {
      if (e.key === 'ArrowUp' && n && !otx.value) { e.preventDefault(); otx.blur(); T.q.sel = n - 1; T.q.moved = true; markQ(); }
      else if (e.key === 'ArrowDown' && !otx.value) { e.preventDefault(); $('replyText').focus(); }
      return;
    }
    if (/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[1-9]$/.test(e.key) && Number(e.key) <= n) { e.preventDefault(); pickQ(Number(e.key) - 1); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
      e.preventDefault();
      if (e.key === 'ArrowDown' && T.q.sel === n - 1) { otx.focus(); return; }
      T.q.sel = (T.q.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; T.q.moved = true; markQ();
    } else if (/^Arrow(Left|Right)$/.test(e.key) && withPics(T.q.q)) { e.preventDefault(); T.q.sel = (T.q.sel + (e.key === 'ArrowRight' ? 1 : n - 1)) % n; T.q.moved = true; markQ(); }
    else if (e.key === 'Enter' && n) { e.preventDefault(); if (T.q.q.multi && T.q.on.size) sendQ(); else pickQ(T.q.sel); }
    else if (e.key === 'Escape') { e.preventDefault(); if (!ownHas(T.cardKey)) sendQ(undefined, true); } // (not over something written: × does)
    else if (e.key.length === 1 && e.key !== ' ') { if (T.q.task === T.id) otx.focus(); else toBox(); } // a letter: it's typed there
    return;
  }
  // Answering a question from the keyboard: 1, 2, 3, the arrows and Enter, Esc for no.
  if (!T.opts || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
  const n = Number(e.key);
  if (n >= 1 && n <= T.opts.length) { e.preventDefault(); answer(T.opts[n - 1].v); }
  else if (e.key === 'Escape') { e.preventDefault(); answer('deny'); }
  else if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); T.opt = (T.opt + (/Down|Right/.test(e.key) ? T.opts.length - 1 : 1)) % T.opts.length; renderTask(); }
  else if (e.key === 'Enter') { e.preventDefault(); answer(T.opts[T.opt].v); }
});
const deckFresh = nextCard(() => { const c = $('dcard') && $('dcard').querySelector('.ask'); return c && (c.closest('.stk') || c); }, askOn);
let soon = null;
// A workspace with no agent yet: its recent conversations, as they go on, until it has one.
const recent = () => { clearTimeout(soon); soon = setTimeout(async () => { const [r, st] = await Promise.all([call('tasks-recent'), call('ws-start')]); if (!st) { call('ws-home'); return; } T.recent = r; T.start = st; renderPick(); }, 300); };
// reload: something on this page changed too, so it's drawn. told: something changed somewhere; drawn if it did here.
let mustDraw = false;
const reload = (how) => { if (!T.id) { if ($('pick')) recent(); return; } if (how !== 'told') mustDraw = true; clearTimeout(soon); soon = setTimeout(() => { const x = mustDraw; mustDraw = false; loadTask(x ? 'draw' : 'told'); }, 80); };
const told = () => reload('told');
api.on('tasks', told);
// On screen again: what came while it was away, at once. (Told while it's still starting, that says itself when it has drawn.)
let begun = false;
api.on('shown', () => { if (T.id && !FLOAT && begun) loadTask('told').then(sayDrawn).catch(() => {}); else told(); });
// It has drawn: Pylon shows it (until then the conversation before is on screen), and gives what was typed for it since the click.
async function drawn() {
  await new Promise((ok) => { requestAnimationFrame(() => setTimeout(ok, 0)); setTimeout(ok, 50); }); // (a window that isn't seen draws no frames)
  return ((await call('task-drawn')) || {}).typed || '';
}
// Its conversation is here for the first time (a load before it may have failed).
function begin() {
  begun = true;
  keysToBox();
  if (FLOAT) takeDraft(); else sayDrawn(takeDraft).catch(() => {});
}
async function sayDrawn(before) {
  const said = drawn();
  if (before) await before();
  const had = $('replyText') ? $('replyText').value.length : 0;
  return typed(await said, had);
}
// Those words, after those that were in the box (had) and before what's typed since. A Return among them sends what's
// before it, but not to a card, nor with words that were in the box already: those were never seen.
async function typed(text, had) {
  let r = $('replyText');
  if (!text || !r) return;
  const [first, ...more] = text.split('\r'), rest = more.join('\n');
  r.value = r.value.slice(0, had) + first + r.value.slice(had);
  if (more.length && !T.card && !had) {
    const later = rest + r.value.slice(had + first.length);
    r.value = r.value.slice(0, had + first.length);
    $('reply').requestSubmit();
    for (let k = 0; k < 60 && r.value; k++) await new Promise((ok) => setTimeout(ok, 50)); // (it's emptied once that one went)
    r = $('replyText');
    if (!r || !later) return;
    r.value = later + r.value;
  } else if (rest) r.value = r.value.slice(0, had + first.length) + '\n' + rest + r.value.slice(had + first.length);
  r.dispatchEvent(new Event('input', { bubbles: true }));
}

// Its card was answered on another Mac: it says so where its buttons were, for a moment, then goes.
api.on('answered', (x) => {
  if (!x) return;
  // Answered here too, but that one got there first: its card is gone already, and is back to say so. (With another card open, or
  // folded, a word over the page does.)
  const key = `${x.task} ${x.q}`, lost = T.sent.has(key);
  if (lost && !T.card && T.task) { T.sent.delete(key); renderTask(); }
  const c = T.cardKey === key && document.querySelector(`#dock .ask[data-qid="${CSS.escape(x.q)}"]`);
  if (!c) { if (lost) toast(`Answered on ${x.by}`); return; }
  const was = FLOAT ? null : cards.was();
  const w = c.offsetWidth, h = c.offsetHeight; // it keeps its size
  c.style.animation = 'none';
  Object.assign(c.style, { boxSizing: 'border-box', width: `${w}px`, minHeight: `${h}px` });
  for (const e of c.querySelectorAll('button, input, select')) e.disabled = true;
  const d = document.createElement('div');
  d.className = 'answered'; d.setAttribute('role', 'status');
  d.innerHTML = `${ICONS.check || ''}<span>Answered on ${esc(x.by)}</span>`;
  for (const e of c.querySelectorAll('.qlist, .fm-words, .askx')) e.remove();
  c.append(d);
  if (was) cards.go(was);
  holdCard(2000, true);
});
api.on('designs', reload);
api.on('asks', reload);
// The part a change is on, lit up in the app: while its card is hovered, or replied to. (A design's come as comments: pointPart.)
let pointed = '';
function pointAt(key) {
  const want = key || (T.replyTo ? T.replyTo.key : '');
  if (want === pointed) return;
  // An app's page stops outlining the one pointed at before.
  if (pointed.startsWith('app:') && !want.startsWith(pointed.split('|')[0] + '|')) call('design-change-point', { item: pointed.split('|')[0], id: '' });
  pointed = want;
  const [item, id] = want ? want.split('|') : ['', ''];
  if (item.startsWith('app:')) call('design-change-point', { item, id });
}
document.addEventListener('mouseover', (e) => { const c = e.target.closest && e.target.closest('[data-chg]'); pointAt(c ? c.dataset.chg : ''); pointPart(e.target.closest && e.target.closest('[data-part]')); });
document.addEventListener('mouseleave', () => { pointAt(''); pointPart(null); });
let partOn = '';
function pointPart(el) {
  const id = el ? el.dataset.part : '';
  if (id === partOn) return;
  if (partOn) call('comment-point', { id: partOn, on: false }).catch(() => {});
  partOn = id;
  if (id) call('comment-point', { id, on: true }).catch(() => {});
}
// A comment's pin clicked on its page: the message it went in, brought into view, outlined for a moment.
api.on('commentfocus', async (m) => {
  if (!T.task || !m || m.task !== T.task.id) return;
  if (m.sent) { T.stick = true; loadTask(); return; } // just sent: the end, as with one sent from here
  T.hotPart = m.id;
  await stepsFrom(0);
  if (!showMore(true)) renderTask();
  const el = document.querySelector(`[data-parts="${CSS.escape(String(m.id).split(':')[0])}"]`);
  if (el) jumpTo(el);
  clearTimeout(T.hotPT);
  T.hotPT = setTimeout(() => { T.hotPart = ''; renderTask(); }, 2600);
});
// To a place in the conversation (el), at once: the end isn't followed there.
function jumpTo(el) {
  glideEnd();
  T.stick = false;
  el.scrollIntoView({ block: 'center' });
  const sc = $('scroller');
  T.atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40;
}
const showAt = (el) => el.scrollIntoView({ block: el.offsetHeight > $('scroller').clientHeight / 2 ? 'start' : 'center' });
// Come from the history of Needs you, or a job of a project: at step n, in the middle, with its turn's line opened when it's in
// there. A message between agents is open then.
async function goPlace(n) {
  if (!T.task || !(n >= 0)) return;
  glideEnd();
  T.stick = false; T.atEnd = false; T.member = null;
  if (T.from === null || T.from > n) {
    await stepsFrom(n - PART);
    if (!T.task || T.had > n) return;
    T.from = Math.max(T.had, startAt(T.task.steps, n - 40));
  }
  const s = T.task.steps[n], msg = !!s && (s.kind === 'sent' || (s.kind === 'you' && !!s.from)), box = () => (msg ? document.querySelector(`#convo [data-mkey="m${n}"]`) : null);
  if (msg) T.msgs.add('m' + n);
  T.still = true; renderTask(); T.still = false;
  const x = Fold.turns.find((y) => n >= y.from && n < y.to);
  if (x && x.fold.has(n) && x.line) {
    if (x.key < x.from) { await stepsFrom(x.key); if (T.had <= x.key) T.from = x.key; }
    Fold.open.add(x.key); Fold.kept.delete(x.key);
    T.still = true; renderTask(); T.still = false;
    const l = [...document.querySelectorAll('#convo .wst')].filter((e) => Number(e.dataset.wst) <= n && Number(e.dataset.wst) >= x.from), e = l.pop();
    // (What it wrote after some words is in those: they open too.)
    if (e && msg && !box()) { T.groups.add('s' + e.dataset.wst); T.still = true; renderTask(); T.still = false; }
    const to = box() || e;
    if (to) { showAt(to); T.atEnd = false; return; }
  }
  // Which row it's in: each has its step before it, for this one drawing.
  T.still = true; T.placing = n; renderTask(); delete T.placing;
  const all = [...$('convo').children], marks = all.filter((e) => e.dataset.at !== undefined), top = Math.max(...marks.map((e) => Number(e.dataset.at)));
  const mark = marks.filter((e) => Number(e.dataset.at) === top).pop(), rows = all.filter((e) => e.dataset.at === undefined), k = mark ? rows.indexOf(mark.nextElementSibling) : -1;
  renderTask(); T.still = false;
  const el = box() || $('convo').children[k], sc = $('scroller');
  if (el) showAt(el);
  T.atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40;
}
// A change's pin clicked on the design: its card, brought into view and lit up for a moment.
api.on('changefocus', async (m) => {
  if (!T.task || !m || m.task !== T.task.id) return;
  T.hotChange = m.item + '|' + m.id;
  T.openChanges.add(T.hotChange);
  await stepsFrom(0);
  if (!showMore(true)) renderTask();
  const el = document.querySelector(`[data-chg="${CSS.escape(T.hotChange)}"]`);
  if (el) jumpTo(el);
  clearTimeout(T.hotT);
  T.hotT = setTimeout(() => { T.hotChange = ''; renderTask(); }, 2200);
});
// What the agent is doing right now, and for how long: so a long step (writing a whole page)
// doesn't look stuck. The line ticks every second.
api.on('barover', (on) => { const sc = $('scroller'), end = T.atEnd; sc.classList.toggle('barover', !!on); if (end) sc.scrollTop = sc.scrollHeight; });
api.on('picked', (m) => { if (T.task && m && m.id === T.task.id) { T.voted = m.picked ? m : null; markQ(); } });
api.on('tasklive', (m) => { if (T.task && m && m.id === T.task.id) { T.task.live = m.live; if (m.left !== undefined) { T.task.left = m.left; renderTask(); } tickLive(); } });
every(1000, tickLive);
every(1000, () => { for (const e of document.querySelectorAll('#convo [data-ran]')) e.textContent = lasting(Date.now() - Number(e.dataset.ran)); }); // (a suggested command goes on after the turn)
function tickLive() {
  if (!T.task || FLOAT) return;
  if (T.task.status !== 'running') { rowNow(); return; }
  for (const e of document.querySelectorAll('[data-took]')) { const a = Number(e.dataset.took); if (a) e.textContent = lasting(Date.now() - a); }
  rowNow();
}
// The row at work, over the box: there while the conversation keeps room for it.
function rowNow() {
  const t = T.task, c = $('convo');
  if (!t || !c) return;
  if (!T.rowOn || !c.querySelector(':scope > .rowroom')) { rowLive.set(T.id, null); return; }
  const now = nowText(t), runs = runningOf(t).length, open = T.doing.open;
  rowLive.set(T.id, Object.assign(now, { open, data: runs ? { doing: '' } : null, tip: `${open ? 'Hide' : 'Show'} what’s running` }));
}
api.on('pyl', told);
// The agent moved on to another of its pages: show that one.
api.on('pane', (p) => {
  if (FLOAT) return;
  if (p && p.act === 'expand') { setExpand(!T.expand); return; }
  if (p && p.act === 'expand-off') { setExpand(false); return; }
  if (p && p.act === 'window') { if (T.cur) call('pane-away', T.cur.tab); return; }
  if (p && p.act === 'tab') { if (T.cur && !T.cur.away) call('pane-open', T.cur.tab); return; }
  if (p && p.act === 'hide') { paneHide(); return; }
  if (p && p.act === 'show') { paneOn(); return; }
  if (p && p.again) { T.pane.sent = ''; sendPane(); return; }
  if (!T.task || !p || !p.tab) return;
  if (p.open) paneShow(p.tab);
  else { T.pane.pick = p.tab; T.pane.earlier = false; }
  reload();
});
window.addEventListener('resize', () => { if (T.built === 'task') sendPane(); });

// What's typed and not sent yet comes along when Pylon is used on another Mac, or here again (src/home.js).
const typingBox = () => $('replyText');
// And it's kept with the conversation, its files too: it's there again after Pylon restarted. One for all its boxes, the
// small one over an expanded panel too: changed or sent in one, it's so in the others (`draft` says it changed).
const DRAFT_BY = Math.random().toString(36).slice(2); // this page
let draftWas = '', draftSoon = null, draftIn = false, draftLate = false, draftN = 0; // draftIn: what was kept is in the box, so from now on the box says it
const draftSays = (text, files) => JSON.stringify({ text, files: files.map((f) => f.path) });
const withGoing = (text) => T.going.map((g) => g.text).concat(text).filter(Boolean).join('\n');
// atOnce: a message goes, or went.
function keepDraft(atOnce) {
  const b = typingBox();
  if (!draftIn || (!b && !atOnce)) return;
  if (b) T.draft = b.value;
  const now = draftSays(withGoing(T.draft || ''), T.going.flatMap((g) => g.files).concat(T.att));
  if (now === draftWas && !(atOnce && draftSoon)) return;
  draftWas = now; clearTimeout(draftSoon);
  const go = () => { draftSoon = null; api.invoke('draft-keep', Object.assign(JSON.parse(now), { by: DRAFT_BY })).catch(() => {}); };
  if (atOnce || (!b.value && !T.att.length)) go(); else draftSoon = setTimeout(go, 300);
}
async function otherDraft() {
  if (!draftIn) { draftLate = true; return; }
  if (T.going.length) return; // (said again once it's through)
  const n = ++draftN, kept = await api.invoke('draft-kept').catch(() => undefined);
  if (kept === undefined || n !== draftN || draftSoon) return; // (written in here since: that's the one now)
  const { text, files } = kept || { text: '', files: [] }, now = draftSays(text, files), box = typingBox();
  if (now === draftWas) return;
  const other = draftSays('', files) !== draftSays('', T.att);
  draftWas = now; T.draft = text;
  T.att.splice(0, T.att.length, ...files);
  if (box && box.value !== text) { box.value = text; grow(box); }
  if (other) drawAtt(); else if (box) sendState(box);
}
api.on('draft', (d) => { if (d && d.id === T.id && d.by !== DRAFT_BY) otherDraft(); });
window.pylonDraft = () => withGoing(typingBox() ? typingBox().value : T.draft || '');
async function takeDraft() {
  const [held, kept] = await Promise.all([call('draft-held').catch(() => ''), call('draft-kept').catch(() => null)]);
  const text = held || (kept && kept.text) || '';
  draftIn = true;
  if (kept) draftWas = draftSays(kept.text, kept.files);
  if (kept && kept.files.length && !T.att.length) { T.att.push(...kept.files); drawAtt(); }
  const box = typingBox();
  if (!box) T.draft = text; // (a pill: its box has it once it opens)
  else if (text && !box.value) { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); }
  else keepDraft();
  if (draftLate) otherDraft();
}

// Read again when Pylon says the agents changed: a new model shows in a conversation already open.
const loadReady = () => call('agents-ready').then((r) => { T.ready = r; if (T.task && T.built === 'task') renderTask(); }).catch(() => {});
let readySoon = null;
api.on('status', () => { if (T.id) { clearTimeout(readySoon); readySoon = setTimeout(loadReady, 300); } });
(async () => {
  // A task's page names its model too (the picker under the box): the agents' models, found in the background.
  if (T.id) { loadReady(); await loadTask(); return; }
  [T.recent, T.start] = await Promise.all([call('tasks-recent'), call('ws-start')]);
  if (T.start) buildStart(); else call('ws-home'); // it has an agent by now
})();

// Right-click a file it made: Show in Finder.
document.addEventListener('contextmenu', (e) => {
  const b = e.target.closest && e.target.closest('.outfiles [data-file]');
  if (!b || !T.id) return;
  e.preventDefault();
  // An agent's file, under its answer: pinned from here too.
  const at = { x: e.clientX, y: e.clientY }, name = b.dataset.file, id = T.id, reveal = { label: 'Show in Finder', run: () => call('task-file', { id, name, act: 'reveal' }).catch(() => {}) };
  if ((T.task || {}).kind !== 'agent') { if (!window.ui.server) reveal.run(); return; }
  pinItems({ kind: 'shown', item: `${id}/${name}` }).then((l) => { const all = [...l, ...window.ui.finder(reveal)]; if (all.length) window.ui.menu(at, all); });
});

// They go on though nothing happens: "3 min ago" under the last message, "5 min" on a job handed over, "2 min ago" on a
// change. Only those words are written again, not the conversation.
every(30000, () => {
  const say = (n, w) => { if (n && n.nodeValue !== w) n.nodeValue = w; };
  for (const e of document.querySelectorAll('[data-ago]')) say(e.firstChild, ago(Number(e.dataset.ago)));
  for (const e of document.querySelectorAll('#convo [data-works]')) say(e.lastChild, jobFor(JOB.running[1], Date.now() - Number(e.dataset.works)));
  for (const e of document.querySelectorAll('#convo [data-changed]')) say(e.firstChild, `Done · ${ago(Number(e.dataset.changed))}`);
});
