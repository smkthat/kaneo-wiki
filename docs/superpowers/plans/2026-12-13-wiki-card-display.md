---
title: "Wiki card display implementation"
description: "Delivery steps and acceptance gates for WIKI-18."
status: IN_REVIEW
version: "1.0.0"
date: "2026-12-13"
reason: "Implement the approved sortable field design in the plugin."
tags: [plan, wiki, plugins]
---

# Wiki card display implementation plan

> Use Superpowers subagent-driven development or executing plans for the
> independent tasks below. Run the integration gate after they converge.

**Goal** — let each reader arrange four types of live cards without editing
an article. Workspace administrators with project access control the
initial presentation.

**Architecture** — one shared field model, scoped React preferences, a
protected versioned PostgreSQL resource and the existing entity provider.

**Tech stack** — TypeScript, React, Kaneo SDK, Base UI, dnd-kit, React Query,
Hono and PostgreSQL. All source paths below start in `plugins/wiki`.

**Spec** — [approved card design](../specs/2026-12-13-wiki-card-display-design.md).

## Global constraints

- No core changes. Preserve Markdown, Yjs, history, reviews and exports.
- Use English and Russian, both themes, keyboard and touch interaction.
- Keep personal settings browser-local by user, workspace and project.
- Check every read against project access. Require settings management to save.
- Show a maximum of two labels and two nonempty custom fields per card.

## Review focus

- Concurrent first writes must yield one winner.
- Hidden fields retain positions across reloads and project changes.
- A revoked permission must remove cached details, including overflow.
- Touch scrolling outside the 44 px grip must leave the order intact.
- Leaving a dirty administrator view must preserve the draft unless confirmed.

## Tasks

### 1. Preferences and routes

- [x] Pin malformed IDs, a stale save and concurrent first writes in tests.
- [x] Define `CardKind`, `CardPreferences` and `CardDefaults` in
  `src/card-preferences.ts`. Validate input in `src/server/routes`.
- [x] Add a migration and store for project defaults. GET
  `/projects/:projectId/card-defaults` returns partial defaults by kind.
  PUT to the kind path accepts an expected version and validated preferences.
- [x] Check access and conflict paths before integrating the UI.

### 2. Live entities

- [x] Pin filtered task data, overflow, custom field formats and denied reads.
- [x] Extend `src/web/editor/entities/data.ts` and `views.tsx` with
  scoped data loading and a shared renderer for preview and article.
- [x] Check repeated references, deferred text, no-priority and empty states.

### 3. Settings and navigation

- [x] Test independent overrides, scoped storage, movement and keyboard order.
- [x] Implement the preference provider in `src/web/cards/preferences.tsx`
  and settings, preview and personal menu in `src/web/cards`.
- [x] Connect `src/web/wiki-page.tsx`, sidebar, toolbar and workspace panel.
  Preserve focus, scroll and pending editor work on return.
- [x] Check personal and administrator flows across users and projects.

### 4. Integration and delivery

- [x] Review the combined diff against the design, run targeted suites, then
  `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build`.
- [x] Rehearse the migration and back up the pilot before package installation.
- [x] Check the installed plugin, mobile and desktop, existing content,
  role boundaries, conflicts and data freshness. Publish a PR to develop.

## Related documents

- [Plugin guide](../../../README.md#upgrade-an-existing-pilot) covers upgrades.
- [Card specification](../specs/2026-12-13-wiki-card-display-design.md)
  defines the rendering and permission rules.
