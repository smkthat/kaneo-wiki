---
title: "Contributing to Wiki"
description: "Plan a change, verify it locally and submit it for review."
status: ACTIVE
version: "1.1.1"
date: "2026-12-15"
reason: "Keep the agreed target for dependent PRs through review."
tags: [development, wiki, plugins]
---

# Contributing to Wiki

Start with a small, reproducible change. Read the [code of conduct](CODE_OF_CONDUCT.md)
and use the [support guide](SUPPORT.md) to choose a channel. Keep project
communication in English. Report potential vulnerabilities [privately](SECURITY.md).

## Propose a change

Discuss new workflows, large refactors and data format changes before
coding. Explain the problem, who is affected, the intended result and a
way to verify it. Use a GitHub issue for accepted work when available.
A self-contained PR is enough for a focused fix.

Start from `develop`, for example on `fix/keep-page-selection`. For a dependent change,
confirm the parent branch and target it in your PR. Follow the
[branch workflow](docs/development/commands.md#branch-materials) for shared notes and
local files. Update the relevant guides to describe the behavior in the same PR.
Use English Conventional Commits such as `fix(wiki): keep the selected page after reload`.
Keep the SDK boundary, server authorization, migration history and stored
files intact. The [project rules](AGENTS.md) also apply to AI-assisted changes.
Choose your own editor and task tracker.

## Check the change

Follow [development setup](docs/development/setup.md) for the supported
host and toolchain. From a full checkout, run the following commands.

```bash
make install
make check
```

Expect a frozen installation, documentation checks, type checking, lint and
fast tests. For trusted runtime changes run `make ci` on a disposable
local installation. The [command reference](docs/development/commands.md)
covers the tools and data boundaries. Never run unreviewed fork code with
personal credentials or access to a live installation.

## Submit for review

Open the PR against the agreed parent branch or follow the
[handoff for `develop`](docs/development/commands.md#prepare-a-pr-into-develop).
Explain the change and include test results, skips and remaining risks.
Include synthetic screenshots for visual changes,
an upgrade and rollback plan for data changes, and an English
[Unreleased entry](CHANGELOG.md#unreleased) for changes users will see.
Update linked guides. Resolve review comments before requesting a merge.
The maintainer handles [releases](docs/operations/releases.md) separately.

You are responsible for every submitted line, including generated work.
Only contribute material you have the right to submit under the
[MIT license](LICENSE). Keep third-party licenses and attribution intact
and follow the [licensing guide](docs/development/licensing.md) for bundled work.
