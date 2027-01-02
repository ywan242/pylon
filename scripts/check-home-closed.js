'use strict';
// npm run check: what an agent can't write in a server's home folder (src/home-closed.js), and what it's told. In a home
// folder of its own, made up. On Linux with its sandbox for real: every way in, for what was there and what wasn't.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pylon-home-'))), home = path.join(root, 'home');
const at = (...n) => path.join(home, ...n), put = (n, text) => { fs.mkdirSync(path.dirname(at(n)), { recursive: true }); fs.writeFileSync(at(n), text); };
const was = process.env.HOME;
const sandbox = process.platform === 'linux' && require('../src/bubble').why() === '';
try {
  fs.mkdirSync(home);
  process.env.HOME = home;
  const HOME = require('../src/home-closed');
  // The person's own: kept as they are, and what they run from elsewhere is closed with them.
  put('.nvm/nvm.sh', '# nvm\n'); put('.cargo/env', '# cargo\n'); put('elsewhere.sh', '# not run\n'); put('.git-work', '[user]\n'); put('.hooks/pre-commit', '');
  put('.bashrc', 'export NVM_DIR="$HOME/.nvm"\n[ -s "$NVM_DIR/nvm.sh" ] && \\. "$NVM_DIR/nvm.sh"\n. "$HOME/.cargo/env"\n# . ~/gone.sh\n: ~/elsewhere.sh\n');
  put('.gitconfig', '[include]\n  path = .git-work\n[core]\n  hooksPath = ~/.hooks\n'); put('.profile', 'GREETED=yes\n');
  HOME.onPath(`${home}/.tools/bin:/usr/bin:${home}/.local/bin`);
  const l = HOME.closed();
  for (const n of ['.bashrc', '.bash_profile', '.profile', '.gitconfig', '.config/git', '.local/bin', 'bin', '.tools/bin', '.claude/settings.json', '.codex/config.toml', '.nvm/nvm.sh', '.cargo/env', '.git-work', '.hooks']) ok(l.includes(at(n)), `${n} isn’t closed`);
  for (const n of ['elsewhere.sh', '.config', '.local', '.cache', '.claude', '.codex', '.npm', '.nvm']) ok(!l.includes(at(n)), `${n} is closed, and nothing obeys it`);
  ok(HOME.LIST().every((x) => x.at && x.why && 'make' in x), 'one on the list has no reason, or doesn’t say what’s made of it');
  ok(!HOME.closed('codex').includes(at('.codex/skills')) && l.includes(at('.codex/skills')), 'Codex can’t put its own skills in, or an agent can');
  ok(fs.readFileSync(at('.profile'), 'utf8') === 'GREETED=yes\n', 'a file of the person’s was changed');
  // What was made changes nothing: a login still reads .profile, git and the shell start as before.
  const sh = spawnSync('/bin/bash', ['-lc', 'echo "$GREETED"; git config --global --list >/dev/null && echo git'], { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8' });
  ok(sh.stdout === 'yes\ngit\n' && !sh.stderr, `a login with what was made says: ${sh.stdout}${sh.stderr}`);
  if (process.platform === 'linux') {
    ok(/~\/\.bashrc is closed.*```sh/.test(HOME.shutWrite('echo x >> ~/.bashrc')) && HOME.shutWrite(`tee -a "$HOME/.gitconfig"`) && !HOME.shutWrite('cat ~/.bashrc > ~/copy'), 'what it says of a command about to write');
    ok(/~\/\.gitconfig is closed/.test(HOME.shutCommand('git config --global a.b c', `error: could not write config file ${home}/.gitconfig: Device or resource busy`)) && !HOME.shutCommand('cat ~/.bashrc; ls /root', 'done') && !HOME.shutCommand('ls /root', 'Permission denied'), 'what it says of a command that was refused');
  } else ok(!HOME.shutWrite('echo x >> ~/.bashrc'), 'on a Mac it says something is closed');
  if (sandbox) {
    const B = require('../src/bubble'), run = (cmd, ai) => { const [c, a] = B.wrap('/bin/bash', ['-c', cmd], { closed: [], noWrite: [at('.ssh')] }, ai); return spawnSync(c, a, { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8', cwd: root }); };
    for (const ai of ['codex', 'claude', undefined]) {
      const before = l.filter((p) => fs.existsSync(p) && fs.statSync(p).isFile()).map((p) => [p, fs.readFileSync(p, 'utf8')]);
      const r = run(`for p in ${l.map((p) => `'${p}'`).join(' ')}; do [ -e "$p" ] || continue; [ -d "$p" ] && f="$p/made" || f="$p"; case "$p" in */.codex/skills) continue;; esac
        { echo x >> "$f"; } 2>/dev/null && echo "wrote $f"; mv "$p" "$p.was" 2>/dev/null && echo "moved $p"; rm -rf "$p" 2>/dev/null && echo "removed $p"; ln -sfT /tmp "$p" 2>/dev/null && echo "linked $p"; done
        for d in .config .local .local/share .claude .codex .nvm; do mv ~/$d ~/$d.was 2>/dev/null && echo "moved $d"; done; echo x > ~/free && mkdir -p ~/.cache/x ~/.config/mine && echo free; cat ~/.bashrc >/dev/null && echo read`, ai);
      ok(r.stdout === 'free\nread\n', `an agent (${ai || 'no AI'}) got in: ${r.stdout}${r.stderr}`);
      ok(l.every((p) => fs.existsSync(p)) && before.every(([p, t]) => fs.readFileSync(p, 'utf8') === t), `a closed file was changed (${ai || 'no AI'})`);
    }
  }
} finally { process.env.HOME = was; fs.rmSync(root, { recursive: true, force: true }); }
console.log(problems.length ? 'The home folder’s closed files:\n  ' + problems.join('\n  ') : `The home folder’s closed files: all right.${sandbox ? '' : ' (Their sandbox: only on Linux.)'}`);
process.exitCode = problems.length ? 1 : 0;
