---
title: "Wiki versioning and releases"
description: "Choose a version, rehearse a release and verify the published Wiki plugin."
status: ACTIVE
version: "1.0.1"
date: "2026-12-13"
reason: "Require a local packed host check and keep release evidence independent of a private tracker."
tags: [technical, wiki, plugins]
---

# Wiki versioning and releases

This guide covers `@local/kaneo-wiki` in the private plugin repository.
The repository owner's merge of a **release PR** into `develop` approves
publication. Ordinary merges, direct pushes and manual runs run checks only.
Installation on a pilot or another host is a separate operator action.

## First release

The last historical pilot is **0.3.0**. Its two local builds have different
user card layouts. Use the [final pilot commit](https://github.com/smkthat/kaneo-plugins/commit/8ca49fb3e1f0729aa9f06924f21551ef9986a8a9)
as the initial migration baseline. Leave historical pilots untagged.
Target **0.3.1** for the packaging fixes, or **0.4.0** if a feature ships
first. Keep the current package version until the release PR.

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

## Prepare a release

1. Add an English entry to [Unreleased](../CHANGELOG.md#unreleased) in
   each user-visible PR. Group changes by outcome using
   [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) categories.
   Link the PR and describe any operator action.
2. When changes are ready, branch from `develop` using
   `release/wiki-<ticket>-vX.Y.Z`, for example `release/wiki-31-v0.3.1`.
   Use a numeric work item reference. Increase the plugin manifest
   version once and update installation examples. Keep earlier builds
   identifiable by commit and checksum. Reserve `-rc.1`, `-rc.2` and so on
   for separately identified test candidates. Automatic publication accepts
   stable versions only.
3. Move pending changes into the first versioned section. Use the actual
   release date. Keep the empty marker and the three operator headings
   shown below. Include at least one change and a link to the previous tag
   comparison once a tag exists. Use absolute links in release notes.
   For the first release include a short overview of the pilot features.
4. Open the PR into `develop`. Review the dry run in **Wiki checks** and
   download the candidate artifact. Run the
   [packed host check](wiki-host-check.md#verify-the-package) and
   [pilot checks](wiki-editor.md#pilot-checks)
   on an isolated installation, including permissions and attachment access.
   Record the results in the PR. Only the owner should merge when ready to
   publish. Use a merge commit or squash merge.

```markdown
## Unreleased

_No pending changes._

## 0.3.1 - 2026-12-14

### Fixed

- The OpenAPI document reports the installed plugin version.

### Compatibility

Tested with usekaneo/kaneo@91e5d74fee1be5693c86c91e1328d32a2369b928.

### Upgrade

No new SQL migrations since 0.3.0. Run the packaged migrator.

### Rollback

Restore the previous package, configuration, databases and object backup.
```

If `develop` contains unrelated features, prepare an urgent patch from
the last Wiki tag on a separate maintenance branch. Automatic publication
only targets `develop`. Review the maintenance release separately and
bring the fix and changelog back to `develop`.

## Rehearse without publishing

Use **Actions → Wiki checks → Run workflow** on the branch under review.
The manual run always skips publication. The summary shows the commit,
version, SHA-256 and notes. Manual runs and PR checks keep the artifact
for seven days.
For ordinary branches, the preview shows Unreleased changes.

For local verification use a full checkout with tags, Node.js and pnpm
as specified in the [build guide](../README.md#build). From the root, run

```bash
pnpm install --frozen-lockfile
pnpm build
node --test ops/wiki-release.test.mjs
pnpm --filter @local/kaneo-wiki pack --pack-destination "$PWD/output/wiki-release"
node ops/wiki-release.mjs --dry-run
```

The preview writes the archive, `SHA256SUMS` and `notes.md` under
`output/wiki-release/`. It requires no GitHub credentials. Local preview
alone does not exercise GitHub writes or database recovery.

## Checks and publication

The [workflow](../.github/workflows/wiki.yml) builds, checks types, lints
and tests with isolated PostgreSQL 16 and a Moto S3 service. The pilot
continues to use MinIO. The workflow packs once per run.
[Release preparation](../ops/wiki-release.mjs) verifies the packed manifest
and OpenAPI version. Release PRs also require a matching branch version,
a version increase and a dated changelog section with operator notes.

The [upgrade check](../ops/check-wiki-upgrade.mjs) extracts the archive into
a temporary directory. It uses disposable databases for a fresh install,
an upgrade from the previous Wiki tag or pilot, repeat migrations and
backup restoration. It checks SQL checksums, page history, file metadata,
task links, collaboration state and project defaults. This rehearsal uses
synthetic records. Back up real objects and rehearse the host upgrade
separately before deploying.

Only a merged release PR triggers the publication path. The
`pull_request.closed` run checks the event against the GitHub API by PR
number, source repository, owner, branch and merge SHA. The regular push
run has no publication path, even if its SHA matches a previous release.
A separate [publisher](../ops/publish-wiki.mjs) receives the checked files
by artifact ID. Only this job has `contents: write` on `GITHUB_TOKEN`.
It runs no code from the package. Runs for a version are serialized.

The publisher creates a draft for `wiki-vX.Y.Z` at that SHA, attaches the
archive and checksums, verifies both downloads and publishes. It checks
the tag and files again after publication. Link the release from the PR.
No npm publishing or deployment runs in this workflow.

## Verify a download

Download both assets from the corresponding private GitHub Release into
one clean directory. On Linux, run the following there and expect
`local-kaneo-wiki-X.Y.Z.tgz: OK`. On macOS use `shasum -a 256 -c SHA256SUMS`.

```bash
sha256sum -c SHA256SUMS
```

Use the verified file for the [host upgrade](../README.md#upgrade-an-existing-pilot).

## Recover a failed run

- If checks fail, inspect the logs and correct the cause before publishing.
  A manual workflow run only previews the result.
- If an upload stops, rerun the **failed jobs** on the original merge run while
  the artifact is available. The publisher checks the draft commit, notes
  and existing bytes, then uploads missing files. It can replace an empty
  GitHub `starter` left by an interrupted upload in that draft. An identical
  published release is verified without changes.
- A different tag target, changed file or inconsistent draft stops the run.
  Inspect the draft and original artifact before retrying. Never move a
  published tag or replace an asset. For a faulty published build, notify
  operators, preserve later edits, follow the
  [rollback instructions](../README.md#upgrade-an-existing-pilot) and
  prepare a corrected version.

## Related documents

- [Project guide](../README.md) covers the host, packaging and local pilot.
- [Wiki changelog](../CHANGELOG.md) contains the change history.
- [Legacy migration guide](../ops/migration.md) covers imports from the fork.
