---
title: "Can my Kaneo instance run Wiki?"
description: "Check host compatibility and prerequisites before installing Wiki or moving data."
status: ACTIVE
version: "1.3.2"
date: "2026-12-27"
reason: "Close independent review findings on native boundaries, marked atoms, diagnostics and retained Yjs admission."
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

## Markdown client compatibility

This experimental preview supports one [canonical entity grammar](../user/editor.md#compact-entity-markdown).
It has no legacy codec, compatibility writer, staged activation or client-version
negotiation. Use the same package for the browser and server and reload existing
tabs after an update; mixed preview versions are unsupported.

Recognized old entity documents are converted during explicit
[upgrade maintenance](maintenance.md#compact-source-recovery), with original
revisions and files retained. The runtime has no legacy parsing path. Stored Yjs models are checked against C
before reuse; incompatible generations are retained and retired, while matching
generations remain unchanged. Unsupported source uses the Markdown editor. Visual
history/restore use validated C projections; the original download stays separate.
Malformed or ambiguous records remain source-only with exact recovery. The explicit
current rich fallback is `:::wiki rich <JSON>`.

Back up the complete installation before changing preview packages. A package that
cannot read current C content requires its matching complete backup for rollback;
restore the database and retained objects together. Do not rewrite history to
simulate an older format. Revision restore retains the usual administrator permission
and revision precondition.

## Check compatibility first

Wiki requires [Kaneo Plugin Host][plugins] and Plugin API v1. The published 0.4.0 and 0.4.1
archives require the original host reporting `2.50.0`. Use the matching release checkout,
installer and Compose files for those archives. The [development manifest](../../plugins/wiki/package.json)
requires exactly `2.53.0`. Verify the full revision and archive SHA-256 for each pair.

| Kaneo build                              | Wiki 0.4.0   | Wiki 0.4.1   | Evidence                                                                       |
| ---------------------------------------- | ------------ | ------------ | ------------------------------------------------------------------------------ |
| Kaneo core main at [ed9a40fb][host]      | Tested       | Tested       | [0.4.0](#published-github-040), [0.4.1](#published-041)                        |
| Kaneo core main at [b93f839e][candidate] | Incompatible | Incompatible | Only the [development candidate](#development-candidate) targets this snapshot |
| [91e5d74f][preview]                      | Unverified   | Unverified   | [Historical 0.3.0 checks](#local-compose-checks)                               |
| [v2.52.0][release]                       | Incompatible | Incompatible | No Plugin Host                                                                 |
| [v2.53.0][release53]                     | Incompatible | Incompatible | [Release source check][guard53] excludes Plugin Host and the plugin loader     |
| Other builds                             | Unverified   | Unverified   | [Test the exact build and package together](../development/host-check.md)      |

## Development candidate

This local build keeps version 0.4.1 until a release PR assigns a new version.
Its filename is the same as the published archive. Use the digest below to identify
the tested bytes. Keep existing installations on the [published pair](#published-041).

| Field                              | Local qualification on 2026-12-26                                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host                               | `usekaneo/kaneo@b93f839e648ecf644f1d4af6c4e1ce268ebb5b51` from `main`, Plugin API v1                                                                                                              |
| Local Docker image ID, Linux ARM64 | `sha256:eefba6c280a3407b65a99313b1a52292e6c994d65c70466f62449ea2b4800de7`                                                                                                                         |
| Local archive SHA-256              | `6eddd9132483e58f8fe7de9deb6efbb3f40bf7216880561507444842f927fdae`                                                                                                                                |
| Loader                             | CLI checks passed for both matching pairs. The new host rejected the published npm 0.4.1 archive before startup.                                                                                  |
| Local CI                           | All 665 Wiki tests passed with PostgreSQL and S3. Both fresh installation modes, restricted keys and permissions passed.                                                                          |
| Chrome                             | Two editing clients passed collaboration and offline recovery checks.                                                                                                                             |
| WebKit                             | Partial coverage. The native task panel failed in Kaneo’s comment editor on [both pairs](#webkit-task-navigation).                                                                                |
| Preview                            | The separately built preview passed the plugin loader check as the unprivileged application user.                                                                                                 |
| Upgrade on disposable data         | From published npm 0.4.1 on `ed9a40fb`, core went from 82 to 84 applied migrations. The legacy timestamp and null zone, two Wiki revisions and MinIO object survived.                             |
| Pilot controls                     | The [synthetic rehearsal](pilot-controls.md#rehearse-with-synthetic-data) used the verified image ID and passed refusal, cold restore, retained attachment and update checks with built-in Gantt. |
| Cold recovery                      | A separate project restored both databases, MinIO and runtime on the old image with 82 core migrations. The same task, both revisions and the object were verified.                               |

Use [the host check](../development/host-check.md) for a fresh test and
[rehearse a host change](maintenance.md#rehearse-a-host-change) before any proposed cutover.
This evidence covers only the identified pair on disposable data. Stable [v2.53.0][release53]
has the same version string and lacks Plugin Host.

### WebKit task navigation

WebKit remains unqualified for task navigation. On this candidate, following a
linked task from Wiki failed on the native Kaneo task route. On `ed9a40fb` with
published npm 0.4.1, opening that route directly also failed without going through
Wiki. Both failures came from `/assets/comment-editor-*.js:90:3161` with
`TypeError: null is not an object (evaluating 'this.commandManager.commands')`.

## Published 0.4.1

This record qualifies the exact archive published on GitHub and npm. It does not
extend qualification to other host revisions, platforms or rebuilt archives.

| Field                        | Verified value                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verification date            | 2026-12-20, Asia/Magadan (2026-12-19 UTC)                                                                                                                  |
| Package                      | `kaneo-plugin-wiki@0.4.1`, npm channel `experimental`                                                                                                      |
| Release source               | `df24e686b137245fc95bb606f6a77cdcf3cca65e`, tag `wiki-v0.4.1`                                                                                              |
| Canonical archive            | `kaneo-plugin-wiki-0.4.1.tgz`                                                                                                                              |
| Archive SHA-256              | `0e8e63cd76e6d5e0d6cdc6bcc9c8bb34fd619384ce8504a990b4b7c729c22c2a`                                                                                         |
| Host                         | `usekaneo/kaneo@ed9a40fb66dfc2a756e1023b294033dfd0b57017`, main snapshot, Plugin API v1                                                                    |
| Host test topology           | Linux ARM64 containers, Node-based host, one Kaneo process                                                                                                 |
| Local release suites         | 85 operations tests and all 550 Wiki tests passed, including PostgreSQL/S3                                                                                 |
| Migration and recovery       | Fresh, repeat and concurrent migrations, checksum rejection, lock timeout, failed SQL, interruption and backup/restore passed                              |
| Exact CI archive host checks | Permissions, restricted keys, workspace isolation and handoff, retained history, S3/ZIP/CORS and responsive layouts passed                                 |
| Browser checks               | Two editors, offline recovery, task cards, label conflicts, Markdown, keyboard and focus passed                                                            |
| npm verification             | Downloaded bytes match the GitHub archive; isolated installation and `npm audit signatures` verified one registry signature and one provenance attestation |
| npm tags after publication   | `experimental=0.4.1`; `latest=0.4.0`                                                                                                                       |

The [candidate CI](https://github.com/smkthat/kaneo-wiki/actions/runs/50507958415)
passed before the exact CI archive was downloaded and tested on the pinned host
with S3 and browser clients. Its 59 files match the locally tested build, allowing
only JSON dependency key ordering differences.
The [release pipeline](https://github.com/smkthat/kaneo-wiki/actions/runs/50508639487)
then published the [GitHub release](https://github.com/smkthat/kaneo-wiki/releases/tag/wiki-v0.4.1).
The downloaded release archive is byte-identical to the tested CI archive.

The [OIDC publication](https://github.com/smkthat/kaneo-wiki/actions/runs/50509088202/attempts/3)
succeeded without the bootstrap token and published
[the npm package](https://www.npmjs.com/package/kaneo-plugin-wiki/v/0.4.1).
Registry visibility took approximately four minutes; the bounded post-publication
check completed successfully. npm availability and provenance establish artifact
identity, while host compatibility rests on the separate host checks above.

Runtime and SQL files are unchanged from 0.4.0. No new migration is required.
Keep the [upgrade and rollback procedure](maintenance.md#upgrade-an-existing-pilot),
dedicated Wiki database and optional private S3 storage. Collaboration remains
single-process; this record does not qualify multiple replicas, Redis/WebSocket
collaboration, stable Kaneo builds without Plugin Host or managed Kaneo Cloud.
Reproduce checks using the [release rehearsal](releases.md#rehearse-without-publishing)
and [host checks](../development/host-check.md).

## Published GitHub 0.4.0

The [Wiki 0.4.0 release](https://github.com/smkthat/kaneo-wiki/releases/tag/wiki-v0.4.0)
was published on 2026-12-19 from `f6e7decc6a77f6d61b6b9e2fe6aaf6b54e44ce3d`.
Its canonical `kaneo-plugin-wiki-0.4.0.tgz` has SHA-256
`87541b1d5672c98d3004eed152a5afab2fb03376b699a79fd3faa8f38d1cf140`.
Use its attached `SHA256SUMS` for installation; earlier candidates below retain
separate identities.

The [release pipeline](https://github.com/smkthat/kaneo-wiki/actions/runs/50483188358)
passed 82 operations tests and all 550 Wiki tests with PostgreSQL/S3, then published
and rechecked both assets. The downloaded release archive matches its checksum,
tag and source. All 59 members have the same metadata and executable/SQL/license
bytes as the separately host-tested candidate; manifest values are identical,
with only dependency key ordering differing between some builds.

This qualification remains limited to Plugin API v1 on the pinned `ed9a40fb`
Linux ARM64 host, one process, as detailed below. GitHub release availability
and [npm publication](releases.md#prepare-npm-publication) remain separate stages.

## Wiki 0.4.0 candidate

This record identifies local and CI qualification before publication. Check
[GitHub Releases](https://github.com/smkthat/kaneo-wiki/releases) for published
artifacts. The npm channel is `experimental`. Rebuilt archives need their own
digest and qualification; a matching manifest version does not identify their bytes.

| Field                 | Verified value                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Date                  | 2026-12-19                                                                                                                                                                                              |
| Package               | `kaneo-plugin-wiki@0.4.0`                                                                                                                                                                               |
| Package source commit | `8281a3cb899eee1a5bc4979c361ce475ec961659` on `release/wiki-165-v0.4.0`; later qualification-only documentation does not alter package inputs                                                           |
| Archive SHA-256       | `8feeb33290542939895359c8c1526b02cb11526c6ae1672b2b3066b276e8ad91`                                                                                                                                      |
| Host                  | `usekaneo/kaneo@ed9a40fb66dfc2a756e1023b294033dfd0b57017`, main snapshot, Plugin API v1                                                                                                                 |
| Local host image ID   | `sha256:042f59b340058eee600035744baa5ac970e542b0f4cb8fce1a7860b8d02ba668`                                                                                                                               |
| Platform and topology | Linux ARM64 containers, Node-based host, one Kaneo process; other pairs remain unqualified                                                                                                              |
| Command               | `WIKI_BROWSER_CHANNEL=chrome make release-check release-prepare`                                                                                                                                        |
| Automated suites      | 76 operations tests and all 550 Wiki tests passed, with PostgreSQL and S3 enabled                                                                                                                       |
| Upgrade and recovery  | Fresh/nonempty/repeat/concurrent migrations, checksum rejection, lock timeout, failed SQL and client interruption passed; backup restores from 007, 008 and 011 passed                                  |
| Old-page cutover      | Packed 007 → migration → guarded refusal → offline label preview/apply → guarded startup passed; YAML/BOM, trash, multiple projects, rollback on malformed source, ledger rejection and retries covered |
| Host and browser      | Restricted keys, permissions, workspace handoff, retained history, S3/ZIP/CORS, five viewports, keyboard/focus, two editors, offline recovery and label conflicts passed                                |
| Packaging             | Manifest/OpenAPI versions, immutable SQL and third-party notices passed; npm dry-run on the same archive with `--tag experimental --ignore-scripts` passed                                              |
| Reproduce             | [Release rehearsal](releases.md#rehearse-without-publishing), [host checks](../development/host-check.md) and [full local suite](../development/setup.md#full-local-checks)                             |

The separately downloaded [CI run 199](https://github.com/smkthat/kaneo-wiki/actions/runs/50481448416)
archive has SHA-256 `cf8a677769c849b512ca554bddf964f5593e50df5753b6d609833bd763dfdcea`.
It passed the real-host/S3/Chrome check with two editors after download. Its
59 members match the local archive except for the order of two `devDependencies`
keys in `package.json`; the manifest values are identical. Treat these as two
qualified byte sequences, and use the checksum attached to the selected release.
This comparison and the independent review did not publish a package.

A local npm dry-run does not verify account ownership, Trusted Publisher/OIDC or
provenance generation. No tag, release, npm version or deployment was created by
this rehearsal. The [manual npm workflow](releases.md#prepare-npm-publication)
remains a separate owner-authorized operation after a published GitHub release.

## Readiness qualification

Treat every archive as a separate artifact even when the version is unchanged.
The following record is a rehearsal of the development package, not a published
release or qualification of all future packages with the same version.

| Field                   | Verified value                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Date                    | 2026-12-19                                                                                                                                                                                  |
| Wiki package            | `kaneo-plugin-wiki@0.3.0`, development package before the 0.4.0 candidate                                                                                                                   |
| Archive SHA-256         | `910bac79653e4209d8a29d59617dd415e5951c4c0c456c339d9dfb53898ac9ba`                                                                                                                          |
| Package source baseline | `b30384a1de8e078a6edbbed49846971bb77f7d2a`; readiness changes add checks and operator documentation                                                                                         |
| Host source             | `ed9a40fb66dfc2a756e1023b294033dfd0b57017`, main snapshot, Plugin API v1                                                                                                                    |
| Local host image ID     | `sha256:042f59b340058eee600035744baa5ac970e542b0f4cb8fce1a7860b8d02ba668`                                                                                                                   |
| Test platform           | Linux ARM64 containers, Node-based host; other platform/build pairs remain unqualified                                                                                                      |
| Migration result        | Passed fresh and nonempty databases, concurrent fresh/upgrade runners, checksum rejection, lock timeout, failed SQL, interrupted client, repeat migration and restore from 007, 008 and 011 |
| Integration result      | Passed full local checks: 550 Wiki tests, PostgreSQL/S3, upgrade/restore and real-host Chrome checks with two clients, restricted keys and responsive layouts                               |
| Reproduce               | [Full local checks](../development/setup.md#full-local-checks) and [migration checks](../development/commands.md#environments)                                                              |

This earlier archive does not contain the offline label reconciliation command.
Its migration checks did not qualify the guarded startup cutover for old YAML/BOM
pages. Rebuild and qualify the 0.4.0 candidate before using that upgrade path.

The stable tag `v2.53.0` resolves to
`784f16fa3cf7535efecbfe4ed31d44e2f1a327f3`. Its complete source tree has no
`apps/api/src/plugin-host/` files. The locally available official `2.53.0` image
reports revision `eefc0f2cf17d09c5bb6e9edd743ffdae6cf59c73`, whose source also
has no Plugin Host. These are separate source identities; the image label is
not treated as proof that its bytes correspond to the tag. Both source checks
exclude plugin installation before any database or configuration changes.
The supported `ed9a40fb` source contains Plugin Host. This is a source-capability
check; runtime compatibility still requires the package/host rehearsal above.

The first release retains the [explicit maintenance upgrade policy](maintenance.md#upgrade-an-existing-pilot).
See the [installation decision](../decisions/installation.md) for accepted storage,
startup fallback and first-release limits.

## Wiki pilot

On 2026-12-17 the [Compose pilot](../../ops/compose.yml) moved from `91e5d74f` to
[`ed9a40fb`][host] on the [`main` branch of usekaneo/kaneo][core]. Pin the exact commit
when rebuilding. Later commits on `main` need their own compatibility check.

- Kaneo core commit: `ed9a40fb66dfc2a756e1023b294033dfd0b57017`.
- Wiki 0.3.0 archive SHA-256: `97d50f077518c1f4174074858a23de6e4e2c641209e7456e26b49ad3abd70165`.

The upgrade rehearsal restored both databases, object storage and the plugin runtime.
After Kaneo migration `0081` and Wiki migration `008`, checksums matched for pages,
revisions, task links, permissions and attachment contents. Separate tests on a fresh
installation covered two editors, a mobile reader and ZIP downloads.

### Upgrade to the build with project labels

Before enabling migration 009, follow the [backup and rollback procedure](maintenance.md#rollback)
and the [editor cutover](../decisions/host-integration.md#label-metadata-and-editor-generations).
Before enabling the upgraded package, run the
[offline label reconciliation](maintenance.md#reconcile-labels-before-startup)
while Kaneo is stopped. Guarded startup cannot expose Wiki settings until this
cutover is complete. The maintenance command checks all heads, including trash,
and fills missing assignments in one transaction per project. Repeating it
preserves source and revisions. Repair invalid source before retrying. Once Wiki
is running, **Wiki settings → Labels → Rebuild label index** remains available.
Filters and counts check the index in a read-only snapshot.
Bulk operations roll back if their work exceeds the 15-second database time budget.
Keep the matching database backup for package rollback.

## Local Compose checks

On 2026-12-17 a fresh `./wiki` preview and the existing `make dev` environment ran
on [`ed9a40fb`][host]. Both passed the health and plugin checks and served the Wiki
client. The preview also passed a second launch. Its Wiki 0.3.0 archive SHA-256 was
`e6366ef3ef6766f36786c799a93f174382ea2d160cfd674ef8308d9a722b6e33`.

The unreleased task-link implementation passed migration 010, repeat migration
and backup restore on a disposable database. On the same pinned host, project
and task guards filtered linked pages for restricted API keys. Moving a task
hid its existing pin and returning it restored visibility without a page revision.
See [task-link recovery](maintenance.md#task-links-after-a-database-outage).

Existing previews reuse their local Docker image with their original checkout.
The development launcher refuses a different host revision. [Back up the preview](maintenance.md#back-up-the-local-preview)
before changing the image or migrating data.

### Previous preview

On 2026-12-16 two isolated Linux ARM64 projects used the
[preview build](../../ops/preview/preview.Dockerfile). Without S3, Wiki activated and
saved a page and an edit. Both revisions survived a restart. With an S3 emulator,
attachment and ZIP downloads passed, as did browser checks with two editors
and a mobile reader.

- Kaneo source revision: `91e5d74fee1be5693c86c91e1328d32a2369b928`.
- Local base image ID: `sha256:5fd8cd022c5e25c7d9a9c31194f0f51a1a6ef5b93ab6b88461488ff3cd0fccd7`.
- Wiki 0.3.0 archive SHA-256: `008f0b8eb85b4dc74ef3b559d22c8371850d5022b78e24559329104b68f4be32`.

Rebuilds can produce different IDs. The image records its host revision, base ID
and `/kaneo/SHA256SUMS`. The project does not publish a combined image. Experimental npm packages and
GitHub release archives are recorded above. For a compatible host, [build the archive](../development/licensing.md#verify-the-package)
or [verify a release archive](releases.md#verify-a-download) when available.
Review [bundled licenses](../development/licensing.md) before redistribution.

## Prepare the server

For managed Kaneo Cloud, ask the operator whether Wiki is available.
For a first installation, follow the [Compose installer guide](installer.md).
It requires the pinned host image and a package with guarded startup migrations.
The original pilot and local preview have separate maintenance procedures.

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

[core]: https://github.com/usekaneo/kaneo/tree/main
[candidate]: https://github.com/usekaneo/kaneo/commit/b93f839e648ecf644f1d4af6c4e1ce268ebb5b51
[host]: https://github.com/usekaneo/kaneo/commit/ed9a40fb66dfc2a756e1023b294033dfd0b57017
[preview]: https://github.com/usekaneo/kaneo/commit/91e5d74fee1be5693c86c91e1328d32a2369b928
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[release53]: https://github.com/usekaneo/kaneo/releases/tag/v2.53.0
[guard53]: https://github.com/usekaneo/kaneo/blob/784f16fa3cf7535efecbfe4ed31d44e2f1a327f3/scripts/security/verify-release-source.mjs
[plugins]: https://kaneo.app/docs/core/plugins
