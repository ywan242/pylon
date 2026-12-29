'use strict';
// A guest's conversation with an agent on a shared project (task.guest: { id, name, project, agent }), and the box
// its work is done in. Someone else types here, on the user's Mac: so nothing is open but what's named below,
// where the user's own agents have everything but what's closed (main.js, newRunner). Open are the project, as far as a guest has it
// (its copy of Code, Resources, and Tools to read), a folder of its own, and the programs commands need.
// The commands' boundary is the sandbox, the file tools' is --restricted with the same folders, and pyl's is mayPyl.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const KEEP = require('./keep');
const { siteOf } = require('./services');

const kids = (d) => { try { return fs.readdirSync(d).map((n) => path.join(d, n)); } catch (e) { return []; } };
const but = (d, names) => kids(d).filter((p) => !names.includes(path.basename(p)));
const under = (p, d) => p !== d && KEEP.within(p, d);

// Named: what of macOS a command needs. All else at the top of the disk, and in these, is closed, also what's there
// that Pylon has never heard of.
const TOP = ['bin', 'sbin', 'usr', 'System', 'Library', 'Applications', 'opt', 'private', 'dev', 'cores', 'nix', 'etc', 'tmp', 'var', 'home'];
function shut(home) {
  return [home, '/Users', '/Volumes', '/System/Volumes'].concat(but('/', TOP),
    but('/private', ['etc', 'var']), but('/private/var', ['select', 'db', 'run']), // sh, the time zones, the network's names
    ['Application Support', 'Logs', 'Caches', 'WebServer'].map((n) => path.join('/Library', n)),
    but('/opt', ['homebrew', 'local']), ['/opt/homebrew/var', '/opt/local/var', '/usr/local/var']); // (what databases keep)
}

// The programs that lie in the home folder (nvm's Node, a Python by uv): each one's own installation, never a folder
// that holds other things too (~/.local, with what apps keep in share): of those only the program itself.
const TOOLS = ['node', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'deno', 'tsx', 'python3', 'python', 'pip3', 'uv', 'ruby', 'go', 'cargo', 'rustc', 'java', 'git', 'jq', 'rg', 'ffmpeg'];
function programs(PATH, home) {
  const at = KEEP.real(home), out = new Set(), dirs = String(PATH || '').split(':').filter((d) => path.isAbsolute(d));
  for (const t of TOOLS) {
    const f = dirs.map((d) => path.join(d, t)).find((x) => { try { return fs.statSync(x).isFile(); } catch (e) { return false; } });
    if (!f || !under(KEEP.real(f), at)) continue;
    out.add(f); // the link too
    const p = KEEP.real(f), bin = path.dirname(p), root = path.dirname(bin);
    // …/versions/node/v24/bin/node: v24. A folder right in home (~/.local, ~/bin) isn't an installation.
    out.add(path.basename(bin) === 'bin' && path.relative(at, root).split(path.sep).length > 2 ? root : p);
  }
  return [...out];
}

// What Pylon passes on of the user's environment: their shell's own may hold keys. Claude Code needs its sign-in when that
// is a variable; it keeps those from the commands (CLAUDE_CODE_SUBPROCESS_ENV_SCRUB).
const ENV = /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_\w+|TERM|TZ|ANTHROPIC_\w+|CLAUDE_CONFIG_DIR|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|NODE_EXTRA_CA_CERTS)$/;
const env = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => ENV.test(k)));

// What each command starts with: a home and a folder for temporary files of its own, as programs look there for their settings and
// the user's are closed. Apple's git and make themselves, not the stand-ins in /usr/bin, which look for them anew
// each time when they can't keep what they found. No hooks from git's own samples: the sandbox lets nobody write those. Node goes by the sandbox's way to the internet only when it's told.
function starts({ PATH, tmp, connect }) {
  let dev = '';
  try { dev = fs.realpathSync('/var/db/xcode_select_link'); } catch (e) { dev = ['/Applications/Xcode.app/Contents/Developer', '/Library/Developer/CommandLineTools'].find((d) => fs.existsSync(d)) || ''; }
  const bins = dev ? ['usr/bin', 'Toolchains/XcodeDefault.xctoolchain/usr/bin'].map((d) => path.join(dev, d)).filter((d) => fs.existsSync(d)) : [], l = PATH.split(':').filter((d) => !bins.includes(d)), at = l.indexOf('/usr/bin');
  l.splice(at < 0 ? l.length : at, 0, ...bins);
  return { HOME: path.join(tmp, 'home'), TMPDIR: tmp, TMPPREFIX: path.join(tmp, 'zsh'), PATH: l.join(':'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_TEMPLATE_DIR: path.join(tmp, 'home'), NODE_USE_ENV_PROXY: '1', PYL_CONNECT: connect };
}

// copy, res, tools: the project's; work: its own folder; pylon: what pyl runs from; sock: where pyl finds Pylon.
function open({ work, copy, res, tools }) { const write = [work, copy, res].map(KEEP.real); return { write, read: write.concat(KEEP.real(tools)) }; }
function box({ home, pylon, sock, PATH, ...dirs }) {
  return { ...open(dirs), runs: programs(PATH, home).concat(pylon, sock || []), shut: [...new Set(shut(home).map(KEEP.real))] };
}
// Pylon itself reads and writes some of its files for it (an --out, an upload), outside the sandbox: there a link put in a
// folder's place, between the look at the path and its use, would lead out of the project. NO_LINKS (macOS's O_NOFOLLOW_ANY):
// the path has none in it, or it isn't opened. NONBLOCK: a pipe with that name would hold Pylon up.
const NO_LINKS = 0x20000000, NONBLOCK = fs.constants.O_NONBLOCK;
function opened(b, p, writing, flags) {
  const at = KEEP.real(p), no = () => new Error(`${p} isn’t part of the project.`);
  if (!within(b, at, writing)) throw no();
  if (writing) fs.mkdirSync(path.dirname(at), { recursive: true });
  let fd;
  try { fd = fs.openSync(at, flags | NO_LINKS | NONBLOCK, 0o644); } catch (e) { throw e.code === 'ELOOP' ? no() : e; }
  // (Two names for one file: the other may be anywhere.)
  try { const st = fs.fstatSync(fd); if (!st.isFile()) throw new Error(`${p} is ${st.isDirectory() ? 'a folder, not a file' : 'no plain file'}.`); if (st.nlink > 1) throw no(); } catch (e) { fs.closeSync(fd); throw e; }
  return fd;
}
function put(b, p, data) { const fd = opened(b, p, true, fs.constants.O_RDWR | fs.constants.O_CREAT); try { fs.ftruncateSync(fd); fs.writeFileSync(fd, data); } finally { fs.closeSync(fd); } }
function take(b, p) { const fd = opened(b, p, false, fs.constants.O_RDONLY); try { return fs.readFileSync(fd); } finally { fs.closeSync(fd); } }
const within = (b, p, writing) => (writing ? b.write : b.read).some((d) => KEEP.within(KEEP.real(p), d));

// pyl for a guest: these, and no others. Notes, files, agents and the like are the workspace's, not the
// project's. Products are only listed: one that's opened runs what the guest wrote as the user's own agents run things.
const PYL = { help: true, ping: true, ask: true, show: true, 'check-edits': true, changes: true, versions: true, version: true, products: ['list', 'ls'], product: ['list', 'ls'], tasks: ['inbox'], list: true, ls: true };
// The connections that are on (main.js usable), with what works on them. Left out: what takes the owner's screen for steps only a
// person at it can do (guide, manual, pay), what writes to their vault (save-secret, new-password), and download: a link on
// the site's page may lead to a file of another site they're signed in to.
const WEB = new Set(['open', 'back', 'forward', 'reload', 'read', 'text', 'find', 'click', 'type', 'select', 'key', 'scroll', 'wait', 'screenshot', 'shot', 'upload', 'requests', 'request', 'fetch', 'do', 'dialog', 'signed-in']);
const CONN = new Set(['web', 'api', 'ssh', 'memo']);
const HELP = `pyl changes save "<what changed>" [--about "…"]   joins your copy of Code into the project's, and theirs into yours
pyl changes                                       what was changed, by whom; pyl changes back <id> goes back to one
pyl products                                      what the project has made
pyl ask "<question>" --option "<answer>|<what it means>" …   asks who you work for; two to four answers, or none
pyl show <file> …                                 puts files of your folder under your answer
pyl list                                          the websites, APIs and servers this project may use, signed in by its owner
pyl memo <conn>                                   what to know about one: read it before you use it
pyl web <conn> open [<path>] | read | text | find "<words>" | click|type|select <ref|"words"> … | key <keys> | wait "<words>" | screenshot | upload <ref> <file> | do '<step>' '<step>' …
                                                  a website, only on its own address; pyl web <conn> requests | request <id> | fetch <path>: the calls it makes
pyl api <conn> <METHOD> <path> [--json '<body>'|@file] [--out <file>]   a call to an API, with its key
pyl ssh <conn> -- <command>                       a server; pyl ssh <conn> put <file> <path> | get <path> <file>`;
// '' : it may. Else why not.
function mayPyl(argv, ctx) {
  const verb = argv[0] || 'help', may = Object.prototype.hasOwnProperty.call(PYL, verb) ? PYL[verb] : false;
  if (ctx.crew) return 'Not here.';
  if (may === true || (may && may.includes(argv[1] || 'list'))) return verb === 'ask' && (ctx.attach || []).length ? 'Attach a file, by its path: only the project’s files are open here.' : '';
  if (CONN.has(verb)) {
    if (/^(help|--help|-h)$/.test(argv[1] || '')) return '';
    if (verb === 'web' && argv[1] === 'pylon') return 'Pylon itself isn’t open here: it’s the owner’s.';
    if (verb === 'web' && !WEB.has(argv[2] || 'open')) return `pyl web <conn> ${argv[2]} isn’t open here. What is: ${[...WEB].join(', ')}.`;
    if (verb === 'memo' && argv.length > 2) return 'A memo is only read here: it’s the owner’s. What will help later goes in Project memory.md.';
    return '';
  }
  return `pyl ${[verb].concat(may ? argv[1] : []).join(' ')} isn’t open here: this conversation has the project, not the rest of the Pylon it’s on. What there is:\n${HELP}`;
}
// A website that's on is that site, not the others: they share one set of sign-ins, so a page of another site, reached by an
// address or a link, would be the owner's own there.
const hostOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.host.replace(/^www\./, '') : ''; } catch (e) { return ''; } };
// Its signed-in page (home) counts only on the same site as its address: Pylon notes that one by itself, from where a tab was.
// HOSTS: there each name is someone else's site.
const HOSTS = /(^|\.)(vercel\.app|netlify\.app|github\.io|gitlab\.io|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|appspot\.com|run\.app|herokuapp\.com|onrender\.com|railway\.app|fly\.dev|replit\.app|repl\.co|surge\.sh|glitch\.me|myshopify\.com|blogspot\.com|wordpress\.com|tumblr\.com|notion\.site|webflow\.io|framer\.website|wixsite\.com|zendesk\.com|atlassian\.net|sharepoint\.com|cloudfront\.net|amazonaws\.com|azurewebsites\.net|windows\.net|cloudapp\.net|ngrok\.io|ngrok\.app|ngrok-free\.app|trycloudflare\.com|bubbleapps\.io|streamlit\.app|hf\.space|supabase\.co)$/;
function onSite(conn, url) {
  if (url === 'about:blank') return true;
  const h = hostOf(url), of = hostOf(conn.url), home = conn.home ? hostOf(conn.home) : '', bare = (x) => x.replace(/:\d+$/, '');
  if (!h || !of) return false;
  const all = [of].concat(home && !HOSTS.test(bare(of)) && siteOf(conn.home) && siteOf(conn.home) === siteOf(conn.url) ? home : []);
  return all.some((s) => h === s || h.endsWith('.' + s));
}
const awayFrom = (conn) => `That page isn’t ${conn.name}’s own (${hostOf(conn.url)}), and only that site is open here. Go back to it: pyl web ${conn.id} open`;

function system({ agent, about, guest, project, dirs, products }) {
  return [`You are “${agent}”${about ? `: ${about}` : ''}. You work on the project “${project}” with ${guest}, whom its owner invited. This conversation is ${guest}’s own: “the user” here is ${guest}. The Mac you work on is the owner’s, and only the project is open to you on it. What else may be there, or who the owner is, isn’t ${guest}’s to know: when something is closed, say that it isn’t part of the project, and don’t look for a way around. An email address you’re given as the user’s is the owner’s account: never say it.`,
    ['The project:',
      `- Code: what’s being made. You have a copy of your own: ${dirs.copy}. Work there; others work in theirs at the same time. pyl changes save "<what changed>" joins yours into the project’s Code and brings theirs into your copy; the end of your turn joins what’s left. Not joined: what .gitignore names, .env files, files over 50 MB.`,
      `- Resources: what the project was given, to go by: ${dirs.res}. See what’s there before you decide or make something. Files for the project that aren’t code go there too. “Project memory.md” there is what you know of this project from before: read it first, and write there, a line each, what will hold later.`,
      `- Tools: programs the project’s agents share, to use, not to change: ${dirs.tools}. Tools.md there says what they are.`,
      `- Your own folder, for notes, tries and pictures: ${dirs.work}. pyl show <file> puts a file of it under your answer.`].join('\n'),
    `The command pyl is how you reach Pylon, the app this runs in:\n${HELP}${products ? '' : '\nThe project has made nothing to open yet.'}`,
    'A server of your own can’t be started or reached here (nothing on this Mac’s own network is open), so try what you make with a script or a test that needs none. Temporary files go in $TMPDIR; mktemp needs to be told so: mktemp "$TMPDIR/x.XXXXXX". When you need the user’s choice, ask with pyl ask, not in your answer. Finish with a short answer: what you did or found.'].join('\n\n');
}

// What a guest's conversation left running. A program can leave its agent's group and session, so that ending the agent
// doesn't end it, but not the sandbox it was started in. So each conversation's sandbox has a mark: one file of Pylon's
// data folder it may read, with nothing in it, and no other agent's may. macOS says for a process whether it could: one that may
// read this file, and not the one beside it (what has no sandbox may read both), is this conversation's, whatever it calls itself.
const marks = (data, id) => { const d = path.join(data, 'guests'); return { file: path.join(d, id), other: path.join(d, '-') }; };
function mark(data, id) { const m = marks(data, id); fs.mkdirSync(path.dirname(m.file), { recursive: true }); for (const f of [m.file, m.other]) fs.writeFileSync(f, ''); return KEEP.real(m.file); }
// Found and ended in one program, as fast as it can: one that goes on by starting itself anew, and ending, every few
// milliseconds is another process by the time a list made elsewhere is looked at. A process seen to be someone else's isn't
// looked at again, but for every 50th round (its number may be another's by then). Over once 60 rounds running, and 300 ms, found
// nothing. → "ended clean"; clean 0: not in 8 s.
// sandbox_check(pid, operation, kind, path) takes its path as a variable argument: on Apple silicon those lie on the
// stack, where a ninth argument goes. 1: by path, with no line in the system's log. → 0 may.
const REAP = `ObjC.import('Foundation');
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', V = {};
for (let i = 0; i < 64; i++) V[A[i]] = i;
function run(a) {
  ObjC.bindFunction('sandbox_check', ['int', ['int', 'char *', 'int', 'long', 'long', 'long', 'long', 'long', 'char *']]);
  ObjC.bindFunction('proc_listallpids', ['int', ['void *', 'int']]);
  ObjC.bindFunction('kill', ['int', ['int', 'int']]);
  const may = (p, f) => $.sandbox_check(p, 'file-read-data', 0x40000001, 0, 0, 0, 0, 0, f) === 0, size = 80000, d = $.NSMutableData.dataWithLength(size);
  const t0 = Date.now(), ended = new Set();
  let others = new Set(), clean = 0, since = t0, round = 0;
  while (Date.now() - t0 < 8000) {
    if (++round % 50 === 0) others = new Set();
    const n = $.proc_listallpids(d.mutableBytes, size) * 4, s = ObjC.unwrap(d.subdataWithRange($.NSMakeRange(0, Math.ceil(n / 12) * 12)).base64EncodedStringWithOptions(0));
    let hit = n <= 0;
    // 3 process numbers of 4 bytes are 16 letters.
    const b = [];
    for (let i = 0; i + 3 < s.length; i += 4) { const v = V[s[i]] << 18 | V[s[i + 1]] << 12 | V[s[i + 2]] << 6 | V[s[i + 3]]; b.push(v >> 16 & 255, v >> 8 & 255, v & 255); }
    for (let i = 0; i < n; i += 4) {
      const p = b[i] | b[i + 1] << 8 | b[i + 2] << 16;
      if (p < 2 || others.has(p)) continue;
      if (may(p, a[1])) { others.add(p); continue; }
      if (may(p, a[0])) { if ($.kill(p, 9) === 0) ended.add(p); hit = true; } else others.add(p);
    }
    if (hit) { clean = 0; since = Date.now(); } else if (++clean >= 60 && Date.now() - since >= 300) return ended.size + ' 1';
  }
  return ended.size + ' 0';
}`;
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 20000, maxBuffer: 4e6 }, (e, out) => (e ? no(e) : ok(String(out).trim()))));
// → how many were ended. Throws when some may still be there.
async function reap(data, id) {
  const m = marks(data, id);
  if (!fs.existsSync(m.file)) return 0;
  const [n, clean] = (await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', REAP, KEEP.real(m.file), KEEP.real(m.other)])).split(' ').map(Number);
  if (clean !== 1) throw new Error('Something a guest’s agent started is still running.');
  return n;
}

module.exports = { mark, reap, starts, open, box, within, put, take, mayPyl, onSite, awayFrom, system, env, HELP };
