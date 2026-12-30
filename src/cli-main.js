'use strict';
const { findClaude } = require('./claude');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app } = require('electron');
const { commandList } = require('./pylon');
const USE = require('./usage');
// Handed in (main.js, give):
//   ai-main: agentStatus
//   ground: PYL_BIN pushState
//   main: settings setup
let PYL_BIN, pushState, agentStatus, settings, setup;
function take(o) {
  ({ PYL_BIN = PYL_BIN, pushState = pushState, agentStatus = agentStatus, settings = settings, setup = setup } = o);
}

/* ---------- The command line ---------- */
const AGENT_SNIPPET = `## Websites, APIs and servers behind a sign-in

Use the \`pyl\` command for them (\`pyl help\` is a short map; each area's details: \`pyl <area> help\`, like \`pyl web help\`). It keeps the sign-ins: never ask for passwords, tokens or keys.
- Read a connection's memo before you use it: \`pyl memo <connection>\`. Add what you learn as you go, and fix what's out of date.
- When pyl needs the user (to sign in or approve), the command waits, then carries on.`;
async function cliInfo() {
  const c = await findClaude();
  const pathDirs = String((c.env && c.env.PATH) || process.env.PATH).split(':');
  const target = path.join(PYL_BIN, 'pyl');
  const writable = (d) => { try { fs.accessSync(d, fs.constants.W_OK); return true; } catch (e) { return false; } };
  const linkDir = [path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'].find((d) => pathDirs.includes(d) && writable(d)) || path.join(os.homedir(), '.local', 'bin');
  let onPath = '';
  for (const d of pathDirs) { const f = path.join(d, 'pyl'); try { if (fs.realpathSync(f) === fs.realpathSync(target)) { onPath = f; break; } } catch (e) { /* none */ } }
  const taken = onPath ? '' : pathDirs.map((d) => path.join(d, 'pyl')).find((f) => fs.existsSync(f)) || '';
  // The pyl in the way is another copy of Pylon's (an older app, or Pylon run from elsewhere): this
  // Pylon may put its own there, when the person says so. Anything else stays theirs.
  let other = '';
  if (taken && writable(path.dirname(taken))) {
    try {
      const real = fs.realpathSync(taken);
      const head = fs.readFileSync(real, 'utf8').slice(0, 400);
      if (/^#!.*\n# pyl: Pylon's command line/.test(head)) other = real.replace(/\/(Contents\/Resources\/app\/)?bin\/pyl$/, '').replace(os.homedir(), '~');
    } catch (e) { /* not readable: not ours */ }
  }
  return { bin: target, onPath, link: path.join(linkDir, 'pyl'), linkDirOnPath: pathDirs.includes(linkDir), taken, other, snippet: AGENT_SNIPPET, data: app.getPath('userData'), commands: commandList() };
}
async function cliInstall(replace) {
  const i = await cliInfo();
  if (i.onPath) return checkPath();
  // Another Pylon's pyl: this one's goes in its place, where it is on the PATH.
  if (i.taken && i.other && replace) {
    fs.unlinkSync(i.taken);
    fs.symlinkSync(i.bin, i.taken);
    return checkPath();
  }
  if (i.taken) throw new Error(`There's already a different pyl at ${i.taken}. Use the full path instead, or remove that one first.`);
  fs.mkdirSync(path.dirname(i.link), { recursive: true });
  try { fs.unlinkSync(i.link); } catch (e) { /* none */ }
  fs.symlinkSync(i.bin, i.link);
  return checkPath();
}
// Whether pyl is on the PATH (Set up offers to put it there while it isn't). Looked at when Pylon
// starts, when its window comes to the front (it may have been changed in a terminal), and after
// installing. True until known.
let pylOnPath = true;
const pylOnPathNow = () => pylOnPath;
async function checkPath() {
  const i = await cliInfo();
  if (pylOnPath !== !!i.onPath) { pylOnPath = !!i.onPath; pushState(); }
  return i;
}
// What blocks agents until you act, for the number on the gear and the rows on top of Settings:
// the AI they think with, not installed or signed out. Only that: the rest waits in Settings. 0
// until known, so it doesn't flash on.
let settingsNeeds = 0, setupAt = 0;
const settingsNeedsNow = () => settingsNeeds;
const setupAtNow = () => setupAt;
async function checkSetup() {
  try {
    const a = (await agentStatus())[settings.get('agent')] || {}, n = a.found && a.auth && a.auth.signedIn ? 0 : 1;
    if (!n) USE.got('ai');
    setupAt = Date.now();
    if (n !== settingsNeeds) { settingsNeeds = n; pushState(); }
  } catch (e) { console.error('Set up:', e.message); }
}
// The tools found: looked at again when Pylon opens and, a minute on, when it comes to the front,
// so one installed meanwhile (or a look that failed) doesn't stay "missing".
let toolsAt = 0;
function checkTools(now) {
  if (!setup || (!now && Date.now() - toolsAt < 60000)) return;
  toolsAt = Date.now();
  setup.refresh().catch((e) => console.error('Tools:', e.message));
}

module.exports = { take,
  cliInfo, cliInstall, pylOnPathNow, checkPath, settingsNeedsNow, setupAtNow, checkSetup, checkTools };
