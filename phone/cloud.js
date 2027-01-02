'use strict';
// The user's cloud on the phone: its rows under the Mac's name, and its pages (docs/PHONE-PYLONS.md, "The cloud's pages"): running a
// Pylon there, its own page, bringing it back, the paper key and the bills. What a page says and what its buttons do comes from the
// Mac (src/phone-cloud.js), which is asked also while the Pylon in the cloud is on screen. Here it's only drawn. Nothing of a page is
// kept on the phone: with the Mac off it opens once that's back. What's kept is what the rows say, with the Mac's own entry.
const { Link } = require('../src/link.js');
const { esc } = require('../ui/pages/md.js');
const { AI_MARK } = require('../ui/pages/aimark.js');

const REACH = 9000, AGAIN = 20000;
const svg = (d, n = 20, w = 1.2) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
// As on the Mac (ui/pages/cloud.js).
const ICON = {
  clock: '<path d="M8 2.4a5.6 5.6 0 1 0 0 11.2A5.6 5.6 0 0 0 8 2.4zM8 5v3.2l2.1 1.3"/>', chip: '<rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M6.5 2v2M9.5 2v2M6.5 12v2M9.5 12v2M2 6.5h2M2 9.5h2M12 6.5h2M12 9.5h2"/>',
  shield: '<path d="M8 1.9l5 1.8v4c0 3.1-2.1 5.3-5 6.4-2.9-1.1-5-3.3-5-6.4v-4z"/>', box: '<path d="M8 2.2l5 2.9v5.8l-5 2.9-5-2.9V5.1zM3 5.1l5 2.9 5-2.9M8 8v5.8"/>',
  memory: '<ellipse cx="8" cy="4.2" rx="4.8" ry="1.9"/><path d="M3.2 4.2v7.6c0 1 2.2 1.9 4.8 1.9s4.8-.9 4.8-1.9V4.2M3.2 8c0 1 2.2 1.9 4.8 1.9S12.8 9 12.8 8"/>', disk: '<path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3"/>',
  again: '<path d="M2.8 8a5.2 5.2 0 1 0 1.7-3.85M2.8 2.8v2.4h2.4M8 5.2V8l2 1.3"/>', key: '<circle cx="5.5" cy="10.5" r="2.5"/><path d="M7.4 8.6 12.5 3.5M10.5 5.5l1.8 1.8"/>',
  mac: '<path d="M3.5 4.2c0-.4.3-.7.7-.7h7.6c.4 0 .7.3.7.7v5.8h-9zM2 12.3h12"/>', card: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M2 6.5h12"/>',
  cloud: '<path d="M4.5 12.5h7a2.6 2.6 0 0 0 .4-5.2 4 4 0 0 0-7.7-.6 2.95 2.95 0 0 0 .3 5.8z"/>', look: '<path d="M8 2.6l6 10.6H2zM8 6.6v3M8 11.3v.1"/>',
  globe: '<path d="M8 2.4a5.6 5.6 0 1 0 0 11.2A5.6 5.6 0 0 0 8 2.4zM2.4 8h11.2M8 2.4c1.5 1.5 2.2 3.400 2.200 5.600S9.500 12.100 8 13.600C6.500 12.100 5.800 10.200 5.800 8S6.500 3.900 8 2.400z"/>',
};
const ico = (n) => (AI_MARK[n] && (n === 'claude' || n === 'codex') ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">${AI_MARK[n]()}</svg>` : svg(ICON[n] || ''));
const STATE = { setup: 'Being set up', paused: 'Paused', down: 'Down', back: 'It can come back' };
const web = (u) => (/^https:\/\//.test(u || '') ? u : '');

// o: { $, S, I, page(id, html), drop, upSheet, closeSheet, call(fn, a): the Pylon on screen's, pylons, moved(), saveTop(), swap(p), goPj(id), sheet(): drawn anew }
function cloud({ $, S, I, page, drop, upSheet, closeSheet, call, pylons, moved, saveTop, swap, goPj, sheet }) {
  let got = null; //   the page on screen, as the Mac said it last: { at, id, page }
  let paper = null; // the paper key, only while it's looked at
  let held = null; //  the connection to the Mac while another Pylon is on screen: { l, up: a promise, on }
  let far = false, busy = '', acts = [], was = '', asked = 0, n = 0, timer = null, pressed = false, late = false;
  const typed = new Map(); // what's in a box, until the page is left
  const at = () => (history.state && history.state.cl) || null;
  const first = () => pylons.first(), macName = () => (first() ? first().dev.name : 'your Mac');
  const brief = () => (first() ? first().dev.brief || null : null);
  function briefly(b) {
    const p = first(), v = b || null;
    if (!p || JSON.stringify(p.dev.brief || null) === JSON.stringify(v)) return;
    if (v) p.dev.brief = v; else delete p.dev.brief;
    pylons.save(p.dev);
    if ($('.sh .pys, .sh [data-do="push"], .sh [data-do="sure"]') && !$('.sh [data-do="disconnect"]')) sheet();
  }

  /* ---------- The Mac, asked ---------- */
  const onMac = () => !!S.dev && !S.dev.id;
  const up = () => (onMac() ? S.up : !!held && held.l.isOpen);
  function hold() {
    if (held) return held;
    const p = first(), l = new Link({ key: p.dev.key, room: p.dev.room, relay: p.dev.relay }), h = held = { l };
    l.on('event', (ev, d) => { if (held === h && ev === 'cloud') came(d); });
    l.on('open', () => { if (held === h) { far = false; h.on = true; look(); } });
    l.on('lost', () => { if (held === h) draw(); });
    l.start();
    return h;
  }
  const letGo = () => { const h = held; held = null; if (h) { h.l.goes(); h.l.end(); } };
  async function ask(fn, a) {
    if (onMac()) return call(fn, a);
    if (!first()) throw new Error('No Mac is connected with this phone.');
    const h = hold();
    for (const end = Date.now() + REACH; !h.l.isOpen; await new Promise((r) => setTimeout(r, 60))) if (held !== h || Date.now() > end) throw Object.assign(new Error('The connection was lost.'), { lost: true });
    return h.l.call(fn, a);
  }
  // What's on screen, said to the Mac: its answer is the page, and every change of it comes by itself.
  async function look() {
    const s = at(), k = ++n;
    if (!s || document.hidden) return;
    asked = Date.now();
    try {
      const r = await ask('cloud', { at: s.at, id: s.id || '' });
      if (k !== n || !at()) return;
      far = false; came(r);
      if (at() && at().key && !paper) await readPaper();
    } catch (e) { if (k === n && at()) { if (e.lost) far = true; else if (!got) got = { at: s.at, id: s.id || '', page: { title: '', sections: [], fine: [/Unknown/.test(e.message) ? `Update Pylon on ${macName()}.` : e.message] } }; draw(); } }
  }
  function came(d) {
    if ('brief' in d) briefly(d.brief);
    const s = at();
    if (!s || d.page === undefined) return;
    if (!d.page) { history.back(); return; } // (nothing of the cloud is there any more)
    // (Ordered from where it begins, it's that one's page now.)
    if ((s.id || '') !== (d.id || '') || s.at !== d.at) { if (got && got.at === s.at && got.id !== d.id && s.at === d.at) history.replaceState({ cl: { at: d.at, id: d.id } }, '', location.href); else return; }
    got = { at: d.at, id: d.id || '', page: d.page };
    draw();
  }
  async function readPaper() {
    const s = at(), r = await ask('cloud-do', { x: { do: 'paper', id: s.id } });
    if (!at() || !at().key || at().id !== s.id || document.hidden) return;
    if (r.paper) { paper = r.paper; draw(); } else { drop(r.say || 'It can’t be shown now.'); history.back(); }
  }

  /* ---------- Going there ---------- */
  function open(where, id, key) { saveTop(); history.pushState({ cl: { at: where, id: id || '', ...(key && { key: true }) } }, '', location.href); moved(); }
  // Where the phone is changed: a page of it, or not any more.
  function went() {
    const s = at(), same = s && got && got.at === s.at && got.id === (s.id || '');
    paper = null; busy = ''; was = ''; acts = [];
    clearInterval(timer); timer = null;
    if (!s) {
      if (got || held) { if (up()) ask('cloud', { at: '' }).catch(() => {}); letGo(); }
      got = null; far = false; typed.clear(); n++;
      return;
    }
    if (!same) { got = null; typed.clear(); }
    timer = setInterval(() => { if (!document.hidden && up() && !busy && Date.now() - asked > AGAIN - 1000) look(); }, AGAIN);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { paper = null; if (at()) { was = ''; draw(); } letGo(); } else if (at() && !onMac()) look(); });
  // Drawn anew under a finger, the tap would be lost.
  addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => setTimeout(() => { pressed = false; if (late) { late = false; if (at()) draw(); } }), true);

  /* ---------- Drawing ---------- */
  const st = (s) => (!s ? '' : `<span class="cst ${esc(s.cls || '')}">${s.work ? '<i class="jcur"></i>' : s.tick ? svg('<path d="M3.5 8.5l3 3 6-7"/>', 14, 1.6) : '<i></i>'}${esc(s.text)}</span>`);
  const put = (a) => { acts.push(a); return `data-cl="${acts.length - 1}"`; };
  const off = (a) => (a.off || a.busy || busy ? ' disabled' : '');
  const wait = (a) => (a.busy || (busy && busy === JSON.stringify(a.x || a.ui)) ? '<span class="spin"></span>' : '');
  const link = (a) => `<button class="cla ${a.cls === 'danger' ? 'no' : a.cls === 'quiet' ? 'q' : ''}" ${put(a)}${off(a)}>${wait(a)}${esc(a.label)}</button>`;
  const big = (a, cls) => `<button class="bt ${a.cls === 'primary' ? 'p' : a.cls === 'danger' ? 'soft no' : 'soft'} ${cls || ''}" ${put(a)}${off(a)}>${wait(a)}${esc(a.label)}</button>`;
  function row(r, k) {
    const pick = r.box !== undefined ? 'checkbox' : r.radio !== undefined ? 'radio' : '', on = !!(r.box || r.radio), l = r.acts || [], one = l.length === 1 && l[0].cls !== 'primary' && l[0].label.length < 15 && !r.field && !r.link, tap = pick || r.ui;
    const left = pick ? `<i class="cbx ${pick}${on ? ' on' : ''}">${on && pick === 'checkbox' ? svg('<path d="M4 8.3l2.7 2.7L12 5.6"/>', 16, 1.6) : ''}</i>` : `<span class="cli">${r.icon ? ico(r.icon) : ''}</span>`;
    const bar = typeof r.bar === 'number' ? `<span class="clb ${esc(r.barCls || '')}"><i data-clw="${Math.round(Math.max(0, Math.min(1, r.bar)) * 100)}"></i></span>` : '';
    const mid = `<span class="c"><b>${esc(r.t)}</b>${st(r.st)}${r.d ? `<small${r.bad ? ' class="bad"' : ''}>${esc(r.d)}</small>` : ''}${bar}</span>`;
    const right = `${r.num || r.r ? `<span class="clr">${esc(r.num || r.r)}</span>` : ''}${r.need ? '<span class="dot" role="img" aria-label="Needs you"></span>' : ''}${one ? link(l[0]) : r.ui && !pick ? I.right : ''}`;
    const main = tap ? `<button class="r clw" ${put({ ui: r.act || r.ui, flip: pick ? r : null })}${pick ? ` role="${pick}" aria-checked="${on}"` : ''}>${left}${mid}${right}</button>` : `<div class="r clw">${left}${mid}${right}</div>`;
    const f = r.field, u = r.link && web(r.link.url);
    const under = `${r.code ? `<div class="aitype" aria-label="Code">${esc(r.code)}</div>` : ''}${u ? `<a class="bt soft" href="${esc(u)}" target="_blank" rel="noopener noreferrer" ${put({ copy: r.code || '' })}>${esc(r.link.label)}</a>` : ''}`
      + `${f ? `<input class="clf" data-clf="${esc(k)}" aria-label="${esc(f.ph)}" placeholder="${esc(f.ph)}" value="${esc(typed.get(k) || '')}" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"${busy ? ' disabled' : ''}>` : ''}`
      + `${f || (l.length && !one) ? `<div class="bs">${one ? '' : l.map((a) => big(a)).join('')}${f ? big({ label: f.label, cls: 'primary', x: f.x, from: k }) : ''}</div>` : ''}`;
    return `<div class="clo">${main}${under ? `<div class="clu">${under}</div>` : ''}</div>`;
  }
  const head = (s, i) => (s.h || s.right || s.live ? `<h2 class="g fpg${i ? '' : ' first'}"><span>${esc(s.h)}</span>${s.live ? st(s.live) : s.right ? `<span>${esc(s.right)}</span>` : ''}</h2>` : i ? '<div class="clg"></div>' : '');
  const frame = (title, live, body, foot) => ({ bar: `<button class="ib" data-do="back" aria-label="Back">${I.back}</button><span class="n"><span class="c"><b>${esc(title)}</b></span></span>${live ? st(live) : ''}`, body, foot });
  function view() {
    const s = at(), g = got && got.at === s.at && got.id === (s.id || '') ? got.page : null, title = (g && g.title) || (s.at === 'bills' ? 'Cloud bills' : '');
    acts = [];
    if (s.key) return paper ? paperView() : frame('Paper key', null, `<div class="one">${far ? away() : '<span class="spin"></span>'}</div>`, '');
    const none = g && !g.sections.length && !g.pay; // (nothing to have: why, or it's still being asked)
    if (none && g.fine.length) return frame(title, null, `<div class="one"><p>${g.fine.map(esc).join('<br>')}</p></div>`, '');
    if (!g || g.wait || none) return frame(title, null, `<div class="one">${far || (onMac() && S.off) ? away() : '<span class="spin"></span>'}</div>`, '');
    const note = far || (onMac() && S.off) ? `Not connected to ${macName()}.` : g.off, p = g.pay, show = g.open && pylons.list().find((x) => x.id && x.at === g.open.ui[1]);
    const body = `${note ? `<p class="cln">${esc(note)}</p>` : ''}${g.sections.map((x, i) => `${head(x, i)}<div class="cll"${x.rows.some((y) => y.radio !== undefined) ? ' role="radiogroup"' : ''}>${x.rows.map((y, j) => row(y, `${i} ${j} ${y.icon || ''}`)).join('')}</div>`).join('')}${g.fine.length ? `<p class="cln clz">${g.fine.map(esc).join('<br>')}</p>` : ''}`;
    const foot = p ? `<p class="clp">${esc(p.t)}<small>${esc(p.d)}</small>${p.bad ? `<small class="bad" role="alert">${esc(p.bad)}</small>` : ''}</p>${big(p.act, 'big')}` : show ? big({ label: show.on ? 'Its agents' : g.open.label, cls: '', ui: g.open.ui }, 'big') : '';
    return frame(title, g.live, body, foot);
  }
  const away = () => `<p>Opens when ${esc(macName())} is on</p>`;
  function paperView() {
    return frame('Paper key', null, `<h2 class="g first">${esc(paper.h)}</h2><div class="clk"><p>${esc(paper.lead)}</p><div class="clt" aria-label="The paper key">${paper.groups.map((x) => `<span>${esc(x)}</span>`).join('')}</div><p>${esc(paper.fine)}</p></div>`,
      `<button class="bt p big" ${put({ print: true })}>Print</button><div class="clq">${link({ label: 'Later', back: true })}${link({ label: 'I wrote it down', x: { do: 'paper-kept', id: at().id }, back: true })}</div>`);
  }
  function draw() {
    const s = at();
    if (!s || !S.dev) return;
    if (pressed && S.page === 'cloud') { late = true; return; }
    if (S.page !== 'cloud') { page('cloud', '<div class="tb"></div><div class="scroll clv"></div><div class="feet clx" hidden></div><div class="dock"><div id="vb"></div></div>'); was = ''; }
    const v = view(), k = JSON.stringify(v);
    if (k === was) return;
    was = k;
    const i = document.activeElement, mine = i && i.dataset && i.dataset.clf, sel = mine !== undefined && mine !== null && [i.selectionStart, i.selectionEnd];
    $('.tb').innerHTML = v.bar; $('.clv').innerHTML = v.body; $('.clx').innerHTML = v.foot; $('.clx').hidden = !v.foot;
    for (const b of document.querySelectorAll('.clv [data-clw]')) b.style.width = `${b.dataset.clw}%`; // (a style in the words of a page is refused: the page's own rules)
    if (sel) { const b = [...document.querySelectorAll('[data-clf]')].find((x) => x.dataset.clf === mine); if (b) { b.focus(); b.setSelectionRange(...sel); } }
  }

  /* ---------- Pressed ---------- */
  async function press(a) {
    if (a.print) { window.print(); return; }
    if (a.copy !== undefined) { if (a.copy) navigator.clipboard.writeText(a.copy).catch(() => drop('Couldn’t copy it. Type it there.')); return; }
    if (a.back) { if (a.x) send({ x: a.x }); history.back(); return; }
    const [what, v] = a.ui || [];
    if (what === 'show') { const p = pylons.list().find((x) => x.at === v); if (p && p.on) history.back(); else if (p) swap(p.id); return; }
    if (what === 'page') { open('page', v); return; }
    if (what === 'begin') { open('page', ''); return; }
    if (what === 'paper') { open('page', at().id, true); return; }
    if (what === 'project') { if (!onMac()) await swap(''); goPj(v); return; }
    if (what === 'limit') { limit(v); return; }
    if (busy) return;
    const x = a.from ? { ...a.x, code: (typed.get(a.from) || '').trim() } : a.x;
    if (a.from && !x.code) { const i = $('[data-clf]'); if (i) i.focus(); return; }
    // (A box fills under the finger: the Mac's answer comes a moment later.)
    if (a.flip) { if (a.flip.box !== undefined) a.flip.box = !a.flip.box; else for (const s of got.page.sections) for (const r of s.rows) if (r.radio !== undefined) r.radio = r === a.flip; draw(); } else { busy = JSON.stringify(a.x || a.ui); draw(); }
    const r = await send(a.ui ? { ui: a.ui } : { x });
    busy = '';
    if (!r) { if (a.flip) look(); draw(); return; }
    if (a.from && !r.say) typed.delete(a.from);
    if (r.bill) bill(r.bill);
    draw();
    if (what === 'sure' && v && $('.clv')) $('.clv').scrollTop = 0;
  }
  // → what came of it, or null: it may not have been done.
  async function send(a) {
    try {
      if (onMac() ? !S.up : far) throw Object.assign(new Error(''), { lost: true });
      const r = await ask('cloud-do', a);
      if (r.say) drop(r.say);
      if (r.page) came(r); else if (r.page === null) look(); // (the Mac started anew meanwhile)
      return r;
    } catch (e) { drop(e.lost ? `Not connected to ${macName()}.` : e.message); return null; }
  }
  const bill = (b) => upSheet(`<h3>${esc(b.title)}</h3><div class="clh">${b.lines.map((l) => `<div><span>${esc(l.t)}${l.tier ? `<small>${esc(l.tier)}</small>` : ''}</span><span>${esc(l.amount)}</span></div>`).join('')}<div class="tot"><span>Total</span><span>${esc(b.total)}</span></div></div>`);
  function limit(v) {
    upSheet(`<h3>Limit</h3><p>The most your cloud may cost a month.</p><form class="pjnew cllim"><label><span>$</span><input id="cllim" type="text" inputmode="decimal" aria-label="Dollars a month" maxlength="10" autocomplete="off" value="${esc(v)}"></label><button class="bt p" type="submit">Change limit</button></form>`);
    const i = $('#cllim'); i.focus(); i.select();
  }
  async function limitTo() {
    const b = $('.cllim .bt'), to = $('#cllim').value.trim();
    if (!to) return;
    b.disabled = true;
    const r = await send({ x: { mine: { do: 'limit', to } } });
    if (r && !r.bad && r.page) closeSheet(); else if (b.isConnected) b.disabled = false;
  }

  const word = (x) => (x.needs ? 'Needs you' : STATE[x.state] || '');
  return {
    // Under this phone's Pylons: one to be had, one that can't be picked now, and what it costs.
    rows() {
      const b = brief(), have = pylons.list().filter((p) => p.id);
      if (!b) return '';
      // (One this phone has is a row already: pick, below.)
      const sr = (icon, t, d, where, id) => `<button class="sr" data-clo="${esc(where)}" data-clid="${esc(id)}">${icon}<span>${esc(t)}</span>${d ? `<em>${esc(d)}</em>` : ''}${I.right}</button>`;
      const l = b.list.filter((x) => !have.some((p) => p.at === x.home));
      return l.map((x) => sr(I.cloud, x.name, word(x), 'page', x.id)).join('')
        + (b.offer && !b.list.length ? sr(I.cloud, 'Run Pylon in the cloud', '', 'page', '') : '') + (b.bills ? sr(svg(ICON.card, 20, 1.3), 'Cloud bills', b.bills.needs ? 'Needs you' : b.bills.fee, 'bills', '') : '');
    },
    // One this phone has: what's said at its name, and its page where there's nothing to pick now, or something waits there. → { word, id } or null
    pick(home) { const x = ((brief() || {}).list || []).find((y) => y.home && y.home === home); return x && (x.state || x.needs) ? { word: word(x), id: x.needs || x.state !== 'down' ? x.id : '' } : null; },
    // The sheet opens while another Pylon is on screen: what the Mac last said of its rows may be old, so it's asked.
    fresh() { if (!onMac() && first() && brief() && !at()) ask('cloud', { at: '' }).then((r) => { if ('brief' in r) briefly(r.brief); }, () => {}).finally(() => { if (!at()) letGo(); }); },
    brief: briefly, came, went, look, draw, on: () => !!at(),
    // The Pylon on screen can't be reached, or is again.
    lost: () => { if (at()) draw(); },
    globe: (bad) => `<span class="clgl${bad === 'bad' ? ' bad' : ''}" role="img" aria-label="${bad === 'bad' ? 'Online, needs a look' : 'Online'}">${svg(ICON.globe, 20, 1.1)}</span>`,
    click(q) {
      let b;
      if ((b = q('[data-clo]'))) { closeSheet(); open(b.dataset.clo, b.dataset.clid); return true; }
      if ((b = q('[data-cl]'))) { const a = acts[Number(b.dataset.cl)]; if (a && !b.disabled) press(a); return a && a.copy !== undefined ? 'link' : true; }
      return false;
    },
    input(i) { if (i.dataset.clf === undefined) return false; typed.set(i.dataset.clf, i.value); return true; },
    key(i) { if (i.dataset.clf === undefined) return false; const a = acts.find((x) => x.from === i.dataset.clf); if (a) { i.blur(); press(a); } return true; },
    submit(f) { if (!f.classList.contains('cllim')) return false; limitTo(); return true; },
  };
}
module.exports = { cloud };
