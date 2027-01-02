'use strict';
// What lies in the home folder and is run or obeyed outside every sandbox: by Pylon itself (its login shell, its git,
// the AIs it starts, its own window) or by the person's terminal. An agent that writes there runs as Pylon, past its
// limits, so for agents and all they start it's only to be read. Nothing else of the home folder is: what's here says
// what obeys it. One list for a server (bubble.js) and a Mac (seatbelt.js, and Claude Code's own sandbox).
// The person's own terminal, the Run button, and Pylon putting in or updating an AI have no sandbox, so they write there.
// On a Mac, the person's own computer, only what starts by itself is closed (the shell's files, git's settings, what Claude,
// Codex and Antigravity obey, launchd's), not the programs on the PATH or what npm and curl obey (on: SERVER). Nothing of
// it is made or moved there: its sandbox goes by paths, so it closes one that isn't there too. Only a few empty folders
// are made (ready).
const fs = require('fs');
const os = require('os');
const path = require('path');
const KEEP = require('./keep');
const MACS = require('./home-mac');
const WORDS = require('./shell-words');
const PROJECT = require('./agy-project');

const home = () => os.homedir();
const kind = (p) => { try { const s = fs.lstatSync(p); return s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'dir' : 'file'; } catch (e) { return ''; } };
const has = (...l) => l.some((p) => fs.existsSync(p));

// One that isn't there can't be closed, and an agent could make it: so it's made, in a form that changes nothing.
// DIR: an empty folder. A text: a file with that in it. null: closed when it's there, as an empty one would change something.
const DIR = Symbol('a folder');
const MADE = 'Made by Pylon, so that no agent can put one here. Yours to change.';
const sh = (rest) => `# ${MADE}\n${rest || ''}`;
const SHELL = 'the shell runs it as it starts', GIT = 'git obeys it, and can be told there to run a program', PROGRAM = 'programs are looked for there first';
const CLAUDE = 'Claude Code obeys it (hooks, tools, what it’s told)', CODEX = 'Codex obeys it (hooks, tools, what it’s told)';
const AGY = 'Antigravity obeys it (hooks, tools, what it’s told)';
const WINDOW = 'Pylon’s own window loads the programs named there';
const list = (names, why, make) => names.map((at) => ({ at, why, make }));
// on: where it counts, when not in both.
const SERVER = 'linux', MAC = 'darwin', mac = () => process.platform === MAC;
const only = (on, l) => l.map((x) => Object.assign(x, { on }));
const ZSH = ['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.zlogout'];

const LIST = () => ALL().filter((x) => !x.on || (x.on === MAC) === mac());
const ALL = () => [
  // bash reads the first of .bash_profile, .bash_login and .profile: each one made leads to the next.
  { at: '.bash_profile', why: SHELL, make: sh('[ -r ~/.bash_login ] && . ~/.bash_login\n') },
  { at: '.bash_login', why: SHELL, make: sh('[ -r ~/.profile ] && . ~/.profile\n') },
  // .bash_aliases and the completions: Ubuntu's .bashrc runs them.
  ...list(['.profile', '.bashrc', '.bash_logout', '.bash_aliases', '.bash_completion', '.config/bash_completion'], SHELL, sh()),
  ...only(SERVER, list(['.local/share/bash-completion'], SHELL, DIR)), // (run at a Tab, not at the start)
  { at: '.inputrc', why: 'the shell obeys it: what a key types', make: sh('$include /etc/inputrc\n') },
  // zsh runs .zshrc.zwc (made by zcompile) in place of .zshrc, also when there's no .zshrc; one that isn't compiled it passes over (run).
  // And what it keeps of its completions: compinit makes a made one anew, and has it do so where it takes it unread (compinit -C).
  ...(mac() || has('/bin/zsh', '/usr/bin/zsh') ? [...list([...ZSH, ...ZSH.map((n) => n + '.zwc'), '.zcompdump.zwc'], SHELL, sh()), { at: '.zcompdump', why: SHELL, make: sh('compinit -u -d "$_comp_dumpfile"\n') }] : []),
  // Terminal has the shell run what it kept of the window (/etc/zshrc_Apple_Terminal).
  ...only(MAC, list(['.zsh_sessions', '.bash_sessions'], SHELL)),
  ...only(MAC, list(['Library/LaunchAgents'], 'macOS starts the programs named there')),
  ...(mac() || has('/usr/bin/fish', '/usr/local/bin/fish') ? list(['.config/fish'], SHELL, DIR) : []),
  // A login as Pylon's user starts that user's services, with these (run: both do).
  ...only(SERVER, list(['.config/systemd', '.config/environment.d', '.local/share/systemd'], 'the user’s services start from it', DIR)),

  { at: '.gitconfig', why: GIT, make: sh() },
  { at: '.config/git', why: GIT, make: DIR },
  ...only(SERVER, [
    { at: '.npmrc', why: 'npm obeys it, and Pylon installs with npm', make: `; ${MADE}\n` },
    // (Without the first, curl reads the second.)
    { at: '.config/curlrc', why: 'curl obeys it, and Pylon installs with curl', make: sh() },
    { at: '.curlrc', why: 'curl obeys it, and Pylon installs with curl', make: sh(`config = "${path.join(home(), '.config', 'curlrc')}"\n`) },

    // (~/bin: Ubuntu's .profile puts it on the PATH once it's there.)
    ...list(['.local/bin', 'bin'], PROGRAM, DIR),
    ...list(['.local/share/claude', '.claude/local'], 'an AI’s program lies there', DIR),
    // (npm's, and Python's: whatever Python starts runs a usercustomize.py or a .pth in its packages there, a tile or a watch too.)
    { at: '.local/lib', why: 'programs take their parts from there, and Python runs what it finds in its packages', make: DIR },

    ...list(['.config/gtk-3.0', '.config/vulkan', '.local/share/vulkan'], WINDOW, DIR),
  ]),

  ...list(['.claude/settings.json', '.claude/settings.local.json'], CLAUDE, '{}\n'),
  ...list(['.claude/CLAUDE.md', '.claude/AGENTS.md', '.claude/loop.md', 'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md'], CLAUDE, ''), // (those in the home folder are above every agent's own; an empty loop.md is as none at /loop)
  ...list(['.claude/hooks', '.claude/skills', '.claude/agents', '.claude/commands', '.claude/plugins', '.claude/rules', '.claude/output-styles', '.claude/workflows'], CLAUDE, DIR),
  { at: '.claude.json', why: CLAUDE, make: '{}\n' },
  // .config.json it takes in place of .claude.json; up to 2.1.296 an empty one too (2.1.299 passes over it): the person's account
  // and MCP servers were gone. So it's never made (docs/SERVER.md says what that leaves open). .mcp.json goes for all below the home folder (run).
  { at: '.claude/.config.json', why: CLAUDE, make: null },
  { at: '.mcp.json', why: CLAUDE, make: '{"mcpServers":{}}\n' },
  // It runs the first before every command, and what's in the second for that conversation. It writes both itself, outside.
  ...list(['.claude/shell-snapshots', '.claude/session-env'], 'Claude Code runs it before its commands', DIR),

  ...list(['.codex/config.toml', '.codex/.env'], CODEX, sh()),
  { at: '.codex/hooks.json', why: CODEX, make: '{}\n' },
  { at: '.codex/AGENTS.md', why: CODEX, make: '' },
  ...list(['.codex/AGENTS.override.md', 'AGENTS.override.md'], CODEX, null), // (an empty one would hide the AGENTS.md beside it)
  ...list(['.codex/rules', '.codex/agents', '.codex/plugins', '.codex/prompts', '.agents'], CODEX, DIR),
  // its: that AI's program writes there itself (Codex, the skills it comes with); its agent can't all the same (forCodex).
  // Not on a Mac, where program and agent have one box: Codex goes on without, and puts them in when Pylon asks it something, outside.
  { at: '.codex/skills', why: CODEX, make: DIR, ...(mac() ? {} : { its: 'codex' }) },

  // Antigravity isn't on a server yet. Each of these it ran or read in a made-up home, from both folders (agy 1.6.7; `agy
  // models`, which Pylon runs outside, starts what mcp_config.json names); of config.json, sidecars and settings.json its
  // documentation says it. The rest of ~/.gemini is its own to write: its sign-in, what it remembers, its log.
  // builtin: what it comes with. An MCP server planted in its plugin swarm ran by `agy models` too, which also unpacks it, outside.
  ...only(MAC, [
    ...list(['.gemini/config', '.gemini/antigravity-cli'].flatMap((d) => ['hooks.json', 'mcp_config.json', 'plugins', 'plugins.json', 'skills', 'skills.json', 'rules', 'rules.json', 'agents'].map((n) => `${d}/${n}`)), AGY),
    ...list(['.gemini/GEMINI.md', '.gemini/AGENTS.md', '.gemini/config/GEMINI.md', '.gemini/config/AGENTS.md', '.gemini/skills', '.gemini/config/config.json', '.gemini/config/sidecars', '.gemini/antigravity-cli/builtin', '.gemini/antigravity-cli/settings.json'], AGY),
    // First on the PATH of every command of agy's: a git put there ran in the person's own. agy itself puts one file there, anew
    // before each command (its path in it), and no command runs when it can't: that one its own box leaves open (lets).
    { at: '.gemini/antigravity-cli/bin', why: 'Antigravity looks for programs there first', lets: { ai: 'antigravity', name: '(agentapi|\\.agentapi\\.[0-9a-f]+\\.tmp)' } },
    // What the person lets it do without asking, and which of those counts (agy-project.js).
    ...list([PROJECT.PROJECTS, PROJECT.POINTER], 'Antigravity keeps there what it may do without asking').map((x) => (PROJECT.there() ? x : { ...x, its: 'antigravity' })),
    // Only read in agy, not seen at work: where its shared server is (Pylon's turns have none), what runs its sidecars, and what
    // its terminals and a plugin's programs start from. The last two agy may have to write in a turn: open in its own box.
    ...list(['.gemini/antigravity-cli/daemon', '.gemini/config/node_modules'], AGY),
    ...list(['.gemini/antigravity-cli/persistent_terminals', '.gemini/antigravity-cli/plugin_cli_shims'], AGY).map((x) => ({ ...x, its: 'antigravity' })),
    // The Antigravity app's own folder (its names only looked at; agy never writes there).
    ...list(['bin', 'builtin', 'lib', 'hooks.json', 'mcp_config.json', 'plugins', 'skills', 'rules', 'agents', 'settings.json'].map((n) => `.gemini/antigravity/${n}`), AGY),
  ]),
];

/* ---------- What those name themselves ---------- */
const read = (p) => { try { return fs.statSync(p).size < 1e6 ? fs.readFileSync(p, 'utf8') : ''; } catch (e) { return ''; } };
// A path as a shell file or git writes it: ~, $HOME, and names given a plain value in the same file. '': can't be told.
function told(word, text) {
  const value = (n, or) => { const m = new RegExp(`(?:^|[\\s;])${n}=(?:"([^"\\n]*)"|'([^'\\n]*)'|([^\\s;"'#]+))`, 'm').exec(text || ''); return n === 'HOME' ? home() : m ? m[1] || m[2] || m[3] || '' : or || ''; };
  let p = word.replace(/^(["'])(.*)\1$/, '$2').replace(/^~(?=\/)/, home());
  for (let i = 0; i < 4 && /\$/.test(p); i++) p = p.replace(/\$\{(\w+)(?::?-([^}]*))?\}|\$(\w+)/g, (x, a, or, b) => value(a || b, or));
  return /[$`*?]/.test(p) || !path.isAbsolute(p) ? '' : path.normalize(p);
}
const inHome = (p) => p.startsWith(home() + '/');
// What the shell's files run from elsewhere in the home folder (nvm's, cargo's), and what git's settings take in.
function named() {
  const out = new Set(), at = (n) => path.join(home(), n);
  const shell = ['.bash_profile', '.bash_login', '.profile', '.bashrc', '.bash_aliases', '.zshenv', '.zprofile', '.zshrc', '.zlogin'].map(at), git = ['.gitconfig', '.config/git/config'].map(at);
  if (mac()) { const m = MACS.moved(['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.config/git/config'], ENV, zdot()); shell.push(...m.filter((p) => !/config$/.test(p))); git.push(...m.filter((p) => /config$/.test(p))); }
  for (let i = 0; i < shell.length && i < 60; i++) {
    const text = read(shell[i]);
    for (const m of text.matchAll(/(?:^|[\s;&|({])(?:\\?\.|source)[ \t]+("[^"\n]+"|'[^'\n]+'|[^\s;&|)]+)/gm)) {
      const p = told(m[1], text);
      if (p && inHome(p) && (mac() || kind(p)) && !out.has(p)) { out.add(p); shell.push(p); if (mac()) for (const q of [p + '.zwc', ...MACS.folderOf(p)]) out.add(q); }
    }
    if (mac()) for (const p of MACS.loops(text, told, ENV).concat(told('$ZSH_CUSTOM', text)).filter((x) => x && inHome(x))) out.add(p);
  }
  for (let i = 0; i < git.length && i < 30; i++) for (const m of read(git[i]).matchAll(/^\s*(path|hooksPath|attributesFile)\s*=\s*(.+?)\s*$/gim)) {
    const w = m[2].replace(/^"(.*)"$/, '$1'), p = told(/^[~/]/.test(w) ? w : path.join(path.dirname(git[i]), w));
    if (p && inHome(p) && (mac() || kind(p)) && !out.has(p)) { out.add(p); if (/^path$/i.test(m[1])) git.push(p); }
  }
  // (oh-my-zsh's name for .zcompdump has the machine's in it.)
  if (!mac()) try { for (const n of fs.readdirSync(home())) if (/^\.zcompdump-/.test(n)) out.add(at(n)); } catch (e) { /* not there */ }
  // (codex --profile work goes by work.config.toml. One that isn't there nobody starts Codex with: it ends then.)
  for (const d of new Set([at('.codex'), mac() && ENV.CODEX_HOME].filter(Boolean))) try { for (const n of fs.readdirSync(d)) if (/\.config\.toml$/i.test(n)) out.add(path.join(d, n)); } catch (e) { /* not there */ }
  return [...out];
}
// The PATH the login shell gave (claude.js says it): its folders in the home folder, with what npm puts beside them.
// env: all of what it gave: a Mac's person may keep these files elsewhere (ZDOTDIR, XDG_CONFIG_HOME).
let PATHS = [], ENV = process.env;
const zdot = () => told('$ZDOTDIR', read(path.join(home(), '.zshenv')));
function onPath(PATH, env) {
  if (env) ENV = env;
  if (mac()) return;
  const l = String(PATH || '').split(':').map((d) => path.normalize(d).replace(/\/$/, '')).filter(inHome);
  PATHS = [...new Set(l.flatMap((d) => (path.basename(d) === 'bin' && path.dirname(d) !== home() ? [d, path.join(path.dirname(d), 'lib', 'node_modules')] : [d])))];
}

/* ---------- For a sandbox ---------- */
// On a Mac nothing is made in the person's own home folder, whoever asks: only in a made-up one (HOME says another than the account's).
function mayMake() {
  if (process.platform === 'linux') return true;
  try { return KEEP.real(home()) !== KEEP.real(os.userInfo().homedir); } catch (e) { return false; }
}
function make(p, what) {
  if (!mayMake()) return;
  try {
    if (what === DIR) fs.mkdirSync(p, { recursive: true });
    else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, what, { flag: 'wx' }); } // (never over one that's there)
  } catch (e) { if (e.code !== 'EEXIST') console.error(`Couldn’t make ${p}, so an agent can:`, e.message); }
}
// All of them as they're there now, by their full path. One that leads elsewhere is closed where it leads.
// ai: the AI whose program is to run in that sandbox.
function closed(ai) {
  if (mac()) return forClaudes(ai);
  const l = LIST().map((x) => Object.assign({}, x, { p: path.join(home(), x.at) })).concat(PATHS.map((p) => ({ p, make: DIR })));
  for (const x of l) if (x.make !== null && !kind(x.p)) make(x.p, x.make);
  return [...new Set(l.filter((x) => !x.its || x.its !== ai).map((x) => x.p).concat(named()))].filter(kind);
}

// A folder above these that isn't there can't be made by an agent (home-mac.js). So Pylon makes ~/.config before an agent starts:
// many Macs have none, and gh and many more keep their settings in it. And ~/.codex for Codex, ~/.gemini with its two and bin for
// Antigravity, which have the box round them whole and can't make them in it; Claude Code makes its own, outside.
// Only where there's nothing, not even a link that leads nowhere.
// In the account's own home folder only for the person's Pylon, which says so as it starts (theirs, main.js): no script does, nor a copy.
let THEIRS = false;
const theirs = () => { THEIRS = true; };
function ready(ai) {
  if (!mac() || !(THEIRS || mayMake())) return;
  for (const n of ['.config', ...(ai === 'codex' && !ENV.CODEX_HOME ? ['.codex'] : []), ...(ai === 'antigravity' ? ['.gemini', '.gemini/config', '.gemini/antigravity-cli', '.gemini/antigravity-cli/bin'] : [])]) {
    const p = path.join(home(), n);
    try { fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') try { fs.mkdirSync(p, { mode: 0o700 }); } catch (x) { /* made meanwhile, or not to be made: closed, as it was */ } }
  }
}

// A Mac's: { shut, names } (home-mac.js), there or not. lets: of what's shut, the files that AI's own box leaves open: [folder, name as a pattern].
const onMac = (ai) => { const l = LIST().filter((x) => !x.its || x.its !== ai).map((x) => x.at); return [...new Set(l.map((at) => path.join(home(), at)).concat(MACS.moved(l, ENV, zdot()), named()))]; };
const forMac = (ai) => Object.assign(MACS.paths(onMac(ai)), { lets: LIST().filter((x) => x.lets && x.lets.ai === ai).map((x) => [MACS.way(path.join(KEEP.real(home()), x.at)).end, x.lets.name]) });
// Claude Code's own sandbox knows no names: it follows a link and closes all it leads to. So a link to a folder (~/.config kept
// elsewhere) isn't told: what's closed in it is, and macOS keeps the folders above those in their place.
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };
const forClaudes = (ai) => { const m = forMac(ai); return [...new Set(onMac(ai).concat(m.shut, m.names.filter((p) => !isDir(p))))]; };

/* ---------- For Pylon itself ---------- */
// What it writes for an agent (pyl notes export --out, a file fetched) has no sandbox round it: pylon.js's mayTouch asks
// refused() of a path an agent names, and guard.js takes places() for a link that leads there. Also those that aren't there.
const places = () => (mac() ? onMac() : LIST().map((x) => x.at).concat([...PATHS, ...named()].map((p) => path.relative(home(), p))).map((at) => path.join(home(), at)));
// p: a full path, no links in it; moved: it goes elsewhere, and what's in it too. → what the agent is told, '' when it may be.
function refused(p, moved) {
  const as = mac() ? MACS.fold : (x) => x, q = as(p);
  const d = places().find((x) => { const r = as(KEEP.real(x)); return q === r || q.startsWith(r + '/') || (moved && r.startsWith(q + '/')); });
  if (!d && mac()) { const n = missing().find((x) => as(path.join(KEEP.real(home()), x.at)) === q); if (n) return words(n); }
  return d ? words(inOne(d) || { at: path.relative(home(), d), why: 'what’s run or obeyed in the home folder names it' }) : '';
}

/* ---------- What an agent is told ---------- */
// A Mac's folders that aren't there, and so can't be made (home-mac.js, ready).
const missing = () => { const b = KEEP.real(home()); return forMac().names.filter((p) => !kind(p) && p.startsWith(b + '/')).map((p) => ({ at: path.relative(b, p), why: 'it isn’t there yet, and what would be in it is run or obeyed', above: true })); };
const every = () => LIST().concat(PATHS.map((d) => ({ at: path.relative(home(), d), why: PROGRAM })), mac() ? onMac().filter(inHome).map((p) => ({ at: path.relative(home(), p), why: 'what’s run or obeyed in the home folder names it' })) : []);
const inOne = (p, all = every()) => { const as = mac() ? MACS.fold : (x) => x, q = as(path.resolve(p)); return all.find((x) => { const d = as(path.join(home(), x.at)); return q === d || q.startsWith(d + '/'); }); };
const words = (x) => `~/${x.at} is closed to agents${mac() ? '' : ' on a server'}, as it works outside your limits: ${x.why}. Don’t try it another way. If it’s what the user needs, give them the command, alone in a \`\`\`sh block: it gets a Run button, and runs as them.${mac() ? '' : ' A program for your own work goes in your project’s Tools folder (pyl tools help).'}`;
// A command about to run that writes straight into one (> ~/.bashrc): Claude Code refuses it by a rule, in words of its own.
// Only when it's sure (shell-words.js), also of where home is.
function shutWrite(command) {
  if (/\bHOME=/.test(command)) return '';
  let l = [];
  try { l = WORDS.writes(command); } catch (e) { return ''; } // (thousands of ( in one another: no room left to count them)
  l = l.map((w) => told(w)).filter(Boolean);
  const all = l.length ? every() : []; // (once: it reads the shell's files)
  for (const p of l) { const x = inOne(p, all); if (x) return words(x); }
  return '';
}
// What came back of a command that ran: only when a line of it says it was refused, and names one of these.
const NO = /read-only file system|device or resource busy|permission denied|operation not permitted|\b(EROFS|EBUSY|EACCES|EPERM)\b|cross-device link/i;
function shutCommand(command, back) {
  if (!NO.test(back)) return '';
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), lines = String(back).split('\n').filter((l) => NO.test(l)).join('\n');
  const all = every().concat(mac() ? missing() : []).sort((a, b) => b.at.length - a.at.length);
  const x = all.find((x) => new RegExp(`(?:${esc(home())}|~|\\$HOME|\\$\\{HOME\\})/${esc(x.at)}${x.above ? '(?![\\w/-])' : '(?![\\w-])'}`, mac() ? 'i' : '').test(lines));
  return x ? words(x) : '';
}

module.exports = { LIST, closed, forMac, ready, theirs, places, refused, onPath, named, shutWrite, shutCommand, DIR };
