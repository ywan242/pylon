'use strict';
// What comes out of maker.js's box on a Mac. The helper may write in its AI's own folder (~/.codex, ~/.gemini), so it could
// put a link there in place of its picture, or of a folder on the way to it. So a picture is opened with no link allowed
// anywhere in its path, and what's saved is what was read from that one opening, whatever is put there after. (On a server: maker-linux.js.)
const fs = require('fs');
const os = require('os');
const path = require('path');

const O = fs.constants, NO_LINKS = 0x20000000, WHOLE = 64e6; // NO_LINKS: macOS's O_NOFOLLOW_ANY, which Node has no name for
// file, when it really lies in root (where that really was before the helper began): its bytes, else null.
function read(file, root) {
  if (!path.normalize(file).startsWith(root + path.sep)) return null;
  let fd;
  try { fd = fs.openSync(file, O.O_RDONLY | O.O_NONBLOCK | NO_LINKS); } catch (e) { return null; }
  try {
    const s = fs.fstatSync(fd);
    return s.isFile() && s.nlink === 1 && s.size <= WHOLE ? fs.readFileSync(fd) : null; // (nlink: a file that has another name elsewhere)
  } catch (e) { return null; } finally { fs.closeSync(fd); }
}
// { home, picture, end } for one run: home is where its AI keeps what it makes; picture(file) a copy in a folder of
// Pylon's own, which the helper never hears of ('': it isn't there); end() takes the copy away.
function out(home) {
  let own = '';
  const end = () => { if (own) fs.rmSync(own, { recursive: true, force: true }); own = ''; };
  const picture = (file) => {
    const b = read(file, home);
    if (!b) return '';
    own = own || fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-made-'));
    const to = path.join(own, `picture${path.extname(file)}`);
    fs.writeFileSync(to, b, { mode: 0o600 });
    return to;
  };
  return { home, picture, end };
}
module.exports = { out };
