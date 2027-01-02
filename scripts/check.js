'use strict';
// npm run check: every script reads as JavaScript (all that git knows, and new ones), then no name in them is missing
// (check-names.js), and the checks that run something.
// It finds the files itself: a list in package.json was one line that everybody working at once changed, and it missed some.
const { execFile, execFileSync } = require('child_process');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..');
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.js'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter((f) => f && require('fs').existsSync(path.join(root, f)));
let bad = 0;
const run = (args, name) => new Promise((done) => execFile(process.execPath, args, { cwd: root, maxBuffer: 16e6 }, (e, out, err) => {
  if (e) { bad++; console.error(`${name}\n${(out + err).trim()}\n`); }
  done();
}));
const jobs = files.map((f) => () => run(['--check', f], f)).concat(['scripts/check-names.js', 'scripts/check-saved.js', 'scripts/check-image-edit.js', 'scripts/check-net-hint.js', 'scripts/check-ai-out.js', 'scripts/check-voice-call.js', 'scripts/check-moving.js', 'scripts/check-moving-git.js', 'scripts/check-moving-keys.js', 'scripts/check-moving-ws.js', 'scripts/check-moving-things.js', 'scripts/check-commands.js', 'scripts/check-log-urls.js', 'scripts/check-aws-upload.js', 'scripts/check-guides.js', 'scripts/check-server-words.js', 'scripts/check-stays-up.js', 'scripts/check-web-outline.js', 'scripts/check-usage.js', 'scripts/check-probe.js', 'scripts/check-own-starts.js', 'scripts/check-app-pages.js', 'scripts/check-folder-words.js', 'scripts/check-guard.js', 'scripts/check-replay.js', 'scripts/check-app-out.js', 'scripts/check-callers.js', 'scripts/check-pieces.js', 'scripts/check-cloud-pylon.js', 'scripts/check-cloud-server.js', 'scripts/check-cloud-page.js', 'scripts/check-needs-there.js', 'scripts/check-cloud-pylon-cmd.js', 'scripts/check-cloud-mine.js', 'scripts/check-cloud-project.js', 'scripts/check-signin-far.js', 'scripts/check-maker.js', 'scripts/check-converted.js', 'scripts/check-python-own.js', 'scripts/check-links.js', 'scripts/check-home-closed.js', 'scripts/check-put-back.js', 'scripts/check-phone-pylons.js', 'scripts/check-phone-cloud.js', 'scripts/check-many-files.js', 'scripts/check-app-stores.js', 'scripts/check-memory-order.js', 'scripts/check-cut.js', 'scripts/check-account.js', 'scripts/check-backup-locked.js', 'scripts/check-own-name.js'].map((f) => () => run([f], f)));
const next = async () => { while (jobs.length) await jobs.shift()(); };
Promise.all(Array.from({ length: Math.min(8, os.cpus().length) }, next)).then(() => {
  console.log(bad ? `${bad} failed.` : `${files.length} files, all right.`);
  process.exit(bad ? 1 : 0);
});
