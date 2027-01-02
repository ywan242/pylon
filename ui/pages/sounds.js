'use strict';
// Sounds in a conversation, on the Mac and on the phone (phone/app.js): a row each, with play, its name, its shape
// and its time. One plays at a time; none starts by itself. What plays is kept here, not in the page: rows drawn
// anew are put right with paint().
{
const { esc: X } = typeof module !== 'undefined' ? require('./md.js') : { esc: (s) => esc(s) };
const IS_SOUND = /\.(mp3|wav|m4a|aac|ogg|flac)$/i;
const FLAT = Array(60).fill(0), STEP = 5;
const PLAY = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.2 3.3v9.4a.6.6 0 0 0 .92.5l7.3-4.7a.6.6 0 0 0 0-1l-7.3-4.7a.6.6 0 0 0-.92.5z"/></svg>';
const PAUSE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3.2" width="2.8" height="9.6" rx=".9"/><rect x="9.2" y="3.2" width="2.8" height="9.6" rx=".9"/></svg>';
const FILE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/></svg>';
const NO = 'This file can’t be played.';
const at = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
const long = (s) => (s ? at(Math.max(1, Math.round(s))) : '');

const stem = (f) => String(f).split('/').pop().replace(/\.[^.]+$/, '');
// Two of one name in a box (ok.wav, ok.mp3): their endings tell them apart.
const twins = (files, f) => files.filter((x) => stem(x) === stem(f)).length > 1;
// One row. key: which sound; x: { seconds, bars } once known; o: { attrs: the row's, open: the file button's attributes, full: with its ending }
function soundRow(key, file, x, o) {
  const name = o.full ? String(file).split('/').pop() : stem(file), bars = x && x.bars && x.bars.length ? x.bars : FLAT;
  return `<div class="aud" data-aud="${X(key)}" data-s="${(x && x.seconds) || 0}"${x && !x.seconds ? ' data-odd="1"' : ''} data-n="${X(name)}" ${o.attrs || ''}><button class="pl" aria-label="Play ${X(name)}">${PLAY}</button><span class="nm" title="${X(String(file).split('/').pop())}">${X(name)}</span>`
    + `<span class="wv" role="slider" tabindex="0" aria-label="Place in ${X(name)}" aria-valuemin="0" aria-valuemax="${Math.round((x && x.seconds) || 0)}" aria-valuenow="0">${bars.map((v) => `<i data-v="${Math.max(9, Math.round(v * 90))}"></i>`).join('')}</span>`
    + `<span class="tm">${long(x && x.seconds)}</span><span class="why">${NO}</span><button class="fi" ${o.open || ''} aria-label="Open the file" title="Open the file">${FILE}</button></div>`;
}
const soundBox = (rows) => (rows.length ? `<div class="auds">${rows.join('')}</div>` : '');

// o: { load(key) → an address to play from, failed(error): it couldn't be fetched, look: one without a shape is tried
// before anyone plays it, so a broken one says so at once (not on the phone: it would fetch it whole) }
function soundPlayer(o) {
  const a = new Audio(), bad = new Set(), looked = new Set();
  let key = '', state = '', want = 0, turn = 0, raf = 0, mine = false; // state: '' (none), wait, play, hold
  a.preload = 'auto';
  const length = (row) => (Number.isFinite(a.duration) && a.duration) || Number(row.dataset.s) || 0;
  const place = () => (state === 'wait' || !mine ? want : a.currentTime);
  async function look(k) {
    looked.add(k);
    const src = await Promise.resolve(o.load(k)).catch(() => '');
    if (!src) return;
    const t = new Audio();
    t.preload = 'metadata';
    t.onloadedmetadata = () => { t.onerror = null; t.removeAttribute('src'); t.load(); };
    t.onerror = () => { bad.add(k); paint(); };
    t.src = src;
  }
  function dress(row) {
    if (o.look && row.dataset.odd && !looked.has(row.dataset.aud)) look(row.dataset.aud);
    // Its shape's heights are set here: the phone's page takes no styles written into its HTML.
    if (!row.dataset.up) { row.dataset.up = '1'; for (const i of row.querySelectorAll('.wv i')) i.style.height = `${i.dataset.v}%`; }
    const on = row.dataset.aud === key && !!state, no = bad.has(row.dataset.aud), was = row.dataset.st || '', now = no ? 'no' : on ? state : '';
    if (!now && !was) return;
    row.dataset.st = now;
    if (now !== was) {
      const b = row.querySelector('.pl');
      row.classList.toggle('going', now === 'play'); row.classList.toggle('no', no);
      b.disabled = no; b.innerHTML = now === 'play' ? PAUSE : now === 'wait' ? '<span class="sp"></span>' : PLAY;
      b.setAttribute('aria-label', `${now === 'play' || now === 'wait' ? 'Pause' : 'Play'} ${row.dataset.n}`);
    }
    const wv = row.querySelector('.wv'), all = on && !no ? length(row) : 0, t = all ? Math.min(place(), all) : 0;
    const n = all ? Math.round(t / all * wv.children.length) : 0, time = on && !no ? `${at(t)} / ${long(all) || '0:00'}` : long(Number(row.dataset.s));
    if (wv.dataset.h !== String(n)) { wv.dataset.h = n; for (let i = 0; i < wv.children.length; i++) wv.children[i].className = i < n ? 'hb' : ''; }
    const tm = row.querySelector('.tm');
    if (tm.textContent !== time) { tm.textContent = time; wv.setAttribute('aria-valuenow', Math.floor(t)); wv.setAttribute('aria-valuetext', time); }
  }
  function paint() { for (const row of document.querySelectorAll('.aud')) dress(row); }
  function tick() { cancelAnimationFrame(raf); if (state !== 'play') return; paint(); raf = requestAnimationFrame(tick); }
  function rest() { turn++; a.pause(); key = ''; state = ''; want = 0; mine = false; paint(); }
  function hold() { turn++; want = place(); a.pause(); state = 'hold'; paint(); }
  const QUIET = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
  let free = false;
  // From a place in it (seconds): another one goes back to rest first.
  async function play(k, from) {
    if (bad.has(k)) return;
    const n = ++turn, live = () => turn === n;
    const again = key === k && mine;
    if (again) { if (from !== undefined) a.currentTime = from; } else {
      a.pause(); mine = false; key = k; want = from || 0; state = 'wait'; paint();
      // A phone lets a page make sound only from a tap; the sound itself comes after: this opens the way for it.
      if (!free && o.tap) { a.src = QUIET; a.play().then(() => { free = true; }, () => {}); }
      let src;
      try { src = await o.load(k); } catch (e) { if (live()) { rest(); if (o.failed) o.failed(e); } return; }
      if (!live()) return;
      if (!src) { bad.add(k); rest(); return; }
      a.src = src; mine = true;
      if (want) a.currentTime = want;
    }
    try { await a.play(); if (live()) { state = 'play'; tick(); } } catch (e) {
      if (!live()) return;
      if (a.error || e.name === 'NotSupportedError') { bad.add(k); rest(); } else { mine = true; state = 'hold'; paint(); }
    }
  }
  a.addEventListener('ended', () => { if (mine) rest(); });
  a.addEventListener('error', () => { if (mine && key) { bad.add(key); rest(); } });
  // Paused from outside (headphones out, the phone's own controls), or started again there.
  a.addEventListener('pause', () => { if (mine && state === 'play' && !a.ended) { state = 'hold'; paint(); } });
  a.addEventListener('play', () => { if (mine && state === 'hold') { state = 'play'; tick(); } });
  const flip = (k) => { if (key === k && (state === 'play' || state === 'wait')) { if (mine) hold(); else rest(); } else play(k); };
  // To a place in it: one at rest plays from there, a paused one stays paused.
  function go(row, t) {
    const k = row.dataset.aud, all = key === k && state ? length(row) : Number(row.dataset.s), to = Math.max(0, Math.min(t, all ? all - 0.05 : t));
    if (key === k && mine) { a.currentTime = to; want = to; paint(); } else if (key === k && state === 'wait') { want = to; paint(); } else play(k, to);
  }
  // Taps and keys on a row. true: it was for a sound.
  function click(e) {
    const row = e.target.closest('.aud');
    if (!row || e.target.closest('.fi')) return false;
    if (e.target.closest('.pl')) { flip(row.dataset.aud); return true; }
    const wv = e.target.closest('.wv');
    if (!wv || bad.has(row.dataset.aud)) return false;
    const r = wv.getBoundingClientRect(), all = (key === row.dataset.aud && state && length(row)) || Number(row.dataset.s);
    go(row, Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * all);
    return true;
  }
  function keys(e) {
    const row = e.target.closest && e.target.closest('.aud');
    if (!row || e.metaKey || e.ctrlKey || e.altKey || bad.has(row.dataset.aud)) return false;
    if (e.key === ' ' && !e.target.closest('.fi')) { e.preventDefault(); if (!e.repeat) flip(row.dataset.aud); return true; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return false;
    e.preventDefault();
    if (key === row.dataset.aud && state) go(row, place() + (e.key === 'ArrowRight' ? STEP : -STEP));
    return true;
  }
  return { paint, click, keys, stop: () => { if (key) rest(); }, get key() { return key; }, get state() { return state; }, get time() { return place(); } };
}
if (typeof module !== 'undefined') module.exports = { IS_SOUND, twins, soundRow, soundBox, soundPlayer };
else Object.assign(window, { IS_SOUND, twins, soundRow, soundBox, soundPlayer });
}
