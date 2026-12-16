---
title: "Can my Kaneo instance run Wiki?"
description: "Check host compatibility and prerequisites before installing Wiki or moving data."
status: ACTIVE
version: "1.0.4"
date: "2026-12-16"
reason: "Distinguish the tested Compose build from releases without Plugin Host."
tags: [reference, wiki, plugins]
---

# Can my Kaneo instance run Wiki?

Use this guide to decide whether to test Wiki on your infrastructure. The
[quick start](installation.md) builds the supported preview automatically.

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
| [v2.53.0][release53] | 0.3.0 | The [release source check][guard53] excludes Plugin Host and the plugin loader. | Incompatible |
| [Source commit 91e5d74f][host] | 0.3.0 | Plugin API v1, [local Compose checks](#local-compose-checks) and project pilot. | Tested |
| Other builds | 0.3.0 | [Check the exact build and package together](../development/host-check.md). | Unverified |

## Local Compose checks

On 2026-12-16 two isolated local projects used the [preview build](../../ops/preview.Dockerfile)
on Linux ARM64. The first passed activation, page creation and editing without S3.
Both revisions survived a stop and restart. The second passed attachment and ZIP
downloads against an S3 emulator and browser checks with two editors and a mobile reader.

- Kaneo source revision: `91e5d74fee1be5693c86c91e1328d32a2369b928`.
- Local base image ID: `sha256:5fd8cd022c5e25c7d9a9c31194f0f51a1a6ef5b93ab6b88461488ff3cd0fccd7`.
- Wiki 0.3.0 archive SHA-256: `008f0b8eb85b4dc74ef3b559d22c8371850d5022b78e24559329104b68f4be32`.

These identifiers describe the tested build. Other platforms and rebuilds can
produce different IDs. The image records its host revision, local base ID and
`/kaneo/SHA256SUMS`. No combined image is published. Review
[bundled licenses](../development/licensing.md) before redistribution.

## Prepare the server

- **Host access.** The server operator installs a trusted package, configures
  Kaneo and restarts it. Workspace administrators enable installed plugins.
  If you use managed Kaneo Cloud, ask the operator whether Wiki is installed.
  We have not confirmed its availability there.
- **Database.** Create a separate PostgreSQL database and user for Wiki on
  the same or another server. Provide `WIKI_DATABASE_URL` to both Kaneo
  and the [migration job](maintenance.md#migrations).
- **Optional file storage.** For uploads and ZIP downloads, configure a
  [private S3-compatible bucket](maintenance.md#storage), scoped credentials,
  a browser-accessible endpoint and CORS for your web app.
- **Collaboration.** Editing and synchronization work without S3. Wiki runs in
  Kaneo and uses its [authenticated HTTP routes](../decisions/host-integration.md#operating-limits).
  There is no separate synchronization service to deploy.

## Move an existing instance or switch back

**Rehearse on an isolated copy first.** Record the exact source and target
builds. [Pause writes and back up](maintenance.md#upgrade-an-existing-pilot)
both databases, configuration, packages and files, including those retained
only by history. Verify a restore. A page ZIP contains only current materials.

To suspend Wiki, [disable it in the workspace](maintenance.md#disable-wiki-or-stop-the-pilot).
Keep its database, bucket and configuration. Before switching images, check
that the target supports the existing Kaneo database schema. Never run an
older writer against an incompatible schema. A
[snapshot rollback](maintenance.md#rollback) loses subsequent writes.

The Wiki package includes neither a Kaneo image nor an automated migration
between host builds.

## Related documents

- [Documentation index](../README.md) lists the available guides.
- [Development setup](../development/setup.md) covers a local checkout.
- [Pilot controls](pilot-controls.md) cover offline backup and update checks.
- [Project overview](../../README.md) introduces the editor and collaboration.

[host]: https://github.com/usekaneo/kaneo/commit/91e5d74fee1be5693c86c91e1328d32a2369b928
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[release53]: https://github.com/usekaneo/kaneo/releases/tag/v2.53.0
[guard53]: https://github.com/usekaneo/kaneo/blob/784f16fa3cf7535efecbfe4ed31d44e2f1a327f3/scripts/security/verify-release-source.mjs
[plugins]: https://kaneo.app/docs/core/plugins
