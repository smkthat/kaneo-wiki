---
title: "Migrating an existing Wiki"
description: "Move project pages from the legacy Kaneo fork to the separate Wiki plugin database."
status: DRAFT
version: "0.3.7"
date: "2026-12-27"
reason: "Describe automatic imported-head conversion and exact migration-only replay matching."
tags: [technical, wiki, migration]
---

# Migrating an existing Wiki

Use this guide for the legacy fork with migrations `0046_parched_marvel_boy` and
`0047_wiki_search`. For a new instance, use the [quick start](installation.md).
For a running plugin, follow the [upgrade procedure](maintenance.md#upgrade-an-existing-pilot).

The fork and upstream use different migrations numbered 0046 and 0047. Rehearse
restoring the standard Kaneo database separately from the Wiki import. Suspend
writes, back up both sides and use authorized copies of PostgreSQL and object
storage. Keep snapshots, mappings and reports private and out of Git.

For a synthetic rehearsal, run [`make ci`](../development/setup.md#full-local-checks)
from the repository root. The import check verifies the run label and loopback ports
of both temporary containers before writing to PostgreSQL or Moto S3. It checks
a dry run, two imports of the same snapshot, revision history and downloaded bytes.
The runner removes its containers on success or failure. This check does not
read pilot settings or test access to your own files.

## Inventory and target verification

[Install dependencies](../development/setup.md#build) and run these commands
from `plugins/wiki` in the same shell. Set `LEGACY_WIKI_DATABASE_URL` to a read-only
account on the source copy. The export creates a new file with permissions `0600`.

```bash
snapshot=$(mktemp -d "$HOME/wiki-migration.XXXXXXXX")
node scripts/export-legacy.mjs "${snapshot:?}/wiki.json"
```

Build `$snapshot/target-map.json` from the target’s projects and tasks. IDs must match.
The importer checks this map without querying Kaneo.

```json
{
  "projects": [{ "workspaceId": "workspace-a", "projectId": "project-a" }],
  "tasks": [{ "id": "task-a", "projectId": "project-a" }]
}
```

Preview the import without database or object writes.

```bash
node scripts/import-legacy.mjs "${snapshot:?}/wiki.json" "$snapshot/target-map.json"
```

Check counts and `skipped`. Workspace-wide pages, unmapped projects and task
links outside the mapped project are skipped. Pages with missing or out-of-project
parents move to the project root. `reviewLegacyMarkup` lists pages with HTML.
The dry run does not verify file access.

## Import and retry

From `plugins/wiki`, build the shared importer code before applying the snapshot:

```bash
make -C ../.. build
```

Set `WIKI_DATABASE_URL` to the dedicated target and apply the
[packaged migrations](maintenance.md#migrations). For attachments, set
`BUCKET`, `ACCESS_KEY_ID` and `SECRET_ACCESS_KEY` with both `LEGACY_WIKI_S3_`
and `WIKI_S3_` prefixes. Set `ENDPOINT` and `REGION` as needed. Use read-only
source access and a separate writable target bucket with read access.
Match [Wiki’s storage prefix](maintenance.md#storage).

The importer rewrites recognized page and attachment paths in imported Markdown.
Set `LEGACY_WIKI_ORIGIN` to include absolute links to the old site. Links to other
sites remain unchanged.

```bash
node scripts/import-legacy.mjs "${snapshot:?}/wiki.json" "$snapshot/target-map.json" --apply
```

The importer checks each file’s size (up to 25 MiB) and SHA-256 before committing
metadata. It queues new objects for cleanup in case of interruption.

Import retains the raw imported head revision and known material snapshot, then
runs the same [automatic converter](maintenance.md#compact-source-recovery) in the
scoped transaction. A valid old head gains a canonical revision and task occurrences;
old revisions and original source stay retained. Already canonical heads are unchanged.
Label assignments and occurrences use the actual stored head on replay.
A malformed label header stops the import before metadata commits. Repair the copy and retry.
Retrying the same snapshot skips identical
records. A migrated head is accepted only when the input and current head exactly
match the retained cutover before/after snapshots; later genuine edits still conflict.
The importer records materials for the current
revision, creating that revision from the page if missing. It cannot reconstruct
earlier file and task memberships. See [history limits](../user/editor.md#history-and-restore).

Verify page IDs, the tree, Markdown, revisions, trash and task links. Download
sample attachments and ZIPs before allowing writes.

## Rollback

Disable Wiki and preserve any later changes. Restore the Wiki database and
matching bucket together. Keep the source and its copies separate. Obtain
explicit authorization before deleting data.

## Related documents

[Documentation index](../README.md) · [Maintenance](maintenance.md) ·
[Project transfer](transfer.md)
