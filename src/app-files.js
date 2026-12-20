'use strict';
// The files that make an app (docs/APPS.md), for sharing it and for the catalog: which they are, a hash of
// them, and a copy of them before another version takes their place.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SKIP = new Set(['data', 'assets']); // at its top: its data, and big files


// The files that make an app (not its data, not Pylon's records): their paths and a hash of them.
function appFiles(dir) {
  const out = [];
  const walk = (d, rel) => {
    let es = [];
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of es.sort((a, b) => a.name.localeCompare(b.name))) {
      if ((!rel && SKIP.has(e.name)) || e.name.startsWith('.')) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) out.push(r);
    }
  };
  walk(dir, '');
  return out;
}
function hashOf(dir) {
  const h = crypto.createHash('sha256');
  for (const r of appFiles(dir)) { h.update(r + '\0'); try { h.update(fs.readFileSync(path.join(dir, r))); } catch (e) { /* gone */ } h.update('\0'); }
  return h.digest('hex').slice(0, 16);
}

// A copy of an app's files as they are, before another version takes their place: in its .pylon
// folder, which versions leave alone. Returns where, from the app's folder.
function keepCopy(dir, v) {
  const rel = path.join('.pylon', `before-v${v || 'next'}`), to = path.join(dir, rel);
  fs.rmSync(to, { recursive: true, force: true });
  for (const r of appFiles(dir)) { fs.mkdirSync(path.dirname(path.join(to, r)), { recursive: true }); fs.copyFileSync(path.join(dir, r), path.join(to, r)); }
  return rel;
}

module.exports = { hashOf, appFiles, keepCopy };
