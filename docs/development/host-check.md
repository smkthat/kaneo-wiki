---
title: "Verify Wiki on a disposable Kaneo host"
description: "Build the supported Kaneo revision and test the packed plugin with or without S3."
status: ACTIVE
version: "1.1.1"
date: "2026-12-16"
reason: "Verify checklist layout, keyboard focus, reader access and Markdown persistence."
tags: [technical, wiki, plugins]
---

# Verify Wiki on a disposable Kaneo host

Use this check before recommending a package or upgrading a pilot. It runs
the installed plugin in the Kaneo process with temporary PostgreSQL data.
Only use a trusted build on a local Docker engine. Review third-party changes
before running any scripts. A plugin has the host process's privileges.

## Build the host

Use Git, Docker with Compose v2, Bash, npm, OpenSSL, shasum, tar, curl 7.71
or later and the [project toolchain](setup.md#build). Use a separate, clean checkout of
[the pinned Kaneo revision][host]. From that checkout's root, verify the
exact commit and label the resulting image.

```bash
(
  set -eu
  sha=91e5d74fee1be5693c86c91e1328d32a2369b928
  test "$(git rev-parse HEAD)" = "$sha"
  test -z "$(git status --porcelain --untracked-files=all)"
  git archive "$sha" | docker build -f Dockerfile.kaneo \
    --label "org.opencontainers.image.revision=$sha" \
    -t kaneo-wiki-host:91e5d74f -
)
```

The check compares the image label with the target SHA before startup.
A label records the declared source. Build the image yourself or verify its
provenance separately when accepting it from another operator.

## Verify the package

Return to the plugin repository. Follow the [build steps](setup.md#build)
to produce an archive, or use the verified candidate from the release PR.
Replace the example filename with that archive. Run the two modes in sequence.

```bash
bash ops/check-host.sh output/wiki-release/local-kaneo-wiki-0.3.0.tgz
bash ops/check-host.sh output/wiki-release/local-kaneo-wiki-0.3.0.tgz --files
```

Each command creates a new Compose project, installs the package, applies
the SQL migrations, runs `kaneo plugin check` and starts the host on loopback
port 42881. Expect zero plugin failures and PASS messages covering sessions,
scoped keys, history, retained data and workspace handoff. The key check
narrows the permissions of newly issued test keys only in the temporary
database. No operator credentials or persistent pilot volumes are needed.

The second mode runs the same digest-pinned Moto emulator used by CI on
port 42883. It checks attachment and ZIP downloads and browser access headers.
Use only synthetic files. This emulator does not establish access control
or durability for a real bucket. Rehearse the operator's own storage policy
and backup restoration separately.

To inspect the host before shutdown, prepend `WIKI_CHECK_PAUSE=1` to a
command. Open the address printed by the script and sign up a test account.
For several roles, use the [browser checks](#pilot-checks). Press Enter to stop.
Exiting tears down only that run's containers, network and temporary runtime.
Temporary database and object data are discarded. The optional
`WIKI_CHECK_FIXTURE` path creates a new private file of synthetic logins for
browser automation. Keep it outside version control and outside the mount.

The [complete local suite](setup.md#full-local-checks) also runs the
[Chromium check](../../ops/check-browser.mjs) with file storage enabled.
It opens a task card page, checks that two editors see each other's changes
and verifies the published text in a narrow, read-only view. This uses
its own temporary accounts.

## Pilot checks

Run these scenarios with synthetic pages and files on the disposable host.
To create separate owner, editor and viewer accounts, run the file check
again in interactive mode with a new fixture path. Replace the example archive
with your candidate. The fixture contains credentials. Keep it private and
out of shared logs.

```bash
mkdir -p output/playwright
WIKI_CHECK_PAUSE=1 WIKI_CHECK_FIXTURE="$PWD/output/playwright/wiki-accounts.json" \
  bash ops/check-host.sh output/wiki-release/local-kaneo-wiki-0.3.0.tgz --files
```

Open the host while the check is paused. Sign in with each role in a
separate browser profile. See [the editor guide](../user/editor.md) for
controls and shortcuts. Press Enter in the terminal when you finish.

| Area | Check in separate browser sessions |
| --- | --- |
| Blocks | Use keyboard and touch, move a block, reopen and compare source. |
| Checklists | In English and Russian, check wrapped labels and disabled boxes as a reader. In Edit, toggle a parent and subitem independently with Space. Verify focus stays on the checkbox, reopen the page and compare Markdown. |
| References | Try four displays and a restricted target. Open a task. |
| Cards | Reorder a field, refresh, reset it and try a stale default save. |
| Media | Verify no external request precedes consent. Test file export. |
| Live | Type as two editors, disconnect one, rejoin and verify as viewer. |
| Review | Comment, remove a target, reject one proposal and accept a group. |
| History | Compare two old revisions. Test stale and unauthorized restores. |
| Files | Unlink and restore a file. Check its bytes and both link lists. |

Repeat navigation, focus and toolbar checks on mobile and desktop in both
themes. Include an older revision without material history and verify that
the current files survive a restore. Check draft recovery before closing
an offline tab.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Local setup](setup.md) describes the persistent development project.
- [Installation](../operations/installation.md) covers the operator instance.
- [Project transfer](../operations/transfer.md#source-approval) covers consent.
- [Release process](../operations/releases.md#prepare-a-release) lists the
  evidence required for the release PR.

[host]: https://github.com/usekaneo/kaneo/tree/91e5d74fee1be5693c86c91e1328d32a2369b928
