#!/bin/bash
# Puts a backup back on a new machine (docs/SERVER-BACKUP.md). As root, once Pylon is installed there:
#   restore.sh [--which <id>] [--over] < <a file with the backup's key>     (or it asks for the key)
# --over: also where there's a Pylon with data. That one is moved beside the home folder; nothing is deleted.
set -euo pipefail
umask 077
USER_=${PYLON_USER:-pylon} APP=${PYLON_APP:-/opt/pylon/current} KEYS=${PYLON_KEYS:-/etc/credstore.encrypted} SERVICE=${PYLON_SERVICE:-pylon}
export RESTIC_REPOSITORY=${PYLON_BACKUPS:-/var/backups/pylon}
which=latest over=''
while [ $# -gt 0 ]; do case $1 in --which) which=${2:?which one?}; shift 2 ;; --over) over=1; shift ;; *) sed -n '2,4p' "$0"; exit 2 ;; esac; done
die() { echo "Not put back: $1" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run it as root."
home=$(getent passwd "$USER_" | cut -d: -f6) || die "there’s no user $USER_ here. Install Pylon first."
stamp=$(date +%Y%m%d-%H%M%S) new=$(dirname "$home")/.pylon-new before=$home.before-$stamp
if [ -z "$over" ]; then
  for d in "$home/.config/Pylon" "$home/Pylon"; do [ -z "$(ls -A "$d" 2>/dev/null)" ] || die "there’s a Pylon with data here ($d). With --over it’s moved aside, and kept."; done
fi

run=$(mktemp -d /run/pylon-restore.XXXXXX) # (in memory: the keys are never on the disk as they are)
stopped='' moving=''
end() {
  local code=$?
  rm -rf "$run"
  [ "$code" = 0 ] && return
  if [ -n "$moving" ]; then echo "It stopped halfway. What was here is in $before, what’s not yet put back in $new. Pylon isn’t started." >&2
  else rm -rf "$new"; [ -z "$stopped" ] || systemctl start "$SERVICE" || true; fi
}
trap end EXIT
trap 'exit 143' TERM INT
if [ -t 0 ]; then read -rsp "The backup’s key: " key; echo; else read -r key || [ -n "$key" ] || die "it needs the backup’s key."; fi
printf '%s' "$key" > "$run/backup-key"; unset key
export RESTIC_PASSWORD_FILE=$run/backup-key RESTIC_CACHE_DIR=$run/cache

restic cat config >/dev/null 2>"$run/errors" || die "the backups in $RESTIC_REPOSITORY don’t open: $(tail -n 1 "$run/errors")"
restic snapshots --json --host pylon "$which" > "$run/shot" 2>"$run/errors" || die "there’s no such backup: $(tail -n 1 "$run/errors")"
id=$(jq -r '.[-1].id? // empty' "$run/shot") sealed=$(jq -r '.[-1].paths[]? | select(endswith("/vault-key"))' "$run/shot")
[ -n "$id" ] || die "there’s no such backup there."
# (Pylon's tasks know their folders by their whole path.)
jq -e --arg d "$home/.config/Pylon" '.[-1].paths | index($d)' "$run/shot" >/dev/null || die "it’s of another home folder than $home: $(jq -r '.[-1].paths[] | select(endswith("/.config/Pylon"))' "$run/shot")"
echo "The backup of $(jq -r '.[-1].time' "$run/shot" | cut -c1-16)."
restic dump "$id" "$sealed" > "$run/vault-key" 2>"$run/errors" && [ "$(stat -c %s "$run/vault-key")" = 32 ] || die "the vault’s key isn’t in it."

# All of it beside the home folder first, and tried there. Pylon is stopped from here: what's put back is its user's to
# read, and an agent at work is that user.
! systemctl is-active -q "$SERVICE" || { stopped=1; systemctl stop "$SERVICE"; }
# (Its agents work on without it, for the next one: not here.)
for i in 1 2 3; do xargs -r kill -9 < "/sys/fs/cgroup/system.slice/$SERVICE.service/cgroup.procs" 2>/dev/null || true; done
rm -rf "$new"; mkdir "$new"
restic restore "$id" --target "$new" --exclude "$sealed" --verify > "$run/errors" 2>&1 || die "$(tail -n 3 "$run/errors")"
chown -hR "$USER_:" "$new"
as_user() { runuser -u "$USER_" -- env -i PATH=/usr/bin:/bin HOME="$home" "$@"; }
parts=(env ELECTRON_RUN_AS_NODE=1 "$APP/node_modules/electron/dist/electron" "$APP/server/backup-parts.js")
cp "$new$home/.config/Pylon/backup-copies/take" "$run/take"
as_user "${parts[@]}" put "$new$home" || die "its databases couldn’t be put in their place."
CREDENTIALS_DIRECTORY=$run "${parts[@]}" opens "$new$home" || die "its key doesn’t open its vault."

for k in vault-key backup-key; do systemd-creds encrypt --name=$k "$run/$k" "$run/$k.sealed" 2>"$run/errors" || die "this machine can’t keep a key: $(tail -n 1 "$run/errors")"; done

# Then in its place, as its user: a link in a home folder leads that user nowhere new.
mkdir "$before"; chown "$USER_:" "$before"; moving=1
while IFS= read -r -d '' p; do
  rel=${p#"$home"/}
  case /$rel/ in *//* | */../*) die "a strange name in it: $rel" ;; esac
  as_user test -e "$new$p" || as_user test -L "$new$p" || continue
  if as_user test -e "$p" || as_user test -L "$p"; then as_user mkdir -p "$(dirname "$before/$rel")"; as_user mv -T "$p" "$before/$rel"; fi
  as_user mkdir -p "$(dirname "$p")"; as_user mv -T "$new$p" "$p"
done < "$run/take"
chown root: "$before" # (closed to agents, who are that user)
# This machine's own two, from now on. The ones it had are kept too: the Pylon that was here is sealed with one.
mkdir -p "$KEYS"
for k in vault-key backup-key; do
  [ ! -e "$KEYS/$k" ] || mv "$KEYS/$k" "$KEYS/$k.before-$stamp"
  install -m 600 "$run/$k.sealed" "$KEYS/$k"
done
rm -rf "$new"; rmdir "$before" 2>/dev/null || echo "What was here is kept in $before."
moving='' stopped=''
systemctl start "$SERVICE" && sleep 3 && systemctl is-active -q "$SERVICE" || { echo "It’s all in its place, but Pylon didn’t start: journalctl -u $SERVICE" >&2; exit 1; }
echo "Put back. Sign in to Claude, Codex or Gemini again: those sign-ins are never in a backup."
echo "The machine it came from must stay off: two of one Pylon would answer the same devices, and do the same work."
