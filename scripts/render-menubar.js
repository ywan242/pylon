'use strict';
// Draws assets/menubarTemplate.png and @2x: the crystal of assets/icon.svg in one color, for the menu bar (src/menubar.js).
// 16 points high; macOS colors a template image by its alpha alone. Needs only Node: node scripts/render-menubar.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FACES = [[[512, 300], [362, 490], [512, 530], 0.62], [[512, 300], [662, 490], [512, 530], 1], [[362, 490], [512, 724], [512, 530], 1], [[662, 490], [512, 724], [512, 530], 0.62]];
const W = 12, H = 16, TOP = 290, TALL = 444, FINE = 16; // FINE: looked at so many times across, for smooth edges
const side = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
const inside = ([a, b, c], x, y) => { const s = [side(a, b, x, y), side(b, c, x, y), side(c, a, x, y)]; return s.every((v) => v >= 0) || s.every((v) => v <= 0); };
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
const piece = (name, data) => { const d = Buffer.concat([Buffer.from(name), data]), n = Buffer.alloc(4), e = Buffer.alloc(4); n.writeUInt32BE(data.length); e.writeUInt32BE(crc(d)); return Buffer.concat([n, d, e]); };

function draw(times) {
  const w = W * times, h = H * times, k = TALL / h, rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4);
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
        const f = FACES.find((t) => inside(t, 512 + (x + (i + 0.5) / FINE - w / 2) * k, TOP + (y + (j + 0.5) / FINE) * k));
        if (f) a += f[3];
      }
      row[1 + x * 4 + 3] = Math.round(a / FINE / FINE * 255);
    }
    rows.push(row);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), piece('IHDR', head), piece('IDAT', zlib.deflateSync(Buffer.concat(rows))), piece('IEND', Buffer.alloc(0))]);
}
for (const [times, name] of [[1, 'menubarTemplate.png'], [2, 'menubarTemplate@2x.png']]) fs.writeFileSync(path.join(__dirname, '..', 'assets', name), draw(times));
