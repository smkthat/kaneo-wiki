---
title: "Wiki versioning and releases"
description: "Choose a version, rehearse a release and verify the published Wiki plugin."
status: ACTIVE
version: "1.3.2"
date: "2026-12-26"
reason: "Require a fresh release version and exact evidence for the host transition."
tags: [technical, wiki, plugins]
---

# Wiki versioning and releases

The owner’s merge of a **release PR** into `master` triggers GitHub publication
of `kaneo-plugin-wiki` after checks pass. Obtain explicit release approval before
merging. Ordinary merges never publish. Direct pushes do not trigger
this workflow. Deployment requires separate authorization.

## Branches and protection

`develop` remains the default branch for working PRs. `master` is the release
branch, initially created at the reviewed commit `87581aa` without a release.
New work reaches `master` through a `release/wiki-<ticket>-vX.Y.Z` PR from the
intended tested development state. A PR into `master` must match the package
version, pass full release checks and include dated release notes. The PR title
alone does not establish a version. Merges into `develop` never publish.

Protect `master` with a GitHub branch ruleset requiring a PR and the successful
GitHub Actions `check` status on an up-to-date base. Disable bypass actors,
force pushes and branch deletion. Keep squash as the allowed merge method.
No second human approval is required by the ruleset; independent review and
explicit owner merge approval remain part of the project process.

After a release, create `sync/wiki-<ticket>-master` from current `develop`,
merge current `origin/master` into that working branch, and open a PR into
`develop`. Resolve conflicts there. Keep new development notes under Unreleased
and retain the released version section from `master` unchanged. Review this
placement even when Git reports a clean merge. Keep newer development changes.

The check requires a same-repository source, inclusion of current `master` in
the PR head, its released version and the unchanged released changelog section.
Both `origin/master` and the checked tree must contain exactly one second-level
heading for that exact version; a duplicate with another date also fails.
The heading and section text must match. Reference-style links used in that
section must retain their resolved addresses, including definitions elsewhere
in the changelog. Missing or conflicting definitions fail; moving definitions
and adding unrelated Unreleased notes or links is allowed. Inline link addresses
remain protected by the section text comparison.

This early check uses only Node built-ins, before dependency installation. It
recognizes ATX headings with up to three leading spaces, single-line reference
definitions with optional quoted or parenthesized titles, and full, collapsed
or shortcut reference links. Definition blocks must start at the beginning of
Markdown, after a blank line or after an ATX heading; valid definitions can follow
each other without blank lines. A definition-like line immediately following
paragraph text is part of that paragraph and does not resolve a reference.
Moving a valid block removes its lines and at most one following blank separator
from the section comparison; other visible lines and blank lines remain protected.
Invalid definitions and unsupported multiline
definitions for used labels fail rather than being ignored. Backtick and tilde
fenced examples are excluded from heading and reference detection. Use this
syntax for release notes; the check is not a general Markdown renderer.

It rejects downgrades and preserves migration bytes. Forks cannot use this
exception. A direct `master` to `develop` PR is also accepted when it passes
these checks without needing conflict resolution. Synchronization cannot publish.
The next release branch starts from the synchronized development history.

GitHub Release publication and npm publication remain separate. The owner merges
a release PR to authorize GitHub publication, then explicitly runs the npm
workflow when ready. No npm workflow is dispatched automatically after a merge.

## Migration baseline

The [release script](../../ops/release/wiki-release.mjs) selects the highest stable
`wiki-v*` tag excluding the release candidate’s version. Without one it uses
[pilot commit 8ca49fb][baseline] (0.3.0, migrations 001–007). Keep the commit,
tags and original SQL files available. See [repository publication](publication.md)
before moving the repository or changing its history.

Keep existing migrations byte-identical and append new files in filename order.
Start each filename with a number, as in `009_add_index.sql`. Use only ASCII
letters, digits, underscores or hyphens before the `.sql` extension. PR and
package checks reject unnumbered files that the migrator would skip.

## Version decisions

Read [package.json](../../plugins/wiki/package.json) and tag Wiki independently
as `wiki-vX.Y.Z`. Document versions, SQL migration numbers, host compatibility and
Plugin API versions have separate numbering.

Use [Semantic Versioning](https://semver.org/spec/v2.0.0.html) with the following
pre-1.0 convention. Choose the largest bump required by pending changes.

| Change                                        | Before 1.0    | From 1.0      |
| --------------------------------------------- | ------------- | ------------- |
| Compatible defect or packaging fix            | 0.3.0 → 0.3.1 | 1.2.0 → 1.2.1 |
| Compatible feature or optional setting        | 0.3.0 → 0.4.0 | 1.2.0 → 1.3.0 |
| Incompatible change                           | 0.3.0 → 0.4.0 | 1.2.0 → 2.0.0 |
| Documentation, tests or internal cleanup only | Keep version  | Keep version  |

An additive SQL migration can accompany a compatible feature. For incompatible
changes, such as removing a Markdown directive, changing a required HTTP field
or dropping a supported host, include **Breaking changes** and a migration example.

Use **1.0.0** when the team can support a documented host range, HTTP API,
configuration, stored Markdown and export formats with tested upgrades and
recovery. The pilot supports a [specific host build](compatibility.md).

## Prepare a release

1. Each user-visible PR adds an English [Unreleased](../../CHANGELOG.md#unreleased)
   entry with a PR link and any operator action. Group outcomes by
   [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) category.
2. Branch from `develop` in the same repository as `release/wiki-<ticket>-vX.Y.Z`,
   for example `release/wiki-31-v0.4.0`. Match the case exactly and use a positive
   issue number. Bump the plugin manifest once and update installation examples.
   Identify earlier builds by commit and checksum. Reserve `-rc.1`, `-rc.2`, etc.
   for separately identified tests. Automatic publication accepts stable versions only.
3. Move pending changes to the first versioned section. Use the actual release date,
   the empty marker and the three operator headings below. Include at least one
   change. Use absolute links and compare with the previous tag when available.
   For the first release, summarize the pilot features.
4. [Rehearse locally](#rehearse-without-publishing) and prepare the PR description.
   When authorized, follow the [develop handoff](../development/commands.md#prepare-a-pr-into-develop)
   and open the PR into `master`.
5. Review **Wiki checks** and download the candidate artifact. Run the
   [packed host check](../development/host-check.md#verify-the-package) and
   [pilot checks](../development/host-check.md#pilot-checks) in isolation, including
   permissions and attachment access. Record commit, host revision, archive SHA-256
   and results in the PR. Only the owner should **Squash and merge** when ready to publish.

Replace the version, date, summary and operator instructions in this template.
Under **Compatibility**, follow `usekaneo/kaneo@` with the tested host’s full
40-character lowercase commit SHA. Record the source branch as well. Replace the
example below with the revision tested for that release.

The [development candidate](compatibility.md#development-candidate) drops the
previous host. Prepare a new minor version in the release PR, document the
breaking change and rehearse the migration and cold rollback. Keep the
published 0.4.1 archives unchanged.

```markdown
## Unreleased

_No pending changes._

## X.Y.Z - YYYY-MM-DD

### Added

- Describe the user-visible change.

### Compatibility

Tested with usekaneo/kaneo@b93f839e648ecf644f1d4af6c4e1ce268ebb5b51 (main).

### Upgrade

List the required backups, migrations and verification steps.

### Rollback

Restore the previous package, configuration, databases and object backup.
```

If `develop` contains unrelated features, prepare an urgent patch from the last
Wiki tag on a separate maintenance branch. Review that release separately.
Automatic GitHub publication only targets `master`. Bring the fix and changelog back
to `develop`.

## Rehearse without publishing

Use a full checkout with tags and the
[local toolchain and browser](../development/setup.md#full-local-checks).
Run both targets together from the repository root on the release branch.

```bash
make release-check release-prepare
```

The full local suite and PR draft use the same package. Review `pull-request.md`,
the archive, `SHA256SUMS` and `notes.md` under `output/wiki-release/`.
Neither target needs GitHub credentials, opens a PR or publishes.

Use the local targets for branch rehearsals. GitHub retains the verified
release artifacts for seven days.

## Checks and publication

The [workflow](../../.github/workflows/wiki.yml) checks PRs targeting `develop`
and `master`. Opening, reopening, retargeting between these branches or updating
the head runs the checks. Editing the PR description alone skips the jobs. A new run
supersedes the previous checks on the same open PR.

Before package checks, CI downloads actionlint 1.7.12 from its official GitHub
release, verifies its pinned SHA-256 and validates all workflow files. This
checks expression contexts as well as YAML. The local `make check` still uses
the project toolchain; it does not install actionlint.

All open PR checks cover migration order, plugin version, documentation and
formatting. Ordinary code PRs also run type checks,
lint and fast tests. Changes to package manifests, the pnpm lockfile or workspace,
vendored code, licenses, notices or their build inputs also trigger a Wiki build
to [verify third-party notices](../development/licensing.md#verify-the-package).
Ordinary PRs produce no artifact.

Release PRs and qualifying merges build and pack Wiki, check types
and lint, and test with disposable PostgreSQL 16 and Moto S3. The
[upgrade check](../../ops/checks/host/check-wiki-upgrade.mjs) covers a fresh install,
an upgrade from the baseline, repeat migrations and database restoration.
It compares SQL checksums, page history, file metadata, task links, collaboration
state and card defaults using synthetic records. Run [host and browser checks
locally](../development/setup.md#full-local-checks) and back up real objects separately.

[Release preparation](../../ops/release/wiki-release.mjs) compares the packed manifest
and OpenAPI version. Release PRs require a matching branch version, a version
increase and dated notes with operator instructions.

On `pull_request.closed`, the release check confirms the PR number, source
repository, owner, branch and merge SHA against GitHub. Only an owner-merged
release PR from the same repository into `master` qualifies. The separate
[publisher](../../ops/release/publish-wiki.mjs) receives verified files by artifact ID.
Only this job has `contents: write`. It runs no package code. Publication runs
for the same version are serialized.

The publisher creates a `wiki-vX.Y.Z` draft at the merge SHA, attaches the archive
and checksums, verifies both downloads and publishes. It rechecks the tag and
files after publication. Link the release from the PR. The release workflow never
publishes to npm or deploys. The separate manual
[npm workflow](#prepare-npm-publication) handles npm preparation and publication.

## Prepare npm publication

This procedure prepares `kaneo-plugin-wiki` on npm after the existing GitHub
release procedure. The [manual workflow](../../.github/workflows/npm.yml) accepts
only an owner-triggered run from `master` or the selected release tag. Actual
publication requires that release tag. Ordinary PRs, pushes and GitHub release
merges do not trigger it. Obtain separate owner approval before publishing.

### Prerequisites

- Select a published stable `wiki-vX.Y.Z` GitHub release built with this procedure.
  The first npm distribution is experimental and uses the `experimental` dist-tag,
  leaving `latest` unchanged. The package version still comes from the approved
  release PR. Do not bump it in a preparation PR.
- Review the release source, archive SHA-256, license inventory, notices, README,
  package metadata and the pinned host compatibility checks. Keep plugin ID `wiki`.
- The owner-selected npm account is `smkthat`. Before the first publication,
  verify access to that account. The package must exist before its Trusted Publisher
  can be configured; use the [one-time bootstrap](#first-package-bootstrap) for a new name.
  For an existing package, verify ownership and configure a trusted publisher
  for GitHub owner `smkthat`, repository `kaneo-wiki`, workflow filename
  `npm.yml` and environment `npm`, allowing direct npm publication. Configure the
  GitHub `npm` environment for owner approval and `wiki-v*` tags before enabling
  publication. Never place registry credentials in this repository.
- Obtain the owner's approval for first-publication bootstrap separately from
  choosing a version. The bootstrap path below was selected for the first 0.4.0
  package. A local dry-run cannot prove registry authentication or provenance generation.

### First package bootstrap

For a brand-new package, use the same release archive and protected manual workflow
with **bootstrap** explicitly enabled. The option defaults to disabled. The script
refuses bootstrap if the package already exists, the token is missing or its npm
account is not `smkthat`. An identical already-published version is a safe retry.
The ordinary mode refuses inherited token credentials and uses OIDC.

1. The owner creates a short-lived granular npm token with **Read and write
   (publish and stage)** and **Bypass 2FA** for non-interactive publication.
   Use a one-day expiration and no organization administration rights. A new
   unscoped package cannot be selected in an existing-package list; creating it
   can require **All Packages** access. Revoke this temporary token immediately
   after the first publication. Follow the [npm token instructions](https://docs.npmjs.com/creating-and-viewing-access-tokens/).
2. Add it as the **environment secret** `NPM_BOOTSTRAP_TOKEN` in the repository's
   `npm` environment. Do not put it in a repository file, command argument,
   issue or PR. Keep required owner review and the `wiki-v*` tag policy enabled.
3. Run the normal dry-run with **publish** and **bootstrap** disabled. After it
   succeeds, select the exact release tag, enable **publish** and **bootstrap**,
   and enter the exact package/version confirmation. Review the protected job.
4. Only that publish step receives `NODE_AUTH_TOKEN`. The setup action writes a
   token reference to a temporary runner `.npmrc` only in bootstrap mode. The
   preparation job receives neither the token nor OIDC write permission. Publishing
   still uses `--provenance --ignore-scripts --access public --tag experimental`.
5. Verify the registry archive integrity, `experimental` tag and provenance.
   Configure Trusted Publisher for `smkthat/kaneo-wiki`, `npm.yml`, environment
   `npm`, allowing direct publication. Then remove `NPM_BOOTSTRAP_TOKEN` from
   GitHub and revoke the npm token. Future runs leave **bootstrap** disabled.
   A retry that finds identical published bytes does not invoke npm publication;
   it cannot prove the OIDC exchange. Verify actual OIDC publication on the next
   approved version without recreating this token.

The bootstrap option does not change owner, tag, source SHA, archive digest,
confirmation or environment approval checks. It does not publish a placeholder
version or change `latest`.

### Rehearse and publish

In GitHub Actions, select **Prepare or publish Wiki on npm**, run it from
`master`, enter the release tag and the independently reviewed archive SHA-256,
and keep **publish** disabled. The job downloads the archive and `SHA256SUMS`,
checks the release tag, source SHA, package identity, installation manifest,
SQL checksums and catalog metadata, then runs `npm publish --dry-run` on that
archive with lifecycle scripts disabled. It installs no project dependencies.

Review the successful run and obtain release approval. Run the same workflow
from the exact release tag using the same inputs and digest, enable **publish**,
and enter the exact confirmation `kaneo-plugin-wiki@X.Y.Z`. The publication job
checks that its event SHA and checkout HEAD match the release SHA,
revalidates the inputs and archive, then publishes those bytes with provenance
through OIDC, or the explicitly selected one-time token bootstrap. The selected
tag commit must belong to `master`; a release from
another branch is refused. Only this job can request an ID token. Published source must remain
public for npm provenance.

A retry accepts an existing version only when its registry SHA-512 integrity
matches the archive. Different bytes or registry failures stop the run. The job
never overwrites versions or changes dist-tags on a retry. If publication succeeds
but verification is interrupted, retry the same release and digest. Verify the
registry's version, integrity, `experimental` tag and provenance before announcing
availability. Test the downloaded npm archive using the installer guide.

### Compatibility and earlier pilot names

The public name replaces the unpublished `@local/kaneo-wiki` pilot package.
Rebuild old archives, change imports and installed package paths, and retain
`kaneo.id` as `wiki`. PostgreSQL advisory lock identifiers retain their old names
so older and newer migrators coordinate. No SQL migration or data move is needed
solely for the npm rename. Stop the host, back up configuration, databases and
objects, and rehearse the replacement on disposable data before a live change.
The original pilot controller recognizes the legacy installed identity for backup
and candidate inspection. A legacy host config requires the documented manual
upgrade because the controller refuses configuration drift.

The public registry currently lacks `@kaneo/config`. Do not advertise a verified
`kaneo plugin add` path until that dependency is available and the exact host/CLI
pair passes testing. The [verified archive/Compose installer](installer.md)
remains the tested preparation path. See [compatibility](compatibility.md) for
the pinned host and the limits of version-only checks. Formal acceptance of the
installation research and the compatibility matrix remain release prerequisites.

## Verify a download

Download both assets from the corresponding GitHub Release into a clean directory.
On Linux, run the following there. On macOS use `shasum -a 256 -c SHA256SUMS`.

```bash
sha256sum -c SHA256SUMS
```

Expect `kaneo-plugin-wiki-X.Y.Z.tgz: OK` before using the archive for a
[host upgrade](maintenance.md#upgrade-an-existing-pilot).

## Recover a failed run

- **Failed checks.** Inspect logs and correct the cause. Push the fix to the
  open PR or rerun the failed jobs for a transient failure.
- **Interrupted upload.** Rerun **failed jobs** on the original merge run while
  the artifact is available. The publisher checks the draft commit, notes and
  existing files, then uploads missing files. It can replace an empty GitHub
  `starter` in that draft. An identical published release is verified unchanged.
- **Conflicting tag, file or draft.** Inspect the draft and original artifact
  before retrying. Never move a published tag or replace an asset. For a faulty
  release, notify operators, preserve later edits, follow the
  [rollback instructions](maintenance.md#rollback) and prepare a corrected version.

## Related documents

[Documentation index](../README.md) · [Changelog](../../CHANGELOG.md) ·
[Legacy migration](migration.md) · [Licensing](../development/licensing.md) ·
[Repository publication](publication.md)

[baseline]: https://github.com/smkthat/kaneo-wiki/commit/8ca49fb3e1f0729aa9f06924f21551ef9986a8a9

## Registry visibility after publication

After one successful `npm publish`, the publisher checks the exact version and
archive integrity every 15 seconds for up to 10 minutes. npm staging and registry
propagation can delay visibility. The wait never repeats publication. Integrity
mismatches and registry errors stop immediately. If the version remains missing,
inspect npm staging and registry status before retrying. An identical version
already present is accepted without publishing again.

The workflow runs the scripts frozen in the selected release tag. This fix takes
effect in releases containing it and does not change the existing `wiki-v0.4.0`
tag or its failed immediate post-publication check.
