'use strict';
// The external disks plugged in now, for Claude Code's sandbox, which writes only where it's told (main.js, newRunner).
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
const isBackup = (d) => ['Backups.backupdb', 'backup_manifest.plist', '.com.apple.timemachine.supported'].some((n) => fs.existsSync(path.join(d, n)));
function external() {
  try { return externalOf(execFileSync('/sbin/mount', { encoding: 'utf8', timeout: 2000 })).filter((d) => !isBackup(d)); } catch (e) { return []; }
}
module.exports = { external, externalOf };
