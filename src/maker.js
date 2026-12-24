'use strict';
// The coding agent that makes a picture or a sound for another agent (images.js, sounds.js) gets that agent's words, so
// it may do nothing else with them: it reads none of the user's files, runs nothing, and has none of their
// connected apps (mail, files). What it says never goes back, as it could be made to say what it saw: only our own words.
const fs = require('fs');
const os = require('os');
const path = require('path');
const seatbelt = require('./seatbelt');

const real = (p) => { try { return fs.realpathSync(p); } catch (e) { return p; } };
const quote = (p) => JSON.stringify(String(p));

// The folder a program is in, with what it needs beside it: its node_modules' parent, or the folder over bin.
function homeOf(file) {
  const f = real(file), i = f.indexOf('/node_modules/');
  if (i > 0) return path.basename(path.dirname(f.slice(0, i))) === 'lib' ? f.slice(0, i) : path.join(f.slice(0, i), 'node_modules');
  return path.dirname(f);
}
// What it may read of the user's folders: itself (node too, when it's a script), and its own settings. All of /Users and
// other disks are closed but for these, and it writes only in its settings and the folder it works in.
function rules(c, dir, own) {
  const node = String((c.env || {}).PATH || '').split(':').map((d) => path.join(d, 'node')).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch (e) { return false; } });
  const programs = [c.path, node].filter(Boolean).flatMap((f) => [`(literal ${quote(f)})`, `(subpath ${quote(homeOf(f))})`]);
  const mine = own.concat(dir).map((p) => `(subpath ${quote(real(p))})`);
  return ['(version 1)', '(allow default)', '(deny file-read-data (subpath "/Users") (subpath "/Volumes"))', '(deny file-write* (subpath "/Users") (subpath "/Volumes"))',
    `(allow file-read-data ${programs.concat(mine).join(' ')})`, `(allow file-write* ${mine.join(' ')})`].join('\n');
}
// [command, args], shut in. own: the folders with its settings and sign-in.
function shut(c, args, dir, own) {
  if (!seatbelt.available()) throw new Error('This Mac has no sandbox to make it in.');
  return [seatbelt.EXEC, ['-p', rules(c, dir, own), c.path, ...args]];
}

// Codex with one tool: no shell, no files, no browser, none of the user's plugins, servers or connected apps.
const OFF = ['shell_tool', 'unified_exec', 'view_image', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'multi_agent', 'hooks', 'tool_suggest', 'skill_mcp_dependency_install', 'goals', 'shell_snapshot', 'workspace_dependencies'];
const codexHome = (c) => (c.env || {}).CODEX_HOME || path.join(os.homedir(), '.codex');
function codex(c, dir, o) {
  const args = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', '-C', dir,
    ...OFF.concat(o.pictures ? [] : 'image_generation').flatMap((f) => ['--disable', f]), '-c', 'apps._default.enabled=false', ...(o.app ? ['-c', `apps.${o.app}.enabled=true`] : []),
    '-c', 'web_search="disabled"', '-c', 'model_reasoning_effort="low"'];
  if (o.model) args.push('-m', o.model);
  if (o.like) args.push('-i', o.like, '--'); // (-i takes several: -- ends them, or the prompt is read as another)
  return shut(c, args.concat(o.prompt), dir, [codexHome(c)]);
}

// Why it wasn't made, in our words, told from what it said.
function why(text) {
  const t = String(text || '');
  if (/usage limit|rate.?limit|quota|too many requests|\b429\b/i.test(t)) return 'The plan’s limit is reached for now. Try again later.';
  if (/not (signed|logged) in|unauthori[sz]ed|\b401\b|sign in again|log ?in again/i.test(t)) return 'It needs signing in again, in Settings › Agents.';
  if (/ENOENT|EACCES|not permitted|spawn /i.test(t)) return 'It didn’t start.';
  if (/network|connection|timed? ?out|stream disconnected|\b50[234]\b/i.test(t)) return 'It couldn’t be reached. Try again.';
  if (/polic|blocked|refus|not allowed|can.t help|copyright|safety/i.test(t)) return 'It was turned down: ask for something else.';
  return '';
}
module.exports = { codex, codexHome, shut, rules, why };
