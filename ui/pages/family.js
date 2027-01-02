/* What a conversation's messages and cards share, on the Mac and the phone (styles: family.css; the phone's
   sizes: relay/phone/app.css). Drawn in "Cards in a conversation, one family". */
const famEsc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const famSvg = (d, n, w) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const FAM_ICON = {
  file: famSvg('<path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3"/>', 18, 1.2),
  pic: famSvg('<rect x="2" y="2.5" width="12" height="11" rx="2"/><circle cx="6" cy="6.3" r="1.2"/><path d="M2.5 12l3.8-3.6 2.7 2.4 2-1.8 2.5 2.4"/>', 18, 1.2),
  ok: famSvg('<path d="M3.5 8.5l3 3 6-7"/>', 16, 1.5), bad: famSvg('<path d="M4.5 4.5l7 7M11.500 4.500l-7 7"/>', 16, 1.5), right: famSvg('<path d="M6 3.500L10.500 8L6 12.500"/>', 14, 1.5),
  down: famSvg('<path d="M4 6l4 4 4-4"/>', 14, 1.5), go: famSvg('<path d="M3 8h10M9 4l4 4-4 4"/>', 16, 1.3),
};

/* What's attached, one look for every kind: a picture as a small picture, anything else as its icon and name.
   x: { name, attrs, tip, icon, note (a few quiet words after the name), off (it can't be opened), dim,
        pic: a picture; img: what's drawn in it, as HTML; act: { label, attrs } a word of its own in it } */
function attOne(x, big) {
  const tip = famEsc(x.tip || x.name), go = x.off ? 'disabled' : x.attrs || '';
  if (x.pic) return `<button type="button" class="fm-pic${big ? ' big' : ''}" ${go} title="${tip}" aria-label="Show ${famEsc(x.name)} large">${x.img || ''}</button>`;
  const cls = `fm-doc${x.off || x.dim ? ' dim' : ''}`, words = `${x.icon || FAM_ICON.file}<span>${famEsc(x.name)}</span>${x.note ? `<small>${famEsc(x.note)}</small>` : ''}`;
  if (x.act) return `<div class="${cls} fm-two"><button type="button" class="fm-in" ${go} title="${tip}">${words}</button><button type="button" class="fm-act" ${x.act.attrs}>${famEsc(x.act.label)}</button></div>`;
  return x.still ? `<div class="${cls}">${words}</div>` : `<button type="button" class="${cls}" ${go} title="${tip}">${words}</button>`;
}
// more: one row, as many as fit and then "+2", which does this (its attributes). Without it all are out: the
// pictures first (big: large), then the rest in rows of their own.
function attRow(list, { more, big } = {}) {
  if (!list.length) return '';
  if (more) return `<div class="fm-atts fm-one">${list.map((x) => attOne(x)).join('')}<button type="button" class="fm-more" ${more} hidden></button></div>`;
  const row = (l) => (l.length ? `<div class="fm-atts">${l.map((x) => attOne(x, big)).join('')}</div>` : '');
  return big ? row(list.filter((x) => x.pic)) + row(list.filter((x) => !x.pic)) : row(list);
}
/* How many fit is counted, never guessed: each at its own width, long names cut before one goes into "+2".
   have: how wide each is (w), and with its name cut (least) · more: how wide "+2" is · room: the row's. → how many are shown */
const CUT = 120;
function attCount(have, more, room, gap) {
  const least = have.map((x) => x.least), n = have.length;
  const upTo = (k) => least.slice(0, k).reduce((a, w) => a + w, 0) + gap * Math.max(0, k - 1);
  if (upTo(n) <= room) return n;
  for (let k = n - 1; k > 1; k--) if (upTo(k) + gap + more <= room) return k;
  return 1;
}
/* Every such row on the page, now and when its width changes: before it's painted, all measured at once. One that's
   folded in a message gives that message its arrow, when there's more than is shown. */
function attFits() {
  // (What stands after a name, "archived" or Pin, is never cut: it's on top of CUT.)
  const wide = (x) => { const w = Math.ceil(x.getBoundingClientRect().width), y = x.querySelector('small, .fm-act'); return { w, least: x.matches('.fm-doc') ? Math.min(w, CUT + (y ? y.offsetWidth : 0)) : w }; };
  const fit = (rows) => {
    const l = rows.filter((r) => r.isConnected && r.clientWidth), its = (r) => [...r.children].filter((x) => !x.matches('.fm-more'));
    for (const r of l) { r.classList.add('sizing'); for (const x of its(r)) { x.hidden = false; x.style.minWidth = ''; } const m = r.querySelector('.fm-more'); m.hidden = false; m.textContent = `+${its(r).length - 1}`; }
    const got = l.map((r) => ({ r, l: its(r), room: r.clientWidth, more: r.querySelector('.fm-more').offsetWidth, gap: parseFloat(getComputedStyle(r).columnGap) || 0, have: its(r).map(wide) }));
    for (const g of got) {
      const n = attCount(g.have, g.more, g.room, g.gap), m = g.r.querySelector('.fm-more'), left = g.l.length - n;
      g.l.forEach((x, i) => { x.hidden = i >= n; x.style.minWidth = `${g.have[i].least}px`; });
      m.hidden = !left; m.textContent = `+${left}`; m.setAttribute('aria-label', `Show ${left} more`);
      g.r.classList.remove('sizing');
      const f = g.r.closest('.fm-msg'), b = f && f.querySelector('.fm-fold.may');
      if (b) b.hidden = !left;
    }
  };
  const size = new ResizeObserver((l) => { const got = []; for (const { target: r } of l) if (r.isConnected) got.push(r); else { size.unobserve(r); seen.delete(r); } if (got.length) fit(got); });
  // (One of them drawn anew, or its message's top, is counted again.)
  const seen = new WeakSet(), rows = '.fm-one', on = (r) => { if (seen.has(r)) size.unobserve(r); seen.add(r); size.observe(r); };
  new MutationObserver((l) => {
    const again = new Set();
    for (const { target: t } of l) { const m = t.nodeType === 1 && !t.matches('.fm-more') && t.closest('.fm-msg, ' + rows); if (m) for (const r of m.matches(rows) ? [m] : m.querySelectorAll(rows)) again.add(r); }
    for (const r of document.querySelectorAll(rows)) if (again.has(r) || !seen.has(r)) on(r);
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.querySelectorAll(rows).forEach(on);
}

/* A message from an agent or a hook, or one that was sent to one: whose, when, its words, what's attached. No frame.
   o: { attrs, mark, name (HTML), job: the job it's part of (jobName), time, fold: the attributes of what folds it, long: there's more than is shown,
        open, html: all its words, first, rest: what's shown while it's folded, atts, foot } */
function msgBox(o) {
  const folded = o.long && !o.open, arrow = o.fold ? `<button type="button" class="fm-fold${o.long || o.open ? '' : ' may'}" ${o.fold} aria-expanded="${!!o.open}" aria-label="${o.open ? 'Fold' : 'Show all'}"${o.long || o.open ? '' : ' hidden'}>${FAM_ICON.down}</button>` : '';
  return `<div class="fm-msg${o.open ? ' open' : ''}" ${o.attrs || ''}><div class="fm-head" ${o.press || ''}>${o.mark}${o.name}${o.job || ''}<time>${famEsc(o.time)}</time>${arrow}</div>`
    + `<div class="fm-body">${folded ? `<p class="fm-cut" ${o.fold}>${famEsc(o.first)}${o.rest ? ` <span>${famEsc(o.rest)}</span>` : ''}</p>` : o.html ? `<div class="rich">${o.html}</div>` : ''}${o.atts || ''}${o.foot || ''}</div></div>`;
}
// j: { id, project, name }. Without a project (someone else's agent) there's no page to open.
const jobName = (j) => (!j || !j.name ? '' : j.project ? `<button type="button" class="fm-job" data-jobgo="${famEsc(`${j.project}:${j.id}`)}">${famEsc(j.name)}</button>` : `<span class="fm-job">${famEsc(j.name)}</span>`);
const famMark = (name) => `<span class="fm-mark" aria-hidden="true">${famEsc(([...String(name || '').trim()][0] || '?').toUpperCase())}</span>`;

/* What can be done on a card: plain words, the one that does it last. how: 'yes' that one, 'bad' when it's risky, 'no' leaving it,
   '' any other. */
const doWord = (label, how, attrs) => `<button type="${how === 'yes' || how === 'bad' ? 'submit' : 'button'}" class="fm-do${how ? ` fm-${how}` : ''}" ${attrs}>${famEsc(label)}</button>`;
// The end of a card: its last words, and beside them what can be done, or under them when there's no room.
const cardEnd = (last, words) => `<div class="fm-end">${last || ''}<div class="fm-words">${words}</div></div>`;
// What was done, one row without a frame. sign: 'ok', 'bad', 'run', 'wait' (for the user), or none; press: a click on it opens it.
const famSign = (sign) => (sign ? `<span class="fm-sign ${sign === 'run' ? '' : `fm-is${sign}`}">${sign === 'run' ? '<span class="fm-spin"></span>' : sign === 'wait' ? '<i></i>' : FAM_ICON[sign]}</span>` : '');
const didRow = (o) => (o.press ? `<button type="button" class="fm-did${o.cls ? ` ${o.cls}` : ''}" ${o.press} aria-expanded="${!!o.open}">${famSign(o.sign)}${o.html}<span class="fm-turn">${o.chev || FAM_ICON.right}</span></button>` : `<div class="fm-did${o.cls ? ` ${o.cls}` : ''}">${famSign(o.sign)}${o.html}</div>`);

// A connection an agent asked for, set up in a conversation of its own: how that stands, where it was asked. s: the step, v: how it
// stands now (none: it's gone), press: what opens that conversation.
const SETS = { running: 'run', needs: 'wait', stopped: 'bad', ready: 'ok' };
const setRow = (s, v, press) => didRow({ cls: 'fm-set', sign: v ? SETS[v.state] || '' : '', press: v ? press : '', html: `<b>${famEsc((v && v.name) || s.name)}</b>${v && v.words ? `<i>${famEsc(v.words)}</i>` : ''}` });

if (typeof module !== 'undefined') module.exports = { doWord, cardEnd, didRow, setRow, FAM_ICON, attOne, attRow, attCount, attFits, msgBox, famMark, jobName };
else attFits();
