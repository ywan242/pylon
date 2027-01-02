// macOS's own sandbox (Seatbelt) around an agent that has none Pylon can set: Codex and Antigravity
// run inside it with their own permission prompts off, so the boundary is the same as Claude Code's:
// read, write and run anything, except reading or writing Pylon's data, its SSH sessions and other
// workspaces, and writing in ~/.ssh or the Keychain. Everything the agent starts inherits it.
const fs = require('fs');
const path = require('path');

const EXEC = '/usr/bin/sandbox-exec';
const quote = (p) => '"' + String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const paths = (list) => list.filter(Boolean).map((p) => `(subpath ${quote(p)})`).join(' ');

// The folders above these: one renamed would take what's closed in it to a path nobody closed.
const above = (list) => { const s = new Set(); for (const p of list) for (let d = path.dirname(p); d !== path.dirname(d); d = path.dirname(d)) s.add(d); return [...s]; };

// What it asks macOS to open, or another app to do, happens outside the sandbox.
const NO_OPEN = '(deny lsopen)\n(deny appleevent-send)';

// Pylon's own helpers (git, a copy) at work in a folder agents write in: nothing in closed is read or
// written but what's open, and they write only in writes. Set by where a path really leads, so a link
// put in a folder's place while they work gets them nowhere.
function helper({ closed, open, writes }) {
  return ['(version 1)', '(allow default)', '(deny network*)', NO_OPEN, closed.length ? `(deny file-read-data ${paths(closed)})` : '', open.length ? `(allow file-read-data ${paths(open)})` : '',
    `(deny file-write* (subpath "/"))`, `(allow file-write* (literal "/dev/null") ${paths(writes)})`].filter(Boolean).join('\n');
}

// noOpen: it can't have macOS open another app, which would run outside.
function profile({ closed, noWrite, noOpen }) {
  const lines = ['(version 1)', '(allow default)'];
  if (closed && closed.length) lines.push(`(deny file-read* ${paths(closed)})`);
  if (noOpen) lines.push(NO_OPEN);
  const w = (noWrite || []).concat(closed || []);
  if (w.length) lines.push(`(deny file-write* ${paths(w)})`, `(deny file-write-unlink ${above(w).map((p) => `(literal ${quote(p)})`).join(' ')})`);
  return lines.join('\n');
}

const available = () => process.platform === 'darwin' && fs.existsSync(EXEC);

// [command, args] to spawn: the same command inside the sandbox, or as it was where there's none.
function wrap(cmd, args, rules) {
  if (!available() || !rules) return [cmd, args];
  return [EXEC, ['-p', profile(rules), cmd, ...args]];
}

// The same for one of Pylon's own helpers.
const wrapHelper = (cmd, args, rules) => (!available() || !rules ? [cmd, args] : [EXEC, ['-p', helper(rules), cmd, ...args]]);

// On Linux, one made with bubblewrap (bubble.js). Here a Mac's own: always there, so there's nothing to say about it (why).
const none = () => '';
module.exports = process.platform === 'linux' ? require('./bubble') : { wrap, wrapHelper, profile, available, EXEC, why: none, claudeWhy: none, forClaude: (s) => s, denyClaude: () => [], forCodex: () => null };
