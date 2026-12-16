---
title: "Can my Kaneo instance run Wiki?"
description: "Check host compatibility and prerequisites before installing Wiki or moving data."
status: ACTIVE
version: "1.0.6"
date: "2026-12-16"
reason: "Require a successful plugin check and database migration before starting Wiki on an existing host."
tags: [reference, wiki, plugins]
---

# Can my Kaneo instance run Wiki?

The [quick start](installation.md) builds a separate local instance.
For an existing server, check the exact Kaneo source revision before installing Wiki.

> [!WARNING]
> **Experimental preview. Production use is at your own risk.**
> Installation, migration and rollback can interrupt service or lose data.
> Test on a separate instance and verify a restore before switching.
> Wiki comes without warranty. See the [MIT license](../../LICENSE).

## Check compatibility first

Wiki 0.3.0 needs [Kaneo Plugin Host][plugins] and Plugin API v1. The tested host
reports `2.50.0` internally. Matching the [manifest](../../plugins/wiki/package.json)
version alone cannot establish compatibility.

| Kaneo build | Wiki 0.3.0 | Evidence |
| --- | --- | --- |
| [Source commit 91e5d74f][host] | Tested | [Local Compose checks](#local-compose-checks) and project pilot |
| [v2.52.0][release] | Incompatible | No Plugin Host |
| [v2.53.0][release53] | Incompatible | [Release source check][guard53] excludes Plugin Host and the plugin loader |
| Other builds | Unverified | [Test the exact build and package together](../development/host-check.md) |

## Local Compose checks

On 2026-12-16 two isolated Linux ARM64 projects used the
[preview build](../../ops/preview.Dockerfile). Without S3, Wiki activated and
saved a page and an edit. Both revisions survived a restart. With an S3 emulator,
attachment and ZIP downloads passed, as did browser checks with two editors
and a mobile reader.

- Kaneo source revision: `91e5d74fee1be5693c86c91e1328d32a2369b928`.
- Local base image ID: `sha256:5fd8cd022c5e25c7d9a9c31194f0f51a1a6ef5b93ab6b88461488ff3cd0fccd7`.
- Wiki 0.3.0 archive SHA-256: `008f0b8eb85b4dc74ef3b559d22c8371850d5022b78e24559329104b68f4be32`.

Rebuilds can produce different IDs. The image records its host revision, base ID
and `/kaneo/SHA256SUMS`. The project publishes neither a combined image nor an
npm package. For a compatible host, [build the archive](../development/licensing.md#verify-the-package)
or [verify a release archive](releases.md#verify-a-download) when available.
Review [bundled licenses](../development/licensing.md) before redistribution.

## Prepare the server

For managed Kaneo Cloud, ask the operator whether Wiki is available.
For a first installation on an existing server, follow these steps as the operator.

1. Create a separate PostgreSQL database and user for Wiki. Set the same
   `WIKI_DATABASE_URL` for the migration job and the Kaneo server.
2. Install the verified package in the target project. Add [Wiki’s entry](../../ops/kaneo.config.mjs)
   to the existing plugin list, preserving other plugins and settings.
3. [Check the installed plugin](maintenance.md#check-the-installed-plugin) and
   [apply migrations](maintenance.md#migrations). Stop on any error.
4. Restart the server only after both checks pass. A workspace administrator
   can then enable Wiki in **Settings → Plugins**.

Only attachments and ZIP export require a [private S3-compatible bucket](maintenance.md#storage)
and browser access. Collaboration uses [authenticated HTTP](../decisions/host-integration.md#operating-limits)
inside Kaneo without a separate synchronization service.

## Move an existing instance or switch back

Rehearse on an isolated copy. Record both builds,
[pause writes and back up](maintenance.md#upgrade-an-existing-pilot) both databases,
configuration, packages and files, including those retained only by history.
Verify a restore. A page ZIP contains only current materials.

To suspend Wiki, [disable it in the workspace](maintenance.md#disable-wiki-or-stop-the-pilot).
Keep its database, bucket and configuration. Before switching images, check that the
target supports the existing Kaneo schema. Wiki provides no automated migration
between host builds. Never run an older writer against an incompatible schema.
A [snapshot rollback](maintenance.md#rollback) loses subsequent writes.

## Related documents

[Documentation index](../README.md) · [Development setup](../development/setup.md) ·
[Pilot controls](pilot-controls.md) · [Project overview](../../README.md)

[host]: https://github.com/usekaneo/kaneo/commit/91e5d74fee1be5693c86c91e1328d32a2369b928
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[release53]: https://github.com/usekaneo/kaneo/releases/tag/v2.53.0
[guard53]: https://github.com/usekaneo/kaneo/blob/784f16fa3cf7535efecbfe4ed31d44e2f1a327f3/scripts/security/verify-release-source.mjs
[plugins]: https://kaneo.app/docs/core/plugins
