'use strict';
// Pylon's app icons (ui/system/icons.json) as SVG: a tile in the app's color with its glyph in white.
// Two drawings of each: one for 28px and up, and one for 16 to 20px with a heavier line and, for
// some apps, fewer lines or a bigger filled part (fs), so the sidebar stays sharp. See docs/DESIGN-SYSTEM.md, App icons.
const fs = require('fs');
const path = require('path');

let data = null;
const icons = () => data || (data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ui', 'system', 'icons.json'), 'utf8')).apps);

// The SVG for an app's icon; small: the 16 to 20px drawing.
function svg(id, small) {
  const g = icons()[id];
  if (!g) return '';
  const V = 64, glyph = V * (small ? 0.78 : 0.62), k = glyph / 24, off = (V - glyph) / 2;
  const sw = small ? 2.2 : 1.25;
  const lines = (small && g.s ? g.s : g.p).map((d) => `<path d="${d}"/>`).join('');
  const fill = (small && g.fs) || g.f, dot = fill ? `<path d="${fill}" fill="#fff" stroke="none"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${V} ${V}"><rect width="${V}" height="${V}" rx="${V * (small ? 0.25 : 0.24)}" fill="${g.color}"/>`
    + `<rect x="0.5" y="0.5" width="${V - 1}" height="${V - 1}" rx="${V * (small ? 0.25 : 0.24) - 0.5}" fill="none" stroke="rgba(0,0,0,0.08)"/>`
    + `<g transform="translate(${off} ${off}) scale(${k})" fill="none" stroke="#fff" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${lines}${dot}</g></svg>`;
}
const uri = (id, small) => (icons()[id] ? 'data:image/svg+xml,' + encodeURIComponent(svg(id, small)) : '');

module.exports = { svg, uri, icons };
