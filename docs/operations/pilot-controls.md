---
title: "Compose pilot backups and updates"
description: "Check a local pilot, take a cold snapshot, verify a candidate and recover on a separate installation."
status: ACTIVE
version: "1.1.1"
date: "2026-12-16"
reason: "Point to the separate Wiki maintenance and recovery guide."
tags: [technical, wiki, plugins]
---

# Compose pilot backups and updates

These commands operate on the [original Compose pilot](../../ops/compose.yml).
For the new `./wiki` preview, use [preview backups](maintenance.md#back-up-the-local-preview).

The pilot commands require a local Docker Engine, the
original three containers, dedicated named volumes, a dedicated runtime,
Node.js 24.22.3, Bash, npm, tar and shasum. Use the
[manual procedure](maintenance.md#upgrade-an-existing-pilot) for a custom
host, remote engine, external database, shared storage or additional plugins.

## Select the installation

Run from the repository root. Set `PILOT_PROJECT` to the exact Compose
project name after confirming the installation and Docker context.

```bash
docker context show
docker compose ls --all
export PILOT_PROJECT="${PILOT_PROJECT:?Choose the existing pilot project}"
make pilot-status
```

Status reads the installed Wiki version and Docker service states. MinIO
has no health check by default. Confirm downloads separately. The controls
check Compose provenance, the runtime mount, PostgreSQL and MinIO volumes,
and database and storage destinations. They never select a default pilot.
Backup and update require exclusive mounts. Another container using the
same runtime path or either named volume blocks these operations even
when stopped. Investigate the other installation before proceeding.

## Back up a stopped pilot

Schedule exclusive downtime. Ask editors to save or download drafts,
block traffic and suspend all writers. Keep the same Compose files for
every command. For split origins use both files in `COMPOSE_FILE` as
shown in the commented example.

```bash
export COMPOSE_PROJECT_NAME="$PILOT_PROJECT"
export COMPOSE_FILE=ops/compose.yml
# For split origins use the following value instead
# export COMPOSE_FILE=ops/compose.yml:ops/compose.split.yml
docker compose stop kaneo
docker compose stop postgres minio
export PILOT_BACKUP="$HOME/wiki-backup-$(date -u +%Y%m%dT%H%M%SZ)"
make pilot-backup
```

Stop on any error. The backup needs a **new directory** under an existing
private directory outside the checkout or directly under `output/`.
Use an absolute physical path. All three services stay stopped.

| File | Contents |
| --- | --- |
| `postgres.tar` | PostgreSQL data directory, including roles and both databases |
| `minio.tar` | Entire MinIO data volume, including metadata and history-only files |
| `kaneo.tar` | Runtime with installed packages and host configuration |
| `manifest.json` | Project, container and image IDs, stop times, timestamp and SHA-256 digests |

The script writes the manifest last after comparing each archive with a
second read of its stopped mount. Discard incomplete backups from the
recovery plan. Preserve the Compose files, image versions and credentials
separately. Encrypt backups and keep a protected copy off the machine.
These physical snapshots require compatible images and architecture.

For backup alone, resume the unchanged services in order after the checks.
For an update, leave them stopped.

```bash
docker compose start --wait postgres minio
docker compose start --wait kaneo
make pilot-status
```

## Apply a verified update

Rehearse [recovery](#recover-on-an-isolated-copy) and the update on a
separate copy. Set `PILOT_ARCHIVE` to the trusted package path and
`PILOT_SHA256` to the independently [verified digest](releases.md#verify-a-download).
Keep traffic blocked. Use the same project and backup variables as above.

```bash
export PILOT_ARCHIVE="${PILOT_ARCHIVE:?Choose the verified Wiki tarball}"
export PILOT_SHA256="${PILOT_SHA256:?Supply the expected lowercase SHA-256}"
make pilot-update
make pilot-status
```

Updates require a backup made within the last hour during the same
uninterrupted stop. The script compares the package checksum, manifest,
all three archives and current mount contents before staging. After any
restart, data change or expiration, take a new backup in a new directory.
The time limit only affects update eligibility.

The candidate must have the same or a newer stable version. It must
preserve every installed SQL migration byte for byte in the original
order. Only new migrations at the end are allowed. The script compares
the files while the stores are offline. The packed migrator checks the
database ledger after startup.

The installer stages the candidate under `output/pilot-*/`, starts the
stores and runs the packed migrator. It preserves the previous runtime in
`previous/` inside the staging directory, switches the runtime, starts the
original host and checks health and plugin loading. Check a page, history,
permissions and a historical download before reopening access.

## Recover on an isolated copy

On failure keep traffic blocked. Check service states and stop any running
host before investigating. If migration may have started, keep the old
writer offline. Preserve later edits separately before restoring. Restore
the entire set together. Reverting the package alone can leave incompatible
data. Keep the original volumes untouched.

1. On a separate, isolated Docker engine, prepare a clean checkout with
   the original Compose configuration, secrets and exact images. Confirm
   a new project name, empty volumes, an absent runtime and unused ports.
   Verify all three archive hashes against the protected manifest.
2. With `PILOT_BACKUP` pointing to the verified copy, set `COMPOSE_FILE`
   as above and `COMPOSE_PROJECT_NAME` to the new recovery project.
   Restore **only into the new, empty installation**. These commands
   write raw data to its volumes and runtime.

```bash
mkdir ops/runtime
tar -xf "$PILOT_BACKUP/kaneo.tar" -C ops/runtime
docker compose create --pull never postgres minio
docker cp -a - "$(docker compose ps -aq postgres):/var/lib/postgresql/data" < "$PILOT_BACKUP/postgres.tar"
docker cp -a - "$(docker compose ps -aq minio):/data" < "$PILOT_BACKUP/minio.tar"
docker compose up -d --wait --pull never postgres minio
docker compose up -d --wait --pull never kaneo
make pilot-status PILOT_PROJECT="$COMPOSE_PROJECT_NAME"
```

Check both databases, access, history and file downloads before
switching traffic. Keep writers suspended until the restored state
is accepted. For another update, take a fresh backup on that installation.

## Rehearse with synthetic data

With the three pilot images already available locally, run the following
from the repository root against a trusted package. The script creates
two disposable projects without publishing ports. It checks refusals,
restores the archives, verifies a history-only attachment, reinstalls
the package and checks host health. To exercise a different baseline,
pass its trusted archive as a second argument. It must include the packed
migrator and support material history. Cleanup removes only the generated
projects, their volumes and temporary files.

```bash
bash ops/pilot-control-check.sh "${PILOT_ARCHIVE:?Choose a trusted package}"
```

## Related documents

- [Maintenance](maintenance.md) covers configuration and migrations.
- [Release verification](releases.md) explains how to check the package.
- [Documentation index](../README.md) lists the available operator guides.
