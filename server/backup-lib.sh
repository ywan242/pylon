# What backup.sh, restore.sh and backups.sh share (sourced by them): where the backups are, and what opens them.
# $CONF is written by "backups.sh place": PYLON_BACKUPS, a folder or s3:https://<host>/<bucket>/<folder>; PYLON_BACKUP_REGION,
# where a seller wants one; PYLON_BACKUP_CLEAR=no, where the storage lets this machine clear nothing.
# On a rented machine ($CLOUD is there) "pylon-root storage" says all of it instead, with a key that ends soon.
export HOME=/root PATH=/usr/sbin:/usr/bin:/sbin:/bin
CONF=${PYLON_BACKUP_CONF:-/etc/pylon-backup.conf} KEYS=${PYLON_KEYS:-/etc/credstore.encrypted} STATE=${PYLON_BACKUP_STATE:-/var/lib/pylon-backup}
CLOUD=${PYLON_CLOUD:-/etc/pylon-cloud.json} ROOT=${PYLON_ROOT:-/usr/local/sbin/pylon-root} WAITS=${PYLON_WAITS:-/var/lib/pylon-daemon/waits}
USER_=${PYLON_USER:-pylon} APP=${PYLON_APP:-/opt/pylon/current}
[ ! -f "$CONF" ] || . "$CONF"
WHERE=${PYLON_BACKUPS:-/var/backups/pylon}
HOLD=/none # (each script says: a folder in its own, in /run)
a_place() { [[ $1 =~ ^(/|s3:)[A-Za-z0-9._:/-]+$ && ! $1/ =~ /\.\.?/ ]]; }

# storage <file>: finds the place, and puts the storage's key where restic and rclone find it: in $HOLD, a folder in memory that's
# only root's. They read it again before it ends, by themselves: so it says "run this to have the key", as that's the one
# way in which a file can say when that is. The file: a name on the first line, a secret on the second. Not read where Cloud gives one.
storage() {
  unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_DEFAULT_REGION AWS_SHARED_CREDENTIALS_FILE
  let_go; mkdir -p "$HOLD"
  if [ -e "$CLOUD" ]; then
    # (Cloud out of reach for a moment shouldn't cost a night's backup.)
    local i; for i in 1 2 3; do cloud_key && break; [ $i != 3 ] || return 1; sleep 10; done
    PYLON_BACKUP_CLEAR=''
    keep $$ 7>&- </dev/null >/dev/null 2>&1 & keeper=$!
  elif [ -s "$1" ]; then jq -Rne '[inputs | gsub("^\\s+|\\s+$"; "")] | select(.[0] != "" and (.[1] // "") != "") | {Version: 1, AccessKeyId: .[0], SecretAccessKey: .[1], SessionToken: "", Expiration: "2100-01-01T00:00:00Z"}' < "$1" > "$HOLD/key" || return 1
  else [[ $WHERE != s3:* ]] || return 1; fi
  if [[ $WHERE == s3:* ]]; then
    printf '[default]\ncredential_process = /usr/bin/cat %s/key\n' "$HOLD" > "$HOLD/credentials"; export AWS_SHARED_CREDENTIALS_FILE=$HOLD/credentials
  fi
  [ -z "${PYLON_BACKUP_REGION:-}" ] || export AWS_DEFAULT_REGION=$PYLON_BACKUP_REGION
  export RESTIC_REPOSITORY=$WHERE
}
# A key from Cloud, in place of the one before. It's for the same place, or it's of no use to what's at work: $1, when there's one.
# (Never in a command's words, which are anyone's to read.)
cloud_key() {
  local said where region ends
  said=$(timeout -k 5 60 "$ROOT" storage 2>/dev/null) || return 1
  { read -r where; read -r region; read -r ends; } < <(printf %s "$said" | jq -r '.place, .region, .until | . // "" | tostring | gsub("[\n\r]"; "")') || return 1
  [[ $where == s3:* ]] && a_place "$where" && [[ -z "${1:-}" || $where == "$1" ]] && ends=$(date -d "$ends" +%s 2>/dev/null) && [ "$ends" -gt "$(date +%s)" ] || return 1
  printf %s "$said" | jq -e --arg ends "$(date -u -d "@$ends" +%Y-%m-%dT%H:%M:%SZ)" 'select(.key and .secret) | {Version: 1, AccessKeyId: .key, SecretAccessKey: .secret, SessionToken: (.session // ""), Expiration: $ends}' > "$HOLD/key.new" &&
    mv "$HOLD/key.new" "$HOLD/key" || return 1
  WHERE=$where PYLON_BACKUP_REGION=$region lasts=$ends
}
# keep <pid>: beside that script for as long as it's there: a new key when half the time of the last is over, so that restic, which
# reads it again after four fifths, and rclone, at its end, find one. None to be had until it ended: they're stopped, as each
# would go on asking for a quarter of an hour, for every file again.
keep() {
  local now next p; now=$(date +%s) next=$((now + (lasts - now) / 2))
  while sleep 1; do
    kill -0 "$1" 2>/dev/null || { rm -rf "$HOLD"; return; }
    if lost; then for p in $(below "$1"); do case $(ps -o comm= -p "$p") in restic | rclone) kill -KILL "$p" ;; esac; done; continue; fi
    now=$(date +%s); [ "$now" -ge "$next" ] || continue
    if cloud_key "$WHERE"; then next=$((now + (lasts - now) / 2))
    elif [ "$(date +%s)" -ge "$lasts" ]; then : > "$HOLD/lost"
    else next=$((now + (lasts - now > 40 ? 10 : 1))); fi
  done
}
below() { local p; for p in $(pgrep -P "$1"); do below "$p"; echo "$p"; done; }
lost() { [ -e "$HOLD/lost" ]; }
LOST='The storage’s key ran out, and there was no new one to be had.'
let_go() { [ -z "${keeper:-}" ] || kill "$keeper" 2>/dev/null || true; keeper=''; }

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
  [ -z "$had" ] || [ "$had" = "$id" ] || { echo "There are other backups at $WHERE than this machine’s. To move them: backups.sh place$([ ! -e "$CLOUD" ] || echo ' cloud')"; return 1; }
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
