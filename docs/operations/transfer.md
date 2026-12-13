---
title: "Transferring Wiki with a Kaneo project"
description: "Approve a transfer, accept it in the new workspace and recover from conflicts."
status: ACTIVE
version: "1.0.1"
date: "2026-12-13"
reason: "Link transfer prerequisites and recovery checks to the operator and test guides."
tags: [technical, wiki, plugins]
---

# Transferring Wiki with a Kaneo project

Use this procedure for a project moving between workspaces on the same
Kaneo installation. A normal project move leaves its Wiki data under the
original workspace ID. Neither moving the project nor disabling Wiki deletes
its manual links or grants the destination access to the retained data.

A transfer moves the entire Wiki for that project. This includes trash,
revision history, current and historical attachments, task and document
links, collaboration state, comments, suggestions and shared card defaults.
Review the material and destination audience before approval. Personal
preferences, external URLs and existing object keys stay unchanged.

## Before moving the project

1. Apply [the Wiki migrations](installation.md#upgrade-an-existing-pilot),
   enable Wiki in both workspaces and verify that both use the same Wiki
   database and object store. Schedule a maintenance window. Pause edits,
   imports, uploads and changes to tasks, membership and settings.
2. Back up the Wiki database and objects and verify that they can be
   restored. Keep the backup private. Confirm the destination has no Wiki
   data for this project, including trashed pages and card defaults.
3. Use an authenticated HTTP client over HTTPS or local loopback. Both
   approvals require `project:read` and `workspace:manage_settings` in the
   project's current workspace. Use the actual project and workspace IDs.
   One person with both sets of permissions may perform both steps.
   Keep credentials and tickets out of URLs, logs, terminal history and
   support reports. Send JSON bodies with `Content-Type: application/json`.

The Wiki UI sends `expectedWorkspaceId` on writes. Custom clients should
also include this query parameter to reject writes from stale tabs with
HTTP 404. Existing clients omitting it operate on the current workspace.

## Source approval

While the project is in the source workspace, the source administrator
sends a preview request to
`POST /api/plugins/wiki/projects/{projectId}/transfer/approve`.

```json
{
  "fromWorkspaceId": "source-id",
  "toWorkspaceId": "destination-id",
  "dryRun": true
}
```

Check the returned counts of pages, revisions and assets, including
historical files. A preview creates no ticket. For approval, send the
following body to the same endpoint after verifying the backup.

```json
{
  "fromWorkspaceId": "source-id",
  "toWorkspaceId": "destination-id",
  "backupVerified": true
}
```

The response adds a single-use `ticket` and UTC `expiresAt`. Share the
ticket privately with the destination administrator. Each approval replaces
the previous pending ticket for this source and project. The ticket expires
after 15 minutes. A change to the approved snapshot invalidates acceptance.

## Destination acceptance

Move the project using Kaneo's normal project controls. Check the new
membership and avoid creating any Wiki content or shared defaults. The
destination administrator previews the transfer with
`POST /api/plugins/wiki/projects/{projectId}/transfer/accept`.

```json
{
  "fromWorkspaceId": "source-id",
  "toWorkspaceId": "destination-id",
  "ticket": "<private ticket>",
  "dryRun": true
}
```

Compare the counts against the source approval. To proceed, omit the
`dryRun` field and send the body again. A successful response returns the
counts. Acceptance moves the rows in a single transaction and records both
actors and timestamps in `wiki_project_transfer`. The plugin stores only a
hash of the ticket. The source copy now exists only in your backup.

Reopen editors to establish new collaboration sessions. Verify the page
tree, history, task permissions, comments and a historical attachment before
resuming edits. Previously issued download URLs can remain valid until
their short expiry. Old collaboration sessions cannot write to the new
generation.

## Recovery

- **Denied or disabled.** Verify the current workspace, project membership,
  key permissions and plugin enablement. A destination cannot accept a
  project still in its source workspace.
- **Busy or pending upload.** Finish outstanding writes, wait for cleanup
  of any abandoned upload and preview again.
- **Expired, changed or absent ticket.** First check whether acceptance
  already succeeded. Replaying a consumed ticket returns HTTP 409. If no
  transfer succeeded, moving the project back restores access to the
  retained source Wiki. Review Kaneo membership and assignment effects
  before moving back. Repeat from a new backup and approval.
- **Occupied destination.** Acceptance refuses to merge or overwrite data.
  Preserve both scopes, resolve the conflict separately and verify a fresh
  backup before restarting.
- **After acceptance.** To move back, repeat this procedure in reverse
  with a new approval. Keep the project in maintenance until verified.
  Restore an older backup only after preserving subsequent changes.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Installation](installation.md#access) covers permissions and object storage.
- [Pilot checks](../development/host-check.md#pilot-checks) cover editor verification.
