'use strict';
// What Pylon remembers for you, one file per workspace: ~/Pylon/<Workspace>/Memory.md. Your
// preferences, how you like results, facts that help later tasks. Every task in the workspace gets
// it and edits it directly, as it would any file; agents connected over MCP read and add to it
// with memory_read and memory_add. Notes for one site go under a heading with its host
// (## github.com); the rest under ## Everything, or anywhere above the first site.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const hostOf = (s) => {
  const v = String(s || '').trim().toLowerCase();
  if (!v || v === 'all' || v === '*' || v === 'everything') return 'all';
  try { return new URL(/^[a-z]+:\/\//.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
};
const HEAD = '# Memory\n\nWhat Pylon remembers in this workspace: your preferences, how you like results, facts that help later tasks. Every task here reads it, and keeps it up to date. Notes for one site go under its own heading (## github.com).\n\n## Everything\n';
const idOf = (scope, text) => 'm' + crypto.createHash('sha1').update(scope + '\n' + text).digest('hex').slice(0, 6);

class Memory {
  constructor(file) { this.file = file; }

  read() { try { return fs.readFileSync(this.file, 'utf8'); } catch (e) { return ''; } }
  write(s) { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, s); }
  ensure() { if (!fs.existsSync(this.file)) this.write(HEAD); return this.file; }

  // Its lines as notes: { id, scope, text }. A site's heading is a host (has a dot); any other
  // heading (Everything, Preferences…) is for everything.
  list() {
    const out = [];
    let scope = 'all';
    for (const raw of this.read().split('\n')) {
      const h = raw.match(/^#{2,3}\s+(.+?)\s*$/);
      if (h) { const v = h[1].trim().toLowerCase(); scope = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? hostOf(v) : 'all'; continue; }
      const m = raw.match(/^\s*[-*]\s+(.+?)\s*$/);
      if (m) out.push({ id: idOf(scope, m[1]), scope, text: m[1] });
    }
    return out;
  }

  // The notes for everything, and for this host and the sites it belongs to (mail.example.com
  // also gets example.com's).
  forHost(host) {
    const h = hostOf(host);
    const L = this.list();
    return { all: L.filter((m) => m.scope === 'all'), site: h && h !== 'all' ? L.filter((m) => m.scope !== 'all' && (h === m.scope || h.endsWith('.' + m.scope))) : [], host: h };
  }
  sites() { return Array.from(new Set(this.list().filter((m) => m.scope !== 'all').map((m) => m.scope))).sort(); }

  add(scope, text) {
    const s = hostOf(scope);
    const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
    if (!s) throw new Error(`“${scope}” isn’t a site. Give a host like github.com, or leave it out for everything.`);
    if (!t) throw new Error('Nothing to remember.');
    const same = this.list().find((m) => m.scope === s && m.text.toLowerCase() === t.toLowerCase());
    if (same) return same;
    this.ensure();
    const lines = this.read().replace(/\s+$/, '').split('\n');
    const want = s === 'all' ? null : s;
    // Under its heading: the last line of that section; a site without one gets a heading at the end.
    let at = -1, cur = 'all';
    for (let i = 0; i < lines.length; i++) {
      const h = lines[i].match(/^#{2,3}\s+(.+?)\s*$/);
      if (h) { const v = h[1].trim().toLowerCase(); cur = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? hostOf(v) : 'all'; if ((want || 'all') === cur) at = i; continue; }
      if ((want || 'all') === cur && lines[i].trim()) at = i;
    }
    if (at < 0) lines.push('', `## ${want || 'Everything'}`, `- ${t}`);
    else lines.splice(at + 1, 0, `- ${t}`);
    this.write(lines.join('\n') + '\n');
    return { id: idOf(s, t), scope: s, text: t };
  }

  remove(id) {
    const m = this.list().find((x) => x.id === id);
    if (!m) throw new Error('No memory ' + id);
    const lines = this.read().split('\n');
    const i = lines.findIndex((l) => { const x = l.match(/^\s*[-*]\s+(.+?)\s*$/); return x && x[1] === m.text; });
    if (i >= 0) lines.splice(i, 1);
    this.write(lines.join('\n'));
    return true;
  }

  // As text for an agent. Empty when there is nothing.
  text(host, withIds) {
    const { all, site, host: h } = this.forHost(host);
    const line = (m) => `- ${m.text}${withIds ? ` (${m.id})` : ''}`;
    const parts = [];
    if (all.length) parts.push('For everything:\n' + all.map(line).join('\n'));
    if (site.length) parts.push(`For ${h}:\n` + site.map(line).join('\n'));
    return parts.join('\n\n');
  }
}

// The memory there was before, one list in Pylon's data folder (memory.json), as Markdown for a
// workspace's file: kept as it was, under the same headings.
function oldMemory(dataDir) {
  const f = path.join(dataDir, 'memory.json');
  let items = [];
  try { items = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; }
  if (!Array.isArray(items) || !items.length) return { file: f, md: '' };
  const all = items.filter((m) => m.scope === 'all');
  const sites = Array.from(new Set(items.filter((m) => m.scope !== 'all').map((m) => m.scope))).sort();
  const out = [];
  if (all.length) out.push('## Everything', ...all.map((m) => '- ' + m.text));
  for (const s of sites) out.push('', '## ' + s, ...items.filter((m) => m.scope === s).map((m) => '- ' + m.text));
  return { file: f, md: out.join('\n') + '\n' };
}
// Each workspace starts from it; memory.json is then renamed, not deleted.
function moveOld(dataDir, files) {
  const o = oldMemory(dataDir);
  if (!o) return;
  for (const f of files) {
    const m = new Memory(f);
    if (!o.md) continue;
    const now = m.read();
    m.write(now ? now.replace(/\s+$/, '') + '\n\n' + o.md : HEAD.replace(/## Everything\n$/, '') + o.md.replace(/^\n/, ''));
  }
  try { fs.renameSync(o.file, o.file + '.moved'); } catch (e) { /* kept */ }
}

// What an agent is given of a memory: all of it, or, once it's long, its top (what always holds) and its
// newest lines, saying what's left out and how to make it fit again.
const TOP = 6000, NEW = 14000;
function given(text, file) {
  const s = String(text || '').trim();
  if (s.length <= TOP + NEW) return s;
  const a = s.slice(0, s.lastIndexOf('\n', TOP) > TOP / 2 ? s.lastIndexOf('\n', TOP) : TOP);
  const from = s.length - NEW, nl = s.indexOf('\n', from), b = s.slice(nl > 0 && nl < from + NEW / 2 ? nl + 1 : from);
  return `${a}\n\n[… ${s.length - a.length - b.length} characters in between are left out here: they're in the file. It has grown too long to be given whole. When your current job allows, tidy it: what still holds at the top, in short; the rest moved to “Memory archive.md” beside it, not deleted.]\n\n${b}`;
}

module.exports = { given, Memory, hostOf, moveOld, HEAD };
