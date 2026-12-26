---
title: "Develop Wiki locally"
description: "Build and test the plugin, then run Kaneo with persistent or disposable data."
status: ACTIVE
version: "1.1.10"
date: "2026-12-26"
reason: "Specify the exact development host and isolate earlier persistent environments."
tags: [technical, wiki, plugins]
---

# Develop Wiki locally

Develop on a persistent local host and test on disposable hosts. Use synthetic
data in both. To try Wiki, use the [Docker preview](../operations/installation.md).

## Compatibility

The development candidate, preview, pilot template and standard checks use [`b93f839e`][host] from
[Kaneo core `main`](https://github.com/usekaneo/kaneo/tree/main) with Plugin API v1.
Verify the [image revision](host-check.md#build-the-host). The [manifest](../../plugins/wiki/package.json)
sets `engines.kaneo` to the host's internal version, `2.53.0`. Stable `v2.53.0` lacks Plugin Host.
Keep [published packages](../operations/compatibility.md#check-compatibility-first)
with their original host and checkout.

## Repository map

| Path                                                     | Contents                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [plugins/wiki/src](../../plugins/wiki/src)               | Plugin entry points, domain logic, server and web UI                                    |
| [plugins/wiki/tests](../../plugins/wiki/tests)           | User flows, storage and permission checks                                               |
| [plugins/wiki/migrations](../../plugins/wiki/migrations) | Ordered SQL files. Preserve applied files and their checksums.                          |
| [plugins/wiki/scripts](../../plugins/wiki/scripts)       | Build, license, migration and legacy import tools                                       |
| [vendor](../../vendor)                                   | Pinned SDK and editor with [provenance](licensing.md#source-provenance)                 |
| [ops](../../ops)                                         | Compose files, host checks, pilot controls and release scripts                          |
| [.github/workflows](../../.github/workflows)             | PR verification and release automation                                                  |
| [docs](../README.md)                                     | Current guides and integration decisions                                                |
| `.work/<branch>/`                                        | Shared branch notes                                                                     |
| `output/<branch>/`                                       | Ignored drafts and test evidence. Check [reserved paths](commands.md#branch-materials). |
| `output/dev/`                                            | Persistent development configuration and credentials                                    |
| `output/wiki-release/`                                   | Local packages and checksums                                                            |
| `ops/runtime/`                                           | Ignored installation mounted by the operator’s Compose pilot                            |

Use `ops/preview/` for the local demo, `ops/dev/` for the persistent development
host and `ops/pilot/` for the original pilot controls. The pilot Compose files,
database initializer, storage policy and credentials keep their original paths.
The [package installer](../operations/installer.md) lives in `ops/install/`.
Shared host checks live in `ops/host/`. Use `ops/checks/` for project, disposable
host and browser checks, and `ops/release/` for packaging and publishing.
Run `make test-ops` to test these tools without scanning installed pilot packages.

Keep plugin code and tests under `plugins/<id>/`. Never clear the entire
`output/` tree during a build.

## Build

Use Git, GNU Make, Node.js 24.22.3 and pnpm 10.32.1. With nvm, run `nvm use`
to select the installed version from [.nvmrc](../../.nvmrc). The
[workspace manifest](../../package.json) requires at least Node.js 24.15.0.
Run these commands at the root of a full checkout with tags. Packaging and
upgrade checks read the [migration baseline](../operations/releases.md#migration-baseline)
from Git history.

```bash
make install
make check
make pack
```

Installation uses the frozen lockfile and enables the Husky
[pre-commit hook](commands.md#source-layout-and-checks) in Git checkouts.
Check the test results and skips.
`make pack` generates `plugins/wiki/dist/openapi.json` and prints the archive
path and SHA-256. Test that exact archive. The plugin manifest determines its version.

## Start a development host

[Build the pinned host image](host-check.md#build-the-host) with local Docker
and Compose v2 in a separate Kaneo checkout. Return to the plugin repository
to check tools and ports, then start the services. Use a fresh checkout for a
different host revision. Startup refuses an older or missing revision in an
existing `output/dev/.env` before changing services. Keep the saved settings
and volumes with the original checkout for recovery.

```bash
make doctor
make dev
```

1. Open `http://127.0.0.1:43881` in a separate browser profile. Cookies can
   span ports on the same host.
2. Create a test workspace and project. In **Settings**, select **Plugins**
   under the workspace name and enable Wiki.
3. Open **Wiki**, create a page and save it. Stop with `make dev-stop`.
   Restart with `make dev` and check the saved page. Use `make dev-logs` for logs.

See the [development variables](../reference/environment.md#development).
Keep `output/dev/.env` private. It holds credentials for this checkout's
persistent volumes. If the file is lost, restore it before restarting.
MinIO uses port 43883. Set `WIKI_DEV_MINIO_IMAGE` to a trusted compatible
image if the default is unavailable.

### Start without object storage

To skip MinIO, use this command for every start.

```bash
WIKI_DEV_FILES=0 make dev
```

You can still write and review pages. Uploads, file downloads and ZIP exports
require object storage. For file checks without MinIO, use the
[disposable host](host-check.md#verify-the-package) with Moto.

## Full local checks

Review third-party changes first. Keep untrusted code in a disposable,
unprivileged environment. For trusted changes, build the host image,
install Chromium once and run the suite.

```bash
pnpm exec playwright install chromium
make ci
```

For installed Chrome, use `WIKI_BROWSER_CHANNEL=chrome make ci` instead.
Docker supplies the PostgreSQL tools. Run host checks sequentially to keep
loopback ports 42881 (Kaneo) and 42883 (Moto) available.

Expect database, file, browser, migration and restore checks. Report failures
and skips with the commit, package SHA-256 and host revision. Use the
[browser checklist](host-check.md#pilot-checks) for manual acceptance.

### Targeted tests

For database tests, set `WIKI_TEST_DATABASE_URL` to a disposable database
before running `pnpm test`. The tests create and drop schemas. For file tests, also set
`WIKI_TEST_S3_ENDPOINT`, `WIKI_TEST_S3_BUCKET`, `WIKI_TEST_S3_ACCESS_KEY`
and `WIKI_TEST_S3_SECRET_KEY` for disposable test storage. Check the skipped
test count before reporting coverage.

## Related documents

[Documentation index](../README.md) · [Command reference](commands.md) ·
[Host integration](../decisions/host-integration.md) · [Contributing](../../CONTRIBUTING.md) ·
[Releases](../operations/releases.md)

[host]: https://github.com/usekaneo/kaneo/tree/b93f839e648ecf644f1d4af6c4e1ce268ebb5b51
