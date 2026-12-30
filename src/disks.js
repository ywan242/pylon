'use strict';
// The external disks plugged in now, for Claude Code's sandbox, which writes only where it's told (run-main.js, newRunner).
// The user, 24 Dec 2026: every agent may write on all external disks, as in the home folder. Not those: a volume of
// this Mac's own disk (Recovery), a server's folder, one that can't be written, a Time Machine backup.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const LINE = /^(\S+) on (.+) \(([^()]*)\)$/;
const diskOf = (dev) => (/^\/dev\/(disk\d+)/.exec(dev) || [])[1] || '';
// said: what /sbin/mount prints. → folders in /Volumes
function externalOf(said) {
  const all = String(said).split('\n').map((l) => LINE.exec(l)).filter(Boolean).map(([, dev, at, how]) => ({ disk: diskOf(dev), at, how: how.split(', ') }));
  const own = new Set(all.filter((x) => x.at === '/' || x.at.startsWith('/System/Volumes/')).map((x) => x.disk));
  if (!own.size) return []; // which is this Mac's own isn't known
  return all.filter((x) => x.disk && !own.has(x.disk) && /^\/Volumes\/[^/]+$/.test(x.at) && x.how.includes('local') && !x.how.includes('read-only')).map((x) => x.at);
}
// A backup's own files; one that may not be looked for counts as there.
const there = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return e.code !== 'ENOENT'; } };
const isBackup = (d) => ['Backups.backupdb', 'backup_manifest.plist', '.com.apple.timemachine.supported'].some((n) => there(path.join(d, n)));
// Looked for once for as long as the same disks are there: a sleeping one takes seconds to answer.
// (A disk with [ ] in its name can't be written: Claude Code reads those as a pattern.)
let was = '', found = [];
function external() {
  let said;
  try { said = execFileSync('/sbin/mount', { encoding: 'utf8', timeout: 2000 }); } catch (e) { return []; }
  if (said !== was) { found = externalOf(said).filter((d) => !isBackup(d)); was = said; }
  return found.slice();
}
module.exports = { external, externalOf };
