# Pylon on a Linux server

One person's Pylon on a server of its own (Ubuntu 24.04), used from their laptop and phone as another Mac's is
(DEVICES.md, PHONE.md). It only calls out, to the relay: no port is open for it. What's different there is in files of
its own, picked by `process.platform`; on a Mac nothing changes.

## The sandbox: `src/bubble.js`

What `src/seatbelt.js` is on a Mac, with the same rules (`closed`, `noWrite`), made with bubblewrap. `seatbelt.js`
gives it out on Linux, so its callers don't know the difference.

- It can't be made (not installed, or Ubuntu's AppArmor has no profile for it): nothing runs. The command becomes one
  that says why and fails. Claude Code's own sandbox is asked about first (`claudeWhy`), as it only says it failed.
- What's closed is covered by an empty folder. Each folder above it is mounted on itself, so it can't be renamed: that
  would take what's closed to a path nobody closed. So a move from one of those to another copies.
- The agent has its own list of processes: `/proc/<n>/root` of one outside leads round every mount.
- Sockets are ways out (`OUT`): the screen, systemd, D-Bus, Docker. All closed, for Claude Code's commands too
  (`forClaude`): on Linux it lets commands open every socket or none, and pyl needs Pylon's.
- What the AIs are signed in with is a file here (`SIGNED`; SERVER-SIGNIN.md). The other AI's folder is closed whole. Its own
  is open to the program, which needs it, and closed to what its agent does: Claude Code's commands by its own sandbox
  (`forClaude`) and its file tools by name (`denyClaude`), Codex's both by a box of Codex's inside this one (`forCodex`;
  what Pylon itself asks Codex, a title or a summary, gets one too),
  which writes only where Pylon's user can: the home folder, temp, disks.
- A helper's own folders are known by their number (`number`, `LOOK`): a mount follows a link put in a folder's place.
- A path that isn't there can't be closed. `~/.ssh` is made first; others are left out until the next turn.
- What Pylon, the person's shell or an AI runs or obeys in the home folder is only to be read for agents
  (`src/home-closed.js`: one list, each with its reason and, when not for both, where it counts; a Mac's part: docs/RUNS.md): the shell's files (zsh's compiled ones, `.zshrc.zwc`, too), git's, npm's and
  curl's settings, the folders on the PATH, the AIs' settings and programs, what Claude Code runs before each command (`~/.claude/shell-snapshots`), what Electron loads, the user's services. An agent
  that wrote there ran as Pylon, outside its box. What Pylon writes or moves for an agent, at a path it names (`--out`, a file
  put in Files), has no box round it: it's refused there by the same list (`refused` in pylon.js's `mayTouch`; `places` in
  guard.js's zones, for a link put in the way while Pylon is busy). All the rest of the home folder stays open. One that isn't there is made, in a
  form that changes nothing. The person's terminal, the Run button and Pylon's own installs have no box, so they write there.
  An agent that's refused is told to hand over the command (`bin/pyl.js`, by both AIs' hooks).
  Open, to mend before servers open to others: `~/.claude/.config.json`, which Claude Code takes in place of `~/.claude.json`, is closed
  only once it's there. Up to 2.1.296 Claude Code takes an empty one too (the person's account and MCP servers are gone), so it isn't made;
  until it's there, an agent of Codex's in its box can put one, and the person's own Claude Code then goes by it. The mend: make it only where Claude Code is 2.1.299 or newer.
  Left: a file the person replaces while an agent works (an editor, `sed -i`) is open in that agent's box until its turn ends; one
  that's a link of theirs is closed where it leads, but its name can be given to another; `less`, `vim` and the like obey files of
  their own, run only by the person.
- What makes a picture or a sound for an agent (`src/maker-linux.js`) gets that agent's words, so its box begins with nothing
  and has only what's put in: `/usr`, a few files of `/etc`, Codex's program, its working folder and a home made for that
  one time. The network is open, as on a Mac: what listens on the server itself is as near as it is there. Of the sign-in it gets
  what one turn needs (`lent`: a list of what goes in), without what renews it: Codex does that before, outside (`fresh`).
  A key never ends, so with one nothing is made. All of it is in `<data>/maker` (`src/maker-place.js`), closed to agents as all of
  Pylon's data is, and what Pylon saves on the way too: in `/tmp` an agent could read the sign-in, or put a link in a
  sound's place. It's emptied when Pylon starts. A picture is taken out only from where it really is, and only when
  it is one. Gemini isn't there yet.
- A file Pylon makes of another on its way (a note's picture made smaller, a PDF's pages to be looked at, a note for Word) is
  made in that folder too, as is an answer Codex gives Pylon, never in `/tmp`: the converter's output is written by Pylon's user, and would follow a link an
  agent put there. A Mac has the same folder (in `~/Library/Application Support/Pylon`), for all that Pylon saves on its way or passes on (a
  file from another device, a phone's preview, another person's sheet, a sign-in's address, an install for Terminal, an update): the
  temporary files of a Mac are open to every agent too. A program Pylon runs on a file that may be an agent's (`sips`, `textutil`,
  `afconvert` …) gets a copy from there (`lent`), and what it makes is made there, then put in its place by Pylon itself: `guard.js`
  sees what Pylon opens, not what another program does. The folder is emptied when Pylon starts, so a second Pylon,
  on its way out as the first has the lock, doesn't come that far (the end of `src/main.js`). `scripts/check-converted.js` is an agent that tries, on both.
- What Pylon asks Claude Code, Codex and Antigravity for itself (who's signed in, a task's name, an answer, the voice) runs outside
  every sandbox. It starts in `<data>/own` (`src/own-start.js`, on a Mac too): closed to agents, with an empty repository in it, so
  neither a hook, an AGENTS.md or CLAUDE.md nor a repository's user and commits from the temporary or the home folder gets in.

## The screen

Electron draws nothing without one (`--ozone-platform=headless` starts, and every picture is 1 × 1). So Xvfb runs beside
it, with `-nolisten tcp -nolisten local`; its socket in `/tmp/.X11-unix` is closed to agents.
A window that isn't shown never draws there, and `Page.captureScreenshot` of it never answers (`capturePage` does). So one
that's pictured that way is shown without the keyboard (`showInactive`, `src/design-export.js`): nobody sees that screen.

## Terminals: `src/terminal.js`

`script` and `stty` take other words there; the rest is one code. The shell is bash 5, which says when a command starts
(`PS0`), as zsh does and a Mac's own bash doesn't. A terminal doesn't get the names of Pylon's screen and key.

The service stops Pylon alone (`KillMode=process`), and `script` there doesn't hear SIGHUP. So it's ended with SIGKILL
(`hang`), which closes its terminal: the shell in it gets the SIGHUP. `setpriv --pdeathsig` does the same when Pylon is
killed.

## Files made into others: `src/convert.js`, `src/convert-linux.js`

What sips, PDFKit and textutil do on a Mac: ImageMagick, poppler, catdoc and pandoc. Each runs in the sandbox, without a
network and with the person's folder closed: it gets the file as its input and gives the other as its output, and is told
what kind it is by its first bytes. It needs of Ubuntu: `imagemagick libheif-plugin-libde265 poppler-utils catdoc pandoc`
(the second reads an iPhone's HEIC). Not there: making a HEIC, and reading a Mac's web archive.

## Tools: `src/setup-linux.js`

git, python3, gh, rg and jq come with the server (`server/packages`): only root puts them in, and nobody has Homebrew
there. A missing one says so. ffmpeg is fetched when a task needs it, as a build of its own (Ubuntu's brings 96 packages); a sound as .m4a needs it
(`src/sound-linux.js`).

## What agents are told: `src/server-words.js`

Their instructions and pyl's helps are written for a Mac. That file has, for each place that isn't true here, the words
it takes on a server (no Homebrew, Keychain or `open`; the data folder is `~/.config/Pylon`). On a Mac they're given out as
they are. `scripts/check-server-words.js` (in `npm run check`) fails when one no longer fits, or a Mac's word comes
without one. Something that begins to work here: take its lines out there too.
