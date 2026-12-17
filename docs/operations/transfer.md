---
title: "Transferring Wiki with a Kaneo project"
description: "Approve a transfer, accept it in the new workspace and recover from conflicts."
status: ACTIVE
version: "1.0.6"
date: "2026-12-17"
reason: "Document workspace checks for single pages, page excerpts and project access."
tags: [technical, wiki, plugins]
---

# Transferring Wiki with a Kaneo project

Moving a project between workspaces on the same host leaves its Wiki and manual
links under the source workspace ID. Disabling Wiki also preserves this data.
The destination gains access only after both workspaces approve the transfer.

Review the destination audience first. The transfer includes trash, revisions,
current and historical attachments, task and document links, collaboration state,
comments, suggestions and shared card defaults. Personal preferences, external
URLs and object keys stay unchanged.

The transfer includes label definitions and ordered assignments. A destination
with only a label directory already counts as occupied. The approval digest
covers changes to the directory, assignments and historical label evidence.

## Before moving the project

1. Apply the [Wiki migrations](maintenance.md#migrations). Enable Wiki in both
   workspaces with the same database and object store. Pause edits, imports,
   uploads and changes to tasks, membership and settings.
2. Back up the Wiki database and objects privately. Verify a restore. Check that
   the destination has no Wiki data for this project, including trash and card defaults.
3. Use an authenticated HTTP client over HTTPS or local loopback. Each approval
   requires `project:read` and `workspace:manage_settings` in the project’s current
   workspace. One person with both sets of permissions can perform both steps.

Send `Content-Type: application/json` and use the actual IDs. Keep credentials
and tickets out of URLs, logs, shell history and support reports. Like the Wiki UI,
include the `expectedWorkspaceId` query parameter on writes. A mismatch returns
HTTP 404. Single pages (including page card excerpts), project access, page lists
(including filtered lists), the label directory, label access
and impact previews also accept this parameter. Clients that omit it on these
reads operate on the current workspace.

## Source approval

Before the move, the source administrator previews the transfer with
`POST /api/plugins/wiki/projects/{projectId}/transfer/approve`.

```json
{
  "fromWorkspaceId": "source-id",
  "toWorkspaceId": "destination-id",
  "dryRun": true
}
```

Check the page, revision and asset counts, including historical files. A preview
creates no ticket. After verifying the backup, send this body to the same endpoint.

```json
{
  "fromWorkspaceId": "source-id",
  "toWorkspaceId": "destination-id",
  "backupVerified": true
}
```

Share the returned single-use `ticket` and UTC `expiresAt` privately with the
destination administrator. Each approval replaces the previous pending ticket
for this source and project. The ticket expires after **15 minutes**. Changes
to the approved data invalidate acceptance.

## Destination acceptance

Move the project in Kaneo and check membership. Keep the destination Wiki empty,
including shared defaults. The destination administrator previews acceptance with
`POST /api/plugins/wiki/projects/{projectId}/transfer/accept`.

```json
{
  "fromWorkspaceId": "source-id",
  "toWorkspaceId": "destination-id",
  "ticket": "<private ticket>",
  "dryRun": true
}
```

Compare the counts with the source approval. To accept, omit `dryRun` and resend.
Acceptance returns the counts, moves the rows in one transaction and records both
actors and timestamps in `wiki_project_transfer`. Wiki stores only a hash of the
ticket. The source copy now exists only in your backup.

Reopen editors to start new collaboration sessions. Old sessions cannot write
to the new generation. Previously issued download URLs may work until expiry.
Check the tree, history, task permissions, comments and a historical attachment
before resuming edits.

## Recovery

- **Denied or disabled.** Check the current workspace, membership, key permissions
  and plugin enablement. Acceptance requires the project to be in the destination.
- **Busy or pending upload.** Finish writes, wait for cleanup of abandoned uploads
  and preview again.
- **Invalid, expired or changed.** Check whether acceptance already succeeded.
  A consumed ticket returns HTTP 409. If no transfer succeeded, moving the project
  back restores source access. Check membership and assignment effects first.
  Repeat with a new backup and approval.
- **Occupied destination.** Acceptance refuses to merge or overwrite data.
  Preserve both scopes, resolve the conflict and verify a fresh backup.
- **After acceptance.** To return, repeat the procedure in reverse with a new
  approval. Keep writes paused until verified. Preserve later changes before
  restoring an older backup.

## Related documents

[Documentation index](../README.md) · [Access](maintenance.md#access) ·
[Pilot checks](../development/host-check.md#pilot-checks)
