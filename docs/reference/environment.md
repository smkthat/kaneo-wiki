---
title: "Wiki environment variables"
description: "Find settings for the package installer, local preview, development host and original pilot."
status: ACTIVE
version: "1.0.4"
date: "2026-12-26"
reason: "Explain how pilot Compose receives the verified image ID."
tags: [wiki, reference]
---

# Wiki environment variables

Choose the row for the command you use. None of these launchers requires a
root `.env`. Keep populated files private and preserve them with the matching
data. Changing a generated password does not update an existing database.

| Launch mode                                                         | Generated file            | Operator input                                                                                     |
| ------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------- |
| [Local preview](../operations/installation.md)                      | `.wiki-local/preview.env` | Optional `.wiki-local/storage.env` from the [storage template](../operations/storage.env.example)  |
| [Development](../development/setup.md)                              | `output/dev/.env`         | Shell overrides only                                                                               |
| [Package installer](../operations/installer.md)                     | Private Compose files     | `WIKI_PORT` (45891), `WIKI_FILE_PORT` (45893), dedicated URL and S3 settings for external services |
| [Original pilot](../operations/pilot-controls.md#pilot-credentials) | None at startup           | `ops/.env` following the [pilot template](../../ops/.env.example)                                  |

## Local preview

Set `WIKI_PORT` in the shell before the first successful start (default
`45881`). [The launcher](../../wiki) passes the selected port as `PREVIEW_PORT`
and reuses the saved port. It generates these private values once.

| Variable                        | Purpose                                                       |
| ------------------------------- | ------------------------------------------------------------- |
| `PREVIEW_ID`                    | Identifies the preview's Docker resources                     |
| `PREVIEW_ADMIN`                 | PostgreSQL administrator password                             |
| `PREVIEW_KANEO`, `PREVIEW_WIKI` | Passwords for the Kaneo and Wiki database roles, respectively |
| `PREVIEW_AUTH`                  | Kaneo authentication secret                                   |

## Wiki database and storage

[The host configuration](../../ops/host/kaneo.config.mjs) reads `WIKI_DATABASE_URL`
for Wiki's PostgreSQL connection. Compose builds it separately from Kaneo's
`DATABASE_URL`. Only the seven S3 settings below belong in the preview's
[optional storage file](../operations/maintenance.md#storage).

| Variable                                             | Purpose                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `WIKI_S3_BUCKET`                                     | Private bucket name. An empty or missing value disables storage.         |
| `WIKI_S3_ACCESS_KEY_ID`, `WIKI_S3_SECRET_ACCESS_KEY` | Required with a bucket. Grant Wiki access for reads, writes and cleanup. |
| `WIKI_S3_ENDPOINT`                                   | Optional custom endpoint reachable from the container                    |
| `WIKI_S3_PUBLIC_ENDPOINT`                            | Browser endpoint if different from the server endpoint                   |
| `WIKI_S3_REGION`                                     | Region, default `us-east-1`                                              |
| `WIKI_S3_PREFIX`                                     | Object key prefix, default `wiki`                                        |

## Development

[The development script](../../ops/dev/dev.sh) generates `DEV_DB_SECRET` and
`DEV_WIKI_SECRET` for the Kaneo and Wiki database roles, `DEV_AUTH_SECRET`
for authentication and `DEV_S3_SECRET` for MinIO. It stores the pinned Git
revision as `DEV_HOST_REVISION` in the same file. Preserve it with the original
volumes. Use [a new checkout](../development/setup.md#start-a-development-host)
when testing a different host.

- `WIKI_DEV_FILES` defaults to `1`. The script provisions MinIO and sets
  `DEV_BUCKET=wiki-dev`. Use `0` to stop storage and run without files.
- `WIKI_DEV_MINIO_IMAGE` overrides the [pinned image](../../ops/dev/compose.dev.yml).
- Keep [test settings](../development/setup.md#full-local-checks) separate
  from persistent development data.

## Original pilot

Set `PILOT_PROJECT` in the shell to the exact Compose project name.
Before creating a Kaneo container, [verify the host](../operations/pilot-controls.md)
and export its image ID as `PILOT_HOST_IMAGE` in the same shell. Keep this
temporary value out of `ops/.env`.
Follow [pilot credentials](../operations/pilot-controls.md#pilot-credentials)
for generation or rotation. [Pilot Compose](../../ops/compose.yml) requires
all five values below. Exported values can override the file.

| Variable                    | Purpose                              |
| --------------------------- | ------------------------------------ |
| `PILOT_KANEO_DB_PASSWORD`   | Kaneo PostgreSQL password            |
| `PILOT_WIKI_DB_PASSWORD`    | Wiki PostgreSQL password             |
| `PILOT_MINIO_ROOT_PASSWORD` | MinIO administrator password         |
| `PILOT_WIKI_S3_SECRET`      | Secret key for the Wiki storage user |
| `PILOT_AUTH_SECRET`         | Kaneo authentication secret          |
