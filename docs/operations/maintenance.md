---
title: "Wiki maintenance and recovery"
description: "Back up the preview, manage access and storage, and upgrade or restore a pilot."
status: ACTIVE
version: "1.3.5"
date: "2026-12-27"
reason: "Preserve unknown discussion origins and suppress ambiguous targets while certifying newly created C ranges."
tags: [technical, wiki, plugins]
---

# Wiki maintenance and recovery

The [local preview](installation.md) and [original Compose pilot](pilot-controls.md)
use different volumes and commands. Never point either at an existing Kaneo database.

## Back up the local preview

Run `./wiki plan` to see the project, address, image and volume without starting them.
Before the first successful start, use `WIKI_PORT=45882 ./wiki` if port 45881 is busy.
The launcher remembers the port after startup.

Save your work, then run these commands from the same checkout.

```bash
./wiki stop
./wiki backup
```

The printed private directory contains `data.tar` (both PostgreSQL databases),
`preview.env` and, if present, `storage.env`. Separately record the port and PostgreSQL
version, save the matching source and Docker image, and copy any S3 objects before
restarting with `./wiki`. Keep a protected copy outside the checkout.

### Test a restore

Use an isolated local Docker Engine with the same architecture and PostgreSQL version.

1. In a clean copy of the saved source, restore `preview.env` to `.wiki-local/`.
   Point any restored `storage.env` at a separate copy of the bucket before startup.
2. Run `./wiki plan` with the saved port. Load the saved image under the printed tag.
   Create an empty volume with the printed name and these labels.

   | Label                        | Value                                     |
   | ---------------------------- | ----------------------------------------- |
   | `app.kaneo.wiki.preview`     | `PREVIEW_ID` from the saved `preview.env` |
   | `com.docker.compose.project` | Printed project name                      |
   | `com.docker.compose.volume`  | `data`                                    |

3. Extract `data.tar` at the volume root, preserving ownership. Stop if `PG_VERSION`
   or `global/pg_control` is missing or empty. Start with `./wiki`, setting `WIKI_PORT`
   again for a custom port. Sign in and check a page, its history and attachments.

## Upgrade an existing pilot

For the **original Compose pilot**, follow [pilot controls](pilot-controls.md).
Its cold backup requires Kaneo, PostgreSQL and MinIO to stop.

For a **separately managed installation**, rehearse this procedure on a restored
copy first. Logical dumps need a running database.

1. Schedule downtime. Ask editors to save or download pending drafts. Suspend all
   writers and stop Kaneo. Keep PostgreSQL and object storage available for backup.
2. Back up both databases, configuration and the private bucket, including files
   retained only by history. Record the installed version and preserve its package.
   Verify the backup by restoring it in isolation. A page ZIP lacks revision history.
3. [Check host compatibility](compatibility.md), [verify the package](releases.md#verify-a-download)
   and install it with the existing configuration. [Check the installed plugin](#check-the-installed-plugin).
   Apply the [migrations](#migrations) to the existing Wiki database. Stop on any error.
4. Restart only the intended host. Check health, the installed version, an existing
   page, its history and an attachment before resuming writes. Verify permissions,
   task links and recovery on a copy with the
   [browser checklist](../development/host-check.md#pilot-checks).

### Rehearse a host change

Use the [exact candidate and published pair](compatibility.md#development-candidate)
on a disposable copy. The installer and `make pilot-update` do not upgrade Kaneo.

1. Save a coordinated cold snapshot of both databases, the object store, runtime,
   configuration and original images. Verify the old pair in a separate project.
2. On another isolated copy, verify the new image's full revision and the local archive digest.
   Stage the new runtime and [check the installed plugin](#check-the-installed-plugin) before
   starting Kaneo. Require the exact version from `installation`, a successful Wiki entry and
   zero failures. A matching version string or a healthy server alone is insufficient.
3. On startup from `ed9a40fb`, core applies 0082 and 0083 before loading Wiki. These add
   pending description notifications and a nullable task time zone. The candidate adds no
   Wiki SQL. Check the core ledger, both databases, existing task dates, history, file
   downloads and permissions. Rehearse [rollback](#rollback) on another clean copy.

### Rollback

A snapshot rollback loses later edits. Pause writes and preserve any new work
separately. Stop the host, restore the previous image, package, runtime and configuration,
and restore both databases and matching objects from the same backup. Restart
and repeat the health and content checks. Never run an old writer against an
upgraded schema.

## Task links after a database outage

Wiki retains manual links when a task moves. Its original project shows the link
again if the task returns and the current user can read it. Move events never
remove a new pin. Final task deletion removes pins in every project of the event
workspace, including former projects. Each affected page records one revision. If the Wiki database
was unavailable during deletion, Kaneo does not replay the failed cleanup.
Check **Linked tasks** on affected pages after recovery.

Migration 010 builds the task occurrence index from saved article bodies.
The migrator commits batches independently. Run the same migrator again after
an interruption or a direct legacy import. Reads inspect uncovered pages until
the rebuild finishes. To rebuild covered pages too, pass `--rebuild-task-links`
to the same migrator. This invalidates coverage and recomputes from saved source.
An invalid label value or an unsupported body hides automatic matches and preserves
manual links. The index contains task IDs, counts and order. The server checks
the current reader's permissions on each request. Recover the previous package
and its database from the pre-upgrade backup to roll back.

## Check the installed plugin

Run this in the target Kaneo project with the server’s environment.
Set `KANEO_CONFIG` to the absolute path of its active configuration file.

```bash
kaneo plugin check --project "$PWD" --config "${KANEO_CONFIG:?Set the target configuration path}"
```

Expect zero failures and `ok` for `wiki` with the intended package version.
This check does not apply migrations. The [package rehearsal](../development/host-check.md#verify-the-package)
uses a separate temporary host.

## Migrations

The `./wiki` preview runs migrations on startup. This development convenience
does not define the installed package's upgrade policy. For 0.4.0, the guarded
installer initializes an empty database or reopens the exact current schema;
an older or incomplete schema needs this explicit maintenance procedure.
Automatic upgrades after verified prerequisites are deferred. See the
[installation decision](../decisions/installation.md#startup-upgrade-and-recovery).

For a manual installation or
upgrade, verify that `WIKI_DATABASE_URL` points to the dedicated Wiki database.
Run this from the plugin runtime directory before starting Kaneo.

```bash
node node_modules/kaneo-plugin-wiki/dist/migrate.mjs
```

The packed migrator includes `pg`. It checks SQL checksums and applies missing
files in order in one transaction. Expect `Applying` for each new file and a
successful exit. A second run should apply nothing. Never edit applied migrations.
Concurrent migrators serialize on the same database advisory lock. If the process
is interrupted during SQL execution, PostgreSQL can retain its transaction until
the statement ends or its server-side timeout cancels it. Confirm that the old
backend has exited before retrying or restoring. Guarded startup supplies finite
connection, lock and statement limits; plan equivalent limits for manual maintenance.

For older archives without `dist/migrate.mjs`, use the matching source checkout,
frozen dependencies and the same dedicated database URL. From that repository root, run:

```bash
pnpm --dir plugins/wiki exec node scripts/migrate.mjs
```

This selects the source directory even when the legacy package is named
`@local/kaneo-wiki`. A package-name filter for `kaneo-plugin-wiki` can match nothing
and exit successfully without running the migrator. Require a successful migrator
exit and verify the `wiki_migration` ledger against the matching SQL filenames and
SHA-256 checksums. For source revision `8ca49fb3`, a fresh database records seven
files (001–007); a second run adds no records and prints no `Applying` lines.
Without `WIKI_DATABASE_URL`, the migrator must fail with
`Set WIKI_DATABASE_URL to a dedicated Wiki database URL`. Use separate disposable
databases when rehearsing old source and the current installed package.

### Reconcile labels before startup

Rehearse the full upgrade on a restored copy before changing a live installation.
Migration 009 can leave YAML/BOM pages, including trash, without a verified label
index. The guarded launcher rejects that state before Wiki settings are available.
Keep writers stopped and use the matching packed maintenance command after SQL:

```bash
node node_modules/kaneo-plugin-wiki/dist/reconcile-labels.mjs
node node_modules/kaneo-plugin-wiki/dist/reconcile-labels.mjs --apply
node node_modules/kaneo-plugin-wiki/dist/migrate.mjs --install
```

The first command validates all project sources and rolls its index changes back;
expect `applied: false`. The second persists the index and body offsets using the
same decoder and project locks as Wiki settings. Expect `applied: true`. It keeps
source text, revision history and trash unchanged. Each project commits atomically;
if a later project fails, already completed projects remain repaired. Repeating
the command is safe. The final command verifies the exact startup contract before
activating the container.

Malformed headers, incompatible schema or an unexpected migration ledger cause
a nonzero exit. The failing project's transaction rolls back. The diagnostic
identifies its workspace/project without printing document content or credentials.
Use the rehearsal copy to find and repair the source through the old supported
editing workflow, then repeat backup and migration. Restore a coordinated backup
for [rollback](#rollback); a page ZIP is not a substitute for database and object
history. Keep unknown headers and history intact while diagnosing a refusal.

| [Migration](../../plugins/wiki/migrations) | Data                                                                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 001–003                                    | Pages, assets and document links                                                                                                                             |
| 004                                        | Materials for each page’s current revision. See [history limits](../user/editor.md#history-and-restore).                                                     |
| 005–006                                    | Collaboration state, threads and suggestions                                                                                                                 |
| 007                                        | Versioned card defaults per project and entity type                                                                                                          |
| 008                                        | Workspace transfer approvals and receipts                                                                                                                    |
| 009                                        | Project label directory, page assignments and revision labels. See the [label upgrade procedure](compatibility.md#upgrade-to-the-build-with-project-labels). |
| 010                                        | Saved task occurrences and index coverage. See [task index recovery](#task-links-after-a-database-outage).                                                   |
| 011                                        | Optional project/page references for related Wiki documents                                                                                                  |
| 012                                        | Retained originals, canonical history/proposal projections, head-cutover provenance and maintenance readiness                                                |
| 013                                        | Retained incompatible collaboration generations and current-revision model certificates                                                                      |
| 014                                        | Original discussion coordinates retained before verified normalization to the canonical model                                                                |
| 015                                        | One-time revalidation of collaboration certificates issued before the stricter standalone-card grammar                                                       |

Existing links keep their title and URL. To persist verified target references
for a project after migration 011, set `WIKI_DATABASE_URL` to the dedicated Wiki
database and `KANEO_CLIENT_URL` to the installation's public origin. From the
plugin runtime directory, set `WORKSPACE_ID` and `PROJECT_ID` to the source
workspace and project IDs and run:

```bash
node node_modules/kaneo-plugin-wiki/dist/backfill-document-targets.mjs "$WORKSPACE_ID" "$PROJECT_ID"
```

The dry run prints the number of resolvable links. Repeat with `--apply` to
write the optional references; the next dry run reports zero newly matched
links. The existing [rollback procedure](#rollback) restores the pre-upgrade backup.

For data from the legacy fork, follow the [import guide](migration.md).

## Access

Grant permissions through Kaneo roles and project membership. The server checks
each request, including scoped API keys. The project access response reports
`canWrite` and `canRestore` separately.

| Action                                          | Required permissions                                               |
| ----------------------------------------------- | ------------------------------------------------------------------ |
| Read                                            | `project:read`                                                     |
| Edit                                            | `project:read`, `task:update`                                      |
| Link or unlink a task                           | Edit permissions plus `task:read` on that task in the same project |
| Restore a revision or save shared card defaults | `project:read`, `workspace:manage_settings`                        |

Before moving a project, [approve the transfer](transfer.md#before-moving-the-project).
Wiki data stays in the source workspace until both sides authorize the move.
UI writes include the expected workspace to reject stale tabs. JSON requests
have endpoint-specific byte limits before parsing. Oversized bodies return HTTP 413
and slow reads time out with HTTP 408.

## Storage

S3 is optional for reading, editing and collaboration. For attachments and ZIP export,
use a private bucket with credentials scoped to Wiki. In the preview, run `./wiki stop`,
use the [storage template](storage.env.example) to create a private
`.wiki-local/storage.env` or edit the existing file. Fill the required
[storage settings](../reference/environment.md#wiki-database-and-storage)
one per line, then restart with `./wiki`.

Download URLs expire after 120 seconds. For ZIP downloads, allow GET from the
web app’s origin in bucket CORS. Uploads and individual files in ZIP exports
are limited to 5 MiB. [Legacy imports](migration.md#import-and-retry) allow 25 MiB.
Imported files over 5 MiB remain downloadable individually. Check **Files skipped**
in the export panel for omissions.

Cleanup runs every five minutes with up to 64 objects per run and four concurrent
operations. Warnings report `due`, `oldestOverdueSeconds`, `processed`, `failed`,
`protected` and `backlog`. Investigate repeated failures or a growing backlog.
Protected files may still belong to history. Cleanup retries uncertain writes daily.
Limit any fallback expiry policy to `<prefix>/exports/` (default `wiki/exports/`).
Never expire `assets/` or `import/`.

## Disable Wiki or stop the pilot

- **Compose pilot.** [Select the installation](pilot-controls.md#select-the-installation)
  and follow its stop steps. Keep the volumes.
- **Workspace.** Wait for editors to save, then disable Wiki in workspace
  settings. Keep the database, objects and configuration for reactivation.
- **Server.** Back up the configuration, remove the Wiki entry and restart.
  For emergency startup, `DISABLE_PLUGINS=true` affects all plugins. Check
  other plugins before resuming work.
- **Return to stock Kaneo.** Rehearse the
  [host change](compatibility.md#move-an-existing-instance-or-switch-back) on a copy.
  Stop if the target cannot read the existing schema. Check login, membership,
  tasks and other plugins after switching. Keep Wiki data and the matching archive.
  Repeat the [pilot checks](../development/host-check.md#pilot-checks) on reactivation.

No purge is required. Kaneo’s purge clears plugin storage and settings held in core.
The external database and bucket have separate lifecycles.

## Compact source recovery

The preview has one C runtime codec. The normal explicit upgrade command above
also performs automatic legacy conversion after SQL012–015 and before rebuilding task
projections. Writers must remain stopped. No per-page action or second conversion
command is required. The index-only `--rebuild-task-links` flag does not convert source.
Guarded installed-package startup does not upgrade existing source or schema.
The local `./wiki` development preview runs the migrator on startup, including
Markdown conversion; see [Migrations](#migrations). Preserve its backup before restarting.

On the restored rehearsal copy, preview source eligibility without applying SQL or
writing conversion records. Dry-run requires the retained Wiki schema006 or later;
the normal upgrade applies pending SQL before conversion. From the plugin runtime directory:

```bash
node node_modules/kaneo-plugin-wiki/dist/migrate.mjs --dry-run-markdown
```

Expect a JSON count summary and exit0. Dry-run source counts include repeated
historical values; the apply summary counts newly persisted unique conversions.
These source counts do not include coordinate-only discussion repairs.
A deeply nested or otherwise failing individual document is diagnosed locally;
unrelated valid pages still convert. Code examples are not treated as directives.
It does not replace the backup/upgrade/restore rehearsal. The normal upgrade emits
`markdown-maintenance` counts: visited pages, converted heads/sources and retained
unsupported sources. It never prints source text or credentials.

Valid old documents gain a new canonical head revision. Original revisions,
suggestions, material snapshots and previous Yjs bytes remain retained. Canonical
projections serve history, comparisons, review and restore; **Download original
Markdown** retrieves the exact stored original, including BOM/YAML/CRLF. Non-user
Mention becomes Inline reference; user Mention remains unchanged. Already canonical
heads retain their source bytes and revision. Matching C generations remain byte-unchanged.
Unverified old states are compared with the current C model; incompatible generations
are retained in `wiki_collaboration_retained` before retirement, including the exact
source, revision, state/vector bytes and a bounded reason. The same guard protects
opening and updates, including source that contains no old directive. A revision
certificate keeps ordinary matching polls free of Y.Doc allocation.
SQL015 clears certificates issued under the earlier card grammar before this
reconciliation. It keeps source and Yjs bytes; matching sessions are certified
again without changing generation, while unsupported old states are retained
before retirement. The guarded launcher requires this migration before startup.

Maintenance also verifies old discussion ranges against their original document
model before translating them into canonical body coordinates. SQL014 retains the
original revision, range, quote, format and exact source hashes in
`wiki_thread.original_anchor` before changing the working range. Comment text,
authors and timestamps remain unchanged. Without recorded provenance, a valid C range
alone does not prove which model created it. If both models are plausible but lead to
different targets, or a valid old range cannot map uniquely, maintenance records an
unknown, ambiguous origin in the same archive and leaves the working range intact.
Review shows **Target needs verification**, keeps the quote and discussion actions,
and suppresses navigation and highlights. Some unmarked C discussions can also need
verification because their stored data is indistinguishable from pre-C coordinates.
Unambiguous targets remain navigable; removed or invalid ranges stay unlinked.
Repeated maintenance preserves existing archives. This pre-C reconstruction is confined
to maintenance; runtime review reads use C only. New anchored discussions receive
server-authored C provenance when created. Project transfer carries each archive with
its scoped thread row. SQL001–015 remain unchanged; this policy adds no schema.

Conversion commits per page under the normal locks. Failure rolls back that page;
completed pages resume without duplicate cutovers. A failed data phase leaves
`wiki_markdown_state` incomplete. Guarded startup refuses with an instruction to
complete Markdown maintenance; rerun the normal upgrade command, then verify startup.
Malformed, unknown or ambiguous standalone directives are retained with bounded diagnostics and count as a
completed diagnosed result. They keep **Download Markdown source** for manual repair.

Converted heads invalidate old live generations. Existing tabs must reload after
an upgrade; a dirty old client is rejected and retains **Download draft**. Stale
manual writes from before conversion are rejected too. The new task projection
indexes canonical heads; unsupported bodies hide automatic counts and retain manual pins.

Use the [preview rollback boundary](compatibility.md#markdown-client-compatibility)
and a complete matching pre-upgrade backup before changing packages. Restore the
whole database and retained objects for an old package; SQL012–014 are additive and
SQL015 resets derived certificates, but its
canonical heads are unreadable to older codecs. Never remove history or rewrite old
revisions to simulate a downgrade. Project transfer carries conversion/provenance rows.

## Related documents

[Documentation index](../README.md) ·
[Host integration](../decisions/host-integration.md#operating-limits) ·
[Release process](releases.md)
