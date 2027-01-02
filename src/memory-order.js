'use strict';
// A server whose memory runs out: who is stopped first (Linux only; a Mac does this its own way, and nothing here acts there).
// Linux goes by a number each program hands on to what it starts, highest first:
//   600   what agents run, what they made and Pylon runs for them (an app's functions too), the terminals in Pylon, and
//         what can take much: converters, the speech model, npm, someone else's sheet
//   300   websites (Chromium sets that itself; its graphics process 200)
//   100   the agents' own programs
//   -500  Pylon, its holders, its watchdog and its screen (server/*.service); and Pylon's own short questions to an AI
//         (names, usage, voice, sign-in), outside the agents' limit: they run no commands and soon end
// And agents with all they run are in a group of their own that has a limit (server/pylon-root, groups): full, one of them
// is stopped, and Pylon keeps its share. Where something of this isn't there, all starts as it would without.
const fs = require('fs');
const path = require('path');

const LINUX = process.platform === 'linux';
const SCORE = '/proc/self/oom_score_adj', COMMAND = 600, PROGRAM = 100;
const START = path.join(__dirname, 'command-start.sh');
const may = (p) => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch (e) { return false; } };

// → { mine, agents }: the files a process's number is written to, to be in Pylon's group or the agents'. null: no groups here.
let at;
function groups() {
  if (at !== undefined) return at;
  at = null;
  try {
    const own = (/^0::(\/.*\/pylon\.service\/pylon)$/m.exec(fs.readFileSync('/proc/self/cgroup', 'utf8')) || [])[1];
    const dir = own && path.join('/sys/fs/cgroup', own), g = own && { mine: path.join(dir, 'cgroup.procs'), agents: path.join(dir, '../agents/cgroup.procs') };
    if (g && may(g.mine) && may(g.agents)) at = g;
  } catch (e) { /* none */ }
  return at;
}
// Said once by Pylon, as its first agent starts: a service from before this version has no groups until Pylon starts again.
let told = false;
function tell(trace) {
  if (!LINUX || told) return;
  told = true;
  if (!groups()) trace('memory', 'agents have no limit together here: Pylon’s service has no groups (from its next start, on a server)');
}

// A holder starts its agent's program. What a program is in and its number go on to what it starts, so the holder takes the
// program's for that moment, and its own again: nothing stands between the two, and the program's arguments and
// environment are as they were.
function program(start, say) {
  if (!LINUX) return start();
  const put = (f, v) => { try { fs.writeFileSync(f, String(v)); return true; } catch (e) { say(`${f}: ${e.message}`); return false; } };
  let was = null;
  try { was = Number(fs.readFileSync(SCORE, 'utf8')); } catch (e) { /* no /proc */ }
  const g = groups(), low = was !== null && was < PROGRAM && put(SCORE, PROGRAM), moved = !!g && put(g.agents, process.pid);
  try { return start(); } finally { if (moved) put(g.mine, process.pid); if (low) put(SCORE, was); }
}
// What the program's bash commands begin with (command-start.sh): only where agents can't write it, as on a server, where it's root's.
function env(e) {
  if (!LINUX || !e || may(START) || may(__dirname)) return e;
  // (SHLVL, how deep in shells: at none, bash takes an input that's a socket, as Node's pipes are, for a sign-in from afar and leaves BASH_ENV out.)
  return Object.assign({}, e, { BASH_ENV: START, SHLVL: String(Math.max(1, Number(e.SHLVL) || 0)) }, e.BASH_ENV ? { PYLON_BASH_ENV: e.BASH_ENV } : {});
}

// For what counts as a command and Pylon starts itself. [program, its arguments] → the same, by a shell that puts itself
// there and becomes it. (A program that isn't there is then exit code 127, not ENOENT.)
const MOVE = (group) => `{ echo ${COMMAND} > ${SCORE}; echo $$ > ${group}; } 2>/dev/null; `;
function command([cmd, args]) { return LINUX ? ['/bin/sh', ['-c', `${MOVE('"$1"')}shift; exec "$@"`, 'command', (groups() || {}).agents || '', cmd, ...args]] : [cmd, args]; }
// The same for a line of shell (a terminal's).
const line = (cmd) => (LINUX ? MOVE(`'${(groups() || {}).agents || ''}'`) + cmd : cmd);

module.exports = { program, env, command, line, tell, START };
