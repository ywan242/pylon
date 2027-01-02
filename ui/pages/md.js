'use strict';
// Agents' words as HTML: for Pylon's pages, and for Pylon on the phone (phone/app.js).
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// A Markdown table: | a | b | rows, the second a |---|:--:| line that also sets each column's
// alignment. A header row with nothing in it (agents write | | | for a two-column list) is left out.
const TABLE_ROW = /^\s*\|.*\|\s*$/, TABLE_SEP = /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-*:?\s*\|?\s*$/;
function mdTable(lines, inline) {
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  const head = cells(lines[0]);
  const align = cells(lines[1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
  // A short cell (a number, a name) stays on one line, a long one wraps at a readable width; what
  // doesn't fit then scrolls sideways (pyl.css).
  const size = (c) => { const n = c.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '').length; return n <= 24 ? ' class="short"' : n > 48 ? ' class="long"' : ''; };
  const td = (tag, c, i) => `<${tag}${tag === 'td' ? size(c) : ''}${align[i] ? ` align="${align[i]}" style="text-align:${align[i]}"` : ''}>${inline(c)}</${tag}>`;
  const rows = lines.slice(2).map(cells);
  const thead = head.some((c) => c) ? `<thead><tr>${head.map((c, i) => td('th', c, i)).join('')}</tr></thead>` : '';
  return `<div class="mdtable"><table>${thead}<tbody>${rows.map((r) => `<tr>${head.map((_, i) => td('td', r[i] || '', i)).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// A little Markdown for agents' answers: paragraphs, lists, **bold**, `code`, code blocks, links, tables.
function md(text) {
  const blocks = String(text || '').split(/```/);
  return blocks.map((b, i) => {
    // A shell block is marked, so the task page can offer to run it.
    if (i % 2) return `<pre class="mdpre"${/^(sh|bash|zsh|shell|console)\n/i.test(b) ? ' data-sh' : ''}>${esc(b.replace(/^\w*\n/, ''))}</pre>`;
    // `code` is put aside first: its stars are its own (`rm *.js *.ts`), not the looks of words.
    const inline = (s) => { const code = []; return looks(esc(s).replace(/\0/g, '').replace(/`([^`]+)`/g, (m, c) => `\0${code.push(c) - 1}\0`)).replace(/\0(\d+)\0/g, (m, n) => `<code>${code[n]}</code>`); };
    const looks = (s) => s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      // A link, or an artboard (design-link). Both in one go: one written inside the other can't end up in its tag.
      .replace(/\[([^\]]+)\]\((?:(https?:(?:[^()\s"<>]|\([^()\s"<>]*\))+)|design:([^)"<>]+))\)/g, (m, t, web, design) => (web ? `<a href="${web}" data-href="${web}">${t}</a>` : `<a href="#" data-dlink="${design}">${t}</a>`));
    const around = (ls) => (ls.length ? md(ls.join('\n')) : '');
    return b.split(/\n{2,}/).map((para) => {
      const lines = para.split('\n').filter((l) => l.trim());
      if (!lines.length) return '';
      // "> words": quoted, with any lines around them rendered as usual.
      const QUOTE = /^\s{0,3}>(?=[\s>]|$)\s?/, q = lines.findIndex((l) => QUOTE.test(l));
      if (q >= 0) {
        let end = q + 1;
        while (end < lines.length && QUOTE.test(lines[end])) end++;
        return around(lines.slice(0, q)) + `<blockquote>${around(lines.slice(q, end).map((l) => l.replace(QUOTE, '')))}</blockquote>` + around(lines.slice(end));
      }
      // Tables, with any lines around them rendered as usual.
      const t = lines.findIndex((l, j) => TABLE_ROW.test(l) && lines[j + 1] && TABLE_SEP.test(lines[j + 1]));
      if (t >= 0) {
        let end = t + 2;
        while (end < lines.length && TABLE_ROW.test(lines[end])) end++;
        return around(lines.slice(0, t)) + mdTable(lines.slice(t, end), inline) + around(lines.slice(end));
      }
      // An indented line under an item is the rest of it.
      const ITEM = /^\s*([-*]|\d+\.)\s+/;
      for (let j = 1; j < lines.length; j++) if (ITEM.test(lines[j - 1]) && /^\s{2,}/.test(lines[j]) && !ITEM.test(lines[j])) { lines[j - 1] += ' ' + lines[j].trim(); lines.splice(j--, 1); }
      if (lines.every((l) => ITEM.test(l))) {
        const ol = /^\s*\d+\./.test(lines[0]);
        const from = ol ? Number(/\d+/.exec(lines[0])[0]) : 1; // numbered as written: a list may go on from an earlier one
        return `<${ol ? 'ol' : 'ul'}${from !== 1 ? ` start="${from}"` : ''}>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`;
      }
      // A list right under its line of text, with no blank line between (not a year or a signature).
      const li = lines.findIndex((l) => ITEM.test(l));
      if (li > 0 && lines.slice(li).every((l) => ITEM.test(l)) && /^\s*([-*]|1\.)\s/.test(lines[li]) && (lines.length - li > 1 || /[:*]\s*$/.test(lines[li - 1]))) return md(lines.slice(0, li).join('\n')) + md(lines.slice(li).join('\n'));
      if (/^#{1,4}\s/.test(lines[0])) return `<p><b>${inline(lines[0].replace(/^#+\s*/, ''))}</b>${lines.length > 1 ? '<br>' + lines.slice(1).map(inline).join('<br>') : ''}</p>`;
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    }).join('');
  }).join('');
}
if (typeof module !== 'undefined') module.exports = { esc, md };
