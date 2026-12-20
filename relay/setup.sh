#!/bin/bash
# Sets up a relay server (Ubuntu 24.04): Node 22, Caddy for HTTPS, the relay as a service, security
# updates. Safe to run again. Copy server.js to /tmp/pylon-relay-server.js first (and relay/phone, packed, to
# /tmp/pylon-relay-phone.tgz: tar -czf … -C relay/phone .), then:
#   sudo bash setup.sh "<host name>[, <another>]"     (the names Caddy gets certificates for)
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
HOST="${1:?Give the host name}"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg debian-keyring debian-archive-keyring apt-transport-https unattended-upgrades
if ! command -v node >/dev/null || ! node -v | grep -q '^v22'; then curl -fsSL https://deb.nodesource.com/setup_22.x | bash -; apt-get install -y -qq nodejs; fi
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq; apt-get install -y -qq caddy
fi
echo "unattended-upgrades unattended-upgrades/enable_auto_updates boolean true" | debconf-set-selections
dpkg-reconfigure -f noninteractive unattended-upgrades
id pylon >/dev/null 2>&1 || useradd --system --home /var/lib/pylon --shell /usr/sbin/nologin pylon
install -d -o pylon -g pylon -m 750 /var/lib/pylon /var/lib/pylon/relay
install -d -m 755 /opt/pylon/relay
install -m 644 /tmp/pylon-relay-server.js /opt/pylon/relay/server.js
# Pylon on the phone (relay/phone, packed): the files replace the ones there.
if [ -f /tmp/pylon-relay-phone.tgz ]; then
  rm -rf /opt/pylon/relay/phone.new; install -d -m 755 /opt/pylon/relay/phone.new
  tar -xzf /tmp/pylon-relay-phone.tgz -C /opt/pylon/relay/phone.new --no-same-owner
  chown -R root:root /opt/pylon/relay/phone.new; chmod -R a+rX /opt/pylon/relay/phone.new
  rm -rf /opt/pylon/relay/phone; mv /opt/pylon/relay/phone.new /opt/pylon/relay/phone
fi
cat > /etc/systemd/system/pylon-relay.service <<UNIT
[Unit]
Description=Pylon share relay
After=network.target
[Service]
User=pylon
Environment=PORT=8787 RELAY_DIR=/var/lib/pylon/relay
ExecStart=/usr/bin/node /opt/pylon/relay/server.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/pylon/relay
ProtectHome=true
PrivateTmp=true
[Install]
WantedBy=multi-user.target
UNIT
# Other sites on this server (the website, app discovery) go in /etc/caddy/sites/, one file each.
install -d -m 755 /etc/caddy/sites
cat > /etc/caddy/Caddyfile <<CADDY
import /etc/caddy/sites/*
$HOST {
	reverse_proxy 127.0.0.1:8787 {
		flush_interval -1
	}
}
CADDY
systemctl daemon-reload
systemctl enable --now pylon-relay
systemctl restart pylon-relay
systemctl reload caddy || systemctl restart caddy
sleep 2
systemctl is-active pylon-relay caddy
curl -s http://127.0.0.1:8787/health
echo; echo SETUP-DONE
