'use strict';
// The pictures Pylon takes for agents (a page, a note, a design, a video) go in one folder of its own
// data, and are copied from there to where the agent can see them. shotFile gives the path for a new
// one and clears out the old: the last 40 stay, and all of the last hour, as one design can take more
// than 40 and each is still to be copied.
const fs = require('fs');
const path = require('path');

const KEEP = 40, YOUNG = 3600e3;

function tidy(dir, now = Date.now()) {
  const all = [];
  for (const n of fs.readdirSync(dir)) {
    if (!/\.(png|jpe?g)$/i.test(n)) continue;
    try { all.push([path.join(dir, n), fs.statSync(path.join(dir, n)).mtimeMs]); } catch (e) { /* gone meanwhile */ }
  }
  all.sort((a, b) => b[1] - a[1]);
  for (const [f, at] of all.slice(KEEP)) if (now - at > YOUNG) fs.rmSync(f, { force: true });
}

function shotFile(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  try { tidy(dir); } catch (e) { /* the picture matters more */ }
  return path.join(dir, name);
}

module.exports = { shotFile, tidy };
