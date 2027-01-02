'use strict';
// Antigravity's own project (agy 1.6.7, all of it run): every conversation is in one, and what the person lets agy do without
// asking is kept there (~/.gemini/config/projects/<id>.json), so that's closed to agents, also in agy's own box (home-closed.js).
// A turn only reads it, but one that isn't there it makes, and ends when it can't. `agy models` makes it too, signed in or
// not, also the one its pointer names: so Pylon runs that first, outside. It writes no file of agy's itself.
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECTS = '.gemini/config/projects', POINTER = '.gemini/antigravity-cli/cache/default_project_id.txt';

function there() {
  let id = 'default-cli-project';
  try { id = fs.readFileSync(path.join(os.homedir(), POINTER), 'utf8').trim() || id; } catch (e) { /* none: agy takes this one */ }
  return fs.existsSync(path.join(os.homedir(), PROJECTS, id + '.json'));
}
// Before a turn. models(): runs `agy models`. Still not there after it: those two stay open in that turn's box, or it would end.
async function make(models) { if (!there()) await models(); return there(); }

module.exports = { PROJECTS, POINTER, there, make };
