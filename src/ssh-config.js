'use strict';
// What the user's own SSH config (~/.ssh/config, and the files it includes) says about a host.
// People name hosts there by alias ("Host my-strategy-1", with HostName 203.0.113.10
// and the key in IdentityFile), but a Pylon connection is the address itself, which no alias
// matches, so ssh would offer no key. This finds the entry by its HostName (or a Host that is the
// address), for the key and the user.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const tilde = (p) => String(p || '').replace(/^~(?=$|\/)/, HOME);

// The config's Host blocks, includes followed (relative ones are under ~/.ssh), Match blocks skipped.
function blocks(file, depth, out) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return out; }
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const m = /^(\S+?)\s*(?:=\s*|\s+)(.+)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim().replace(/^"(.*)"$/, '$1');
    if (key === 'include' && depth < 5) {
      for (const pat of val.split(/\s+/)) {
        const full = tilde(pat).startsWith('/') ? tilde(pat) : path.join(HOME, '.ssh', pat);
        for (const f of expand(full)) blocks(f, depth + 1, out);
      }
      continue;
    }
    if (key === 'host') { cur = { patterns: val.split(/\s+/), opts: {} }; out.push(cur); continue; }
    if (key === 'match') { cur = null; continue; }
    if (cur && !(key in cur.opts)) cur.opts[key] = val; // first value wins, as in ssh
  }
  return out;
}
// A path with * or ? in its file name (config.d/*).
function expand(p) {
  if (!/[*?]/.test(path.basename(p))) return [p];
  const dir = path.dirname(p);
  const re = new RegExp('^' + path.basename(p).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
  try { return fs.readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => path.join(dir, f)); } catch (e) { return []; }
}

// { key, user, alias } for a host (and user, when the connection has one), or null.
function lookup(host, user) {
  const h = String(host || '').toLowerCase();
  if (!h) return null;
  const all = blocks(path.join(HOME, '.ssh', 'config'), 0, []);
  const fits = all.filter((b) => !b.patterns.some((p) => /[*?!]/.test(p)) && (
    String(b.opts.hostname || '').toLowerCase() === h || (!b.opts.hostname && b.patterns.some((p) => p.toLowerCase() === h))));
  const best = fits.find((b) => b.opts.identityfile && (!user || !b.opts.user || b.opts.user === user)) || fits[0];
  if (!best) return null;
  const key = best.opts.identityfile ? tilde(best.opts.identityfile) : '';
  return { key: key && fs.existsSync(key) ? key : '', user: best.opts.user || '', alias: best.patterns[0] };
}

module.exports = { lookup };
