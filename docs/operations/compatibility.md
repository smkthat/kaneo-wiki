---
title: "Can my Kaneo instance run Wiki?"
description: "Check host compatibility and prerequisites before installing Wiki or moving data."
status: ACTIVE
version: "1.0.0"
date: "2026-12-14"
reason: "Distinguish the tested Kaneo source build from releases that cannot load Wiki."
tags: [reference, wiki, plugins]
---

# Can my Kaneo instance run Wiki?

Use this guide to decide whether to test Wiki on your infrastructure. The
[operator guide](installation.md) covers installation and recovery procedures.

> [!WARNING]
> **Experimental preview. Production use is at your own risk.**
> Installation, migration and rollback can interrupt service or lose data.
> Test on a separate instance and verify a restore before switching.
> Wiki comes without warranty. See the [MIT license](../../LICENSE) for
> the full warranty and liability terms.

## Check compatibility first

The [Kaneo Plugin Host][plugins] loads external packages into the server.
Check the source revision of the image you run. The tested host reports
`2.50.0` internally, so matching the version string in the
[Wiki manifest](../../plugins/wiki/package.json) alone cannot establish compatibility.

| Kaneo build | Wiki | Evidence | Decision |
| --- | --- | --- | --- |
| [v2.52.0][release] | 0.3.0 | This release lacks Plugin Host. | Incompatible |
| [Source commit 91e5d74f][host] | 0.3.0 | The project pilot ran this build with Plugin API v1. | Tested on the pilot |
| Other builds | 0.3.0 | [Check the exact build and package together](../development/host-check.md). | Unverified |

Last reviewed on 14 December 2026. A successful pilot establishes that the
tested combination runs. Assess security, capacity and recovery separately.

## Prepare the server

- **Host access.** The server operator installs a trusted package, configures
  Kaneo and restarts it. Workspace administrators enable installed plugins.
  If you use managed Kaneo Cloud, ask the operator whether Wiki is installed.
  We have not confirmed its availability there.
- **Database.** Create a separate PostgreSQL database and user for Wiki on
  the same or another server. Provide `WIKI_DATABASE_URL` to both Kaneo
  and the [migration job](installation.md#migrations).
- **Optional file storage.** For uploads and ZIP downloads, configure a
  [private S3-compatible bucket](installation.md#storage), scoped credentials,
  a browser-accessible endpoint and CORS for your web app.
- **Collaboration.** Editing and synchronization work without S3. Wiki runs in
  Kaneo and uses its [authenticated HTTP routes](../decisions/host-integration.md#operating-limits).
  There is no separate synchronization service to deploy.

## Choose an installation path

### Evaluate on a clean instance

1. [Build the pinned host](../development/host-check.md#build-the-host) or confirm
   the provenance of your existing image. Review the plugin code and verify
   the package checksum. Plugins run with the host's privileges.
2. [Install the trusted archive](installation.md#install-the-package) in the plugin
   runtime with npm. Register Wiki in [kaneo.config.mjs](../../ops/kaneo.config.mjs).
   Set `KANEO_CONFIG` to its path in the host and supply secrets through the environment.
3. Run migrations against the Wiki database. Stop on any error. Verify that
   `kaneo plugin check` reports zero failures, then start Kaneo and check
   `/api/health`.
4. As a workspace administrator, enable Wiki in **Settings → Workspace → Plugins**.
   [Test reader and editor access](../development/host-check.md#pilot-checks),
   a saved revision and file downloads if configured.

### Move an existing instance or switch back

**Rehearse on an isolated copy first.** Record the exact source and target
builds. [Pause writes and back up](installation.md#upgrade-an-existing-pilot)
both databases, configuration, packages and files, including those retained
only by history. Verify a restore. A page ZIP contains only current materials.

To suspend Wiki, [disable it in the workspace](installation.md#disable-wiki-or-stop-the-pilot).
Keep its database, bucket and configuration. Before switching images, check
that the target supports the existing Kaneo database schema. Never run an
older writer against an incompatible schema. A
[snapshot rollback](installation.md#rollback) loses subsequent writes.

A bundled Kaneo image and automated migration in either direction are under
consideration. This preview does not include them.

## Related documents

- [Documentation index](../README.md) lists the available guides.
- [Development setup](../development/setup.md) covers a local checkout.
- [Pilot controls](pilot-controls.md) cover offline backup and update checks.
- [Project overview](../../README.md) introduces the editor and collaboration.

[host]: https://github.com/usekaneo/kaneo/commit/91e5d74fee1be5693c86c91e1328d32a2369b928
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[plugins]: https://kaneo.app/docs/core/plugins
