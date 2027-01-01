#!/bin/bash
# Sets up a relay server (Ubuntu 24.04): Node 22, Caddy for HTTPS, the relay as a service, the service that takes in
# the daily usage reports, security updates. Safe to run again. Copy server.js to /tmp/pylon-relay-server.js first (and
# relay/phone, packed, to /tmp/pylon-relay-phone.tgz: tar -czf … -C relay/phone .; and for the reports relay/usage.js to
# /tmp/pylon-usage.js and src/usage-words.js to /tmp/pylon-usage-words.js), then:
#   sudo bash setup.sh "<host name>[, <another>]"     (the names Caddy gets certificates for)
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
HOST="${1:?Give the host name}"
[ -f /tmp/pylon-relay-server.js ] || { echo "Copy relay/server.js to /tmp/pylon-relay-server.js first."; exit 1; }
if [ -f /tmp/pylon-usage.js ] && [ ! -f /tmp/pylon-usage-words.js ]; then echo "Copy src/usage-words.js to /tmp/pylon-usage-words.js too: relay/usage.js needs it."; exit 1; fi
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
# Caddy keeps no log of who comes. What it says of a request that failed has the sender's address in the words themselves,
# so those lines are left out (the services say their own faults), and any other goes without address and headers.
cat > /etc/caddy/Caddyfile.new <<CADDY
{
	log default {
		exclude http.log.error http.handlers
		format filter {
			wrap json
			fields {
				request>remote_ip delete
				request>remote_port delete
				request>client_ip delete
				request>headers delete
			}
		}
	}
}
import /etc/caddy/sites/*
$HOST {
	@usage path /usage
	handle @usage {
		reverse_proxy 127.0.0.1:8788
	}
	handle {
		reverse_proxy 127.0.0.1:8787 {
			flush_interval -1
		}
	}
}
CADDY
# Only one that's right takes the place of the one in use. Tried as Caddy's own user: it makes the log files the sites
# name, and root's would be closed to Caddy.
valid() { runuser -u caddy -- env HOME=/var/lib/caddy caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile.new 2>&1; }
why=$(valid) || { echo "$why" | tail -3; echo "Caddy goes on as it was."; exit 1; }
[ ! -f /etc/caddy/Caddyfile ] || cp -p /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before
mv /etc/caddy/Caddyfile.new /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now pylon-relay
systemctl restart pylon-relay
# Devices that connect directly ask the relay how they look from outside, on UDP 3478 and 3479 (open them in the host's own firewall too).
if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then ufw allow 3478:3479/udp >/dev/null; fi
# One that runs is never stopped for this: when it doesn't take the new one, it goes on with the old.
if systemctl is-active -q caddy; then systemctl reload caddy && ok=1 || ok=; else systemctl start caddy && ok=1 || ok=; fi
if [ -z "$ok" ]; then
  journalctl -u caddy --no-pager -o cat -n 3 | cut -c1-400
  [ ! -f /etc/caddy/Caddyfile.before ] || mv /etc/caddy/Caddyfile.before /etc/caddy/Caddyfile
  systemctl is-active -q caddy || systemctl start caddy || true
  echo "Caddy didn't take the new Caddyfile: the one before is back, and Caddy is $(systemctl is-active caddy || true)."; exit 1
fi
sleep 2
for s in pylon-relay caddy; do systemctl is-active -q $s || { echo "$s isn't running."; exit 1; }; done
curl -fsS http://127.0.0.1:8787/health
echo
# The daily usage reports (usage.js): a service and a user of its own, after the relay is up, so nothing here stops it.
# Its sums (/var/lib/pylon-usage/*.json) may be read by whoever is signed in on this server; its database only by itself.
if [ -f /tmp/pylon-usage.js ] && [ -f /tmp/pylon-usage-words.js ]; then
  node -e "require('node:sqlite')" 2>/dev/null || apt-get install -y -qq --only-upgrade nodejs
  id pylon-usage >/dev/null 2>&1 || useradd --system --home /var/lib/pylon-usage --shell /usr/sbin/nologin pylon-usage
  install -d -m 755 /opt/pylon/usage /opt/pylon/usage/relay /opt/pylon/usage/src
  install -m 644 /tmp/pylon-usage.js /opt/pylon/usage/relay/usage.js
  install -m 644 /tmp/pylon-usage-words.js /opt/pylon/usage/src/usage-words.js
  cat > /etc/systemd/system/pylon-usage.service <<UNIT
[Unit]
Description=Pylon daily usage reports
After=network.target
StartLimitIntervalSec=0
[Service]
User=pylon-usage
Environment=USAGE_PORT=8788 USAGE_DIR=/var/lib/pylon-usage
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning /opt/pylon/usage/relay/usage.js
Restart=always
RestartSec=10
StateDirectory=pylon-usage
StateDirectoryMode=0711
UMask=0077
MemoryMax=200M
CPUQuota=50%
Nice=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable --now pylon-usage
  systemctl restart pylon-usage
  up=; for i in $(seq 60); do curl -fs http://127.0.0.1:8788/usage && { up=1; break; }; sleep 0.5; done
  echo; [ -n "$up" ] || { echo "The usage reports' service doesn't answer: journalctl -u pylon-usage. The relay is up."; exit 1; }
fi
echo SETUP-DONE
