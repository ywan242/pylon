'use strict';
// Pylon starts here, then runs main.js. After an update from Improve Pylon (src/improve.js) it
// watches the start: if main.js doesn't load, throws while starting, or Pylon closes before it's
// up twice in a row, it undoes the update (git revert, pushed too), leaves a note for the Improve
// Pylon task and reopens on the version before. Improve Pylon never changes this file.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const ROOT = (() => { try { return fs.realpathSync(path.join(__dirname, '..')); } catch (e) { return path.join(__dirname, '..'); } })();
const DATA = process.env.PYLON_DATA_DIR || path.join(app.getPath('appData'), 'Pylon');
const MARK = path.join(DATA, 'pylon-update.json');
const FAILED = path.join(DATA, 'pylon-update-failed.json');
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };

let mark = read(MARK);
let going = false;
function goBack(why) {
  if (going) return;
  going = true;
  const env = Object.assign({}, process.env, { PATH: `${process.env.PATH || ''}:/usr/bin:/usr/local/bin:/opt/homebrew/bin`, GIT_TERMINAL_PROMPT: '0' });
  const g = (args, ms) => execFileSync('git', args, { cwd: ROOT, env, timeout: ms || 30000, stdio: 'pipe' });
  let how = 'reverted';
  try { g(['revert', '--no-edit', `${mark.from}..${mark.to}`]); } catch (e) {
    try { g(['revert', '--abort']); } catch (x) { /* none going */ }
    try { g(['reset', '--hard', mark.from]); how = 'reset'; } catch (x) { how = 'failed'; }
  }
  let pushed = false;
  if (how === 'reverted') { try { g(['push', 'origin', 'HEAD'], 60000); pushed = true; } catch (e) { /* offline */ } }
  try { fs.writeFileSync(FAILED, JSON.stringify(Object.assign({}, mark, { why: String(why).slice(0, 4000), how, pushedBack: pushed, at: Date.now() }), null, 1)); } catch (e) { /* */ }
  try { fs.unlinkSync(MARK); } catch (e) { /* */ }
  if (how !== 'failed') app.relaunch();
  app.exit(1);
}
if (mark) {
  mark.tries = (mark.tries || 0) + 1;
  if (mark.tries > 1) goBack('Pylon closed before it finished starting with this update.');
  else { try { fs.writeFileSync(MARK, JSON.stringify(mark, null, 1)); } catch (e) { /* */ } }
}
const onCrash = (e) => { if (mark) goBack(e && e.stack ? e.stack : String(e)); };
if (mark && !going) process.on('uncaughtException', onCrash);
// main.js calls this once Pylon has been up a while: the update stands. Returns it, if there was one.
global.pylonStarted = () => {
  const m = mark;
  if (m) { try { fs.unlinkSync(MARK); } catch (e) { /* */ } process.removeListener('uncaughtException', onCrash); mark = null; }
  return m;
};
if (!going) {
  try { require('./main.js'); } catch (e) { if (mark) goBack(e && e.stack ? e.stack : String(e)); else throw e; }
}
