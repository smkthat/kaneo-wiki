---
title: "Migrating an existing Wiki"
description: "Move project pages from the legacy Kaneo fork to the separate Wiki plugin database."
status: DRAFT
version: "0.3.1"
date: "2026-12-13"
reason: "Require the current migration set and distinguish import from a package upgrade."
tags: [technical, wiki, migration]
---

# Migrating an existing Wiki

This guide applies to Wiki data from the old Kaneo branch with migrations
`0046_parched_marvel_boy` and `0047_wiki_search`. For a new installation,
follow the [installation guide](installation.md#install-the-package).
To update a running plugin, use the
[pilot upgrade](installation.md#upgrade-an-existing-pilot) instead.

Use authorized copies of PostgreSQL and object storage. The snapshot contains
private content and identifiers. Keep it out of Git. Before migrating, schedule
a window to suspend writes to the source Wiki and save backups. The legacy
fork and upstream use different migrations numbered `0046/0047`. Rehearse
restoring the standard Kaneo database separately from the Wiki import.

## Inventory and target verification

Run the following command from `plugins/wiki`. Set `LEGACY_WIKI_DATABASE_URL`
to use an account with read-only access to the copy. The export creates a new
file with permissions `0600`.

```bash
node scripts/export-legacy.mjs /tmp/wiki-approved-snapshot.json
```

Build `target-map.json` from the target Kaneo instance’s project and task
lists. The import preserves IDs and requires matching workspaces, projects,
and tasks in the new installation. Use the following structure for the map.

```json
{
  "projects": [{ "workspaceId": "workspace-a", "projectId": "project-a" }],
  "tasks": [{ "id": "task-a", "projectId": "project-a" }]
}
```

```bash
node scripts/import-legacy.mjs /tmp/wiki-approved-snapshot.json \
  /tmp/target-map.json
```

The dry run reports counts and skipped records. It skips shared Wiki pages,
projects without a mapping, and tasks belonging to a different project.
Review the `skipped` section, including child pages that will be imported
into the project root because their original parent is unavailable.
`reviewLegacyMarkup` lists pages containing HTML for manual review.

## Import and retry

Before running with `--apply`, set `WIKI_DATABASE_URL` to the dedicated
target and apply all [packaged migrations](installation.md#migrations).
If the snapshot contains attachments, configure
both `LEGACY_WIKI_S3_*` and `WIKI_S3_*`. These support `BUCKET`, `ENDPOINT`,
`REGION`, `ACCESS_KEY_ID`, and `SECRET_ACCESS_KEY`. The source configuration
requires read-only access to the copy. The destination requires read and
write access to a separate bucket. The importer checks the copied object’s
size and SHA-256 checksum before publishing its metadata. Set
`LEGACY_WIKI_ORIGIN` to rewrite old absolute links. Links to other sites
are preserved. Each object has its own key and a pending cleanup record
in case the import is interrupted.

```bash
node scripts/import-legacy.mjs /tmp/wiki-approved-snapshot.json \
  /tmp/target-map.json --apply
```

The metadata write is atomic. Rerunning the import with the same snapshot
skips identical records. If an existing page conflicts, the transaction
stops before overwriting it. After importing, check the tree, Markdown,
revisions, trash, and task links, and download a sample of attachments
and ZIP exports. Old direct page URLs move to the plugin route. Page
IDs are preserved.

The importer snapshots the materials of each imported page's current revision.
If that revision is missing, it creates one from the page. It cannot infer
what files and manual links belonged to earlier revisions. A retry that
would change existing revision materials fails. See
[history and restore](../user/editor.md#history-and-restore) before
testing a restore.

## Rollback

Disable Wiki in the workspace. If needed, restore the Wiki database snapshot
along with the corresponding state of its bucket. Manage the source Wiki and
its copies separately. Obtain explicit authorization before deleting data
from the current schema.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Installation and operations](installation.md) covers the package,
  migrations, object storage and how to disable Wiki.
- [Project transfer](transfer.md) moves an existing plugin project between
  workspaces on the same host.
