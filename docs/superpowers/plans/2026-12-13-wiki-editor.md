---
title: "Wiki editor implementation plan"
description: "Delivery order, integration contracts and review checks for the collaborative editor."
status: IN_PROGRESS
version: "1.1.0"
date: "2026-12-13"
reason: "Record merged editor milestones and the remaining review and pilot checks."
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
- [ ] WIKI-11 — Persist anchored threads and proposals in dedicated review
  routes. Keep proposed edits separate from published data. Test grouped
  decisions, stale proposals, overlaps, replies, resolution and permissions.
- [ ] WIKI-12 — Rehearse on the restored copy, install the package on the
  local pilot, exercise two independent sessions and inspect screenshots
  on desktop and mobile. Verify prior data and compare the deployed package
  against the reviewed commit.

Checked items have merged into develop. WIKI-11 and WIKI-12 remain open
until review and final pilot verification are complete.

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
