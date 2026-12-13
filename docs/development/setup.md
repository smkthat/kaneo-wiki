---
title: "Develop Wiki locally"
description: "Build and test the plugin, then run Kaneo with persistent or disposable data."
status: ACTIVE
version: "1.0.0"
date: "2026-12-13"
reason: "Give contributors a reproducible setup independent of operator data and credentials."
tags: [technical, wiki, plugins]
---

# Develop Wiki locally

Start here to build the plugin from source. Use the persistent development
project for everyday work and disposable checks for a clean test run. Both
use synthetic data and stay separate from the operator's installation.

## Compatibility

Use [Kaneo at 91e5d74f][host] with Plugin API v1. The full commit is
`91e5d74fee1be5693c86c91e1328d32a2369b928`. Stable `v2.52.0` lacks the
Plugin Host. The `engines.kaneo` value of `2.50.0` in the
[manifest](../../plugins/wiki/package.json) matches the internal version
checked by this build. A version match alone does not establish support.
The [host check](host-check.md#build-the-host) verifies the image's
declared source revision too.

## Repository map

| Location | Ownership |
| --- | --- |
| [plugins/wiki](../../plugins/wiki) | Plugin source, immutable migrations, build scripts and tests |
| [vendor](../../vendor) | Pinned upstream SDK and editor with [provenance](licensing.md#source-provenance) |
| [ops](../../ops) | Compose files and operator scripts. The Makefile keeps the supported commands stable. |
| [docs](../README.md) | Current guides, implementation decisions and archived plans |
| [workflows](../../.github/workflows) | PR verification and release automation |
| `output/` | Ignored packages, local evidence and development credentials |
| `ops/runtime/` | Ignored installation mounted by the operator's Compose pilot |

Keep package-specific code and tests under `plugins/<id>/`. Existing
operator script paths and the migration baseline remain stable across
documentation moves. Never clean the entire output tree as a build step.

## Build

Use Git, GNU Make, Node.js 24.22.3 and pnpm 10.32.1. With nvm, run
`nvm use` to select the pinned Node version after installing it. The
[workspace manifest](../../package.json) declares Node.js 24.15.0 as the
minimum. Start from the repository root with a full Git checkout and tags
so the upgrade checks can read prior migrations.

```bash
make install
make check
make pack
```

Installation uses the frozen lockfile. Check the static and test results,
including skipped tests. The build generates the API contract in
`plugins/wiki/dist/openapi.json`. Packing prints the archive path and
SHA-256. Use that exact path when testing the package. The version comes
from the plugin manifest. Guide versions track documentation revisions.

## Start a development host

Use a local Docker engine with Compose v2. First
[build the pinned host image](host-check.md#build-the-host) from a separate
Kaneo checkout, then return to the plugin repository. Check the prerequisites
and ports before starting the development services.

```bash
make doctor
make dev
```

Use a separate browser profile for local development. Cookies can be shared
across ports on the same host. Open the address printed by `make dev` on
loopback port 43881. Create a test
workspace and project, and enable Wiki under **Settings → Workspace → Plugins**.
Open **Wiki**, create a page and save it. Inspect startup with `make dev-logs`.
Stop with `make dev-stop`. Restart with `make dev` and check the saved page.

Keep the generated `output/dev/.env` file private and available for future
starts. It contains credentials for this checkout's persistent volumes.
The development object store uses port 43883. Set `WIKI_DEV_MINIO_IMAGE`
to select a trusted, compatible local MinIO build if the default image is
unavailable.

### Start without object storage

On a fresh machine without a trusted MinIO image, use the following command
in place of `make dev`. Keep the same setting when restarting this setup.

```bash
WIKI_DEV_FILES=0 make dev
```

You can write and review pages on port 43881. Attachments and ZIP exports
require storage. For file checks without MinIO, use the
[disposable host](host-check.md#verify-the-package) with Moto.

## Full local checks

Review third-party changes before running them. Use a disposable,
unprivileged environment for untrusted code. After building the host image,
install Chromium once and run the complete local suite.

```bash
pnpm exec playwright install chromium
make ci
```

With a compatible local Chrome installation, use
`WIKI_BROWSER_CHANNEL=chrome make ci` instead. Docker supplies the PostgreSQL
tools. The disposable host uses loopback port 42881 and the S3 emulator
uses 42883. Run host checks sequentially to avoid port conflicts. Expect
isolated database, file, browser, migration and restoration checks. Report
any failures or skipped scenarios with the commit, package checksum and
host revision. For manual acceptance use the
[browser checklist](host-check.md#pilot-checks).

### Targeted tests

To include database tests, point `WIKI_TEST_DATABASE_URL` at an isolated
test database before running `pnpm test`. For file scenarios, also set
`WIKI_TEST_S3_ENDPOINT`, `WIKI_TEST_S3_BUCKET`, `WIKI_TEST_S3_ACCESS_KEY`
and `WIKI_TEST_S3_SECRET_KEY` for disposable test storage. Check the skipped
test count before reporting coverage.

## Repository layout

| Path | Contents |
| --- | --- |
| `plugins/wiki/src/` | Plugin entry points, domain logic, server and web UI |
| `plugins/wiki/tests/` | Vitest suites for user flows, storage and permissions |
| `plugins/wiki/migrations/` | Ordered SQL files. Preserve applied files and their checksums. |
| `plugins/wiki/scripts/` | Build, license, migration and legacy import tools |
| `vendor/` | Pinned SDK and editor code with upstream provenance and licenses |
| `ops/` | Compose files, host checks, pilot controls and release scripts |
| `docs/` | [Current guides and archived decisions](../README.md) |
| `output/` | Ignored packages, evidence, temporary fixtures and persistent development state |

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Command reference](commands.md) explains each Make target and its inputs.
- [Host integration](../decisions/host-integration.md) covers SDK boundaries
  and compatibility checks.
- [Contributing](../../CONTRIBUTING.md) explains review and evidence requirements.
- [Releases](../operations/releases.md) covers version changes and packaging.

[host]: https://github.com/usekaneo/kaneo/tree/91e5d74fee1be5693c86c91e1328d32a2369b928
