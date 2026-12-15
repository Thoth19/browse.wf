#!/bin/sh
# Builds the phone-alert server (server/wf-alerts.js) into build/server/ with what it runs:
#   live-alerts.js     the page's own rule engine (typestripped/live-alerts.js; run `npx tsc -p .` first)
#   tauNodes.js        supplemental node data
#   page-constants.js  constants the engine reads from the page (sortie modifiers, fissure tiers, Circuit choices,
#                      standing caps), cut out of typestripped/live.js
# Usage: tools/build-server.sh
set -eu
cd "$(dirname "$0")/.."
OUT=build/server
rm -rf "$OUT"
mkdir -p "$OUT"
cp server/wf-alerts.js typestripped/live-alerts.js supplemental-data/tauNodes.js "$OUT/"
node - typestripped/live.js "$OUT/page-constants.js" <<'JS'
const fs = require("fs");
const [src, out] = process.argv.slice(2);
const js = fs.readFileSync(src, "utf8");
// "const NAME = <value>;" at the top level, where the value may span lines: cut to the matching close bracket.
function grab(name)
{
	const decl = "\nconst " + name + " = ";
	const start = js.indexOf(decl);
	if (start < 0 || js.indexOf(decl, start + 1) >= 0) throw new Error("expected exactly one top-level `const " + name + "` in " + src);
	let i = start + decl.length, depth = 0, quote = null;
	for (; i < js.length; ++i)
	{
		const c = js[i];
		if (quote) { if (c == "\\") ++i; else if (c == quote) quote = null; continue; }
		if (c == '"' || c == "'" || c == "`") quote = c;
		else if ("[{(".includes(c)) ++depth;
		else if ("]})".includes(c)) --depth;
		else if (c == ";" && depth == 0) break;
	}
	return js.slice(start + 1, i + 1);
}
const names = ["sortieModifiers", "fissureTiers", "frameChoices", "weaponChoices", "CIRCUIT_EPOCH", "standingCaps"];
const code = "// Cut out of typestripped/live.js by tools/build-server.sh\n" + names.map(grab).join("\n") + "\n";
new Function(code + "\nreturn [" + names.join(",") + "];")(); // must run on its own
fs.writeFileSync(out, code);
JS
echo "built $OUT: $(ls "$OUT" | tr '\n' ' ')"
