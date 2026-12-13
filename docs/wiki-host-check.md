---
title: "Verify Wiki on a disposable Kaneo host"
description: "Build the supported Kaneo revision and test the packed plugin with or without S3."
status: ACTIVE
version: "1.0.0"
date: "2026-12-13"
reason: "Make the local acceptance path independent of cached MinIO images and persistent data."
tags: [technical, wiki, plugins]
---

# Verify Wiki on a disposable Kaneo host

Use this check before recommending a package or upgrading a pilot. It runs
the installed plugin in the Kaneo process with temporary PostgreSQL data.
Only use a trusted build on a local Docker engine. Review third-party changes
before running any scripts. A plugin has the host process's privileges.

## Build the host

Use Git, Docker with Compose v2, Bash, OpenSSL, curl 7.71 or later and the
[project toolchain](../README.md#build). From a clean checkout of
`usekaneo/kaneo`, verify the exact commit and label the resulting image.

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

Return to the plugin repository. Follow the [build steps](../README.md#build)
to produce an archive, or use the verified candidate from the release PR.
Replace the example filename with that archive. Run the two modes in sequence.

```bash
bash ops/check-host.sh output/local-kaneo-wiki-0.3.0.tgz
bash ops/check-host.sh output/local-kaneo-wiki-0.3.0.tgz --files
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
command. Sign up a test account at `http://127.0.0.1:42881` and follow
the [browser checks](wiki-editor.md#pilot-checks). Press Enter to stop.
Exiting tears down only that run's containers, network and temporary runtime.
Temporary database and object data are discarded. The optional
`WIKI_CHECK_FIXTURE` path creates a new private file of synthetic logins for
browser automation. Keep it outside version control and outside the mount.

## Related documents

- [Installation](../README.md#local-pilot) describes the persistent pilot.
- [Project transfer](wiki-transfer.md#source-approval) covers operator consent.
- [Release process](wiki-releases.md#prepare-a-release) lists the evidence
  required for the release PR.
