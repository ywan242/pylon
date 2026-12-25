'use strict';
// What waits for the user, away from the agent's own page: on Needs you (home.js), and inside the message
// of an agent that speaks of another one (task.js). Main says what's there (needs-list, needsIn); a card
// here answers as the one on its own page does, with nothing picked beforehand and no number keys.
const NC = { on: new Map(), at: new Map() }; // what's ticked in one with several to pick; the counting ones
const needKey = (c) => `${c.task} ${c.q}`;
const NTICK = '<svg class="ok" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const NX = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg>';
// c: one card; o.from: whose it is, in front of its words (in a message); o.said: what came of it.
function needCard(c, o) {
  o = o || {};
  const from = `<span class="askfrom">${o.from ? `${esc(o.from)} · ` : ''}${c.risky ? '<b>Risky</b> · ' : ''}</span>`, q = `<div class="askq">${from}${esc(c.title)}</div>`;
  const detail = c.detail ? `<div class="${c.mono ? 'askcmd' : 'askwhat'}">${esc(c.detail)}</div>` : '';
  const btn = (v, label, cls) => `<button type="button" class="ui-button${cls ? ' ' + cls : ''}" data-nd="${esc(v)}">${esc(label)}</button>`;
  const box = (cls, inner, tag) => `<${tag || 'div'} class="ask needc${cls ? ' ' + cls : ''}" role="group" aria-label="${esc(c.title)}" data-nt="${esc(c.task)}" data-nq="${esc(c.q)}" data-nk="${esc(c.k)}">${inner}</${tag || 'div'}>`;
  if (o.said) return box('', `${q}<div class="answered" role="status">${NTICK}<span>${esc(o.said)}</span></div>`);
  if (c.k === 'question') {
    const on = NC.on.get(needKey(c)) || new Set(), auto = c.auto && c.auto.pick;
    return box('qcard', `<button type="button" class="askx" data-nd="skip" aria-label="Skip" data-tip="Skip: let the agent decide">${NX}</button>${q}`
      + (c.options.length ? `<div class="qlist">${c.options.map((x, i) => `<button type="button" class="qi${on.has(i) ? ' on' : ''}" data-ni="${i}"${c.multi ? ` aria-pressed="${on.has(i)}"` : ''}>${c.multi ? `<span class="k">${on.has(i) ? '✓' : ''}</span>` : ''}<span class="ql">${esc(x.label)}</span>${x.desc ? `<span class="d">${esc(x.desc)}</span>` : ''}${auto === x.label ? `<span class="qt" data-until="${c.auto.until || 0}">${c.auto.until ? '' : `waits for ${esc(c.auto.waits)}`}</span>` : ''}</button>`).join('')}</div>` : '')
      + (c.multi ? `<div class="opts">${btn('done', 'Done', 'primary')}</div>` : c.options.length ? '' : `<div class="needown"><input class="ui-field" name="own" placeholder="Your answer" autocomplete="off">${btn('own', 'Send', 'primary')}</div>`), 'form');
  }
  if (c.k === 'approve') return box(c.risky ? 'risky' : '', `${q}${detail}<div class="opts">${c.opts.map((x, i) => btn(x.v, x.label, i ? '' : `primary${c.risky ? ' danger' : ''}`)).join('')}</div>`);
  if (c.k === 'key') return box('', `${q}${detail}<div class="keyfields">${c.fields.map((f) => `<input class="ui-field lg mono" name="${esc(f.name)}" type="${f.secret ? 'password' : 'text'}" placeholder="${esc(f.label)}" autocomplete="off" spellcheck="false">`).join('')}</div>`
    + `<div class="opts">${btn('save', 'Save', 'primary')}${c.create ? btn('create', 'Create one for me') : ''}${btn('stop', 'Not now')}</div>`, 'form');
  if (c.k === 'pay') return box('', `${q}${detail}<div class="keyfields">${c.fields.map((f) => (f.options
    ? `<label class="paypick"><span>${esc(f.label)}</span><select class="ui-field lg" name="${esc(f.name)}">${f.options.map((x) => `<option value="${esc(x.value)}"${x.value === f.value ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>`
    : `<input class="ui-field lg mono" name="${esc(f.name)}" type="${f.secret ? 'password' : 'text'}" inputmode="numeric" maxlength="4" placeholder="${esc(f.label)}" autocomplete="off" spellcheck="false">`)).join('')}</div>`
    + `<div class="opts">${btn('pay', c.title.replace(/^Pay (.*) to .*\?$/, 'Pay $1'), 'primary')}${btn('stop', 'Not now')}</div>${c.note ? `<div class="paynote">${esc(c.note)}</div>` : ''}`, 'form');
  if (c.k === 'signin') return box('', `<div class="askq">${from}${esc(c.title)}${c.watching ? `. ${esc(c.watching)}.` : ''}</div>${detail}<div class="opts">${btn('go', 'Show the page', 'primary')}${c.buttons.map((b) => btn(b.id, b.label)).join('')}</div>`);
  return box('', `${q}${detail}<div class="opts">${btn('go', c.go || 'Open', 'primary')}</div>`);
}
// Under an agent's words: the cards of those it names. One that's over is a line, in its place.
const needsUnder = (l) => (l || []).map((n) => (n.card ? needCard(Object.assign({}, n.card, { task: n.task }), { from: n.name })
  : `<div class="did needsaid">${NTICK}<span class="dw"><b>${esc(n.name)}</b> · ${esc(n.said)}</span></div>`)).join('');

const needHeld = steady('.needc', (x) => `${x.dataset.nt} ${x.dataset.nq}`);
function needDo(box, v, i) {
  const { nt: id, nq: q, nk: k } = box.dataset, key = `${id} ${q}`, on = NC.on.get(key) || new Set(), labels = [...box.querySelectorAll('.qi .ql')].map((x) => x.textContent);
  if (v === 'go') { window.browser.invoke('open-task', id); return; }
  const values = Object.fromEntries([...box.querySelectorAll('input, select')].map((x) => [x.name, x.value]));
  let cmd = 'task-answer', a = { choice: v };
  if (k === 'question') {
    if (i !== undefined && box.querySelector('[data-nd="done"]')) {
      if (on.has(i)) on.delete(i); else on.add(i);
      NC.on.set(key, on);
      const b = box.querySelector(`[data-ni="${i}"]`);
      b.classList.toggle('on', on.has(i)); b.setAttribute('aria-pressed', on.has(i)); b.querySelector('.k').textContent = on.has(i) ? '✓' : '';
      return;
    }
    if (v !== 'skip') {
      const own = String(values.own || '').trim(), picked = i !== undefined ? [labels[i]] : [...on].sort((x, y) => x - y).map((n) => labels[n]);
      if (!picked.length && !own) { const f = box.querySelector('[name="own"]'); if (f) f.focus(); return; }
      a = { choice: 'answer', picked, text: own };
    }
  } else if (k === 'key') { cmd = 'task-key'; a.values = v === 'save' ? values : {}; }
  else if (k === 'pay') { cmd = 'task-pay'; a.values = v === 'pay' ? values : {}; }
  else if (k === 'signin') cmd = 'task-signin';
  const bs = [...box.querySelectorAll('button')];
  for (const b of bs) b.disabled = true;
  // (Still there after a moment, as a sign-in's is: it can be used again.)
  setTimeout(() => { for (const b of bs) b.disabled = false; }, 2500);
  window.browser.invoke(cmd, Object.assign({ id, q }, a)).catch((e) => toast(String((e && e.message) || e)));
}
document.addEventListener('click', (e) => {
  const box = e.target.closest('.needc'), b = box && e.target.closest('[data-nd], [data-ni]');
  if (!box) return;
  e.stopImmediatePropagation();
  if (b && !needHeld(box)) needDo(box, b.dataset.nd, b.dataset.ni === undefined ? undefined : Number(b.dataset.ni));
});
document.addEventListener('submit', (e) => {
  const box = e.target.closest('.needc');
  if (!box) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const b = box.querySelector('.opts .primary, [data-nd="own"]');
  if (b && !b.disabled) needDo(box, b.dataset.nd);
});
// One that answers itself (Update Pylon): the seconds left.
setInterval(() => { for (const x of document.querySelectorAll('.needc .qt')) { const u = Number(x.dataset.until); if (u) x.textContent = `in ${Math.max(0, Math.ceil((u - Date.now()) / 1000))}s`; } }, 500);
