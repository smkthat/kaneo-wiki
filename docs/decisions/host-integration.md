---
title: "How Wiki integrates with Kaneo"
description: "Host and SDK choices, UI fallbacks, persistence and collaboration limits."
status: ACTIVE
version: "1.0.3"
date: "2026-12-16"
reason: "Document export scope, concurrency and synchronization limits."
tags: [technical, wiki, plugins]
---

# How Wiki integrates with Kaneo

Wiki runs as one package inside Kaneo through Plugin API v1. Review each
build before installation because it inherits the host process's privileges.
The [server](../../plugins/wiki/src/server.ts) registers routes, events and
cleanup. The [web entry point](../../plugins/wiki/src/web.tsx) adds navigation,
task links and settings.

## Host and UI dependencies

The [supported host](../development/setup.md#compatibility) supplies
[React, React DOM and TanStack Query][shared].
Wiki bundles Tiptap 3.32.0 and the [Kaneo editor](../../vendor/kaneo-editor/UPSTREAM.md).
The build uses the [vendored SDK](../../vendor/kaneo-sdk/UPSTREAM.md) because npm
lacked this revision.

Buttons, inputs and loading indicators come from `@kaneo/plugin-sdk/ui`.
Menus, selection lists, editor tabs and dialogs use Kaneo's Base UI version
and theme tokens. Field sorting uses the board's dnd-kit packages.

### Task cards

The SDK has no board card export. Wiki adapts the host styling. If the SDK
adds a card, compare permission filtering, keyboard interaction and project
layouts before switching.

The [adapter](../../plugins/wiki/src/web/cards/personal.ts) reads only the
priority icon style from `user-preferences` and defaults to marks. Replace
this read when the SDK exposes the setting. Run the
[preference tests](../../plugins/wiki/tests/card-preferences.test.ts) for
classic icons and malformed storage, then check both styles on task cards.

### Checklist compatibility

The [pinned SDK](../development/setup.md#compatibility) does not export a checkbox.
Wiki bundles [Kaneo's Base UI checkbox](../../plugins/wiki/src/web/editor/kaneo-checkbox.tsx)
with the original classes. The [task item view](../../plugins/wiki/src/web/editor/task-item.tsx)
uses Wiki translations. The host strikes all paragraphs under a completed item, so
[Wiki's styles](../../plugins/wiki/src/web/editor/wiki-editor.css) clear that decoration
on the label of an open subitem.

Switch to the host component when the SDK exports it. Remove the style override
when the host handles nested states independently. Run the
[editor tests](../../plugins/wiki/tests/wiki-editor-view.test.tsx) and repeat the
[checklist checks](../development/host-check.md#pilot-checks) in English and Russian.

## Data ownership

Kaneo supplies identity, workspace membership, permissions and live task data.
Wiki stores pages, collaboration state, comments, suggestions and revision
materials in a separate PostgreSQL database with its own migrations.
[Back up databases and files together](../operations/maintenance.md#upgrade-an-existing-pilot).
A revision can still refer to files that no longer appear on the current page.

### ZIP exports

`POST /api/plugins/wiki/projects/{projectId}/exports` requires project read access
and [object storage](../operations/maintenance.md#storage). The
[export route](../../plugins/wiki/src/server/storage/routes.ts) allows one export
at a time per process. Concurrent requests return HTTP 429.

- `mode: "page"` (default) includes Markdown, a manifest and referenced files.
  Supply `pageId` for one page. Omitting it exports all active pages in the project.
- `mode: "attachments"` requires `pageId` and includes only that page's attachments,
  even those without a link in its text. An empty list returns HTTP 400.

The [archive builder](../../plugins/wiki/src/server/storage/archive.ts) accepts
up to 1,200 pages, 256 files and 32 MiB of input. Check `skipped` in the
response for unavailable files and files over 5 MiB.

## Operating limits

Under `/api/plugins/wiki/projects/{projectId}/pages/{pageId}`, editors open
a session at `/sync/open` and exchange Yjs updates and state vectors at `/sync`.
Both routes use authenticated HTTP POST. PostgreSQL stores the collaborative
state, readable Markdown and revision together. No socket server is required.

| Activity | Interval, excluding network delays and browser throttling |
| --- | --- |
| [Editor](../../plugins/wiki/src/web/live/session.ts) | Sync within 400 ms of a local change when idle. Send pending edits 350 ms after a successful exchange. Retry delays grow to 15 s. |
| Idle editor | 550 ms with peers, 1.2 s alone, 5 s in a hidden tab. |
| Active reader | 1.5 s. |
| [Closed review panel](../../plugins/wiki/src/web/review/data.ts) | Fetch counts and anchor positions every 25 s. |
| Open review panel | Load discussions and suggestions. Check for changes every 8 s and refresh affected lists. |

Page revisions also refresh mapped discussions and linked materials.
[Presence](../../plugins/wiki/src/server/collaboration/presence.ts) tracks up to
64 clients per session and 512 sessions per process. It expires after 20 seconds
without updates and clears on restart.

| Data | Limit |
| --- | --- |
| Trimmed title | 1–300 characters. |
| Markdown including directives | 200,000 characters. |
| `/sync/open` and `/sync` bodies | 1,024 and 1,600,000 bytes respectively. |
| [Base64 input](../../plugins/wiki/src/server/collaboration/protocol.ts) | 1,500,000 characters per update and 64,000 per state vector. |
| [Stored Yjs data](../../plugins/wiki/src/server/collaboration/document.ts) | 4,000,000 bytes for the document and 48,000 for its state vector. |

## Related documents

[Documentation index](../README.md) · [Host checks](../development/host-check.md) ·
[Bundled licenses](../development/licensing.md) ·
[Draft recovery](../user/editor.md#live-editing-and-recovery) ·
[Access](../operations/maintenance.md#access)

[shared]: ../../vendor/kaneo-sdk/packages/plugin-sdk/src/shared-modules.ts
