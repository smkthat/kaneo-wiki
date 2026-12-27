---
title: "Installation and storage boundaries"
description: "Explain the supported installation model and accepted limits of the first experimental package."
status: ACTIVE
version: "1.0.6"
date: "2026-12-27"
reason: "Retain original discussion anchors before verified maintenance normalization."
tags: [technical, wiki, plugins]
---

# Installation and storage boundaries

This decision records the installation model for the first experimental package.
It separates supported behavior from future work. Procedures belong to the
[installer guide](../operations/installer.md), [maintenance guide](../operations/maintenance.md)
and [compatibility matrix](../operations/compatibility.md).

## Distribution and compatibility

Support a verified archive or an exact npm package through the guarded installer
for an existing compatible Kaneo, and a pinned derived image with Compose for a
new instance. An unwrapped upstream `plugin add` is not a qualified fail-safe
startup path. Preserve the
other plugins, settings and their dependency sources. The installer validates
the active configuration and compares the complete plugin inventory before
recording a prepared installation. It never upgrades Kaneo automatically.

The first npm distribution uses the `experimental` channel. Each archive requires
the exact [host and package pair](../operations/compatibility.md#check-compatibility-first).
The development snapshot reports `2.53.0` and includes Plugin Host.
Stable Kaneo `v2.53.0` lacks Plugin Host. Published Wiki 0.4.0 and 0.4.1 use
the earlier snapshot reporting `2.50.0`.
The public registry's availability of Wiki and `@kaneo/config` must be checked
before advertising a direct upstream CLI installation. Publishing Wiki alone
does not establish that the upstream CLI dependency is available. The verified
archive and installer remain the fallback path.

## Data and infrastructure

| Model                                        | Decision                          | Consequences                                                                                                                                           |
| -------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Two databases on one PostgreSQL instance     | Default                           | Separate Wiki database and login; shared capacity and failure domain. Verify effective connection grants and ownership.                                |
| Wiki database on another PostgreSQL instance | Supported                         | Use the same URL contract, migrations, guards and backup/restore procedure. Network and database operations remain the administrator's responsibility. |
| A schema in Kaneo's database                 | Future research                   | Not a first-release requirement. Current guards reject the core database. Schema isolation would need a separate design and rehearsal.                 |
| SDK key/value storage                        | Not selected for document storage | No equivalent relational transactions, joins and row-lock contract is exposed. Converting the store would require a separate redesign.                 |

Two databases on one instance add database/role administration and coordinated
backups without another PostgreSQL service or a plugin storage rewrite. They
share capacity and instance failures. An external Wiki instance adds networking,
service monitoring and separate backup scheduling, using the same plugin code.
A shared core-database schema would require a new migration/namespace design,
permission checks and compatibility tests before relaxing existing guards.
Adopting SDK key/value storage would require replacing the relational store and
re-establishing history and concurrency guarantees; neither redesign is part of
this first release.

The application role owns its dedicated Wiki database without superuser,
database-creation, role-creation, replication or bypass-RLS rights. Provisioning
credentials are used separately. In-process plugins still share the host's trust
boundary; database separation does not sandbox plugin code. Workspace, project,
membership, resource and API-key checks remain mandatory on the server.

Text and collaborative editing work without an object store. Attachments and ZIP
downloads require a private S3-compatible bucket and the necessary browser access.
Use the optional Compose storage profile or an existing endpoint with isolated
credentials. This release offers no local disk adapter or shared core upload API.

One Kaneo process provides collaboration through authenticated HTTP and PostgreSQL
persistence. Redis and WebSocket services are not required. Presence is local to
one process; multiple replicas are outside the tested first-release configuration.
See the [operating limits](host-integration.md#operating-limits).

## Startup, upgrade and recovery

The installer-prepared image retains an independently runnable baseline without Wiki.
Before each launch, its guarded startup checks settings, host compatibility,
plugin inventory and the target schema. It initializes an empty Wiki database or
reopens the exact current schema with completed Markdown data maintenance. A preparation failure selects the baseline,
starts Kaneo without Wiki and reports a redacted failure category. Time limits
bound connection, lock and statement waits.

For 0.4.0, an existing database upgrade is an explicit maintenance step after
stopping writes and verifying a recoverable backup. The migrator applies pending
SQL in one transaction under a database advisory lock and checks previously
applied checksums. Ordinary restart must not silently upgrade an old schema.
The owner accepted this limit for the test release; automatic upgrade with
verified prerequisites is separate future work. The explicit migrator now also
performs bounded automatic Markdown conversion, followed by task projection. It
retains original history and a per-page checkpoint; infrastructure failure leaves
data readiness incomplete and guarded startup refuses. SQL013 also retains old
collaboration states that do not match C before their generations are retired.
SQL014 retains original discussion coordinates before maintenance normalizes verified
ranges to C; ambiguous spans remain unlinked. Fresh initialization
completes empty maintenance. See the [maintenance contract](../operations/maintenance.md#compact-source-recovery).

A loaded plugin can recover when its database becomes available again. A plugin
omitted during startup needs an administrator-controlled restart; hot registration
is not assumed. Re-enabling a compatible installation uses retained data and
current permissions. Disabling or removing a package is not permission to delete
its database, objects or history. Snapshot rollback loses writes made after the
backup; it does not reverse SQL in place.

## Operator paths

- **New instance:** follow [new local Kaneo](../operations/installer.md#new-local-kaneo)
  to inspect the plan, provision separate databases or supply a Wiki database,
  select optional storage, prepare/start the pinned image and enable Wiki in the
  workspace. Verify the first page and collaboration on that exact build.
- **Existing instance:** follow [the existing-host procedure](../operations/installer.md#existing-compose-service)
  to verify the current host and configuration, back up before maintenance,
  prepare the staged package while preserving other plugins, inspect the receipt
  and choose when to activate it. Preparation alone does not change the existing
  container. Explicitly recreate it with the generated Compose command to select
  the prepared image and configuration. Before this first activation, an ordinary
  server reboot retains the previous installation. Later restarts of the prepared
  container use Wiki's guarded startup. Enabling Wiki in a workspace remains separate.

## Related documents

- [Documentation index](../README.md) locates the current guides.
- [Compatibility](../operations/compatibility.md) records exact tested pairs.
- [Installer](../operations/installer.md) owns provisioning and activation steps.
- [Maintenance](../operations/maintenance.md) owns backup, upgrade and recovery.
- [Host integration](host-integration.md) records SDK and process boundaries.
- [Releases](../operations/releases.md) separates preparation, publication and deployment.
