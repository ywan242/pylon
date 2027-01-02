// One video (browser://video/?d=<its folder>): it plays, says what's in it when, and takes comments
// on a moment. Agents edit it (video.json); nothing here changes it but putting an earlier version
// back. The drawing: "Video editor" in Designs. How it plays: video-engine.js; the strip: video-strip.js.
/* global VideoPlan, pylonComments, scrollUnder, pageBar, emptyState, whenAt, Frame, toast, esc, call, api, params */
import { Player, Strip, wordsBox } from './video-engine.js';
import { StripRows } from './video-strip.js';
import { View, Wheel } from './video-view.js';

const ITEM = params.get('d') || '', $ = (id) => document.getElementById(id);
const svg = (d, w) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w || 1.4}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  play: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 3.2v9.6a.6.6 0 0 0 .9.5l7.7-4.8a.6.6 0 0 0 0-1L5.4 2.7a.6.6 0 0 0-.9.5z"/></svg>',
  pause: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="2.75" height="10" rx=".75"/><rect x="9.25" y="3" width="2.75" height="10" rx=".75"/></svg>',
  sound: svg('<path d="M2.5 6.25v3.5h2.25L8 12.5v-9L4.75 6.25zM10.5 6a2.8 2.8 0 0 1 0 4M12.4 4.2a5.4 5.4 0 0 1 0 7.6"/>'),
  silent: svg('<path d="M2.5 6.25v3.5h2.25L8 12.5v-9L4.75 6.25zM10.5 6.25l3.5 3.5M14 6.25l-3.5 3.5"/>'),
  full: svg('<path d="M6 2.75H2.75V6M10 2.75h3.25V6M6 13.25H2.75V10M10 13.25h3.25V10"/>'),
  close: svg('<path d="M4 4l8 8M12 4l-8 8"/>', 1.5),
  warn: svg('<path d="M8 2.5l6 10.5H2zM8 6.75v2.75M8 11.4v.1"/>'),
  video: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6.75 6v4L10 8z"/></svg>',
};
const KEYW = 92, END = 20; // where the strip's time begins, and what stays free after the video's end
const S = { v: null, P: null, sig: '', vers: false, shown: 0, exp: null, rows: [], on: -1, turn: 0, gone: false };
let player = null, strip = null, base = '', stamps = {};

/* ---------- What it is now ---------- */
async function load(v) {
  const my = ++S.turn, x = await call('video-get', { item: ITEM, v: v === undefined ? S.shown : v });
  if (my !== S.turn) return;
  if (!x) { S.gone = true; if (player) player.pause(); document.body.innerHTML = emptyState(ICON.video, 'This video isn’t here any more', ''); return; }
  S.v = x; S.shown = x.shown; S.exp = x.exporting;
  // One of its files replaced under the same name: read anew, from the same moment.
  const other = Object.keys(x.stamps).some((f) => stamps[f] && stamps[f] !== x.stamps[f]);
  stamps = x.stamps;
  let on = false;
  if (x.media !== base || other) {
    const t = player ? player.t : 0, quiet = !!player && player.quiet;
    on = !!player && player.playing;
    base = x.media; S.sig = '';
    if (player) player.close();
    if (strip) strip.close();
    const url = (f) => `${base}${encodeURIComponent(f)}&s=${stamps[f] || ''}`;
    player = new Player($('pic'), url, at); player.t = t; player.quiet = quiet; strip = new Strip(url);
  }
  bar(); note();
  const sig = JSON.stringify([x.P, x.said]);
  if (sig !== S.sig) {
    S.sig = sig; S.P = x.P && x.P.length ? x.P : null;
    if (S.P) { player.P = S.P; size(); drawStrip(); player.set(S.P, x.said).then(() => { edge(); if (on) player.play(); }); } else { player.pause(); rows.clear(); }
    $('pict').hidden = $('keys').hidden = !S.P;
    empty();
    side();
    at(player.t, player.playing);
  } else if (S.vers) side();
  if (x.go !== undefined && S.P) player.seek(x.go);
}
// Nothing to play: just begun, or never right yet.
function empty() {
  const was = $('stage').querySelector('.ui-empty');
  if (was) was.remove();
  if (!S.P) $('stage').insertAdjacentHTML('beforeend', S.v.wrong.length ? emptyState(ICON.video, 'It doesn’t play yet', S.v.wrong[0]) : emptyState(ICON.video, 'Nothing in it yet', 'It shows here as soon as an agent puts something in.'));
}
function note() {
  const on = !S.shown && S.v.wrong.length > 0 && !!S.v.P;
  $('note').hidden = !on;
  if (on) { $('note').innerHTML = `${ICON.warn}The last change has a mistake, so this is the version before it.`; $('note').title = S.v.wrong[0]; }
  size();
}

/* ---------- The bar ---------- */
let cbar = { on: false, label: 'Comment', key: 'C' };
const pct = () => Math.round((S.exp || 0) * 100) + '%';
const PIN = pinsOf(() => ({ kind: 'video', item: ITEM }), () => { if (S.v) bar(); });
function menuItems() {
  const has = !!S.P;
  return [{ id: 'versions', label: 'Earlier versions', disabled: !S.v.versions.length }, { sep: true }, { id: 'mp4', label: 'Export as MP4', disabled: !has || S.exp !== null }, { id: 'srt', label: 'Export the captions', detail: 'SRT', disabled: !has }, { sep: true }, ...PIN.items(), ...window.ui.finder({ id: 'reveal', label: 'Show in Finder' })];
}
function bar() {
  const v = S.v, old = S.shown && v.versions.find((x) => x.v === S.shown), len = S.v.P ? VideoPlan.clock(v.P.length, true) + (v.of ? `, from ${VideoPlan.clock(v.of, true)}` : '') : '';
  const meta = [len, old ? old.by : v.by, whenAt(old ? old.at : v.at)].filter(Boolean).join(' · ');
  document.title = v.title;
  const extra = (S.exp !== null ? `<span class="exp" role="status">Exporting <span class="ui-progress"><div style="width:${pct()}"></div></span><span class="n">${pct()}</span></span><button class="ui-button quiet" data-act="stop">Stop</button>` : '') + (S.shown ? '<button class="ui-button primary" data-act="use">Use this version</button>' : '');
  const html = pageBar({ back: true, title: v.title, meta, extra, comment: !S.shown });
  if ($('bar')._h !== html) { $('bar').innerHTML = $('bar')._h = html; $('bar')._c = ''; }
  const c = $('comment'), k = JSON.stringify(cbar);
  if (c && $('bar')._c !== k) { $('bar')._c = k; c.innerHTML = `${c.querySelector('svg').outerHTML}<span>${esc(cbar.label)}</span><span class="ui-kbd">${esc(cbar.key)}</span>`; c.setAttribute('aria-pressed', String(cbar.on)); }
  Frame.set({ title: v.title, meta: S.exp !== null ? `Exporting ${pct()}` : meta, actions: [
    ...(S.exp !== null ? [{ id: 'stop', label: 'Stop' }] : []), ...(S.shown ? [{ id: 'use', label: 'Use this version', primary: true }] : [{ id: 'comment', icon: 'comment', label: cbar.label, key: cbar.key, on: cbar.on }]),
    { id: 'more', icon: 'more', title: 'More', menu: menuItems().filter((x) => !x.disabled).map((x) => (x.sep ? x : { id: x.id, label: x.label })) }] });
}
async function act(id) {
  if (PIN.act(id)) return;
  if (id === 'comment') { if (!S.shown && S.P) C.toggle(); }
  else if (id === 'versions') { if (S.vers) { closeVersions(); return; } S.vers = true; side(); size(); drawStrip(); }
  else if (id === 'close') closeVersions();
  else if (id === 'use') { const v = S.shown; S.vers = false; await call('video-restore', { item: ITEM, v }); await load(0); side(); size(); }
  else if (id === 'stop') call('video-export-stop', { item: ITEM });
  else if (id === 'reveal') call('video-reveal', { item: ITEM });
  else if (id === 'mp4' || id === 'srt') {
    const r = await call('video-export', { item: ITEM, as: id, v: S.shown }); // (what's on the page, also an earlier version)
    if (r && r.saved) toast('Exported', { action: 'Show in Finder', run: () => call('video-reveal', { saved: true }), ms: 8000 });
    else if (r && r.error && !r.stopped) toast(r.error);
  }
}
Frame.on((id) => { if (S.v) act(id); });

/* ---------- The picture ---------- */
function size() {
  if (!S.P) return;
  const st = $('stage'), full = document.fullscreenElement === st, w = st.clientWidth - (full ? 0 : 2 * Math.min(48, Math.round(st.clientWidth * 0.05))), h = st.clientHeight - 36 - (full ? 0 : 32), k = Math.max(0.02, Math.min(w / S.P.size[0], h / S.P.size[1]));
  $('pict').style.width = `${Math.floor(S.P.size[0] * k)}px`; $('pict').style.height = `${Math.floor(S.P.size[1] * k)}px`;
  player.fit();
}
// A light picture gets a line around it, or it has no edge on the page.
function edge() {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  c.width = c.height = 8;
  g.drawImage($('pic'), 0, 0, 8, 8);
  const d = g.getImageData(0, 0, 8, 8).data;
  let sum = 0;
  for (let i = 0; i < 64; i++) if (i % 8 === 0 || i % 8 === 7 || i < 8 || i > 55) sum += d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2];
  const light = sum / 28 / 3 > 190;
  $('pict').classList.toggle('edge', light);
}
function keys(playing) {
  const h = `<button class="ui-button ui-icon-button quiet" data-act="play" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? ICON.pause : ICON.play}</button><span class="tm"><span id="now"></span> <i>/ ${VideoPlan.clock(S.P ? S.P.length : 0, true)}</i></span><button class="ui-button ui-icon-button quiet" data-act="mute" aria-label="${player.quiet ? 'Sound on' : 'Sound off'}">${player.quiet ? ICON.silent : ICON.sound}</button><button class="ui-button ui-icon-button quiet" data-act="full" aria-label="Full screen">${ICON.full}</button>`;
  if ($('keys')._h !== h) $('keys').innerHTML = $('keys')._h = h;
}
// Each time the moment changes, or it starts or stops.
let last = -1;
function at(t, playing) {
  if (!S.P) return;
  keys(playing);
  const s = VideoPlan.clock(t, true);
  if ($('now').textContent !== s) $('now').textContent = s;
  // The playhead stays in view: while it plays (unless the strip is being scrolled just now), and when it's sent somewhere.
  const moved = playing ? !wheel.busy && view.follow(t) : t !== last && view.show(t);
  last = t;
  rows.at(t);
  if (moved) rows.paint();
  if (S.vers) return;
  let on = -1;
  for (let i = 0; i < S.rows.length && S.rows[i].at <= t + 0.02; i++) if (S.rows[i].kind === 'said' || S.rows[i].kind === 'words') on = i;
  if (on === S.on) return;
  const l = $('said').children, was = l[S.on], now = l[on];
  S.on = on;
  if (was) was.classList.remove('on');
  if (!now) return;
  now.classList.add('on');
  const a = $('said'), y = now.offsetTop - a.offsetTop;
  if (y < a.scrollTop + 8 || y + now.offsetHeight > a.scrollTop + a.clientHeight - 24) a.scrollTop = Math.max(0, y - a.clientHeight * 0.3);
}
const toggle = () => { if (!S.P) return; if (player.playing) player.pause(); else { if (C.mode) C.setMode(false); player.play(); } };

/* ---------- Beside it: what's said, or its earlier versions ---------- */
function side() {
  const el = $('said'), was = el.hidden;
  el.classList.toggle('vers', S.vers);
  S.on = -1;
  if (S.vers) {
    const l = S.v.versions;
    el.innerHTML = `<div class="vh"><span>Earlier versions</span><button class="ui-button ui-icon-button quiet" data-act="close" aria-label="Close">${ICON.close}</button></div>` + l.map((x, i) => `<button class="vl${(S.shown || l[0].v) === x.v ? ' on' : ''}" data-v="${x.v}"><span>${esc(x.what || `Version ${x.v}`)}</span><i>${i ? esc(whenAt(x.at)) : 'Now'}</i></button>`).join('');
    el.hidden = false;
  } else {
    S.rows = S.P ? VideoPlan.script(S.P, S.v.said) : [];
    el.innerHTML = S.rows.map((r, i) => (r.kind === 'chapter' ? `<div class="sh" data-i="${i}">${esc(r.text)}</div>` : r.kind === 'cut' ? `<div class="sl cut"><i></i><span>${esc(r.text)}</span></div>` : `<div class="sl" data-i="${i}"><i>${VideoPlan.clock(r.at, true)}</i><span>${esc(r.text)}</span></div>`)).join('');
    el.hidden = !S.rows.length;
  }
  if (was !== el.hidden) size();
}
function closeVersions() { S.vers = false; if (S.shown) load(0).then(() => { side(); size(); }); else { side(); size(); if (S.P) at(player.t, player.playing); } }

/* ---------- The strip ---------- */
const view = new View(), rows = new StripRows($('strip'), view, { left: KEYW, busy: () => !!player && player.playing, idle: () => { document.body.dataset.strip = 'done'; } }); // (idle: for the test)
const wheel = new Wheel(view, () => rows.paint());
const stripWidth = () => $('strip').clientWidth || document.body.clientWidth; // (empty, it's hidden and has no width)
function drawStrip() {
  const wd = stripWidth();
  if (!S.P || !wd) return;
  wide = wd;
  view.set(S.P.length, Math.max(100, wd - KEYW), StripRows.most(S.P), END);
  delete document.body.dataset.strip;
  if (rows.set(S.P, S.v.said, strip)) size();
  at(player.t, player.playing);
}
const stripLeft = () => $('strip').getBoundingClientRect().left + KEYW;
const timeAt = (x) => Math.max(0, Math.min(S.P.length, view.t(x - stripLeft())));
const xAt = (t) => stripLeft() + view.x(t);
// Scrolling over it zooms or goes along; over the names it scrolls the rows, when they don't all fit. → whether it was for the time
function turned(e) {
  const r = $('strip').getBoundingClientRect();
  if (!S.P || e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left + KEYW - 12 || e.clientX > r.right) return false;
  wheel.turn(e, Math.max(0, Math.min(view.room, e.clientX - r.left - KEYW)));
  return true;
}
$('strip').addEventListener('wheel', (e) => { if (turned(e)) e.preventDefault(); }, { passive: false });

/* ---------- Pressed ---------- */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act], #pbBack, #pbMore, #comment, .vl[data-v], .sl[data-i], .sh[data-i], #pict');
  if (!b || !S.v) return;
  if (b.id === 'pbBack') { call('open-list', 'videos'); return; }
  if (b.id === 'pbMore') { window.ui.menu(b, menuItems().map((x) => (x.sep ? 'sep' : Object.assign({}, x, { run: () => act(x.id) })))); return; }
  if (b.id === 'comment') { act('comment'); return; }
  if (b.id === 'pict') { toggle(); return; }
  if (b.dataset.v) { const v = Number(b.dataset.v); load(v === S.v.versions[0].v ? 0 : v).then(side); return; }
  if (b.dataset.i) { player.seek(S.rows[Number(b.dataset.i)].at + 0.01); return; }
  const a = b.dataset.act;
  if (a === 'play') toggle();
  else if (a === 'mute') { player.mute(!player.quiet); keys(player.playing); }
  else if (a === 'full') full();
  else act(a);
});
const full = () => (document.fullscreenElement ? document.exitFullscreen() : $('stage').requestFullscreen().catch(() => {}));
// Along the strip: a press goes there, and moving on goes along.
$('strip').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !S.P || C.mode || e.clientX < $('strip').getBoundingClientRect().left + KEYW - 12) return;
  const was = player.playing, go = (x) => { player.pause(); player.seek(timeAt(x)); };
  $('strip').setPointerCapture(e.pointerId);
  go(e.clientX);
  const move = (m) => go(m.clientX), up = () => { $('strip').removeEventListener('pointermove', move); $('strip').removeEventListener('pointerup', up); $('strip').removeEventListener('pointercancel', up); if (was) player.play(); };
  $('strip').addEventListener('pointermove', move); $('strip').addEventListener('pointerup', up); $('strip').addEventListener('pointercancel', up);
});
document.addEventListener('keydown', (e) => {
  if (!S.P || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, .ui-menu')) return;
  const k = e.key;
  if (k === ' ' && !(e.target.closest('button') && !e.target.closest('.trow2'))) toggle();
  else if (k === 'ArrowLeft' || k === 'ArrowRight') player.seek(player.t + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1));
  else if (k === 'f') full();
  else if (k === 'm') { player.mute(!player.quiet); keys(player.playing); }
  else if (k === 'c' || k === 'C') act('comment');
  else if (k === 'Escape' && document.fullscreenElement) document.exitFullscreen();
  else if (k === 'Escape' && S.vers) closeVersions();
  else return;
  e.preventDefault();
});
document.addEventListener('fullscreenchange', size);
let still = 0;
$('stage').addEventListener('mousemove', () => { $('stage').classList.remove('idle'); clearTimeout(still); still = setTimeout(() => $('stage').classList.add('idle'), 2000); });

/* ---------- Comments: on a moment, and the part of it pointed at ---------- */
const picRect = () => { const r = $('pic').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, k: r.width / S.P.size[0] }; };
const boxOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const moment = (t) => ({ board: String(Math.round(t * 100) / 100), boardTitle: VideoPlan.clock(t) });
const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
// What a clip is, for the agent: its id, its file and the time in it.
const clipIs = (T, k, t) => `clip "${k.id}" of ${T.id}${k.file ? ` (${k.file} at ${VideoPlan.clock(k.from + (Math.max(k.at, Math.min(k.end, t)) - k.at) * (k.speed || 1))})` : ''}`;
function onPicture(t) { for (const T of S.P.tracks.slice().reverse()) if (T.kind === 'picture') { const k = T.clips.find((x) => t >= x.at && t < x.end); if (k) return clipIs(T, k, t); } return 'no clip'; }
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trim() + '…' : s);
function hit(x, y) {
  if (!S.P) return null;
  const p = picRect(), t = Math.min(player.t, S.P.length - 0.01), say = moment(t);
  if (inside(p, x, y)) {
    const g = $('pic').getContext('2d');
    for (const T of S.P.tracks.slice().reverse()) {
      if (T.kind !== 'words') continue;
      for (const k of T.clips) {
        if (t < k.at || t >= k.end) continue;
        const [a, b, w, h] = wordsBox(g, S.P, k), r = { x: p.x + a * p.w, y: p.y + b * p.h, w: w * p.w, h: h * p.h };
        if (inside(r, x, y)) return Object.assign(say, { anchor: { kind: 'el', path: `the words “${cut(k.text.replace(/\s+/g, ' '), 200)}” (${k.id} of ${T.id})`, x: a * S.P.size[0], y: b * S.P.size[1], w: w * S.P.size[0], h: h * S.P.size[1] }, rect: r, label: `Words “${cut(k.text.replace(/\s+/g, ' '), 40)}”` });
      }
    }
    return Object.assign(say, { anchor: { kind: 'el', path: onPicture(t), x: 0, y: 0, w: S.P.size[0], h: S.P.size[1] }, rect: p, label: 'The picture' });
  }
  // In the strip, a comment is on that time there; beside the video, on what's said.
  const el = C.under(x, y);
  if (!el) return null;
  const row = el.closest('.strip .vrow');
  if (row && x >= stripLeft() - 1) {
    const s = timeAt(x), at0 = el.closest('.vtr > [data-t]'), T = S.P.tracks.find((q) => q.id === (at0 || row).dataset.t), k = T && T.clips.find((q) => s >= q.at && s < q.end), of = row.querySelector('u').textContent || 'The video', on = k && row.querySelector(`[data-k="${CSS.escape(k.id)}"]`);
    return Object.assign(moment(s), { anchor: { kind: 'el', path: k ? clipIs(T, k, s) : T ? `track ${T.id}` : 'the video at that time' }, rect: boxOf(on || el.closest('.vtr > span') || row.querySelector('.vtr')), label: of });
  }
  const line = el.closest('.said:not(.vers) > [data-i]');
  if (line) { const r = S.rows[Number(line.dataset.i)]; return Object.assign(moment(r.at), { anchor: { kind: 'el', path: r.kind === 'chapter' ? `the chapter “${r.text}”` : `what’s said: “${cut(r.text, 300)}”` }, rect: boxOf(line), label: `“${cut(r.text, 40)}”` }); }
  return null;
}
// Where a comment shows: on the picture while its moment is up, else at its time in the strip. box: for the one being
// written: with its time scrolled out of sight it waits at that edge, still above the strip.
function rect(it, box) {
  if (!S.P || S.vers) return null;
  const t = Number(it.board) || 0, a = it.anchor || {};
  if (a.w && !player.playing && Math.abs(player.t - t) < 0.06) { const p = picRect(); return { x: p.x + a.x * p.k, y: p.y + a.y * p.k, w: a.w * p.k, h: a.h * p.k }; }
  const r = $('strip').getBoundingClientRect();
  const x = view.x(Math.min(t, S.P.length)), near = Math.max(0, Math.min(view.room, x));
  return r.height && (box || (x > -1 && x < view.room + 1)) ? { x: xAt(Math.min(t, S.P.length)) - x + near + 4, y: r.top + 20, w: 0, h: 0, bare: true, above: r.top } : null; // (its box over the strip, so the clip stays in view)
}
const C = pylonComments({
  mount: () => document.body,
  area: () => { const h = document.querySelector('.pgbar'), top = h ? Math.max(0, h.getBoundingClientRect().bottom) : 0; return { left: 0, top, width: innerWidth, height: innerHeight - top }; },
  hit, rect,
  // The clip it's on: marked in the strip.
  on: (it) => { const m = /^clip "(.+?)" of (\S+)|\((\S+) of (\S+)\)$/.exec((it && it.anchor && it.anchor.path) || ''); rows.select(m ? { id: m[1] || m[3], of: m[2] || m[4] } : null); },
  wheel: (e) => turned(e) || scrollUnder(C.under(e.clientX, e.clientY), e.deltaX, e.deltaY),
  drag: (x0, y0, x1, y1) => {
    if (!S.P) return null;
    const p = picRect();
    if (!inside(p, x0, y0)) return null;
    const X = Math.max(p.x, Math.min(p.x + p.w, x1)), Y = Math.max(p.y, Math.min(p.y + p.h, y1)), r = { x: Math.min(x0, X), y: Math.min(y0, Y), w: Math.abs(X - x0), h: Math.abs(Y - y0) };
    return Object.assign(moment(player.t), { anchor: { kind: 'area', x: (r.x - p.x) / p.k, y: (r.y - p.y) / p.k, w: r.w / p.k, h: r.h / p.k }, rect: r, label: 'An area' });
  },
  call: (op, args) => api.invoke('comments', Object.assign({ op }, args)),
  say: (e) => toast(String((e && e.message) || e)),
  bar: (b) => { if (JSON.stringify(b) === JSON.stringify(cbar)) return; if (b.on && !cbar.on && player) player.pause(); cbar = b; if (S.v) bar(); },
});
api.on('comments', (m) => { if (!m || m.key !== 'video:' + ITEM) return; if ('point' in m) C.point(m.point); else C.get(); });

/* ---------- As it changes ---------- */
let soon = 0;
api.on('videos', (ev) => {
  if (!ev || ev.item !== ITEM || S.gone || !S.v || (ev.ws && ev.ws !== S.v.ws)) return;
  if (ev.what === 'export') { S.exp = ev.p; bar(); return; }
  if (ev.what === 'go') { if (S.P) player.seek(Number(ev.at) || 0); return; }
  clearTimeout(soon); soon = setTimeout(() => load(), 150);
});
let wide = 0;
new ResizeObserver(() => { size(); if (stripWidth() !== wide) drawStrip(); }).observe($('stage'));
every(30000, () => { if (S.v) bar(); }); // "2 min ago"
addEventListener('pagehide', () => { if (player) player.close(); });
window.videoPage = { S, view, rows, get player() { return player; } }; // (for the test)
load();
