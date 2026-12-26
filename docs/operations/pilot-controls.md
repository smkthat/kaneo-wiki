---
title: "Compose pilot backups and updates"
description: "Check the original pilot, take a cold backup, update Wiki and test recovery."
status: ACTIVE
version: "1.1.9"
date: "2026-12-26"
reason: "Pin the verified image ID during recovery and check staged plugins before starting storage."
tags: [technical, wiki, plugins]
---

# Compose pilot backups and updates

Use these commands only for the [original Compose pilot](../../ops/compose.yml)
with its three containers, dedicated named volumes and local runtime.
For `./wiki`, follow [preview backups](maintenance.md#back-up-the-local-preview).
For a custom host, remote engine, external database, shared storage or additional
plugins, use the [manual procedure](maintenance.md#upgrade-an-existing-pilot).

Use a local Docker Engine with Compose, Node.js 24.22.3, GNU Make, Bash, npm,
tar, realpath and shasum. Run commands from the original checkout’s root.

This [pilot template](../../ops/compose.yml) targets the
[development candidate](compatibility.md#development-candidate) on Kaneo `b93f839e`.
Keep pilots on `ed9a40fb` with their original Compose files, host and package.
For a new isolated rehearsal, [build the matching host](../development/host-check.md#build-the-host)
and verify the full revision before creating or recreating services. Run the
following in the same shell and stop on any error.

```bash
bash ops/host/check-engine.sh &&
  PILOT_HOST_IMAGE=$(bash ops/host/check-image.sh --id) &&
  export PILOT_HOST_IMAGE
```

Compose uses that immutable image ID. Without it, Compose can still inspect or stop
containers and provision storage, but cannot create a new Kaneo container.
The Compose startup check rejects a mismatched runtime before Kaneo can migrate its database.

## Pilot credentials

The original pilot reads five independent secrets from the ignored `ops/.env`.
See the [template](../../ops/.env.example) and [variable definitions](../reference/environment.md#original-pilot).
Keep it private (mode `0600`). Use hexadecimal values so passwords work in
database URLs. Clear any exported overrides for those five variables first.
The [local preview](installation.md) manages its own credentials.

**Existing installation.** Supply the credentials for the existing stores
before recreating containers. Changing the file alone leaves both PostgreSQL
roles and the Wiki storage user unchanged. For rotation, schedule downtime,
[back up the pilot](#back-up-a-stopped-pilot) and rehearse the change in isolation.
With Kaneo stopped, change both database passwords, recreate the stores with
the new settings and update the existing MinIO user without changing its
policy. Check both database logins and read an object as the Wiki storage
user. Recreate Kaneo and check an attachment in Wiki. A new `PILOT_AUTH_SECRET`
may require users to sign in again. Verify the old credentials no longer work.

**Empty stores only.** Generate the file once with OpenSSL. The shell refuses
to overwrite an existing file.

```bash
(
  set -eC
  umask 077
  for key in KANEO_DB_PASSWORD WIKI_DB_PASSWORD MINIO_ROOT_PASSWORD WIKI_S3_SECRET AUTH_SECRET; do
    printf 'PILOT_%s=' "$key"
    openssl rand -hex 20
  done > ops/.env
)
```

PostgreSQL runs [the initializer](../../ops/init-db.sql) on an empty volume.
Set `PILOT_PROJECT` to the exact Compose project name. After starting its
MinIO service, run `bash ops/pilot/provision-storage.sh` once to create the bucket,
Wiki user and policy.

### Finish an interrupted storage setup

Use this only if that first run created `wiki-plugin-pilot` and then failed
to create or attach its policy. Keep Kaneo stopped and prevent concurrent
MinIO administration. Keep the same checkout, MinIO container and credentials.
Confirm the local context, project and running MinIO service before continuing.

```bash
docker context show
docker compose --env-file ops/.env -p "${PILOT_PROJECT:?Choose the original project}" -f ops/compose.yml ps minio
```

After correcting the cause of the failure, run the following command.

```bash
bash ops/pilot/provision-storage.sh --resume
```

The script checks the project volume, bucket and user credentials. It requires
an enabled user with no groups or policies. It creates a missing policy or
reuses an unassigned one matching [the Wiki policy](../../ops/minio-policy.json),
then attaches it. It never recreates the user or replaces a key or policy.
On refusal, stop and inspect the installation. Do not remove users or detach
permissions to force a retry. If the policy was already attached, verify
an upload and download in Wiki before opening access.

## Select the installation

Confirm the Docker context and exact Compose project. Set `PILOT_PROJECT`
to that name before running the status check.

```bash
docker context show
docker compose ls --all
export PILOT_PROJECT="${PILOT_PROJECT:?Choose the existing pilot project}"
make pilot-status
```

Status checks the Compose files, mounts, database and storage destinations.
It prints the installed Wiki version and service states. MinIO has no default
health check. Verify downloads separately. Backup and update refuse shared
mounts, even if the other container is stopped.

## Back up a stopped pilot

Schedule exclusive downtime. Ask editors to save or download drafts, block
traffic and suspend all writers. Keep the same project and Compose files
throughout. For split origins, use both files as shown in the comment.

```bash
export COMPOSE_PROJECT_NAME="${PILOT_PROJECT:?Choose the existing pilot project}"
export COMPOSE_FILE=ops/compose.yml
# For split origins use this instead
# export COMPOSE_FILE=ops/compose.yml:ops/compose.split.yml
export PILOT_BACKUP="$HOME/wiki-backup-$(date -u +%Y%m%dT%H%M%SZ)"
make pilot-status &&
  docker compose -p "$PILOT_PROJECT" stop kaneo &&
  docker compose -p "$PILOT_PROJECT" stop postgres minio &&
  make pilot-backup
```

Stop on any error. All three containers must exit cleanly. Choose a **new
directory** by absolute physical path under an existing private directory
outside the checkout or directly under `output/`.

| File            | Contents                                                                    |
| --------------- | --------------------------------------------------------------------------- |
| `postgres.tar`  | PostgreSQL data directory, roles and both databases                         |
| `minio.tar`     | Entire MinIO volume, including metadata and history-only files              |
| `kaneo.tar`     | Runtime with installed packages and host configuration                      |
| `manifest.json` | Project, container and image IDs, stop times, timestamp and SHA-256 digests |

The [script](../../ops/pilot/pilot-control.mjs) rereads each stopped mount and compares
its digest with the archive before writing the manifest. Exclude incomplete backups
from recovery. Save the Compose files, matching images and credentials separately.
Encrypt the backups and keep a protected copy off the machine.

**For an update, leave all services stopped.** For backup alone, resume the
unchanged services after verification.

```bash
make pilot-status &&
  docker compose -p "$PILOT_PROJECT" start --wait postgres minio &&
  docker compose -p "$PILOT_PROJECT" start --wait kaneo &&
  make pilot-status
```

## Apply a verified update

Rehearse [recovery](#recover-on-an-isolated-copy) and the update on an isolated
copy first. Keep traffic blocked. Use the same project and backup variables.
Set `PILOT_ARCHIVE` to the trusted tarball and `PILOT_SHA256` to its independently
[verified digest](releases.md#verify-a-download).

```bash
export PILOT_ARCHIVE="${PILOT_ARCHIVE:?Choose the verified Wiki tarball}"
export PILOT_SHA256="${PILOT_SHA256:?Supply the expected lowercase SHA-256}"
make pilot-update && make pilot-status
```

Both backup creation and the update’s backup check must finish within one hour
of starting the backup, during the same uninterrupted stop. The script compares
the manifest, archives and live mount contents. After a restart, data change or
expiry, take a fresh backup in a new directory. Older backups remain usable for recovery.

An update checks the stopped host image's full revision and the package's exact
engine before staging. An older host can still be inspected and backed up.
Use a [separate rehearsal](maintenance.md#rehearse-a-host-change) for a host change.

The candidate must match or exceed the installed stable version and include
the packed migrator. It may only append SQL migrations. The script checks
the archive digest, migration order and exact SQL bytes while the stores are
offline. It stages the package under `output/pilot-*/` and checks plugin loading
on the stopped container's exact image. The check runs without a network,
with synthetic settings and read-only mounts of the candidate and policy.
A refusal leaves the stores stopped and the original runtime in place. Only
after a successful check does the script start the stores and run the migrator
against the database ledger.

The script moves the old runtime to `previous/` in the staging directory,
switches runtimes, starts the original host and checks health and plugin loading.
Check the installed version, a page, history, permissions and a historical
download before reopening access.

## Recover on an isolated copy

On failure, keep traffic blocked and stop any running host. If migration may
have started, keep the old writer offline. Preserve later edits separately.
Restore all three archives together. Leave the original volumes untouched.

1. On a separate local Docker Engine with compatible architecture, prepare a
   clean checkout with the original Compose files, matching `ops/.env` and exact images.
   Choose a new project name with unused ports, no existing volumes and no runtime.
   Verify all three archive hashes against the protected manifest. Use this
   checkout only for its matching candidate. For older pairs follow the
   recovery procedure from the original release checkout.
2. Set `PILOT_BACKUP` to the verified copy, `PILOT_PROJECT` to the original name,
   `COMPOSE_FILE` as above and `COMPOSE_PROJECT_NAME` to the **new recovery project**.
   These commands write raw data to the new volumes and runtime.

```bash
(
  set -eu
  : "${PILOT_BACKUP:?}" "${COMPOSE_FILE:?}"
  test "${COMPOSE_PROJECT_NAME:?}" != "${PILOT_PROJECT:?}"
  export COMPOSE_FILE COMPOSE_PROJECT_NAME
  bash ops/host/check-engine.sh
  PILOT_HOST_IMAGE=$(bash ops/host/check-image.sh --id)
  saved_image=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).identity.kaneo.image' "$PILOT_BACKUP/manifest.json")
  test "$PILOT_HOST_IMAGE" = "$saved_image"
  export PILOT_HOST_IMAGE
  containers=$(docker compose ps -aq)
  volumes=$(docker volume ls -q --filter "name=^${COMPOSE_PROJECT_NAME}_pilot-")
  test -z "$containers$volumes"
  mkdir ops/runtime
  tar -xf "$PILOT_BACKUP/kaneo.tar" -C ops/runtime
  docker compose create --pull never postgres minio
  docker cp -a - "$(docker compose ps -aq postgres):/var/lib/postgresql/data" < "$PILOT_BACKUP/postgres.tar"
  docker cp -a - "$(docker compose ps -aq minio):/data" < "$PILOT_BACKUP/minio.tar"
  docker compose up -d --wait --pull never postgres minio
  docker compose up -d --wait --pull never kaneo
  make pilot-status PILOT_PROJECT="$COMPOSE_PROJECT_NAME"
)
```

Check both databases, access, history and file downloads before switching traffic.
Keep writers suspended until the restored state is accepted. Take a new backup on
this installation before updating it.

## Rehearse with synthetic data

With all three pilot images available locally, pass a trusted package to the
[rehearsal script](../../ops/checks/host/pilot-control-check.sh). It also needs OpenSSL.

```bash
bash ops/checks/host/pilot-control-check.sh "${PILOT_ARCHIVE:?Choose a trusted package}"
```

The script creates two disposable projects without published ports, tests
refusals, restores the data, verifies a history-only attachment, updates the
package and checks host health. An optional second argument selects a trusted
baseline archive for the same host with a packed migrator and material history.
The baseline must pass the loader check before migration. The rehearsal also
compares PostgreSQL and runtime snapshots after a broken candidate is refused.
Cleanup removes the generated projects, volumes and temporary files.

## Related documents

[Documentation index](../README.md) · [Maintenance](maintenance.md) ·
[Release verification](releases.md#verify-a-download)
