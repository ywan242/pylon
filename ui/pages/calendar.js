'use strict';
// Calendar's page: Week, Month and Year (years one after another, scrolling), the calendars to show,
// a sheet to add an entry by typing it, and a card for an entry you open.
const C = { view: 'week', at: new Date(), data: null, sel: '', yearFrom: 0, yearTo: 0, years: {}, scrolled: false, mFrom: null, mWeeks: 0, mJump: null };
const MORE = 8; // weeks added above or below as Month scrolls
const HPX = 52; // one hour in the week view
const nowTop = (d) => (d.getHours() * 60 + d.getMinutes()) * HPX / 60;
const pad = (n) => String(n).padStart(2, '0');
const dk = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const st = (d) => `${dk(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const sameDay = (a, b) => dk(a) === dk(b);
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hm = (d) => `${d.getHours()}:${pad(d.getMinutes())}`;
const cal = (id) => (C.data ? C.data.cals.find((c) => c.id === id) : null) || { color: 'var(--c-gray)', name: '' };
const shown = (it) => !cal(it.cal).hidden;
// The last day of an entry: a whole-day entry may span several.
const lastDay = (it) => (it.allDay && it.end && it.end.slice(0, 10) > it.start.slice(0, 10) ? it.end.slice(0, 10) : it.start.slice(0, 10));
const REPEAT_WORDS = { '': 'Doesn’t repeat', day: 'Every day', weekday: 'Every weekday', week: 'Every week', month: 'Every month', year: 'Every year' };

/* ---------- Loading ---------- */
function range() {
  if (C.view === 'week') { const a = monday(C.at); return [a, addDays(a, 7)]; }
  if (C.view === 'month') {
    // Weeks one after another: some before the month you're on and some after; more come as you scroll.
    if (!C.mFrom) { C.mFrom = addDays(monday(new Date(C.at.getFullYear(), C.at.getMonth(), 1)), -7 * MORE); C.mWeeks = MORE * 2 + 6; C.mJump = new Date(C.at.getFullYear(), C.at.getMonth(), 1); }
    return [C.mFrom, addDays(C.mFrom, 7 * C.mWeeks)];
  }
  return [new Date(C.at.getFullYear(), 0, 1), new Date(C.at.getFullYear() + 1, 0, 1)];
}
async function load() {
  if (C.view === 'year') { await loadYears(true); return; }
  const [a, b] = range();
  C.data = await call('cal-state', { from: st(a), to: st(b) });
  render();
}
async function loadYear(y) { C.years[y] = await call('cal-state', { from: `${y}-01-01T00:00`, to: `${y + 1}-01-01T00:00` }); }
async function loadYears(fresh) {
  if (fresh) { C.years = {}; C.yearFrom = C.at.getFullYear(); C.yearTo = C.yearFrom + 1; }
  for (let y = C.yearFrom; y <= C.yearTo; y++) if (!C.years[y]) await loadYear(y);
  C.data = C.years[C.yearFrom];
  render();
}

/* ---------- Header ---------- */
function header() {
  const [a] = range();
  if (C.view === 'week') {
    const b = addDays(a, 6);
    $('ttl').textContent = a.getMonth() === b.getMonth() ? `${MON[a.getMonth()].slice(0, 3)} ${a.getDate()} – ${b.getDate()}` : `${MON[a.getMonth()].slice(0, 3)} ${a.getDate()} – ${MON[b.getMonth()].slice(0, 3)} ${b.getDate()}`;
    $('yr').textContent = String(b.getFullYear());
  } else if (C.view === 'month') { $('ttl').textContent = MON[C.at.getMonth()]; $('yr').textContent = String(C.at.getFullYear()); }
  else { $('ttl').textContent = 'Year'; $('yr').textContent = ''; }
  for (const b of document.querySelectorAll('[data-view]')) { b.classList.toggle('on', b.dataset.view === C.view); b.setAttribute('aria-pressed', String(b.dataset.view === C.view)); }
  const unit = C.view === 'week' ? 'week' : C.view === 'month' ? 'month' : 'year';
  for (const b of document.querySelectorAll('.chd [data-nav="-1"], .chd [data-nav="1"]')) b.setAttribute('aria-label', `${b.dataset.nav === '1' ? 'Next' : 'Previous'} ${unit}`);
  document.title = 'Calendar';
  // Beside a task this header is the panel's bar (docs/PANEL.md); its buttons press the same ones here.
  const ex = calExports().filter((x) => !x.sep);
  Frame.set({ title: $('ttl').textContent, meta: C.view === 'month' ? $('yr').textContent : '', actions: [
    { id: 'nav:-1', icon: 'back', title: 'Back', group: 'nav' }, { id: 'nav:0', label: 'Today', group: 'nav' }, { id: 'nav:1', icon: 'fwd', title: 'Forward', group: 'nav' },
    { id: 'comment', icon: 'comment', label: 'Comment', on: !!(CM && CM.mode) },
    { id: 'more', icon: 'more', title: 'More', menu: [
      C.view === 'week' ? { id: 'view:month', label: 'Show the month' } : { id: 'view:week', label: 'Show the week' }, { sep: true },
      ...ex.map((x) => ({ id: 'export:' + x.id, label: x.id ? `Export ${x.label} as .ics` : 'Export all calendars as .ics' })),
    ] },
  ] });
}
// Export: all your calendars, or one, as an .ics file (the Agents calendar is what runs, not entries).
function calExports() {
  const mine = ((C.data && C.data.cals) || []).filter((c) => !c.agents);
  return [{ id: '', label: 'All calendars', hint: '.ics' }].concat(mine.length > 1 ? [{ sep: true }].concat(mine.map((c) => ({ id: c.id, label: c.name }))) : []);
}
async function calExport(id) {
  const r = await call('cal-export', { cal: id });
  if (r && r.saved) toast('Exported');
}
Frame.on((id) => {
  if (id === 'comment') { if (CM) CM.toggle(); return; }
  const [k, ...rest] = id.split(':'), v = rest.join(':');
  if (k === 'export') { calExport(v); return; }
  const b = k === 'nav' ? document.querySelector(`.chd [data-nav="${v}"]`) : k === 'view' ? document.querySelector(`.chd [data-view="${v}"]`) : null;
  if (b) b.click();
});
function calsRow() {
  if (!C.data) return;
  $('cals').innerHTML = C.data.cals.map((c) => `<button class="${c.hidden ? 'off' : ''}" data-cal="${esc(c.id)}" aria-pressed="${!c.hidden}" title="${c.hidden ? 'Show' : 'Hide'} ${esc(c.name)}"><span class="cd" style="background:${esc(c.color)}"></span>${esc(c.name)}</button>`).join('');
}

/* ---------- An entry, as a block or a line ---------- */
function line(it) {
  const s = parse(it.start);
  return `<button class="chipline" data-item="${esc(it.key)}" data-part="${esc(it.key)}"><span class="cd" style="background:${esc(cal(it.cal).color)}"></span>${it.allDay ? '' : `<span class="tm">${hm(s)}</span>`}<span class="nm">${esc(it.title)}</span></button>`;
}

/* ---------- Week, beside a conversation: a list, day by day ---------- */
// A day with nothing on it isn't listed; days in a row with the same whole-day entries, and nothing
// else, are one.
const narrow = () => document.body.classList.contains('side') || document.body.classList.contains('framed');
function weekList() {
  const [a] = range(), today = new Date(), items = C.data.items.filter(shown);
  const groups = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(a, i), next = addDays(d, 1), k = dk(d);
    const on = items.filter((it) => {
      if (it.allDay) return it.start.slice(0, 10) <= k && lastDay(it) >= k;
      const s = parse(it.start), e = (it.end && parse(it.end)) || s;
      return sameDay(s, d) || (it.kind !== 'agent' && s < d && e > d && s < next);
    }).sort((x, y) => (y.allDay ? 1 : 0) - (x.allDay ? 1 : 0) || x.start.localeCompare(y.start));
    if (!on.length) continue;
    const same = on.every((it) => it.allDay) ? on.map((it) => it.key).join() : '', was = groups[groups.length - 1];
    if (same && was && was.same === same && sameDay(addDays(was.days[was.days.length - 1], 1), d)) was.days.push(d);
    else groups.push({ days: [d], on, same });
  }
  if (!groups.length) return emptyState(CAL_ICON, 'Nothing this week', 'Ask any agent to add something.');
  const dayName = (d) => `${sameDay(d, today) ? 'Today, ' : ''}${d.toLocaleDateString('en-US', { weekday: 'long' })} ${d.getDate()}`;
  // One from the day before says when it ends.
  const when = (it, d) => { if (it.allDay) return 'All day'; const s = parse(it.start), e = it.kind === 'mine' && it.end ? parse(it.end) : null; if (e && s < d) return e >= addDays(d, 1) ? 'All day' : `until ${hm(e)}`; return e && e > s ? `${hm(s)} – ${hm(e)}` : hm(s); };
  return `<div class="wlist" id="wlist">${groups.map((g) => `<section data-day="${dk(g.days[0])}"><h2${g.days.some((d) => sameDay(d, today)) ? ' class="today"' : ''}>${g.days.map(dayName).join(', ')}</h2><div class="irows">${g.on.map((it) => `<button class="irow" data-item="${esc(it.key)}" data-part="${esc(it.key)}"><span class="cd" style="background:${esc(cal(it.cal).color)}"></span><span class="tm">${when(it, g.days[0])}</span><span class="nm">${esc(it.title)}</span>${it.agentName ? `<span class="st">${esc(it.agentName)}</span>` : ''}</button>`).join('')}</div></section>`).join('')}</div>`;
}
const CAL_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v2.5M10.5 2v2.5"/></svg>';

/* ---------- Week ---------- */
function week() {
  const [a] = range();
  const days = [...Array(7)].map((_, i) => addDays(a, i));
  const today = new Date();
  const items = C.data.items.filter(shown);
  let h = `<div class="wdays"><div></div>${days.map((d, i) => `<div class="d ${sameDay(d, today) ? 'today' : ''} ${i >= 5 ? 'wk' : ''}"><span class="w">${WD[i]}</span><span class="n">${d.getDate()}</span></div>`).join('')}</div>`;
  // Whole-day entries: one bar across the days each covers.
  const first = dk(days[0]), last = dk(days[6]);
  const ad = items.filter((it) => it.allDay && it.start.slice(0, 10) <= last && lastDay(it) >= first).sort((x, y) => x.start.localeCompare(y.start) || lastDay(y).localeCompare(lastDay(x)));
  const col = (k) => Math.max(0, Math.min(6, Math.round((parse(k) - days[0]) / 86400000)));
  if (ad.length) h += `<div class="allday"><div class="lab">All day</div><div class="adgrid">${ad.map((it) => { const c = cal(it.cal); return `<button class="adbar" data-item="${esc(it.key)}" data-part="${esc(it.key)}" style="grid-column:${col(it.start.slice(0, 10)) + 1} / ${col(lastDay(it)) + 2};--cc:${esc(c.color)}"><span class="nm">${esc(it.title)}</span></button>`; }).join('')}</div></div>`;
  h += `<div class="wscroll" id="wscroll"><div class="wgrid" style="--h:${HPX}px;height:${24 * HPX}px"><div class="hrs">${[...Array(23)].map((_, i) => `<span style="top:${(i + 1) * HPX}px">${i + 1}</span>`).join('')}</div><div class="lines"></div>`;
  for (const d of days) {
    // What's on that day: an entry over midnight ends at the foot of the day, and goes on at the top of the next.
    const next = addDays(d, 1), dayItems = [];
    for (const it of items) {
      if (it.allDay) continue;
      const s = parse(it.start), e = (it.end && parse(it.end)) || new Date(s.getTime() + 1800000);
      if (s >= next || (e <= d && !sameDay(s, d)) || (it.kind === 'agent' && !sameDay(s, d))) continue;
      dayItems.push({ it, s: s < d ? d : s, e: e > next ? next : e, from: s, to: e });
    }
    dayItems.sort((x, y) => x.s - y.s);
    // Side by side when they overlap.
    const lanes = [];
    for (const x of dayItems) {
      x.lane = lanes.findIndex((l) => l <= x.s.getTime());
      if (x.lane < 0) { x.lane = lanes.length; lanes.push(0); }
      lanes[x.lane] = x.e.getTime();
    }
    // Ones that overlap, directly or through another, share the width evenly: none covers another.
    for (let i = 0; i < dayItems.length;) {
      let j = i, end = 0, n = 1;
      for (; j < dayItems.length && (j === i || dayItems[j].s.getTime() < end); j++) { end = Math.max(end, dayItems[j].e.getTime()); n = Math.max(n, dayItems[j].lane + 1); }
      for (; i < j; i++) dayItems[i].n = n;
    }
    h += `<div class="col" data-day="${dk(d)}" data-part="day:${dk(d)}">`;
    const at = (t) => (t >= next ? 1440 : t.getHours() * 60 + t.getMinutes()) * HPX / 60;
    for (const x of dayItems) {
      const it = x.it, c = cal(it.cal);
      const top = Math.min(at(x.s), 24 * HPX - 24);
      const ht = Math.max(22, at(x.e) - top - 2);
      const w = 100 / x.n;
      const sub = it.kind === 'agent' ? `${hm(x.from)}${it.done ? (it.done.ok ? ' · done' : ' · failed') : it.on ? '' : ' · paused'}` : `${hm(x.from)} – ${hm(x.to)}`;
      h += `<button class="ev ${ht < 34 ? 'short' : ''} ${x.n > 2 ? 'thin' : ''} ${it.kind === 'agent' && !it.on ? 'paused' : ''} ${C.sel === it.key ? 'sel' : ''}" data-item="${esc(it.key)}" data-part="${esc(it.key)}" style="top:${top + 1}px;height:${ht}px;left:calc(${w * x.lane}% + 2px);width:calc(${w}% - 6px);--cc:${esc(c.color)}"${it.agentName ? ` title="${esc(it.agentName)}"` : ''}>
        <div class="t"><span>${esc(it.title)}</span></div><div class="s">${sub}</div></button>`;
    }
    if (sameDay(d, today)) h += `<div class="now" style="top:${nowTop(today)}px"></div>`;
    h += '</div>';
  }
  h += '</div></div>';
  return h;
}

/* ---------- Month ---------- */
function month() {
  const [a] = range();
  const today = new Date();
  const items = C.data.items.filter(shown);
  const ROW = 22, ROWS = C.mRows = monthRows();
  let h = `<div class="mhead">${WD.map((w) => `<div>${w}</div>`).join('')}</div><div class="mscroll" id="mscroll"><div class="mgrid" id="mgrid">`;
  for (let wk = 0; wk < C.mWeeks; wk++) {
    const days = [...Array(7)].map((_, i) => addDays(a, wk * 7 + i));
    const first = dk(days[0]), last = dk(days[6]);
    const col = (k) => Math.max(0, Math.min(6, Math.round((parse(k) - days[0]) / 86400000)));
    // Whole-day entries: one bar across the days each covers this week, in lanes.
    const ad = items.filter((it) => it.allDay && it.start.slice(0, 10) <= last && lastDay(it) >= first)
      .sort((x, y) => x.start.localeCompare(y.start) || lastDay(y).localeCompare(lastDay(x)));
    const lanes = [];
    for (const it of ad) {
      it._c0 = col(it.start.slice(0, 10)); it._c1 = col(lastDay(it));
      let l = lanes.findIndex((end) => end < it._c0);
      if (l < 0) { l = lanes.length; lanes.push(-1); }
      lanes[l] = it._c1; it._lane = l;
    }
    // What fits each day: its whole-day bars, then its entries; when not all do, its last line is
    // "n more". A bar in that last line then goes too, on all its days.
    const timed = days.map((d) => items.filter((it) => !it.allDay && sameDay(parse(it.start), d)).sort((x, y) => parse(x.start) - parse(y.start)));
    const on = (i) => ad.filter((it) => it._c0 <= i && it._c1 >= i);
    const used = (i) => Math.max(0, ...on(i).filter((it) => !it._hid).map((it) => it._lane + 1));
    const over = days.map((_, i) => Math.max(0, ...on(i).map((it) => it._lane + 1)) + timed[i].length > ROWS);
    for (const it of ad) it._hid = it._lane >= ROWS || (it._lane === ROWS - 1 && over.slice(it._c0, it._c1 + 1).some(Boolean));
    const bars = Math.max(0, ...ad.filter((it) => !it._hid).map((it) => it._lane + 1));
    h += `<div class="mweek" data-wk="${dk(days[0])}" style="grid-template-rows:28px ${`${ROW}px `.repeat(bars)}minmax(0,1fr);--row:${ROW}px">`;
    days.forEach((d, i) => {
      const hidden = on(i).filter((it) => it._hid).length, room = Math.max(0, ROWS - used(i));
      const fit = !hidden && timed[i].length <= room ? timed[i].length : Math.max(0, room - 1);
      const more = hidden + timed[i].length - fit;
      const out = d.getMonth() !== C.at.getMonth() || d.getFullYear() !== C.at.getFullYear();
      h += `<div class="c ${i === 0 ? 'first' : ''} ${out ? 'out' : ''} ${i >= 5 ? 'wk' : ''} ${sameDay(d, today) ? 'today' : ''}" data-day="${dk(d)}" data-part="day:${dk(d)}" data-m="${d.getFullYear() * 12 + d.getMonth()}"><span class="n">${d.getDate() === 1 ? `${MON[d.getMonth()].slice(0, 3)} 1` : d.getDate()}</span><span class="lanes" style="--lanes:${used(i)}"></span>${timed[i].slice(0, fit).map(line).join('')}${more ? `<button class="more" data-goweek="${dk(d)}">${more} more</button>` : ''}</div>`;
    });
    for (const it of ad) {
      if (it._hid) continue;
      const c = cal(it.cal);
      const cont = it.start.slice(0, 10) < first, goes = lastDay(it) > last;
      h += `<button class="mbar ${cont ? 'cont' : ''} ${goes ? 'goes' : ''} ${C.sel === it.key ? 'sel' : ''}" data-item="${esc(it.key)}" data-part="${esc(it.key)}" style="grid-column:${it._c0 + 1} / ${it._c1 + 2};grid-row:${it._lane + 2};--cc:${esc(c.color)}"><span class="nm">${esc(it.title)}</span></button>`;
    }
    h += '</div>';
  }
  return h + '</div></div>';
}
// Month, scrolling: each week a sixth of the view; the month named in the header is the one
// filling most of it, and the days outside it are dimmed.
// Lines a day has room for, under its number.
function monthRows() { const sc = $('mscroll') || $('view'); return Math.max(2, Math.floor((Math.max(92, Math.floor((sc ? sc.clientHeight : 660) / 6)) - 34) / 22)); }
function weekH() { const sc = $('mscroll'); return sc ? Math.max(92, Math.floor(sc.clientHeight / 6)) : 110; }
function monthAt(sc) {
  const wh = weekH(), mid = sc.scrollTop + sc.clientHeight / 2;
  const d = addDays(C.mFrom, 7 * Math.floor(mid / wh));
  // The week in the middle may hold two months: the one with more of its days there.
  const later = addDays(d, 6);
  return later.getDate() >= 4 ? new Date(later.getFullYear(), later.getMonth(), 1) : new Date(d.getFullYear(), d.getMonth(), 1);
}
function markMonth() {
  const m = C.at.getFullYear() * 12 + C.at.getMonth();
  for (const c of document.querySelectorAll('#mgrid .c')) c.classList.toggle('out', Number(c.dataset.m) !== m);
  header();
}
// The week at the top, and how far into it: the place is kept by that when weeks are added before
// it or the window's size changes, not by pixels.
function mTop() {
  const sc = $('mscroll'), w = sc && sc.querySelector('.mweek');
  if (!w) return null;
  const at = sc.scrollTop / (C.mWh || weekH());
  return { day: addDays(parse(w.dataset.wk), 7 * Math.floor(at)), part: at % 1 };
}
function mTo(top) { const sc = $('mscroll'); sc.scrollTop = (Math.round((top.day - C.mFrom) / (7 * 86400000)) + top.part) * C.mWh; }
function mSize() { C.mWh = weekH(); $('mscroll').style.setProperty('--wh', C.mWh + 'px'); }
function toMonth(d, smooth) {
  const sc = $('mscroll');
  if (!sc) return;
  const wk = Math.round((monday(d) - C.mFrom) / (7 * 86400000));
  sc.scrollTo({ top: wk * weekH(), behavior: smooth ? 'smooth' : 'auto' });
}
let mBusy = false;
async function monthScroll() {
  const sc = $('mscroll');
  if (!sc || C.mWh !== weekH()) return; // being resized
  const m = monthAt(sc);
  if (m.getTime() !== new Date(C.at.getFullYear(), C.at.getMonth(), 1).getTime()) { C.at = m; markMonth(); }
  if (mBusy) return;
  const wh = weekH();
  if (sc.scrollTop + sc.clientHeight > sc.scrollHeight - 2 * wh) {
    mBusy = true; C.mWeeks += MORE; await load(); mBusy = false;
  } else if (sc.scrollTop < 2 * wh) {
    mBusy = true; C.mFrom = addDays(C.mFrom, -7 * MORE); C.mWeeks += MORE; await load(); mBusy = false;
  }
}

/* ---------- Year: one after another; more load as you scroll ---------- */
function year() {
  const today = new Date();
  let h = '<div class="yscroll" id="yscroll">';
  for (let y = C.yearFrom; y <= C.yearTo; y++) {
    const data = C.years[y];
    const byDay = {};
    if (data) for (const it of data.items) {
      if (cal(it.cal).hidden) continue;
      for (let d = parse(it.start.slice(0, 10)), n = 0; dk(d) <= lastDay(it) && n < 400; d = addDays(d, 1), n++) if (!byDay[dk(d)]) byDay[dk(d)] = it;
    }
    h += `<section class="ysec" data-year="${y}"><h2>${y}</h2><div class="ygrid">`;
    for (let m = 0; m < 12; m++) {
      const first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate();
      const ym = y * 12 + m, tm = today.getFullYear() * 12 + today.getMonth();
      h += `<button class="ymon ${ym < tm ? 'past' : ym === tm ? 'cur' : ''}" data-month="${y}-${m}"><span class="mn">${MON[m]}</span><span class="g">${'MTWTFSS'.split('').map((x) => `<span class="h">${x}</span>`).join('')}${'<span></span>'.repeat(lead)}`;
      for (let d = 1; d <= n; d++) {
        const date = new Date(y, m, d), k = dk(date), it = byDay[k], wd = date.getDay();
        h += `<span class="d ${sameDay(date, today) ? 'today' : date < today ? 'past' : ''} ${wd === 0 || wd === 6 ? 'wk' : ''}"><span class="x">${d}</span>${it ? `<i style="background:${esc(cal(it.cal).color)}"></i>` : ''}</span>`;
      }
      h += '</span></button>';
    }
    h += '</div></section>';
  }
  return h + '</div>';
}

function render() {
  if (!C.data) return;
  C.drawn = new Date();
  header();
  calsRow();
  const keep = C.view === 'week' && $('wscroll') ? $('wscroll').scrollTop : null;
  const keepY = C.view === 'year' && $('yscroll') ? $('yscroll').scrollTop : null;
  const keepM = C.view === 'month' ? mTop() : null;
  const list = C.view === 'week' && narrow(), wk = dk(range()[0]);
  const keepL = list && $('wlist') && C.listOf === wk ? $('wlist').scrollTop : null;
  $('view').innerHTML = list ? weekList() : C.view === 'week' ? week() : C.view === 'month' ? month() : year();
  C.listOf = list ? wk : '';
  if (list && $('wlist')) {
    const t = document.querySelector('.wlist .today');
    $('wlist').scrollTop = keepL !== null ? keepL : t ? t.offsetTop - 20 : 0;
  }
  if (C.view === 'week' && !list) $('wscroll').scrollTop = keep !== null ? keep : 7.5 * HPX;
  if (C.goto && C.view === 'week') gone();
  if (C.view === 'month') {
    mSize();
    if (monthRows() !== C.mRows) { $('view').innerHTML = month(); mSize(); } // its room was a guess until it was there
    if (C.mJump) { toMonth(C.mJump); C.mJump = null; } else if (keepM) mTo(keepM);
    $('mscroll').addEventListener('scroll', monthScroll, { passive: true });
  }
  if (C.view === 'year') {
    const sc = $('yscroll');
    if (keepY !== null) sc.scrollTop = keepY;
    sc.addEventListener('scroll', yearScroll);
  }
}
let yBusy = false;
async function yearScroll() {
  const sc = $('yscroll');
  if (yBusy || !sc) return;
  if (sc.scrollTop + sc.clientHeight > sc.scrollHeight - 300) { yBusy = true; C.yearTo += 1; await loadYear(C.yearTo); render(); yBusy = false; }
  else if (sc.scrollTop < 120 && C.yearFrom > 2000) {
    yBusy = true;
    const before = sc.scrollHeight;
    C.yearFrom -= 1; await loadYear(C.yearFrom); render();
    const s2 = $('yscroll'); s2.scrollTop += s2.scrollHeight - before;
    yBusy = false;
  }
}

/* ---------- An entry, opened ---------- */
function findItem(key) {
  const pools = C.view === 'year' ? Object.values(C.years) : [C.data];
  for (const p of pools) { const it = p && p.items.find((x) => x.key === key); if (it) return it; }
  return null;
}
const POP_COMMENT = '<button class="ui-button quiet" data-pact="comment"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z"/></svg>Comment</button>';
function openPop(it, el) {
  C.sel = it.key;
  const c = cal(it.cal);
  const s = parse(it.start), e = parse(it.end);
  const span = it.allDay && lastDay(it) !== it.start.slice(0, 10);
  const when = span ? `${s.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} – ${parse(lastDay(it)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`
    : it.allDay ? s.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : `${s.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${hm(s)}${it.kind === 'mine' && e ? ` – ${hm(e)}` : ''}`;
  let h;
  if (it.kind === 'agent') {
    h = `<div><div class="meta"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)} · ${esc(it.agentName)}${it.on ? '' : ' · off'}</div><h3>${esc(it.every)}</h3></div>
      <p>${esc(it.agentName)}’s hook. Tells ${esc(it.agentName)}: ${esc(it.says)}</p>
      <div class="rows"><div><span class="k">When</span><span>${esc(when)}</span></div>
      ${it.done ? `<div><span class="k">Came</span><span>${it.done.ok ? 'Yes' : 'Didn’t come'}${!it.done.ok && it.done.result ? ` · ${esc(it.done.result.slice(0, 80))}` : ''}</span></div>` : ''}</div>
      <div class="acts">${POP_COMMENT}<span class="grow"></span><button class="ui-button quiet" data-pact="agent" data-id="${esc(it.agent)}">Open ${esc(it.agentName)}</button></div>`;
  } else {
    h = `<div><div class="meta"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}</div><h3>${esc(it.title)}</h3></div>
      <div class="rows"><div><span class="k">When</span><span>${esc(when)}</span></div>${it.repeat ? `<div><span class="k">Repeats</span><span>${esc(REPEAT_WORDS[it.repeat])}</span></div>` : ''}${it.remind ? `<div><span class="k">Reminder</span><span>${remindWords(it.remind)}</span></div>` : ''}</div>
      ${it.notes ? `<p>${esc(it.notes)}</p>` : ''}
      <div class="acts">${POP_COMMENT}</div>`;
  }
  const p = $('pop');
  clearTimeout(popT); p.classList.remove('leaving');
  p.innerHTML = h;
  p.hidden = false;
  const r = el.getBoundingClientRect();
  // Beside it; under it (or over it) when neither side has room.
  const right = r.right + 10 + 340 < innerWidth, under = !right && r.left < 360;
  p.style.left = (right ? r.right + 10 : under ? Math.max(10, Math.min(r.left, innerWidth - 350)) : r.left - 350) + 'px';
  const top = !under ? r.top : r.bottom + 6 + p.offsetHeight < innerHeight - 10 ? r.bottom + 6 : r.top - p.offsetHeight - 6;
  p.style.top = Math.max(10, Math.min(innerHeight - p.offsetHeight - 10, top)) + 'px';
  for (const x of document.querySelectorAll('[data-item].sel')) x.classList.remove('sel');
  el.classList.add('sel');
}
// Leaving: a quick fade (the shared popover's .leaving), then hidden.
let popT = null;
function closePop() {
  const p = $('pop');
  if (!p.hidden && !p.classList.contains('leaving')) { p.classList.add('leaving'); clearTimeout(popT); popT = setTimeout(() => { p.hidden = true; p.classList.remove('leaving'); }, 100); }
  C.sel = ''; for (const x of document.querySelectorAll('[data-item].sel')) x.classList.remove('sel'); }

/* ---------- New / edit: say it, check what Pylon understood, add ---------- */
const S = { touched: false, edit: null, cal: '', agent: '' };
function sheetHtml(f) {
  const cals = C.data.cals;
  const isAgent = cal(S.cal).agents;
  return `${S.edit ? '' : `<input class="ui-field say" id="say" placeholder="What and when, like “Lunch with Sam Friday 12:30”" aria-label="What and when" value="${esc(f.text || '')}">`}
    <div class="form">
      <label for="sTitle">${isAgent ? 'Task' : 'Title'}</label><input class="ui-field title" id="sTitle" value="${esc(f.title || '')}">
      <span class="k">Calendar</span><div class="calpick" role="radiogroup" aria-label="Calendar">${cals.filter((c) => !c.agents).map((c) => `<button type="button" role="radio" aria-checked="${S.cal === c.id}" class="ui-button${S.cal === c.id ? ' on' : ''}" data-scal="${esc(c.id)}"><span class="cd" style="background:${esc(c.color)}"></span>${esc(c.name)}</button>`).join('')}</div>
      <label for="sDate">When</label><div class="row"><input class="ui-field" type="date" id="sDate" value="${esc((f.start || '').slice(0, 10))}">
        <input class="ui-field" type="time" id="sStart" value="${esc((f.start || '').slice(11, 16))}" ${f.allDay ? 'hidden' : ''}>${isAgent ? '' : `<span ${f.allDay ? 'hidden' : ''}>–</span><input class="ui-field" type="time" id="sEnd" value="${esc((f.end || '').slice(11, 16))}" ${f.allDay ? 'hidden' : ''}>
        <span ${f.allDay ? '' : 'hidden'}>to</span><input class="ui-field" type="date" id="sEndDay" aria-label="Last day" value="${esc(f.allDay && f.end ? f.end.slice(0, 10) : '')}" ${f.allDay ? '' : 'hidden'}>
        <label><input type="checkbox" class="ui-check" id="sAll" ${f.allDay ? 'checked' : ''}>All day</label>`}</div>
      <label for="sRepeat">Repeats</label><div class="row"><select class="ui-field" id="sRepeat">${Object.entries(REPEAT_WORDS).filter(([k]) => !isAgent || ['', 'day', 'weekday', 'week'].includes(k)).map(([k, l]) => `<option value="${k}" ${f.repeat === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${isAgent ? `<select class="ui-field" id="sAgent" aria-label="Agent">${C.data.agents.map((a) => `<option value="${esc(a.id)}" ${(S.agent || C.data.agent) === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>` : `<select class="ui-field" id="sRemind" aria-label="Reminder">${[[0, 'At start time'], [5, '5 min before'], [10, '10 min before'], [30, '30 min before'], [60, '1 hour before'], [1440, 'A day before']].concat([0, 5, 10, 30, 60, 1440].includes(Number(f.remind || 0)) ? [] : [[Number(f.remind), remindWords(Number(f.remind))]]).sort((x, y) => x[0] - y[0]).map(([v, l]) => `<option value="${v}" ${Number(f.remind || 0) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`}</div>
    </div>
    <div class="ui-error err" id="sErr" role="alert"></div>`;
}
// The end's day: the next one for 22:00 – 02:00; as many days on as it was for an entry over several.
function endAt(date, from, to) {
  if (!to || !date) return '';
  const on = S.span > 1 ? S.span : to <= from ? 1 : 0;
  const d = new Date(date + 'T12:00');
  d.setDate(d.getDate() + on);
  return `${st(d).slice(0, 10)}T${to}`;
}
const remindWords = (m) => (m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? '' : 's'} before` : m % 60 === 0 ? `${m / 60} hour${m === 60 ? '' : 's'} before` : `${m} min before`);
function fields() {
  const allDay = $('sAll') ? $('sAll').checked : false;
  const date = $('sDate').value;
  return { text: $('say') ? $('say').value : '', title: $('sTitle').value.trim(), cal: S.cal, allDay,
    start: allDay ? date : `${date}T${$('sStart').value || '09:00'}`, end: allDay ? ($('sEndDay') && $('sEndDay').value > date ? $('sEndDay').value : '') : !$('sEnd') ? '' : endAt(date, $('sStart').value || '09:00', $('sEnd').value),
    repeat: $('sRepeat').value, remind: $('sRemind') ? Number($('sRemind').value) : 0, agent: $('sAgent') ? $('sAgent').value : '' };
}
function drawSheet(f) { $('sheet').innerHTML = sheetHtml(f); }
// The sheet is open while the shared dialog holds it (#sheet inside it).
const sheetOpen = () => !!$('sheet');
// New / edit in the shared dialog (ui.dialog): Escape, a click outside or Cancel close it; Enter in
// a field or the primary button saves; it stays open while saving fails.
function openSheet(prefill, edit) {
  if (sheetOpen()) return;
  closePop();
  S.edit = edit || null; S.touched = !!edit;
  S.cal = (prefill && prefill.cal) || (C.data.cals.find((c) => !c.agents && !c.hidden) || C.data.cals[0]).id;
  const now = new Date(); now.setMinutes(0, 0, 0); now.setHours(now.getHours() + 1);
  const f = Object.assign({ start: st(now), end: st(new Date(now.getTime() + 3600000)), repeat: '', remind: 0 }, prefill || {});
  S.span = edit && f.end && !f.allDay ? Math.round((new Date(f.end.slice(0, 10) + 'T12:00') - new Date(f.start.slice(0, 10) + 'T12:00')) / 86400000) : 0;
  const body = document.createElement('div');
  body.id = 'sheet'; body.className = 'sheet';
  body.innerHTML = sheetHtml(f);
  const id = S.edit;
  window.ui.dialog({ title: id ? 'Edit entry' : 'New entry', wide: true, body, actions: [
    ...(id ? [{ label: 'Delete', danger: true, run: async () => { await call('cal-remove', id); load(); } }] : []),
    { label: 'Cancel' },
    { label: id ? 'Save' : 'Add', primary: true, run: saveSheet },
  ] }).then(() => { S.edit = null; });
}
let sayT = null;
document.addEventListener('input', (e) => {
  if (e.target.id === 'say') {
    clearTimeout(sayT);
    const text = e.target.value;
    sayT = setTimeout(async () => {
      if (!text.trim()) return;
      const r = await call('cal-parse', text);
      if (!r || !sheetOpen() || !$('say')) return;
      if (!S.touchedCal && cal(S.cal).agents) S.cal = (C.data.cals.find((c) => !c.agents && !c.hidden) || C.data.cals[0]).id;
      const pos = $('say').selectionStart;
      drawSheet(Object.assign({ text }, r));
      $('say').focus(); $('say').setSelectionRange(pos, pos);
    }, 180);
  }
  if (e.target.id === 'newcal') e.target.dataset.v = e.target.value;
  if (e.target.id === 'sTitle') { e.target.classList.remove('error'); $('sErr').textContent = ''; }
});
document.addEventListener('change', (e) => { if (e.target.id === 'sAll') drawSheet(fields()); });
async function saveSheet() {
  const f = fields();
  if (!f.title) { $('sErr').textContent = 'Add a title.'; $('sTitle').classList.add('error'); $('sTitle').focus(); return false; }
  try {
    if (S.edit) await call('cal-change', { id: S.edit, patch: { title: f.title, cal: f.cal, start: f.start, end: f.end, allDay: f.allDay, repeat: f.repeat, remind: f.remind } });
    else await call('cal-add', Object.assign(f, { prompt: f.title }));
    load();
    return true;
  } catch (err) { if ($('sErr')) $('sErr').textContent = String(err.message || err).replace(/^Error invoking remote method 'page': (Error: )?/, ''); return false; }
}

/* ---------- Clicks and keys ---------- */
document.addEventListener('click', async (e) => {
  if (CM && CM.mode && !e.target.closest('.pgbar, .cals')) return;
  const el = (s) => e.target.closest(s);
  let b;
  if ((b = el('[data-scal]'))) { const f = fields(); S.cal = b.dataset.scal; S.touchedCal = true; drawSheet(f); return; }
  if (el('#sheet') || el('.ui-scrim')) return;
  if ((b = el('[data-task]'))) { e.preventDefault(); call('cal-task', b.dataset.task); return; }
  if ((b = el('[data-pact]'))) {
    const a = b.dataset.pact, id = b.dataset.id;
    if (a === 'comment') { const on = document.querySelector('[data-item].sel'); closePop(); if (CM && on) CM.on(on); return; }
    if (a === 'pause' || a === 'resume') { await call('cal-pause', { id, on: a === 'resume' }); closePop(); load(); }
    if (a === 'remove') {
      const it = findItem(C.sel), agent = it && it.kind === 'agent', name = it ? `“${it.title}”` : 'this';
      closePop();
      if (await window.ui.confirm(agent ? `Remove ${name}?` : `Delete ${name}?`, agent ? 'It won’t run again.' : 'This can’t be undone.', agent ? 'Remove' : 'Delete', { danger: true })) { await call('cal-remove', id); load(); }
    }
    if (a === 'agent') call('cal-task', id);
    if (a === 'edit') { const it = findItem(id); if (it) openSheet({ title: it.title, cal: it.cal, start: it.allDay ? it.first : it.first, end: it.firstEnd, allDay: it.allDay, repeat: it.repeat, remind: it.remind }, it.id); }
    return;
  }
  if ((b = el('[data-item]'))) { const it = findItem(b.dataset.item); if (it) openPop(it, b); return; }
  if (!el('#pop')) closePop();
  if ((b = el('[data-nav]'))) {
    const n = Number(b.dataset.nav);
    if (n === 0) { C.at = new Date(); C.mFrom = null; if (C.view === 'year') { await loadYears(true); const s = document.querySelector(`[data-year="${C.at.getFullYear()}"]`); if (s) s.scrollIntoView(); return; } }
    else if (C.view === 'week') C.at = addDays(C.at, 7 * n);
    else if (C.view === 'month') {
      const to = new Date(C.at.getFullYear(), C.at.getMonth() + n, 1);
      const [a, b] = range();
      if (to - a >= 7 * 86400000 && addDays(to, 42) <= b) { toMonth(to, true); return; }
      C.at = to; C.mFrom = null;
    }
    else { const sc = $('yscroll'); if (sc) sc.scrollBy({ top: n * sc.clientHeight * 0.9, behavior: 'smooth' }); return; }
    load(); return;
  }
  if ((b = el('[data-view]'))) { C.view = b.dataset.view; C.mFrom = null; try { localStorage.setItem('calView', C.view); } catch (err) { /* not kept */ } load(); return; }
  if ((b = el('[data-month]'))) { const [y, m] = b.dataset.month.split('-').map(Number); C.at = new Date(y, m, 1); C.view = 'month'; C.mFrom = null; load(); return; }
  if ((b = el('[data-goweek]'))) { C.at = parse(b.dataset.goweek); C.view = 'week'; load(); return; }
  if ((b = el('[data-cal]'))) { const c = cal(b.dataset.cal); await call('cal-show', { id: c.id, on: !!c.hidden }); return; }
  if ((b = el('[data-act]'))) {
    if (b.dataset.act === 'new') openSheet();
    if (b.dataset.act === 'more') {
      const ex = calExports().filter((x) => !x.sep);
      window.ui.menu(b, [{ group: 'Export as .ics' }, ...ex.map((x) => ({ label: x.label, run: () => calExport(x.id) }))]);
    }
    if (b.dataset.act === 'newcal') { C.newCal = true; calsRow(); }
    return;
  }
});
document.addEventListener('keydown', async (e) => {
  if (e.target.id === 'newcal') {
    if (e.key === 'Enter' && e.target.value.trim()) { await call('cal-new-calendar', e.target.value.trim()); C.newCal = false; load(); }
    if (e.key === 'Escape') { C.newCal = false; calsRow(); }
    return;
  }
  if (e.defaultPrevented || sheetOpen() || document.querySelector('.ui-scrim')) return; // the dialog has its own keys
  if (e.key === 'Escape') closePop();
});
document.addEventListener('focusout', (e) => { if (e.target.id === 'newcal') setTimeout(() => { if (C.newCal && document.activeElement && document.activeElement.id !== 'newcal') { C.newCal = false; calsRow(); } }, 150); });

let soon = null;
const again = () => { clearTimeout(soon); soon = setTimeout(() => { if (!sheetOpen() && $('pop').hidden) { if (C.view === 'year') { const from = C.yearFrom, to = C.yearTo; C.years = {}; C.yearFrom = from; C.yearTo = to; loadYears(false); } else load(); } }, 200); };
// At a day, or at an entry's (its card, or an agent, opened it): the week it's in, with it marked.
function goTo(x) {
  if (!x || !x.day) { load(); return; } // (it isn't there any more: the calendar still is)
  C.at = parse(x.day); C.view = 'week'; C.goto = { day: x.day.slice(0, 10), item: x.item || '' };
  load();
}
// In view once it's drawn.
function gone() {
  const g = C.goto; if (!g) return; C.goto = null;
  const el = (g.item && [...document.querySelectorAll('[data-item]')].find((b) => b.dataset.item.startsWith(g.item))) || document.querySelector(`[data-day="${g.day}"]`);
  if (el) el.scrollIntoView({ block: 'center' });
}
api.on('calendar', (d) => { if (d && d.go) goTo(d.go); else again(); });
// The now line goes down by itself; on a new day the week is drawn again.
every(60000, () => {
  if (!C.drawn || C.view !== 'week' || sheetOpen() || !$('pop').hidden) return;
  const now = new Date(), l = document.querySelector('.wgrid .now');
  if (!sameDay(now, C.drawn)) render(); else if (l) l.style.top = `${nowTop(now)}px`;
});
// Beside a task (its panel): its week as a list.
if (params.get('for')) { document.body.classList.add('side'); }
else try { const v = localStorage.getItem('calView'); if (['week', 'month'].includes(v)) C.view = v; } catch (e) { /* first time */ }
call('cal-at').then((x) => { if (x) goTo(x); else load(); });
// A new size: each week stays a sixth of the view, on the same month.
window.addEventListener('resize', () => { if (C.view !== 'month' || !$('mscroll')) return; const top = mTop(); mSize(); mTo(top); if (monthRows() !== C.mRows) render(); });

// Comment: on an entry, or a day; it goes to Assistant (ownPage in main.js).
// The agent can't see the page: an event says its title, when, its calendar and id; a day its date.
function calPart(el) {
  const x = el.closest('[data-item]'), it = x && findItem(x.dataset.item);
  if (x && it) {
    const when = it.allDay ? it.start.slice(0, 10) : it.start.replace('T', ' ');
    x.dataset.part = x.dataset.item;
    x.dataset.label = `Event “${it.title}”, ${when}, in ${cal(it.cal).name || 'a calendar'}${it.kind === 'agent' ? ' (an agent’s run)' : ''}, id ${it.id}`;
    return x;
  }
  const d = el.closest('.wgrid .col[data-day], .mgrid .c[data-day], .wlist [data-day]');
  if (d) { d.dataset.part = 'day:' + d.dataset.day; d.dataset.label = `The day ${d.dataset.day.slice(0, 10)}`; }
  return d;
}
const CM = typeof pylonPageComments === 'function' ? pylonPageComments({ key: () => 'calendar:', part: calPart }) : null;

// The entry that's open, for an agent that asks (pyl screen).
window.pylonSelected = () => {
  const it = C.sel && !$('pop').hidden ? findItem(C.sel) : null;
  if (!it) return null;
  const when = it.allDay ? it.start.slice(0, 10) + (lastDay(it) !== it.start.slice(0, 10) ? ' to ' + lastDay(it) : '') + ', all day' : it.start.replace('T', ' ') + (it.end && it.kind === 'mine' ? ' to ' + it.end.replace('T', ' ') : '');
  return { what: `the entry “${it.title}” (id ${it.id})`, where: `in ${cal(it.cal).name}`, text: [`When: ${when}`, it.agentName && `An agent's: ${it.agentName}`, it.notes || it.says].filter(Boolean).join('\n') };
};
