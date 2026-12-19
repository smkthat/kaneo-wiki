---
title: "Preparing public access"
description: "Review rights, history, community support and CI before opening the repository."
status: ACTIVE
version: "1.0.5"
date: "2026-12-19"
reason: "Separate master releases from develop work and preserve explicit npm publication."
tags: [technical, wiki, plugins]
---

# Preparing public access

Keep the repository private until the owner explicitly approves public access.
[Package releases](releases.md) and [installation](installation.md) require
separate decisions.

## Choose a repository

- **Current repository.** Preserve PRs, commit links and the upgrade baseline.
  Review every branch, tag, issue, PR, discussion, log and artifact that could
  become visible. Include `.work/` in branch history and PR diffs, even when
  `develop` is clean.
- **Separate repository.** Review the selected files and provenance. Update
  repository links, issue forms, CODEOWNERS and workflow repository and owner
  checks. A source snapshot alone cannot run the upgrade check. Preserve a
  verifiable [migration baseline](releases.md#migration-baseline) and compare
  original SQL files and checksums before accepting a replacement.

Preserve Git authorship. Confirm with the owner which contributor metadata may
become public. Never rewrite historical commits as part of preparation.

## Preflight in private

1. Confirm [source and package rights](../development/licensing.md), including
   bundled dependencies and fonts. Check the current tarball and every
   downloadable build for the required licenses and notices.
2. Scan all candidate refs and the working tree for secrets. Review fixtures,
   URLs, reports, screenshots and old reviews manually. Compare example
   credentials, including historical values, with installation settings in
   private. Rotate reused or exposed credentials and verify the old values
   no longer work before disclosure.
3. Run [`make ci`](../development/setup.md#full-local-checks) from a full trusted
   checkout. Rehearse recovery. Keep the tested commit, host revision, package
   hash and private evidence outside the source tree.
4. Review the [workflow](../../.github/workflows/wiki.yml), pinned actions and
   permissions. Require review of external workflow changes. Use disposable
   hosted runners for fork PRs. Keep secrets and personal runners away from
   untrusted code.
5. Confirm the maintainer and [supported versions](../../SECURITY.md). Verify
   that the mailbox for [security reports](../../SECURITY.md#report-privately)
   and [conduct concerns](../../CODE_OF_CONDUCT.md#raise-a-concern) can receive
   a test message and reply. Check [support](../../SUPPORT.md),
   [contribution rules](../../CONTRIBUTING.md) and issue forms.

## At the approved opening

- Check available [repository rules][rules]. Protect `develop` and release branch
  `master` from force pushes
  and deletion. Require a PR and the **check** job from **Wiki checks**. Verify
  that failure blocks merging and that the
  [develop handoff](../development/commands.md#prepare-a-pr-into-develop)
  uses squash. Check review routing without requiring unavailable reviewers.
- Protect existing `wiki-v*` tags from changes and deletion. Rehearse tag creation
  by the authorized workflow in isolation without issuing a release.
- Enable Issues, Discussions and [private vulnerability reporting][reports]
  before announcing support. Check secret scanning and
  dependency alerts where available.
- From an outside account, verify reporting, templates, PR routing and checks
  for both code and documentation. Confirm ordinary PRs skip publication. Review
  visible logs and downloads. If private data appears, restrict access, rotate
  credentials and notify affected people privately. Copies may already exist.

## After opening

Triage questions and proposals in Discussions. Move reproducible problems and
agreed work into Issues with acceptance checks. Handle sensitive reports privately
and document fixed versions. Track ordinary PR and release minutes separately.
Review the [support policy](../../SUPPORT.md) before promising maintenance branches.

## Related documents

[Documentation index](../README.md) · [Repository visibility guidance][visibility]

[rules]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
[reports]: https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability
[visibility]: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility
