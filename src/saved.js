'use strict';
// A file another program makes (ImageMagick, pandoc, sips), put where it's wanted. That program knows nothing of guard.js,
// so a link an agent puts there while it works took it to a file that's closed to the agent. So it writes in a folder of
// Pylon's own (maker-place.js), and Pylon puts it in its place, which the guard looks after.
// make(file) makes it, and throws when it couldn't; fresh: nothing is there yet, and what is there by then (a link to
// nothing, too) isn't written over. → what make gave, once it's in its place.
const fs = require('fs');
const path = require('path');
const PLACE = require('./maker-place');

function saved(to, make, fresh) {
  const dir = PLACE.shut('saved-'), f = path.join(dir, 'made' + path.extname(to));
  const put = (r) => { fs.copyFileSync(f, to, fresh ? fs.constants.COPYFILE_EXCL : 0); return r; };
  let r;
  try { r = make(f); if (!r || !r.then) return put(r); } finally { if (!r || !r.then) PLACE.gone(dir); }
  return r.then(put).finally(() => PLACE.gone(dir));
}
module.exports = { saved };
