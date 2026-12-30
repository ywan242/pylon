// The words on a video's picture, drawn on its canvas (video-engine.js): what they are (style: a
// caption, a title, a number, a chapter's card) in one of three looks. How each is drawn is here and
// nowhere else; the drawing is "The words on the picture" in the design "Video editor".
//   bold   for shorts: heavy, the word being said in the accent color
//   plain  quiet, as in a film
//   label  words on a dark tile
// Sizes are shares of the picture's width [tall, wide]; low and left are where it stands from the
// bottom and the left, as shares of the height and the width.
const FONT = '"Inter", -apple-system, system-ui, sans-serif';
const dark = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return 0.3 * r + 0.59 * g + 0.11 * b < 110; };
const LOOKS = {
  bold: {
    caption: { size: [0.112, 0.062], weight: 800, track: -0.03, line: 1.12, low: [0.21, 0.09], shadow: [0.32, 0.05, 0.45], accent: '#FFD84D', pop: 0.9, in: 0.16 },
    title: { size: [0.15, 0.089], weight: 800, track: -0.035, line: 1.07, low: [0.12, 0.08], left: 0.06, shadow: [0.27, 0.03, 0.4], rise: 0.12, in: 0.35 },
    number: { size: [0.278, 0.125], weight: 800, track: -0.03, line: 1, mid: 0.16, left: 0.08, shadow: [0.2, 0.03, 0.4], pop: 0.88, in: 0.18 },
    chapter: { size: [0.14, 0.095], weight: 800, track: -0.035, line: 1.12, mid: 0.5, cover: 'rgba(0,0,0,.42)', in: 0.3 },
  },
  plain: {
    caption: { size: [0.077, 0.039], weight: 500, track: 0, line: 1.38, low: [0.15, 0.07], shadow: [0.38, 0.05, 0.75], in: 0.12 },
    title: { size: [0.09, 0.051], weight: 500, track: 0, line: 1.3, low: [0.12, 0.08], left: 0.06, shadow: [0.47, 0, 0.6], small: 0.7, in: 0.3 },
    number: { size: [0.2, 0.09], weight: 500, track: -0.01, line: 1, mid: 0.16, left: 0.08, shadow: [0.3, 0, 0.5], in: 0.25 },
    chapter: { size: [0.1, 0.066], weight: 400, track: -0.01, line: 1.27, mid: 0.5, cover: '#121214', in: 0.3 },
  },
  label: {
    caption: { size: [0.077, 0.039], weight: 500, track: 0, line: 1.38, low: [0.2, 0.08], tile: [0.77, 0.31, 0.46], in: 0.12 },
    title: { size: [0.08, 0.045], weight: 500, track: 0, line: 1.33, low: [0.12, 0.08], left: 0.048, tile: [0.8, 0.4, 0.4], small: 0.75, in: 0.25 },
    number: { size: [0.16, 0.07], weight: 500, track: 0, line: 1, mid: 0.12, left: 0.06, tile: [0.4, 0.22, 0.2], in: 0.2 },
    chapter: { size: [0.1, 0.071], weight: 500, track: -0.02, line: 1.25, low: [0.1, 0.1], left: 0.071, cover: '#F4F2EC', color: '#16171A', in: 0.3 },
  },
};
const CAP = 0.727; // how tall a capital is, of the size
const out = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const laid = new Map(); // text laid out, so it isn't measured for each frame

// The words of a line, and whether each has a space before it. Chinese, Japanese and Thai have none, and
// break at any letter, but never before a comma or a full stop.
const wordsOf = (s) => s.split(/\s+/).filter(Boolean).flatMap((w) => { const l = w.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー][\u3001-\u3003\u3009\u300b\u300d\u300f\u3011\uff01\uff09\uff0c\uff0e\uff1a\uff1b\uff1f…]*|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu) || [w]; return l.map((x, i) => ({ w: x, near: i > 0 })); });
const saidOf = (l) => l.map((x, i) => ({ w: x.w, near: i > 0 && !VideoPlan.gap(l[i - 1].w, x.w) }));

// Its lines: as written, each one broken evenly when it's too wide. said: a caption's words, each with its time.
function lay(g, text, font, size, max, said) {
  const key = [text, font, g.letterSpacing, max, said ? said.map((x) => x.w.length).join() : ''].join('|');
  if (laid.has(key)) return laid.get(key);
  const sp = g.measureText(' ').width, rows = [];
  let n = 0;
  for (const part of text.split('\n')) {
    const ws = (said ? saidOf(said) : wordsOf(part)).map(({ w, near }) => ({ w, near, wide: g.measureText(w).width, n: n++ }));
    if (!ws.length) { rows.push({ ws: [], wide: 0 }); continue; }
    const wide = (l) => l.reduce((s, x, i) => s + x.wide + (i && !x.near ? sp : 0), 0), fill = (limit) => { const r = [[]]; for (const w of ws) { const l = r[r.length - 1]; if (l.length && wide(l.concat([w])) > limit) r.push([w]); else l.push(w); } return r; };
    // The narrowest that still takes no more lines: lines of about the same length.
    let best = fill(max), lo = Math.max(...ws.map((w) => w.wide)), hi = max;
    if (best.length > 1) for (let i = 0; i < 9 && hi - lo > size * 0.05; i++) { const mid = (lo + hi) / 2, r = fill(mid); if (r.length <= best.length) { best = r; hi = mid; } else lo = mid; }
    for (const l of best) rows.push({ ws: l, wide: wide(l) });
  }
  const v = { rows, sp, count: n };
  if (laid.size > 500) laid.clear();
  laid.set(key, v);
  return v;
}

// Where these words stand on the picture, and their lines. → { rows, top, x (each row's), box: [x, y, w, h] in pixels }
function place(g, P, k) {
  const [W, H] = P.size, L = (LOOKS[k.look] || LOOKS.plain)[k.style] || LOOKS.plain.caption, wide = W > H ? 1 : 0, size = L.size[wide] * W * (k.size || 1);
  const align = k.align || (L.left === undefined ? 'center' : 'left'), max = W * 0.88;
  const font = (s) => `${s < size ? 400 : L.weight} ${s}px ${FONT}`;
  g.font = font(size); g.letterSpacing = `${(L.track * size).toFixed(2)}px`;
  const cut = L.small ? k.text.indexOf('\n') : -1, first = lay(g, cut < 0 ? k.text : k.text.slice(0, cut), g.font, size, max, k.words);
  const rows = first.rows.map((r) => Object.assign({ size, lead: size * L.line }, r));
  let count = first.count;
  if (cut >= 0) { // the lines under a title's first: smaller
    const s = size * L.small;
    g.font = font(s); g.letterSpacing = '0px';
    const more = lay(g, k.text.slice(cut + 1), g.font, s, max);
    for (const r of more.rows) rows.push(Object.assign({ size: s, lead: s * 1.45, dim: true }, r));
    count += more.count;
  }
  const high = rows.slice(1).reduce((s, r) => s + r.lead, 0) + size * CAP, broad = Math.max(...rows.map((r) => r.wide)), pad = L.tile ? [L.tile[0] * size, L.tile[1] * size] : [0, 0], edge = Math.min(W, H) * 0.03;
  let top = typeof k.y === 'number' ? k.y * H - high / 2 : L.mid !== undefined ? L.mid * H - high / 2 : H * (1 - L.low[wide]) - high - pad[1];
  top = Math.min(H - edge - high - pad[1], Math.max(edge + pad[1], top));
  let left = typeof k.x === 'number' ? k.x * W - (align === 'center' ? broad / 2 : align === 'right' ? broad : 0) : align === 'center' ? (W - broad) / 2 : align === 'right' ? W * (1 - (L.left || 0.06)) - broad - pad[0] : L.left * W + pad[0];
  left = Math.max(edge + pad[0], Math.min(W - edge - pad[0] - broad, left));
  let y = top + size * CAP;
  rows.forEach((r, i) => { if (i) y += r.lead; r.y = y; r.x = left + (align === 'center' ? (broad - r.wide) / 2 : align === 'right' ? broad - r.wide : 0); r.sp = i < first.rows.length ? first.sp : first.sp * (L.small || 1); });
  return { L, rows, size, count, font, box: [left - pad[0], top - pad[1], broad + pad[0] * 2, high + pad[1] * 2] };
}
// The part of the picture some words take, for a comment on them: [x, y, w, h] as shares.
export function wordsBox(g, P, k) {
  g.save();
  let { box: [x, y, w, h], L, size } = place(g, P, k);
  const [W, H] = P.size;
  g.restore();
  if (!L.tile) { const a = size * 0.12; x -= a; y -= a; w += a * 2; h += a + size * 0.28; } // (what hangs under the line too)
  return [x / W, y / H, w / W, h / H];
}

export function drawWords(g, P, k, t) {
  const [W, H] = P.size;
  g.save();
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const { L, rows, size, count, font, box } = place(g, P, k), scale = g.getTransform().a || 1;
  const a = out((t - k.at) / L.in), gone = L.pop ? 1 : Math.max(0, Math.min(1, (k.end - t) / 0.18));
  g.globalAlpha = Math.min(1, a * 1.4) * gone;
  if (L.cover) { g.fillStyle = k.back || L.cover; g.fillRect(0, 0, W, H); }
  if (L.pop) { const z = L.pop + (1 - L.pop) * a, cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2; g.translate(cx, cy); g.scale(z, z); g.translate(-cx, -cy); }
  if (L.rise) g.translate(0, L.rise * size * (1 - a));
  if (L.tile) { g.fillStyle = k.back || '#16171A'; g.beginPath(); g.roundRect(...box, L.tile[2] * size); g.fill(); }
  const color = k.color || L.color || '#FFFFFF', accent = k.accent || L.accent || '';
  // (Dark words have none: a dark shadow only smudges them.)
  if (L.shadow && !dark(color)) { g.shadowColor = `rgba(0,0,0,${L.shadow[2]})`; g.shadowBlur = L.shadow[0] * size * scale; g.shadowOffsetY = L.shadow[1] * size * scale; }
  // The word being said: by its own time, else by how long the words are.
  let on = -1;
  if (accent && k.style === 'caption' && count > 1) {
    if (k.words && k.words.length === count) k.words.forEach((w, i) => { if (t >= w.at - 0.03) on = i; });
    else { const all = rows.flatMap((r) => r.ws), sum = all.reduce((s, w) => s + w.w.length + 1.5, 0); let acc = 0; for (const w of all) { if (t >= k.at + (k.end - k.at) * 0.92 * acc / sum) on = w.n; acc += w.w.length + 1.5; } }
  }
  const alpha = g.globalAlpha;
  for (const r of rows) {
    g.font = font(r.size); g.letterSpacing = r.dim ? '0px' : `${(L.track * size).toFixed(2)}px`;
    g.globalAlpha = alpha * (r.dim ? 0.85 : 1);
    let x = r.x;
    r.ws.forEach((w, i) => { if (i && !w.near) x += r.sp; g.fillStyle = !r.dim && w.n === on ? accent : color; g.fillText(w.w, x, r.y); x += w.wide; });
  }
  g.restore();
}
