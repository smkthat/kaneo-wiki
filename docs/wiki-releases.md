---
title: "Wiki versioning and release proposal"
description: "Proposed release decisions, evidence and upgrade checks for the Kaneo Wiki package."
status: PROPOSED
version: "0.1.0"
date: "2026-12-13"
reason: "Define how to promote a reviewed pilot build to a traceable release."
tags: [plan, wiki, plugins]
---

# Wiki versioning and release proposal

This proposal covers `@local/kaneo-wiki` in the private plugin repository.
It leaves the current build, deployment and CI workflows unchanged.
The [changelog](../CHANGELOG.md) records delivered work. Planned features
belong on the Kaneo board.

## First release

Keep **0.3.0** as the pilot baseline. Two local archives use that number
and contain different user card layouts. The final pilot includes the
avatar update from [PR #18](https://github.com/smkthat/kaneo-plugins/pull/18).
Keep the historical build numbers and leave those builds untagged.

Target **0.3.1** for the first tagged release if the only changes are the
following packaging and upgrade fixes. If a feature ships first, use
**0.4.0** instead. Documentation alone does not require a package bump.

- Generate the packaged OpenAPI document's `info.version` from the plugin
  manifest. [The generator](../plugins/wiki/src/server/openapi.ts) currently
  reports `0.1.0`. Keep the OpenAPI specification version separate.
- Bundle the [migration runner](../plugins/wiki/scripts/migrate.mjs) with
  its `pg` dependency so the same package supports installation and upgrades.
  The current archive includes the SQL files alone. Until then, use the
  matching source checkout and frozen dependencies as described in the
  [upgrade guide](../README.md#upgrade-an-existing-pilot).
- Rehearse a clean install and an upgrade from 0.3.0 using the exact
  distribution files. Verify a pre-existing page, an attachment, history,
  collaboration, permissions and project card defaults.

## Version decisions

Read the plugin version from [package.json](../plugins/wiki/package.json).
Use independent tags such as `wiki-v0.3.1` so other plugins can ship on
their own schedules. Keep document revisions, SQL migration numbers,
Kaneo compatibility and Plugin API v1 independent of the plugin version.

Apply [Semantic Versioning](https://semver.org/spec/v2.0.0.html) with the
following explicit convention during initial development.

| Change | Before 1.0 | From 1.0 |
| --- | --- | --- |
| Compatible defect or packaging fix | 0.3.0 → 0.3.1 | 1.2.0 → 1.2.1 |
| Compatible feature or optional setting | 0.3.0 → 0.4.0 | 1.2.0 → 1.3.0 |
| Incompatible change | 0.3.0 → 0.4.0 | 1.2.0 → 2.0.0 |
| Documentation, tests or internal cleanup only | Keep version | Keep version |

Choose the largest applicable bump across all pending changes. Call out
incompatible changes explicitly under **Breaking changes** and include a
migration example. An additive SQL migration can accompany a compatible
feature. Removing support for an existing Markdown directive, changing a
required HTTP field or dropping a supported host is a compatibility change.

Move to **1.0.0** when the team can commit to supporting a documented
host range, HTTP API, configuration, stored Markdown and export formats,
and a tested upgrade and recovery path. The current pilot targets the
[pinned host build](../README.md#build). The host's internal `2.50.0`
version alone is insufficient to identify a compatible installation.

## Everyday workflow

1. In each user-visible PR, add a short English entry under
   [Unreleased](../CHANGELOG.md#unreleased). Replace the empty placeholder
   with the first entry. Group related commits by outcome using
   [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) categories.
   Link the PR and state any upgrade action. For example, the entry for
   [PR #18](https://github.com/smkthat/kaneo-plugins/pull/18) could read
   “Administrators can set default card fields for a project. Apply
   migration 007 before enabling shared defaults.”
2. Test feature branches as disposable pilots identified by commit SHA.
   For a candidate shared with testers, assign a unique version such as
   `0.4.0-rc.1`. Record the commit and artifact checksum. Use `rc.2` if
   the candidate changes.
3. Merge reviewed changes into `develop`. Release on demand when a feature
   is ready for users or an urgent fix is needed. Open a release PR to
   `develop`. Bump the package once, update install examples and move
   pending entries into a versioned section. Leave a fresh **Unreleased**
   section. Use the actual release date and link the changes since the
   previous Wiki tag. For the first release, summarize the pilot features
   and link to the full history and the upgrade from 0.3.0.

If `develop` already contains unrelated features, cut an urgent patch from
the last published Wiki tag. Review it on a temporary release branch, run
the same checklist and bring the fix and changelog back to `develop`.

## Release checklist

- [ ] Select the reviewed release commit. Confirm that package
  version, changelog heading, OpenAPI metadata and intended tag agree.
- [ ] Run the [build checks](../README.md#build) with a frozen lockfile,
  PostgreSQL and disposable S3 storage. Check skipped tests. The current
  [workflow](../.github/workflows/wiki.yml) provisions PostgreSQL only.
- [ ] Pack once from that commit. Verify the archive contents, install it
  on the pilot and run the [pilot checks](wiki-editor.md#pilot-checks).
  Rehearse migrations and recovery on restored data before upgrading.
- [ ] After approval, tag that exact commit and create a private GitHub
  Release. Attach the tested `.tgz` and `SHA256SUMS`. Copy the matching
  changelog section and include the commit, tested Kaneo build, required
  migrations and rollback instructions.
- [ ] Download the published archive and verify its checksum. Record the
  release link in Kaneo. Keep deployment to each installation separate.

Keep published tags and assets immutable. If a release is faulty, warn
operators, follow the [rollback instructions](../README.md#upgrade-an-existing-pilot)
and publish a corrected version. Preserve edits made after the backup.

## Automation after approval

Start with the existing checks and a manual release PR. A later GitHub
Actions workflow could validate versions, build and hash the artifact,
and prepare draft notes. Require explicit approval before publication.
Keep routine push and pull request jobs read-only.

## Related documents

- [Project guide](../README.md) covers the host, packaging and local pilot.
- [Wiki changelog](../CHANGELOG.md) contains the change history.
- [Legacy migration guide](../ops/migration.md) covers imports from the fork.
