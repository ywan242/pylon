'use strict';
// The coding agent that makes a picture or a sound for another agent (images.js, sounds.js) gets that agent's words, so
// it may do nothing else with them: it reads none of the user's files, runs nothing, and has none of their
// connected apps (mail, files). What it says never goes back, as it could be made to say what it saw: only our own words.
const fs = require('fs');
const os = require('os');
const path = require('path');
const seatbelt = require('./seatbelt');
const { server } = require('./where');
const LINUX = server ? require('./maker-linux') : null; // its box on a server
const MAC = require('./maker-mac'); // what comes out of a Mac's

const real = (p) => { try { return fs.realpathSync(p); } catch (e) { return p; } };
const quote = (p) => JSON.stringify(String(p));

// What a program needs beside itself: its node_modules' parent, all of a version manager's folder (its bin only points into
// it), or the folder it's in when that's a program's own (~/.something/…). Else just the file: ~/Downloads isn't opened for it.
const MANAGERS = /^\.(volta|asdf|nvm|fnm|nodenv|proto|bun)$/;
const OTHERS = ['.local/share/mise', '.local/share/pnpm', 'Library/pnpm'];
function folders(file) {
  const f = real(file), home = real(os.homedir()), out = [], add = (d) => out.push(d);
  for (const p of new Set([file, f])) {
    const parts = path.relative(home, p).split(path.sep), i = p.indexOf('/node_modules/');
    if (parts[0] === '..') { if (server && i > 0) add(path.join(p.slice(0, i), 'node_modules')); continue; } // (not in the user's folders: open as it is on a Mac)
    if (MANAGERS.test(parts[0])) add(path.join(home, parts[0]));
    else if (OTHERS.some((d) => p.startsWith(path.join(home, d) + path.sep))) add(path.join(home, OTHERS.find((d) => p.startsWith(path.join(home, d) + path.sep))));
    else if (i > 0) add(path.join(p.slice(0, i), 'node_modules'));
    else if (p === f && parts[0][0] === '.' && parts.length > 2 && !['.local', '.config', '.ssh'].includes(parts[0])) add(path.dirname(p));
    else if (p === f && parts[0] === '.local' && parts[1] === 'share' && parts.length > 4) add(path.dirname(p));
  }
  return out;
}
const beside = (file) => [`(literal ${quote(file)})`, `(literal ${quote(real(file))})`, ...folders(file).map((d) => `(subpath ${quote(d)})`)];
const nodeOf = (c) => String((c.env || {}).PATH || '').split(':').map((d) => path.join(d, 'node')).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch (e) { return false; } });
const HERE = ['/Users', '/Volumes', '/private/tmp', '/private/var/tmp', '/private/var/folders']; // the user's folders, other disks, and temporary files (Pylon's SSH keys, others' work)
// Only itself (and node, when it's a script), own (its settings and sign-in) and dir, the folder it works in. past: what's
// in own from earlier runs: closed.
function rules(c, dir, own, past) {
  const node = nodeOf(c);
  const sub = (l) => l.map((p) => `(subpath ${quote(real(p))})`).join(' ');
  // macOS keeps an index of the Keychain among its temporary files; asked for at each sign-in.
  const mds = path.join(path.dirname(real(os.tmpdir())), 'C', 'mds');
  return ['(version 1)', '(allow default)', `(deny file-read-data ${sub(HERE)})`, `(deny file-write* ${sub(HERE)})`,
    `(allow file-read-data ${[c.path, node].filter(Boolean).flatMap(beside).join(' ')} ${sub(own.concat(mds))})`, `(allow file-write* ${sub(own.concat(mds))})`,
    ...((past || []).length ? [`(deny file-read-data ${sub(past)})`] : []), `(allow file-read-data ${sub([dir])})`, `(allow file-write* ${sub([dir])})`].join('\n');
}
// { cmd, args, env } to start it with, shut in.
function shut(c, args, dir, own, past) {
  if (!seatbelt.available() || !seatbelt.EXEC) throw new Error('This Mac has no sandbox to make it in.');
  return { cmd: seatbelt.EXEC, args: ['-p', rules(c, dir, own, past), c.path, ...args], env: Object.assign({}, c.env, { TMPDIR: real(dir) + '/' }) };
}
const inside = (d) => { try { return fs.readdirSync(d).map((n) => path.join(d, n)); } catch (e) { return []; } };

// Codex with one tool: no shell, no files, no browser, none of the user's plugins, servers or connected apps.
const OFF = ['shell_tool', 'unified_exec', 'view_image', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'multi_agent', 'hooks', 'tool_suggest', 'skill_mcp_dependency_install', 'goals', 'shell_snapshot', 'workspace_dependencies'];
const codexHome = (c) => (c.env || {}).CODEX_HOME || path.join(os.homedir(), '.codex');
// → { cmd, args, env, home, picture, end }: home is where it keeps what it makes, picture(file) takes one out, end() clears up (maker-mac.js, maker-linux.js).
function codex(c, dir, o) {
  const args = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', '-C', dir,
    ...OFF.concat(o.pictures ? [] : 'image_generation').flatMap((f) => ['--disable', f]), '-c', 'apps._default.enabled=false', ...(o.app ? ['-c', `apps.${o.app}.enabled=true`] : []),
    '-c', 'web_search="disabled"', '-c', 'model_reasoning_effort="low"'];
  if (o.model) args.push('-m', o.model);
  if (o.like) args.push('-i', o.like, '--'); // (-i takes several: -- ends them, or the prompt is read as another)
  const h = codexHome(c);
  if (LINUX) return LINUX.codex(c, args.concat(o.prompt), dir, { files: [c.path, nodeOf(c)].filter(Boolean), folders: [c.path, nodeOf(c)].filter(Boolean).flatMap(folders) }, h);
  return Object.assign(shut(c, args.concat(o.prompt), dir, [h], inside(path.join(h, 'generated_images')).concat(path.join(h, 'sessions'), path.join(h, 'memories'))), MAC.out(real(h)));
}

// Before it's started: on a server, its sign-in renewed when that's due (the box can't).
const fresh = (c) => (LINUX ? LINUX.fresh(c, codexHome(c)) : Promise.resolve());

// Gemini isn't signed in on a server yet (docs/SERVER-SIGNIN.md), so there's no box for it.
// With an API key there's nothing that could be lent to the box: it never ends. a: codexAuth's answer.
const keyOnly = (a) => !!(LINUX && a && a.signedIn && a.method === 'API key');
const NO_GEMINI = 'Gemini can’t make pictures on a server yet.';
// Gemini (agy) with its picture tool: files, commands, pages and servers all refused, whatever its settings allow. In its
// own process: a server it shares with the user's other sessions would be outside the sandbox.
const agyHome = () => path.join(os.homedir(), '.gemini');
const agyPics = (id, home) => path.join(home || agyHome(), 'antigravity-cli', 'brain', id || '');
function agy(c, dir, o) {
  if (LINUX) throw LINUX.plain(NO_GEMINI);
  if (!c.alone) throw new Error('Antigravity is too old for this: update it (agy update).');
  const set = { toolPermission: 'request-review', allowNonWorkspaceAccess: false, permissions: { allow: [], deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'mcp(*)'] } };
  return Object.assign(shut(c, ['-p', o.prompt, '--no-server', '--output-format', 'stream-json', '--disable-slash-commands', '--settings', JSON.stringify(set)], dir,
    [agyHome(), path.join(os.homedir(), 'Library', 'Keychains')], inside(agyPics())), MAC.out(real(agyHome())));
}

// What it answered, of all it printed (JSON lines): its last words and any error. '' when it gave no answer.
function answerOf(out) {
  let said = '', error = '';
  for (const line of String(out || '').split('\n')) {
    let e; try { e = JSON.parse(line); } catch (x) { continue; }
    if (!e || typeof e !== 'object') continue;
    if (e.type === 'item.completed' && e.item && e.item.type === 'agent_message') said = e.item.text || said;
    if (e.type === 'error' || e.type === 'turn.failed') error = e.message || (e.error && e.error.message) || error;
    if (e.event === 'result' && e.result) { said = e.result.response || said; error = typeof e.result.error === 'string' ? e.result.error : (e.result.error && e.result.error.message) || error; }
  }
  return [error, said].filter(Boolean).join('\n');
}
// Why it wasn't made, in our words: told from what it answered, or, when it gave no answer, from what else it printed.
function why(answer, printed) {
  const t = String(answer || printed || '');
  if (/usage limit|rate.?limit|limit (was |is |has been )?reached|quota|resource.?exhausted|too many requests|\b429\b/i.test(t)) return 'The plan’s limit is reached for now. Try again later.';
  if (/not (signed|logged) in|unauthori[sz]ed|\b401\b|sign in again|log ?in again/i.test(t)) return 'It needs signing in again, in Settings › AI.';
  if (/^Not done after \d+ minutes/m.test(t)) return 'It took too long. Try again.';
  if (/too old for this/.test(t)) return 'Antigravity is too old for this: update it (agy update).';
  if (!answer) return /ENOENT|EACCES|EPERM|not permitted|spawn |cannot execute|command not found|cannot find module/i.test(t) ? 'It didn’t start.' : /could not resolve|connection (refused|reset|failed)|stream disconnected|timed out/i.test(t) ? 'It couldn’t be reached. Try again.' : '';
  if (/connection (refused|reset|failed|error|lost)|network error|timed? ?out|stream disconnected|\b50[234]\b/i.test(t)) return 'It couldn’t be reached. Try again.';
  if (/polic(y|ies)|blocked|refus|not allowed|denied|can.t help|cannot|can.t|copyright|safety/i.test(t)) return 'It was turned down: ask for something else.';
  return '';
}
module.exports = { codex, fresh, keyOnly, NO_KEY: LINUX ? LINUX.NO_KEY : '', codexHome, NO_GEMINI, agy, agyPics, shut, rules, why, answerOf };
