#!/usr/bin/env bash
# Builds the pm-AMM SDK (with the bet vault API, not yet on npm) into vendor/pm-amm-sdk.
set -euo pipefail
COMMIT=d5b407b6dbb83272e7dcd5b767270d5fd64786f1
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
git clone --quiet https://github.com/sparkfun-labs/pm-amm "$TMP/pm-amm"
cd "$TMP/pm-amm" && git checkout --quiet "$COMMIT"
cd packages/sdk && npm install --no-audit --no-fund && npx tsup
OUT="$ROOT/vendor/pm-amm-sdk"
rm -rf "$OUT" && mkdir -p "$OUT/src/idl"
cp -r dist README.md llms.txt "$OUT/"
cp src/idl/pm_amm.json "$OUT/src/idl/"
cp "$TMP/pm-amm/LICENSE" "$OUT/LICENSE"
node -e "const p=require('./package.json');delete p.scripts;delete p.devDependencies;require('fs').writeFileSync('$OUT/package.json',JSON.stringify(p,null,2))"
echo "pm-AMM SDK vendored at $OUT"
