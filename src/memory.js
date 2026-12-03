'use strict';
// What the browser remembers for you: notes for everything, and notes for one site. It belongs to
// the browser, not to an agent, so switching from Claude Code to Codex keeps it. Every agent gets
// it: requests from the browser carry it, and connected agents read it with memory_read.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const hostOf = (s) => {
  const v = String(s || '').trim().toLowerCase();
  if (!v || v === 'all' || v === '*') return 'all';
  try { return new URL(/^[a-z]+:\/\//.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
};

class Memory {
  constructor(dir) {
    this.file = path.join(dir, 'memory.json');
    try { this.items = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { this.items = []; }
  }

  save() { fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2), { mode: 0o600 }); }

  list() { return this.items.slice().sort((a, b) => a.at - b.at); }

  // The notes for everything, and for this host and the sites it belongs to (mail.example.com
  // also gets example.com's).
  forHost(host) {
    const h = hostOf(host);
    const all = this.list().filter((m) => m.scope === 'all');
    const site = h && h !== 'all' ? this.list().filter((m) => m.scope !== 'all' && (h === m.scope || h.endsWith('.' + m.scope))) : [];
    return { all, site, host: h };
  }

  sites() { return Array.from(new Set(this.items.filter((m) => m.scope !== 'all').map((m) => m.scope))).sort(); }

  add(scope, text, by) {
    const s = hostOf(scope);
    const t = String(text || '').trim().slice(0, 2000);
    if (!s) throw new Error(`“${scope}” isn’t a site. Give a host like github.com, or leave it out for everything.`);
    if (!t) throw new Error('Nothing to remember.');
    const same = this.items.find((m) => m.scope === s && m.text.toLowerCase() === t.toLowerCase());
    if (same) return same;
    const m = { id: 'm' + crypto.randomBytes(3).toString('hex'), scope: s, text: t, by: String(by || 'you').slice(0, 40), at: Date.now() };
    this.items.push(m);
    this.save();
    return m;
  }

  update(id, text) {
    const m = this.items.find((x) => x.id === id);
    if (!m) throw new Error('No memory ' + id);
    const t = String(text || '').trim().slice(0, 2000);
    if (!t) return this.remove(id);
    m.text = t; m.at = Date.now();
    this.save();
    return m;
  }

  remove(id) {
    const n = this.items.length;
    this.items = this.items.filter((x) => x.id !== id);
    if (this.items.length === n) throw new Error('No memory ' + id);
    this.save();
    return true;
  }

  clear(scope) { this.items = scope ? this.items.filter((m) => m.scope !== scope) : []; this.save(); }

  // As text for an agent. Empty when there is nothing.
  text(host, withIds) {
    const { all, site, host: h } = this.forHost(host);
    const line = (m) => `- ${m.text}${withIds ? ` (${m.id})` : ''}`;
    const parts = [];
    if (all.length) parts.push('For everything:\n' + all.map(line).join('\n'));
    if (site.length) parts.push(`For ${h}:\n` + site.map(line).join('\n'));
    return parts.join('\n\n');
  }

  markdown() {
    const out = ['# Memory', ''];
    const all = this.items.filter((m) => m.scope === 'all');
    if (all.length) out.push('## Everything', ...all.map((m) => '- ' + m.text), '');
    for (const s of this.sites()) out.push('## ' + s, ...this.items.filter((m) => m.scope === s).map((m) => '- ' + m.text), '');
    return out.join('\n');
  }
}

module.exports = { Memory, hostOf };
