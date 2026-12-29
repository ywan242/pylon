// The words on a video's picture, drawn on its canvas (video-engine.js). Sizes are for a picture whose
// shorter side is 1080, and grow with it. How each style looks is here and nowhere else.
//   caption  what's said, low in the picture; the word being said in the accent color
//   title    a line or two in the middle, large
//   chapter  a chapter's name, at the bottom left
//   number   one big number or word, at the top left
//   label    a small line that names something, at the bottom left
const FONT = '-apple-system, "SF Pro Display", system-ui, sans-serif';
const LOOK = {
  caption: { size: 100, wide: 54, weight: 800, track: -0.028, line: 1.14, x: 0.5, y: 0.73, wideY: 0.9, align: 'center', max: 0.84, in: 0.16, pop: 0.88, shadow: 0.34, accent: '#FFD35A' },
  title: { size: 132, wide: 112, weight: 700, track: -0.03, line: 1.08, x: 0.5, y: 0.5, align: 'center', max: 0.84, in: 0.4, rise: 28 },
  chapter: { size: 84, wide: 64, weight: 650, track: -0.024, line: 1.12, x: 0.07, y: 0.9, align: 'left', max: 0.8, in: 0.35, rise: 20, shadow: 0.3 },
  number: { size: 300, wide: 240, weight: 800, track: -0.03, line: 1, x: 0.08, y: 0.16, align: 'left', max: 0.86, in: 0.18, pop: 0.88, shadow: 0.2 },
  label: { size: 46, wide: 34, weight: 550, track: -0.012, line: 1.25, x: 0.07, y: 0.92, align: 'left', max: 0.8, in: 0.3, shadow: 0.4 },
};
const out = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const laid = new Map(); // text laid out, so it isn't measured for each frame

// Its lines: as written, each one broken evenly when it's too wide.
function lay(g, k, L, size, max) {
  const key = [k.text, size, max, L.weight].join('|');
  if (laid.has(key)) return laid.get(key);
  const sp = g.measureText(' ').width, rows = [];
  let n = 0;
  for (const part of k.text.split('\n')) {
    const ws = part.split(/\s+/).filter(Boolean).map((w) => ({ w, wide: g.measureText(w).width, n: n++ }));
    if (!ws.length) { rows.push({ ws: [], wide: 0 }); continue; }
    const wide = (l) => l.reduce((s, x) => s + x.wide + sp, -sp), fill = (limit) => { const r = [[]]; for (const w of ws) { const l = r[r.length - 1]; if (l.length && wide(l.concat([w])) > limit) r.push([w]); else l.push(w); } return r; };
    // The narrowest that still takes no more lines: lines of about the same length.
    let best = fill(max), lo = Math.max(...ws.map((w) => w.wide)), hi = max;
    if (best.length > 1) for (let i = 0; i < 9 && hi - lo > 4; i++) { const mid = (lo + hi) / 2, r = fill(mid); if (r.length <= best.length) { best = r; hi = mid; } else lo = mid; }
    for (const l of best) rows.push({ ws: l, wide: wide(l) });
  }
  const v = { rows, sp, count: n };
  if (laid.size > 500) laid.clear();
  laid.set(key, v);
  return v;
}

export function drawWords(g, P, k, t) {
  const [W, H] = P.size, L = LOOK[k.style] || LOOK.caption, U = Math.min(W, H) / 1080, wide = W > H, size = (wide ? L.wide : L.size) * U * (k.size || 1);
  g.save();
  g.font = `${L.weight} ${size}px ${FONT}`;
  g.letterSpacing = `${(L.track * size).toFixed(2)}px`;
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const { rows, sp, count } = lay(g, k, L, size, W * L.max), lead = size * L.line, high = lead * (rows.length - 1) + size * 0.72;
  const a = out((t - k.at) / L.in), gone = L.pop ? 1 : Math.min(1, (k.end - t) / 0.2);
  // Its place: the middle of its lines, kept in the picture.
  const px = (k.x === null || k.x === undefined ? L.x : k.x) * W, my = (k.y === null || k.y === undefined ? (wide && L.wideY) || L.y : k.y) * H, edge = 40 * U;
  const top = Math.min(H - edge - high, Math.max(edge, my - high / 2));
  g.globalAlpha = Math.min(1, a * 1.4) * Math.max(0, gone);
  if (L.pop) { const z = L.pop + (1 - L.pop) * a, cx = L.align === 'center' ? px : px + rows[0].wide / 2, cy = top + high / 2; g.translate(cx, cy); g.scale(z, z); g.translate(-cx, -cy); }
  if (L.rise) g.translate(0, L.rise * U * (1 - a));
  if (L.shadow) { g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = L.shadow * size * (g.getTransform().a || 1); g.shadowOffsetY = 0.04 * size * (g.getTransform().a || 1); }
  // The word being said: by its own time, else by how long the words are.
  let on = -1;
  if (k.style === 'caption' && count > 1) {
    if (k.words && k.words.length === count) k.words.forEach((w, i) => { if (t >= w.at - 0.03) on = i; });
    else { const all = rows.flatMap((r) => r.ws), sum = all.reduce((s, w) => s + w.w.length + 1.5, 0); let acc = 0; for (const w of all) { if (t >= k.at + (k.end - k.at) * 0.92 * acc / sum) on = w.n; acc += w.w.length + 1.5; } }
  }
  const color = k.color || '#FFFFFF', accent = k.accent || L.accent || color;
  rows.forEach((r, i) => {
    let x = L.align === 'center' ? px - r.wide / 2 : px;
    if (L.align === 'center') x = Math.max(edge, Math.min(W - edge - r.wide, x));
    for (const w of r.ws) { g.fillStyle = w.n === on ? accent : color; g.fillText(w.w, x, top + size * 0.72 + i * lead); x += w.wide + sp; }
  });
  g.restore();
}
