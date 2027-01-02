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
- Not made there yet: pictures and sounds (`src/maker.js`). It refuses, and says so.

## The screen

Electron draws nothing without one (`--ozone-platform=headless` starts, and every picture is 1 × 1). So Xvfb runs beside
it, with `-nolisten tcp -nolisten local`; its socket in `/tmp/.X11-unix` is closed to agents.
