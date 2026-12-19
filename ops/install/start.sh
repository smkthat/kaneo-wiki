#!/bin/sh
set -eu
export WIKI_ORIGINAL_CONFIG="$KANEO_CONFIG"
if timeout -k 2 55 node /opt/wiki/startup.mjs; then
  export KANEO_CONFIG=/opt/wiki/kaneo.config.mjs
  echo "Wiki preparation passed. Check workspace activation after Kaneo starts."
else
  echo "Starting Kaneo without Wiki. Check preparation or timeout and restart when ready." >&2
  unset WIKI_ORIGINAL_CONFIG WIKI_DATABASE_URL WIKI_S3_BUCKET WIKI_S3_REGION WIKI_S3_ENDPOINT
  unset WIKI_S3_PREFIX WIKI_S3_PUBLIC_ENDPOINT WIKI_S3_ACCESS_KEY_ID WIKI_S3_SECRET_ACCESS_KEY
fi
exec /usr/local/bin/kaneo-entrypoint.sh
