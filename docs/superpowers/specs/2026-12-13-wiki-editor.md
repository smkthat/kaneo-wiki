---
title: "Collaborative Wiki editor"
description: "Owner decisions and acceptance criteria for the Wiki plugin."
status: APPROVED_SCOPE
version: "1.0.3"
date: "2026-12-13"
reason: "Link the WIKI-18 design for viewer-specific entity card settings."
tags: [concept, wiki, plugins]
---

# Collaborative Wiki editor

This specification defines the behavior of Wiki pages in the original Kaneo
plugin host. It covers the author, reviewer, reader and administrator workflows.
The local WIKI board tracks delivery. WIKI-2 records the owner's decisions.

## Editing a page

A page has one title. Offer headings H2 through H6 and preserve existing H1
blocks. Keep the tree, table of contents, related materials, keyboard navigation
and mobile drawer. Show a sticky formatting toolbar, a selection bubble and
insertion controls next to the active block. Support the plus button, backslash
and slash, keyboard selection, block conversion, dragging and an accessible
move alternative. Match Kaneo controls, typography, spacing and theme tokens.

Expose the useful open editor features in coherent groups. Include marks, text
styles, alignment, lists, tables, code, math, images, files, embeds, emoji,
collapsed sections, document navigation, search and writing aids. Preserve
selection when interacting with menus. Support narrow screens and both themes.

Each page, task, project and user reference supports a mention, inline node,
mark on custom text and block card. Show live details and use the native task
view for changes. Search pages and tasks in the current project. Search
projects and users within the accessible workspace. Check the viewing user's
access when resolving details. Display an unavailable state after access loss.
Render safe local media immediately. Show the domain before a click loads an
external resource.

## Persistence and collaboration

Every block must survive a round trip through editable Markdown. Use Wiki
directives for content that standard Markdown cannot express. Keep original
source for unmodified documents, including legacy content. Preserve import,
search, attachment references and ZIP export. Reject unsafe or invalid input
without silently discarding data.

A single package runs inside the existing Kaneo process. Use guarded HTTP
routes for concurrent editing, presence, selections and reconnect. Readers
see autosaves. An editor can undo their own edits independently. Never replace
someone else's edits when a stale tab reconnects, a source edit conflicts or a
revision is restored. Show connection state and preserve pending edits.

## Review and history

Users who can update tasks may edit, comment, suggest and review. Project
readers without these permissions have read-only access. Administrators control
access through Kaneo and can restore previous versions. Check project access
and plugin enablement on the server for every operation.

Suggestions stay out of reader content until accepted. Support insertion,
deletion, replacement, marks, attribute changes, block splits, indentation and
outdent. Show authors, dates, targeted and grouped review decisions. Support
overlapping discussion threads anchored to ranges, nodes or the document,
replies, mentions, resolution, editing and deletion. Keep discussions available
when the target is removed.

Previewing a revision never changes the document. Compare any two snapshots,
including formatting, title and materials. Restore as a new revision guarded by
the reviewed head. Keep files as long as snapshots need them. Restore attachment
membership, manual task links and related documents alongside content. Older
snapshots with no material history must clearly identify that limitation and
preserve current materials. Preserve discussions across restores.

## Delivery

Use English for code, documentation, commits and PRs. Localize the
[interface](../../wiki-editor.md#interface-language) in English and Russian
through the host. A language change must preserve unsaved edits and must
never create a revision.
Use Russian for project tasks and progress notes in Kaneo. Preserve the
original language of user-authored data. Review milestone branches
and merge substantial changes through PRs into develop. Verify on the local
pilot after a backup and rehearsal. The tracking instance is separate.

## Related documents

- [Card display design](2026-12-13-wiki-card-display-design.md) covers WIKI-18.
- [Project guide](../../../README.md) covers installation and operation.
- [Implementation plan](../plans/2026-12-13-wiki-editor.md) maps milestones to checks.
- [Kaneo plugin guide](https://kaneo.app/docs/core/plugins/writing-plugins)
  defines the host contract.
- [Compare](https://tiptap.dev/docs/compare/getting-started/overview),
  [Tracked Changes](https://tiptap.dev/docs/tracked-changes/getting-started/overview)
  and [Comments](https://tiptap.dev/docs/comments/getting-started/overview) provide
  behavior references for independent implementations.
