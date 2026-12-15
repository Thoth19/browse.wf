#!/bin/sh
# Puts build/static/ (made by tools/build-static.sh) live and switches to it.
#   tools/build-static.sh && WF_HOST=root@<droplet ip> tools/deploy-static.sh
#   WF_DOMAIN=other.example.com ...   (default wf.thoth19.com)
# The server address is deliberately not in this public repo: Cloudflare hides it, and the site relies on that.
#
# Refuses to deploy unless https://$WF_DOMAIN is already behind Cloudflare Access (set WF_ALLOW_PUBLIC=1 to
# override), so the page is never briefly public.
# Each upload goes to /srv/wf/releases/<timestamp>; /srv/wf/current points at the live one, so going back is:
#   ln -sfn /srv/wf/releases/<older> /srv/wf/current
# Installs deploy/wf.caddy as /etc/caddy/sites.d/wf.caddy, validates the WHOLE Caddy config first (a bad file is
# put back and nothing changes, so the other sites on the server can't be taken down), then reloads Caddy (a
# reload, not a restart). Owns only /etc/caddy/sites.d/wf.caddy and /srv/wf; never touches anything else.
# Needs the SSH agent (e.g. SSH_AUTH_SOCK=/c/Users/Kyle/.ssh/agent.sock) and a proxied Cloudflare DNS record.
set -eu
cd "$(dirname "$0")/.."
HOST="${WF_HOST:?set WF_HOST=root@<droplet ip>}"
DOMAIN="${WF_DOMAIN:-wf.thoth19.com}"
[ -s build/static/index.html ] || { echo "missing build/static/index.html; run tools/build-static.sh first"; exit 1; }

if [ "${WF_ALLOW_PUBLIC:-}" != 1 ]; then
	LOCATION=$(curl -s -o /dev/null -w '%{redirect_url}' "https://$DOMAIN/" || true)
	case "$LOCATION" in
		*cloudflareaccess.com*) echo "https://$DOMAIN is behind Cloudflare Access" ;;
		*) echo "refusing: https://$DOMAIN doesn't redirect to Cloudflare Access (got '${LOCATION:-no redirect}')."
		   echo "Set up the Access application first, or WF_ALLOW_PUBLIC=1 to deploy a public site."; exit 1 ;;
	esac
fi

REL=$(date -u +%Y%m%d-%H%M%S)
STAGE=$(mktemp -d); trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/site" "$STAGE/deploy"
cp -r build/static/. "$STAGE/site/"
sed "s/__DOMAIN__/$DOMAIN/" deploy/wf.caddy > "$STAGE/deploy/wf.caddy"
tar -C "$STAGE" -czf "$STAGE/upload.tgz" site deploy

echo "uploading $REL to $DOMAIN"
scp -q -o BatchMode=yes "$STAGE/upload.tgz" "$HOST:/root/wf-upload.tgz"
ssh -o BatchMode=yes "$HOST" "REL=$REL sh -s" <<'REMOTE'
set -eu
T=$(mktemp -d); trap 'rm -rf "$T" /root/wf-upload.tgz' EXIT
tar -xzf /root/wf-upload.tgz -C "$T"
IPS=$(sed -n 's/^[[:space:]]*trusted_proxies static //p' /etc/caddy/cloudflare-ips.caddy | head -n 1)
[ -n "$IPS" ] || { echo "no Cloudflare IP list in /etc/caddy/cloudflare-ips.caddy; nothing changed"; exit 1; }
sed -i "s#__CLOUDFLARE_IPS__#$IPS#" "$T/deploy/wf.caddy"
R=/srv/wf/releases/$REL
mkdir -p /srv/wf/releases; mv "$T/site" "$R"
chown -R root:root "$R"; chmod -R a+rX,go-w "$R"
S=/etc/caddy/sites.d/wf.caddy
[ -f "$S" ] && cp "$S" "$T/old.caddy"
install -m 644 "$T/deploy/wf.caddy" "$S"
# Check the combined config (with the MMO's env, as the service sees it) before reloading.
if ! ( set -a; . /etc/caddy/mmo.env; set +a; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >"$T/validate.log" 2>&1 ); then
	tail -5 "$T/validate.log"
	if [ -f "$T/old.caddy" ]; then install -m 644 "$T/old.caddy" "$S"; else rm -f "$S"; fi
	rm -rf "$R"
	echo "Caddy config invalid; put the old one back, nothing changed"; exit 1
fi
ln -sfn "$R" /srv/wf/current
systemctl reload caddy
systemctl is-active caddy
# keep the newest 5 releases and the live one
cd /srv/wf/releases && ls -1t | tail -n +6 | while read -r old; do [ "$(readlink -f /srv/wf/current)" = "$PWD/$old" ] || rm -rf "$old"; done
echo "live: $REL"
REMOTE
