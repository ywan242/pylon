'use strict';
// The tools agents expect, on a server (setup.js has a Mac's). Most come with it (server/packages), and only root puts
// those in: one that's missing says how. Nobody has Homebrew there, or a password for Pylon to ask.
const fromUbuntu = (pkg) => `echo "It can’t be installed from here. On the server, as root: apt-get install ${pkg}" >&2; exit 1`;
// A build that needs nothing of Ubuntu's, from the ones ffmpeg.org names, checked against the list beside it.
const FFMPEG = `set -e
A=$(uname -m | sed 's/x86_64/linux64/;s/aarch64/linuxarm64/'); F="ffmpeg-master-latest-$A-gpl.tar.xz"
U=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
curl -fsSL --retry 3 "$U/checksums.sha256" -o "$T/sums"; curl -fsSL --retry 3 "$U/$F" -o "$T/$F"
(cd "$T" && grep "  $F\\$" sums | sha256sum -c --quiet -)
tar -xJf "$T/$F" -C "$T" --strip-components=1
mkdir -p "$HOME/.local/bin"; install -m 755 "$T/bin/ffmpeg" "$T/bin/ffprobe" "$HOME/.local/bin/"`;

const TOOLS = [
  { id: 'git', name: 'Developer tools', about: 'git, make and compilers', cmd: 'git', install: fromUbuntu('git build-essential'), check: 'git --version' },
  { id: 'python', name: 'Python', about: 'python3', cmd: 'python3', install: fromUbuntu('python3 python3-venv'), check: 'python3 --version' },
  { id: 'gh', name: 'GitHub CLI', about: 'gh', cmd: 'gh', install: fromUbuntu('gh'), check: 'gh --version | head -1' },
  { id: 'rg', name: 'ripgrep', about: 'Fast search: rg', cmd: 'rg', install: fromUbuntu('ripgrep'), check: 'rg --version | head -1' },
  { id: 'jq', name: 'jq', about: 'JSON on the command line', cmd: 'jq', install: fromUbuntu('jq'), check: 'jq --version' },
  { id: 'ffmpeg', name: 'FFmpeg', about: 'Sound and video: cut, convert, mix, loop, measure loudness', cmd: 'ffmpeg', install: FFMPEG, check: 'ffmpeg -version | head -1', onDemand: true },
];
// A Mac's list with these in the place of its own.
const forServer = (mac) => TOOLS.concat(mac.filter((t) => t.id !== 'brew' && !TOOLS.some((x) => x.id === t.id)));
// How an agent says a tool installs, when it can't be here: why. '': it can.
const cant = (how) => (/\bbrew\b/.test(how) ? 'A server has no Homebrew. Put it in your project’s Tools folder instead (pyl tools help), or say how it installs without root: with npm, with uv, or a download.'
  : /\b(sudo|apt|apt-get|dpkg|snap)\b/.test(how) ? 'Pylon isn’t root on a server, so it can’t install that. Put it in your project’s Tools folder instead (pyl tools help), or ask the user to install it on the server.' : '');

module.exports = { forServer, cant };
