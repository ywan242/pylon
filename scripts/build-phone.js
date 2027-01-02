'use strict';
// Puts Pylon on the phone's script together: phone/*.js and src/link.js into relay/phone/app.js, with
// ui/pages/family.css beside it. Both are kept in the repo, so neither Pylon nor the relay needs any of this to run.
// (buffer 5.7.1, the one in Pylon's own node_modules, which goes first: a newer one gives another app.js.)
//   npm i --prefix <folder> esbuild buffer@5.7.1 events fflate @noble/curves @noble/ciphers @noble/hashes
//   node scripts/build-phone.js <folder>
const path = require('path');
const root = path.join(__dirname, '..'), mods = path.join(path.resolve(process.argv[2] || '.'), 'node_modules'), here = (f) => path.join(root, 'phone', f);
require(path.join(mods, 'esbuild')).buildSync({
  entryPoints: [here(process.argv[3] || 'app.js')], outfile: process.argv[4] ? path.resolve(process.argv[4]) : path.join(root, 'relay', 'phone', 'app.js'),
  bundle: true, format: 'iife', target: 'safari16.4', minify: !process.argv[4], legalComments: 'inline', nodePaths: [mods], inject: [here('globals.js')], logLevel: 'warning',
  alias: { crypto: here('shim-crypto.js'), zlib: here('shim-zlib.js'), os: here('shim-none.js'), child_process: here('shim-none.js'), events: path.join(mods, 'events') },
});
// What its messages and cards look like is the Mac's own file: kept beside the page, as the relay serves it.
if (!process.argv[4]) require('fs').copyFileSync(path.join(root, 'ui', 'pages', 'family.css'), path.join(root, 'relay', 'phone', 'family.css'));
