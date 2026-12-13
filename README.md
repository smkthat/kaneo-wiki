---
title: "Wiki for Kaneo"
description: "Local development and installation of the standalone Wiki plugin."
status: LOCAL_PILOT
version: "0.3.3"
date: "2026-12-13"
reason: "Document isolated host checks, workspace transfers, request budgets and storage monitoring."
tags: [technical, wiki, plugins]
---

# Wiki for Kaneo

The package adds Wiki to the main workspace menu, an **Open project Wiki**
command to the command palette, and linked pages to task details. It uses
Plugin API v1 and Tiptap 3.32.0. Editing, collaboration, review and history
run in one package inside Kaneo. The host needs no patches or additional
collaboration service. The [plugin manifest](plugins/wiki/package.json)
defines the package version. The version in this guide's header tracks
documentation changes.

- [Read the changelog](CHANGELOG.md) for pilot history and upgrade notes.
- [Prepare a release](docs/wiki-releases.md) or rehearse it without publishing.
- [Use the editor](docs/wiki-editor.md) for blocks, shortcuts, Markdown,
  live editing, comments, suggestions and version recovery.
- [Configure cards](docs/wiki-editor.md#card-display) for yourself or a project.
- [Build the package](#build) and [start a local pilot](#local-pilot).
- [Upgrade an existing pilot](#upgrade-an-existing-pilot) or
  [import data from the old fork](ops/migration.md).
- [Configure access and storage](#operations).

Wiki follows the [interface language](docs/wiki-editor.md#interface-language)
selected in Kaneo. It supports English and Russian.

Keep code, documentation, commits and pull requests in English. Put localized
interface copy in the plugin translation catalogs.
Write work items and progress notes on the Kaneo project board in Russian.
Preserve the language of user-authored Wiki content.

## Navigation and links

The pages panel is 240 px wide by default. On desktop, drag the panel divider
or use the arrow keys to resize it. Double-click the divider to reset it.
Use the round **Hide pages** button on the divider to collapse the panel.
When the panel is hidden, **Show pages** sits on the left border of the
workspace and restores the previous width. The browser remembers both settings
per user and workspace. On mobile, the **Pages** button opens a drawer on the
left. The button in the tree header collapses or expands all nested branches.

Use the `+` button in the header to add items to the task and attachment
cards. **Related documents** appears as a separate list. Its `+` button opens
fields for the document name and URL. The plugin stores document links
separately from the page Markdown and leaves existing inline links in place.
A page can have up to 100 related documents. URLs can be internal paths
starting with `/` or HTTP(S) links without credentials. External links open
in a new tab. Removing a link leaves the document intact. Document links
are scoped to the source page’s workspace and project. The server does
not fetch external documents. Exports include their links in the Markdown
and in the page’s `relatedDocuments` entry in `manifest.json`.

**Materials** always appears in the table of contents, even when the page
body has no headings. The active entry is highlighted as you scroll.
**Export ZIP** in the page menu exports the Markdown, related materials,
and manifest. **Download attachments ZIP** in the attachments section
downloads only the current page’s uploaded files, including files
without links in the page body. The button is disabled when the file
list is empty.

When calling `POST /projects/{projectId}/exports`, use the optional
`mode` field. The default `page` mode preserves the existing contract.
The `attachments` mode requires `pageId` and exports only files from that
page. Both modes use the same access checks and export limits.

## Build

Use Node.js 24.22.3 or a compatible newer version and pnpm 10.32.1.
The compatible host build is
`usekaneo/kaneo@91e5d74fee1be5693c86c91e1328d32a2369b928`.
Stable `v2.52.0` was checked and lacks the Plugin Host. The `engines.kaneo`
field reflects the internal version of the tested build. The host checks
this version. The [isolated check](docs/wiki-host-check.md#build-the-host)
also verifies the image's source revision label.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm test
mkdir -p output
pnpm --filter @local/kaneo-wiki pack --pack-destination "$PWD/output"
```

The pack step produces `output/local-kaneo-wiki-0.3.0.tgz`. The build writes
the API contract to `plugins/wiki/dist/openapi.json`. It uses
the [vendored SDK](vendor/kaneo-sdk/UPSTREAM.md) because npm did not carry
the SDK for the target revision. The bundle includes the
[editor source](vendor/kaneo-editor/UPSTREAM.md) and uses the host’s
standard React and TanStack Query. Wiki gets buttons, inputs, loading
indicators, and other available components from `@kaneo/plugin-sdk/ui`.
Menus, selection lists, editor tabs, and dialogs use the same Base UI
version and theme tokens as the target Kaneo build. Field sorting uses
the same dnd-kit packages as the board. The SDK has no board card export.
Wiki adapts the host's card styling and reads only the priority icon style
from the browser's `user-preferences` entry. It falls back to marks.

To include database tests, point `WIKI_TEST_DATABASE_URL` at an isolated
test database before running `pnpm test`. For file scenarios, also set
`WIKI_TEST_S3_ENDPOINT`, `WIKI_TEST_S3_BUCKET`, `WIKI_TEST_S3_ACCESS_KEY`
and `WIKI_TEST_S3_SECRET_KEY` for disposable test storage. Check the skipped
test count before reporting coverage.

## Local pilot

For a clean installation, start with the
[isolated host check](docs/wiki-host-check.md#verify-the-package).
It runs without MinIO and supports an optional temporary S3 emulator.
The following persistent pilot uses the existing local MinIO image and
local-only credentials. Its registry tag can fail to pull on a fresh machine.
Keep existing buckets and volumes separate from disposable checks.

```bash
bash ops/install-packed.sh output/local-kaneo-wiki-0.3.0.tgz
docker compose -f ops/compose.yml up -d --wait postgres minio
bash ops/provision-storage.sh
WIKI_DATABASE_URL=postgresql://wiki:local-wiki-pilot@127.0.0.1:41872/wiki \
  node ops/runtime/node_modules/@local/kaneo-wiki/dist/migrate.mjs
docker compose -f ops/compose.yml up -d --wait kaneo
```

Check `/api/health` on `http://127.0.0.1:41871`, create a test workspace,
and enable Wiki under **Settings → Plugins**. The storage provisioning
script creates a private bucket in the test MinIO on port 41873 and
grants the plugin access only to `wiki/*`. The Compose credentials are for
the local pilot. Use your own credentials on a separate instance.

`node ops/pilot.mjs` creates its own test records on fixed port 41871
and verifies opt-in, access restrictions, revisions, and task links.
To use separate origins, add `-f ops/compose.split.yml` to the Compose
commands. The web app stays on port 41871, and the browser accesses the
API on port 41874.

## Upgrade an existing pilot

Use the same Compose files and project as the running pilot. Rehearse on a
restored copy before upgrading the original. Use a
[verified release archive](docs/wiki-releases.md#verify-a-download) or
build and pack a local candidate. Substitute its filename in the example.
Keep the previous archive, host configuration and storage credentials.

1. Ask editors to finish saving or download pending drafts. Suspend writes and
   stop the pilot host with `docker compose -f ops/compose.yml stop kaneo`.
   Leave PostgreSQL and MinIO running.
2. Take matching backups of both databases and the private bucket, including
   objects referenced only by history. Verify restoration on an isolated copy.
   A page ZIP contains current materials only and cannot restore the database.
3. Run the following from the repository root. Stop on any error. The installer
   refreshes the runtime package and copies `ops/kaneo.config.mjs`. Preserve
   any pilot-specific changes to that configuration before starting the host.

```bash
bash ops/install-packed.sh output/local-kaneo-wiki-0.3.0.tgz
WIKI_DATABASE_URL=postgresql://wiki:local-wiki-pilot@127.0.0.1:41872/wiki \
  node ops/runtime/node_modules/@local/kaneo-wiki/dist/migrate.mjs
docker compose -f ops/compose.yml up -d --wait --no-deps --force-recreate kaneo
```

The packed migrator includes `pg` and runs with Node.js. For older pilot
archives without `dist/migrate.mjs`, use the matching source checkout with
frozen dependencies and run `pnpm --filter @local/kaneo-wiki exec node scripts/migrate.mjs`
with the same database URL.

The migrator runs in one transaction. It checks applied SQL checksums and
applies missing files in order. Migrations 001–003 cover pages, assets and
document links. Migration 004 records materials for the current revision of
each page. Migration 005 adds collaboration state. Migration 006 adds threads
and suggestions. Migration 007 adds versioned card defaults per project and
entity type. Migration 008 records workspace transfer approvals and receipts.
It leaves existing documents and revisions intact. Do not edit an
applied migration or run the old writer after migration.
See [history limits](docs/wiki-editor.md#history-and-restore).

Check the health endpoint, the installed package version, a pre-upgrade page
and an attachment. Run the [pilot checks](docs/wiki-editor.md#pilot-checks)
before resuming writes. If rollback is necessary, stop the host, reinstall
the previous package and configuration, and restore the matching data and
objects before restarting. A snapshot rollback loses later edits. Preserve
any new work separately before restoring.

## Operations

Wiki uses a separate PostgreSQL database with a dedicated user. The
migrator verifies the target database and the checksums of applied SQL
migrations. Configure `WIKI_DATABASE_URL` and add the package to
`kaneo.config.mjs` on the separate instance. Read access is based on
project access. Editors need `project:read` and `task:update`. Linking or
unlinking a task also requires `task:read` on that task in the same project.
Restoring revisions and saving shared card defaults require `project:read` and
`workspace:manage_settings`. Administrators grant access through Kaneo roles
and project membership. The plugin checks these permissions on each request,
including requests made with scoped API keys. The project access response
reports `canWrite` and `canRestore` separately.

Before moving a project to another workspace, follow the
[transfer procedure](docs/wiki-transfer.md#before-moving-the-project).
Wiki data stays in the source scope until both sides authorize a handoff.
UI writes include the expected workspace to reject stale tabs after a move.
JSON requests have endpoint-specific byte limits before parsing. Oversized
bodies return HTTP 413 and slow reads time out with HTTP 408.

S3 is optional. To enable attachments and ZIP export, set
`WIKI_S3_BUCKET`, `WIKI_S3_ACCESS_KEY_ID`, and `WIKI_S3_SECRET_ACCESS_KEY`.
Set `WIKI_S3_ENDPOINT` as needed, and use `WIKI_S3_PUBLIC_ENDPOINT` for a
browser-accessible address. Use a separate bucket or credentials
restricted to a dedicated prefix. The plugin issues short-lived URLs.
For ZIP downloads, configure bucket CORS to allow GET requests from the
web app’s origin. The browser fetches the archive bytes before handing
the file to the download manager. The size limit for uploads and for
each attachment in an export is 5 MiB. Imports support files up to
25 MiB. Files larger than 5 MiB appear in the ZIP export’s skipped-file
list and remain available in Wiki. Pages can be read and edited without
object storage. Disabling the plugin preserves its database and files.

The cleanup job runs every five minutes and processes up to 64 objects
with four concurrent operations. Its warning includes the number due,
oldest overdue age in seconds, processed, failed, protected and remaining
due counts. Investigate repeated failures or a growing backlog. A protected
row refers to a ready file and may be required by history. Uncertain writes
are swept again daily. A fallback bucket expiry policy must target only
`<prefix>/exports/` (default `wiki/exports/`). Never expire `assets/`.

Before moving existing data, validate a snapshot on a copy.
From `plugins/wiki`, `scripts/export-legacy.mjs` creates a read-only export
of the source Wiki. `scripts/import-legacy.mjs` defaults to a dry run.
Verify project IDs, skipped records, and file access before applying the
import. See the [migration guide](ops/migration.md) for all options.

To stop the test instance from the repository root, run
`docker compose -f ops/compose.yml stop`.
This stops the services in the Compose project and preserves its volumes.
To disable Wiki for a workspace, turn it off in settings. If startup
fails, start Kaneo core with `DISABLE_PLUGINS=true` or remove the plugin
entry from its configuration. External database and bucket data are
removed separately. Kaneo’s standard purge clears only plugin storage
and settings held in core.

## Related documents

- [Host checks](docs/wiki-host-check.md) verifies a packed plugin on a fresh host.
- [Project transfers](docs/wiki-transfer.md) describes handoff and recovery.
- [Wiki releases](docs/wiki-releases.md) covers version choices, CI checks,
  publication and recovery.
- [Wiki editor](docs/wiki-editor.md) explains editing and review workflows.
- [Card specification](docs/superpowers/specs/2026-12-13-wiki-card-display-design.md)
  covers the display and permission rules.
- [Editor specification](docs/superpowers/specs/2026-12-13-wiki-editor.md)
  defines the approved collaborative editing experience.
- [Implementation plan](docs/superpowers/plans/2026-12-13-wiki-editor.md)
  tracks work packages and checks.
- [Wiki migration](ops/migration.md) covers inventory, dry runs, file copying
  and rollback.
- [Kaneo SDK](vendor/kaneo-sdk/UPSTREAM.md) and
  [editor](vendor/kaneo-editor/UPSTREAM.md) describe the bundled source.
