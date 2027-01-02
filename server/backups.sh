#!/bin/bash
# Where this Pylon's backups are, and who can open them (docs/SERVER-BACKUP.md). As root. Neither makes them again.
#   backups.sh                       where they are, and whose keys open them
#   backups.sh list                  the backups
#   backups.sh place <where> [--region <r>] [--no-clear] [--other] [< its key]
#                                    from now on there, with all there are; the old place stays as it is.
#                                    --other: with those that are there already, of another machine, to put one back from
#                                    <where>: a folder, or s3:https://<host>/<bucket>/<folder>. Its key: two lines, name and secret.
#   backups.sh place cloud           on a rented machine: what it has in a folder from before goes to where Cloud says
#   backups.sh before <time> <folder>   as they were then, out of storage that keeps versions
#   backups.sh key add <who>         one more key that opens them, printed once. --given: not a new one but the one on its input
#   backups.sh key remove <who>      that one opens them no more. "machines": those this Pylon ran on before
#   backups.sh keys                  takes up the keys Pylon left for root: its devices' and the paper one
set -euo pipefail
umask 077
. "$(dirname "$(readlink -f "$0")")/backup-lib.sh"
die() { ! lost || set -- "$LOST"; echo "$1" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die 'Run it as root.'
run=$(mktemp -d /run/pylon-backups.XXXXXX); HOLD=$run/storage; trap 'let_go; rm -rf "$run"' EXIT; trap 'exit 143' TERM INT
export RESTIC_CACHE_DIR=$STATE/cache RESTIC_PASSWORD_FILE=$run/backup-key
open() {
  unseal backup-key "$run/backup-key" || die "This machine has no key to its backups ($KEYS/backup-key)."
  [ -e "$CLOUD" ] || [ ! -e "$KEYS/storage-key" ] || unseal storage-key "$run/storage-key" || die 'The storage’s key can’t be read.'
  storage "$run/storage-key" || die 'The storage’s key couldn’t be had.'
  [ "${1:-}" = unseen ] || answers >/dev/null 2>"$run/errors" || die "$WHERE: $(words "$run/errors")"
}
r() { restic -r "$WHERE" "$@" 2>"$run/errors" || die "$WHERE: $(words "$run/errors")"; }

# For rclone, which copies a place as it is: with all its keys. $1: FROM or TO. → its path there
remote() {
  local w=$2 u
  if [[ $w != s3:* ]]; then echo "$w"; return; fi
  u=${w#s3:}; [[ $u == http*://* ]] || u=https://$u
  local host=${u#*://}; host=${host%%/*}
  # (ENV_AUTH: its key out of that file, and again when it ends.)
  printf 'export RCLONE_CONFIG_%s_TYPE=s3 RCLONE_CONFIG_%s_PROVIDER=Other RCLONE_CONFIG_%s_ENDPOINT=%q RCLONE_CONFIG_%s_REGION=%q RCLONE_CONFIG_%s_ENV_AUTH=true RCLONE_CONFIG_%s_SHARED_CREDENTIALS_FILE=%q RCLONE_CONFIG_%s_NO_CHECK_BUCKET=true\n' \
    "$1" "$1" "$1" "${u%%://*}://$host" "$1" "${AWS_DEFAULT_REGION:-}" "$1" "$1" "${AWS_SHARED_CREDENTIALS_FILE:-}" "$1" > "$run/env-$1"
  echo "$1:${u#*://$host/}"
}

place() {
  local to=${1:?where?} region='' clear='' other='' id='' reached='' rented='' from old=$WHERE; shift
  while [ $# -gt 0 ]; do case $1 in --region) region=${2:?}; shift 2 ;; --no-clear) clear=no; shift ;; --other) other=1; shift ;; *) die "What’s $1?" ;; esac; done
  if [ "$to" = cloud ]; then [ -e "$CLOUD" ] && [ -z "$region$clear$other" ] || die 'Only on a rented machine, and with nothing more.'; rented=$CLOUD CLOUD='' # (until the old place is open)
  else [ ! -e "$CLOUD" ] || die 'This machine is rented: its backups are where Pylon’s cloud says. To take those from before there: place cloud'; fi
  to=${to%/}
  [ -n "$rented" ] || a_place "$to" || die 'A place is a folder (/…) or s3:https://<host>/<bucket>/<folder>.'
  [[ $region =~ ^[a-z0-9-]*$ ]] || die 'That’s no region.'
  # (The same place again: a new key for its storage, or another way of clearing.)
  [ "$to" = "$old" ] || case $to/ in "$old"/*) die 'Not inside the place they’re in now.' ;; esac
  alone 60 || die 'A backup is being made now. Try again when it’s done.'
  open unseen
  # (The old place may be out of reach: its key was taken away, or someone deleted it all. Then only a place that has them already will do.)
  if [ -z "$other" ] && [ -e "$STATE/made" ]; then
    id=$(cat "$STATE/made")
    if answers > "$run/here" 2>"$run/old-errors" && [ "$(jq -r .id "$run/here")" = "$id" ]; then reached=1; r unlock -q; fi
  fi
  from=$(remote FROM "$old")
  # From here on, the new place's.
  HOLD=$run/new-storage
  if [[ -z $rented && $to == s3:* ]]; then
    cat > "$run/new-key"; [ "$(wc -w < "$run/new-key")" = 2 ] || die 'It needs the storage’s key: two lines, its name and its secret.'
  fi
  CLOUD=${rented:-$CLOUD} WHERE=$to PYLON_BACKUP_REGION=$region; storage "$run/new-key" || die 'The storage’s key couldn’t be had.'
  to=$WHERE
  local there='' target; target=$(remote TO "$to")
  for f in FROM TO; do [ ! -f "$run/env-$f" ] || . "$run/env-$f"; done
  # Is it empty, another's, or out of reach?
  [[ $to == s3:* ]] || { mkdir -p "$to"; chmod 700 "$to"; }
  rclone lsf "$target" --retries 1 --low-level-retries 3 --contimeout 15s --timeout 30s > "$run/names" 2>"$run/errors" || grep -q 'directory not found' "$run/errors" || die "$to can’t be read: $(words "$run/errors")"
  if grep -qx config "$run/names"; then
    there=other; if restic -r "$to" cat config --no-lock > "$run/there" 2>"$run/errors"; then there=$(jq -r .id "$run/there"); fi
  fi
  [ -z "$other" ] || [ -n "$there" ] || die "There are none at $to."
  [ -z "$id" ] || [ -z "$there" ] || [ "$there" = "$id" ] || die "There are other backups at $to. To put one of those back here: the same with --other, then restore.sh"
  if [ -n "$id" ] && [ "$there" != "$id" ]; then
    [ "$to" != "$old" ] || die "This machine’s backups aren’t at $to."
    [ -n "$reached" ] || die "Those at $old can’t be copied: $(words "$run/old-errors")"
  fi
  # (There already, and cleared since: what's in the old place would come back.)
  [ -z "$rented" ] || [ -n "$id" ] || die 'This machine has no backups from before.'
  [ -z "$rented" ] || [ -z "$there" ] || { echo "They’re at $to already."; return; }
  if [ -n "$reached" ] && [ "$to" != "$old" ]; then
    # config last, and only once the rest is there and the same: without it the place isn't one, so a copy that broke off is never
    # taken for whole. Again goes on where it was.
    rclone copy "$from" "$target" --exclude '/config' --exclude '/locks/**' 2>"$run/errors" || die "Not all could be copied, so they stay where they are: $(words "$run/errors")"
    rclone check "$from" "$target" --one-way --exclude '/config' --exclude '/locks/**' 2>"$run/errors" || die "The copy isn’t the same, so they stay where they are: $(words "$run/errors")"
    rclone copy "$from" "$target" --include '/config' 2>"$run/errors" || die "Not all could be copied, so they stay where they are: $(words "$run/errors")"
    restic -r "$to" check >/dev/null 2>"$run/errors" || die "The copy isn’t whole, so they stay where they are: $(words "$run/errors")"
  fi
  [ -z "$rented" ] || { echo "The backups are where Pylon’s cloud says now, the older ones too. Those at $old are still there."; return; }
  if [[ $to == s3:* ]]; then seal storage-key "$run/new-key" || die 'This machine can’t keep the storage’s key.'; fi
  printf 'PYLON_BACKUPS=%s\nPYLON_BACKUP_REGION=%s\nPYLON_BACKUP_CLEAR=%s\n' "$to" "$region" "$clear" > "$CONF.new"; sync "$CONF.new"; mv "$CONF.new" "$CONF"
  if [ -n "$other" ]; then rm -f "$STATE/made"; echo "There are backups at $to. To put one back: restore.sh"
  elif [ "$to" = "$old" ]; then echo "The backups at $to open with that key."
  elif [ -n "$there" ] && [ -z "$id" ]; then echo "There are backups at $to. To put one back: restore.sh"
  elif [ -n "$id" ] && [ -z "$reached" ]; then echo "The backups are at $to now: those that were there. Nothing came from $old, which can’t be read."
  elif [ -n "$id" ]; then echo "The backups are at $to now, the older ones too. Those at $old are still there: delete them yourself, once a night has gone well."
  else echo "Backups go to $to from now on."; fi
}

# As they were at a time: storage that keeps versions has what was deleted or changed since.
before() {
  local at=${1:?when?} to=${2:?into which folder?} from
  [[ ( -e $CLOUD || $WHERE == s3:* ) && $to == /* ]] || die 'Only from storage that keeps versions, into a folder: before "2026-01-31 12:00" /…'
  at=$(date -u -d "$at" +%Y-%m-%dT%H:%M:%SZ) || die 'That’s no time.'
  [ -z "$(ls -A "$to" 2>/dev/null)" ] || die "$to isn’t empty."
  { [ -e "$CLOUD" ] || unseal storage-key "$run/storage-key"; } && storage "$run/storage-key" || die 'The storage’s key isn’t here.'
  from=$(remote FROM "$WHERE"); . "$run/env-FROM"
  mkdir -p "$to"
  rclone copy --s3-version-at "$at" "$from" "$to" --exclude '/locks/**' 2>"$run/errors" || die "Not all could be copied: $(words "$run/errors")"
  [ -s "$to/config" ] || die "There were no backups at $WHERE then."
  echo "In $to, as they were at $at. To go on with them: backups.sh place $to. To put one back: then restore.sh"
}

key() {
  local what=${1:-} who=${2:-} given=${3:-}
  [[ $who =~ ^[a-z][a-z0-9-]*$ ]] || die 'Whose? A short name: laptop, paper.'
  alone 60 || die 'A backup is being made now. Try again when it’s done.'
  open; who_has > "$run/names" 2>"$run/errors" || die "$(words "$run/errors")"
  case $what in
    add)
      if [ "$given" = --given ]; then read_key > "$run/new-key" && a_key "$(cat "$run/new-key")" || die 'That’s no key: 28 letters, as “key add” makes them.'
      else
        ! cut -f2 "$run/names" | grep -qx "$who" || die "$who has one already. Another name, or remove that one first."
        make_key > "$run/new-key"
      fi
      give "$who" "$run/new-key" 2>"$run/errors" || die "It couldn’t be added: $(words "$run/errors")"
      if [ "$given" = --given ]; then echo "$who’s key opens them now."; else cat "$run/new-key"; echo; fi ;;
    remove)
      local is=$who; [ "$who" != machines ] || is='root|server-[0-9-]+'
      cut -f2,5 "$run/names" | grep -qxE "($is)"$'\t'false || die "$who has none, or it’s the one this machine works with."
      for who in $(cut -f2,5 "$run/names" | grep -xE "($is)"$'\t'false | cut -f1 | sort -u); do take_away "$who" 2>"$run/errors" || die "$(words "$run/errors")"; echo "$who’s key doesn’t open them any more."; done
      echo 'If it’s in wrong hands: a copy of the backups made before still opens with it.' ;;
    *) die 'key add <who>, or key remove <who>' ;;
  esac
  say_keys || true
}
# From pylon-keys.path. None while this machine waits for the key to its backup: it has no backups yet, then.
keys() {
  [ ! -e "$WAITS" ] || exit 0
  alone 7200 || die 'Another is at work on the backups.' # (a backup takes them up itself)
  open unseen; local why; why=$(opened "$run/errors") || die "$why"
  take_keys "$run"
}

case ${1:-} in
  '') open; echo "At $WHERE"; who_has 2>"$run/errors" | awk -F'\t' '{print ($5 == "true" ? "This machine" : $2 " (" $3 ")") ", since " substr($4, 1, 10)}' ;;
  list) open; r snapshots -c ;;
  place) shift; place "$@" ;;
  before) shift; before "$@" ;;
  key) shift; key "$@" ;;
  keys) keys ;;
  *) sed -n '2,14p' "$0"; exit 2 ;;
esac
