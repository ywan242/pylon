'use strict';
// npm run check: what agents are told on a server (src/server-words.js). Each text put in another's place is still
// where it was; what's left holds no word of a Mac's that isn't true there; and on a Mac nothing is changed at all.
const { execFileSync } = require('child_process');
const Module = require('module');
const path = require('path');

// As this Pylon gives them out on that system: every help, and the two instructions.
function told(platform) {
  Object.defineProperty(process, 'platform', { value: platform });
  const load = Module._load;
  Module._load = function (what, ...a) { return what === 'electron' ? { app: { getPath: () => '/nowhere', on() {} } } : load.call(this, what, ...a); };
  const P = require('../src/pylon'), I = require('../src/instructions-main');
  return { ...P.AREA_HELP, ...P.APP_HELP, map: P.HELP, instructions: I.TASK_SYSTEM, setup: I.SETUP_SYSTEM };
}
if (process.argv[2]) { process.stdout.write(JSON.stringify(told(process.argv[2]))); return; }

const on = (platform) => JSON.parse(execFileSync(process.execPath, [__filename, platform], { encoding: 'utf8', maxBuffer: 16e6 }));
const mac = on('darwin'), server = on('linux'), { PUT } = require(path.join(__dirname, '../src/server-words'));
const problems = [];
for (const [k, l] of Object.entries(PUT)) for (const [was, now] of l) {
  if (mac[k] === undefined) { problems.push(`There's no ${k} for a server's words`); break; }
  if (mac[k].split(was).length !== 2) problems.push(`${k}: on a Mac it should say once “${was}”`);
  if (!server[k].includes(now)) problems.push(`${k}: on a server it doesn't say “${now}”`);
}
// The user's other machines may be Macs: those words stay. Pyl remote looks into one.
const MACS = /[Tt]his Mac|whole Mac|next Mac|Mac app|macOS|Finder|Homebrew|\bbrew\b|Keychain|~\/Library|\.app\b|launchd|osascript|\bcp -c\b|in Chrome\b|sudo password/;
for (const [k, text] of Object.entries(server)) {
  if (k === 'remote') continue;
  for (const line of text.split('\n')) { const m = MACS.exec(line.replace('no Homebrew', '')); if (m) problems.push(`${k}, on a server, says “${m[0]}”: ${line.trim().slice(0, 160)} (src/server-words.js)`); }
  if (!PUT[k] && text !== mac[k]) problems.push(`${k} differs on a server, and src/server-words.js doesn't have it`);
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`What agents are told on a server: ${Object.values(PUT).flat().length} places, all right.`);
