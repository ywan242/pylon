#!/bin/bash
# Makes a plain Ubuntu 24.04 ready for the Pylon this file came with. Root runs it (server/pylon-root), as often as it
# likes: it only puts in what's missing. "packages": only what it needs of Ubuntu and
# Node.js; "node": only that; "services": only the services.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
HERE=$(cd "$(dirname "$0")" && pwd)
LOG=/var/log/pylon-setup.log
NODE=24
fail() { echo "$*" >&2; exit 1; }
# As src/bubble.js tries it, as the user agents run as.
sandboxed() { runuser -u pylon -- /usr/bin/bwrap --ro-bind / / --dev /dev --proc /proc --unshare-pid --unshare-net -- /bin/true; }

packages() {
  local p miss=()
  for p in $(grep -v '^#' "$HERE/packages"); do dpkg-query -W -f='${Status}\n' "$p" 2>/dev/null | grep -q '^install ok installed$' || miss+=("$p"); done
  if [ ${#miss[@]} -gt 0 ]; then
    { apt-get -qq -o DPkg::Lock::Timeout=600 update && apt-get -qq -o DPkg::Lock::Timeout=600 install -y --no-install-recommends "${miss[@]}"; } >>$LOG 2>&1 || fail "Ubuntu’s packages couldn’t be installed: $LOG"
  fi
  node
}

# Node.js for what agents build. Ubuntu's is too old for the coding agents.
node() {
  if ! /opt/node/bin/node --version 2>/dev/null | grep -q "^v$NODE\."; then
    local a t f; a=$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/'); t=$(mktemp -d)
    curl -fsSL --retry 3 "https://nodejs.org/dist/latest-v$NODE.x/SHASUMS256.txt" -o "$t/sums"
    f=$(grep -oE "node-v$NODE[0-9.]+-linux-$a\.tar\.xz" "$t/sums" | head -1)
    curl -fsSL --retry 3 "https://nodejs.org/dist/latest-v$NODE.x/$f" -o "$t/$f"
    (cd "$t" && grep "  $f\$" sums | sha256sum -c --quiet -) || fail 'Node.js: the download isn’t the one its maker has.'
    rm -rf /opt/node.new; mkdir /opt/node.new; tar -xJf "$t/$f" -C /opt/node.new --strip-components=1 --no-same-owner
    rm -rf /opt/node; mv /opt/node.new /opt/node; rm -rf "$t"
    ln -sf /opt/node/bin/{node,npm,npx} /usr/local/bin/
  fi
}

system() {
  # Pylon's user: no password, no sudo.
  id pylon >/dev/null 2>&1 || useradd -m -s /bin/bash pylon
  chmod 700 /home/pylon
  # Ubuntu lets no program make a sandbox unless a profile says it may. Only where none does yet: with two
  # for one program it goes by neither, and no agent could start.
  if ! sandboxed 2>/dev/null; then
    printf '%s\n' 'abi <abi/4.0>,' 'include <tunables/global>' 'profile pylon-bwrap /usr/bin/bwrap flags=(unconfined) {' '  userns,' '}' > /etc/apparmor.d/pylon-bwrap
    apparmor_parser -r /etc/apparmor.d/pylon-bwrap
    sandboxed 2>/dev/null || fail "The sandbox agents run in doesn’t start here. Profiles for it: $(grep -slE '^profile .*/usr/bin/bwrap' /etc/apparmor.d/* | tr '\n' ' ')(there can be only one). It says: $(sandboxed 2>&1 | head -1)"
  fi
  # Room for a moment when several agents need much at once.
  if [ -z "$(swapon --noheadings --show)" ] && [ ! -f /swapfile ]; then
    fallocate -l 4G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  # Pylon only calls out. What an agent starts here isn't on the internet either.
  if ! ufw status | grep -q '^Status: active'; then { ufw default deny incoming; ufw allow OpenSSH; ufw --force enable; } >>$LOG 2>&1; fi
  # Ubuntu's security fixes, by themselves. Started again for them only when Pylon is idle (pylon-root tend).
  printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
  printf 'Unattended-Upgrade::Automatic-Reboot "false";\n' > /etc/apt/apt.conf.d/52pylon
  # needrestart would restart Pylon in the middle of a fix, whatever its agents do.
  mkdir -p /etc/needrestart/conf.d
  printf '$nrconf{override_rc}{qr(^pylon)} = 0;\n' > /etc/needrestart/conf.d/pylon.conf
  # The vault's key (docs/SERVER-KEY.md). Never a new one where something is sealed with the old.
  if [ ! -s /etc/credstore.encrypted/vault-key ]; then
    [ ! -e /home/pylon/.config/Pylon/vault.bin ] || fail 'There’s a vault here, but not its key (/etc/credstore.encrypted/vault-key). Put that back first: a new key can’t open it.'
    mkdir -p /etc/credstore.encrypted; chmod 700 /etc/credstore.encrypted
    head -c 32 /dev/urandom | systemd-creds encrypt --name=vault-key - /etc/credstore.encrypted/vault-key 2>>$LOG
    sync /etc/credstore.encrypted/vault-key # (on the disk before anything is sealed with it)
  fi
  # The key of its backups (docs/SERVER-BACKUP.md). The same: never a new one where there are some already.
  if [ ! -s /etc/credstore.encrypted/backup-key ]; then
    [ ! -e /var/lib/pylon-backup/made ] || fail 'There are backups, but not their key (/etc/credstore.encrypted/backup-key). Put that back first: a new key can’t open them.'
    openssl rand -hex 32 | systemd-creds encrypt --name=backup-key - /etc/credstore.encrypted/backup-key 2>>$LOG
    sync /etc/credstore.encrypted/backup-key
  fi
}

# Watched folders: on a small machine Ubuntu allows too few for a Pylon and what its agents run (src/watch-linux.js), and
# everywhere too few programs that watch: 128, and an agent takes four or five. Never fewer than there are. (With the services, so that it comes to a server with an update too.)
watches() {
  local f=/etc/sysctl.d/60-pylon.conf at=/proc/sys/fs/inotify most=524288 programs=512 w i
  w=$(cat $at/max_user_watches) i=$(cat $at/max_user_instances)
  [ "$w" -lt $most ] || [ "$i" -lt $programs ] || return 0
  [ "$w" -lt $most ] || most=$w
  [ "$i" -lt $programs ] || programs=$i
  printf '# Pylon and its agents watch many folders (server/setup.sh).\nfs.inotify.max_user_watches = %s\nfs.inotify.max_user_instances = %s\n' $most $programs > $f.new && sync $f.new && mv $f.new $f
  sysctl -q -p $f || echo 'The number of watched folders couldn’t be raised.' >&2
}

services() {
  watches
  # Each put in its place whole, and on the disk first: a power cut now would leave empty ones, and no Pylon.
  local f to
  for f in "$HERE/pylon-root" "$HERE"/*.service "$HERE"/*.timer "$HERE"/*.path; do
    to=/etc/systemd/system/$(basename "$f"); [ "$f" != "$HERE/pylon-root" ] || to=/usr/local/sbin/pylon-root
    cmp -s "$f" "$to" && continue
    install -m "$(stat -c %a "$f")" "$f" "$to.new"; sync "$to.new"; mv "$to.new" "$to"
  done
  systemctl daemon-reload
  systemctl -q enable pylon.service pylon-tend.timer pylon-look.path pylon-keys.path pylon-backup.timer
  sync
  systemctl start pylon-tend.timer pylon-look.path pylon-keys.path pylon-backup.timer
}

case ${1:-all} in
  packages) packages ;;
  node) node ;;
  services) services ;;
  all) . /etc/os-release; [ "${VERSION_ID:-}" = 24.04 ] || fail "Pylon’s server needs Ubuntu 24.04, not ${PRETTY_NAME:-this}."
    packages; system; services ;;
  *) fail 'setup.sh [packages | node | services]' ;;
esac
