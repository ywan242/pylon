# Backups of a Pylon on a server: `server/backup.sh`, `server/restore.sh`

Every night (`pylon-backup.timer`), while Pylon runs, with restic: encrypted on the machine before it's written anywhere,
and only what changed. Kept: 7 days, 4 weeks, 6 months. By hand: `systemctl start pylon-backup`.

How it went is in its log (`journalctl -u pylon-backup`) and in `/var/lib/pylon-backup/last.json`: `ok`, `why` not, `when`,
`good` (when the last good one was), `size`, `added`. It says "not ok" before it begins, so one that's cut off never
leaves yesterday's yes; `pylon-backup-failed` says it for one that couldn't start. Whoever shows it: also look at how old
`good` is, as a machine that's off says nothing. One that misses something is made all the same, and not ok.

## Is all of it in there

Names are anyone's (an agent's, an old zip's), and one list says to restic what to leave out. So a name could once leave out
others: a line break in it made a line of its own. Two things against that, each enough by itself:

- What can't be said in that list (a line break, a space at the end, bytes that aren't letters) never goes in it. It's then
  in the backup as it is, and a database's good copy goes over it when it's put back.
- `backup-check.js` compares what was in the home folder just before and after with what restic says is in the backup,
  name by name. Missing and not left out on purpose: not ok, with its name. It doesn't ask why, so it finds other causes too.
  What came, went or was replaced meanwhile is no fault. It looks at names, not at what's in the files: restic says which it
  couldn't read.

What runs as that user can be made to stand still by that user, so it has a time limit (copying the databases: an hour).

## What's in it (`server/backup-parts.js`)

- All that isn't hidden in the home folder, and Pylon's data (`~/.config/Pylon`). The vault's key is a backup of its own
  beside it (host `pylon-key`), made again only when it changes; the tag `key-<id>` says which one belongs to it.
- Of Claude Code, Codex and Antigravity only their conversations, memories and skills, by name. Never a sign-in, their
  settings (a key may be in them), or the cookies of Claude's and OpenAI's websites: after putting one back, the person
  signs in to those again. Google's cookies are in it, as Gmail's are the same.
- Of any database in use all the while, so that no good copy could be made: as it is, and the backup isn't ok.
- Not: caches, sockets, locks, other hidden files (`~/.ssh`, `~/.bashrc`).

Copied while they're written, databases break. So those are copied first, to `~/.config/Pylon/backup-copies` (closed to
agents), and the live ones left out: SQLite (cookies, `index.sqlite`, any of the user's) by its own backup, which waits
for its turn; websites' storage (LevelDB) until no file came or went meanwhile. Chromium holds two others locked (`DIPS`,
`declarative_performance_observer.db`), and makes them again. A cookie set in the last moments may not be on the disk yet.

## Root and that user's files

Root makes the backup, as it holds the keys. The home folder is its user's, who can swap any file or folder there for a
link while it's read: root once put `/etc/shadow` and the backup's own key in a backup that way. So:

- Root opens nothing in the home folder by itself, and passes nothing on that it didn't check. What `backup-parts.js` wrote
  down is read as that user.
- restic reads the home folder in a place where there's nothing else of the machine (`boxed` in `backup.sh`, with bwrap):
  no key, no `/etc`, no `/proc`.
- restic's key comes in by its input there, never in a variable: restic puts variables into the patterns of what to leave,
  and repeats a bad one in its error. That list is the user's, and so is the error, in `last.json`.
- One at a time: backup and restore hold the same lock (`lock` in its state folder), so what a cut-off one left locked in
  the backups is cleared by the next. `restore.sh` ends a backup that's at work, once its key has opened the backups.
- `restore.sh` puts back only what's in the home folder, and is that user for all it does there. To try the vault's key,
  `backup-parts.js opens` takes the key as root, then becomes that user before it opens a file.

## Its key

`backup-key` opens a backup, and the vault's key is inside: one key for both. It's kept as the vault's is (SERVER-KEY.md);
setup makes it:

    openssl rand -hex 32 | systemd-creds encrypt --name=backup-key - /etc/credstore.encrypted/backup-key

That copy is gone with the machine, so another must be somewhere else, or no backup can be opened. Who keeps it isn't
decided. It can change without making the backups again (`restic key add`, `restic key remove`; not tried yet).

- The person's paired laptop: nothing to do, and we don't hold it. Lost with the laptop, unless there are two.
- The person, on paper: we don't hold it, and it outlives every device. Many won't write it down, and then it's all gone.
- We: always works, nothing to do. We could open every customer's vault, and so could who breaks in to us: say so to them.

## Putting one back

On a new machine with Pylon installed, the same user name and home folder, and the backups within reach:

    /opt/pylon/current/server/restore.sh --over < key-file        (or without a file: it asks)

It puts all of it beside the home folder, tries whether the key opens the vault, and only then moves it in place and starts
Pylon. Where there's a Pylon with data it refuses (a new one has some already); with `--over` that one goes to `/home/<user>.before-<time>` (root's, as
cookies are in it) and its keys stay beside the new. `--which <id>` takes an older one (`restic snapshots`).
Broken off halfway (a power cut too), Pylon doesn't start by itself: run it again with `--over`.
The old machine must stay off: two of one Pylon answer the same devices and do the same work.

## Where

A folder now (`PYLON_BACKUPS`, `/var/backups/pylon`). On the same disk it's no help when the machine is lost: before a
customer relies on it, it must be elsewhere (restic writes to S3; not tried yet).
Needs `restic` and `jq` from Ubuntu. Other places and names: the `PYLON_…` lines at the top of both scripts.
