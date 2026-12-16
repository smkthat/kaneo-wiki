---
title: "How Wiki integrates with Kaneo"
description: "Host and SDK choices, UI fallbacks, persistence and collaboration limits."
status: ACTIVE
version: "1.0.1"
date: "2026-12-16"
reason: "Record the checklist fallback, its regression checks and when to remove it."
tags: [technical, wiki, plugins]
---

# How Wiki integrates with Kaneo

Wiki runs inside the existing Kaneo process through Plugin API v1. The
[server](../../plugins/wiki/src/server.ts) registers routes, events and
cleanup. The [web entry point](../../plugins/wiki/src/web.tsx) contributes
navigation, task links and settings. This keeps installation to one package
and gives it the host process's privileges. Review every build before
installing it.

## Host and UI dependencies

The [supported host](../development/setup.md#compatibility) determines which
modules the plugin can share with Kaneo. The build uses
the [vendored SDK](../../vendor/kaneo-sdk/UPSTREAM.md) because npm did not carry
the SDK for the target revision. The bundle includes Tiptap 3.32.0 and the
[editor source](../../vendor/kaneo-editor/UPSTREAM.md) and uses the host’s
standard React and TanStack Query. Wiki gets buttons, inputs, loading
indicators, and other available components from `@kaneo/plugin-sdk/ui`.
Menus, selection lists, editor tabs, and dialogs use the same Base UI
version and theme tokens as the target Kaneo build. Field sorting uses
the same dnd-kit packages as the board. The SDK has no board card export.
Wiki adapts the host's card styling and reads only the priority icon style
from the browser's `user-preferences` entry. It falls back to marks.

Keep that preference read in the [adapter](../../plugins/wiki/src/web/cards/personal.ts).
Replace it when the public SDK exposes priority icon style. Run the
[preference tests](../../plugins/wiki/tests/card-preferences.test.ts) for
classic icons and malformed storage, then check both styles on task cards.
If the SDK adds a board card, compare permission filtering, keyboard
interaction and project-specific layouts before replacing the local view.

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

Kaneo supplies identity, workspace membership, permissions and live task
details. Wiki stores pages, collaboration state, comments, suggestions and
revision materials in its own PostgreSQL database. The dedicated database
keeps plugin migrations separate from host migrations. Operators must
[back up databases and files together](../operations/installation.md#upgrade-an-existing-pilot).
A revision can still refer to files that no longer appear on the current page.

Routes below are relative to `/api/plugins/wiki`. When calling
`POST /projects/{projectId}/exports`, use the optional
`mode` field. The default `page` mode preserves the existing contract.
The `attachments` mode requires `pageId` and exports only files from that
page. Both modes use the same access checks and export limits.

## Operating limits

The plugin exchanges Yjs updates and state vectors through authenticated
HTTP POST requests. Under `/projects/{projectId}/pages/{pageId}`, editors
open a session at `/sync/open` and exchange updates at `/sync`. PostgreSQL
stores the collaborative state, readable Markdown and revision together.
There is no separate socket server.

- Local changes schedule a sync within about 400 ms. Idle editors poll about
  every 550 ms with peers, 1.2 seconds alone or 5 seconds in a hidden tab.
  Retry delays grow to 15 seconds. Active readers poll roughly every
  1.5 seconds. The closed review panel requests counts and anchor positions
  every 25 seconds. Opening it loads discussions and proposals. Every eight
  seconds it checks their change markers and refreshes affected lists.
  Page revisions also refresh mapped discussions and the lists of linked
  materials. These intervals exclude network time and browser throttling.
- Presence is temporary and local to one Kaneo process. It expires after
  20 seconds without updates and tracks up to 64 clients per session and
  512 active sessions. A restart clears presence.
- A title takes 1–300 characters. The Markdown body, including directives,
  allows 200,000 characters. Sync requests allow 1,600,000 bytes, including
  up to 1,500,000 base64 characters per update. Stored collaborative state
  is limited to 4,000,000 bytes and its state vector to 48,000 bytes.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Host checks](../development/host-check.md) exercise a packed plugin.
- [Dependency licensing](../development/licensing.md) covers bundled code and fonts.
- [User guide](../user/editor.md#live-editing-and-recovery) covers draft recovery.
- [Operations](../operations/installation.md#access) describes authorization and storage.
