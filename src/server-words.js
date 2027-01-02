'use strict';
// What agents are told on a server, where it isn't what holds on a Mac (docs/SERVER.md): their instructions and pyl's
// helps are written for a Mac, and given out through fit(), which puts these words in place of those. On a Mac it gives
// back what it got. scripts/check-server-words.js fails when a text here is no longer in its place, or a new word of a
// Mac's comes without one of a server's.
const { server } = require('./where');

const PUT = {
  // src/instructions.md
  instructions: [
    ['You may read and write files anywhere on this Mac and run any installed command.',
      'You are on a Linux server of the user\'s (Ubuntu), not on their computer: you may read and write files anywhere your user can, and run any installed command. There is no sudo and no Homebrew, nobody sees its screen, and a localhost address of yours doesn\'t open on the user\'s computer.'],
    ['(~/Library/Application Support/Pylon: the vault, sign-ins)', '(~/.config/Pylon: the vault, sign-ins)'],
    ['other workspaces\' folders, and writing in ~/.ssh or the Keychain.', 'other workspaces\' folders, what the AI programs are signed in with, and writing in ~/.ssh.'],
    ['(a sudo password, an interactive sign-in)', '(an interactive sign-in)'],
    ['- A picture (a photo, art, a product shot): `pyl image make`; code only for diagrams and charts, or when asked. A sound: `pyl sound make`. 3D models,', '- Pictures and sounds can\'t be made on a server yet: use the user\'s own, or free ones. Diagrams and charts: code. 3D models, pictures,'],
    ['never cron or launchd', 'never cron or systemd'],
  ],
  // SETUP_SYSTEM (src/instructions-main.js)
  setup: [['Pylon\'s own data folder and the Keychain are closed to you.', 'Pylon\'s own data folder is closed to you.']],
  // pyl help, then pyl <area> help (src/pylon.js)
  map: [
    ['developer tools on this Mac', 'developer tools on this server'],
    ['make a picture, or change one (pyl image help)', 'pictures: not on a server yet'],
    ['a sound: an effect, music, speech (pyl sound help)', 'sounds: not on a server yet'],
  ],
  image: [['pyl image — pictures, made with', 'pyl image — not on a server yet: it refuses. Elsewhere: pictures, made with']],
  sound: [['pyl sound — sounds, made with', 'pyl sound — not on a server yet: it refuses. Elsewhere: sounds, made with']],
  move: [['Run it on the Mac that\'s connected', 'Run it in the Pylon that\'s connected']],
  devices: [['the user\'s other Macs and phones that use', 'the user\'s Macs and phones that use'], ['on another Mac (a laptop)', 'on a Mac (a laptop)']],
  tools: [
    ['this Mac\'s commands', 'this server\'s commands'],
    [`(node, uv, python3, gh, rg, jq,
                                             ffmpeg…), without asking; it waits until done. Another of
                                             Homebrew's: first pyl tools add <command> --install "brew
                                             install <formula>". Anything else for the whole Mac asks
                                             the user, so put it in a folder instead:`,
    `(node, uv, ffmpeg…), without
                                             asking; it waits until done. Ubuntu's packages (apt) only
                                             root installs, and you aren't: put it in a folder instead:`],
    ['so the next Mac gets it too (--install "brew install ffmpeg")', 'so the next machine gets it too (--install "uv tool\n                                             install yt-dlp")'],
    ['(Studio, pyl image, code)', '(Studio, code)'],
  ],
  products: [[`[--web [/<path>]]
                                             a program with a window; or with --web, one that serves
                                             pages: it has to use`, `--web [/<path>]
                                             a program that serves pages (one with a window of its own
                                             nobody would see here): it has to use`],
  [`limits, and can't open other
                                             apps: start a Mac app by the program inside it
                                             (My.app/Contents/MacOS/My)`, 'limits']],
  hooks: [['Never cron or launchd', 'Never cron or systemd']],
  web: [['the page in Pylon, or in Chrome by a button on the card.', 'the page in Pylon.']],
  // pyl <app> help (src/pylon.js; videos: src/video-cmd.js)
  notes: [['Markdown files on this Mac', 'Markdown files on this server']],
  files: [['in folders on this Mac', 'in folders on this server']],
  videos: [
    ['an H.264 copy of a recording Pylon can\'t play (ProRes and the like)', 'not on a server: make the H.264 .mp4 yourself, with ffmpeg'],
    ['copy files in with cp -c (takes no space on the same disk)', 'copy files in with cp'],
  ],
};
const fitted = (what, text) => (PUT[what] || []).reduce((t, [mac, here]) => t.split(mac).join(here), text);
const fit = (what, text) => (server ? fitted(what, text) : text);
// All of a list of helps, each by its name.
const fitAll = (helps) => { if (server) for (const k of Object.keys(helps)) helps[k] = fitted(k, helps[k]); };
// The machine an agent runs on, as it's told.
const HERE = server ? 'this server' : 'this Mac';

module.exports = { PUT, fit, fitAll, HERE };
