// Which part of a video the strip shows, and how scrolling changes it. Only numbers: how it's drawn is
// video-strip.js's. Times are seconds, x is pixels from where the strip's time begins.
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export class View {
  constructor() { this.D = 1; this.room = 1; this.end = 0; this.most = 1; this.k = 1; this.from = 0; this.all = true; }
  // The video's length, the pixels there are, and how many a second takes all the way in; end: how many stay
  // free after the video's end. What's shown stays:
  // all of it, or the same times at the same size.
  set(D, room, most, end) {
    this.D = Math.max(D, 1e-3); this.end = end || 0; this.room = Math.max(room, this.end + 1); this.most = most;
    if (this.all) this.k = this.least;
    this.keep();
  }
  get least() { return (this.room - this.end) / this.D; }
  x(t) { return (t - this.from) * this.k; }
  t(x) { return this.from + x / this.k; }
  keep() {
    this.k = clamp(this.k, this.least, Math.max(this.least, this.most));
    this.all = this.k <= this.least * 1.000001;
    this.from = this.all ? 0 : clamp(this.from, 0, this.D - (this.room - this.end) / this.k);
  }
  // The time at x stays there (but at the video's two ends: nothing shows past them).
  zoom(by, x) { const t = this.t(x); this.k = clamp(this.k * by, this.least, Math.max(this.least, this.most)); this.from = t - x / this.k; this.keep(); }
  pan(px) { this.from += px / this.k; this.keep(); }
  // Brings a time into view: just in when it's near, else to the middle. → whether it had to
  show(t) {
    const x = this.x(t), over = x < 0 ? x : Math.max(0, x - this.room);
    if (Math.abs(over) < 0.5) return false;
    this.pan(Math.abs(over) < this.room * 0.15 ? over : x - this.room / 2);
    return true;
  }
  // Playing: the playhead goes to three quarters, and from there the strip moves under it.
  follow(t) {
    const x = this.x(t), was = this.from;
    if (x < 0 || x > this.room) this.pan(x - this.room / 4);
    else if (x > this.room * 0.75) this.pan((x - this.room * 0.75) * 0.35);
    return this.from !== was;
  }
}

// Scrolling over the strip. Up and down zooms and so does a pinch, sideways (or with Shift) goes along the time. A
// trackpad's small steps show at once; a mouse wheel's big ones are spread over a few frames.
const GLIDE = 0.4, SMALL = 0.05, FEW = 30;
export class Wheel {
  // draw: after each change, once a frame
  constructor(view, draw) { this.view = view; this.draw = draw; this.z = 0; this.p = 0; this.at = 0; this.last = -1e9; this.dx = this.dy = 0; this.along = false; this.raf = 0; }
  turn(e, x) {
    const line = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1, dx = e.deltaX * line, dy = e.deltaY * line, now = performance.now();
    // Which way it goes is kept while it goes on: fingers are never quite straight.
    if (now - this.last > 150) this.dx = this.dy = 0;
    const first = !this.dx && !this.dy;
    this.dx = this.dx * 0.8 + Math.abs(dx); this.dy = this.dy * 0.8 + Math.abs(dy); this.last = now;
    if (first) this.along = this.dx > this.dy;
    else if (this.along ? this.dy > this.dx * 2 : this.dx > this.dy * 2) this.along = !this.along;
    if (e.ctrlKey || (!e.shiftKey && !this.along)) { this.p = 0; this.at = x; this.z -= clamp(dy, -250, 250) * (e.ctrlKey ? 0.01 : 0.004); } else { this.z = 0; this.p += e.shiftKey ? dx || dy : dx; }
    if (!this.raf) this.raf = requestAnimationFrame(() => this.step());
  }
  step() {
    const part = (v, small) => (Math.abs(v) <= small ? v : v * GLIDE), z = part(this.z, SMALL), p = part(this.p, FEW);
    this.z -= z; this.p -= p;
    if (z) this.view.zoom(Math.exp(z), this.at);
    if (p) this.view.pan(p);
    this.raf = this.z || this.p ? requestAnimationFrame(() => this.step()) : 0;
    this.draw();
  }
  get busy() { return !!this.raf || performance.now() - this.last < 1000; }
}
