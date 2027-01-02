'use strict';
// maker.js's box on Linux (a Pylon on a server), made with bubblewrap. A Mac's closes the person's folders; this one
// begins with nothing at all, and has only what's put in: Ubuntu's own programs, the AI's program, the folder the
// picture is made in, and a home folder made for this one time. The network is open, as on a Mac: the AI is there.
//
// An AI's sign-in is a file here, and whoever holds all of it is signed in as the person for good. So the box gets a copy
// of what one turn needs, without what renews it, and never a key. Renewing is Codex's own work, before, outside of the
// box and without the other agent's words (fresh); what's written in the copy goes nowhere. Where it is: maker-place.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const BELT = require('./bubble');
const PLACE = require('./maker-place');
const { kindOf } = require('./convert-linux');

const O = fs.constants, WHOLE = 64e6;
// What's said to the agent as it is: not the AI's words, but why it can't be tried at all.
const plain = (words) => Object.assign(new Error(words), { plain: true });

/* ---------- What's in it ---------- */
// Of /etc, what a program needs to find an address, trust a site and tell the time. The rest isn't there.
const ETC = ['ssl', 'ca-certificates', 'resolv.conf', 'hosts', 'nsswitch.conf', 'gai.conf', 'host.conf', 'services', 'protocols', 'passwd', 'group', 'localtime', 'ld.so.cache', 'ld.so.conf', 'ld.so.conf.d', 'alternatives'];
const ENV = ['LANG', 'LC_ALL', 'LC_CTYPE', 'LANGUAGE', 'TZ', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS'];
// Ubuntu's /bin, /lib and so on are links into /usr.
const roots = () => ['/bin', '/sbin', '/lib', '/lib32', '/lib64'].flatMap((d) => { try { return ['--symlink', fs.readlinkSync(d), d]; } catch (e) { return fs.existsSync(d) ? ['--ro-bind', d, d] : []; } });
// program: files and folders, put in to be read. own: folders it may write in, each known by its number (bubble.js).
function box(cmd, args, { program, own, cwd, env }) {
  const no = BELT.why();
  if (no) throw plain(no.replace('Agents can’t run on this server', 'It can’t be made on this server'));
  const known = own.flatMap((d) => [d, BELT.number(d)]);
  return { cmd: BELT.program(), env,
    args: ['--die-with-parent', '--new-session', '--unshare-user', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try', '--disable-userns',
      '--ro-bind', '/usr', '/usr', ...roots(), ...ETC.flatMap((n) => ['--ro-bind-try', `/etc/${n}`, `/etc/${n}`]),
      '--dev', '/dev', '--proc', '/proc',
      ...program.filter((p) => !inside(p, '/usr')).flatMap((p) => ['--ro-bind', p, p]), ...own.flatMap((d) => ['--bind', d, d]),
      // (What's made to hold these is memory: nothing is written there, or it could be filled.)
      '--remount-ro', '/dev', '--remount-ro', '/', '--chdir', cwd,
      '--', '/bin/sh', '-c', BELT.LOOK, 'look', String(known.length / 2), ...known, cmd, ...args] };
}
// The AI's program: needs are its files and the folders beside them (maker.js), each where it really is.
const inside = (p, d) => p === d || p.startsWith(d + '/');
const real = (p) => { try { return fs.realpathSync(p); } catch (e) { return ''; } };
function parts({ files, folders }) {
  const d = [...new Set(folders.map(real).filter(Boolean))].filter((x, i, l) => !l.some((y) => y !== x && inside(x, y)));
  return d.concat([...new Set(files.map(real).filter(Boolean))].filter((f) => !d.some((x) => inside(f, x))));
}
// What it's started by: its own name where that's in the box, else its real one (npm's ~/.local/bin/codex is a link).
const named = (file, put) => (put.concat('/usr').some((d) => inside(file, d)) ? file : real(file) || file);
function envFor(from, home, dir) {
  const e = { HOME: home, TMPDIR: dir, PATH: '/usr/local/bin:/usr/bin:/bin', USER: 'pylon' };
  for (const k of ENV) if (from && from[k]) e[k] = from[k];
  return e;
}

/* ---------- Codex's sign-in ---------- */
const SOON = 20 * 60000; // (the longest one is at work, twice)
const readSign = (home) => { try { const s = JSON.parse(fs.readFileSync(path.join(home, 'auth.json'), 'utf8')); return s && typeof s === 'object' ? s : null; } catch (e) { return null; } };
// When an access token ends, as it says itself: ms, 0 when it doesn't.
function ends(s) {
  try { return JSON.parse(Buffer.from(String(s.tokens.access_token).split('.')[1], 'base64url').toString('utf8')).exp * 1000 || 0; } catch (e) { return 0; }
}
// It lasts long enough for this; if not, Codex renews it first, where it's kept. Not renewed: it's tried as it is, and the AI says why not.
async function fresh(c, home) {
  const s = readSign(home), t = s && s.tokens ? ends(s) : 0;
  if (!t || t - Date.now() > SOON) return;
  try { await require('./codex-account').account(c, true); } catch (e) { console.error('Renewing Codex’s sign-in:', e.message); }
}
// What the box gets of it: only what's named here, which a turn needs and which ends by itself within days. So a key, which
// doesn't end, stays out, and so does anything a later Codex keeps there. null: there's no such sign-in in it.
function lent(s) {
  const t = (s && s.tokens) || {}, text = (v) => (typeof v === 'string' ? v : undefined), mode = text(s && s.auth_mode);
  if (!text(t.access_token) || !ends(s) || (mode && !/^chatgpt/i.test(mode))) return null;
  return { auth_mode: mode, OPENAI_API_KEY: null, tokens: { id_token: text(t.id_token), access_token: t.access_token, refresh_token: 'not-here', account_id: text(t.account_id) },
    last_refresh: new Date().toISOString() }; // (an old one makes it try to renew)
}
const NO_KEY = 'Codex is signed in with an API key, and with that a server makes no pictures or sounds. Run “codex logout” in a terminal, then sign in to ChatGPT in Settings › AI.';
function signInto(home, from) {
  const s = readSign(from), l = lent(s);
  if (!l) throw plain(s && (s.OPENAI_API_KEY || /api_?key/i.test(s.auth_mode)) ? NO_KEY : 'It needs signing in to ChatGPT, in Settings › AI.');
  fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify(l), { mode: 0o600, flag: 'wx' });
}

/* ---------- What comes out ---------- */
// A file the box made, as it is: read only where it really is, in root, whatever was put in a folder's place. null: it isn't.
function read(file, root) {
  let fd;
  try { fd = fs.openSync(file, O.O_RDONLY | O.O_NOFOLLOW | O.O_NONBLOCK); } catch (e) { return null; }
  try {
    const at = fs.readlinkSync(`/proc/self/fd/${fd}`), s = fs.fstatSync(fd);
    if (at !== file || !at.startsWith(root + '/') || !s.isFile() || s.nlink !== 1 || s.size > WHOLE) return null;
    return fs.readFileSync(fd);
  } catch (e) { return null; } finally { fs.closeSync(fd); }
}
// The picture, in a folder of Pylon's own, with the ending of what it is. '': it's no picture.
function picture(file, root, to) {
  const b = read(file, root);
  if (!b) return '';
  const f = path.join(to, crypto.randomBytes(6).toString('hex'));
  fs.writeFileSync(f, b, { mode: 0o600, flag: 'wx' });
  const k = { png: '.png', jpeg: '.jpg', webp: '.webp' }[kindOf(f)];
  if (!k) return '';
  fs.renameSync(f, f + k);
  return f + k;
}

// Codex, shut in: { cmd, args, env } to start it with, home (where it keeps what it makes), picture(file) and end(), which
// takes all of it away.
function codex(c, args, dir, needs, from) {
  const home = PLACE.folder('home-'), out = PLACE.folder('made-');
  dir = fs.realpathSync(dir);
  const end = () => [home, out, dir].forEach(PLACE.gone);
  try {
    signInto(home, from);
    const env = Object.assign(envFor(c.env, home, dir), { CODEX_HOME: home });
    const program = parts(needs), [start, node] = needs.files.map((f) => named(f, program));
    if (node) env.PATH = `${path.dirname(node)}:${env.PATH}`;
    return Object.assign(box(start, args, { program, own: [dir, home], cwd: dir, env }), { home, picture: (f) => picture(f, home, out), end });
  } catch (e) { end(); throw e; }
}

module.exports = { codex, fresh, box, read, picture, lent, ends, plain, NO_KEY };
