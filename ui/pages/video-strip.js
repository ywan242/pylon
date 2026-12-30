// The strip under a video: what's on when, a row for each thing. Only how it looks: which part of the time it
// shows is video-view.js's, its colors and sizes are video.css's. It's drawn anew for each change of the
// view, only what's in sight; a picture or sound not there yet is asked for, and till it's there the nearest one shows.
/* global VideoPlan, esc */
const KIND = { picture: 'Picture', sound: 'Sound', words: 'Titles', zoom: 'Zooms' };
const HIGH = 44; // a picture's height; as in video.css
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
  return [{ kind: 'time', name: '', parts: [] },
    ...pics.slice().reverse().map((T) => ({ kind: 'pictures', name: nameOf(T), id: T.id, T, parts: T.clips.map((k) => ({ id: k.id, at: k.at, end: k.end, k })) })),
    ...of('zoom').map((T) => ({ kind: 'words', name: nameOf(T), id: T.id, parts: T.clips.map((k) => ({ id: k.id, at: k.at, end: k.end, text: labelOf(k) })) })),
    ...(P.chapters.length ? [{ kind: 'words', name: 'Chapters', parts: P.chapters.map((c, i) => ({ at: c.at, end: (P.chapters[i + 1] || { at: P.length }).at, text: c.title })) }] : []),
    ...titles,
    ...sounds.map((x) => ({ kind: 'sound', name: x.name, id: x.T.id, T: x.T, parts: [] }))];
}

/* ---------- Its times ---------- */
const STEPS = [0.05, 0.1, 0.2, 0.5, 1, 2, 3, 5, 10, 15, 20, 30, 60, 120, 180, 300, 600, 900, 1800, 3600, 7200];
export const stepFor = (span, room) => { const most = Math.max(2, Math.min(7, Math.floor(room / 80))); return STEPS.find((s) => span / s <= most) || 7200; };
export function timeOf(t, step) {
  if (step >= 1 || Math.abs(t - Math.round(t)) < 1e-6) return VideoPlan.clock(t + 1e-6, true);
  return step >= 0.1 ? VideoPlan.clock(t) : `${VideoPlan.clock(t, true)}.${String(Math.round((t % 1) * 100)).padStart(2, '0')}`;
}

/* ---------- Drawn ---------- */
const CLASS = { time: 'rul', pictures: 'pic', words: 'wd', sound: 'snd' };
export class StripRows {
  // el: where. view: video-view.js. o: { left (where time begins), busy() (it plays: that comes first), idle() (all there) }
  constructor(el, view, o) {
    this.el = el; this.view = view; this.o = o; this.rows = []; this.raf = 0; this.need = []; this.want = new Set(); this.unheard = []; this.sums = new Map(); this.turn = 0;
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.soon());
  }
  // How wide a picture is, and the room one gets: of a tall video, a few of the same beside each other, or they'd be slivers.
  static wide(P) { const w = Math.max(12, Math.round(HIGH * P.size[0] / P.size[1])); return { w, room: w * Math.ceil(36 / w) }; }
  // → whether its height changed
  set(P, said, strip) {
    this.P = P; this.said = said; this.strip = strip; this.turn++;
    this.size = StripRows.wide(P);
    this.rows = rowsOf(P, said);
    const html = this.rows.map((r) => `<div class="vrow${r.kind === 'time' ? ' vrul' : ''}"${r.id ? ` data-t="${esc(r.id)}"` : ''}><u>${esc(r.name)}</u><div class="vtr v${CLASS[r.kind]}">${r.kind === 'pictures' || r.kind === 'sound' ? '<canvas aria-hidden="true"></canvas>' : ''}</div></div>`).join('') + '<div class="vhd" id="head"></div>';
    const was = this.el.offsetHeight, other = html !== this.html || !this.el.firstChild;
    if (other) this.el.innerHTML = this.html = html;
    const els = [...this.el.querySelectorAll('.vtr')];
    this.rows.forEach((r, i) => { r.el = els[i]; r.c = els[i].querySelector('canvas'); r.on = new Map(); for (const x of [...els[i].children]) if (x !== r.c) x.remove(); });
    this.head = this.el.querySelector('.vhd');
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
    this.need = []; this.want.clear(); this.unheard = [];
    for (const r of this.rows) if (r.c) r.color = getComputedStyle(r.c).color;
    for (const r of this.rows) {
      if (r.kind === 'time') this.times(r); else if (r.kind === 'sound') this.waves(r); else this.parts(r);
      if (r.kind === 'pictures') this.pictures(r);
    }
    if (this.t !== undefined) this.at(this.t);
    this.fetch(); this.hear();
  }
  // The elements of a row now in sight, by their key; those that stay are only moved.
  keep(r, list) {
    const on = new Set(list.map((x) => x.key));
    for (const [key, x] of r.on) if (!on.has(key)) { x.remove(); r.on.delete(key); }
    for (const x of list) {
      let e = r.on.get(x.key);
      if (!e) { e = x.make(); r.on.set(x.key, e); r.el.appendChild(e); }
      e.style.left = `${x.x.toFixed(2)}px`;
      if (x.w !== undefined) e.style.width = `${x.w.toFixed(2)}px`;
      e.classList.toggle('past', !!x.past);
    }
  }
  times(r) {
    const V = this.view, D = this.P.length, span = V.room / V.k, step = stepFor(span, V.room), l = [];
    for (let i = Math.max(0, Math.floor(V.from / step)); i * step < Math.min(V.from + span, D - step * 0.15); i++) {
      const t = i * step, s = timeOf(t, step);
      l.push({ key: t.toFixed(2), x: V.x(t), make: () => { const e = document.createElement('em'); e.textContent = s; return e; } });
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
      l.push({ key: i, x, past: a < x, w: Math.max(1, Math.min(V.room + 8, b) - x), make: () => {
        const e = document.createElement('span');
        if (p.id) e.dataset.k = p.id;
        if (p.of) e.dataset.t = p.of;
        if (p.text !== undefined) e.textContent = p.text;
        return e;
      } });
    });
    this.keep(r, l);
  }
  canvas(r, h) {
    const dpr = devicePixelRatio, w = Math.round(this.view.room * dpr), H = Math.round(h * dpr), g = r.c.getContext('2d');
    if (r.c.width !== w || r.c.height !== H) { r.c.width = w; r.c.height = H; r.c.style.width = `${this.view.room}px`; } else { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, H); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = r.color;
    return g;
  }
  // What each clip shows as it goes on. A picture stands at its own time and is partly covered by the next; twice as far
  // in, one more comes between each two, so those there stay as they are.
  pictures(r) {
    const V = this.view, g = this.canvas(r, HIGH), { w, room } = this.size, dpr = devicePixelRatio, fps = this.P.fps;
    const each = 2 ** Math.max(0, Math.floor(Math.log2(room * fps / V.k + 1e-6))) / fps; // seconds from one to the next
    for (const { k } of r.parts) {
      const a = V.x(k.at), b = Math.max(a + 1, V.x(k.end) - GAP);
      if (b < 0 || a > V.room) continue;
      const S = this.strip.source(this.P, r.T, k, Math.round(w * dpr), Math.round(HIGH * dpr));
      g.save();
      g.beginPath(); g.roundRect(a < -8 ? -8 : a, 0, Math.min(V.room + 8, b) - Math.max(-8, a), HIGH, 4); g.fill(); g.clip();
      for (let i = Math.max(0, Math.floor((V.from - k.at) / each)); ; i++) {
        const t = k.at + i * each, x = Math.round(V.x(t) * dpr) / dpr; // (on whole pixels, or a seam shows between two)
        if (x > V.room || (i && t > k.end - 0.5 / fps)) break;
        const ms = S.time(t), p = S.near(ms);
        if (p.c) for (let j = 0; j * w < V.x(t + each) - x + 1; j++) g.drawImage(p.c, x + j * w, 0, w, HIGH);
        if (p.off > each * k.speed * 150 && !S.bad.has(ms)) { this.need.push({ S, t, ms, first: i % 4 ? 1 : 0 }); this.want.add(`${S.n}|${ms}`); }
      }
      g.restore();
    }
  }
  // The pictures asked for, one run at a time: each clip's every fourth first.
  async fetch() {
    if (this.fetching) return;
    this.fetching = true;
    try {
      while (this.need.length) {
        const x = this.need.find((y) => !y.first) || this.need[0], strip = this.strip, l = this.need.filter((y) => y.S === x.S && y.first === x.first);
        await strip.run(x.S, l.map((y) => y.t), async (i) => {
          this.soon();
          await new Promise((r) => { setTimeout(r, this.o.busy() ? 60 : 0); }); // (playing comes first)
          return strip === this.strip && l.slice(i + 1).some((y) => this.want.has(`${y.S.n}|${y.ms}`));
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
    const V = this.view, g = this.canvas(r, 22), D = this.P.length, sum = this.sums.get(r.key || JSON.stringify([r.T, D])) || [], bit = 2 ** Math.ceil(Math.log2(4 / V.k)), fine = bit < D / PARTS && sum.whole;
    g.beginPath();
    for (let i = Math.max(0, Math.floor(V.from / bit)); i * bit < Math.min(D, V.from + V.room / V.k); i++) {
      const a = i * bit, from = Math.floor(a / D * PARTS);
      let v;
      if (fine) { const k = r.T.clips.find((q) => q.level > 0 && a + bit / 2 >= q.at && a + bit / 2 < q.end); v = k ? this.strip.heardAt(this.P, r.T, k, this.said, a, a + bit) : 0; if (v === undefined) this.unheard.push([r.T, k, a, a + bit]); else v /= sum.top; }
      if (v === undefined) { v = 0; for (let j = from; j < Math.max(from + 1, Math.floor((a + bit) / D * PARTS)); j++) v = Math.max(v, sum[j] || 0); }
      const h = Math.max(1.5, 22 * (1 - Math.exp(-2 * Math.pow(v, 0.7)))); // (a finer bit can be louder than the loudest: never higher than its row)
      g.rect(V.x(a), 11 - h / 2, 2, h);
    }
    g.fill();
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
