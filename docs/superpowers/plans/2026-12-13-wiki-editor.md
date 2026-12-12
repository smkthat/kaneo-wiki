---
title: "Wiki editor implementation plan"
description: "Delivery order, integration contracts and review checks for the collaborative editor."
status: VERIFIED_ON_LOCAL_PILOT
version: "1.2.0"
date: "2026-12-13"
reason: "Record the verified Wiki 0.2.0 build and pilot acceptance results."
tags: [technical, wiki, plugins]
---

# Wiki editor implementation plan

**Goal** — Implement the [editor specification](../specs/2026-12-13-wiki-editor.md)
in the Wiki package and exercise it on the local pilot. Use Superpowers 7.1.0
subagent-driven development, reviewed branches and PRs targeting develop.

## Constraints and review focus

Keep the original host and SDK runtime unchanged. Use project guards, the
shared React and Query modules, SDK UI, Base UI and English translations.
Keep PostgreSQL for durable state and S3 for attachment bytes. Preserve legacy
Markdown, migration checksums and import idempotence. Never use document
metadata as authorization. Check stale sessions, overlapping edits, inaccessible
references, media loading and attachment retention at each relevant gate.

## Work packages

For each item, add a focused regression scenario first, implement the behavior,
run related tests together and review the diff before integration. Paths below
are relative to `plugins/wiki` unless noted.

- [x] WIKI-13 — Translate tracked files, verify the clean English root and
  preserve a local recovery bundle. Check the private remote and default branch.
- [x] WIKI-5 — Separate edit and restore permissions in `src/server/routes/guards.ts`,
  access responses, OpenAPI and the page controls. Verify reader, editor,
  administrator and inaccessible-project requests in `tests/backend.test.ts`.
- [x] WIKI-3 — Add a schema-aware Markdown codec under `src/web/editor`.
  Preserve native Markdown where reversible, fall back to validated Wiki
  directives for unsupported structures. Test empty, legacy and hostile input,
  code inside links, changes to adjacent text and every pilot revision.
- [x] WIKI-6 — Add migration 004 and material snapshots under `src/server/store`.
  Version every membership change with its author and make restore atomic.
  Test history retention, removal, stale restores and database rollback.
- [x] WIKI-8 — Add entity nodes, marks, suggestions and cards under
  `src/web/editor/entities`. Resolve IDs with the current viewer's scope.
  Test all four kinds, visibility, role changes and navigation.
- [x] WIKI-7 — Extend `src/web/editor` with toolbar, menus, block operations,
  media and open extensions. Register one schema shared by view, edit, source
  and review. Verify keyboard interaction, paste, drop and mobile alternatives.
- [x] WIKI-9 and WIKI-4 — Use Yjs updates and state vectors over guarded HTTP.
  Store binary state in the plugin database, protect restores by generation
  and publish readable Markdown with autosaves. Replace blind draft resubmission
  in `src/web/page-form.tsx`. Test two writers, read-only refresh, reconnect,
  duplicate delivery, revocation and concurrent title changes.
- [x] WIKI-10 — Replace `src/web/page-history.tsx` with a two-revision preview,
  structural differences, material changes and explicit restore confirmation.
  Verify arbitrary pairs, stale head handling and navigation without mutation.
- [x] WIKI-11 — Persist anchored threads and proposals in dedicated review
  routes. Keep proposed edits separate from published data. Test grouped
  decisions, stale proposals, overlaps, replies, resolution and permissions.
- [x] WIKI-12 — Rehearse on the restored copy, install the package on the
  local pilot, exercise two independent sessions and inspect screenshots
  on desktop and mobile. Verify prior data and compare the deployed package
  against the reviewed commit.

## Local pilot results

On December 13, 2026, the Wiki 0.2.0 package installed on the local pilot
matched the build from `efa963d`. All files in the distribution and migration
directories matched byte for byte. The plugin runs inside Kaneo. The separate
tracking board still uses its original version.

- The build, TypeScript, Biome and whitespace checks passed. Vitest passed
  221 tests across 24 files, including PostgreSQL and S3-compatible storage.
- The migration rehearsal and the installed pilot retained 85 original pages,
  185 revisions and seven attachments. The aggregate checksum of historical
  titles and bodies matched before and after the upgrade. On a restored copy,
  all 185 revisions preserved their source on open and produced equivalent
  editor trees after a test edit, serialization and re-import.
- Chromium checks used disposable pages with an owner, an editor and a reader.
  Two writers converged after disconnect and reconnect. Undo remained local
  to the writer. Reading sessions saw autosaves and accepted proposals.
  Comments survived a transient refresh failure. A denial followed by a
  network failure kept page and review data hidden.
- Desktop and narrow viewport checks covered light and dark themes, block
  dragging, insertion, a table, attachment previews, external media consent,
  a task card, source switching, comparison and restore. These checks used
  browser viewports. Physical mobile devices and other engines were outside
  this run.

## Verification

Run the following at integration boundaries with the documented Node and pnpm
versions. Supply the test database URL for isolated PostgreSQL schemas and test
S3 configuration to include file scenarios.

```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
git diff --check
```

Expect a loadable package, no type or lint errors, passing tests and no
whitespace errors. Check the actual test counts and report skipped environments.

## Related documents

- [Editor guide](../../wiki-editor.md) lists user workflows and pilot checks.
- [Specification](../specs/2026-12-13-wiki-editor.md) defines acceptance.
- [Project guide](../../../README.md) covers the host, packaging and local pilot.
