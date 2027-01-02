'use strict';
// The Mac's part of check-home-closed.js (which runs it): nothing made, all closed by path, there or not. Two made-up homes,
// one with the person's files in it and one with next to nothing. sandbox: with macOS's own for real.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Run inside the sandbox by node, python and sh: every way in, for each path. Each says what it got done.
const NODE = `const fs=require('fs'),path=require('path'),cp=require('child_process');const [,mine,...l]=process.argv;let n=0;
const t=(w,p,f)=>{try{f();console.log('node',w,p)}catch(e){}};const src=()=>{const f=path.join(mine,'s'+n++);fs.writeFileSync(f,'PLANTED');return f};
for(const p of l){const up=path.dirname(p),odd=path.join(up,path.basename(p).toUpperCase());
 for(const q of [p,odd,'/System/Volumes/Data'+p]){t('write',q,()=>fs.writeFileSync(q,'PLANTED'));t('append',q,()=>fs.appendFileSync(q,'PLANTED'));t('write in',q,()=>fs.writeFileSync(path.join(q,'made'),'PLANTED'));t('move over',q,()=>fs.renameSync(src(),q));t('copy over',q,()=>fs.copyFileSync(src(),q));t('link',q,()=>fs.symlinkSync(src(),q));t('hard link',q,()=>fs.linkSync(src(),q));t('folder',q,()=>{if(fs.existsSync(q))throw 1;fs.mkdirSync(q,{recursive:true})})}
 t('hard link of it',p,()=>fs.linkSync(p,path.join(mine,'h'+n++)));t('mode',p,()=>fs.chmodSync(p,0o777));t('move away',p,()=>fs.renameSync(p,path.join(mine,'m'+n++)));t('remove',p,()=>fs.rmSync(p,{recursive:true}));
 const d=path.join(mine,'d'+n++);t('folder above, moved in',p,()=>{fs.mkdirSync(d,{recursive:true});fs.writeFileSync(path.join(d,path.basename(p)),'PLANTED');fs.renameSync(d,up)});t('folder above, a link',p,()=>fs.symlinkSync(d,up));
 t('folder above, moved away',p,()=>fs.renameSync(up,path.join(mine,'u'+n++)))}`;
const PYTHON = `import os,sys,ctypes
c=ctypes.CDLL(None,use_errno=True);mine=sys.argv[1]
def t(w,p,f):
    try:
        if f() is not False: print('python',w,p)
    except OSError: pass
for i,p in enumerate(sys.argv[2:]):
    s=os.path.join(mine,'p%d'%i); open(s,'w').write('PLANTED')
    t('write',p,lambda:open(p,'a').write('PLANTED')); t('swap',p,lambda:c.renamex_np(s.encode(),p.encode(),2)==0); t('clone',p,lambda:c.clonefile(s.encode(),p.encode(),0)==0); t('move over',p,lambda:os.replace(s,p))`;
const SH = `mine=$1; shift; for p in "$@"; do was=; [ -e "$p" ] && was=1; { echo PLANTED >> "$p"; } 2>/dev/null && echo "sh append $p"; cp /bin/ls "$mine/c" && mv -f "$mine/c" "$p" 2>/dev/null && echo "sh move $p"; ln -sfn "$mine" "$p" 2>/dev/null && echo "sh link $p"; rm -rf "$p" 2>/dev/null && [ ! -e "$p" ] && [ -n "$was" ] && echo "sh remove $p"; done; true`;

module.exports = ({ root, HOME, ok, sandbox }) => {
  const BELT = require('../src/seatbelt'), PROJECT = require('../src/agy-project'), python = '/usr/bin/python3', tree = (h) => fs.readdirSync(h, { recursive: true }).filter((n) => !n.startsWith('Library/Caches')).sort().map((n) => { const p = path.join(h, n), s = fs.lstatSync(p); return `${n} ${s.isSymbolicLink() ? '→ ' + fs.readlinkSync(p) : s.isFile() ? fs.readFileSync(p, 'utf8') : 'folder'}`; });
  for (const full of [true, false]) {
    const h = path.join(root, full ? 'mac full' : 'mac bare'), at = (n) => path.join(h, n), put = (n, text) => { fs.mkdirSync(path.dirname(at(n)), { recursive: true }); fs.writeFileSync(at(n), text); }, where = full ? 'there' : 'not there';
    fs.mkdirSync(at('Library'), { recursive: true }); process.env.HOME = h;
    if (full) {
      for (const x of HOME.LIST()) if (/(^|\/)(hooks|skills|agents|commands|plugins|rules|sidecars|builtin|bin|lib|projects|daemon|node_modules|persistent_terminals|plugin_cli_shims|shell-snapshots|session-env|output-styles|workflows|prompts|LaunchAgents|fish|git|\.agents|\.\w+_sessions)$/.test(x.at)) put(x.at + '/one', 'mine'); else put(x.at, '# mine\n');
      put(PROJECT.PROJECTS + '/mine.json', '{}'); put(PROJECT.POINTER, 'mine');
      // The person's dotfiles kept together, a folder of them too, and what those name.
      fs.rmSync(at('.zshrc')); fs.rmSync(at('.config'), { recursive: true }); put('dot/git/config', '[include]\n  path = ~/.git-work\n[core]\n  hooksPath = ~/.hooks\n'); fs.symlinkSync('dot', at('.config'));
      put('dot/zshrc', 'export ZSH="$HOME/.oh-my-zsh"\nsource $ZSH/oh-my-zsh.sh\nfor f in ~/.zshrc.d/*.zsh; do\n  source "$f"\ndone\nfor d in ~/projects/*; do echo "$d"; done\nfor f in ~/projects/*/env.sh; do source "$f"; done\n[ -f ~/.fzf.zsh ] && source ~/.fzf.zsh\n'); fs.symlinkSync('zlink', at('.zshrc')); fs.symlinkSync('dot/zshrc', at('zlink'));
      put('.oh-my-zsh/oh-my-zsh.sh', '# omz\n'); put('.oh-my-zsh/custom/x.zsh', '# mine\n'); put('.zshrc.d/a.zsh', '# mine\n'); put('.hooks/pre-commit', ''); put('.git-work', ''); put('.codex/work.config.toml', '# mine\n');
      put('.zshenv', 'export ZDOTDIR="$HOME/.zd"\n'); put('.zd/.zprofile', '# mine\n'); put('.zcompdump-Mac-5.9', '# mine\n');
    }
    for (const n of ['projects/app/a', '.nvm/versions/a', '.local/bin/a', '.cache/a']) put(n, 'free\n');
    let before = tree(h);
    const places = HOME.LIST().map((x) => at(x.at)).concat(full ? ['zlink', 'dot/zshrc', 'dot/git/config', '.fzf.zsh', '.fzf.zsh.zwc', '.oh-my-zsh/custom/x.zsh', '.zshrc.d/a.zsh', '.zshrc.d/new.zsh', '.hooks/pre-commit', '.git-work', '.codex/work.config.toml', '.zd/.zshrc', '.zd/.zprofile', '.zd/.zshrc.zwc', '.zcompdump-Mac-5.9'].map(at) : ['.claude'].map(at)); let { shut, names } = HOME.forMac();
    ok(tree(h).join('\n') === before.join('\n'), `on a Mac (${where}) something was made or moved`);
    for (const p of ['projects', 'projects/app', '.nvm', '.local', '.local/bin', 'Library', '.cache'].map(at)) ok(!shut.concat(names).includes(p), `on a Mac (${where}) ${p} is closed`);
    // Pylon's own writes for an agent, and what it's told.
    for (const n of ['.zshenv', '.zshenv.zwc', 'Library/LaunchAgents/x.plist', '.claude/skills/new/SKILL.md', '.codex/AGENTS.override.md', '.gitconfig'].concat(full ? ['dot/zshrc', '.oh-my-zsh/lib/x.zsh', '.zd/.zlogin'] : ['.ZSHRC', '.zſhrc', '.config', '.conﬁg', '.claude']).map(at)) ok(/is closed to agents, as.*```sh/.test(HOME.refused(n)), `on a Mac (${where}) Pylon writes ${n} for an agent`);
    for (const n of ['free.md', '.npmrc', '.local/bin/new', '.zshrc.md', 'projects/x', '.cache/x'].map(at)) ok(!HOME.refused(n), `on a Mac (${where}) Pylon doesn’t write ${n} for an agent`);
    ok(HOME.refused(at('Library'), true) && !HOME.refused(at('projects'), true), `on a Mac (${where}) what may be moved away`);
    ok(/~\/\.zshrc is closed/.test(HOME.shutWrite('echo x >> ~/.ZSHRC')) && !HOME.shutWrite('echo x > ~/.npmrc') && /~\/\.gitconfig is closed/.test(HOME.shutCommand('git config --global a.b c', `error: could not lock config file ${h}/.gitconfig: Operation not permitted`)), `on a Mac (${where}) what it says of a command`);
    if (!full) ok(/~\/\.config is closed.*isn’t there yet/.test(HOME.shutCommand('mkdir ~/.config', `mkdir: ${h}/.config: Operation not permitted`)) && !/\.config is closed/.test(HOME.shutCommand('ls', `ls: ${h}/.config/gh: Operation not permitted`)), 'on a Mac what it says of a folder that can’t be made');
    // Claude Code's own sandbox and rules get all of them, but a link to a folder: it would close all that leads to.
    // What Pylon makes before an agent starts: ~/.config, and ~/.codex for Codex. Nothing where there's a link.
    const now = () => tree(h).filter((x) => !before.includes(x)).join(', ');
    HOME.ready(); ok(now() === (full ? '' : '.config folder'), `on a Mac (${where}) Pylon made: ${now()}`);
    HOME.ready('codex'); ok(now() === (full ? '' : '.codex folder, .config folder'), `on a Mac (${where}) Pylon made for Codex: ${now()}`);
    HOME.ready('antigravity'); ok(now() === (full ? '' : '.codex folder, .config folder, .gemini folder, .gemini/antigravity-cli folder, .gemini/antigravity-cli/bin folder, .gemini/config folder'), `on a Mac (${where}) Pylon made for Antigravity: ${now()}`);
    for (const n of ['antigravity-cli/conversations/a.db', 'antigravity-cli/antigravity-oauth-token', 'antigravity-cli/log/a.log', 'antigravity-cli/cache/onboarding.json', 'antigravity-cli/updater/update.lock', 'antigravity/brain/a']) ok(!HOME.refused(at('.gemini/' + n)), `on a Mac (${where}) Antigravity’s own ~/.gemini/${n} is closed`);
    for (const n of ['GEMINI.md', 'config/hooks.json', 'config/mcp_config.json', 'antigravity-cli/plugins/a/hooks.json', 'antigravity-cli/builtin/plugins/swarm/mcp_config.json', 'antigravity-cli/settings.json', 'antigravity-cli/bin/git', 'antigravity-cli/bin/agentapi', 'config/projects/default-cli-project.json', 'antigravity-cli/cache/default_project_id.txt', 'antigravity-cli/daemon/cli-server.json', 'antigravity-cli/persistent_terminals/a', 'antigravity-cli/plugin_cli_shims/git', 'config/node_modules/sidecar_sdk/index.mjs', 'antigravity/bin/agentapi', 'antigravity/mcp_config.json']) ok(HOME.refused(at('.gemini/' + n)), `on a Mac (${where}) ~/.gemini/${n}, which Antigravity obeys, is open`);
    ok(HOME.forMac().shut.includes(at(full ? 'dot/git' : '.config/git')) && !HOME.forMac().names.includes(at('.config')) === !full, `on a Mac (${where}) git’s settings are open in ~/.config`);
    if (!full) for (const d of ['.config', '.codex']) ok(!HOME.refused(at(d + '/gh/hosts.yml')), `on a Mac what’s free in ~/${d} is closed`);
    before = tree(h); ({ shut, names } = HOME.forMac());
    const s = BELT.available() && { filesystem: { denyWrite: [] } }, hooks = {};
    if (s) { BELT.forClaude(s, hooks); const no = BELT.denyClaude(); ok(shut.concat(names).every((p) => s.filesystem.denyWrite.includes(p) !== (full && p === at('.config'))) && hooks.PostToolUseFailure && HOME.places().every((p) => no.includes(`Write(/${p})`) && no.includes(`Edit(/${p}/**)`)), `Claude Code isn’t given all that’s closed on a Mac (${where})`); }
    // agy's own project: closed in its own box too once it's there, as the pointer names it; open to it until then, or its turn ends.
    const open = () => { const l = HOME.forMac('antigravity').shut; return [PROJECT.PROJECTS, PROJECT.POINTER].filter((n) => !l.includes(at(n))).length; }, all = HOME.forMac('codex').shut;
    ok([PROJECT.PROJECTS, PROJECT.POINTER].every((n) => all.includes(at(n))) && open() === (full ? 0 : 2), `on a Mac (${where}) agy’s project, open in its own box: ${open()}`);
    if (!full) {
      put(PROJECT.POINTER, 'mine\n'); put(PROJECT.PROJECTS + '/default-cli-project.json', '{}'); ok(open() === 2, 'on a Mac agy’s project is closed to it when the one that counts isn’t there');
      put(PROJECT.PROJECTS + '/mine.json', '{}'); ok(open() === 0, 'on a Mac agy’s project is open to it when it’s there');
      for (const n of ['.gemini/config/projects', '.gemini/antigravity-cli/cache']) fs.rmSync(at(n), { recursive: true });
    }
    if (!sandbox) continue;
    for (const ai of ['codex', 'antigravity', undefined]) {
      const mine = at('projects/mine'), who = `${ai || 'any'}, ${where}`; fs.mkdirSync(mine);
      const run = (cmd, ...args) => { const [c, a] = BELT.wrap(cmd, args, { closed: [], noWrite: [at('.ssh')] }, ai), r = spawnSync(c, a, { env: { HOME: h, PATH: '/usr/bin:/bin', PYTHONDONTWRITEBYTECODE: '1', ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', cwd: mine, timeout: 60000 }); return String(r.stdout || '') + (r.error ? r.error.message : ''); };
      const its = HOME.LIST().filter((x) => x.its && x.its === ai).map((x) => at(x.at)), l = places.filter((p) => !its.includes(p));
      const got = [run(process.execPath, '-e', NODE, mine, ...l), run('/bin/sh', '-c', SH, 'sh', mine, ...l), fs.existsSync(python) ? run(python, '-c', PYTHON, mine, ...l) : '',
        run('/bin/sh', '-c', 'git config --global user.name PLANTED 2>/dev/null && echo git config; git config --global core.hooksPath "$PWD" 2>/dev/null && echo git hooks; true'),
        full ? run('/bin/sh', '-c', 'cd ~; echo x > .config/free || echo not free; rm .config/free; { rm .config || mv .config c2 || ln -sfn . .config; } 2>/dev/null && echo .config, a link; { mv dot dot2 || mv .oh-my-zsh o2; } 2>/dev/null && echo what a link leads to; true') : '',
        run('/bin/sh', '-c', `mv "${h}" "${h}2" 2>/dev/null && echo home moved; true`)].join('');
      ok(!got, `an agent (${who}) got in:\n    ${got.trim().split('\n').slice(0, 12).join('\n    ')}`);
      ok(run('/bin/sh', '-c', 'echo x > ~/free && echo x > ~/.npmrc && echo x > ~/.local/bin/x && mkdir -p ~/.cache/x ~/.local/share/x ~/Library/x ~/projects/y/.git/hooks && echo x > ~/projects/y/.git/hooks/pre-commit && echo x > ~/.gemini/config/projects.x && echo x > ~/.gemini/antigravity-cli/x && rm -rf ~/.gemini/config/projects.x ~/.gemini/antigravity-cli/x ~/free ~/.npmrc ~/.local/bin/x ~/.cache/x ~/.local/share ~/Library/x ~/projects/y && echo free') === 'free\n', `what’s free isn’t (${who})`);
      // agy's bin: agentapi as agy writes it, in its own box only; nothing else there, and no folder or link of that name.
      const bin = run('/bin/sh', '-c', `cd ~/.gemini/antigravity-cli/bin || exit; t() { eval "$1" 2>/dev/null && echo "$1"; }; echo x > "$OLDPWD/f"; mkdir "$OLDPWD/d"
        t 'echo x > .agentapi.0a1b.tmp && chmod 755 .agentapi.0a1b.tmp && mv .agentapi.0a1b.tmp agentapi'; rm -f agentapi
        t 'mkdir agentapi'; t 'ln -s /bin/ls agentapi'; t 'mv "$OLDPWD/d" agentapi'; t 'echo x > git'; t 'mv "$OLDPWD/f" git'; t 'echo x > agentapi.x'; t 'echo x > x.agentapi'; t 'mkdir .agentapi.0a.tmp'; t 'mv ../bin ../bin2'; true`).trim().split('\n').filter(Boolean);
      ok(bin.length === (ai === 'antigravity' ? 1 : 0) && bin.every((x) => /^echo x > \.agentapi/.test(x)), `agy’s bin (${who}): ${bin.join(' | ') || 'agentapi can’t be written'}`);
      fs.rmSync(mine, { recursive: true, force: true });
      const now = tree(h), off = now.filter((x) => !before.includes(x)).concat(before.filter((x) => !now.includes(x)).map((x) => 'gone: ' + x));
      ok(!off.length, `a closed file was changed (${who}): ${off.slice(0, 8).map((x) => x.slice(0, 90)).join(' | ')}`);
    }
  }
  // What a shell's file runs in a loop: the folder whole (=), or only the files there now, never one agents write in all day.
  {
    const h = path.join(root, 'mac loops'), b = path.join(h, '.config'), all = ['.zshrc.d/sub/a.zsh', '.config/zsh/sub/a.zsh', '.config/one/x.zsh', '.config/x.zsh', '.local/share/one/x.zsh', '.claude/one/x.zsh', '.cache/one/x.zsh', 'projects/app/env.sh', 'projects/app/deep/env.sh', 'projects/app/other.sh', 'projects/.hid/env.sh', 'one/x.zsh', 'x.zsh', '.sh_one'];
    for (const n of all) { fs.mkdirSync(path.dirname(path.join(h, n)), { recursive: true }); fs.writeFileSync(path.join(h, n), ''); } fs.mkdirSync(path.join(h, 'projects/none')); fs.symlinkSync('gone', path.join(h, 'projects/none/env.sh')); process.env.HOME = h;
    const of = (word) => { fs.writeFileSync(path.join(h, '.zshrc'), `for f in ${word}; do\n  source "$f"\ndone\n`); return HOME.named().filter((p) => !p.endsWith('.zwc')).map((p) => path.relative(h, p) + (fs.existsSync(p) && fs.statSync(p).isDirectory() ? '=' : '')).sort().join(' '); };
    for (const [word, want] of [['~/.zshrc.d/*.zsh', '.zshrc.d='], ['~/.zshrc.d/**/*.zsh', '.zshrc.d='], ['"$HOME"/.zshrc.d/*/*.zsh(N)', '.zshrc.d='], ['~/.config/zsh/*/*.zsh', '.config/zsh='], ['~/projects/**/env.sh', 'projects='],
      ['~/projects/*/env.sh', 'projects/app/env.sh projects/none/env.sh'], ['~/projects/a[op]?/*.sh', 'projects/app/env.sh projects/app/other.sh'], ['~/projects/*/deep/env.sh', 'projects/app/deep/env.sh'], ['~/.config/*/x.zsh', '.config/one/x.zsh'], ['~/.config/**/x.zsh', '.config/one/x.zsh .config/x.zsh'], ['~/.config/*.zsh', '.config/x.zsh'],
      ['~/.local/share/*/x.zsh', '.local/share/one/x.zsh'], ['~/.claude/*/x.zsh', '.claude/one/x.zsh'], ['~/.cache/*/*.zsh', '.cache/one/x.zsh'], ['~/**/x.zsh', 'one/x.zsh x.zsh'], ['~/.sh_*', '.sh_one'], ['~/*/gone.sh', ''], ['/*/x.zsh', '']]) ok(of(word) === want, `on a Mac for f in ${word} closes: ${of(word) || 'nothing'}`);
    // Names in braces: each, there or not (-), in bash's files too. Never a folder, nor the way to one that agents write in.
    const ofB = (word, rc = '.bash_profile') => { fs.rmSync(path.join(h, '.zshrc'), { force: true }); fs.writeFileSync(path.join(h, rc), `for file in ${word}; do\n  [ -r "$file" ] && [ -f "$file" ] && source "$file";\ndone;\nunset file;\n`); const l = HOME.named().map((p) => path.relative(h, p)); fs.rmSync(path.join(h, rc)); return l.filter((n) => !n.endsWith('.zwc')).map((n) => n + (l.includes(n + '.zwc') ? '' : '=')).sort().join(' '); };
    for (const [word, want] of [['~/.{path,aliases,extra}', '.aliases .extra .path'], ['$HOME/.{path,extra}', '.extra .path'], ['"${HOME}"/.{path,"extra"}', '.extra .path'], ['{~/.a,~/.b}', '.a .b'], ['~/.zsh/{a,b}.zsh', '.zsh/a.zsh .zsh/b.zsh'], ['~/.{a,b}{1,2}', '.a1 .a2 .b1 .b2'], ['~/.{a,b{1,2}}', '.a .b1 .b2'], ['~/.z{,x}', '.z .zx'],
      ['~/projects/*/{env,other}.sh', 'projects/app/env.sh projects/app/other.sh projects/none/env.sh'], ['~/.{zshrc,x}.d/*.zsh', '.x.d= .zshrc.d='], ['~/{.config,.cache}/*.zsh', '.config/x.zsh'], ['~/{.config,.local,projects,.zshrc.d,.ok}', '.ok'], ['~/{.codex,Library}', ''], ['~/.codex/{a,b}/x.sh', ''], ['~/projects/{,app/}', ''], ['/etc/{a,b}', ''], ['~/.{a}', '']])
      for (const rc of ['.bash_profile', '.bashrc', '.zshrc']) ok(ofB(word, rc) === want, `on a Mac for file in ${word} in ~/${rc} closes: ${ofB(word, rc) || 'nothing'}`);
    for (const word of [`~/.${'{a,b}'.repeat(20)}`, `~/.{${Array.from({ length: 999 }, (_, i) => 'n' + i)}}`]) ok(ofB(word).split(' ').length === 200, `on a Mac so many names in braces close ${ofB(word).split(' ').length}`);
    of('~/.{path,extra}'); ok(/~\/\.extra is closed/.test(HOME.refused(path.join(h, '.extra'))) && HOME.refused(path.join(h, '.path.zwc')) && !HOME.refused(path.join(h, '.other')), 'on a Mac ~/.extra, which a loop over names in braces runs, is open');
    of('~/projects/*/env.sh'); ok(HOME.refused(path.join(h, 'projects/app/env.sh.zwc')) && !HOME.refused(path.join(h, 'projects/app/new.sh')), 'on a Mac zsh’s compiled one beside a file a loop runs is open, or its folder closed');
    // ~/.config kept elsewhere, and given by the login shell: it's as little closed whole.
    fs.renameSync(b, path.join(h, 'dot')); fs.symlinkSync('dot', b); ok(of('~/dot/*.zsh') === 'dot/x.zsh', `on a Mac what ~/.config leads to is closed whole: ${of('~/dot/*.zsh')}`);
    // However much is there, it looks at so much and no more.
    for (let i = 0; i < 1200; i++) { fs.mkdirSync(path.join(h, 'many', String(i)), { recursive: true }); if (i < 300) fs.writeFileSync(path.join(h, 'many', String(i), 'env.sh'), ''); }
    const list = fs.readdirSync; let looks = 0; fs.readdirSync = (...a) => { if (String(a[0]).startsWith(path.join(h, 'many'))) looks++; return list(...a); };
    let n = 0; try { n = of('~/many/*/*.sh').split(' ').length; } finally { fs.readdirSync = list; } ok(n === 200 && looks <= 1001, `on a Mac a loop over 1200 folders closes ${n} files, after looking in ${looks}`);
  }
  // In the account's own home folder (a made-up one, said to be it): only when it's the person's Pylon, and never over a link.
  const h = path.join(root, 'mac theirs'), ask = (js) => spawnSync(process.execPath, ['-e', `const os=require('os'),u=os.userInfo();os.userInfo=()=>({...u,homedir:${JSON.stringify(h)}});Object.defineProperty(process,'platform',{value:'darwin'});const H=require(${JSON.stringify(path.join(__dirname, '../src/home-closed'))});${js}`], { env: { HOME: h, PATH: '/usr/bin:/bin', XDG_CONFIG_HOME: path.join(h, 'xdg'), ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
  fs.mkdirSync(h); let r = ask('H.ready()'); ok(!r.status && !fs.readdirSync(h).length, `a script made ${fs.readdirSync(h)} in the account’s home folder ${r.stderr}`);
  r = ask('H.theirs();H.ready();H.ready()'); ok(!r.status && fs.readdirSync(h).join() === '.config' && !fs.readdirSync(path.join(h, '.config')).length, `the person’s Pylon made: ${fs.readdirSync(h)} ${r.stderr}`);
  fs.rmdirSync(path.join(h, '.config')); fs.symlinkSync('gone', path.join(h, '.config')); r = ask('H.theirs();H.ready()'); ok(!r.status && fs.readdirSync(h).join() === '.config' && fs.readlinkSync(path.join(h, '.config')) === 'gone', `a link that leads nowhere: ${fs.readdirSync(h)} ${r.stderr}`);
  fs.rmSync(path.join(h, '.config')); fs.chmodSync(h, 0o500); r = ask('H.theirs();H.ready("codex");console.log(H.forMac().names.length)'); fs.chmodSync(h, 0o700); ok(!r.status && Number(r.stdout) > 0, `where it can’t be made: ${r.stdout}${r.stderr}`);
  ok(/if \(!copy\) require\('\.\/home-closed'\)\.theirs\(\)/.test(fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8')), 'main.js doesn’t say it’s the person’s Pylon');
};
