---
title: "Wiki for Kaneo"
description: "Local development and installation of the standalone Wiki plugin."
status: LOCAL_PILOT
version: "0.1.7"
date: "2026-12-13"
reason: "Document separate permissions for editing pages and restoring revisions."
tags: [technical, wiki, plugins]
---

# Wiki for Kaneo

The package adds Wiki to the main workspace menu, an **Open project Wiki**
command to the command palette, and linked pages to task details. It uses
Plugin API v1 and the standard Kaneo editor source from a pinned upstream commit.

## Navigation and links

The pages panel is 240 px wide by default. On desktop, drag the panel divider
or use the arrow keys to resize it. Double-click the divider to reset it.
The browser saves the width per user and workspace. On mobile, the **Pages**
button opens a drawer on the left. The button in the tree header collapses
or expands all nested branches.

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

Upgrading an existing pilot requires
`plugins/wiki/migrations/003_document_links.sql`. The standard migrator
in [Local pilot](#local-pilot) applies it and preserves existing pages and
files. The generated `plugins/wiki/dist/openapi.json` describes the new
API routes.

The editor toolbar offers H2 through H6. The page title serves as the H1.
Older Markdown can contain H1 headings, which the editor preserves as
written. H4 through H6 work in visual editing mode, persist in Markdown,
and appear in the table of contents with level-specific indentation.

## Build

Use Node.js 24.22.3 or a compatible newer version and pnpm 10.32.1.
The compatible host build is
`usekaneo/kaneo@91e5d74fee1be5693c86c91e1328d32a2369b928`.
Stable `v2.52.0` was checked and lacks the Plugin Host. The `engines.kaneo`
field reflects the internal version of the tested build and is checked
along with its commit SHA.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm test
mkdir -p output
pnpm --filter @local/kaneo-wiki pack --pack-destination "$PWD/output"
```

The build produces `output/local-kaneo-wiki-0.1.1.tgz`. The build uses
the [vendored SDK](vendor/kaneo-sdk/UPSTREAM.md) because npm did not carry
the SDK for the target revision. The bundle includes the
[editor source](vendor/kaneo-editor/UPSTREAM.md) and uses the host’s
standard React and TanStack Query. Wiki gets buttons, inputs, loading
indicators, and other available components from `@kaneo/plugin-sdk/ui`.
Menus, selection lists, editor tabs, and dialogs use the same Base UI
version and theme tokens as the target Kaneo build.

## Local pilot

Build the standard Kaneo image from the target commit with the tag
`kaneo-wiki-host:91e5d74f`. Run
`docker build -f Dockerfile.kaneo -t kaneo-wiki-host:91e5d74f .`
with a clean checkout of the target commit as the build context.

```bash
bash ops/install-packed.sh output/local-kaneo-wiki-0.1.1.tgz
docker compose -f ops/compose.yml up -d --wait postgres minio
bash ops/provision-storage.sh
WIKI_DATABASE_URL=postgresql://wiki:local-wiki-pilot@127.0.0.1:41872/wiki \
  pnpm --filter @local/kaneo-wiki exec node scripts/migrate.mjs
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

## Operations

Wiki uses a separate PostgreSQL database with a dedicated user. The
migrator verifies the target database and the checksums of applied SQL
migrations. Configure `WIKI_DATABASE_URL` and add the package to
`kaneo.config.mjs` on the separate instance. Read access is based on
project access. Editors need `project:read` and `task:update`. Linking or
unlinking a task also requires `task:read` on that task in the same project.
Restoring a previous revision requires `project:read` and
`workspace:manage_settings`. Administrators grant access through Kaneo roles
and project membership. The plugin checks these permissions on each request,
including requests made with scoped API keys. The project access response
reports `canWrite` and `canRestore` separately.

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

Before moving existing data, validate a snapshot on a copy.
`scripts/export-legacy.mjs` creates a read-only export of the source
Wiki. `scripts/import-legacy.mjs` defaults to a dry run. Verify project
IDs, skipped records, and file access before applying the import. The
[migration guide](ops/migration.md) documents the full options and format.

To stop the test instance, run `docker compose -f ops/compose.yml stop`.
This stops the services in the Compose project and preserves its volumes.
To disable Wiki for a workspace, turn it off in settings. If startup
fails, start Kaneo core with `DISABLE_PLUGINS=true` or remove the plugin
entry from its configuration. External database and bucket data are
removed separately. Kaneo’s standard purge clears only plugin storage
and settings held in core.

## Related documents

- [Editor specification](docs/superpowers/specs/2026-12-13-wiki-editor.md) defines the approved collaborative editing experience.
- [Implementation plan](docs/superpowers/plans/2026-12-13-wiki-editor.md) tracks work packages and checks.
- [Wiki migration](ops/migration.md) covers inventory, dry runs, file copying, and rollback.
- [Kaneo SDK](vendor/kaneo-sdk/UPSTREAM.md) and [editor](vendor/kaneo-editor/UPSTREAM.md) describe the source included in the bundle.
