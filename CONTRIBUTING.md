---
title: "Contributing to Wiki"
description: "Plan a change, verify it locally and submit it for review."
status: ACTIVE
version: "1.1.6"
date: "2026-12-26"
reason: "Point contributors to the shared engineering review criteria."
tags: [development, wiki, plugins]
---

# Contributing to Wiki

Use English for project communication. Follow the
[code of conduct](CODE_OF_CONDUCT.md) and [support guide](SUPPORT.md).
Report suspected vulnerabilities [privately](SECURITY.md).

## Propose a change

A focused fix can go straight to a PR. Discuss new workflows, large refactors,
architecture, storage and data formats first. Explain who is affected, what
should change and how to verify it. Track agreed work in GitHub Issues if available.
For work tracked in Kaneo, use the
[task label vocabulary and combinations](docs/development/task-labels.md).
Keep task status, priority and dependencies in their existing fields.

Create a branch such as `fix/keep-page-selection` from `develop`. For a dependent
change, branch from the agreed parent and target it in your PR. Follow the
[branch workflow](docs/development/commands.md#branch-materials) for shared and
private files. Use Conventional Commits such as `fix(wiki): keep the selection after reload`.

Stay within the Plugin API and SDK. Preserve server access checks, applied
migrations, revisions and retained files. The [project rules](AGENTS.md)
also apply to AI-assisted changes.
Follow the [engineering guide](docs/development/engineering.md) when designing and testing a change.

## Check the change

Use the [project toolchain](docs/development/setup.md#build) at the root of a full checkout.

```bash
make install
make check
```

This installs locked dependencies and enables [staged checks](docs/development/commands.md#source-layout-and-checks).
The full checkout is checked for documentation, formatting, types, lint and fast
tests. [PR checks](docs/operations/releases.md#checks-and-publication) depend
on the changed files. For trusted runtime changes, run
[`make ci`](docs/development/setup.md#full-local-checks). Never run unreviewed
fork code with personal credentials or access to a live installation.

## Submit for review

Working PRs target `develop`. Release PRs target `master` and follow the
[release procedure](docs/operations/releases.md). Complete the [branch handoff](docs/development/commands.md#prepare-a-pr-into-develop)
before targeting either protected branch. Update affected guides and add an
[Unreleased entry](CHANGELOG.md#unreleased) for visible changes.
Use the [PR template](.github/PULL_REQUEST_TEMPLATE.md) for results, risks,
screenshots and recovery steps. Resolve review comments before requesting
a merge. The maintainer handles [releases](docs/operations/releases.md) separately.

You are responsible for all submissions, including generated work.
Contribute only material you can submit under the [MIT license](LICENSE).
Preserve third-party licenses and attribution. Follow the
[licensing guide](docs/development/licensing.md) for bundled work.
