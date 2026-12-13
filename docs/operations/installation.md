---
title: "Installing and operating Wiki"
description: "Install a trusted package, manage access and files, rehearse upgrades and roll back."
status: ACTIVE
version: "1.0.0"
date: "2026-12-13"
reason: "Separate operator procedures from contributor checks and protect persistent pilot data."
tags: [technical, wiki, plugins]
---

# Installing and operating Wiki

Use this guide for a separate Kaneo installation or an operator-managed
pilot. To try the editor, start a [development host](../development/setup.md)
or run a [disposable check](../development/host-check.md) instead. If you
already have Wiki data, start with [upgrade planning](#upgrade-an-existing-pilot).

## Install the package

1. Confirm the [exact host revision](../development/setup.md#compatibility).
   A plugin runs with the host's privileges. Review the code and provenance
   of a [local package](../development/setup.md#build) or
   [verify a release download](releases.md#verify-a-download). Exercise it
   on a disposable host before using it with existing data.
2. Create a dedicated PostgreSQL database and user for Wiki. Set
   `WIKI_DATABASE_URL` in the host and migration environments. Supply
   [storage credentials](#storage) if you need attachments or ZIP export.
3. Install the archive in the host's plugin runtime. Register Wiki in
   [kaneo.config.mjs](../../ops/kaneo.config.mjs) and set `KANEO_CONFIG`
   to the configuration file inside the host. Preserve other plugin entries.
4. Apply the [migrations](#migrations) before starting the host. Verify
   `kaneo plugin check` reports no plugin errors, start Kaneo and check
   `/api/health`. Enable Wiki under **Settings → Workspace → Plugins**.
   Confirm that the intended roles can open a project, edit or read pages
   and access files as expected.

### Fresh Compose pilot

The [pilot Compose file](../../ops/compose.yml) uses persistent volumes,
fixed loopback ports and local test credentials. Keep this setup isolated.
The pinned MinIO tag may be unavailable from the registry on a fresh machine.
For a first evaluation, use the [host check](../development/host-check.md)
with optional S3 emulation.

Use the commands below **only for a new pilot**. Confirm that the Compose
project, volumes, ports and `ops/runtime` are unused. The installer writes
the runtime configuration and package, and provisioning creates the private
bucket and plugin user. Build the [host image](../development/host-check.md#build-the-host)
first. From the repository root, substitute your verified package path and
stop on any error.

```bash
bash ops/install-packed.sh output/wiki-release/local-kaneo-wiki-0.3.0.tgz
docker compose -f ops/compose.yml up -d --wait postgres minio
bash ops/provision-storage.sh
docker compose -f ops/compose.yml run --rm --no-deps kaneo \
  node /kaneo/node_modules/@local/kaneo-wiki/dist/migrate.mjs
docker compose -f ops/compose.yml run --rm --no-deps kaneo kaneo plugin check
docker compose -f ops/compose.yml up -d --wait kaneo
```

The host listens on loopback port 41871, PostgreSQL on 41872 and MinIO
on 41873. The plugin's bucket policy limits access to `wiki/*`. For split
origins, add `-f ops/compose.split.yml` to the Compose commands. The web app
stays on port 41871 and the API uses 41874. Keep the same Compose files and
project for later operations. Running `node ops/pilot.mjs` directly creates
test records on port 41871. Use the disposable checks for test data.

## Upgrade an existing pilot

**For the unmodified Compose pilot**, follow the [pilot controls](pilot-controls.md)
for a cold backup and verified offline update. Stop Kaneo, PostgreSQL and
MinIO for that workflow. Keep the previous archive, configuration and
matching data available until you have tested recovery.

**For a separately managed installation**, use the following procedure with
your own backup tools. Logical dumps require a running database. Rehearse
on a restored copy before changing the original.

1. Schedule downtime. Ask editors to finish saving or download pending drafts.
   Suspend all writers and stop the Kaneo host. Keep PostgreSQL and the object
   store available to the backup tools.
2. Back up the Kaneo and Wiki databases, the matching private bucket including
   objects referenced only by history, and the runtime configuration. Record
   the installed version and preserve the matching package. Verify the backup
   by restoring it in isolation. A page ZIP contains current materials only.
3. Verify the target host, release archive and checksums, then install the
   package in the intended runtime. Apply the [migrations](#migrations).
   Stop on any error. Check the plugin and restart only the intended host.
4. Check health, the installed version, an existing page, its history and
   an attachment before resuming writes. Use the
   [browser checklist](../development/host-check.md#pilot-checks) on a copy
   to verify permissions, task links and recovery.

### Rollback

Keep writes paused. If any have resumed, preserve new work separately.
Stop the host, reinstall the previous package and configuration, and restore
both databases and matching objects from the same backup. Restart and
repeat the health and content checks. A snapshot rollback loses later edits.
Never run an old writer against an upgraded schema.

## Migrations

From the plugin runtime with the dedicated `WIKI_DATABASE_URL`, run the
following command once per target database. Expect a line for each new SQL
file. A second successful run has no pending migrations.

```bash
node node_modules/@local/kaneo-wiki/dist/migrate.mjs
```

The packed migrator includes `pg` and runs with Node.js. For older pilot
archives without `dist/migrate.mjs`, use the matching source checkout with
frozen dependencies and run `pnpm --filter @local/kaneo-wiki exec node scripts/migrate.mjs`
with the same database URL.

The migrator runs in one transaction. It checks applied SQL checksums and
applies missing files in order. Migrations 001–003 cover pages, assets and
document links. Migration 004 records materials for the current revision of
each page. Migration 005 adds collaboration state. Migration 006 adds threads
and suggestions. Migration 007 adds versioned card defaults per project and
entity type. Migration 008 records workspace transfer approvals and receipts.
It leaves existing documents and revisions intact. Do not edit an
applied migration or run the old writer after migration.
See [history limits](../user/editor.md#history-and-restore).

For imports, use a copy of the source database and files.
From `plugins/wiki`, `scripts/export-legacy.mjs` creates a read-only export
of the source Wiki. `scripts/import-legacy.mjs` defaults to a dry run.
Verify project IDs, skipped records and file access before applying the
import. See the [migration guide](migration.md) for all options.

## Access

Readers need `project:read`. Editors also need `task:update`. Linking or
unlinking a task also requires `task:read` on that task in the same project.
Restoring revisions and saving shared card defaults require `project:read` and
`workspace:manage_settings`. Administrators grant access through Kaneo roles
and project membership. The plugin checks these permissions on each request,
including requests made with scoped API keys. The project access response
reports `canWrite` and `canRestore` separately.

Before moving a project to another workspace, follow the
[transfer procedure](transfer.md#before-moving-the-project).
Wiki data stays in the source scope until both sides authorize a handoff.
UI writes include the expected workspace to reject stale tabs after a move.
JSON requests have endpoint-specific byte limits before parsing. Oversized
bodies return HTTP 413 and slow reads time out with HTTP 408.

## Storage

S3 is optional. To enable attachments and ZIP export, set
`WIKI_S3_BUCKET`, `WIKI_S3_ACCESS_KEY_ID`, and `WIKI_S3_SECRET_ACCESS_KEY`.
Set `WIKI_S3_ENDPOINT` as needed, and use `WIKI_S3_PUBLIC_ENDPOINT` for a
browser-accessible address. `WIKI_S3_REGION` defaults to `us-east-1` and
`WIKI_S3_PREFIX` to `wiki`. Use a separate bucket or credentials restricted
to a dedicated prefix. The plugin issues short-lived URLs.
For ZIP downloads, configure bucket CORS to allow GET requests from the
web app’s origin. The browser fetches the archive bytes before handing
the file to the download manager. The size limit for uploads and for
each attachment in an export is 5 MiB. Imports support files up to
25 MiB. Files larger than 5 MiB appear in the ZIP export’s skipped-file
list and remain available in Wiki. Pages can be read and edited without
object storage. Disabling the plugin preserves its database and files.

The cleanup job runs every five minutes and processes up to 64 objects
with four concurrent operations. Its warning includes the number due,
oldest overdue age in seconds, processed, failed, protected and remaining
due counts. Investigate repeated failures or a growing backlog. A protected
row refers to a ready file and may be required by history. Uncertain writes
are swept again daily. A fallback bucket expiry policy must target only
`<prefix>/exports/` (default `wiki/exports/`). Never expire `assets/`.

## Disable Wiki or stop the pilot

To stop the test instance from the repository root, run
`docker compose -f ops/compose.yml stop`.
This stops the services in the Compose project and preserves its volumes.
To disable Wiki for a workspace, turn it off in settings. If startup
fails, start Kaneo core with `DISABLE_PLUGINS=true` or remove the plugin
entry from its configuration. External database and bucket data are
removed separately. Kaneo’s standard purge clears only plugin storage
and settings held in core.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Host integration](../decisions/host-integration.md#operating-limits) covers
  synchronization and storage limits.
- [Pilot controls](pilot-controls.md) cover offline backup and update checks.
- [Release process](releases.md) describes verification and recovery.
