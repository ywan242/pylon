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
- Websites are drawn twice as sharp, as a laptop's screen shows them. Measured with 2 processors, a page of 1440x900 seen from
  a laptop: 18 pictures a second while it's scrolled (half as sharp meanwhile), whole and sharp 0.3 s after, a click seen after
  0.12 s and the time of the line, nothing used at rest; something that keeps turning takes one and a half processors. What holds
  it up is Chromium putting the page together, on one processor. At 1.5 times it's 30 pictures a second. How many are on their way at once follows the line (Viewer.line): on a
  faster machine 30 a second also came through at 80 ms there and back with 20 Mbit/s, 12 with 8 Mbit/s, 6 with 4. `src/site-far.js`, cast.
- Never start it with `--inspect` or `--remote-debugging-port`: agents reach 127.0.0.1.

## Updates

`scripts/build-server.sh` makes the build, `Pylon-linux-x64.tar.xz`, to go into the release beside the Mac's (`release.sh`
doesn't do that yet).

`pylon-tend` looks once an hour (or when someone clicks Check for updates), checks the download against GitHub's
checksum, and puts it beside the version that runs. It goes in when nobody uses Pylon and no agent is at work, or after
12 hours anyway: agents work on while Pylon restarts (RUNS.md); or when someone clicks Restart to update.
Ubuntu's security fixes come by themselves too, and the machine starts again for them at such a moment, or after three
days: that cuts agents off, and they carry on after it.

Pylon and root tell each other through small files (`src/on-server.js` lists them). A start counts once Pylon has said
it's up. A new version that hasn't within 90 seconds, or ended before, twice, is taken back: the one before runs again, that version is
never tried again, and Settings says so. So does one that crashes.

- What a new version needs of Ubuntu goes in `server/packages`: it's there before that version starts.
- Its services (`server/*.service`) go in once it's up, and count from the next start. A version that can't start
  without a new service must come after one that brings it.
- Linux allows only so many watched folders, few on a small machine: `setup.sh services` raises that, so an update does too.
  Pylon leaves out `node_modules`, `.git` and the like (`src/watch-linux.js`), and goes on when there's no room: what isn't
  watched is seen when it's opened.
- Files are written through to the disk (`sync`) before they're relied on. A power cut right after a setup left them empty.

## When memory runs out

The kernel stops what has the highest number first (`oom_score_adj`), and of those the biggest (`src/memory-order.js`):

| Number | What |
|---|---|
| 600 | agents' commands, what Pylon runs of theirs (apps' functions, products, tiles, watches), converters, the speech model, npm, others' sheets, terminals in Pylon |
| 300, 200 | websites, and Chromium's graphics process |
| 100 | agents' programs |
| -500 | Pylon, the holders, the watchdog, the screen |

Agents and all they run are in a group with a limit: all memory minus 1700 MB, at least half, and 1 GB of swap. Pylon has
the group beside it. `pylon-root start` makes them (`groups`), from the first start with this version's `pylon.service` on.
Without them agents start all the same, with no limit together, and the log says so once.

An agent's command in its sandbox can give itself Pylon's number (-500), so it's stopped as late as Pylon. It stays in the agents'
group, with its limit. What runs outside a sandbox (an agent's own program, its MCP servers) can do that too, and go to Pylon's
group, where there's no limit. Neither can raise the limit or turn it off.

## Its signature

A server takes only a build signed by whoever releases Pylon, for that version and that kind of machine. Without one, or
with another's, it says so in Settings and stays as it is. So getting into GitHub isn't enough to change a server.

`scripts/server-sign.js make <file>` makes two keys, once, on the Mac of whoever releases. One goes into its Keychain, which
asks each time it's used. The spare one goes into <file>, to be kept elsewhere (a USB stick, a password manager). Never on
GitHub, a server, or with an agent. A machine we set up is given `pylon-root` by us, not from GitHub. Servers know both public halves from the start (`SIGNERS` in `server/pylon-root`).
A release: `scripts/build-server.sh`, `scripts/server-sign.js sign <build>`, and both files go in it.

- **The key is lost** (the Mac is gone): sign the next release with the spare one (`--spare <file>`). Before that, `make <new file> --beside`
  puts a new pair's public halves in that release: servers know the new ones once they have it.
- **Someone else has the key**: the same, and take its public half out of SIGNERS. Until a server has that release it
  would still take a build of theirs, if they can get into GitHub too.
- **Both are lost**: no server takes another update. Each runs on as it is, and has to be changed by hand, by root, or
  made new from a backup. There's no other way in: that's the point of it.
