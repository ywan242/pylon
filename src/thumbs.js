'use strict';
// Small pictures of files, for cards and grids. A conversation can carry hundreds: made by the Mac's own
// sips, a few at a time, so Pylon itself never waits for one (made in here, each held every click for
// some 40 ms), and kept, so each is made once. get(file, side) → { src, w, h }: its address to draw, and
// how big the picture itself is; null when it can't be read.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const AT_ONCE = 3, KEEP_FILES = 4000;
const RAW = /\.(png|jpe?g|webp)$/i, RAW_MAX = 400 * 1024; // one this light and small enough goes as it is
const sips = (args) => new Promise((res) => execFile('/usr/bin/sips', args, { timeout: 30000 }, (e, out) => res(e ? '' : String(out))));
const url = (kind, b) => `data:image/${kind};base64,${b.toString('base64')}`;

class Thumbs {
  constructor(dir) { this.dir = dir; this.now = new Map(); this.line = []; this.busy = 0; }

  async get(file, side, keep = true) {
    let st;
    try { st = await fs.promises.stat(file); } catch (e) { return null; }
    if (!st.isFile()) return null;
    const key = crypto.createHash('sha1').update([file, st.size, st.mtimeMs, side].join('|')).digest('hex');
    // Asked for twice at once (its card and its row): made once.
    if (!this.now.has(key)) this.now.set(key, this.turn(() => this.make(file, st, side, key, keep)).catch(() => null).finally(() => this.now.delete(key)));
    return this.now.get(key);
  }

  async turn(fn) {
    if (this.busy >= AT_ONCE) await new Promise((r) => this.line.push(r)); else this.busy++;
    try { return await fn(); } finally { const next = this.line.shift(); if (next) next(); else this.busy--; }
  }

  async make(file, st, side, key, keep) {
    // A GIF goes as it is, so it moves.
    if (/\.gif$/i.test(file)) {
      if (st.size > 8e6) return null;
      const b = await fs.promises.readFile(file);
      return b.slice(0, 4).toString('latin1') === 'GIF8' ? { src: url('gif', b), w: b.readUInt16LE(6), h: b.readUInt16LE(8) } : null;
    }
    const base = path.join(this.dir, key);
    if (keep) {
      try {
        const x = JSON.parse(await fs.promises.readFile(base + '.json', 'utf8'));
        return { src: url(x.kind, await fs.promises.readFile(base)), w: x.w, h: x.h };
      } catch (e) { /* not made yet */ }
    }
    const info = await sips(['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', file]), num = (k) => Number((new RegExp(k + ': (\\d+)').exec(info) || [])[1]) || 0;
    const w = num('pixelWidth'), h = num('pixelHeight');
    if (!w || !h) return null;
    const small = Math.max(w, h) <= side;
    if (small && st.size <= RAW_MAX && RAW.test(file)) return { src: url(path.extname(file).slice(1).toLowerCase().replace('jpg', 'jpeg'), await fs.promises.readFile(file)), w, h };
    const kind = /hasAlpha: yes/.test(info) ? 'png' : 'jpeg';
    await fs.promises.mkdir(this.dir, { recursive: true });
    const tmp = `${base}.${crypto.randomBytes(3).toString('hex')}.${kind}`;
    try {
      await sips(['-s', 'format', kind, ...(kind === 'jpeg' ? ['-s', 'formatOptions', '85'] : []), ...(small ? [] : ['-Z', String(side)]), file, '--out', tmp]);
      const b = await fs.promises.readFile(tmp);
      if (keep) { await fs.promises.rename(tmp, base); await fs.promises.writeFile(base + '.json', JSON.stringify({ w, h, kind })); }
      return { src: url(kind, b), w, h };
    } finally { fs.promises.rm(tmp, { force: true }).catch(() => {}); }
  }

  // Once, after the start: the ones made longest ago go when there are many (they're made again when asked for).
  async tidy() {
    let l = [];
    try { l = await fs.promises.readdir(this.dir); } catch (e) { return; }
    if (l.length <= KEEP_FILES) return;
    const at = [];
    for (const n of l) { try { at.push([n, (await fs.promises.stat(path.join(this.dir, n))).mtimeMs]); } catch (e) { /* gone */ } }
    for (const [n] of at.sort((a, b) => a[1] - b[1]).slice(0, l.length - KEEP_FILES / 2)) await fs.promises.rm(path.join(this.dir, n), { force: true }).catch(() => {});
  }
}
module.exports = { Thumbs };
