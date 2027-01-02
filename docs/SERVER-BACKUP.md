# Backups of a Pylon on a server: `server/backup.sh`, `server/restore.sh`, `server/backups.sh`

Every night (`pylon-backup.timer`), while Pylon runs, with restic: encrypted on the machine before it's written anywhere,
and only what changed. Kept: 7 days, 4 weeks, 6 months. By hand: `systemctl start pylon-backup`.

How it went is in its log (`journalctl -u pylon-backup`) and in `/var/lib/pylon-backup/last.json`: `ok`, `why` not, `when`,
`good` and `good_id` (when the last good one was, and which; kept through those that fail), `size`, `added`. It says "not ok" before it begins, so one that's cut off never
leaves yesterday's yes; `pylon-backup-failed` says it for one that couldn't start. Whoever shows it: also look at how old
`good` is, as a machine that's off says nothing. One that misses something is made all the same, and not ok.

A machine that waits for the key to its backup (`/var/lib/pylon-daemon/waits`) makes none: an empty Pylon's would stand beside
the real one's.

## Is all of it in there

Names are anyone's (an agent's, an old zip's), and one list says to restic what to leave out. So a name could once leave out
others: a line break in it made a line of its own. Two things against that, each enough by itself:

- What can't be said in that list (a line break, a space at the end, bytes that aren't letters) never goes in it. It's then
  in the backup as it is, and a database's good copy goes over it when it's put back.
- `backup-check.js` compares what was in the home folder just before and after with what restic says is in the backup,
  name by name. Missing and not left out on purpose: not ok, with its name. It doesn't ask why, so it finds other causes too.
  What came, went or was replaced meanwhile is no fault. It looks at names, not at what's in the files: restic says which it
  couldn't read. Outside Pylon's own data only databases with a copy may be left out, whatever that list says.

What runs as that user can change those lists too while they're made: one change is found, several that fit together aren't.
That user can hide their own work from a backup, never read or change anyone else's.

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
for its turn; websites' storage (LevelDB) until no file came or went meanwhile. Chromium keeps some locked for as long as
it runs, so a turn never comes: two it makes again, and they're left out (`DIPS`, `declarative_performance_observer.db`);
`QuotaManager`, the list of what websites keep, is copied as the file it is, with its `-wal`. Any locked database is, but only
when no change was under way and two readings are the same; else it's tried again for ten seconds, and then the backup isn't ok
(`scripts/check-backup-locked.js`). A cookie set in the last moments may not be on the disk yet.

Put back, `<data>/server/put-back` says when that backup was made (`{ at, from }`), for Devices: one disconnected since then
may be there again. `scripts/check-put-back.js` tries it.

## Root and that user's files

Root makes the backup, as it holds the keys. The home folder is its user's, who can swap any file or folder there for a
link while it's read: root once put `/etc/shadow` and the backup's own key in a backup that way. So:

- Root opens nothing in the home folder by itself, and passes nothing on that it didn't check. What `backup-parts.js` wrote
  down is read as that user.
- restic reads the home folder in a place where there's nothing else of the machine (`boxed` in `backup.sh`, with bwrap):
  no key, no `/etc`, no `/proc`.
- restic's key comes in by its input there, never in a variable: restic puts variables into the patterns of what to leave,
  and repeats a bad one in its error. So root makes those patterns itself, out of names, with no variable in them.
- With a folder for backups, nothing in there has the network. With S3, restic alone has (not what looks through the home
  folder): the machine's whole network, as restic must find the storage by name; the clouds' own addresses that hand out a
  machine's keys are closed (`IPAddressDeny`). It also has the storage's key there, in a folder of root's in memory, and the list of
  authorities to trust. It runs only `cat`, to read that key, and calls only the storage; but it's restic we trust in that, not the box.
- One at a time: backup and restore hold the same lock (`lock` in its state folder), so what a cut-off one left locked in
  the backups is cleared by the next. `restore.sh` ends a backup that's at work, once its key has opened the backups.
- `restore.sh` puts back only what's in the home folder, and is that user for all it does there. To try the vault's key,
  `backup-parts.js opens` takes the key as root, then becomes that user before it opens a file.

## Its keys (`server/backups.sh key`, `keys`)

The vault's key is inside a backup, so what opens one opens all. Each of these does, by itself:

- **The machine's own**, made by setup (or by `restore.sh`, on a new machine), kept as the vault's key is (SERVER-KEY.md): in
  `backup-key`. Gone with the machine.
- **One for each of the user's devices.** Made there. Pylon leaves it in `~/.config/Pylon/server/keys/mac-<12 hex>`.
- **One on paper**: the same, `paper-<12 hex>`. For when every device is lost too.
- None of ours: we can't open a backup, nor help who has lost all of these. Say so before it's too late.

`pylon-keys.path` sees such a file, root reads it as Pylon's user, adds it and deletes the file; an empty one takes that key
away. So write it whole: another name first, then rename it. A new one of the same name takes the old one's place. Who has one,
and since when, is in `/opt/pylon/keys.json`. What runs as Pylon's user can add one too: it can read the work already.

A key is 7 times 4 letters, without those that look alike; small letters and no dashes are fine. By hand: `backups.sh key add <who>`
(prints one; `--given` takes it from its input), `key remove <who>`; `key remove machines`: those this Pylon ran on before.
A copy of the backups made before that still opens with the old key.

## Putting one back

On a new machine with Pylon installed, and the same user name and home folder. First where the backups are, if that's not a
folder on it (its storage key is two lines, name and secret):

    /opt/pylon/current/server/backups.sh place s3:https://<host>/<bucket>/<folder> --other < storage-key
    /opt/pylon/current/server/restore.sh --over < key-file        (or without a file: it asks)

It puts all of it beside the home folder, tries whether the key opens the vault, and only then moves it in place and starts
Pylon. Where there's a Pylon with data it refuses (a new one has some already); with `--over` that one goes to `/home/<user>.before-<time>` (root's, as
cookies are in it) and its keys stay beside the new. `--which <id>` takes an older one (`restic snapshots`).
Any of the keys will do. The machine makes one of its own (`server-<time>`); then take the old machine's away, with `backups.sh
key remove machines`. It ends with 0 when it's put back, 3 when the key opens nothing (nothing is touched then), 1 otherwise.
Broken off while it moves things in place (a power cut too), Pylon doesn't start by itself: run it again with `--over`.
The old machine must stay off: two of one Pylon answer the same devices and do the same work.

## Where

A folder on the machine itself (`/var/backups/pylon`) until told otherwise: no help when the machine is lost. `backups.sh place
<where>` moves them, to another folder or to storage that speaks S3, with every older one and every keeper's key: it's copied as
it is, tried there, and only then is the new place the one. The old place isn't touched. The storage's key is handed over by the
system as the others are (`storage-key`); the place itself is in `/etc/pylon-backup.conf`. The same place again: a new storage key.
Doesn't the old place answer any more, or is it empty, then only a place that has this machine's backups already will do.

On a rented machine (`/etc/pylon-cloud.json`) none of this: `pylon-root storage` says the place, and gives a key that
ends soon (an hour at AWS): `until` in the answer says when, and only that counts. What it has in a folder from before it was rented
goes there with `backups.sh place cloud`.

A backup, a restore or a move may take longer than one key. Each script has a helper beside it (`keep` in `backup-lib.sh`) that asks for
the next one when half the time is over, and puts it in the script's folder in `/run`: in memory, root's only, gone with the script. restic
and rclone read it there again by themselves, restic when four fifths of the time are over, rclone at the end. (Both take a key that
ends only from a program, so their settings say `cat` that file. From a variable or a plain file they'd read it once. An address on
127.0.0.1 would do too, but everyone on the machine can call that.) None to be had until the last one ended: restic is stopped, and it's
"not ok", with that as why. What's there already stays and is used by the next one; the older backups are as they were.

### Against someone who gets in to the machine

They have its keys, so also the storage's. What that one may do is up to the storage:

- **Versions (best).** The bucket keeps versions, and the key may write and delete but not destroy a version
  (`s3:DeleteObjectVersion`), nor change the bucket's rules (`s3:PutLifecycleConfiguration`, `s3:PutBucketVersioning`). **Refuse these
  by name** (`"Effect": "Deny"`): only not allowing them isn't enough everywhere. On MinIO a key with just `s3:DeleteObject` destroyed
  every version; with the refusal none. At a seller, try it before anyone relies on it: delete with `--versions`, as the thief would. A delete then only hides. A rule of the bucket destroys what's been
  hidden for 30 days. So old backups are cleared as always, and after a break-in there are 30 days to go back:
  `backups.sh before "2026-01-31 12:00" <folder>` gets them as they were. Costs what was cleared in the last 30 days.
- **Only add** (`place … --no-clear`): no delete but for `locks/`. With versions too, as what may be written may be written over. Nothing is ever cleared from here. Someone else must, and needs a
  key that opens the backups for it, not only the storage's: we hold none, so they grow for ever.

In both the key also needs `s3:GetObject`, `s3:PutObject`, `s3:ListBucket`; for `before` also `s3:GetObjectVersion`, `s3:ListBucketVersions`.
Tried on MinIO. By their documents (December 2026; not tried at any): AWS can do the first, with a policy. Backblaze B2 too: a key
without `deleteFiles`, and `daysFromHidingToDeleting`. Hetzner has versions, that rule and policies, but whether a policy can
refuse just this isn't said, and a key reaches every bucket of its project. Cloudflare R2 has no versions: only locks, by age, and a locked
object can't be deleted, so clearing breaks on the young ones.

## Needs

`restic`, `rclone` and `jq` from Ubuntu. What the scripts share, and other places and names (`PYLON_…`), is in `backup-lib.sh`.
