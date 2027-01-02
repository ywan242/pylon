'use strict';
// Pylon's icon as SVG for a page's head, without its shadow: the first page, and the one in the browser after signing in.
const fs = require('fs');
const path = require('path');
module.exports = () => fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/width="1024" height="1024"/, 'width="44" height="44"').replace('viewBox="0 0 1024 1024"', 'viewBox="100 100 824 824"').replace(/ filter="url\(#shadow\)"/, '');
