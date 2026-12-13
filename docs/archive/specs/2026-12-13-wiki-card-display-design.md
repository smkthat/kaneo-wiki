---
title: "Wiki card display preferences"
description: "Interaction and acceptance criteria for user and project card settings."
status: ARCHIVED
version: "1.2.1"
date: "2026-12-13"
reason: "Archive the original decisions and point to current usage and verification guides."
tags: [concept, wiki, plugins]
---

# Wiki card display preferences

> Historical record. For current behavior, see the [user guide](../../user/editor.md#card-display).

This design lets readers choose which details appear on task, project, page and
user cards in Wiki. Administrators can set the initial view for a project.
The same article can serve a reader scanning deadlines and an editor tracking
progress. Neither needs to change the shared document.

This design covers block cards. The behavior of mentions, links, inline
references and marks stays as defined by the
[editor specification](2026-12-13-wiki-editor.md#editing-a-page).
Deleted pages are outside this design.

## Approaches

- A fixed layout would be easy to maintain but would add the same detail to
  every article and every reader.
- **Selected** — personal preferences by entity type and project, with project
  defaults. A single set of controls governs all matching cards in the project.
  Personal choices follow Kaneo's browser-local model.
- Per-block author settings would give authors a consistent presentation across
  readers, at the cost of schema, Markdown and history changes. They are out
  of scope.

The selected entry points, four entity types, compact description control,
limit on visible chips and read-only interactions reflect the owner's choices.
The owner approved the mockup and interaction rules on 13 December 2026.

## Where settings live

1. Place a labeled gear button next to the project picker in Wiki. It opens
   a full settings page for that project's Wiki. Also link to it from the
   Wiki panel in **Settings → Workspace → Plugins**. That entry only receives
   a workspace ID, so offer a picker limited to accessible projects.
2. Use Kaneo's settings layout with a back action, sidebar, breadcrumb,
   grouped rows and a live card preview. **Personal → Card display** is
   available to readers. **Project → Card defaults** is for administrators.
   Show only implemented sections. Back restores the article and scroll
   position. Respect the existing unsaved work guard.
3. Put a **Card display** icon in the article toolbar. It opens a compact
   personal popover modeled on the board's Display menu. Use the same
   preferences, type picker, field descriptors, reset behavior and preview
   renderer. Include a link to full settings for the selected type.
4. Use a sheet for narrow screens. Keep controls keyboard accessible, restore
   focus on close and give the innermost open panel first use of Escape.
   Support English and Russian, both themes, long translations and icon
   labels available to assistive technology.

The pilot host defines the project settings tree internally. Use published
plugin contributions only. Leave Kaneo's own settings sidebar and routes
untouched.

## Ownership and persistence

- Resolve each field independently in this order — personal override, project
  default, Wiki default. Read the settings of the project containing the
  article, including when a card points to another project.
- Personal controls apply immediately. Store a versioned set of overrides in
  the browser, isolated by user, workspace and project under a Wiki key.
  A choice equal to the current inherited value removes that override.
  Later changes to defaults affect inherited fields only. Reset removes all
  overrides of the current type. Offer an explicit return to inheritance even
  when a stored choice happens to match a newly changed default.
- Mirror personal changes between tabs on the same origin. On unavailable
  storage, keep session changes in memory and explain the limitation.
  Malformed values fall back safely. Never write to Kaneo's preferences.
- Store shared defaults through protected plugin routes in the existing Wiki
  PostgreSQL database. Use one row per workspace, project and entity type.
  Update only if the expected version matches, including on reset. Use a
  unique constraint for the first write. The SDK key/value store alone
  cannot reject stale writes atomically. Require project read access to
  fetch defaults.
  Require that access and workspace settings management to save or reset.
  Derive identity and workspace from the authenticated request. Scope all
  reads, writes and query keys accordingly.
- Preview project changes as a reader without overrides. Require an explicit
  save. Reset stages the built-in defaults for this type. Warn on leaving
  with unsaved edits. Reject stale saves, keep the draft on failure and
  provide reload or retry. Refresh defaults after a successful save, on
  mount and on window focus. Never overwrite defaults on a failed read.
- Persist only settings and field IDs. Keep document content, entity values,
  user details and rendered previews out of preferences. Presentation changes
  must leave Markdown, Yjs, undo, revisions, reviews and ZIP exports untouched.

## Card content

Every available card has a title or name and an identifying icon or avatar.
Hide absent or inaccessible values without blank rows. Preserve meaningful
zeros. Keep the existing unavailable placeholder after access is lost.
Truncate task titles to three lines as on the board. Preserve the full
accessible name.

### Initial field selection

- **Task** — show number, status, priority, assignee, due date, labels,
  recurrence, subtasks and checklist. Offer description, start and creation
  dates, selected custom fields and details for completed tasks.
- **Project** — show key, archive state, task count and progress. Offer a
  description. Preserve the archive indicator for archived projects.
- **Page** — show last update. Offer a text preview, revision, revision
  author and parent.
- **User** — show name, avatar or initials and role. Offer email.

### Field order

- In full settings, provide a left-hand six-dot handle like Kaneo's custom
  field rows. Support dragging by mouse or touch. Reserve a 44 px touch
  target on the handle. Swiping elsewhere scrolls the list. Keep switches
  and reset buttons independent. Scroll near the list edges, show the
  destination and update the preview during a drag. Escape and interrupted
  gestures restore the previous order.
- Tapping the handle offers moves up, down, to the start or to the end.
  Support arrow keys, Home and End on the focused handle. Restore focus
  and announce the new position. Keep the compact menu for visibility and
  link to full settings for sorting.
- Use one sequence per entity type. Keep the title, identity icon or user
  avatar, and excerpt together. Completed-task detail mode is a behavior
  setting. Move all other fields, including individual custom fields, in
  one list. A leading task number or project key and a leading assignee
  can occupy their usual header positions. When moved later, render them
  in sequence with the other details. Keep label contents alphabetical.
- Save order independently of visibility, using stable, namespaced field
  IDs. Hidden and empty fields retain their positions. Ignore unknown or
  duplicate IDs, then append newly available fields in default order.
  Start custom fields in project order. Changing a card never reorders
  project field definitions or the board.
- A drag commits on drop. Personal order follows the project until
  overridden. An administrator stages a new order until Save. Reset order
  alone restores the inherited sequence and preserves field visibility.
  The existing type reset restores both order and visibility.

### Rendering rules

- **Description** uses a compact three-way icon control for hidden, two lines
  or three lines. Default to hidden. Show the selected line count as text or
  a tooltip and accessible label. Place an ellipsized plain-text excerpt
  immediately below the title. Remove markup and avoid resolving embeds,
  loading media or exposing hidden entity attributes. Use the same control
  for project descriptions and page excerpts.
- **Labels** use colored dots, the board's alphabetical order and at most
  two visible items. **Custom fields** are individually selectable by stable
  project field ID. New fields start hidden. Ignore deleted IDs. A rename
  preserves selection. Show the first two nonempty fields in card order
  and follow Kaneo's formatting for text, number, date, boolean, dropdown
  and multiselect. Omit unchecked booleans. Each group has its own accessible
  **+N** list of remaining permitted values.
- **Task details** keep checklist and subtask counts separate. For completed
  tasks, collapse the secondary details by default and allow showing them.
  Keep number and assignee when enabled, title and completion state visible.
  Defer pull request indicators until there is an efficient authorized data
  source. Omit an unset priority.
- **Page and user details** use only fields the current viewer may read.
  Show a revision author as such because a material change can create a
  revision. Omit the parent for root pages. Email starts hidden and requires
  a permitted directory value. Use initials if no permitted avatar is
  available. Preserve the plugin's external-content policy.
- **Interactions** open the native task sheet for changes. Preserve existing
  links to pages and projects and the user details action. Keep chips
  informational. Make overflow controls siblings of the main action so
  they never open the entity or nest buttons.

## Integration boundaries

Reuse published SDK controls and host theme tokens first. Use Base UI for
missing interaction primitives. Isolate visual adaptations of the board's
priority glyph, chips, avatar and card in the plugin. Match the pilot's
typography, sizing and states. No core edits or private imports.

The temporary exception is a read-only adapter for the host's priority
icon style. Prefer an official preference once available. On the pilot,
read only the validated `priorityIconStyle` from the persisted
`user-preferences` state. Support `marks` and `classic`, with `marks` as
fallback. Recheck on mount, focus and relevant storage changes. Never send
or retain the rest of the host state. Remove the adapter when the public SDK
supplies the preference.

Use existing permission-scoped entity resolution. Request additional data
only for enabled fields on visible, authorized cards. Share in-flight reads
by scope, resource and ID. Avoid fetching an entire board or every custom
field value for the project. Request label and field values through the
host's authorized task endpoints. With at least one custom field enabled,
the pilot returns all permitted values for the individual task. Filter to
the selected IDs before caching, scope that result by the selection and
clear stale results on change. On denial remove stale details, including
overflow values and counts. Keep the rest of a readable card usable.

Use the board response for task text. If a description is deferred, request
only the first authorized chunk for an enabled excerpt. Follow the board's
limits for checklist parsing, skip fenced code and never show partial totals.
Recheck task data after closing the native sheet when supported, otherwise
on the existing focus and refresh cycle.

## Acceptance checks

- Move a due date above status and mix standard and custom fields. Verify
  the preview, article and overflow match after reload, hide and re-enable,
  order reset, and a change to project defaults. Check dragging and normal
  scrolling with touch, mouse, keyboard moves and cancellation.
- Change individual fields in the popover and verify the full page immediately
  agrees. Test personal reset, reload, two tabs, another user, another
  project, storage failure and a new device without overrides.
- Verify reader and administrator access both in the UI and by direct route.
  Test a stale admin save, a permission change and separate project defaults.
- Compare all four card types with the pilot in both languages and themes.
  Verify both priority styles, empty and long descriptions, deferred text,
  narrow screens, keyboard navigation and a completed task.
- Rename and remove custom fields, test all six field types and open both
  overflow lists. Count requests on a page with repeated references.
  Confirm no label or field details survive revocation.
- Check settings entry from both Wiki and the workspace plugin panel.
  Verify draft recovery and unchanged document data after display changes.

## Related documents

- [Implementation plan](../plans/2026-12-13-wiki-card-display.md)
  lists the delivery checks.
- [Card display guide](../../user/editor.md#card-display) covers everyday use.
- [Wiki guide](../../user/editor.md#navigation-and-links) describes current navigation.
- [Editor specification](2026-12-13-wiki-editor.md) defines entity and access rules.
- [Plugin reference](https://kaneo.app/docs/core/plugins/reference) lists supported
  settings, preferences and UI contributions.
