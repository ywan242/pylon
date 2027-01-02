'use strict';
// Where Pylon starts Claude Code, Codex and Antigravity for itself (who's signed in, which models there are, a task's name, an
// answer for one of its apps). Those starts are outside every sandbox, and the programs go by what they find in the folder they
// start in and in those above it: a hook or a server in its settings is run, a CLAUDE.md or AGENTS.md is obeyed. Agents may
// write among the temporary files and in the home folder, so it's neither: a folder in Pylon's own data, which is closed to
// them, with nothing in it but an empty repository. With that, git and the settings looked for at a repository's top end here,
// and go on to none an agent made above.
const fs = require('fs');
const path = require('path');

let at = '';
function setUp(data) {
  try {
    const d = path.join(fs.realpathSync(data), 'own');
    fs.rmSync(d, { recursive: true, force: true }); // (nothing stays in it from one start to the next)
    for (const n of ['', '.git', '.git/objects', '.git/refs']) fs.mkdirSync(path.join(d, n), { mode: 0o700 });
    fs.writeFileSync(path.join(d, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    at = d;
  } catch (e) { at = ''; console.error('The folder Pylon asks its AI in:', e.message); }
}
// Not made: the disk's top folder, where no agent writes either.
const where = () => at || '/';

module.exports = { setUp, where };
