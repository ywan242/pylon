// One video (browser://video/?d=<its folder>): it plays, says what's in it when, and takes comments
// on a moment. Agents edit it (video.json); nothing here changes it but putting an earlier version
// back. The drawing: "Video editor" in Designs. How it plays: video-engine.js.
/* global VideoPlan, pylonComments, pageBar, emptyState, whenAt, Frame, toast, esc, call, api, params */
import { Player, Strip, wordsBox } from './video-engine.js';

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
const KEYW = 92, KEYS = 112; // where the strip's time begins, and what its sides take together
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
    if (S.P) { player.P = S.P; size(); drawStrip(); player.set(S.P, x.said).then(() => { edge(); if (on) player.play(); }); } else { player.pause(); $('strip').innerHTML = $('strip')._h = ''; }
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
function menuItems() {
  const has = !!S.P;
  return [{ id: 'versions', label: 'Earlier versions', disabled: !S.v.versions.length }, { sep: true }, { id: 'mp4', label: 'Export as MP4', disabled: !has || S.exp !== null }, { id: 'srt', label: 'Export the captions', detail: 'SRT', disabled: !has }, { sep: true }, { id: 'reveal', label: 'Show in Finder' }];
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
  for (const r of document.querySelectorAll('.vpic')) r.classList.toggle('light', light);
}
function keys(playing) {
  const h = `<button class="ui-button ui-icon-button quiet" data-act="play" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? ICON.pause : ICON.play}</button><span class="tm"><span id="now"></span> <i>/ ${VideoPlan.clock(S.P ? S.P.length : 0, true)}</i></span><button class="ui-button ui-icon-button quiet" data-act="mute" aria-label="${player.quiet ? 'Sound on' : 'Sound off'}">${player.quiet ? ICON.silent : ICON.sound}</button><button class="ui-button ui-icon-button quiet" data-act="full" aria-label="Full screen">${ICON.full}</button>`;
  if ($('keys')._h !== h) $('keys').innerHTML = $('keys')._h = h;
}
// Each time the moment changes, or it starts or stops.
let head = null;
function at(t, playing) {
  if (!S.P) return;
  keys(playing);
  const s = VideoPlan.clock(t, true);
  if ($('now').textContent !== s) $('now').textContent = s;
  if (head) head.style.left = `calc(${KEYW}px + (100% - ${KEYS}px) * ${Math.min(1, t / S.P.length)})`;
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
const KIND = { picture: 'Picture', sound: 'Sound', words: 'Titles', zoom: 'Zooms' };
// A track's name: as given, else what its id says ("picture-2" → Picture 2).
function nameOf(T) {
  if (T.name) return T.name;
  if (new RegExp(`^${T.kind}\\d+$`).test(T.id) || T.kind === 'zoom') return KIND[T.kind];
  const s = T.id.replace(/[-_]+/g, ' ').replace(/([a-z])(\d)/g, '$1 $2').trim();
  return s[0].toUpperCase() + s.slice(1);
}
const labelOf = (k) => (/-\d+$/.test(k.id) ? `${k.by}×` : k.id[0].toUpperCase() + k.id.slice(1).replace(/[-_]+/g, ' '));
const spans = (l, D) => l.map((x) => `<span${x.id ? ` data-k="${esc(x.id)}"` : ''}${x.of ? ` data-t="${esc(x.of)}"` : ''} style="left:${(x.at / D * 100).toFixed(3)}%;width:calc(${((x.end - x.at) / D * 100).toFixed(3)}% - 2px)">${x.text === undefined ? '' : esc(x.text)}</span>`).join('');
let drawing = 0;
const stripWidth = () => $('strip').clientWidth || document.body.clientWidth; // (empty, it's hidden and has no width)
async function drawStrip() {
  const P = S.P, my = ++drawing, el = $('strip'), live = () => my === drawing;
  const wd = stripWidth();
  if (!P || !wd) return;
  wide = wd;
  const D = P.length, room = Math.max(100, wd - KEYS), most = Math.max(2, Math.min(7, Math.floor(room / 80)));
  const step = [1, 2, 3, 5, 10, 15, 20, 30, 60, 120, 180, 300, 600, 900, 1800, 3600].find((s) => D / s <= most) || 7200;
  let marks = '';
  for (let t = 0; t < D - step * 0.15; t += step) marks += `<em style="left:${(t / D * 100).toFixed(3)}%">${VideoPlan.clock(t, true)}</em>`;
  const row = (name, cls, html, id) => `<div class="vrow${cls === 'rul' ? ' vrul' : ''}"${id ? ` data-t="${esc(id)}"` : ''}><u>${esc(name)}</u><div class="vtr v${cls}">${html}</div></div>`;
  const of = (kind) => P.tracks.filter((T) => T.kind === kind && T.clips.length), pics = of('picture'), cards = of('words').filter((T) => T.clips.some((k) => k.style !== 'caption'));
  // A recording that talks has a row for its sound; a clip that only has some noise in it doesn't.
  const talks = pics.filter((T) => T.clips.some((k) => k.level > 0 && (S.v.said[k.file] || []).length)), sounds = talks.map((T) => ({ T, name: 'Voice' })).concat(of('sound').map((T) => ({ T, name: nameOf(T) })));
  // Words on several tracks share a row where they're never on at once.
  const titles = [];
  for (const T of cards) {
    if (P.chapters.length && !T.clips.some((k) => k.style !== 'chapter' && k.style !== 'caption')) continue;
    const l = T.clips.filter((k) => k.style !== 'caption').map((k) => ({ id: k.id, of: T.id, at: k.at, end: k.end, text: k.text.replace(/\n/g, ' ') })), r = titles.find((x) => !x.l.some((a) => l.some((b) => a.at < b.end - 0.01 && b.at < a.end - 0.01)));
    if (r) { r.l = r.l.concat(l); r.name = KIND.words; } else titles.push({ name: nameOf(T), l });
  }
  const html = row('', 'rul', marks) + pics.slice().reverse().map((T) => row(nameOf(T), 'pic', spans(T.clips, D), T.id)).join('') + of('zoom').map((T) => row(nameOf(T), 'wd', spans(T.clips.map((k) => ({ id: k.id, at: k.at, end: k.end, text: labelOf(k) })), D), T.id)).join('')
    + (P.chapters.length ? row('Chapters', 'wd', spans(P.chapters.map((c, i) => ({ at: c.at, end: (P.chapters[i + 1] || { at: D }).at, text: c.title })), D)) : '')
    + titles.map((r) => row(r.name, 'wd', spans(r.l, D))).join('')
    + sounds.map((x, i) => `<div class="vrow" data-t="${esc(x.T.id)}" data-snd="${i}"><u>${esc(x.name)}</u><div class="vtr vsnd"><svg aria-hidden="true"></svg></div></div>`).join('') + '<div class="vhd" id="head"></div>';
  if (el._h !== html) {
    // (The pictures there stay till the new ones are drawn.)
    const was = el.offsetHeight, had = new Map([...el.querySelectorAll('.vpic > [data-k] > canvas')].map((c) => [c.parentNode.dataset.k, c]));
    el.innerHTML = el._h = html;
    for (const x of el.querySelectorAll('.vpic > [data-k]')) if (had.has(x.dataset.k)) x.appendChild(had.get(x.dataset.k));
    if (el.offsetHeight !== was) size();
  }
  head = $('head');
  at(player.t, player.playing);
  if ($('pict').classList.contains('edge')) for (const r of el.querySelectorAll('.vpic')) r.classList.add('light');
  const rest = () => new Promise((r) => { setTimeout(r, player.playing ? 60 : 0); }); // (playing comes first)
  // The pictures: what each clip shows as it goes on, one beside the other.
  const dpr = devicePixelRatio, w = Math.max(12, Math.round(44 * P.size[0] / P.size[1])), all = pics.flatMap((T) => T.clips.map((k) => ({ T, k }))), each = Math.max(1, Math.ceil(room * pics.length / w / 60));
  const pictures = (async () => {
    for (const { T, k } of all) {
      const at0 = el.querySelector(`.vpic > [data-k="${CSS.escape(k.id)}"]`);
      if (!at0) continue;
      const W = Math.max(1, Math.ceil((k.end - k.at) / D * room)), n = Math.ceil(W / w), c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = Math.round(W * dpr); c.height = Math.round(44 * dpr); c.style.width = W + 'px';
      const had = at0.firstChild;
      if (!had) at0.appendChild(c);
      for (let i = 0; i < n; i += each) {
        const x = Math.min(W, (i + each / 2) * w), t = Math.min(k.end - 0.02, k.at + x / W * (k.end - k.at));
        let p = null;
        try { p = await strip.picture(P, T, k, t, Math.round(w * dpr), Math.round(44 * dpr)); } catch (e) { console.error('A picture for the strip:', k.file, e.message); }
        if (!live()) return;
        if (p) for (let j = i; j < Math.min(n, i + each); j++) g.drawImage(p, Math.round(j * w * dpr), 0);
        await rest();
      }
      if (had) at0.replaceChildren(c);
    }
  })();
  // The sound: a bar every 4 pixels.
  const N = 480, bars = (path, l) => {
    const n = Math.max(1, Math.floor(room / 4));
    let d = '';
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let j = Math.floor(i * N / n); j < Math.max(Math.floor(i * N / n) + 1, Math.floor((i + 1) * N / n)); j++) v = Math.max(v, l[j] || 0);
      const h = Math.max(1.5, Math.pow(v, 0.7) * 20);
      d += `M${i * 4} ${(11 - h / 2).toFixed(1)}h2v${h.toFixed(1)}h-2z`;
    }
    path.innerHTML = `<path d="${d}"/>`;
  };
  const heard = (async () => {
    for (const [i, x] of sounds.entries()) {
      const to = el.querySelector(`[data-snd="${i}"] svg`), key = JSON.stringify([x.T, D]);
      if (!to) continue;
      let l = S.bars && S.bars.get(key);
      if (!l) {
        if (!to.firstChild) bars(to, []);
        try { l = await strip.bars(P, x.T, S.v.said, N, (some) => { if (live()) bars(to, some); }, live); } catch (e) { console.error('Its sound for the strip:', e.message); }
        if (!live()) return;
        if (l) (S.bars = S.bars || new Map()).set(key, l);
      }
      if (l) bars(to, l);
    }
  })();
  await Promise.all([pictures, heard]);
  if (live()) document.body.dataset.strip = 'done'; // (for the test)
}
const timeAt = (x) => { const r = $('strip').getBoundingClientRect(); return Math.max(0, Math.min(S.P.length, (x - r.left - KEYW) / (r.width - KEYS) * S.P.length)); };
const xAt = (t) => { const r = $('strip').getBoundingClientRect(); return r.left + KEYW + (r.width - KEYS) * t / S.P.length; };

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
  if (row && x >= xAt(0) - 1) {
    const s = timeAt(x), at0 = el.closest('.vtr > [data-t]'), T = S.P.tracks.find((q) => q.id === (at0 || row).dataset.t), k = T && T.clips.find((q) => s >= q.at && s < q.end), of = row.querySelector('u').textContent || 'The video', on = k && row.querySelector(`[data-k="${CSS.escape(k.id)}"]`);
    return Object.assign(moment(s), { anchor: { kind: 'el', path: k ? clipIs(T, k, s) : T ? `track ${T.id}` : 'the video at that time' }, rect: boxOf(on || el.closest('.vtr > span') || row.querySelector('.vtr')), label: of });
  }
  const line = el.closest('.said:not(.vers) > [data-i]');
  if (line) { const r = S.rows[Number(line.dataset.i)]; return Object.assign(moment(r.at), { anchor: { kind: 'el', path: r.kind === 'chapter' ? `the chapter “${r.text}”` : `what’s said: “${cut(r.text, 300)}”` }, rect: boxOf(line), label: `“${cut(r.text, 40)}”` }); }
  return null;
}
// Where a comment shows: on the picture while its moment is up, else at its time in the strip.
function rect(it) {
  if (!S.P || S.vers) return null;
  const t = Number(it.board) || 0, a = it.anchor || {};
  if (a.w && !player.playing && Math.abs(player.t - t) < 0.06) { const p = picRect(); return { x: p.x + a.x * p.k, y: p.y + a.y * p.k, w: a.w * p.k, h: a.h * p.k }; }
  const r = $('strip').getBoundingClientRect();
  return r.height ? { x: xAt(Math.min(t, S.P.length)) + 4, y: r.top + 20, w: 0, h: 0, bare: true } : null;
}
const C = pylonComments({
  mount: () => document.body,
  area: () => { const h = document.querySelector('.pgbar'), top = h ? Math.max(0, h.getBoundingClientRect().bottom) : 0; return { left: 0, top, width: innerWidth, height: innerHeight - top }; },
  hit, rect,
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
  if (ev.what === 'hearing') return;
  if (ev.what === 'go') { if (S.P) player.seek(Number(ev.at) || 0); return; }
  clearTimeout(soon); soon = setTimeout(() => load(), 150);
});
let sized = 0, wide = 0;
new ResizeObserver(() => { size(); if (stripWidth() === wide) return; clearTimeout(sized); sized = setTimeout(drawStrip, 200); }).observe($('stage'));
setInterval(() => { if (S.v && !document.hidden) bar(); }, 30000); // "2 min ago"
addEventListener('pagehide', () => { if (player) player.close(); });
window.videoPage = { S, get player() { return player; } }; // (for the test)
load();
