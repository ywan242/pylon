#!/bin/bash
# A backup of the Pylon on this server, while it runs (docs/SERVER-BACKUP.md). Only by its service, which hands it the
# two keys: systemctl start pylon-backup. How it went is in its log and in $STATE/last.json.
#
# Root here holds the keys and may read anything; the home folder is its user's, who can put a link anywhere in it, also
# while it's read. So root opens nothing there by itself: the lists are read as that user, and restic reads the files from
# a place where there's nothing else (boxed).
set -uo pipefail
umask 077
export HOME=/root PATH=/usr/sbin:/usr/bin:/sbin:/bin
USER_=${PYLON_USER:-pylon} APP=${PYLON_APP:-/opt/pylon/current} STATE=${PYLON_BACKUP_STATE:-/var/lib/pylon-backup}
export RESTIC_REPOSITORY=${PYLON_BACKUPS:-/var/backups/pylon} RESTIC_CACHE_DIR=$STATE/cache
mkdir -p "$STATE"; chmod 755 "$STATE"
last=$STATE/last.json began=$(date +%s) errors=$STATE/errors

# say <ok> <why> [<size> <added> <id>]: "good" is when the last good one was made, kept through those that fail.
say() {
  local good; good=$(jq -r '.good // empty' "$last" 2>/dev/null)
  [ "$1" = true ] && good=$(date -Is)
  jq -n --argjson ok "$1" --arg why "$2" --arg when "$(date -Is)" --arg good "$good" --argjson took $(($(date +%s) - began)) \
    --argjson size "${3:-0}" --argjson added "${4:-0}" --arg id "${5:-}" '{$ok, $why, $when, $good, $took, $size, $added, $id}' > "$last.new" &&
    chmod 644 "$last.new" && sync "$last.new" && mv "$last.new" "$last" && sync "$STATE"
}
fail() { say false "$1"; echo "The backup failed: $1" >&2; exit 1; }
words() { tail -n 3 "$errors" | tr '\n' ' ' | cut -c1-400; }

# From pylon-backup-failed.service: it was stopped, or never began (a key that's missing).
if [ "${1:-}" = ended ]; then
  if [ "$(jq -r '.ok' "$last" 2>/dev/null)" != false ] || [ "$(jq -r '.why' "$last")" = "It hasn’t finished." ]; then
    say false "It didn’t start, or was stopped before its end: journalctl -u ${PYLON_BACKUP_UNIT:-pylon-backup}"
  fi
  exit 0
fi

# One at a time, and none while one is put back (restore.sh).
exec 7>"$STATE/lock"; flock -n 7 || { echo "Not now: a backup is being made or put back." >&2; exit 1; }
# (Said first: one that's cut off leaves this, not the good one of the day before.)
say false "It hasn’t finished."
keys=${CREDENTIALS_DIRECTORY:-/none}
[ -s "$keys/vault-key" ] && [ -s "$keys/backup-key" ] || fail "It wasn’t handed its keys: run it as its service."
export RESTIC_PASSWORD_FILE=$keys/backup-key
home=$(getent passwd "$USER_" | cut -d: -f6); data=$home/.config/Pylon copies=$home/.config/Pylon/backup-copies
[ -n "$home" ] || fail "There’s no user $USER_ here."
# as_him <seconds> …: as that user, who can also make it stand still (SIGSTOP): never waited for without an end.
as_him() { local t=$1; shift; timeout -k 5 "$t" runuser -u "$USER_" -- "$@"; }
parts() { as_him "${PYLON_BACKUP_COPYING:-1h}" env -i HOME="$home" ELECTRON_RUN_AS_NODE=1 "$APP/node_modules/electron/dist/electron" "$APP/server/backup-parts.js" "$@"; }
run=$(mktemp -d /run/pylon-backup.XXXXXX) || fail "There’s no room in /run."
trap 'rm -rf "$run" "$STATE"/seen.*; as_him 60 rm -rf "$copies"' EXIT
trap 'exit 143' TERM INT

# Where the backups are. Made once: gone later (a disk that isn't there), an empty new one would look like all is well.
# (--no-lock: one that lost its power while it cleared old ones left all of it locked; that's undone below.)
if ! restic cat config --no-lock >/dev/null 2>"$errors"; then
  [ ! -e "$STATE/made" ] || fail "The backups can’t be opened: $(words)"
  restic init -q 2>"$errors" || fail "The place for backups can’t be made: $(words)"
fi
touch "$STATE/made"
restic unlock -q --remove-all 2>/dev/null # (one that was cut off left its lock; no other is at work, see above)

parts copy "$home" 2>"$errors"; code=$?
case $code in 0) ;; 124 | 137) fail "Copying its databases didn’t come to an end, so it was stopped." ;; *) fail "Its databases couldn’t be copied: $(words)" ;; esac
for f in take leave left made.json wrong; do as_him 60 head -c 50M "$copies/$f" > "$run/$f" 2>"$errors" || fail "What to take couldn’t be read: $(words)"; done
wrong=$(head -c 400 "$run/wrong" | tr -d '\0')
while IFS= read -r -d '' p; do
  case $p/ in *//* | */../*) ;; "$home"/?*) continue ;; esac
  fail "A strange name in what to take: $p" # (restore.sh wouldn't put it back)
done < "$run/take"

# A program with the home folder (only to read), the backups, and nothing else of this machine: no key, no /etc, no /proc. A
# link that leads out of the home folder leads nowhere. restic's own key comes in by its input, and is in no file and no
# variable there: restic puts variables into the patterns in "leave", which are that user's, and says those it can't read.
# (aa-exec: with a profile Ubuntu has for bwrap, not in use by itself, what runs in it couldn't read that user's files.)
boxed() {
  aa-exec -p unconfined -- bwrap --clearenv --setenv RESTIC_REPOSITORY "$RESTIC_REPOSITORY" --setenv RESTIC_CACHE_DIR "$RESTIC_CACHE_DIR" --unshare-pid --unshare-ipc --unshare-net --die-with-parent --cap-add CAP_DAC_READ_SEARCH \
    --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 --dev /dev --tmpfs /tmp --ro-bind "$home" "$home" \
    --bind "$RESTIC_REPOSITORY" "$RESTIC_REPOSITORY" --bind "$RESTIC_CACHE_DIR" "$RESTIC_CACHE_DIR" --ro-bind-data 8 /take --ro-bind-data 9 /leave \
    --chdir / "$@" 8<"$run/take" 9<"$run/leave"
}
# seen <before|after>: all that should be in it, looked up without the lists above but for where to look: what isn't hidden
# in the home folder, and "take". No sockets, as restic has none. With each its number and when it was made: a new file
# often gets the number of one just deleted.
seen() {
  { boxed /usr/bin/find "$home" -mindepth 1 -maxdepth 1 ! -name '.*' -print0 && cat "$run/take"; } < /dev/null 2>"$errors" | sort -zu > "$STATE/seen.top" || fail "What’s in the home folder couldn’t be looked up: $(words)"
  boxed /usr/bin/find -files0-from - ! -type s -print0 < "$STATE/seen.top" 2>"$errors" | boxed /usr/bin/xargs -0 stat --printf '%i-%.9W %n\0' > "$STATE/seen.$1" 2>>"$errors"
  local e; e=$(grep -av ': No such file or directory$' "$errors" | head -n 3 | tr '\n' ' ')
  [ -z "$e" ] || wrong="$wrong couldn’t be looked up: $e"
}
# The vault's key by itself, not among that user's files: a new one only when it changed. The backup's tag says which.
same_key() { [ -n "$sealed" ] && restic dump -q "$sealed" /vault-key 2>/dev/null | cmp -s - "$keys/vault-key"; }
sealed=$(restic snapshots --json --host pylon-key latest 2>/dev/null | jq -r '.[-1].id? // empty')
same_key || sealed=$(restic backup --json --host pylon-key --stdin --stdin-filename vault-key < "$keys/vault-key" 2>"$errors" | tail -n 1 | jq -r '.snapshot_id // empty')
same_key || fail "The vault’s key couldn’t be put in it: $(words)"

mkdir -p "$RESTIC_CACHE_DIR"
seen before
out=$(boxed /usr/bin/restic backup --json --host pylon --group-by host --tag "key-$sealed" --files-from-raw /take --exclude-file /leave < "$keys/backup-key" 2>"$errors" | tail -n 1)
code=$? # (restic's: pipefail)
# 3: it couldn't read some. Those that were gone by then (Pylon is at work) are no fault.
if [ "$code" = 3 ]; then
  missed=$(jq -rR 'fromjson? | select(.message_type == "error" and .error.Err != 2) | .item' "$errors" | head -n 5 | tr '\n' ' ')
  [ -z "$missed" ] || wrong="$wrong couldn’t be read: $missed"
elif [ "$code" != 0 ]; then fail "$(words)"; fi
id=$(jq -r '.snapshot_id // empty' <<<"$out")
[ -n "$id" ] || fail "restic didn’t say what it made."
seen after

# Is it one that can be put back? The vault is in it (its key was looked at above), and what's kept is whole.
! as_him 60 test -e "$data/vault.bin" || [ "$(restic dump "$id" "$data/vault.bin" 2>"$errors" | wc -c)" -gt 0 ] || fail "The vault isn’t in it."
for f in take made.json; do restic dump -q "$id" "$copies/$f" 2>"$errors" | cmp -s - "$run/$f" && continue
  restic forget -q "$id" 2>/dev/null # (or it would be the newest, the one restore.sh takes)
  fail "The list of what’s in it was changed while it was made, so it couldn’t be put back. The one before is still there."
done
missing=$(restic ls --json "$id" 2>"$errors" | env -i ELECTRON_RUN_AS_NODE=1 "$APP/node_modules/electron/dist/electron" "$APP/server/backup-check.js" "$STATE/seen.before" "$STATE/seen.after" "$run/left" "$copies" "$(jq length "$run/made.json")" 2>>"$errors") ||
  fail "It’s made, but what’s in it couldn’t be compared with what should be: $(words)"
[ -z "$missing" ] || wrong="$missing. $wrong"
restic check -q --read-data-subset=5% >/dev/null 2>"$errors" || fail "It’s made, but what’s kept isn’t whole: $(words)"
[ -z "$wrong" ] || fail "It’s made, but not whole: $wrong"
# (Only now: one that isn't good never takes an older one's place.)
restic forget -q --host pylon --group-by host --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune 2>"$errors" || fail "It’s made, but the old ones couldn’t be cleared: $(words)"

size=$(jq .total_bytes_processed <<<"$out") added=$(jq .data_added <<<"$out")
say true "" "$size" "$added" "$id"
echo "Backup made: $(numfmt --to=iec "$size"), $(numfmt --to=iec "$added") of it new, in $(($(date +%s) - began)) seconds."
