---
title: "Preparing public access"
description: "Review rights, history, community support and CI before opening the repository."
status: ACTIVE
version: "1.0.1"
date: "2026-12-15"
reason: "Include working branches in the visibility review and verify the develop check at opening."
tags: [technical, wiki, plugins]
---

# Preparing public access

Use this checklist before inviting external contributors. Preparation is
private. Publication requires an explicit owner decision after critical
work is complete. A [package release](releases.md) and an
[installation](installation.md) are separate operations.

## Choose a repository

- **Open the current repository** to preserve pull requests, commit links
  and the original upgrade baseline. Review every reachable branch, tag,
  issue, PR, discussion, log and artifact that may become visible.
  Include `.work/` in branch history and PR diffs, even if `develop` is clean.
- **Create a separate repository** when the owner wants a curated history.
  Review the selected files and provenance. Update repository links, issue
  forms, CODEOWNERS and workflow repository and owner checks. Keep a
  verifiable previous migration baseline. A source snapshot without the
  referenced commit cannot run the current upgrade check.

Preserve Git authorship. Confirm the intended public scope of contributor
metadata with the owner before changing access. Never rewrite historical
commits as a side effect of preparation. Check the first release baseline
in [the release script](../../ops/wiki-release.mjs) and compare the original
SQL files and checksums before accepting a replacement.

## Preflight in private

1. Confirm [source and package rights](../development/licensing.md).
   Review bundled dependencies and fonts, then inspect the verified tarball.
2. Scan all candidate refs and the working tree for secrets. Manually review
   fixtures, URLs, generated reports, screenshots and old reviews. Investigate
   findings privately. Rotate exposed credentials before any disclosure.
3. Rehearse a full checkout with the documented toolchain, run `make ci`,
   inspect the candidate and rehearse recovery. Keep private evidence outside
   the source tree. Record the trusted commit, tested host and package hash.
4. Review the [workflow](../../.github/workflows/wiki.yml), pinned actions
   and permissions. Require review of external workflows and use hosted,
   disposable runners for fork PRs. Never pass secrets to PR code or run
   untrusted changes on a personal runner.
5. Confirm the maintainer, private reporting route, conduct contact and
   [supported versions](../../SECURITY.md). Check [support](../../SUPPORT.md),
   [contribution rules](../../CONTRIBUTING.md) and issue forms. No private
   tracker or personal address is required to participate.

## At the approved opening

Check available [repository rules][rules]. Protect `develop` from force
pushes and deletion. Require a PR and the **check** job from **Wiki checks**.
Verify that a failed check blocks merging and that the
[develop handoff](../development/commands.md#prepare-a-pr-into-develop)
uses squash. Verify review routing on an external PR.
Avoid requiring a second maintainer who
cannot review. Protect existing `wiki-v*` tags from changes or deletion.
Confirm that the authorized release workflow can create a tag using an
isolated rehearsal, without issuing a real release.

Enable Issues and Discussions together. Enable and verify
[private vulnerability reporting][reports] and a private conduct channel
before announcing support. Verify as an outside contributor that reporting,
templates, ordinary PRs and documentation-only checks work and publication
is skipped. Check secret scanning and dependency alerts where available.
Review old logs and downloads as an outsider. If unexpected data is visible,
restrict access, rotate credentials and notify affected people privately.
Changing visibility cannot retrieve copies already downloaded.

## After opening

Triage questions and proposals in Discussions. Move reproducible problems
and agreed work into Issues with acceptance checks. Ask for a minimal
example before diagnosing. Handle sensitive reports privately and document
fixed versions. Measure ordinary PR and release minutes separately. Revisit
the [support policy](../../SUPPORT.md) before promising maintenance branches.

See the [documentation index](../README.md) and [repository visibility guidance][visibility].

[rules]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
[reports]: https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability
[visibility]: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility
