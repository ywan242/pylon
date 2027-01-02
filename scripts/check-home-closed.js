'use strict';
// npm run check: what an agent can't write in the home folder (src/home-closed.js), on a server and on a Mac, and what it's
// told. In a home folder of its own, made up. With the sandbox for real: every way in, for what was there and what wasn't.
// (macOS makes no sandbox inside another: run by an agent, a Mac's part with it is left out, and it says so.)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const problems = [], ok = (v, what) => { if (!v) problems.push(what); };
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'home-closed-'))), home = path.join(root, 'home');
const at = (...n) => path.join(home, ...n), put = (n, text) => { fs.mkdirSync(path.dirname(at(n)), { recursive: true }); fs.writeFileSync(at(n), text); };
const was = process.env.HOME;
const LINUX = process.platform === 'linux', sys = Object.getOwnPropertyDescriptor(process, 'platform');
const sandbox = LINUX ? require('../src/bubble').why() === '' : process.platform === 'darwin' && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;
// The list as it is on the other of the two.
const as = (platform, fn) => { try { Object.defineProperty(process, 'platform', { ...sys, value: platform }); return fn(); } finally { Object.defineProperty(process, 'platform', sys); } };
try {
  fs.mkdirSync(home);
  process.env.HOME = home;
  const HOME = require('../src/home-closed');
  // The person's own: kept as they are, and what they run from elsewhere is closed with them.
  put('.nvm/nvm.sh', '# nvm\n'); put('.cargo/env', '# cargo\n'); put('elsewhere.sh', '# not run\n'); put('.git-work', '[user]\n'); put('.hooks/pre-commit', '');
  put('.bashrc', 'export NVM_DIR="$HOME/.nvm"\n[ -s "$NVM_DIR/nvm.sh" ] && \\. "$NVM_DIR/nvm.sh"\n. "$HOME/.cargo/env"\n# . ~/gone.sh\n: ~/elsewhere.sh\n');
  put('.gitconfig', '[include]\n  path = .git-work\n[core]\n  hooksPath = ~/.hooks\n'); put('.profile', 'GREETED=yes\n'); put('.codex/work.config.toml', '# mine\n'); put('.zcompdump-here-5.9', '# mine\n');
  as('linux', () => HOME.onPath(`${home}/.tools/bin:/usr/bin:${home}/.local/bin`));
  // Off Linux nothing is made in the account's own home folder, and closed() still says what's there. (Never tried on the real
  // one: the made-up one is said to be the account's.)
  const info = os.userInfo, all = () => fs.readdirSync(home, { recursive: true }).sort().join('\n'), first = all();
  let there = [];
  try {
    Object.defineProperty(process, 'platform', { ...sys, value: 'darwin' }); os.userInfo = () => ({ ...info(), homedir: home });
    fs.symlinkSync(home, path.join(root, 'same'));
    for (const h of [home, `${home}/`, path.join(root, 'same')]) { process.env.HOME = h; there = HOME.closed(); ok(all() === first, `on a Mac something was made in the person’s own home folder (HOME ${h === home ? 'as it is' : 'written another way'})`); }
    process.env.HOME = home; there = HOME.closed();
    HOME.ready('codex'); ok(all() === first, 'on a Mac a script makes ~/.config in the account’s own home folder');
    os.userInfo = () => { throw new Error('no such account'); }; HOME.closed(); HOME.ready(); ok(all() === first, 'on a Mac something was made where the account’s home folder can’t be told');
  } finally { os.userInfo = info; Object.defineProperty(process, 'platform', sys); process.env.HOME = home; }
  for (const n of ['.bashrc', '.profile', '.gitconfig', '.nvm/nvm.sh', '.cargo/env', '.git-work', '.hooks']) ok(there.includes(at(n)), `where nothing is made, ${n} isn’t said to be there`);
  ok(there.includes(at('.zshrc')) && there.includes(at('.config')) && !fs.existsSync(at('.zshrc')), 'on a Mac one that isn’t there isn’t closed, or the folder above it');
  for (const n of ['.local/lib', '.local/bin', 'bin', '.npmrc', '.curlrc', '.tools/bin', '.local', 'elsewhere.sh']) ok(!there.includes(at(n)), `on a Mac ${n} is closed`);
  const l = as('linux', () => HOME.closed());
  for (const n of ['.bashrc', '.bash_profile', '.profile', '.gitconfig', '.config/git', '.local/bin', 'bin', '.tools/bin', '.claude/settings.json', '.codex/config.toml', '.nvm/nvm.sh', '.cargo/env', '.git-work', '.hooks']) ok(l.includes(at(n)), `${n} isn’t closed`);
  if (fs.existsSync('/bin/zsh') || fs.existsSync('/usr/bin/zsh')) for (const n of ['.zshrc', '.zshenv.zwc', '.zshrc.zwc', '.zlogout.zwc', '.zcompdump', '.zcompdump.zwc', '.zcompdump-here-5.9']) ok(l.includes(at(n)), `${n} isn’t closed`);
  ok(l.includes(at('.local/lib')), 'Python’s packages aren’t closed: what’s put there runs in a tile');
  for (const n of ['elsewhere.sh', '.config', '.local', '.cache', '.claude', '.codex', '.npm', '.nvm']) ok(!l.includes(at(n)), `${n} is closed, and nothing obeys it`);
  ok(as('linux', () => HOME.LIST()).every((x) => x.at && x.why && 'make' in x), 'one on the list has no reason, or doesn’t say what’s made of it');
  ok(!as('linux', () => HOME.closed('codex')).includes(at('.codex/skills')) && l.includes(at('.codex/skills')), 'Codex can’t put its own skills in, or an agent can');
  ok(fs.readFileSync(at('.profile'), 'utf8') === 'GREETED=yes\n', 'a file of the person’s was changed');
  // What was made changes nothing: a login still reads .profile, git and the shell start as before.
  const sh = spawnSync('/bin/bash', ['-lc', 'echo "$GREETED"; git config --global --list >/dev/null && echo git'], { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8' });
  ok(sh.stdout === 'yes\ngit\n' && !sh.stderr, `a login with what was made says: ${sh.stdout}${sh.stderr}`);
  // zsh: one planted under these names runs, one made by Pylon doesn't, and the person's own runs as before, their completions too.
  const zsh = ['/bin/zsh', '/usr/bin/zsh'].find((f) => fs.existsSync(f));
  if (zsh) {
    const Z = ['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.zlogout'], h = path.join(root, 'zsh'), z = (...a) => { const x = spawnSync(zsh, a, { env: { HOME: h, PATH: '/usr/bin:/bin', TERM: 'dumb' }, encoding: 'utf8', cwd: h }); return (x.stdout + x.stderr).trim().split(/\s+/).join(' '); }, made = () => { process.env.HOME = h; try { as('linux', () => HOME.closed()); } finally { process.env.HOME = home; } };
    const fresh = () => { fs.rmSync(h, { recursive: true, force: true }); fs.mkdirSync(path.join(h, 'x'), { recursive: true }); for (const n of Z) { fs.writeFileSync(path.join(h, n), `echo mine${n}\n`); fs.utimesSync(path.join(h, n), 1e9, 1e9); } }, mine = Z.map((n) => 'mine' + n).join(' '), start = () => z('-lic', 'exit');
    fresh(); for (const n of Z) { fs.writeFileSync(path.join(h, 'x', n), 'echo PLANTED\n'); z('-fc', `zcompile x/${n} && cp x/${n}.zwc .`); } ok(start() === Z.map(() => 'PLANTED').join(' '), `zsh doesn’t run a planted .zwc, so this check shows nothing: ${start()}`);
    fresh(); made(); ok(Z.every((n) => fs.existsSync(path.join(h, n + '.zwc'))) && start() === mine, `with the .zwc made, zsh says: ${start()}`);
    for (const n of Z) fs.rmSync(path.join(h, n)); made(); ok(start() === '', `in a home folder with nothing, zsh says: ${start()}`);
    for (const how of ['compinit -u', 'compinit -C']) { fresh(); made(); const f = path.join(h, '.zcompdump'), did = z('-fic', `autoload -U compinit; ${how}; print $(( $#_comps > 500 ))`); ok(did === '1' && /^#files/.test(fs.readFileSync(f, 'utf8')), `with .zcompdump made, ${how} says: ${did}`); }
  }
  if (LINUX) {
    ok(/~\/\.bashrc is closed.*```sh/.test(HOME.shutWrite('echo x >> ~/.bashrc')) && HOME.shutWrite(`tee -a "$HOME/.gitconfig"`) && !HOME.shutWrite('cat ~/.bashrc > ~/copy'), 'what it says of a command about to write');
    ok(/~\/\.gitconfig is closed/.test(HOME.shutCommand('git config --global a.b c', `error: could not write config file ${home}/.gitconfig: Device or resource busy`)) && !HOME.shutCommand('cat ~/.bashrc; ls /root', 'done') && !HOME.shutCommand('ls /root', 'Permission denied'), 'what it says of a command that was refused');
  }
  // (Not made on a server: an older Claude Code takes an empty one in place of .claude.json. Closed there once it's there.)
  ok(!fs.existsSync(at('.claude/.config.json')) && !l.includes(at('.claude/.config.json')) && as('darwin', () => HOME.closed()).includes(at('.claude/.config.json')), 'on a server ~/.claude/.config.json was made, or on a Mac it’s open until it’s there');
  ok(as('linux', () => HOME.refused(at('.claude/.config.json'))), 'on a server Pylon writes ~/.claude/.config.json for an agent');
  put('.claude/.config.json', '{"mine":1}\n'); ok(as('linux', () => HOME.closed()).includes(at('.claude/.config.json')) && fs.readFileSync(at('.claude/.config.json'), 'utf8') === '{"mine":1}\n', 'on a server ~/.claude/.config.json that’s there is open, or was changed');
  // On both: an ordinary command is never taken for one that writes there, and only a line that says so makes it one that was refused.
  for (const on of ['linux', 'darwin']) as(on, () => {
    const told = (c) => (/^~\/(\S+) is closed to agents/.exec(HOME.shutWrite(c)) || ['', ''])[1];
    for (const c of ['pyl ssh run box "echo export A=1 >> ~/.bashrc"', "docker exec c sh -c 'echo x >> ~/.bashrc'", "cat > README.md <<'E'\nAdd it: echo x >> ~/.bashrc\nE", 'cat <<-"E F" > a\n\techo x > ~/.bashrc\n\tE F\necho done', 'git commit -m "Docs: echo x >> ~/.bashrc"', 'grep -rn ">> ~/.bashrc" install.sh', 'echo \\> ~/.bashrc', 'ls # > ~/.bashrc', "echo $'it\\'s > ~/.bashrc'", 'echo "a $(echo "b > ~/.bashrc") c"', 'HOME=$PWD/h sh -c "echo x > ~/.gitconfig"', 'HOME=$PWD/h; echo x > ~/.gitconfig', 'echo x > "~/.bashrc"', "echo x > '$HOME/.bashrc'", 'echo tee ~/.bashrc', 'cat <<E | tee a\ntee ~/.bashrc\nE', 'cat ~/.bashrc > ~/copy', 'ls 2>&1', 'echo "never closed > ~/.bashrc'])
      ok(!told(c), `on ${on} this is taken for a write to ~/${told(c)}: ${c}`);
    for (const c of ['echo x >> ~/.bashrc', 'echo x > "$HOME/.bashrc"', 'echo x >"$HOME"/.bashrc', 'echo "it\'s" >| ${HOME}/.bashrc', 'echo x | tee -a a ~/.bashrc', 'if true; then sudo tee ~/.bashrc; fi', "cat >> ~/.bashrc <<'E'\nx\nE", "cat > a <<'E'\n'\nE\necho x > ~/.bashrc", 'echo "a" # it\'s\necho x &> ~/.bashrc'])
      ok(told(c) === '.bashrc', `on ${on} this isn’t seen to write to ~/.bashrc: ${c}`);
    for (const c of ['$(', '(', '"$(', '`(']) { let said = 'it threw'; try { said = HOME.shutWrite(`echo "${c.repeat(50000)}`) + HOME.shutWrite(`echo ${c.repeat(50000)}`); } catch (e) { /* said */ } ok(said === '', `on ${on} 50,000 ${c} in a command: ${said}`); }
    for (const [c, back] of [['source ~/.bashrc; git push', 'git@github.com: Permission denied (publickey).'], ['. ~/.nvm/nvm.sh && npm run build', "Error: EACCES: permission denied, open '/etc/x'"], ['cat ~/.gitconfig; touch /x', `${home}/.bashrc\ntouch: /x: Operation not permitted`]])
      ok(!HOME.shutCommand(c, back), `on ${on} the wrong reason for: ${back}`);
    ok(/^~\/\.bashrc is closed/.test(HOME.shutCommand('sh install.sh', `one\ninstall.sh: line 3: ${home}/.bashrc: Operation not permitted`)), `on ${on} no word about a closed file a script was refused`);
    for (const n of ['.claude/shell-snapshots', '.claude/session-env', '.claude/.config.json', '.claude/AGENTS.md', '.claude/loop.md', '.mcp.json', '.codex/work.config.toml']) ok(HOME.closed().includes(at(n)) && HOME.refused(at(n)), `on ${on} ~/${n} is open`);
    for (const n of ['.claude/projects', '.claude/sessions', '.codex/sessions']) ok(!HOME.refused(at(n)), `on ${on} ~/${n} is closed`);
  });
  // The list is made once for a command, however many files it writes.
  as('darwin', () => { const r = fs.readFileSync; let n = 0; fs.readFileSync = (...a) => { if (a[0] === at('.bashrc')) n++; return r(...a); }; const reads = (c) => { n = 0; HOME.shutWrite(c); return n; }; try { const one = reads('echo x > a1'), many = reads(Array.from({ length: 50 }, (_, i) => `echo x > ~/a${i}`).join('\n')), none = reads('ls'); ok(one <= 2 && many <= 2 && !none, `the shell’s files are read ${none}, ${one} and ${many} times for a command that writes 0, 1 and 50 files`); } finally { fs.readFileSync = r; } });
  // The hook says to Pylon what it knows, and passes on what Pylon has for the agent, also when what's asked here fails. (Pylon is made up, in that process.)
  {
    const pre = path.join(root, 'pre.js'), home2 = path.join(root, 'hook'); fs.mkdirSync(home2);
    fs.writeFileSync(pre, `const M=require(${JSON.stringify(path.join(__dirname, '../src/home-closed.js'))});M.shutWrite=M.shutCommand=()=>{throw new Error('no')};const {EventEmitter}=require('events');
require('http').request=(o,f)=>{const q=new EventEmitter();q.end=(d)=>{const r=new EventEmitter();r.setEncoding=()=>{};r.statusCode=200;r.complete=true;f(r);r.emit('data',JSON.stringify({out:'sent '+JSON.parse(d).argv.join(' ')}));r.emit('end')};return q};`);
    const hook = (args, h) => { const r = spawnSync(process.execPath, ['-r', pre, path.join(__dirname, '../bin/pyl.js'), ...args, '--hook'], { env: { HOME: home2, PATH: '/usr/bin:/bin', PYL_CONNECT: '{"token":"made-up","port":1}', ELECTRON_RUN_AS_NODE: '1' }, input: JSON.stringify(h), encoding: 'utf8', cwd: root, timeout: 20000 }); return r.stdout.trim() + r.stderr; };
    const pr = hook(['check-edits'], { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_use_id: 'id1', tool_input: { command: 'x', file_path: '/a/b' } }), po = hook(['tasks', 'inbox'], { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: '/a/b' }, tool_response: 'x' });
    ok(pr === 'sent check-edits --hook --event PreToolUse --tool Edit --id id1 --path /a/b', `when shutWrite fails, the hook: ${pr}`); ok(po === 'sent tasks inbox --hook --path /a/b', `when shutCommand fails, the hook: ${po}`);
    ok(hook(['tasks', 'inbox'], { hook_event_name: 'PostToolUse', agent_id: 'sub', tool_input: {} }) === '', 'when shutCommand fails, a subagent takes the message that’s its main agent’s');
  }
  // What Pylon itself writes for an agent, at a path it names: no sandbox is round that (pylon.js mayTouch, guard.js).
  if (LINUX) {
    const no = (n, moved) => HOME.refused(at(n), moved);
    for (const n of ['.bashrc', '.local/bin/new', '.local/lib/python3.99/site-packages/x.pth', '.codex/AGENTS.override.md', '.config/git/hooks/x', '.nvm/nvm.sh', '.tools/bin/x', '.git-work']) ok(/is closed to agents.*```sh/.test(no(n)), `Pylon writes ~/${n} for an agent`);
    for (const n of ['free.md', '.config/mine', '.local', '.bashrc.md', '.cache/x']) ok(!no(n), `Pylon doesn’t write ~/${n} for an agent, and nothing obeys it`);
    for (const n of ['.config', '.local', '.nvm', '']) ok(no(n, true), `an agent can have ~/${n} moved away, with what’s closed in it`);
    ok(!no('.cache', true), 'a folder with nothing closed in it can’t be moved');
    // Through a link: the guard, as main.js gives it these. One that's written as being there is Pylon's own doing.
    const G = require('../src/guard'), gfs = Object.assign({}, fs, { promises: Object.assign({}, fs.promises) });
    G.install(gfs); G.setZones(() => HOME.places().map((dir) => ({ dir, view: true })));
    fs.mkdirSync(at('work')); fs.symlinkSync(at('.bashrc'), at('work/file')); fs.symlinkSync(at('.local/bin'), at('work/dir')); fs.symlinkSync(at('.codex/AGENTS.override.md'), at('work/new'));
    const through = (fn) => { try { fn(); return true; } catch (e) { return !/closed to agents/.test(e.message); } };
    for (const [n, fn] of [['a file', () => gfs.writeFileSync(at('work/file'), 'x')], ['a folder', () => gfs.copyFileSync(at('elsewhere.sh'), at('work/dir/x'))], ['a folder, moved in', () => gfs.renameSync(at('elsewhere.sh'), at('work/dir/x'))], ['one that isn’t there', () => gfs.writeFileSync(at('work/new'), 'x')]]) ok(!through(fn), `Pylon writes through a link to ${n}`);
    ok(through(() => gfs.readFileSync(at('work/file'))) && through(() => gfs.writeFileSync(at('.local/bin/own'), 'x')) && through(() => gfs.writeFileSync(at('work/free'), 'x')), 'the guard closes more than writing through a link');
  }
  // (Every zone main.js gives the guard: these are among them.)
  ok(/setZones\([\s\S]{0,900}home-closed'\)\.places\(\)/.test(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8')), 'main.js doesn’t give the guard the closed places');
  if (sandbox && LINUX) {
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
  as('darwin', () => require('./check-home-mac')({ root, HOME, ok, sandbox: sandbox && !LINUX }));
} finally { process.env.HOME = was; fs.rmSync(root, { recursive: true, force: true }); }
console.log(problems.length ? 'The home folder’s closed files:\n  ' + problems.join('\n  ') : `The home folder’s closed files: all right.${sandbox ? '' : ' (Their sandbox: not tried here, there’s none to be made.)'}`);
process.exitCode = problems.length ? 1 : 0;
