'use strict';
// The note in the top right. It shows one prompt at a time; one that only says how it went fades on
// its own, one that needs you stays.
const api = window.browser;
const $ = (id) => document.getElementById(id);
const FADE_SECONDS = 10;

function button(label, act, primary) {
  const b = document.createElement('button');
  b.textContent = label;
  if (primary) b.className = 'primary';
  b.onclick = act;
  return b;
}

// Prompts from the browser (save to the vault, allow an agent, signed in), the first one on show.
let P = [];
// A task's own questions and sign-ins show on its page (the page to sign in on sits beside the
// conversation), so not here while that page is on show.
let shownTask = '';
const shownP = () => P.filter((x) => !x.task || x.task !== shownTask);
function renderPrompt(p) {
  const note = $('note');
  note.hidden = false;
  note.className = 'prompt ' + (p.tone || 'needs');
  // One plain question, the one thing it's about, and buttons that say what they do. Who asks and
  // where is the small line on top; why it asks is there on hover, not in the way.
  $('nFrom').textContent = p.from || '';
  $('nFrom').title = p.why || '';
  $('nState').textContent = p.state || '';
  const body = $('nBody');
  body.innerHTML = '';
  const add = (tag, cls, text) => { const el = document.createElement(tag); el.className = cls; el.textContent = text; body.appendChild(el); return el; };
  add('p', 'ptitle', p.title || '');
  if (p.detail) add(p.mono ? 'code' : 'p', p.mono ? 'pcode' : 'pdetail', p.detail);
  if (p.rows && p.rows.length) {
    const dl = document.createElement('dl');
    dl.className = 'prows';
    for (const r of p.rows) { const dt = document.createElement('dt'); dt.textContent = r.label; const dd = document.createElement('dd'); dd.textContent = r.value; dl.append(dt, dd); }
    body.appendChild(dl);
  }
  if (p.watching) { const w = add('p', 'pwatch', ''); w.append(document.createElement('i'), document.createTextNode(p.watching)); }
  // Fields to fill in (an API's key): what's typed goes with the answer, straight to the vault.
  const inputs = [];
  if (p.fields && p.fields.length) {
    const f = document.createElement('form');
    f.className = 'pfields';
    for (const x of p.fields) {
      const i = document.createElement('input');
      i.type = x.secret ? 'password' : 'text';
      i.placeholder = x.label;
      i.name = x.name;
      i.autocomplete = 'off';
      i.spellcheck = false;
      f.appendChild(i);
      inputs.push(i);
    }
    f.onsubmit = (e) => { e.preventDefault(); const first = (p.buttons || []).find((b) => b.primary); if (first) settle(p.id, first.id, values()); };
    body.appendChild(f);
    setTimeout(() => inputs[0].focus(), 60);
  }
  const values = () => Object.fromEntries(inputs.map((i) => [i.name, i.value]));
  const btns = $('nBtns');
  btns.textContent = '';
  for (const b of p.buttons || []) btns.append(button(b.label, () => settle(p.id, b.id, inputs.length && b.primary ? values() : undefined), b.primary));
  $('nMeta').textContent = shownP().length > 1 ? `${shownP().length - 1} more` : '';
  const fade = $('nFade');
  fade.hidden = !p.fade;
  layout();
  if (p.fade && !fade.firstChild) startFade(p.id); else if (!p.fade) stopFade();
}
function settle(id, choice, values) {
  P = P.filter((x) => x.id !== id);
  stopFade();
  api.invoke('prompt-answer', { id, choice, values });
  render();
}

function render() {
  const note = $('note');
  // A note that only says how it went (Signed in) is never held back for later: for the task on
  // show, whose page already says it carries on, it's simply done. Held, it popped up again each
  // time you left the task.
  for (const x of P.filter((x) => x.fade && x.task && x.task === shownTask)) {
    P = P.filter((y) => y !== x);
    if (fadeId === x.id) stopFade();
    api.invoke('prompt-answer', { id: x.id, choice: null });
  }
  if (shownP().length) { renderPrompt(shownP()[0]); return; }
  note.hidden = true;
  layout();
}

let fadeTimer = null;
// A note that fades (Signed in, Downloaded) closes itself, and only itself: never a question
// that came in meanwhile.
let fadeId = null;
function startFade(id) {
  stopFade();
  fadeId = id === undefined ? fadeId : id;
  const bar = document.createElement('span');
  bar.style.animationDuration = FADE_SECONDS + 's';
  $('nFade').appendChild(bar);
  const mine = fadeId;
  fadeTimer = setTimeout(() => {
    fadeTimer = null;
    if (mine && P.some((x) => x.id === mine)) settle(mine, null);
    else if (!mine && !shownP().length) hide();
  }, FADE_SECONDS * 1000);
}
function stopFade() { clearTimeout(fadeTimer); fadeTimer = null; $('nFade').textContent = ''; }
// Pointing at the note holds it; moving away starts the count again.
$('note').addEventListener('mouseenter', () => { if (fadeTimer) clearTimeout(fadeTimer); });
$('note').addEventListener('mouseleave', () => { const p = shownP()[0]; if (fadeTimer && (!p || (p.fade && p.id === fadeId))) startFade(); });

function hide() {
  if (shownP().length) { settle(shownP()[0].id, null); return; } // closing a prompt answers “not now”
  stopFade(); render();
}

// Measured straight away, not on the next frame: while the note is off screen its layer draws no
// frames, so it would never get the size it needs to come on screen.
let sent = null;
function layout() {
  const note = $('note');
  const box = { visible: !note.hidden, height: note.hidden ? 0 : Math.ceil(note.getBoundingClientRect().height) };
  if (sent && sent.visible === box.visible && sent.height === box.height) return;
  sent = box;
  api.invoke('note-layout', box);
}
new ResizeObserver(layout).observe($('note'));

api.on('shown-task', (id) => { if (id === shownTask) return; shownTask = id || ''; render(); });
api.on('prompt', (p) => { stopFade(); P.push(p); render(); });
api.on('prompt-done', (id) => { if (!P.some((x) => x.id === id)) return; P = P.filter((x) => x.id !== id); stopFade(); render(); });
function applyPrefs(p) {
  if (!p) return;
  document.body.classList.toggle('small', p.uiText === 'small');
  document.body.classList.toggle('large', p.uiText === 'large');
}
api.on('prefs', applyPrefs);
api.invoke('prefs').then(applyPrefs);

$('nClose').onclick = hide;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
