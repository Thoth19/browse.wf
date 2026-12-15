#!/bin/sh
# Builds a static copy of the live page for hosting (this fork only), into build/static/:
#   index.html            live.php rendered by PHP; navbar links to other tools point at https://browse.wf
#   common.js, typestripped/live*.js, supplemental-data/*.js   what the page loads from its own site
# Everything else (game data, world state, icons) is fetched from browse.wf, oracle.browse.wf and Warframe at runtime.
# Build from a clean checkout of all-features: it refuses a page that loads local-only scripts (local-oracle/).
# Usage: tools/build-static.sh   (needs php on PATH; run `npx tsc -p .` first if the .ts changed)
set -eu
cd "$(dirname "$0")/.."
OUT=build/static
rm -rf "$OUT"
mkdir -p "$OUT"

# PHP outside a web server has no request: give the navbar one, as if serving /live from a non-PHP static host.
php -d display_errors=stderr -r '$_SERVER["REQUEST_URI"] = "/live"; $_SERVER["SERVER_SOFTWARE"] = "static"; require "live.php";' > "$OUT/index.html"

if grep -q "local-oracle" "$OUT/index.html"; then
	echo "refusing: the page loads local-only scripts (local-oracle/); build from all-features, not local"; exit 1
fi
if grep -qi "<b>\(warning\|notice\|fatal error\)</b>\|PHP \(Warning\|Notice\)" "$OUT/index.html"; then
	echo "refusing: PHP printed a warning into the page"; exit 1
fi

# Only this page is hosted: the live page is the site root, other tools go to browse.wf.
sed -i \
	-e 's#href="/live"#href="./"#g' \
	-e 's#class="navbar-brand" href="/"#class="navbar-brand" href="./"#' \
	-e 's#href="/\([a-z-]\+\)"#href="https://browse.wf/\1"#g' \
	"$OUT/index.html"

# Local files the page loads: from its <script> tags, plus the ones live.ts loads itself.
FILES=$(grep -o 'src="[^":]*"' "$OUT/index.html" | sed 's/^src="//; s/"$//; s/?.*//')
FILES="$FILES supplemental-data/tauNodes.js supplemental-data/arbyTiers.js"
for f in $FILES; do
	[ -s "$f" ] || { echo "missing $f"; exit 1; }
	mkdir -p "$OUT/$(dirname "$f")"
	cp "$f" "$OUT/$f"
done
echo "built $OUT: $(find "$OUT" -type f | wc -l) files, $(du -sh "$OUT" | cut -f1)"
