'use strict';
// What's in a dashboard's tile, drawn: a number, a chart, a table. For a dashboard's page, and one looked at on
// someone else's Mac (theirs.js).
// Its colors, in turn.
const PAL = ['blue', 'orange', 'green', 'purple', 'teal', 'yellow', 'pink', 'gray'].map((c) => `var(--c-${c})`);

// Numbers the way people read them.
const MONEY = new Set(['$', '€', '£', '¥']);
function fmt(v, unit, short) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  const a = Math.abs(v);
  let n;
  if (short && a >= 1e9) n = (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
  else if (short && a >= 1e6) n = (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  else if (short && a >= 1e3) n = (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
  // Money keeps its cents; other big numbers drop their decimals.
  else n = v.toLocaleString(undefined, { maximumFractionDigits: MONEY.has(unit) || a < 100 ? 2 : 0, minimumFractionDigits: MONEY.has(unit) && !Number.isInteger(v) ? 2 : 0 });
  n = n.replace(/\.0([kMB])$/, '$1');
  if (!unit) return n;
  if (MONEY.has(unit)) return (v < 0 ? '-' : '') + unit + n.replace(/^-/, '');
  if (unit === '%') return n + '%';
  return short ? n : n + ' ' + unit;
}
function ticks(min, max, n) {
  if (min === max) { max = min + 1; min = Math.min(0, min); }
  const step0 = (max - min) / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e9) / 1e9);
  return out;
}

// Charts, drawn to the box they're in.
function chartSvg(t, w, h) {
  const d = t.data, unit = d.unit;
  const vals = d.series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!vals.length) return '';
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (t.as === 'bar' || lo > 0 && lo < hi * 0.5) lo = Math.min(0, lo);
  const tk = ticks(lo, hi, 4);
  lo = tk[0]; hi = tk[tk.length - 1];
  const left = Math.max(...tk.map((v) => fmt(v, unit, true).length)) * 6.2 + 8, top = 6, bottom = 20, right = 4;
  const pw = Math.max(10, w - left - right), ph = Math.max(10, h - top - bottom);
  const y = (v) => top + ph - ((v - lo) / (hi - lo || 1)) * ph;
  const n = d.labels.length;
  let g = '<g class="grid">' + tk.map((v) => `<line x1="${left}" x2="${w - right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`).join('') + '</g>';
  g += tk.map((v) => `<text x="${left - 8}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${esc(fmt(v, unit, true))}</text>`).join('');
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 64))));
  let marks = '';
  if (t.as === 'line') {
    const x = (i) => left + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
    d.series.forEach((s, si) => {
      let p = '', on = false;
      s.values.forEach((v, i) => { if (v === null) { on = false; return; } p += `${on ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; on = true; });
      if (d.series.length === 1 && !s.values.includes(null)) marks += `<path d="${p}L${x(n - 1).toFixed(1)} ${y(lo).toFixed(1)}L${x(0).toFixed(1)} ${y(lo).toFixed(1)}Z" style="fill:${PAL[0]}" opacity="0.08"/>`;
      marks += `<path d="${p}" fill="none" style="stroke:${PAL[si % PAL.length]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (n <= 40) s.values.forEach((v, i) => { if (v !== null) marks += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n <= 14 ? 2.6 : 1.6}" style="fill:${PAL[si % PAL.length]}"><title>${esc(d.labels[i])}${s.name ? ' · ' + esc(s.name) : ''}: ${esc(fmt(v, unit))}</title></circle>`; });
    });
    for (let i = 0; i < n; i += every) marks += `<text x="${x(i).toFixed(1)}" y="${h - 4}" text-anchor="${n === 1 ? 'middle' : i === 0 ? 'start' : 'middle'}">${esc(d.labels[i])}</text>`;
  } else {
    const k = d.series.length, slot = pw / n, gap = Math.min(slot * 0.28, 14), bw = Math.max(1, (slot - gap) / k);
    for (let i = 0; i < n; i++) {
      d.series.forEach((s, si) => {
        const v = s.values[i];
        if (v === null) return;
        const x0 = left + i * slot + gap / 2 + si * bw, y0 = y(Math.max(0, v)), y1 = y(Math.min(0, v));
        marks += `<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${Math.max(1, bw - (k > 1 ? 1 : 0)).toFixed(1)}" height="${Math.max(1, y1 - y0).toFixed(1)}" rx="${bw > 6 ? 2 : 0}" style="fill:${PAL[si % PAL.length]}"><title>${esc(d.labels[i])}${s.name ? ' · ' + esc(s.name) : ''}: ${esc(fmt(v, unit))}</title></rect>`;
      });
      if (i % every === 0) marks += `<text x="${(left + i * slot + slot / 2).toFixed(1)}" y="${h - 4}" text-anchor="middle">${esc(d.labels[i])}</text>`;
    }
  }
  const first = d.series[0], label = `${t.title}: ${d.series.length} series over ${n} points` + (first ? `, ${first.name || 'value'} from ${fmt(first.values.find((v) => v !== null), unit)} to ${fmt(first.values.filter((v) => v !== null).slice(-1)[0], unit)}` : '');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">${g}${marks}</svg>`;
}
function spark(vals, tone) {
  if (!vals || vals.length < 2) return '';
  const w = 120, h = 28, lo = Math.min(...vals), hi = Math.max(...vals);
  const p = vals.map((v, i) => `${i ? 'L' : 'M'}${((i / (vals.length - 1)) * w).toFixed(1)} ${(h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4)).toFixed(1)}`).join('');
  const c = tone === 'down' || tone === 'bad' ? 'var(--bad)' : tone === 'up' || tone === 'ok' ? 'var(--ok)' : PAL[0];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${p}" fill="none" style="stroke:${c}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
const isNum = (s) => /^[\s$€£¥+-]*[\d,.]+\s*[%kKMB]?\s*$/.test(s);
function body(t) {
  const d = t.data;
  if (!d) return t.error ? '' : `<div class="tnote gap">${t.busy ? 'Getting its data…' : 'No data yet.'}</div>`;
  if (t.as === 'number') {
    return `<div class="num" title="${esc(fmt(d.value, d.unit))}">${esc(fmt(d.value, d.unit))}</div>` +
      (d.delta ? `<div class="delta ${esc(d.tone)}">${d.tone === 'up' ? '▲ ' : d.tone === 'down' ? '▼ ' : ''}${esc(d.delta)}</div>` : '') +
      (d.note ? `<div class="tnote">${esc(d.note)}</div>` : '') + spark(d.spark, d.tone);
  }
  if (t.as === 'table') {
    const r = d.columns.map((_, i) => d.rows.length && d.rows.every((row) => !row[i] || isNum(row[i])));
    return `<div class="tbody"><table class="ui-table ttable"><thead><tr>${d.columns.map((c, i) => `<th${r[i] ? ' class="r"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>` +
      (d.rows.length ? d.rows.map((row) => `<tr>${d.columns.map((_, i) => `<td${r[i] ? ' class="r"' : ''} title="${esc(row[i])}">${esc(row[i])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${d.columns.length}" class="tnote">No rows.</td></tr>`) +
      '</tbody></table></div>';
  }
  const legend = d.series.length > 1 ? `<div class="legend">${d.series.map((s, i) => `<span><i style="background:${PAL[i % PAL.length]}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return legend + `<div class="chartbox" data-chart="${esc(t.id)}"></div>`;
}
function drawCharts(tiles) {
  for (const box of document.querySelectorAll('[data-chart]')) {
    const t = tiles.find((x) => x.id === box.dataset.chart);
    if (!t || !t.data) continue;
    const r = box.getBoundingClientRect();
    box.innerHTML = chartSvg(t, Math.max(120, Math.floor(r.width)), Math.max(140, Math.floor(r.height)));
  }
}
