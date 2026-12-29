'use strict';
// Which git to use. The Mac's own when it has one (Apple's developer tools, Homebrew); else the one
// that ships in Pylon (vendor/git, from scripts/get-git.sh). On a Mac without the tools, /usr/bin/git
// is only a stand-in that opens Apple's installer: never run it to find out.
const fs = require('fs');
const path = require('path');

const OWN = path.join(__dirname, '..', 'vendor', 'git', 'cmd');
const hasOwn = () => { try { fs.accessSync(path.join(OWN, 'git'), fs.constants.X_OK); return true; } catch (e) { return false; } };
const TOOLS = ['/Library/Developer/CommandLineTools/usr/bin/git', '/Applications/Xcode.app/Contents/Developer/usr/bin/git'];
const there = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch (e) { return false; } };
// Apple's tools, wherever they were put (xcode-select's link).
const linked = () => { try { return [path.join(fs.readlinkSync('/var/db/xcode_select_link'), 'usr/bin/git')]; } catch (e) { return []; } };
const apple = () => TOOLS.concat(linked()).some(there);
// The Mac's git in a PATH; '' when there's none but the stand-in.
function onMac(PATH) {
  for (const d of String(PATH || '').split(':')) {
    if (!d || d === OWN || !path.isAbsolute(d)) continue;
    const f = path.join(d, 'git');
    if (there(f) && (d !== '/usr/bin' || process.platform !== 'darwin' || apple())) return f;
  }
  return '';
}
// The PATH agents and terminals get: Pylon's git first, only where the Mac has none.
const withGit = (PATH) => (onMac(PATH) || !hasOwn() ? PATH : `${OWN}:${PATH}`);
// The program to run for Pylon's own use; '' when there's none at all. Apple's is started itself, not by its
// stand-in: that one looks it up each time and keeps what it found in a temporary file, closed to git's sandbox.
const real = (f) => (f !== '/usr/bin/git' ? f : TOOLS.concat(linked()).find(there) || f);
const find = (PATH) => real(onMac(PATH)) || (hasOwn() ? path.join(OWN, 'git') : '');
// The one in Pylon, where there's one: new enough to join copies of a project (merge-tree, git 2.38), which the Mac's may not be.
const own = () => (hasOwn() ? path.join(OWN, 'git') : '');
module.exports = { find, own, withGit, onMac, OWN };
