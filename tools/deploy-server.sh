#!/bin/sh
# Puts build/server/ (made by tools/build-server.sh) live as the wf-alerts service and restarts only that service.
#   tools/build-server.sh && WF_HOST=root@<droplet ip> tools/deploy-server.sh
# First time, or to change them, also give the settings for /etc/wf-alerts.env (root-only on the server):
#   WF_TOKEN_FILE=<a .env file with TELEGRAM_BOT_TOKEN=...>   the token is copied over ssh, never printed
#   WF_ACCESS_TEAM=<team>.cloudflareaccess.com  WF_ACCESS_AUD=<the Access application's audience tag>
# Each upload goes to /srv/wf-alerts/releases/<timestamp>; /srv/wf-alerts/current points at the live one.
# Installs a Node LTS runtime into /srv/wf-alerts/node if it isn't there (no system packages).
# Owns only /srv/wf-alerts, /etc/wf-alerts.env, /etc/systemd/system/wf-alerts.service and /var/lib/wf-alerts.
set -eu
cd "$(dirname "$0")/.."
HOST="${WF_HOST:?set WF_HOST=root@<droplet ip>}"
for f in wf-alerts.js live-alerts.js page-constants.js tauNodes.js; do
	[ -s "build/server/$f" ] || { echo "missing build/server/$f; run tools/build-server.sh first"; exit 1; }
done
REL=$(date -u +%Y%m%d-%H%M%S)
STAGE=$(mktemp -d); trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/server" "$STAGE/deploy"
cp build/server/* "$STAGE/server/"
cp deploy/wf-alerts.service "$STAGE/deploy/"
# The env file, if asked to (re)write it: built here, sent inside the upload, never echoed
if [ -n "${WF_TOKEN_FILE:-}" ]; then
	: "${WF_ACCESS_TEAM:?set WF_ACCESS_TEAM too}" "${WF_ACCESS_AUD:?set WF_ACCESS_AUD too}"
	TOKEN_LINE=$(grep -E '^TELEGRAM_BOT_TOKEN=.+' "$WF_TOKEN_FILE" | head -n 1)
	[ -n "$TOKEN_LINE" ] || { echo "no TELEGRAM_BOT_TOKEN= line in $WF_TOKEN_FILE"; exit 1; }
	umask 077
	printf '%s\nACCESS_TEAM_DOMAIN=%s\nACCESS_AUD=%s\n' "$TOKEN_LINE" "$WF_ACCESS_TEAM" "$WF_ACCESS_AUD" > "$STAGE/deploy/wf-alerts.env"
fi
tar -C "$STAGE" -czf "$STAGE/upload.tgz" server deploy

echo "uploading wf-alerts $REL"
scp -q -o BatchMode=yes "$STAGE/upload.tgz" "$HOST:/root/wf-alerts-upload.tgz"
ssh -o BatchMode=yes "$HOST" "REL=$REL sh -s" <<'REMOTE'
set -eu
T=$(mktemp -d); trap 'rm -rf "$T" /root/wf-alerts-upload.tgz' EXIT
tar -xzf /root/wf-alerts-upload.tgz -C "$T"
mkdir -p /srv/wf-alerts/releases
if [ -f "$T/deploy/wf-alerts.env" ]; then
	install -m 600 -o root -g root "$T/deploy/wf-alerts.env" /etc/wf-alerts.env
	echo "wrote /etc/wf-alerts.env"
fi
[ -f /etc/wf-alerts.env ] || { echo "no /etc/wf-alerts.env yet: deploy once with WF_TOKEN_FILE, WF_ACCESS_TEAM and WF_ACCESS_AUD"; exit 1; }
if [ ! -x /srv/wf-alerts/node/bin/node ]; then
	case "$(uname -m)" in x86_64) ARCH=x64 ;; aarch64) ARCH=arm64 ;; *) echo "unsupported CPU $(uname -m)"; exit 1 ;; esac
	VER=$(curl -fsS https://nodejs.org/dist/index.json | python3 -c 'import json,sys; print(next(r["version"] for r in json.load(sys.stdin) if r["lts"]))')
	echo "installing Node $VER into /srv/wf-alerts/node"
	curl -fsS "https://nodejs.org/dist/$VER/node-$VER-linux-$ARCH.tar.xz" -o "$T/node.tar.xz"
	curl -fsS "https://nodejs.org/dist/$VER/SHASUMS256.txt" | grep " node-$VER-linux-$ARCH.tar.xz\$" | sed "s#node-.*#$T/node.tar.xz#" | sha256sum -c --quiet
	mkdir -p "/srv/wf-alerts/node-$VER" && tar -xJf "$T/node.tar.xz" -C "/srv/wf-alerts/node-$VER" --strip-components=1
	ln -sfn "/srv/wf-alerts/node-$VER" /srv/wf-alerts/node
fi
R=/srv/wf-alerts/releases/$REL
mv "$T/server" "$R"
chown -R root:root "$R"; chmod -R a+rX,go-w "$R"
/srv/wf-alerts/node/bin/node --check "$R/wf-alerts.js"
ln -sfn "$R" /srv/wf-alerts/current
install -m 644 "$T/deploy/wf-alerts.service" /etc/systemd/system/wf-alerts.service
systemctl daemon-reload
systemctl enable -q wf-alerts
systemctl restart wf-alerts
sleep 8
systemctl is-active wf-alerts
journalctl -u wf-alerts --since "-20s" --no-pager -o cat | tail -5
cd /srv/wf-alerts/releases && ls -1t | tail -n +6 | while read -r old; do [ "$(readlink -f /srv/wf-alerts/current)" = "$PWD/$old" ] || rm -rf "$old"; done
echo "live: $REL"
REMOTE
