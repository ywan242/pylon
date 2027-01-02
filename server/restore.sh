#!/bin/bash
# Puts a backup back on a new machine (docs/SERVER-BACKUP.md). As root, once Pylon is installed there:
#   restore.sh [--which <id>] [--over] < <a file with a key that opens the backups>     (or it asks for the key)
# Are they elsewhere than in this machine's folder: backups.sh place <where>, first. It ends with 3 when the key opens nothing.
# --over: also where there's a Pylon with data. That one is moved beside the home folder; nothing is deleted.
set -euo pipefail
umask 077
SERVICE=${PYLON_SERVICE:-pylon} UNIT=${PYLON_BACKUP_UNIT:-pylon-backup}
. "$(dirname "$(readlink -f "$0")")/backup-lib.sh"
which=latest over=''
while [ $# -gt 0 ]; do case $1 in --which) which=${2:?which one?}; shift 2 ;; --over) over=1; shift ;; *) sed -n '2,5p' "$0"; exit 2 ;; esac; done
die() { echo "Not put back: $1" >&2; exit "${2:-1}"; }
[ "$(id -u)" = 0 ] || die "run it as root."
home=$(getent passwd "$USER_" | cut -d: -f6) || die "there’s no user $USER_ here. Install Pylon first."
stamp=$(date +%Y%m%d-%H%M%S) new=$(dirname "$home")/.pylon-new before=$home.before-$stamp
if [ -z "$over" ]; then
  for d in "$home/.config/Pylon" "$home/Pylon"; do [ -z "$(ls -A "$d" 2>/dev/null)" ] || die "there’s a Pylon with data here ($d). With --over it’s moved aside, and kept."; done
fi

run=$(mktemp -d /run/pylon-restore.XXXXXX) # (in memory: the keys are never on the disk as they are)
alone='' stopped='' moving=''
end() {
  local code=$?
  rm -rf "$run"
  [ "$code" = 0 ] || [ -z "$alone" ] && return # (not alone: what's beside the home folder is another's)
  if [ -n "$moving" ]; then chown root: "$before" 2>/dev/null || true; echo "It stopped halfway. What was here is in $before. Pylon isn’t started, and won’t be when the machine starts again. Run this again, with --over: the backup is as it was." >&2
  else rm -rf "$new"; [ -z "$stopped" ] || systemctl start "$SERVICE" || true; fi
}
trap end EXIT
trap 'exit 143' TERM INT
[ ! -t 0 ] || echo 'A key that opens the backups:' >&2
read_key > "$run/given" || die "it needs a key that opens the backups." 3
[ -e "$CLOUD" ] || [ ! -e "$KEYS/storage-key" ] || unseal storage-key "$run/storage-key" || die "the storage’s key can’t be read."
storage "$run/storage-key" || die "the storage’s key couldn’t be had."
export RESTIC_PASSWORD_FILE=$run/given RESTIC_CACHE_DIR=$run/cache

restic cat config --no-lock > "$run/config" 2>"$run/errors" || { code=1; ! grep -q 'wrong password or no key' "$run/errors" || code=3; die "the backups in $WHERE don’t open: $(words "$run/errors")" $code; }
# One at a time. A backup at work is ended (only now, with the right key): it's of the Pylon that goes, and it may stand
# still. What it had locked in the backups is cleared.
if ! alone; then
  [ "$(systemctl is-active "$UNIT")" != activating ] || { echo "A backup was being made: it’s ended."; systemctl stop "$UNIT"; }
  alone 60 || die "another is at work on the backups."
fi
alone=1
restic unlock -q --remove-all 2>/dev/null || true
# (One that was broken off left these open to agents, who are that user.)
for d in "$home".before-*; do [ ! -d "$d" ] || chown root: "$d"; done

restic snapshots --json --host pylon "$which" > "$run/shot" 2>"$run/errors" || die "there’s no such backup: $(words "$run/errors")"
id=$(jq -r '.[-1].id? // empty' "$run/shot") sealed=$(jq -r '[.[-1].tags[]? | select(test("^key-[0-9a-f]{64}$"))][0] // empty | ltrimstr("key-")' "$run/shot")
[ -n "$id" ] || die "there’s no such backup there."
# (Pylon's tasks know their folders by their whole path.)
jq -e --arg d "$home/.config/Pylon" '.[-1].paths | index($d)' "$run/shot" >/dev/null || die "it’s of another home folder than $home: $(jq -r '.[-1].paths[] | select(endswith("/.config/Pylon"))' "$run/shot")"
echo "The backup of $(jq -r '.[-1].time' "$run/shot" | cut -c1-16)."
[ -n "$sealed" ] && restic dump "$sealed" /vault-key > "$run/vault-key" 2>"$run/errors" && [ "$(stat -c %s "$run/vault-key")" = 32 ] || die "the vault’s key isn’t in it."

# All of it beside the home folder first, and tried there. Pylon is stopped from here: what's put back is its user's to
# read, and an agent at work is that user.
! systemctl is-active -q "$SERVICE" || { stopped=1; systemctl stop "$SERVICE"; }
# (Its agents work on without it, for the next one: not here. All of that user's, wherever it was started.)
for i in $(seq 1 20); do pkill -KILL -u "$USER_" || break; sleep 0.1; done
rm -rf "$new"; mkdir "$new"
restic restore "$id" --target "$new" --include "$home" --verify > "$run/errors" 2>&1 || die "$(words "$run/errors")"
chown -hR "$USER_:" "$new"
as_user() { env -i PATH="$PATH" HOME="$home" runuser -u "$USER_" -- "$@" 7>&-; } # (nothing of root's in its environment)
parts=(env ELECTRON_RUN_AS_NODE=1 "$APP/node_modules/electron/dist/electron" "$APP/server/backup-parts.js")
# From here on what's in $new is that user's: root opens none of it by itself, as a link in it could lead anywhere.
as_user head -c 50M "$new$home/.config/Pylon/backup-copies/take" > "$run/take" 2>"$run/errors" || die "it doesn’t say what’s in it: $(words "$run/errors")"
while IFS= read -r -d '' p; do
  case $p/ in "$home"/*/../* | "$home"/../* | *//*) die "a strange name in it: $p" ;; "$home"/?*) ;; *) die "a strange name in it: $p" ;; esac
done < "$run/take"
as_user "${parts[@]}" put "$new$home" || die "its databases couldn’t be put in their place."
env -i CREDENTIALS_DIRECTORY="$run" "${parts[@]}" opens "$new$home" "$(id -u "$USER_")" "$(id -g "$USER_")" || die "its key doesn’t open its vault."

systemd-creds encrypt --name=vault-key "$run/vault-key" "$run/try" 2>"$run/errors" || die "this machine can’t keep a key: $(words "$run/errors")"
# This machine gets a key to the backups of its own: the one given stays its keeper's, who may take it away one day.
make_key > "$run/backup-key"
fresh || die "the storage’s key couldn’t be had again."
restic key add --user "server-$stamp" --host pylon --new-password-file "$run/backup-key" >/dev/null 2>"$run/errors" || die "it can’t add a key of its own to the backups: $(words "$run/errors")"

# Then in its place, as its user: a link in a home folder leads that user nowhere new.
# (Not started by the machine meanwhile: a power cut now, and half of it would run with the other's key.)
systemctl -q disable "$SERVICE"
moving=1; mkdir "$before"; chown "$USER_:" "$before"
while IFS= read -r -d '' p; do
  rel=${p#"$home"/}
  as_user test -e "$new$p" || as_user test -L "$new$p" || continue
  if as_user test -e "$p" || as_user test -L "$p"; then as_user mkdir -p "$(dirname "$before/$rel")"; as_user mv -T "$p" "$before/$rel"; fi
  as_user mkdir -p "$(dirname "$p")"; as_user mv -T "$new$p" "$p"
done < "$run/take"
chown root: "$before" # (closed to agents, who are that user)
# This machine's own two, from now on. The ones it had are kept too: the Pylon that was here is sealed with one.
seal vault-key "$run/vault-key" && seal backup-key "$run/backup-key" || die "its keys couldn’t be kept."
jq -r .id "$run/config" > "$STATE/made"
RESTIC_PASSWORD_FILE=$run/backup-key say_keys || true
rm -rf "$new"; rmdir "$before" 2>/dev/null || echo "What was here is kept in $before."
sync
moving='' stopped=''
systemctl -q enable "$SERVICE"
systemctl start "$SERVICE" && sleep 3 && systemctl is-active -q "$SERVICE" || { echo "It’s all in its place, but Pylon didn’t start: journalctl -u $SERVICE" >&2; exit 1; }
echo "Put back. Sign in to Claude, Codex or Gemini again: those sign-ins are never in a backup."
echo "The machine it came from must stay off: two of one Pylon would answer the same devices, and do the same work."
