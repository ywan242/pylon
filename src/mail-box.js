'use strict';
// Mail that comes in at an address the agents manage (billing@shop.com), for the codes and links that confirm a sign-up, as
// src/email.js finds them in the user's own mail. Any connection can be where it arrives: its connection.json says for which
// addresses ("mail": ["shop.com", "one@other.com"]), and its function `mail` reads it. Pylon runs that itself, only reading,
// so the agent sees neither the code nor the link.
//   mail               what came in lately, as JSON: [{ id, title, from, to, at }]. One with "forged": true is left alone.
//   mail read <id>     one mail: its lines (From: …), an empty line, its text or HTML
const path = require('path');
const { execFile } = require('child_process');
const { parseOut, errorOf, python } = require('./dash-run');
const { own } = require('./python-own');
const BELT = require('./seatbelt');
const ORDER = require('./memory-order');

const RUN_MS = 60000, MAX_OUT = 4 * 1024 * 1024;
const PLACE = /^(?:[^\s@,;<>"]+@)?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
// What connection.json says, as it's kept: addresses, and domains for all there.
const placesOf = (l) => [...new Set((Array.isArray(l) ? l : typeof l === 'string' ? [l] : []).map((x) => String(x).trim().toLowerCase().replace(/^@/, '')).filter((x) => x.length < 255 && PLACE.test(x)))].slice(0, 20);
const takes = (conn, address) => (conn.mail || []).some((p) => (p.includes('@') ? p === address : address.endsWith('@' + p)));

/* ---------- Reading what the function prints ---------- */
const adr = (s) => (/<([^<>\s]+@[^<>\s]+)>\s*$/.exec(s) || /([^\s<>,;"]+@[^\s<>,;"]+)/.exec(s) || [])[1] || '';
function listOf(data, to) {
  const l = Array.isArray(data) ? data : (data && data.items) || [];
  return l.filter((x) => x && x.id && !x.forged && [...String(x.to || '').toLowerCase().matchAll(/[^\s<>,;"]+@[^\s<>,;"]+/g)].some((m) => m[0] === to)).map((x) => {
    const from = String(x.from || ''), a = adr(from);
    return { id: String(x.id), at: typeof x.at === 'number' ? x.at : Date.parse(x.at) || 0, title: String(x.title || ''), summary: '', from: a.toLowerCase(), name: a && from.includes('<') ? from.slice(0, from.lastIndexOf('<')).replace(/"/g, '').trim() : '' };
  });
}
const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '', shy: '' };
const signs = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, k) => { if (k[0] !== '#') return k.toLowerCase() in SIGNS ? SIGNS[k.toLowerCase()] : m; try { return String.fromCodePoint(/^#x/i.test(k) ? parseInt(k.slice(2), 16) : +k.slice(1)); } catch (e) { return ' '; } });
// → { text, links: [{ href, text }] }, as a page would show it. (No part looks past the next tag for its end, and what isn't closed
// ends with the mail: one full of open tags would hold Pylon up.)
function readOf(out) {
  const s = String(out || '').replace(/\r/g, ''), cut = /^(?:[\w-]+:.*\n|[ \t]+\S.*\n)+\n/.exec(s), body = cut ? s.slice(cut[0].length) : s;
  if (/<(?:html|body|table|div|p|a|br)\b[^<>]*>/i.test(body)) {
    const html = body.replace(/<!--[\s\S]*?(?:-->|$)|<(style|script|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ');
    const words = (x) => signs(x.replace(/<img\b[^<>]*?\salt\s*=\s*["']([^"'<>]*)["'][^<>]*>/gi, ' $1 ').replace(/<br\b[^<>]*>|<\/(?:p|div|tr|td|h\d|li|table)\s*>/gi, '\n').replace(/<[^<>]+>/g, '')).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();
    return { text: words(html).slice(0, 20000), links: [...html.matchAll(/<a\b[^<>]*?[\s"']href\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')[^<>]*>((?:(?!<\/?a\b)[\s\S])*)/gi)].slice(0, 200).map((m) => ({ href: signs(m[1] || m[2] || '').trim(), text: words(m[3]).replace(/\s+/g, ' ').slice(0, 200) })) };
  }
  // Plain: a link's words are those before it, on its line or the one above.
  const links = [], lines = body.split('\n');
  let said = '';
  for (const l of lines) {
    let at = 0;
    for (const m of l.matchAll(/https?:\/\/[^\s<>"'\])]+/g)) {
      const before = l.slice(at, m.index).replace(/[\s[(<:]+$/, '').trim();
      links.push({ href: m[0].replace(/[.,;!]+$/, ''), text: (before || said).split(/[.!?]\s/).pop().slice(-120) });
      at = m.index + m[0].length;
    }
    if (at) said = ''; else if (l.trim()) said = l.trim();
  }
  return { text: body.slice(0, 20000), links: links.slice(0, 200) };
}

// o: conns, usable(conn, ctx), run (pylon.tileRun), fnList, wsOf(ctx), box(ws, ctx): what the script can't reach
function makeBoxes(o) {
  const all = (ctx) => o.conns.list().filter((c) => (c.mail || []).length && o.usable(c, ctx));
  // Where mail to this address arrives, or null. One that names the address itself goes first.
  const of = (address, ctx) => { const l = all(ctx).filter((c) => takes(c, address)); return l.find((c) => c.mail.includes(address)) || l[0] || null; };
  async function call(conn, args, ctx, since) {
    const f = o.fnList(conn).find((x) => x.name === 'mail');
    if (!f) throw new Error(`${conn.name} has no function “mail” to read it with (pyl memo help).`);
    const ext = path.extname(f.file), bin = ext === '.py' ? python() : ext === '.sh' ? '/bin/bash' : process.execPath;
    if (!bin) throw new Error(`python3 isn’t on this ${process.platform === 'linux' ? 'server' : 'Mac'}.`);
    const r = o.run([conn.id], `mail (${conn.name}'s function)`, 'Pylon', { task: ctx.task || '' }, true);
    try {
      const env = Object.assign({ PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin', HOME: require('os').homedir(), LANG: 'en_US.UTF-8', PYL_SINCE: String(since || 0) }, r.env, bin === process.execPath ? { ELECTRON_RUN_AS_NODE: '1' } : {});
      const out = await new Promise((res) => execFile(...ORDER.command(BELT.wrap(bin, ext === '.py' ? own(f.file, args) : [f.file, ...args], o.box(o.wsOf(ctx), ctx))), { cwd: path.dirname(f.file), env, timeout: RUN_MS, maxBuffer: MAX_OUT, killSignal: 'SIGKILL' }, (e, stdout, stderr) => res({ e, stdout: String(stdout || ''), stderr: String(stderr || '') })));
      const used = r.end() || {};
      if (used.out) throw new Error(`${conn.name} needs the user to sign in.`);
      if (out.e) throw new Error(out.e.killed ? 'It took over a minute.' : errorOf(out.stderr) || 'It ended with an error.');
      return out.stdout;
    } finally { r.end(); }
  }
  // As src/email.js reads a mailbox: what's new in it, and one of them.
  const source = (conn, to, ctx) => ({ key: conn.id + ':', feed: async (since) => listOf(parseOut(await call(conn, [], ctx, since)), to), open: async (id) => readOf(await call(conn, ['read', id], ctx)) });
  return { all, of, source };
}

module.exports = { makeBoxes, placesOf, takes, listOf, readOf };
