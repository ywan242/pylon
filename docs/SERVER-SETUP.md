# Setting up a server, and its updates: `server/`

A plain Ubuntu 24.04 becomes one person's Pylon, by itself (two to three minutes). As root:

    curl -fsSL https://raw.githubusercontent.com/ywan242/pylon/main/server/pylon-root -o /usr/local/sbin/pylon-root
    chmod 755 /usr/local/sbin/pylon-root && pylon-root install
    pylon-root link       # what the person opens on their laptop or phone: works a day, once

- `pylon-root`: all that root does. `setup.sh`: what Ubuntu needs (`packages`), once per machine; again, it only puts in
  what's missing. It never makes a new key where something is sealed with the old one.
- Pylon runs as the user `pylon`: no password, no sudo. Its code (`/opt/pylon`) is root's, so no agent changes it.
- Nothing from outside gets in but SSH: Pylon only calls out. The address where clouds hand a machine its own keys
  (169.254.169.254) is closed to Pylon and its agents.
- Its screen is a service of its own (`pylon-screen`): closed together with it, Pylon would crash before it has saved.
- Never start it with `--inspect` or `--remote-debugging-port`: agents reach 127.0.0.1.

## Updates

`scripts/build-server.sh` makes the build, `Pylon-linux-x64.tar.xz`, to go into the release beside the Mac's (`release.sh`
doesn't do that yet).

`pylon-tend` looks once an hour (or when someone clicks Check for updates), checks the download against GitHub's
checksum, and puts it beside the version that runs. It goes in when nobody uses Pylon and no agent is at work, or after
12 hours anyway: agents work on while Pylon restarts (RUNS.md); or when someone clicks Restart to update. Ubuntu's security fixes come by themselves too, and the
machine starts again for them at such a moment, or after three days: that cuts agents off, and they carry on after it.

Pylon and root tell each other through small files (`src/on-server.js` lists them). A start counts once Pylon has said
it's up. A new version that hasn't within 90 seconds, twice, is taken back: the one before runs again, that version is
never tried again, and Settings says so. So does one that crashes.

- What a new version needs of Ubuntu goes in `server/packages`: it's there before that version starts.
- Its services (`server/*.service`) go in once it's up, and count from the next start. A version that can't start
  without a new service must come after one that brings it.
- Files are written through to the disk (`sync`) before they're relied on. A power cut right after a setup left them empty.

## Not there yet

A signature of our own on the build: whoever could change a release on GitHub could change every server.
