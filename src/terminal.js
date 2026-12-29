'use strict';
// A terminal for a shell or for ssh, made by the system's own `script`, and its settings, by stty. A Mac's and
// Linux's take other words for the same; each has its own here. A command is a line for /bin/sh.
const LINUX = process.platform === 'linux';
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// → [program, its arguments]: cmd in a terminal of its own, whose keys are this program's input.
const mac = {
  // script wants its input to be a terminal or a plain pipe; Node's is a socket (and so is a named
  // pipe on macOS), so cat hands it over through a pipe.
  open: (cmd) => ['/bin/bash', ['-c', `exec /usr/bin/script -q /dev/null /bin/sh -c ${shq(cmd)} < <(exec /bin/cat 2>/dev/null)`]],
  stty: (tty, ...args) => ['/bin/stty', ['-f', tty, ...args]],
  env: () => ({}),
  shell: '/bin/zsh',
  tells: (sh) => /zsh$/.test(sh),
};
const linux = {
  // -e: it ends with the command's own exit code. Echo is off there unless asked for, as its input is no terminal.
  open: (cmd) => ['/usr/bin/script', ['-q', '-e', '-f', '--echo', 'always', '-c', `exec /bin/sh -c ${shq(cmd)}`, '/dev/null']],
  stty: (tty, ...args) => ['/bin/stty', ['-F', tty, ...args]],
  // What the system handed to Pylon alone: its key's place, and the screen nobody sees.
  env: () => ({ CREDENTIALS_DIRECTORY: undefined, DISPLAY: undefined, XAUTHORITY: undefined }),
  shell: '/bin/bash',
  tells: () => true,
};
// open, stty (→ [program, arguments] for the terminal named tty), env (over Pylon's own), shell (when the user's is neither
// zsh nor bash), tells(shell): whether it says when a command starts (a Mac's own bash, 3.2, can't).
module.exports = Object.assign({ shq }, LINUX ? linux : mac);
