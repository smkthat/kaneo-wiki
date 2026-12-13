---
title: "Wiki for Kaneo"
description: "Write project pages together, link live Kaneo tasks and review changes in context."
status: PREVIEW
version: "0.3.4"
date: "2026-12-13"
reason: "Introduce the plugin and direct readers to setup, user and operator guides."
tags: [wiki, plugins]
---

# Wiki for Kaneo

Write a release checklist together, open live task cards from the page and
compare revisions when a decision changes. Wiki brings Markdown, comments,
suggestions and history into your Kaneo workspace. The interface follows
your Kaneo language preference in English or Russian.

![Sample release handbook with a checklist and a live task card](docs/assets/01_wiki_overview.png)

**Independent preview.** Tested with [Kaneo at 91e5d74f](docs/development/setup.md#compatibility)
and Plugin API v1. Stable `v2.52.0` lacks the Plugin Host. Wiki runs inside
Kaneo and uses its own PostgreSQL database. Attachments and ZIP exports
require S3-compatible storage.

## Quick start

- **Use Wiki** — Open **Wiki**, choose a project and
  [create your first page](docs/user/editor.md#write-and-arrange-blocks).
- **Develop locally** — Run `make install` and `make check`, then follow
  [local setup](docs/development/setup.md) to start the pinned host.
- **Operate a host** — [Install the package](docs/operations/installation.md)
  or [plan a backup and upgrade](docs/operations/installation.md#upgrade-an-existing-pilot).

[Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) ·
[Support](SUPPORT.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) ·
[MIT license](LICENSE)
