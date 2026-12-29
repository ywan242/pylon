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
- A helper's own folders are known by their number (`number`, `LOOK`): a mount follows a link put in a folder's place.
- A path that isn't there can't be closed. `~/.ssh` is made first; others are left out until the next turn.
- Not made there yet: pictures and sounds (`src/maker.js`). It refuses, and says so.

## The screen

Electron draws nothing without one (`--ozone-platform=headless` starts, and every picture is 1 × 1). So Xvfb runs beside
it, with `-nolisten tcp -nolisten local`; its socket in `/tmp/.X11-unix` is closed to agents.

## Terminals: `src/terminal.js`

`script` and `stty` take other words there; the rest is one code. The shell is bash 5, which says when a command starts
(`PS0`), as zsh does and a Mac's own bash doesn't. A terminal doesn't get the names of Pylon's screen and key.

## Files made into others: `src/convert.js`, `src/convert-linux.js`

What sips, PDFKit and textutil do on a Mac: ImageMagick, poppler, catdoc and pandoc. Each runs in the sandbox, without a
network and with the person's folder closed: it gets the file as its input and gives the other as its output, and is told
what kind it is by its first bytes. It needs of Ubuntu: `imagemagick libheif-plugin-libde265 poppler-utils catdoc pandoc`
(the second reads an iPhone's HEIC). Not there: making a HEIC, and reading a Mac's web archive.
