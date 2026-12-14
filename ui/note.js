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
  note.className = 'prompt ' + (p.tone || 'needs') + (p.type === 'question' ? ' question' : '');
  // One that needs an answer is a popup in the middle of the window; one that only says how it went,
  // or offers to save a password, is a toast at the bottom.
  // An app's own card (p.place) sits in its page: 'corner' (top right) or 'line' (bottom middle).
  const toast = !!p.place || !!p.fade || p.type === 'save' || p.tone === 'done';
  place = p.place || (toast ? 'toast' : 'modal');
  document.body.classList.toggle('modal', !toast);
  document.body.classList.toggle('toast', toast);
  document.body.classList.toggle('corner', place === 'corner');
  // Only saying how it went: one slim line, no buttons; it fades by itself.
  note.classList.toggle('info', !!p.fade);
  // One plain question, the one thing it's about, and buttons that say what they do. Who asks and
  // where is the small line on top; why it asks is there on hover, not in the way.
  $('nFrom').textContent = p.from || '';
  $('nFrom').title = p.why || '';
  $('nState').textContent = p.state || '';
  const body = $('nBody');
  body.innerHTML = '';
  const add = (tag, cls, text) => { const el = document.createElement(tag); el.className = cls; el.textContent = text; body.appendChild(el); return el; };
  // Who asks, as a muted prefix to the one sentence ("Claude Code · Add Example?").
  const t = add('p', 'ptitle', '');
  const who = String(p.from || '').replace(/\s+(asks|wants to)\b/i, '');
  const risky = /\brisky\b/.test(p.tone || '');
  if (who || risky || p.state) {
    const f = document.createElement('span');
    f.className = 'pfrom';
    if (who) f.append(who + ' · ');
    if (risky || p.state) { const b = document.createElement(risky ? 'b' : 'span'); b.textContent = risky ? (p.state || 'Risky') : p.state; f.append(b, ' · '); }
    t.appendChild(f);
  }
  t.append(p.title || '');
  if (p.detail) add(p.mono ? 'code' : 'p', p.mono ? 'pcode' : 'pdetail', p.detail);
  if (p.rows && p.rows.length) {
    const dl = document.createElement('dl');
    dl.className = 'prows' + (p.plainRows ? ' plain' : '');
    for (const r of p.rows) { const dt = document.createElement('dt'); dt.textContent = r.label; const dd = document.createElement('dd'); dd.textContent = r.value; dl.append(dt, dd); }
    body.appendChild(dl);
  }
  if (p.watching) { const w = add('p', 'pwatch', ''); w.append(document.createElement('i'), document.createTextNode(p.watching)); }
  Q = p.type === 'question' ? { id: p.id, p, sel: 0, on: new Set() } : null;
  if (Q) renderQuestion(body);
  // Fields to fill in (an API's key): what's typed goes with the answer, straight to the vault.
  const inputs = [];
  if (p.fields && p.fields.length) {
    const f = document.createElement('form');
    f.className = 'pfields';
    for (const x of p.fields) {
      // A choice (which workspace): its label and a menu, on one line.
      if (x.options) {
        const l = document.createElement('label');
        l.className = 'pchoice';
        const t = document.createElement('span');
        t.textContent = x.label;
        const sel = document.createElement('select');
        sel.name = x.name;
        for (const o of x.options) { const op = document.createElement('option'); op.value = o.value; op.textContent = o.label; if (o.value === x.value) op.selected = true; sel.appendChild(op); }
        l.append(t, sel);
        f.appendChild(l);
        inputs.push(sel);
        continue;
      }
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
    if (inputs[0].tagName === 'INPUT') setTimeout(() => inputs[0].focus(), 60);
  }
  const values = () => Object.fromEntries(inputs.map((i) => [i.name, i.value]));
  const btns = $('nBtns');
  btns.textContent = '';
  for (const b of p.buttons || []) btns.append(button(b.label, () => settle(p.id, b.id, inputs.length && b.primary ? values() : undefined), b.primary));
  if (Q) {
    if (p.multi) btns.append(button('Submit', () => submitQ(), true));
    const skip = button('Skip', () => settle(p.id, null));
    skip.className = 'quiet';
    skip.title = 'Let the agent decide (Esc)';
    btns.append(skip);
  }
  $('nMeta').textContent = shownP().length > 1 ? `${shownP().length - 1} more` : '';
  const fade = $('nFade');
  fade.hidden = !p.fade;
  layout();
  if (p.fade && !fade.firstChild) startFade(p.id); else if (!p.fade) stopFade();
}
// An agent's question (pyl ask): its answers as a list. Click or press a number to answer; with
// several to pick, numbers tick and Submit (or return) sends them. The last row takes your own words.
let Q = null;
function renderQuestion(body) {
  const { p } = Q;
  const list = document.createElement('div');
  list.className = 'qopts';
  list.setAttribute('role', p.multi ? 'group' : 'listbox');
  (p.options || []).forEach((o, i) => {
    const b = document.createElement('button');
    b.className = 'qopt';
    b.dataset.i = i;
    const num = document.createElement('span');
    num.className = 'qnum';
    num.textContent = p.multi ? '' : String(i + 1);
    const txt = document.createElement('span');
    txt.className = 'qtxt';
    const l = document.createElement('span'); l.className = 'qlabel'; l.textContent = o.label;
    txt.appendChild(l);
    if (o.desc) { const d = document.createElement('span'); d.className = 'qdesc'; d.textContent = o.desc; txt.appendChild(d); }
    b.append(num, txt);
    b.onclick = () => pickQ(i);
    b.onmouseenter = () => { Q.sel = i; markQ(); };
    list.appendChild(b);
  });
  body.appendChild(list);
  const other = document.createElement('form');
  other.className = 'qother';
  const i = document.createElement('input');
  i.id = 'qOther';
  i.placeholder = (p.options || []).length ? 'Other answer' : 'Your answer';
  i.autocomplete = 'off';
  other.appendChild(i);
  other.onsubmit = (e) => { e.preventDefault(); if (i.value.trim()) submitQ(i.value.trim()); else if (p.multi && Q.on.size) submitQ(); };
  body.appendChild(other);
  if (!(p.options || []).length) setTimeout(() => i.focus(), 60);
  markQ();
}
function markQ() {
  for (const b of document.querySelectorAll('.qopt')) {
    const i = Number(b.dataset.i);
    b.classList.toggle('sel', i === Q.sel);
    b.classList.toggle('on', Q.on.has(i));
    if (Q.p.multi) { b.querySelector('.qnum').textContent = Q.on.has(i) ? '✓' : ''; b.setAttribute('aria-pressed', String(Q.on.has(i))); }
  }
}
function pickQ(i) {
  if (!Q) return;
  if (!Q.p.multi) { submitQ(undefined, [i]); return; }
  if (Q.on.has(i)) Q.on.delete(i); else Q.on.add(i);
  Q.sel = i;
  markQ();
}
function submitQ(text, picked) {
  if (!Q) return;
  const idx = picked || Array.from(Q.on).sort((a, b) => a - b);
  const typed = text !== undefined ? text : (($('qOther') || {}).value || '').trim();
  if (!idx.length && !typed) { const i = $('qOther'); if (i) i.focus(); return; }
  settle(Q.id, 'answer', { picked: idx.map((i) => Q.p.options[i].label), text: typed });
}
document.addEventListener('keydown', (e) => {
  if (!Q || $('note').hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  const n = (Q.p.options || []).length;
  if (e.target && e.target.id === 'qOther') { if (e.key === 'ArrowUp' && n) { e.preventDefault(); e.target.blur(); Q.sel = n - 1; markQ(); } return; }
  if (/^[1-9]$/.test(e.key) && Number(e.key) <= n) { e.preventDefault(); pickQ(Number(e.key) - 1); }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
    e.preventDefault();
    if (e.key === 'ArrowDown' && Q.sel === n - 1) { $('qOther').focus(); return; }
    Q.sel = (Q.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; markQ();
  } else if (e.key === 'Enter' && n) { e.preventDefault(); if (Q.p.multi) { if (Q.on.size) submitQ(); else pickQ(Q.sel); } else pickQ(Q.sel); }
});

function settle(id, choice, values) {
  if (Q && Q.id === id) Q = null;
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
  Q = null;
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
  // Closing an approval says no (as its second button does); closing anything else is “not now”.
  if (shownP().length) { const p = shownP()[0]; settle(p.id, p.type === 'approve' ? 'deny' : null); return; }
  stopFade(); render();
}

// Measured straight away, not on the next frame: while the note is off screen its layer draws no
// frames, so it would never get the size it needs to come on screen.
let sent = null;
let place = 'toast';
function layout() {
  const note = $('note');
  const box = { visible: !note.hidden, height: note.hidden ? 0 : Math.ceil(note.getBoundingClientRect().height), mode: place };
  if (sent && sent.visible === box.visible && sent.height === box.height && sent.mode === box.mode) return;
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
