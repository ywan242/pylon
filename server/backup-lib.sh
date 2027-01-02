# What backup.sh, restore.sh and backups.sh share (sourced by them): where the backups are, and what opens them.
# $CONF is written by "backups.sh place": PYLON_BACKUPS, a folder or s3:https://<host>/<bucket>/<folder>; PYLON_BACKUP_REGION,
# where a seller wants one; PYLON_BACKUP_CLEAR=no, where the storage lets this machine clear nothing.
# On a rented machine ($CLOUD is there) "pylon-root storage" says all of it instead, with a key for a few hours.
export HOME=/root PATH=/usr/sbin:/usr/bin:/sbin:/bin
CONF=${PYLON_BACKUP_CONF:-/etc/pylon-backup.conf} KEYS=${PYLON_KEYS:-/etc/credstore.encrypted} STATE=${PYLON_BACKUP_STATE:-/var/lib/pylon-backup}
CLOUD=${PYLON_CLOUD:-/etc/pylon-cloud.json} ROOT=${PYLON_ROOT:-/usr/local/sbin/pylon-root} WAITS=${PYLON_WAITS:-/var/lib/pylon-daemon/waits}
USER_=${PYLON_USER:-pylon} APP=${PYLON_APP:-/opt/pylon/current}
[ ! -f "$CONF" ] || . "$CONF"
WHERE=${PYLON_BACKUPS:-/var/backups/pylon}
a_place() { [[ $1 =~ ^(/|s3:)[A-Za-z0-9._:/-]+$ && ! $1/ =~ /\.\.?/ ]]; }

# storage <file>: finds the place, and puts the storage's key in the environment, as restic takes it from nowhere else that
# isn't a file on the disk. The file: a name on the first line, a secret on the second. Not read where Cloud gives one.
storage() {
  unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_DEFAULT_REGION; lasts=''
  if [ -e "$CLOUD" ]; then
    # (Cloud out of reach for a moment shouldn't cost a night's backup.)
    local said i; for i in 1 2 3; do said=$("$ROOT" storage 2>/dev/null) && break; [ $i != 3 ] || return 1; sleep 10; done
    { read -r WHERE; read -r PYLON_BACKUP_REGION; read -r AWS_ACCESS_KEY_ID; read -r AWS_SECRET_ACCESS_KEY; read -r AWS_SESSION_TOKEN; read -r lasts; } \
      < <(printf %s "$said" | jq -r '.place, .region, .key, .secret, .session, .until | . // "" | tostring | gsub("[\n\r]"; "")') || return 1
    [[ $WHERE == s3:* ]] && a_place "$WHERE" && [ -n "$AWS_SECRET_ACCESS_KEY" ] || return 1
    PYLON_BACKUP_CLEAR=''
  elif [ -s "$1" ]; then { read -r AWS_ACCESS_KEY_ID; read -r AWS_SECRET_ACCESS_KEY; } < "$1"
  else [[ $WHERE != s3:* ]] || return 1; fi
  [ -z "${AWS_ACCESS_KEY_ID:-}" ] || export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
  [ -z "${AWS_SESSION_TOKEN:-}" ] && unset AWS_SESSION_TOKEN || export AWS_SESSION_TOKEN
  [ -z "${PYLON_BACKUP_REGION:-}" ] || export AWS_DEFAULT_REGION=$PYLON_BACKUP_REGION
  export RESTIC_REPOSITORY=$WHERE
}
# A key for a few hours that ends within the next one: another. (A first backup can take long.)
fresh() { [ -z "${lasts:-}" ] || [ "$(date -d "$lasts" +%s 2>/dev/null || echo 0)" -gt $(($(date +%s) + 3600)) ] || storage ''; }

# as_him <seconds> …: as Pylon's user, who can also make it stand still (SIGSTOP): never waited for without an end. With
# nothing of root's in its environment, which that user could read, nor the lock.
as_him() { local t=$1; shift; env -i PATH="$PATH" HOME="$(getent passwd "$USER_" | cut -d: -f6)" timeout -k 5 "$t" runuser -u "$USER_" -- "$@" 7>&-; }
# One at a time: a backup, one put back, a move, a key. Waits that many seconds for another.
alone() { mkdir -p "$STATE"; chmod 755 "$STATE"; exec 7>"$STATE/lock"; flock -w "${1:-0}" 7; }
unseal() { systemd-creds decrypt --name="$1" "$KEYS/$1" "$2" 2>/dev/null; }
# seal <name> <file>: kept for this machine; the one it had stays beside it.
seal() {
  mkdir -p "$KEYS"; chmod 700 "$KEYS"
  systemd-creds encrypt --name="$1" "$2" "$KEYS/$1.new" 2>/dev/null || return 1
  sync "$KEYS/$1.new"
  [ ! -e "$KEYS/$1" ] || mv "$KEYS/$1" "$KEYS/$1.before-$(date +%Y%m%d-%H%M%S)"
  mv "$KEYS/$1.new" "$KEYS/$1"
}

# The place for backups, made when there's none yet. Gone later (a disk that isn't there), an empty new one would look like
# all is well: so which one it was is kept. $1: a file for errors. Says what's wrong.
# (--no-lock: one that lost its power while it cleared old ones left all of it locked; that's undone here, as no other is at work.)
opened() {
  local id had; had=$(cat "$STATE/made" 2>/dev/null || true)
  if ! id=$(restic cat config --no-lock 2>"$1" | jq -r .id) || [ -z "$id" ]; then
    [ ! -e "$STATE/made" ] || { echo "The backups can’t be opened: $(words "$1")"; return 1; }
    restic init -q 2>"$1" >/dev/null && id=$(restic cat config --no-lock 2>"$1" | jq -r .id) && [ -n "$id" ] || { echo "The place for backups can’t be made: $(words "$1")"; return 1; }
  fi
  [ -z "$had" ] || [ "$had" = "$id" ] || { echo "There are other backups at $WHERE than this machine’s. To move them: backups.sh place"; return 1; }
  [ "$had" = "$id" ] || { echo "$id" > "$STATE/made"; sync "$STATE/made"; }
  restic unlock -q --remove-all 2>/dev/null || true
}

# A key a person can write down: 7 times 4 letters (140 bits), without those that look alike.
make_key() {
  local k; k=$(head -c 2048 /dev/urandom | LC_ALL=C tr -dc 'A-HJ-NP-Z2-9'); k=${k:0:28}
  [ ${#k} = 28 ] && sed 's/..../&-/g; s/-$//' <<<"$k"
}
a_key() { [[ $1 =~ ^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{4}$ ]]; }
# As it was made, however it was typed. Any other key stays as it is.
read_key() {
  local k t; read -r k || [ -n "$k" ] || return 1
  t=$(printf %s "$k" | tr -d ' -' | tr a-z A-Z)
  [[ ! $t =~ ^[A-HJ-NP-Z2-9]{28}$ ]] || k=$(sed 's/..../&-/g; s/-$//' <<<"$t")
  printf %s "$k"
}

# who_has: id, whose, from where, since when, whether it's the one used now: a line for each key.
who_has() { restic key list --json --no-lock | jq -r '.[] | [.id, .userName, .hostName, .created, (.current | tostring)] | @tsv'; }
# give <who> <file with the key>: opens them from now on; one that was theirs doesn't any more. take_away <who>
give() {
  local had; had=$(who_has | awk -F'\t' -v w="$1" '$2 == w && $5 == "false" {print $1}') || return 1
  restic key add --user "$1" --host pylon --new-password-file "$2" >/dev/null || return 1
  # (Tried before the old one goes, and before it's given out: one that's wrong here would be found out too late.)
  RESTIC_PASSWORD_FILE=$2 restic cat config --no-lock >/dev/null || return 1
  drop $had
}
take_away() { local had; had=$(who_has | awk -F'\t' -v w="$1" '$2 == w && $5 == "false" {print $1}') || return 1; drop $had; }
drop() { local i; for i in "$@"; do restic key remove "$i" >/dev/null || return 1; done; }

# The keys of the user's devices, and the one on paper: Pylon leaves each for root in <data>/server/keys/<whose>, one line;
# an empty one takes it away. Then the file goes. $1: a folder in memory. Who has one is in $SAID, for Pylon.
SAID=${PYLON_KEYS_SAID:-/opt/pylon/keys.json}
take_keys() {
  local d f who k; d=$(getent passwd "$USER_" | cut -d: -f6)/.config/Pylon/server/keys
  # (Each is put aside first, by a name with a dot, so one that's written meanwhile is another. Those come first.)
  for f in $(as_him 10 ls -A "$d" 2>/dev/null | grep -xE '\.?(mac|paper)-[0-9a-f]{12}' | head -n 200 | LC_ALL=C sort); do
    who=${f#.}
    [ "$f" != "$who" ] || as_him 10 mv -fT "$d/$who" "$d/.$who" || continue
    k=$(as_him 10 head -c 200 "$d/.$who" 2>/dev/null) || continue
    if [ -z "${k//[[:space:]]/}" ]; then take_away "$who" 2>"$1/errors" || { echo "$who’s key couldn’t be taken away: $(words "$1/errors")" >&2; continue; }; echo "$who’s key doesn’t open the backups any more."
    elif read_key <<<"$k" > "$1/given" && a_key "$(cat "$1/given")"; then give "$who" "$1/given" 2>"$1/errors" || { echo "$who’s key couldn’t be added: $(words "$1/errors")" >&2; continue; }; echo "$who’s key opens the backups now."
    else echo "What $who left isn’t a key." >&2; fi
    rm -f "$1/given"; as_him 10 rm -f "$d/.$who"
  done
  say_keys
}
say_keys() {
  local w since; [ -d "$(dirname "$SAID")" ] || return 0
  who_has 2>/dev/null > "$STATE/who" || return 1
  awk -F'\t' '$2 ~ /^(mac|paper)-[0-9a-f]+$/ {print $2 "\t" $4}' "$STATE/who" | while IFS=$'\t' read -r w since; do printf '%s\t%s\n' "$w" "$(date -u -d "$since" +%Y-%m-%dT%H:%M:%SZ)"; done |
    jq -Rn '[inputs | split("\t") | {(.[0]): .[1]}] | add // {}' > "$SAID.new" && chmod 644 "$SAID.new" && sync "$SAID.new" && mv "$SAID.new" "$SAID"
}

# Is there an answer from the place, and does the key open it? (restic by itself asks a storage that's silent for a quarter of an hour.)
answers() { local code=0; timeout -k 5 90 restic cat config --no-lock || code=$?; [ $code != 124 ] || echo 'There’s no answer from it.' >&2; return $code; }

# What went wrong, out of what restic or rclone printed: without times, numbers of requests and the same said again.
words() {
  sed -E 's/^<[0-9]>//; s/^[0-9]{4}\/[0-9\/]+ [0-9:]+ //; s/^(ERROR|NOTICE|CRITICAL) *: *(: *)?//; s/^Failed to [a-z]+( with [0-9]+ errors)?: (last error was: )?//; s/^error (listing|in ListJSON): //; s/^Attempt [0-9]+\/[0-9]+ failed.*//; /^Config file .* not found/d' "$1" |
    grep -v '^Is there a repository\|^s3:\|^/\|^[[:space:]]*status code: \|^[[:space:]]*$' | awk '!had[$0]++' | tail -n 3 | tr '\n' ' ' | cut -c1-300
}
