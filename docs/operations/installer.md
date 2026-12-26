---
title: "Install a verified Wiki package with Docker Compose"
description: "Prepare a new local Kaneo or add Wiki to a compatible Compose service."
status: ACTIVE
version: "1.0.8"
date: "2026-12-26"
reason: "Explain why conflicting server version overrides block installation and startup."
tags: [technical, wiki, plugins]
---

# Install a verified Wiki package with Docker Compose

Use the [installer](../../ops/install/wiki.mjs) for a first installation on a
disposable copy. It builds a local image, leaving the running service alone.
Recreating a service interrupts access. Test a restore before changing an
existing installation. For the one-command demo, see [local preview](installation.md).

## Requirements

- Use Bash, Node.js 24.22.3, tar, a local Docker Engine and Compose 2.24+.
  Start in this checkout. Only building the package requires pnpm.
- [Build the trusted host](../development/host-check.md#build-the-host) as
  `kaneo-wiki-host:b93f839e`. The installer checks the full revision label,
  internal version `2.53.0` and Plugin API v1. It never upgrades Kaneo.
  Stable `v2.53.0` lacks Plugin Host. For [published Wiki 0.4.0 or 0.4.1](compatibility.md#check-compatibility-first),
  use the matching `wiki-vX.Y.Z` checkout and `ed9a40fb` instead.
- Use a trusted self-contained package with the guarded `--install` migrator.
  Check its SHA-256 against a trusted record. Plugins run with host privileges.
  The CLI checks the complete SQL inventory and checksums against the
  [installation manifest](../../plugins/wiki/scripts/install-manifest.mjs).
  The build records the installation flag and migrator SHA-256 in
  `dist/install.json`. Both archive and registry installs require a matching
  record. If it is absent or stale, rebuild the package from the matching
  checkout and verify its new digest before planning the installation.
- Choose a private output path that does not exist under an existing directory.
  Protect the entire result, including generated passwords in `compose.yaml`.
  Never publish rendered Compose output or raw logs.

## Select the package

After [building a local package](../development/setup.md#build), use these
Bash variables for either procedure. For an independently verified archive,
set the two values to its path and trusted lowercase SHA-256 instead.

```bash
read -r digest file < output/wiki-release/SHA256SUMS
source_args=(--archive "output/wiki-release/$file" --sha256 "$digest")
```

Use the local archive for the [development candidate](compatibility.md#development-candidate).
The public npm package at 0.4.1 has the same version but targets the previous host.
For a release with a matching host, set `REGISTRY` to the trusted HTTPS origin,
`VERSION` to the exact release and `digest` to its independently verified SHA-256.

```bash
source_args=(--npm "kaneo-plugin-wiki@${VERSION:?}" --registry "${REGISTRY:?}" --sha256 "${digest:?}")
```

The registry path accepts an exact version, a same-origin tarball up to 32 MiB,
no redirects and no authentication. The default origin is `https://registry.npmjs.org`.
An HTTP fixture must use `127.0.0.1`. The CLI reports availability of
`@kaneo/config@2.53.0` for `plugin add`. Both paths register the descriptor
directly, so that helper package is optional. If the registry fails, repeat
the plan with a verified archive.

## New local Kaneo

Choose an unused project name. The default uses two databases and logins
on one PostgreSQL 16 instance. To use a separate Wiki server, append
`--external-db` and [supply its URL](#dedicated-database) before startup.
For local attachments and ZIP export, append `--files` and use the files
profile below. For your own bucket, see [external storage](#external-storage).

```bash
project=wiki-demo
dest="$HOME/wiki-demo"
args=(--project "$project" --output "$dest" "${source_args[@]}")
node ops/install/wiki.mjs plan "${args[@]}"
```

Review the project, host, package hash, storage and startup policy. The plan
reads inputs without provisioning resources. Then prepare the local image,
check the plugin list and save the Compose file, initializer and receipt.

```bash
node ops/install/wiki.mjs prepare "${args[@]}"
stack=(docker compose -p "$project" -f "$dest/compose.yaml")
"${stack[@]}" up -d --wait
```

With `--files`, use this startup command instead. It also starts MinIO and
a one-shot bucket initializer. Check that the initializer exits with code 0.
On repeat starts it authenticates the existing client and checks policy
contents and assignments before granting access. If setup stops, verify
that the volume and generated credentials belong together. Recover the
matching configuration and check the account and policy before retrying.
Avoid resetting the user or replacing a policy attached to other users.

```bash
"${stack[@]}" --profile files up -d --wait
"${stack[@]}" --profile files ps -a
```

Open [local Kaneo](http://127.0.0.1:45891), sign up and create a workspace and
project. To change loopback ports, export `WIKI_PORT` (45891) or
`WIKI_FILE_PORT` (45893) before startup and keep them stable. The PostgreSQL initializer
runs only on an empty data volume. Keep the same project, credentials and
volumes across restarts. [Verify activation](#verify-activation) using service `kaneo`.

## Existing Compose service

Start with the exact running host image and its default command and entrypoint.
Use a read-only bind mount at `/kaneo`, including all original dependencies,
and `KANEO_CONFIG=/kaneo/custom.mjs` or another top-level `.mjs` file.
It must export a plain object with an optional plugin array and work offline
without private environment values during the loader check. Resolve sibling
files relative to `import.meta.url`. The combined configuration uses its own
`KANEO_CONFIG` path. Depending on that variable to find sibling files can
cause the candidate check to fail. Avoid overrides
under `/opt`, nested mounts, a previous Wiki entry or existing `WIKI_*` settings.
Use [maintenance](maintenance.md) for an upgrade.

Set the variables to your running project, service and original Compose path.
Include all original Compose files, environment files and profiles in `base`.
Back up the original runtime, configuration, databases and storage first.

```bash
project=example
service=api
dest="$HOME/wiki-overlay"
base=(docker compose -p "$project" -f "${ORIGINAL_COMPOSE:?}")
container=$("${base[@]}" ps -q "$service")
args=(--project "$project" --existing "${container:?}" --output "$dest" "${source_args[@]}")
node ops/install/wiki.mjs plan "${args[@]}"
```

Leave `KANEO_VERSION` unset or set it to the pinned `2.53.0`. The server gives
this variable priority over the installed version reported by the CLI.
Both `plan` and `prepare` reject a conflicting override. The startup check
repeats this validation before running the Wiki migrator.

Both `plan` and `prepare` refuse a running target with `DISABLE_PLUGINS=true`
before reading an archive or querying npm, including repeat preparation with a
receipt. No image is built, output written or service restarted. Review the
host's plugin settings and recreate it yourself before retrying; the installer
never enables plugins automatically. An absent flag or `false` permits the
normal checks. Startup independently refuses Wiki when the flag is `true`.

Check the proposed service and original config. Prepare compares package names,
versions and plugin IDs before and after registration in isolated containers.
It keeps the original manifest, lockfile, config and bind mount.

```bash
node ops/install/wiki.mjs prepare "${args[@]}"
stack=("${base[@]}" -f "$dest/wiki.override.yaml")
```

[Supply the dedicated URL](#dedicated-database). When ready, recreate only the
target service. Keep the overlay in subsequent Compose commands. Deferring
this step leaves the old container unchanged even after a reboot. Once
recreated, every startup of the new container attempts to load Wiki.

```bash
"${stack[@]}" up -d --wait --no-deps "$service"
```

### Dedicated database

Use an empty PostgreSQL database owned by a dedicated login with default
`public` schema and no elevated role flags. Choose distinct database and
login names from Kaneo even on another server. Ensure that each role has
access only to its own data. Keep PostgreSQL settings, including `PGOPTIONS`,
compatible with this schema.

If needed, an administrator with PostgreSQL 16 client tools can create both
the `wiki` role and database once. Set `PGHOST`, `PGUSER` and authentication
for the intended maintenance server. Supply a strong `WIKI_PASSWORD` of at
least 24 characters through the private environment. The script refuses
existing names. Inspect partial creation before retrying.

```bash
psql -X -d postgres -f ops/install/provision.sql
unset WIKI_PASSWORD
```

Supply `WIKI_DATABASE_URL` through the private Compose environment on every
recreation. Use a URL such as `postgresql://wiki:PASSWORD@db/wiki` with
percent-encoded credentials and a host reachable from Kaneo. Both this URL
and Kaneo's `DATABASE_URL` accept only the `sslmode` query parameter and
database names made of ASCII letters, digits, underscores and hyphens.
A missing or unsupported URL leaves Wiki offline.

### External storage

Append `--external-files` to the installer arguments before planning either
path. Supply the [seven supported settings](../reference/environment.md#wiki-database-and-storage)
as needed through Compose. Use a private bucket, scoped credentials and
[browser access](maintenance.md#storage). A bucket and both keys are required
if any storage setting is present. Without storage, text editing and
collaboration work. File operations require a working bucket.

## Verify activation

1. Check `docker compose` status and the host's `/api/health`. Look for
   `Wiki preparation passed` in the service logs. This confirms the plugin
   checks and migration step. Host health alone also passes without Wiki.
2. As a workspace administrator, enable Wiki in **Settings → Plugins**.
   Create a page as a project member. Check access from another workspace
   and confirm the page is hidden. Test an attachment and ZIP if configured.
3. Restart the service, then verify the page, history, access and existing
   plugins. Repeat `prepare` with identical inputs and the current container
   ID for an existing service. Expect `Already prepared`. A changed receipt,
   image or generated file needs investigation. Preserve the original output.

## Failure and recovery

Startup checks the original and extended plugin inventories, then runs the
guarded migrator. It initializes an empty database or checks the current
migration names and checksums. Before commit it verifies required tables,
view, column names and order, primary and unique keys, and enabled Wiki triggers. It then refreshes
task links. These checks complement a full restore rehearsal. Earlier schemas,
partial label transitions or changed checksums require
[maintenance](maintenance.md#migrations) and a verified backup.
The wrapper allows 55 seconds for preparation, including 30 for migration.

On failure, look for `Wiki preparation failed at` and the stage in the
service logs. For `KANEO_VERSION`, check the Compose environment against
the [pinned host](#requirements). Check URLs and storage for `settings`, original plugins for
`baseline`, registration for `candidate`, or database availability, ownership
and schema for `migration`. For `permission denied`, verify the Wiki
login's database and object grants. For query cancellations or timeouts,
check latency, locks and the PostgreSQL logs. For `maintenance required`,
compare the backup, migration ledger and schema before retrying.
If the outer timeout expires, you may see only
`Starting Kaneo without Wiki`. Kaneo starts with its original configuration.
This cannot repair an unhealthy host, broken original config or missing
core database. S3 reachability is checked by actual file operations.

Fix the cause and restart the service manually. Recreate it with the same
Compose files for changed environment values. For an existing installation,
return to the original image by running the following without the overlay.

```bash
"${base[@]}" up -d --wait --no-deps --force-recreate "$service"
```

For a new project, stop services with `"${stack[@]}" --profile files stop`.
Retain databases, volumes, bucket, secrets and receipt. Disabling Wiki in
one workspace leaves other workspaces and stored data intact.

## Related documents

[Documentation index](../README.md) · [Host integration](../decisions/host-integration.md) ·
[Backup and rollback](maintenance.md#rollback) · [Compatibility](compatibility.md)
