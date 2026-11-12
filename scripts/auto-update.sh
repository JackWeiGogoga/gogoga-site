#!/bin/sh
# Runs on the server (systemd timer gogoga-site.timer). Rebuilds only when a release changed.
#   FORCE=1  rebuild even if no release changed (used after deploying new site code)
set -eu
cd "$(dirname "$0")/.."
export PATH=/opt/node/bin:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# The server CPU (Sandy Bridge, x86-64-v2) crashes the native Astro compiler on load (SIGILL), so
# deploy.sh removes that package and the WebAssembly builds are used instead.
export NAPI_RS_FORCE_WASI=1
WEB=${WEB_ROOT:-/var/www/obsidian}
STATE=.cache/release-state
mkdir -p .cache

NEW=$(node scripts/release-state.mjs)
if [ "${FORCE:-}" != 1 ] && [ -f "$STATE" ] && [ "$NEW" = "$(cat "$STATE")" ]; then
  exit 0
fi
[ -f "$STATE" ] && echo "releases changed:" && echo "$NEW" | diff "$STATE" - | grep '^[<>]' || true

node scripts/sync.mjs
pnpm exec astro build >/dev/null

# Packages are immutable: add new ones, never overwrite or delete (old versions stay downloadable).
rsync -a --ignore-existing dist/downloads/ "$WEB/downloads/"
rsync -a --delete --exclude /downloads/ dist/ "$WEB/"

# The files on disk must match what latest.json promises.
node -e '
const d = require("./dist/api/latest.json");
console.log([d.bundle, ...d.items.map((i) => i.zip)].map((z) => `${z.sha256}  .${z.url}`).join("\n"));
' | (cd "$WEB" && sha256sum --quiet -c -)

echo "$NEW" > "$STATE"
echo "published $(echo "$NEW" | tr '\n' ' ')"
