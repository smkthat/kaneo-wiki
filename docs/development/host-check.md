---
title: "Verify Wiki on a disposable Kaneo host"
description: "Build the supported Kaneo revision and test the packed plugin with or without S3."
status: ACTIVE
version: "1.1.11"
date: "2026-12-27"
reason: "Document optional browser screenshots without a branch-specific output path."
tags: [technical, wiki, plugins]
---

# Verify Wiki on a disposable Kaneo host

Before recommending a package or upgrading a pilot, test it with temporary
PostgreSQL data on a local Docker engine. Review third-party changes before
running scripts. Use only trusted packages. Plugins run with Kaneo's privileges.

## Build the host

Use Docker with Compose v2, Bash, npm, OpenSSL, shasum, tar, realpath,
curl 7.71 or later and the [project toolchain](setup.md#build).
Use a separate, clean checkout of [Kaneo core](https://github.com/usekaneo/kaneo/tree/main).
Check out [`b93f839e`][host] from `main` for the preview, development, pilot and
[package checks](#verify-the-package). Run this from the checkout root.

```bash
(
  set -euo pipefail
  sha=b93f839e648ecf644f1d4af6c4e1ce268ebb5b51
  test "$(git rev-parse HEAD)" = "$sha"
  test -z "$(git status --porcelain --untracked-files=all)"
  git archive "$sha" | docker build -f Dockerfile.kaneo \
    --label "org.opencontainers.image.revision=$sha" \
    -t "kaneo-wiki-host:${sha:0:8}" -
)
```

The [standard check](../../ops/host/check-image.sh) requires the `b93f839e` image and
checks its revision label. Verify provenance separately for images from other operators.

## Verify the package

Return to the plugin repository. Use the [development candidate](../operations/compatibility.md#development-candidate)
from [`make pack`](setup.md#build). Published 0.4.0 and 0.4.1 archives target the previous host.
Verify the local checksum and run both modes in sequence.

```bash
(cd output/wiki-release && shasum -a 256 -c SHA256SUMS) &&
  read -r digest file < output/wiki-release/SHA256SUMS &&
  bash ops/checks/host/check-host.sh "output/wiki-release/$file" &&
  bash ops/checks/host/check-host.sh "output/wiki-release/$file" --files
```

Each run creates a Compose project, installs the package, runs `kaneo plugin check`,
applies migrations and starts Kaneo on loopback port 42881. Expect zero
plugin failures and PASS messages for sessions, scoped keys, history, retention
and workspace transfer. The [access check](../../ops/checks/host/check-host-access.mjs)
restricts the permissions of new test keys only in the temporary database.

`--files` starts the same digest-pinned Moto emulator as CI on port 42883.
It checks attachment bytes, ZIP downloads and CORS headers. Use synthetic
files. Test real bucket permissions, durability and backup restoration separately.

To inspect the host, prepend `WIKI_CHECK_PAUSE=1`, open the printed address
and register a test account. For multiple roles, use the [pilot checks](#pilot-checks).
Press Enter to stop. Cleanup removes this run's containers, network, temporary
runtime, database and objects.

The [full local suite](setup.md#full-local-checks) adds a
[Chromium check](../../ops/checks/browser/check-browser.mjs) with storage enabled. It verifies
task links in both panels, cursor navigation, pinning and focus in English
and Russian. It compares a permitted task in the native List view and Wiki,
checks one-line fields at multiple panel widths and verifies the reader tabs
at 320 and 390 px and the continuous article at 391 px. Two
editor sessions verify saved text reaches the reader.

Browser screenshots are optional. Set `WIKI_CHECK_RELATION_SCREENSHOTS` to a
private [branch output directory](commands.md#branch-materials) to retain captures
from the material, label and editor-mode checks. Without this variable, those
checks still run but do not write their optional screenshots. Editor-mode captures
use the selected directory rather than a fixed feature-branch path.

## Pilot checks

Run the interactive file check with synthetic data. Replace the example
[branch directory](commands.md#branch-materials) and archive. `WIKI_CHECK_FIXTURE`
writes owner, editor and viewer credentials to a new file and refuses to overwrite
it. Keep this file private, outside Git, shared logs and the runtime mount.

```bash
(
  set -eu
  branch_dir="$PWD/output/feat/page-links"
  mkdir -p "$branch_dir"
  run_dir=$(mktemp -d "$branch_dir/host-check.XXXXXXXX")
  printf 'Test accounts: %s\n' "$run_dir/wiki-accounts.json"
  read -r digest file < output/wiki-release/SHA256SUMS
  WIKI_CHECK_PAUSE=1 WIKI_CHECK_FIXTURE="$run_dir/wiki-accounts.json" \
    bash ops/checks/host/check-host.sh "output/wiki-release/$file" --files
)
```

While paused, sign in with each role in a separate browser profile. See the
[editor guide](../user/editor.md) for controls. Press Enter when finished.

| Area       | Check in separate browser sessions                                                                                                                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blocks     | Use keyboard and touch, move a block, reopen and compare source.                                                                                                                                                      |
| Checklists | In English and Russian, check wrapped labels and disabled boxes as a reader. In Edit, toggle a parent and subitem independently with Space. Verify focus stays on the checkbox, reopen the page and compare Markdown. |
| References | Try all four displays. Verify restricted details stay hidden. Open a task.                                                                                                                                            |
| Cards      | Reorder a field, refresh, reset it and try a stale default save.                                                                                                                                                      |
| Media      | Verify no external request precedes consent. Test file export.                                                                                                                                                        |
| Live       | Edit as two users, disconnect one and reconnect. Verify both edits in both sessions and as a reader.                                                                                                                  |
| Review     | Comment, remove a target, reject one proposal and accept a group.                                                                                                                                                     |
| History    | Compare old revisions. Verify that stale and unauthorized restores fail.                                                                                                                                              |
| Files      | Unlink and restore a file. Check its bytes and both link lists.                                                                                                                                                       |

Repeat navigation, focus and toolbar checks on mobile and desktop in both
themes. Include an older revision without material history and verify that
the current files survive a restore. Check draft recovery before closing
an offline tab.

## Related documents

[Documentation index](../README.md) · [Local setup](setup.md) ·
[Docker preview](../operations/installation.md) ·
[Transfer approval](../operations/transfer.md#source-approval) ·
[Release checks](../operations/releases.md#prepare-a-release)

[host]: https://github.com/usekaneo/kaneo/commit/b93f839e648ecf644f1d4af6c4e1ce268ebb5b51
