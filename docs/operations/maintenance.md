---
title: "Wiki maintenance and recovery"
description: "Manage backups, access, storage and upgrades separately from the local quick start."
status: ACTIVE
version: "1.0.0"
date: "2026-12-16"
reason: "Keep operator procedures separate from a first launch."
tags: [technical, wiki, plugins]
---

# Wiki maintenance and recovery

Use the [quick start](installation.md) for a new local preview. The older
[three-service pilot](pilot-controls.md) uses different volumes and commands.
Never point either setup at an existing Kaneo database.

## Back up the local preview

Run `./wiki plan` to see the local resources without starting anything.
If the port is busy before the first successful start, try `WIKI_PORT=45882 ./wiki`.
To copy both databases and settings, save your work and run these in order.

```bash
./wiki stop
./wiki backup
```

Keep the printed directory private. Save the matching image, source and PostgreSQL
version. Copy any S3 objects before restarting with `./wiki`.

### Test a restore

Use an isolated engine with the same architecture and PostgreSQL version.

1. Restore `preview.env` to `.wiki-local/`. Point any restored `storage.env`
   at a separate copy of the bucket before starting.
2. Use the image tag and volume name from `./wiki plan`. Load the saved image.
   Create an empty volume with labels `app.kaneo.wiki.preview` (saved `PREVIEW_ID`),
   `com.docker.compose.project` (printed project) and `com.docker.compose.volume` (`data`).
3. Extract `data.tar` at the volume root, preserving ownership. Stop if `PG_VERSION`
   or `global/pg_control` is missing or empty. Run `./wiki`, sign in and check a page,
   its history and attachments.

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
3. Verify the target host, release archive and checksums. Verify the plugin name,
   version and configuration with the [host CLI](../development/host-check.md).
   Keep the existing configuration and database. Apply the [migrations](#migrations).
   Stop on any error. Restart only the intended host.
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

## Task links after a database outage

On the tested host, a task move or deletion can finish while the Wiki database is
unavailable. Restarting Kaneo does not replay the failed cleanup. Wiki hides
unavailable tasks, but a link can reappear if the task returns to the original
project. After an outage, check **Linked tasks** on affected pages against the
current project. Remove unwanted links through the page controls. Replaying an old
move can remove a link created after the task returned.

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

For the local preview, stop it with `./wiki stop`. Put the following S3
settings in `.wiki-local/storage.env`, one `KEY=value` per line. Keep the
file private and restart with `./wiki`. The server endpoint must be reachable
from the container.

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

For the older Compose pilot, [select the exact installation](pilot-controls.md#select-the-installation)
and follow the stop steps for that project. Keep its volumes.

- **One workspace.** Wait for editors to finish saving, then turn Wiki off in the
  workspace settings. Keep the database, objects and configuration for reactivation.
- **One server.** Back up the configuration, remove the Wiki entry and restart the host.
  For emergency startup, `DISABLE_PLUGINS=true` affects all plugins. Check other
  plugins before resuming work.
- **Return to stock Kaneo.** Rehearse the
  [host change](compatibility.md#move-an-existing-instance-or-switch-back) on a copy.
  Check login, project membership, tasks and other plugins after the switch.
  Stop if the target cannot read the existing schema. Keep Wiki data and the matching
  archive. When re-enabling, repeat the [pilot checks](../development/host-check.md#pilot-checks).

None of these procedures requires a purge. Kaneo's purge clears plugin storage and
settings held in core. The external database and bucket have separate lifecycles.

## Related documents

- [Host compatibility](compatibility.md) lists tested combinations and known limits.
- [Documentation index](../README.md) lists all Wiki guides.
- [Host integration](../decisions/host-integration.md#operating-limits) covers
  synchronization and storage limits.
- [Pilot controls](pilot-controls.md) cover offline backup and update checks.
- [Release process](releases.md) describes verification and recovery.
