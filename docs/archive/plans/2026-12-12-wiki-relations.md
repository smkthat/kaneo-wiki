---
title: "Compact Wiki links and tree controls"
description: "Original plan for Wiki links, the page tree and the resize handle."
status: ARCHIVED
version: "1.1.2"
date: "2026-12-13"
reason: "Archive the original decisions and point to current usage and verification guides."
tags: [technical, wiki, plugins]
---

# Compact Wiki links and tree controls

> Historical record. See the [user guide](../../user/editor.md#navigation-and-links).

This plan records the approved changes to the local plugin, with existing data preserved.

## Approved scope

- The `+` button in the task card opens a single input row without a visible label.
  Linking a task or canceling closes the row.
- Related documents appear in a separate section without a card. Users can add and
  remove links with a name and URL. Internal links open in the current tab and external
  links open in a new tab. Inline links are preserved.
- A button collapses or expands all levels of the page tree on desktop and in the drawer.
- The resize handle is 3 px wide and vertically centered. Its hit area remains 20 px wide.

## Implementation

- [x] `domain/document-links.ts`, `contracts.ts`, `migrations/003_document_links.sql`,
  and `server/store/document-links.ts` store up to 100 links per page, scoped by
  workspace, project, and page. They accept safe HTTP(S) and root-relative URLs without
  credentials. Deleting a page cascades to its links.
- [x] `server/routes/wiki.ts` and `server/openapi.ts` add GET, POST, and DELETE routes
  for document links, with existing project guards, validation, and OpenAPI
  documentation.
- [x] `server/storage/archive.ts` includes links in the exported Markdown and manifest
  without fetching external documents.
- [x] `web/page-relations.tsx`, `web/page-documents.tsx`, `web/wiki-panel-controls.tsx`,
  and `web/page-assets.tsx` provide compact add controls with accessible labels. The
  attachment card’s header contains the `+` button, freeing the bottom of the card.
- [x] `web/wiki-sidebar.tsx` and `web/page-tree.ts` share collapsed branch state and
  toggle all branches without recreating the tree.
- [x] `web/translations.ts`, `web/wiki-panel.css`, and `web/wiki-shell.css` provide
  translations and consistent styling.

## Verification and risks

- [x] Tests cover URLs, access scopes, duplicates, reads and writes, trash, cascading
  deletion, and export. Integration tests use an isolated PostgreSQL schema with a
  randomly generated name.
- [x] Nested branch collapse tests, targeted Biome checks, type checking, and build.
- [x] Browser checks with the actual components in desktop and mobile layouts.
- [x] Verified the new SQL migration, applied it only to the local Wiki database,
  installed the package in the local pilot, and checked its health endpoint. This
  verification excluded committing and pushing.

The verification run passed 53 tests.

## Related documents

- [README](../../README.md) covers building and operating the plugin.
