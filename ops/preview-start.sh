#!/bin/sh
# Fail closed before the host starts. Run only on a single local preview replica.
set -eu
report=$(kaneo plugin check --project /kaneo --config "${KANEO_CONFIG:?}")
printf '%s' "$report" | node -e '
  const check = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const pkg = require("/kaneo/node_modules/@local/kaneo-wiki/package.json");
  if (check.failed || !check.plugins.some(p => p.status === "ok" && p.id === "wiki" &&
      p.packageName === pkg.name && p.version === pkg.version)) throw Error("Wiki check failed");
  console.log("Wiki", pkg.version, "passed plugin check");
'
node /kaneo/node_modules/@local/kaneo-wiki/dist/migrate.mjs
exec /usr/local/bin/kaneo-entrypoint.sh
