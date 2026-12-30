// A video drawn and heard: the page that plays it, the pictures an agent looks at and the export all
// go through here, so what's seen while playing is what comes out. A module (it needs the media
// library, lib/mediabunny); the format is read in video-plan.js.
import * as MB from './mediabunny.js';
import { drawWords } from './video-words.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const ease = (x) => { x = clamp(x, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const PIECE = 10; // seconds of sound decoded at a time
const RATE = 48000;

/* ---------- Its files ---------- */
// Its sound as left and right. Surround (left, right, center, bass, then the sides) mixed into the two: the center has the talking.
function twoOf(b) {
  const n = b.numberOfChannels, d = (c) => b.getChannelData(c);
  if (n <= 2) return n === 1 ? [d(0)] : [d(0), d(1)];
  const four = n === 4, k = four ? 0.5 : Math.SQRT1_2, L = d(0).slice(), R = d(1).slice();
  const add = (o, x, by) => { for (let i = 0; i < o.length; i++) o[i] += x[i] * by; };
  if (four) for (const o of [L, R]) for (let i = 0; i < o.length; i++) o[i] *= 0.5;
  else for (const o of [L, R]) add(o, d(2), k);
  for (let c = four ? 2 : n > 5 ? 4 : 3, side = 0; c < n; c++, side++) add(side % 2 ? R : L, d(c), k);
  return [L, R];
}
export class Files {
  constructor(url) { this.url = url; this.open = new Map(); this.stills = new Map(); this.pieces = new Map(); }
  input(file) {
    if (!this.open.has(file)) this.open.set(file, new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.UrlSource(new URL(this.url(file), location.href).href) }));
    return this.open.get(file);
  }
  async pictures(file) { const t = await this.input(file).getPrimaryVideoTrack(); return { sink: new MB.VideoSampleSink(t), first: await t.getFirstTimestamp() }; }
  // A picture file, or a plain color: drawn like a frame of a recording.
  still(k) {
    const key = k.file || k.color;
    if (!this.stills.has(key)) this.stills.set(key, (async () => {
      if (k.color) return { displayWidth: 16, displayHeight: 16, color: k.color, close() {} };
      const b = await createImageBitmap(await (await fetch(this.url(k.file))).blob());
      return { displayWidth: b.width, displayHeight: b.height, draw: (g, x, y, w, h) => g.drawImage(b, x, y, w, h), close() {} };
    })());
    return this.stills.get(key);
  }
  // A piece of a file's sound as one buffer, from n × PIECE seconds.
  sound(file, n) {
    const key = `${file}|${n}`;
    if (!this.pieces.has(key)) {
      this.pieces.set(key, this.readSound(file, n).catch((e) => { this.pieces.delete(key); throw e; }));
      // Not more than a few minutes of it held.
      if (this.pieces.size > 40) this.pieces.delete(this.pieces.keys().next().value);
    }
    return this.pieces.get(key);
  }
  async readSound(file, n) {
    const t = await this.input(file).getPrimaryAudioTrack(), rate = t.sampleRate, ch = Math.min(2, t.numberOfChannels), from = n * PIECE;
    const out = new AudioBuffer({ length: Math.ceil((PIECE + 0.1) * rate), numberOfChannels: ch, sampleRate: rate }); // (a little over: the next piece begins on time)
    for await (const { buffer, timestamp } of new MB.AudioBufferSink(t).buffers(from, from + PIECE + 0.1)) {
      const at = Math.round((timestamp - from) * rate), two = twoOf(buffer);
      for (let c = 0; c < ch; c++) {
        let d = two[c];
        if (at < 0) d = d.subarray(-at);
        const room = out.length - Math.max(0, at);
        if (room > 0 && d.length) out.copyToChannel(d.subarray(0, room), c, Math.max(0, at));
      }
    }
    return out;
  }
  close() { for (const i of this.open.values()) i.dispose(); this.open.clear(); this.pieces.clear(); this.stills.clear(); }
}

/* ---------- One moment, drawn ---------- */
const picsAt = (P, t) => P.tracks.filter((T) => T.kind === 'picture').flatMap((T) => T.clips.filter((k) => t >= k.at - 1e-6 && t < k.end - 1e-6).map((k) => ({ T, k })));
const fileTime = (k, t) => k.from + (t - k.at) * k.speed;
// How far in the picture is at t, and on what: eased in and out; two zooms close together glide.
const ZIN = 0.7;
export function zoomAt(P, id, t) {
  for (const T of P.tracks) if (T.kind === 'zoom' && T.of === id) {
    for (let i = 0; i < T.clips.length; i++) {
      const z = T.clips[i], p = T.clips[i - 1], n = T.clips[i + 1];
      if (t < z.at || t >= z.end) continue;
      const len = Math.min(ZIN, (z.end - z.at) / 2), from = p && z.at - p.end < 0.4 ? p : null, on = n && n.at - z.end < 0.4;
      const a = ease((t - z.at) / len), b = on ? 1 : ease((z.end - t) / len);
      if (from) return { by: from.by + (z.by - from.by) * a - (z.by - 1) * (1 - b), x: from.x + (z.x - from.x) * a, y: from.y + (z.y - from.y) * a };
      return { by: 1 + (z.by - 1) * Math.min(a, b), x: z.x, y: z.y };
    }
    // Between two that glide: as the first left it.
    for (let i = 1; i < T.clips.length; i++) { const p = T.clips[i - 1], n = T.clips[i]; if (t >= p.end && t < n.at && n.at - p.end < 0.4) return p; }
  }
  return null;
}
function drawPicture(g, P, T, k, s, t, rest) {
  const [W, H] = P.size, B = k.box ? [k.box[0] * W, k.box[1] * H, k.box[2] * W, k.box[3] * H] : [0, 0, W, H];
  const len = k.end - k.at, p = (t - k.at) / len;
  let a = 1;
  if (k.mix) a = Math.min(a, (t - k.at) / k.mix);
  if (k.fade[0] && !rest) a = Math.min(a, (t - k.at) / k.fade[0]);
  if (k.fade[1]) a = Math.min(a, (k.end - t) / k.fade[1]);
  g.save();
  g.globalAlpha = clamp(a, 0, 1);
  if (k.box || k.round) { g.beginPath(); if (k.round) g.roundRect(...B, k.round); else g.rect(...B); g.clip(); }
  if (s.color) { g.fillStyle = s.color; g.fillRect(...B); g.restore(); return; }
  const w0 = s.displayWidth, h0 = s.displayHeight, fit = k.fit === 'whole' ? Math.min(B[2] / w0, B[3] / h0) : Math.max(B[2] / w0, B[3] / h0);
  const z = zoomAt(P, T.id, t), by = (k.zoom ? k.zoom[0] + (k.zoom[1] - k.zoom[0]) * p : 1) * (z ? z.by : 1);
  const w = w0 * fit * by, h = h0 * fit * by;
  // Without a zoom it keeps the part "x" and "y" say; with one, its point goes to the middle, never past an edge.
  const place = (size, room, keep, on) => { const rest = (room - size) * (k.fit === 'whole' && !z ? 0.5 : keep); if (!z || size <= room) return size <= room ? (room - size) / 2 : rest; return clamp(room / 2 - on * size, room - size, 0); };
  const px = place(w, B[2], k.x, z && z.x), py = place(h, B[3], k.y, z && z.y);
  s.draw(g, B[0] + px, B[1] + py, w, h);
  g.restore();
}
// frames: what each picture clip shows now, by its id. rest: at its beginning, not playing: without the fade in, or it would open black.
export function draw(g, P, t, frames, rest) {
  g.fillStyle = P.back; g.fillRect(0, 0, ...P.size);
  for (const { T, k } of picsAt(P, t)) { const s = frames.get(k.id); if (s) drawPicture(g, P, T, k, s, t, rest); }
  for (const T of P.tracks) if (T.kind === 'words') for (const k of T.clips) if (t >= k.at && t < k.end) drawWords(g, P, k, t);
}

/* ---------- A clip's frames, one after another ---------- */
class Reader {
  constructor(files, k) { this.files = files; this.k = k; this.cur = null; this.next = null; this.busy = null; this.over = false; this.shut = false; this.bad = null; }
  start(t) {
    const k = this.k;
    this.busy = (async () => {
      if (k.still) { this.cur = await this.files.still(k); this.over = true; return; }
      const { sink, first } = await this.files.pictures(k.file);
      this.it = sink.samples(Math.max(first, fileTime(k, t)), k.to + 0.1);
      const r = await this.it.next();
      if (r.done) this.over = true; else this.cur = r.value;
      if (this.shut) this.close();
    })().finally(() => { this.busy = null; });
    return this.busy;
  }
  // On to time s of the file, as far as it's decoded.
  to(s) {
    if (this.next && this.next.timestamp <= s + 1e-4) { if (this.cur) this.cur.close(); this.cur = this.next; this.next = null; }
    if (this.next || this.busy || this.over || !this.it) return;
    this.busy = this.it.next().then((r) => {
      this.busy = null;
      if (r.done) { this.over = true; return; }
      if (this.shut) { r.value.close(); return; }
      this.next = r.value;
      if (r.value.timestamp <= this.want + 1e-4) this.to(this.want);
    }, (e) => { this.busy = null; this.over = true; this.bad = e; console.error('A frame:', e.message); });
  }
  show(t) { this.want = fileTime(this.k, t); this.to(this.want); return this.cur; }
  // The frame for t, however long it takes (for the export, which stops at one that can't be read).
  async exact(t) {
    this.want = fileTime(this.k, t);
    while (!this.over && !(this.next && this.next.timestamp > this.want + 1e-4)) { this.to(this.want); if (this.busy) await this.busy; }
    if (this.bad) throw new Error(`${this.k.file} can’t be read around ${VideoPlan.clock(this.want)} (${this.bad.message}). Cut that part out, or use another copy of it.`);
    return this.cur;
  }
  close() {
    this.shut = true;
    if (!this.k.still) { if (this.cur) this.cur.close(); if (this.next) this.next.close(); }
    this.cur = this.next = null;
    if (this.it) this.it.return().catch(() => {});
  }
}

/* ---------- Sound ---------- */
const heardIn = (P) => P.tracks.filter((T) => T.kind === 'sound' || T.kind === 'picture').flatMap((T) => T.clips.filter((k) => k.level > 0).map((k) => ({ T, k })));
// When someone talks on another track than this one: where words are written down, else where that track plays.
function talk(P, T, said) {
  const spans = [];
  for (const { T: o, k } of heardIn(P)) {
    if (o.id === T.id || o.under !== undefined) continue;
    const w = said[k.file];
    if (!w) { spans.push([k.at, k.end]); continue; }
    for (const [a, b] of w) if (b > k.from && a < k.to) spans.push([k.at + (Math.max(a, k.from) - k.from) / k.speed, k.at + (Math.min(b, k.to) - k.from) / k.speed]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const s of spans) { const l = out[out.length - 1]; if (l && s[0] - l[1] < 0.9) l[1] = Math.max(l[1], s[1]); else out.push(s.slice()); }
  return out;
}
// A clip's level over its time in the video, as points to go between: [[t, level], …].
function levels(P, T, k, said) {
  const at = new Set([k.at, k.end]), spans = T.under === undefined ? [] : talk(P, T, said), D = 0.3;
  const next = T.kind === 'picture' ? T.clips[T.clips.indexOf(k) + 1] : null, out = Math.max(k.fade[1], (next && next.mix) || 0), into = Math.max(k.fade[0], k.mix || 0);
  if (into) at.add(k.at + into);
  if (out) at.add(k.end - out);
  for (const [a, b] of spans) for (const x of [a - D, a, b, b + D * 2]) at.add(x);
  const duck = (t) => { let v = 1; for (const [a, b] of spans) { const d = t < a ? (a - t) / D : t > b ? (t - b) / (D * 2) : 0; v = Math.min(v, T.under + (1 - T.under) * clamp(d, 0, 1)); } return v; };
  const v = (t) => k.level * (into ? clamp((t - k.at) / into, 0, 1) : 1) * (out ? clamp((k.end - t) / out, 0, 1) : 1) * duck(t);
  return [...at].filter((t) => t >= k.at && t <= k.end).sort((a, b) => a - b).map((t) => [t, v(t)]);
}
const levelAt = (pts, t) => { for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return b > a ? x + (y - x) * clamp((t - a) / (b - a), 0, 1) : y; } return pts[pts.length - 1][1]; };
// Puts what's heard from t0 to t1 on an audio clock where the video's 0 is at `zero`. nodes: the set of those still to be
// heard, each in it as soon as it's on, so that a pause stops them all.
async function schedule(ac, to, P, files, said, t0, t1, zero, live, nodes) {
  await Promise.all(heardIn(P).filter(({ k }) => k.end > t0 && k.at < t1).map(async ({ T, k }) => {
    const pts = levels(P, T, k, said);
    for (let n = Math.floor(fileTime(k, Math.max(t0, k.at)) / PIECE); n * PIECE < Math.min(k.to, fileTime(k, t1)); n++) {
      const buf = await files.sound(k.file, n);
      if (live && !live()) return;
      let a = Math.max(t0, k.at, k.at + n * PIECE - k.from);
      const b = Math.min(t1, k.end, k.at + (n + 1) * PIECE - k.from);
      if (live) a = Math.max(a, ac.currentTime - zero + 0.005); // (it came late)
      if (b - a < 0.001) continue;
      const src = ac.createBufferSource(), g = ac.createGain();
      src.buffer = buf;
      g.gain.setValueAtTime(levelAt(pts, a), Math.max(0, zero + a));
      for (const [t, v] of pts) if (t > a && t < b) g.gain.linearRampToValueAtTime(v, zero + t);
      g.gain.linearRampToValueAtTime(levelAt(pts, b), zero + b);
      src.connect(g).connect(to);
      src.start(Math.max(0, zero + a), fileTime(k, a) - n * PIECE, b - a);
      if (nodes) { nodes.add(src); src.onended = () => nodes.delete(src); }
    }
  }));
}

/* ---------- Playing ---------- */
// canvas: where it's drawn. on(t, playing): each time either changes.
export class Player {
  constructor(canvas, url, on) { this.c = canvas; this.g = canvas.getContext('2d', { alpha: false }); this.files = new Files(url); this.on = on; this.t = 0; this.playing = false; this.readers = new Map(); this.quiet = false; this.turn = 0; this.waits = null; }
  // What to play; the moment stays.
  set(P, said) {
    const on = this.playing;
    this.pause();
    this.P = P; this.said = said || {};
    this.t = clamp(this.t, 0, Math.max(0, P.length - 1e-3));
    this.fit();
    return on ? this.play() : this.still();
  }
  // As many pixels as it's shown with, never more than the video has.
  fit() {
    if (!this.P) return;
    const [W, H] = this.P.size, w = this.c.clientWidth * devicePixelRatio, k = clamp(w ? w / W : 1, 0.1, 1), cw = Math.round(W * k), ch = Math.round(H * k);
    if (this.c.width === cw && this.c.height === ch) return;
    // (Its picture goes along: a canvas is emptied by a new size, and would flash black.)
    const was = this.drawn && new OffscreenCanvas(this.c.width, this.c.height);
    if (was) was.getContext('2d', { alpha: false }).drawImage(this.c, 0, 0);
    this.c.width = cw; this.c.height = ch;
    this.g.imageSmoothingQuality = 'high';
    if (was) this.g.drawImage(was, 0, 0, cw, ch);
    if (!this.playing) this.still();
  }
  paint(frames, t) { this.g.setTransform(this.c.width / this.P.size[0], 0, 0, this.c.height / this.P.size[1], 0, 0); draw(this.g, this.P, t, frames, t === 0 && !this.playing); this.drawn = true; }
  // The moment it's at, drawn; asked again meanwhile, only the last one counts.
  still() {
    this.again = true;
    if (this.waits) return this.waits;
    this.waits = (async () => {
      while (this.again && !this.playing) {
        this.again = false;
        const P = this.P, t = Math.min(this.t, Math.max(0, P.length - 1 / P.fps)), frames = await framesAt(P, this.files, t); // (at its end: the last picture)
        if (P === this.P && !this.playing) this.paint(frames, t);
        for (const s of frames.values()) s.close();
      }
    })().catch((e) => console.error('Drawing it:', e.message)).finally(() => { this.waits = null; });
    return this.waits;
  }
  seek(t) {
    const on = this.playing;
    if (on) this.pause();
    this.t = clamp(t, 0, Math.max(0, this.P.length - 1e-3));
    this.on(this.t, on);
    return on ? this.play() : this.still();
  }
  mute(v) { this.quiet = v; if (this.out) this.out.gain.value = v ? 0 : 1; }
  async play() {
    if (this.playing || !this.P || !this.P.length) return;
    if (this.t >= this.P.length - 0.05) this.t = 0;
    const my = ++this.turn, now = () => my === this.turn;
    this.playing = true;
    this.on(this.t, true);
    if (!this.ac) { this.ac = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE }); this.out = this.ac.createGain(); this.out.connect(this.ac.destination); this.mute(this.quiet); }
    await this.ac.resume();
    // The first frame and the first seconds of sound, then the clock starts.
    await Promise.all(picsAt(this.P, this.t).map(({ k }) => this.reader(k, this.t).busy).concat(heardIn(this.P).filter(({ k }) => k.end > this.t && k.at < this.t + 1).map(({ k }) => this.files.sound(k.file, Math.floor(fileTime(k, Math.max(k.at, this.t)) / PIECE))))).catch((e) => console.error('Starting it:', e.message));
    if (!now()) return;
    this.zero = this.ac.currentTime + 0.03 - this.t;
    this.sent = this.t; this.nodes = new Set();
    this.sending = false;
    this.stats = { frames: 0, late: 0, at: performance.now() };
    // Out of sight (another tab in front) a page isn't drawn: it pauses where it was left.
    let drawn = 0, was = -1, still = 0;
    const watch = setInterval(() => {
      if (!now()) return clearInterval(watch);
      still = drawn === was ? still + 1 : 0; was = drawn;
      if (still > 1) this.pause();
    }, 400);
    const step = () => {
      if (!now()) return;
      drawn++;
      const t = this.ac.currentTime - this.zero - (this.ac.outputLatency || 0);
      if (t >= this.P.length) { this.pause(); this.t = this.P.length; this.on(this.t, false); return; }
      if (t >= this.t) this.t = t;
      if (!this.sending && this.sent < this.P.length && this.sent - t < 4) {
        const a = this.sent, b = Math.min(this.P.length, a + 4);
        this.sending = true; this.sent = b;
        schedule(this.ac, this.out, this.P, this.files, this.said, a, b, this.zero, now, this.nodes).catch((e) => console.error('Its sound:', e.message)).finally(() => { if (now()) this.sending = false; });
      }
      this.show();
      this.on(this.t, true);
      this.raf = requestAnimationFrame(step);
    };
    step();
  }
  reader(k, t) { let r = this.readers.get(k.id); if (!r) { r = new Reader(this.files, k); this.readers.set(k.id, r); r.start(Math.max(k.at, t)).catch((e) => { r.over = true; console.error('A clip:', k.file, e.message); }); } return r; }
  show() {
    const t = this.t, frames = new Map(), near = new Set();
    for (const T of this.P.tracks) if (T.kind === 'picture') for (const k of T.clips) if (k.end > t && k.at < t + 1.5) near.add(k.id) && this.reader(k, t);
    for (const [id, r] of this.readers) if (!near.has(id)) { r.close(); this.readers.delete(id); }
    let late = false;
    for (const { k } of picsAt(this.P, t)) { const s = this.readers.get(k.id).show(t); if (s) frames.set(k.id, s); if (!s || (!k.still && !this.readers.get(k.id).over && s.timestamp + s.duration + 0.05 < fileTime(k, t))) late = true; }
    this.stats.frames++; if (late) this.stats.late++;
    if (late && !frames.size && picsAt(this.P, t).length) return; // not there yet: what was drawn stays
    this.paint(frames, t);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false; this.turn++;
    cancelAnimationFrame(this.raf);
    for (const n of this.nodes || []) { try { n.stop(); } catch (e) { /* over */ } }
    this.nodes = null;
    for (const r of this.readers.values()) r.close();
    this.readers.clear();
    this.on(this.t, false);
  }
  close() { this.pause(); this.files.close(); if (this.ac) this.ac.close(); }
}

// The frames for one moment, anywhere in it.
async function framesAt(P, files, t) {
  const out = new Map();
  await Promise.all(picsAt(P, t).map(async ({ k }) => {
    if (k.still) { out.set(k.id, await files.still(k)); return; }
    const { sink, first } = await files.pictures(k.file), s = await sink.getSample(Math.max(first, fileTime(k, t)));
    if (s) out.set(k.id, s);
  }));
  return out;
}

/* ---------- Pictures of moments, and the file ---------- */
// One picture with all these moments, each with its time (bare: without). → a JPEG
export async function look(P, url, times, o) {
  const files = new Files(url), n = times.length, tall = P.size[1] > P.size[0];
  const cols = Math.min(n, o.cols || (tall ? 6 : n <= 4 ? 2 : 3)), w = Math.min(P.size[0], Math.floor((o.width || (n === 1 ? 900 : 1500)) / cols)), h = Math.round(w * P.size[1] / P.size[0]), BAR = o.bare ? 0 : 22, rows = Math.ceil(n / cols);
  const sheet = new OffscreenCanvas(w * cols, (h + BAR) * rows), sg = sheet.getContext('2d'), c = new OffscreenCanvas(...P.size), g = c.getContext('2d', { alpha: false });
  sg.fillStyle = '#fff'; sg.fillRect(0, 0, sheet.width, sheet.height); sg.imageSmoothingQuality = 'high';
  for (let i = 0; i < n; i++) {
    const t = clamp(times[i], 0, Math.max(0, P.length - 1 / P.fps)), frames = await framesAt(P, files, t);
    draw(g, P, t, frames);
    for (const s of frames.values()) s.close();
    const x = (i % cols) * w, y = Math.floor(i / cols) * (h + BAR);
    sg.drawImage(c, x, y + BAR, w, h);
    if (BAR) { sg.fillStyle = '#111'; sg.font = '13px -apple-system, system-ui'; sg.fillText(VideoPlan.clock(t), x + 4, y + 15); }
  }
  files.close();
  return sheet.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
}

// o: { write({ data, position }) (in order, awaited), size, fps, codec, bitrate, progress(0…1), stop() }
export async function make(P, url, said, o) {
  const files = new Files(url), k = o.height ? o.height / P.size[1] : 1, even = (n) => Math.max(2, Math.round(n / 2) * 2), W = even(P.size[0] * k), H = even(P.size[1] * k), fps = o.fps || P.fps, n = Math.max(1, Math.round(P.length * fps));
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d', { alpha: false }), sound = heardIn(P).length > 0;
  g.setTransform(W / P.size[0], 0, 0, H / P.size[1], 0, 0); g.imageSmoothingQuality = 'high';
  const out = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'reserve' }), target: new MB.StreamTarget(new WritableStream({ write: (x) => o.write(x) }), { chunked: true, chunkSize: 4 * 1048576 }) });
  const codec = o.codec || 'avc', bitrate = o.bitrate || Math.round(clamp(W * H * fps * 0.13, 2e6, 60e6));
  const vs = new MB.CanvasSource(c, { codec, bitrate, keyFrameInterval: 2 }), as = sound ? new MB.AudioBufferSource({ codec: 'aac', bitrate: 192000 }) : null;
  out.addVideoTrack(vs, { frameRate: fps, maximumPacketCount: n + 8 });
  if (as) out.addAudioTrack(as, { maximumPacketCount: Math.ceil(P.length * RATE / 1024) + 64 });
  const readers = new Map();
  let peak = 0;
  try {
    await out.start();
    // Sound and picture side by side, a stretch at a time: the file has them close together, and an hour isn't held.
    const STEP = 20;
    for (let a = 0; a < P.length; a += STEP) {
      const b = Math.min(P.length, a + STEP);
      if (as) {
        const ac = new OfflineAudioContext(2, Math.max(1, Math.round((b - a) * RATE)), RATE);
        await schedule(ac, ac.destination, P, files, said, a, b, -a);
        const buf = await ac.startRendering();
        for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; } }
        await as.add(buf);
      }
      for (let i = Math.round(a * fps); i < Math.min(n, Math.round(b * fps)); i++) {
        if (o.stop && o.stop()) throw new Error('stopped');
        const t = i / fps, on = picsAt(P, t), frames = new Map();
        for (const [id, r] of readers) if (!on.some((x) => x.k.id === id)) { r.close(); readers.delete(id); }
        for (const { k: cl } of on) {
          let r = readers.get(cl.id);
          if (!r) { r = new Reader(files, cl); readers.set(cl.id, r); await r.start(t); }
          const s = await r.exact(t);
          if (s) frames.set(cl.id, s);
        }
        draw(g, P, t, frames);
        await vs.add(t, 1 / fps);
        if (o.progress && i % 15 === 0) o.progress(i / n);
      }
    }
    await out.finalize();
  } catch (e) { try { await out.cancel(); } catch (x) { /* over */ } throw e; } finally { for (const r of readers.values()) r.close(); files.close(); }
  return { frames: n, w: W, h: H, fps, codec, peak: Math.round(peak * 100) / 100 };
}

/* ---------- The strip under the video: its pictures and sound (drawn by video-strip.js) ---------- */
const HELD = 1600; // pictures kept
// What a clip shows, as small pictures by their time in its file (ms). Two clips that show the same share them, also after a change.
class Source {
  constructor(n, x) { this.n = n; Object.assign(this, x); this.list = []; this.pics = new Map(); this.bad = new Set(); }
  time(t) { return this.same ? 0 : Math.round(fileTime(this.k, t) * 1000); }
  // The nearest there is, and how far off (ms).
  near(ms) {
    const l = this.list;
    if (!l.length) return { c: this.was ? this.was.near(ms).c : null, off: Infinity }; // (on another screen: those made for the one before, till then)
    let a = 0, b = l.length;
    while (a < b) { const m = (a + b) >> 1; if (l[m] <= ms) a = m + 1; else b = m; }
    const lo = l[a - 1], hi = l[a], at = lo === undefined || (hi !== undefined && hi - ms < ms - lo) ? hi : lo, p = this.pics.get(at);
    p.used = performance.now();
    return { c: p.c, off: Math.abs(at - ms) };
  }
  add(ms, c) { if (!this.pics.has(ms)) { this.list.push(ms); this.list.sort((a, b) => a - b); } this.pics.set(ms, { c, used: performance.now() }); }
}
export class Strip {
  constructor(url) { this.files = new Files(url); this.sources = new Map(); this.of = new WeakMap(); this.pts = new WeakMap(); this.heard = new Map(); }
  // One clip of a picture track, w by h pixels (its zooms too, no words; one in a box, without the box; not faded).
  source(P, T, k, w, h) {
    const was = this.of.get(k);
    let s = was;
    if (s && s.w === w && s.h === h) return s;
    const zooms = P.tracks.filter((x) => x.kind === 'zoom' && x.of === T.id), moves = !!k.zoom || zooms.length > 0;
    const key = JSON.stringify([k.file, k.color, k.x, k.y, k.fit, P.size, P.back, w, h, moves && [k.at, k.end, k.from, k.speed, k.zoom, zooms.map((x) => x.clips)]]);
    s = this.sources.get(key);
    const now = { w, h, k, P: Object.assign({}, P, { tracks: [Object.assign({}, T, { clips: [Object.assign({}, k, { box: null, round: 0, mix: 0, fade: [0, 0] })] }), ...zooms] }), same: !!k.still && !moves, was: was && was.list.length ? was : null };
    // (The same pictures for another clip: its own times.)
    if (s) { const o = Object.create(s); Object.assign(o, now); s = o; } else { s = new Source(this.sources.size + 1, now); this.sources.set(key, s); }
    this.of.set(k, s);
    return s;
  }
  // Draws these moments of it, in order. got(i): after each; false: no more of them.
  async run(S, times, got) {
    const { k, P, w, h } = S, late = 0.2 / P.fps; // (a little into the frame, not on its edge)
    const put = (t, f) => {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { alpha: false });
      g.setTransform(w / P.size[0], 0, 0, h / P.size[1], 0, 0); g.imageSmoothingQuality = 'high';
      draw(g, P, Math.min(t, k.end - 1e-3), new Map([[k.id, f]]));
      f.close();
      S.add(S.time(t), c);
    };
    let i = 0;
    try {
      if (k.still) { const f = await this.files.still(k); for (; i < times.length; i++) { put(times[i], f); if (!(await got(i))) break; } } else {
        const { sink, first } = await this.files.pictures(k.file);
        for await (const f of sink.samplesAtTimestamps(times.map((t) => Math.max(first, fileTime(k, t + late))))) {
          if (f) put(times[i], f); else S.bad.add(S.time(times[i]));
          if (!(await got(i++))) break;
        }
      }
    } catch (e) { console.error('A picture for the strip:', k.file, e.message); for (const t of times.slice(i)) S.bad.add(S.time(t)); }
    this.room();
  }
  // Not more than so many: those not seen for longest go.
  room() {
    const all = [...this.sources.values()].flatMap((s) => [...s.pics].map(([ms, p]) => ({ s, ms, used: p.used })));
    if (all.length <= HELD) return;
    all.sort((a, b) => a.used - b.used);
    for (const { s, ms } of all.slice(0, all.length - HELD * 0.8)) { s.pics.delete(ms); s.list.splice(s.list.indexOf(ms), 1); }
  }
  // How loud a clip is from t0 to t1 of the video, as it's heard there; undefined: not listened to yet.
  heardAt(P, T, k, said, t0, t1) {
    if (!this.pts.has(k)) this.pts.set(k, levels(P, T, k, said));
    const v = this.heard.get(this.bit(k, t0, t1));
    return v === undefined ? v : v * levelAt(this.pts.get(k), (t0 + t1) / 2);
  }
  bit(k, t0, t1) { const a = Math.max(k.from, fileTime(k, t0)); return `${k.file}|${a.toFixed(4)}|${(a + (t1 - t0) * k.speed).toFixed(4)}`; }
  async listen(P, T, k, t0, t1) {
    const a = Math.max(k.from, fileTime(k, t0));
    try { await this.loud(k.file, a, a + (t1 - t0) * k.speed); } catch (e) { console.error('Its sound for the strip:', k.file, e.message); this.heard.set(this.bit(k, t0, t1), 0); }
  }
  // How loud a file is from a to b: all of it, or of a long stretch a moment in its middle.
  async loud(file, a, b) {
    const key = `${file}|${a.toFixed(4)}|${b.toFixed(4)}`;
    if (this.heard.has(key)) return this.heard.get(key);
    if (this.heard.size > 60000) this.heard.clear();
    let sum = 0, n = 0;
    const add = (d) => { for (let i = 0; i < d.length; i += 4) { sum += d[i] * d[i]; n++; } };
    if (b - a <= 0.6) {
      const p = Math.floor(a / PIECE), buf = await this.files.sound(file, p), from = Math.floor((a - p * PIECE) * buf.sampleRate);
      add(buf.getChannelData(0).subarray(from, from + Math.max(1, Math.floor((b - a) * buf.sampleRate))));
    } else {
      const m = (a + b) / 2;
      for await (const { buffer } of new MB.AudioBufferSink(await this.files.input(file).getPrimaryAudioTrack()).buffers(m - 0.12, m + 0.12)) add(twoOf(buffer)[0]);
    }
    const v = n ? Math.sqrt(sum / n) : 0;
    this.heard.set(key, v);
    return v;
  }
  // A track's loudness over the whole video, in n parts, the loudest 1 (top: how loud that is). some(list): as it goes on.
  async bars(P, T, said, n, some, live) {
    const out = new Array(n).fill(0), D = P.length / n, pts = new Map();
    const full = () => { const top = Math.max(1e-4, ...out); return Object.assign(out.map((v) => v / top), { top }); };
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) * D, k = T.clips.find((x) => x.level > 0 && t >= x.at && t < x.end);
      if (!k) continue;
      if (!pts.has(k)) pts.set(k, levels(P, T, k, said));
      const a = fileTime(k, t - D / 2);
      out[i] = await this.loud(k.file, Math.max(k.from, a), Math.max(k.from, a) + D * k.speed) * levelAt(pts.get(k), t);
      if (!live()) return null;
      if (i % 60 === 59) some(full());
    }
    return full();
  }
  close() { this.files.close(); this.sources.clear(); this.heard.clear(); }
}
export { wordsBox } from './video-words.js';
