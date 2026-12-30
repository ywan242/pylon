// The strip under a video: what's on when, a row for each thing. Only how it looks: which part of the time it
// shows is video-view.js's, its colors and sizes are video.css's. It's drawn anew for each change of the
// view, only what's in sight; a picture or sound not there yet is asked for, and till it's there the nearest one shows.
/* global VideoPlan, esc */
const KIND = { picture: 'Picture', sound: 'Sound', words: 'Titles', zoom: 'Zooms' };
const TALL = 52, LOW = 24; // a row with recordings, and any other; as in video.css
const PIC = 110; // a recording's pictures are this wide, up to twice
const SLIM = 8; // clips narrower than this share one
const GAP = 2; // between two clips
const PARTS = 480; // a track's sound over the whole video

/* ---------- Its rows ---------- */
// A track's name: as given, else what its id says ("picture-2" → Picture 2).
function nameOf(T) {
  if (T.name) return T.name;
  if (new RegExp(`^${T.kind}\\d+$`).test(T.id) || T.kind === 'zoom') return KIND[T.kind];
  const s = T.id.replace(/[-_]+/g, ' ').replace(/([a-z])(\d)/g, '$1 $2').trim();
  return s[0].toUpperCase() + s.slice(1);
}
const labelOf = (k) => (/-\d+$/.test(k.id) ? `${k.by}×` : k.id[0].toUpperCase() + k.id.slice(1).replace(/[-_]+/g, ' '));
// → [{ kind: time | pictures | words | sound, name, id (its track), T, parts: [{ id, of, at, end, text, k }] }]
export function rowsOf(P, said) {
  const of = (kind) => P.tracks.filter((T) => T.kind === kind && T.clips.length), pics = of('picture'), cards = of('words').filter((T) => T.clips.some((k) => k.style !== 'caption'));
  // A recording that talks has a row for its sound; a clip that only has some noise in it doesn't.
  const talks = pics.filter((T) => T.clips.some((k) => k.level > 0 && (said[k.file] || []).length)), sounds = talks.map((T) => ({ T, name: 'Voice' })).concat(of('sound').map((T) => ({ T, name: nameOf(T) })));
  // Words on several tracks share a row where they're never on at once.
  const titles = [];
  for (const T of cards) {
    if (P.chapters.length && !T.clips.some((k) => k.style !== 'chapter' && k.style !== 'caption')) continue;
    const l = T.clips.filter((k) => k.style !== 'caption').map((k) => ({ id: k.id, of: T.id, at: k.at, end: k.end, text: k.text.replace(/\n/g, ' ') })), r = titles.find((x) => !x.parts.some((a) => l.some((b) => a.at < b.end - 0.01 && b.at < a.end - 0.01)));
    if (r) { r.parts = r.parts.concat(l); r.name = KIND.words; } else titles.push({ kind: 'words', name: nameOf(T), parts: l });
  }
  const all = [{ kind: 'time', name: '', parts: [] },
    ...pics.slice().reverse().map((T) => ({ kind: 'pictures', name: nameOf(T), id: T.id, T, tall: T.clips.some((k) => !k.still), parts: T.clips.map((k) => ({ id: k.id, at: k.at, end: k.end, k })) })),
    ...of('zoom').map((T) => ({ kind: 'words', name: nameOf(T), id: T.id, parts: T.clips.map((k) => ({ id: k.id, at: k.at, end: k.end, text: labelOf(k) })) })),
    ...(P.chapters.length ? [{ kind: 'words', name: 'Chapters', parts: P.chapters.map((c, i) => ({ at: c.at, end: (P.chapters[i + 1] || { at: P.length }).at, text: c.title })) }] : []),
    ...titles,
    ...sounds.map((x) => ({ kind: 'sound', name: x.name, id: x.T.id, T: x.T, parts: x.T.clips.filter((k) => k.level > 0).map((k) => ({ id: k.id, at: k.at, end: k.end, k })) }))];
  for (const r of all) r.parts = r.parts.filter((p) => p.at < P.length).map((p) => (p.end > P.length ? { ...p, end: P.length } : p)); // (what's after the video's end isn't in it)
  return all;
}

/* ---------- Its times ---------- */
const BIG = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200], SMALL = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800];
// k: pixels a second. → how far apart the times are, and the small ticks (a frame, far in)
export function stepsFor(k, fps) {
  const big = BIG.find((s) => s * k >= 72) || 7200;
  return { big, small: [1 / fps, ...SMALL].find((s) => s * k >= 9 && Math.abs(big / s - Math.round(big / s)) < 1e-6) || big };
}
export function timeOf(t, step) {
  if (step >= 1 || Math.abs(t - Math.round(t)) < 1e-6) return VideoPlan.clock(t + 1e-6, true);
  return VideoPlan.clock(t);
}

/* ---------- Drawn ---------- */
const CLASS = { time: 'rul', pictures: 'pic', words: 'wd', sound: 'snd' };
export class StripRows {
  // el: where. view: video-view.js. o: { left (where time begins), busy() (it plays: that comes first), idle() (all there) }
  constructor(el, view, o) {
    this.el = el; this.view = view; this.o = o; this.rows = []; this.raf = 0; this.need = []; this.want = new Set(); this.unheard = []; this.sums = new Map(); this.turn = 0;
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.soon());
    // More rows than there's room for: they scroll, and the playhead goes on to the edge.
    this.sized = new ResizeObserver(() => { const l = el.querySelector('.vrows'); if (l) el.classList.toggle('more', l.scrollHeight > l.clientHeight + 1); });
    this.sized.observe(el);
  }
  // All the way in: each frame has a picture of its own.
  static most(P) { return P.fps * PIC; }
  // → whether its height changed
  set(P, said, strip) {
    this.P = P; this.said = said; this.strip = strip; this.turn++;
    this.rows = rowsOf(P, said);
    const one = (r) => `<div class="vrow${r.kind === 'time' ? ' vrul' : r.tall ? ' vtall' : ''}"${r.id ? ` data-t="${esc(r.id)}"` : ''}><u>${esc(r.name)}</u><div class="vtr v${CLASS[r.kind]}">${r.kind === 'pictures' || r.kind === 'sound' ? '<canvas aria-hidden="true"></canvas>' : ''}</div></div>`;
    const html = `${one(this.rows[0])}<div class="vrows">${this.rows.slice(1).map(one).join('')}</div><div class="vhd" id="head"></div>`;
    const was = this.el.offsetHeight;
    if (html !== this.html || !this.el.firstChild) this.el.innerHTML = this.html = html;
    const els = [...this.el.querySelectorAll('.vtr')];
    this.rows.forEach((r, i) => { r.el = els[i]; r.c = els[i].querySelector('canvas'); r.on = new Map(); for (const x of [...els[i].children]) if (x !== r.c) x.remove(); });
    this.head = this.el.querySelector('.vhd');
    this.sized.disconnect(); this.sized.observe(this.el); // (looks again)
    this.paint();
    this.sound();
    return this.el.offsetHeight !== was;
  }
  clear() { this.turn++; this.rows = []; this.head = null; this.html = ''; this.el.innerHTML = ''; this.need = []; this.want.clear(); this.unheard = []; }
  soon() { if (!this.raf) this.raf = requestAnimationFrame(() => this.paint()); }
  at(t) {
    if (!this.head) return;
    const x = this.view.x(t);
    this.head.hidden = x < -1 || x > this.view.room + 1;
    this.head.style.left = `${this.o.left + Math.min(x, this.view.room)}px`;
    this.t = t;
  }
  paint() {
    cancelAnimationFrame(this.raf); this.raf = 0;
    if (!this.rows.length) return;
    this.need = []; this.want.clear(); this.unheard = []; this.strip.since = performance.now();
    const css = getComputedStyle(this.el);
    this.ink = { ground: css.getPropertyValue('--bg-soft'), edge: css.getPropertyValue('--v-edge'), wave: css.getPropertyValue('--v-wave') };
    for (const r of this.rows) {
      if (r.kind === 'time') { this.times(r); continue; }
      this.parts(r);
      if (r.kind === 'pictures') this.pictures(r); else if (r.kind === 'sound') this.waves(r);
    }
    if (this.t !== undefined) this.at(this.t);
    this.fetch(); this.hear();
  }
  // The clip a comment is on ({ id, of: its track }, or null): a ring around it, and its stretch under the times.
  select(s) { if (JSON.stringify(s) === JSON.stringify(this.sel || null)) return; this.sel = s; this.soon(); }
  isSel(r, p) { return !!this.sel && p.id === this.sel.id && (p.of || r.id) === this.sel.of; }
  // The elements of a row now in sight, by their key; those that stay are only moved.
  keep(r, list) {
    const on = new Set(list.map((x) => x.key));
    for (const [key, x] of r.on) if (!on.has(key)) { x.remove(); r.on.delete(key); }
    for (const x of list) {
      let e = r.on.get(x.key);
      if (!e) { e = x.make(); r.on.set(x.key, e); r.el.appendChild(e); }
      e.style.left = `${x.x.toFixed(2)}px`;
      if (x.w !== undefined) e.style.width = `${x.w.toFixed(2)}px`;
      e.classList.toggle('past', !!x.past); e.classList.toggle('sel', !!x.sel);
    }
  }
  times(r) {
    const V = this.view, end = Math.min(this.P.length, V.t(V.room)), { big, small } = stepsFor(V.k, this.P.fps), per = Math.round(big / small), l = [], tick = (cls) => () => { const e = document.createElement(cls === 's' ? 's' : 'i'); if (cls === 'b') e.className = 'b'; return e; };
    for (let i = Math.max(0, Math.ceil((V.from - 0.001) / small)); i * small <= end + 1e-6; i++) {
      const t = i * small, b = i % per === 0, x = V.x(t);
      l.push({ key: `${b ? 'b' : 'i'}${t.toFixed(3)}`, x, make: tick(b ? 'b' : 'i') });
      if (b && x < V.room - 8) { const s = timeOf(t, big); l.push({ key: `t${t.toFixed(3)}`, x, make: () => { const e = document.createElement('em'); e.textContent = s; return e; } }); }
    }
    for (const q of this.sel ? this.rows : []) for (const p of q.parts) {
      if (q.kind === 'time' || !this.isSel(q, p)) continue;
      const a = Math.max(0, V.x(p.at)), b = Math.min(V.room, V.x(p.end) - GAP);
      if (b > a) l.push({ key: 's', x: a, w: b - a, make: tick('s') });
    }
    this.keep(r, l);
  }
  // Clips and words: as far as they're in sight, so words begin where you can read them.
  parts(r) {
    const V = this.view, l = [];
    r.parts.forEach((p, i) => {
      const a = V.x(p.at), b = V.x(p.end) - GAP;
      if (b < -8 || a > V.room + 8) return;
      const x = Math.max(-8, a);
      l.push({ key: i, x, past: a < x, sel: this.isSel(r, p), w: Math.max(3, Math.min(V.room + 8, b) - x), make: () => {
        const e = document.createElement('span'), k = p.k;
        e.className = r.kind === 'sound' ? 'vs' : k && (r.tall || !k.still) ? 'vf' : 'vt';
        // A still says what it is with one small picture at its start; so does a plain color. (Among recordings it fills its clip, as they do.)
        if (r.kind === 'pictures' && k.still && !r.tall) {
          const i = document.createElement(k.color ? 'i' : 'img');
          if (k.color) i.style.background = k.color; else { i.alt = ''; i.onload = () => { i.classList.toggle('icon', Math.abs(Math.log(i.naturalWidth / i.naturalHeight)) < 0.2); }; i.src = this.strip.url(k.file); }
          e.appendChild(i);
        }
        if (p.id) e.dataset.k = p.id;
        if (p.of) e.dataset.t = p.of;
        if (p.text !== undefined) { const b = document.createElement('b'); b.textContent = p.text; e.appendChild(b); }
        return e;
      } });
    });
    this.keep(r, l);
  }
  canvas(r, h) {
    const dpr = devicePixelRatio, w = Math.round(this.view.room * dpr), H = Math.round(h * dpr), g = r.c.getContext('2d');
    if (r.c.width !== w || r.c.height !== H) { r.c.width = w; r.c.height = H; r.c.style.width = `${this.view.room}px`; } else { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, H); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return g;
  }
  // What each recording shows as it goes on: a clip is halved, and halved again, as it gets wider, each part with the
  // picture of its middle. (Not one more at a time: all of them would move at every step.) Far in, a part is a frame, or a few.
  // Hundreds of clips, all the way out: of those too narrow to tell apart only one in each bit of the row is read, by its time (so scrolling asks for no others).
  pictures(r) {
    const V = this.view, H = r.tall ? TALL : LOW, g = this.canvas(r, H), dpr = devicePixelRatio, fps = this.P.fps, snap = (x) => Math.round(x * dpr) / dpr;
    let bit = -1, last = null;
    for (const { k } of r.parts) {
      const was = bit, slim = (k.end - k.at) * V.k < SLIM; bit = Math.floor(k.at * V.k / SLIM);
      const a = V.x(k.at), b = Math.max(a + 3, V.x(k.end) - GAP), len = k.end - k.at;
      if ((k.still && !r.tall) || b < 0 || a > V.room) continue;
      let each = len / 2 ** Math.max(0, Math.floor(Math.log2(len * V.k / PIC)));
      if (each * fps < 8 && each < len) each = 2 ** Math.max(0, Math.ceil(Math.log2(PIC / V.k * fps) - 1e-6)) / fps;
      const S = this.strip.source(k.file || k.color); S.still = k.still;
      const ms = (t) => k.still ? 0 : Math.round((k.from + (t - k.at) * k.speed) * 1000), n = Math.max(1, Math.ceil(len / each - 0.01)), whole = each * fps < 8;
      g.save();
      g.beginPath(); g.roundRect(Math.max(-8, a), 0, Math.min(V.room + 8, b) - Math.max(-8, a), H, 5); g.fillStyle = k.color || this.ink.ground; g.fill(); g.clip();
      for (let i = Math.max(0, Math.floor((V.from - k.at) / each)); i < n && !k.color; i++) {
        const x = snap(a + i * each * V.k), x1 = i === n - 1 ? b : snap(a + (i + 1) * each * V.k), w = Math.max(x1 - x, whole ? each * V.k : 0);
        if (x > V.room) break;
        // (Frames: each one's own. Else the middle of its part.)
        const at = ms(Math.min(k.end - 0.5 / fps, k.at + (i + (whole ? 0 : 0.5)) * each)), p = k.still ? S.near(0, 0, 0) : S.near(at, k.from * 1000 - 1, k.to * 1000 + 1);
        const shares = slim && bit === was;
        if (!p.c && shares) p.c = last || S.near(at, -Infinity, Infinity).c;
        last = p.c;
        if (p.c) { const z = Math.max(w / p.c.width, H / p.c.height), sw = w / z, sh = H / z; g.drawImage(p.c, (p.c.width - sw) / 2, (p.c.height - sh) * 0.46, sw, sh, x, 0, w, H); }
        if (i) { g.fillStyle = this.ink.edge; g.fillRect(x, 0, 1, H); }
        if (!shares && p.off > each * k.speed * 150 && !S.bad.has(at)) { this.need.push({ S, ms: at }); this.want.add(`${S.file}|${at}`); }
      }
      g.restore();
    }
  }
  // The pictures asked for, a recording at a time.
  async fetch() {
    if (this.fetching) return;
    this.fetching = true;
    try {
      while (this.need.length) {
        const S = this.need[0].S, strip = this.strip, l = [...new Set(this.need.filter((y) => y.S === S).map((y) => y.ms))].sort((a, b) => a - b);
        await strip.run(S, l, async (i) => {
          this.soon();
          await new Promise((r) => { setTimeout(r, this.o.busy() ? 60 : 0); }); // (playing comes first)
          return strip === this.strip && l.slice(i + 1).some((ms) => this.want.has(`${S.file}|${ms}`));
        });
        this.paint();
      }
    } catch (e) { console.error('The strip’s pictures:', e.message); } finally { this.fetching = false; this.over(); }
  }

  /* The sound: how loud it is, a bar for each bit of time. */
  // First over the whole video; that says what's loudest, and stands in for a finer bit till that's heard.
  async sound() {
    const my = this.turn, P = this.P, said = this.said, live = () => my === this.turn;
    this.summing = my;
    for (const r of this.rows) {
      if (r.kind !== 'sound') continue;
      const key = JSON.stringify([r.T, P.length]);
      r.key = key;
      if (!(this.sums.get(key) || {}).whole) {
        try {
          const l = await this.strip.bars(P, r.T, said, PARTS, (some) => { if (live()) { this.sums.set(key, some); this.soon(); } }, live);
          if (l) { l.whole = true; this.sums.set(key, l); }
        } catch (e) { console.error('Its sound for the strip:', e.message); }
        if (!live()) return;
      }
      this.soon();
    }
    if (live()) { this.summing = 0; this.over(); }
  }
  waves(r) {
    const V = this.view, g = this.canvas(r, LOW), D = this.P.length, sum = this.sums.get(r.key || JSON.stringify([r.T, D])) || [], bit = 2 ** Math.ceil(Math.log2(3 / V.k)), fine = bit < D / PARTS && sum.whole;
    g.strokeStyle = this.ink.wave; g.lineWidth = 2; g.lineCap = 'round';
    g.beginPath();
    for (let i = Math.max(0, Math.floor(V.from / bit)); i * bit < Math.min(D, V.from + V.room / V.k); i++) {
      const a = i * bit, x = V.x(a) + 1, from = Math.floor(a / D * PARTS), k = r.T.clips.find((q) => q.level > 0 && a + bit / 2 >= q.at && a + bit / 2 < q.end);
      if (!k || x < V.x(k.at) + 4 || x > V.x(k.end) - GAP - 4) continue; // (inside its block)
      let v;
      if (fine) { v = this.strip.heardAt(this.P, r.T, k, this.said, a, a + bit); if (v === undefined) this.unheard.push([r.T, k, a, a + bit]); else v /= sum.top; }
      if (v === undefined) { v = 0; for (let j = from; j < Math.max(from + 1, Math.floor((a + bit) / D * PARTS)); j++) v = Math.max(v, sum[j] || 0); }
      if (v < 0.05) continue; // (silence is empty)
      v = Math.pow(v, 0.75);
      if (v > 0.8) v = 1 - 0.2 * Math.exp((0.8 - v) / 0.2); // (a finer bit can be louder than the loudest: never higher than its row)
      const h = Math.max(0.1, v * 18 - 2);
      g.moveTo(x, (LOW - h) / 2); g.lineTo(x, (LOW + h) / 2);
    }
    g.stroke();
  }
  async hear() {
    if (this.hearing) return;
    this.hearing = true;
    try {
      let shown = performance.now();
      while (this.unheard.length) {
        const [T, k, a, b] = this.unheard.shift();
        await this.strip.listen(this.P, T, k, a, b);
        if (performance.now() - shown > 30 || !this.unheard.length) { this.paint(); await new Promise((r) => { setTimeout(r, this.o.busy() ? 30 : 0); }); shown = performance.now(); }
      }
    } catch (e) { console.error('The strip’s sound:', e.message); } finally { this.hearing = false; this.over(); }
  }
  over() { if (!this.fetching && !this.hearing && !this.summing && !this.need.length && !this.unheard.length) this.o.idle(); }
}
