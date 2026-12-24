// macOS's own sandbox (Seatbelt) around an agent that has none Pylon can set: Codex and Antigravity
// run inside it with their own permission prompts off, so the boundary is the same as Claude Code's:
// read, write and run anything, except reading or writing Pylon's data, its SSH sessions and other
// workspaces, and writing in ~/.ssh or the Keychain. Everything the agent starts inherits it.
const fs = require('fs');

const EXEC = '/usr/bin/sandbox-exec';
const quote = (p) => '"' + String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const paths = (list) => list.filter(Boolean).map((p) => `(subpath ${quote(p)})`).join(' ');

function profile({ closed, noWrite }) {
  const lines = ['(version 1)', '(allow default)'];
  if (closed && closed.length) lines.push(`(deny file-read* ${paths(closed)})`);
  const w = (noWrite || []).concat(closed || []);
  if (w.length) lines.push(`(deny file-write* ${paths(w)})`);
  return lines.join('\n');
}

const available = () => process.platform === 'darwin' && fs.existsSync(EXEC);

// [command, args] to spawn: the same command inside the sandbox, or as it was where there's none.
function wrap(cmd, args, rules) {
  if (!available() || !rules) return [cmd, args];
  return [EXEC, ['-p', profile(rules), cmd, ...args]];
}

module.exports = { wrap, profile, available, EXEC };
