#!/bin/sh
# Push the site code to the server and rebuild there (the server also rebuilds by itself
# whenever a GitHub Release changes, see scripts/auto-update.sh and deploy/).
#   DEPLOY_HOST  ssh host (default: rn)
set -eu
cd "$(dirname "$0")/.."
HOST=${DEPLOY_HOST:-rn}
SRC=/opt/gogoga-site

rsync -a --no-owner --no-group --delete \
  --exclude /.git/ --exclude /.secrets/ --exclude /node_modules/ --exclude /dist/ --exclude /.cache/ --exclude /.astro/ \
  --exclude /public/downloads/ --exclude /public/__ref/ --exclude /public/media/ --exclude /public/api/ --exclude /src/generated/ \
  ./ "$HOST:$SRC/"
ssh "$HOST" "cd $SRC && export PATH=/opt/node/bin:\$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
  && pnpm install --frozen-lockfile --silent \
  && rm -rf node_modules/.pnpm/@astrojs+compiler-binding-linux-x64-gnu@* \
  && FORCE=1 flock -w 600 /run/gogoga-site.lock sh scripts/auto-update.sh"
