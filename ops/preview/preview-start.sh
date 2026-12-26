#!/bin/sh
# Fail closed before the host starts. Run only on a single local preview replica.
set -eu
node /opt/wiki/policy.mjs
node /kaneo/node_modules/kaneo-plugin-wiki/dist/migrate.mjs
exec /usr/local/bin/kaneo-entrypoint.sh
