---
title: "Wiki versioning and releases"
description: "Choose a version, rehearse a release and verify the published Wiki plugin."
status: ACTIVE
version: "1.2.0"
date: "2026-12-15"
reason: "Document how the release script selects the migration baseline and checks a candidate."
tags: [technical, wiki, plugins]
---

# Wiki versioning and releases

This guide covers GitHub Releases for `@local/kaneo-wiki`.
The repository owner's merge of a **release PR** into `develop` approves
publication. Ordinary merges and manual checks never publish. Direct
pushes do not trigger this workflow.
Installation on a pilot or another host is a separate operator action.

## Migration baseline

The [release script](../../ops/wiki-release.mjs) compares the candidate with
the highest stable `wiki-v*` tag other than the candidate. Without one it uses the
[pilot commit][baseline] (`8ca49fb`, version `0.3.0`). Migrations 001–007
are part of that baseline. Keep the commit and tags available in the checkout
and preserve the original SQL files. See [repository publication](publication.md)
before moving the repository or changing its history.

## Version decisions

Read the plugin version from [package.json](../../plugins/wiki/package.json).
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
[pinned host build](../development/setup.md#compatibility). The host's internal `2.50.0`
version alone is insufficient to identify a compatible installation.

## Prepare a release

1. Add an English entry to [Unreleased](../../CHANGELOG.md#unreleased) in
   each user-visible PR. Group changes by outcome using
   [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) categories.
   Link the PR and describe any operator action.
2. When changes are ready, branch from `develop` using
   `release/wiki-<ticket>-vX.Y.Z`, for example `release/wiki-31-v0.4.0`.
   Use a positive issue number. Increase the plugin manifest
   version once and update installation examples. Keep earlier builds
   identifiable by commit and checksum. Reserve `-rc.1`, `-rc.2` and so on
   for separately identified test candidates. Automatic publication accepts
   stable versions only.
3. Move pending changes into the first versioned section. Use the actual
   release date. Keep the empty marker and the three operator headings
   shown below. Include at least one change and a link to the previous tag
   comparison once a tag exists. Use absolute links in release notes.
   For the first release include a short overview of the pilot features.
4. [Rehearse the candidate](#rehearse-without-publishing) and prepare the
   PR description locally. Open the PR into `develop` when authorized.
   Review the dry run in **Wiki checks** and
   download the candidate artifact. Run the
   [packed host check](../development/host-check.md#verify-the-package) and
   [pilot checks](../development/host-check.md#pilot-checks)
   on an isolated installation, including permissions and attachment access.
   Record the commit, host revision, package SHA-256 and results in the PR.
   Only the owner should merge when ready to publish. Follow the
   [develop handoff](../development/commands.md#prepare-a-pr-into-develop)
   and use **Squash and merge**.

Use this template for the reviewed candidate. Replace the version, date,
change summary and operator instructions before validation. Under **Compatibility**,
put the tested host’s full 40-character lowercase commit SHA immediately after
`usekaneo/kaneo@`, as in the pinned build below.

```markdown
## Unreleased

_No pending changes._

## X.Y.Z - YYYY-MM-DD

### Added

- Describe the user-visible change.

### Compatibility

Tested with usekaneo/kaneo@91e5d74fee1be5693c86c91e1328d32a2369b928.

### Upgrade

List the required backups, migrations and verification steps.

### Rollback

Restore the previous package, configuration, databases and object backup.
```

If `develop` contains unrelated features, prepare an urgent patch from
the last Wiki tag on a separate maintenance branch. Automatic publication
only targets `develop`. Review the maintenance release separately and
bring the fix and changelog back to `develop`.

## Rehearse without publishing

Use a full checkout with tags and the
[local toolchain and browser](../development/setup.md#full-local-checks).
Run the following from the repository root on the release branch.

```bash
make release-check release-prepare
```

The check runs the full local suite and previews the candidate from
the branch, manifest, migrations and changelog. Running both targets together
uses one package for the checks and the draft. Review `pull-request.md`,
the archive, `SHA256SUMS` and `notes.md` under `output/wiki-release/`.
Neither target requires GitHub credentials, opens a PR or publishes a package.

For a separate remote rehearsal, use **Actions → Wiki checks → Run workflow**
on the branch under review. Manual runs skip publication. The summary shows
the commit, version, SHA-256 and notes. On an ordinary branch it previews
Unreleased changes. Manual and release runs keep the artifact for seven days.

## Checks and publication

The [workflow](../../.github/workflows/wiki.yml) runs a single fast check
for ordinary PRs. These PRs do not produce a release artifact. Run
[the full suite locally](../development/setup.md#full-local-checks) on
trusted changes before reporting integration results.

Release PRs, qualifying release merges and manual runs retain the full
release checks with isolated PostgreSQL 16 and Moto S3 storage. The
workflow builds, checks types, lints, tests and packs the candidate.
[Release preparation](../../ops/wiki-release.mjs) verifies the packed manifest
and OpenAPI version. Release PRs also require a matching branch version,
a version increase and a dated changelog section with operator notes.

The [upgrade check](../../ops/check-wiki-upgrade.mjs) extracts the archive into
a temporary directory. It uses disposable databases for a fresh install,
an upgrade from the previous Wiki tag or pilot, repeat migrations and
backup restoration. It checks SQL checksums, page history, file metadata,
task links, collaboration state and project defaults. This rehearsal uses
synthetic records. Back up real objects and rehearse the host upgrade
separately before deploying.

Only a merged release PR triggers the publication path. The
`pull_request.closed` run checks the event against the GitHub API by PR
number, source repository, owner, branch and merge SHA. The release must
come from the same repository and match the merge commit into `develop`.
A separate [publisher](../../ops/publish-wiki.mjs) receives the checked files
by artifact ID. Only this job has `contents: write` on `GITHUB_TOKEN`.
It runs no code from the package. Runs for a version are serialized.

The publisher creates a draft for `wiki-vX.Y.Z` at that SHA, attaches the
archive and checksums, verifies both downloads and publishes. It checks
the tag and files again after publication. Link the release from the PR.
No npm publishing or deployment runs in this workflow.

## Verify a download

Download both assets from the corresponding GitHub Release into
one clean directory. On Linux, run the following there and expect
`local-kaneo-wiki-X.Y.Z.tgz: OK`. On macOS use `shasum -a 256 -c SHA256SUMS`.

```bash
sha256sum -c SHA256SUMS
```

Use the verified file for the [host upgrade](installation.md#upgrade-an-existing-pilot).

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
  [rollback instructions](installation.md#rollback) and
  prepare a corrected version.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Wiki changelog](../../CHANGELOG.md) contains the change history.
- [Legacy migration guide](migration.md) covers imports from the fork.
- [Licensing](../development/licensing.md) covers notices in the archive.
- [Repository publication](publication.md) covers distribution decisions.

[baseline]: https://github.com/smkthat/kaneo-wiki/commit/8ca49fb3e1f0729aa9f06924f21551ef9986a8a9
