---
title: "Development commands"
description: "Choose a Make target, understand its data boundary and locate its output."
status: ACTIVE
version: "1.2.0"
date: "2026-12-14"
reason: "Cover the bilingual video tour, responsive preview and gallery checks."
tags: [technical, wiki, plugins]
---

# Development commands

Run GNU Make 3.81 or later at the repository root. Start with
[development setup](setup.md) for Node, pnpm and the required host.
Plain `make` prints help. Targets call the workspace tools and scripts in
[ops](../../ops) so the same checks can run on macOS and Linux.

## Routine work

| Command | Result |
| --- | --- |
| `make help` | List targets and their purpose. |
| `make doctor` | Check tools, Docker, the host image revision and local ports. Busy ports are informational. |
| `make install` | Install the exact pnpm workspace lockfile. |
| `make build` | Build the SDK, plugin, OpenAPI contract and migrator. Verify bundled notices. |
| `make typecheck` | Build SDK declarations and check the plugin. |
| `make lint` | Run the project's Biome checks. |
| `make test` | Run Node tests for tools and the plugin's fast Vitest suite without database credentials. |
| `make docs-check` | Check Markdown style, metadata, headings, links and issue forms. External URLs are syntax-checked only. |
| `make check` | Run documentation, type, lint and fast test checks together. |
| `make pack` | Build and verify the archive. Print its SHA-256 and path under `output/wiki-release/`. |

Use `make test TEST=tests/rich-content.test.ts` to focus the plugin run.
Fast tests skip database and object-store scenarios. Use the full suite
before handing off trusted runtime changes.

## Check the project overview

Keep the [English](../../README.md) and [Russian](../../README.ru.md)
overviews in sync. Only these two files wrap their YAML frontmatter in an
HTML comment so GitHub shows the overview without a metadata table. Run
`make docs-check` to validate metadata, Markdown links and HTML links.
The check looks for matching WebP and MP4 filenames in the correct language
folders. Use one local file per `src` or `srcset` attribute.

The [media folder](../assets/readme) contains original illustrations and
edited captures of Wiki on the [test host](host-check.md). Use synthetic
accounts and a workspace named `kaneo-wiki`. Show the active page and its
parents wherever the tree appears. Keep the [Kaneo license](../../plugins/wiki/LICENSE)
and [icon credits](../../plugins/wiki/THIRD_PARTY_NOTICES.txt) with the project.

Review both overviews on GitHub in light and dark themes.

1. Check that `demo.webp` loops, `demo-small.webp` loads on narrow screens
   and `demo-still.webp` replaces the animation when reduced motion is enabled.
2. Open `promo.mp4?raw=true` from each preview. Watch both videos to verify
   the language of the titles and interface, including collaboration and
   revision comparison. The automated check only verifies paths and names.
3. Check all four rows of the two-column gallery on desktop and mobile.
   Follow the links in the tool index and read the overview with images off.

The [social preview](../assets/readme/social-preview.png) is a separate
1280 × 640 image. Changing the file does not update GitHub settings.

## Environments

- `make dev` builds the package and starts a [persistent workspace](setup.md#start-a-development-host)
  with its own PostgreSQL and MinIO volumes. Use `make dev-logs` to inspect
  recent logs. `make dev-stop` keeps the volumes. Preserve `output/dev/.env`
  and the checkout path, which selects the development project.
- `make smoke` tests the package without storage. `make smoke-files` adds
  an isolated Moto S3 service. Both require the [pinned image](host-check.md#build-the-host).
- `make upgrade-check` uses temporary PostgreSQL 16, the packaged migrator
  and the last release or pilot in Git history. It verifies repeat migrations
  and database recovery. It does not back up a running installation.
- `make ci` runs documentation, build, type, lint, packaging, integration,
  migration and both host checks. Chromium verifies a task card, two editors
  and a mobile reader. Use `WIKI_BROWSER_CHANNEL=chrome make ci` for installed
  Chrome. Run this only on trusted changes with local Docker.
- `make pilot-status`, `make pilot-backup` and `make pilot-update` are separate
  operator actions. Follow the [cold backup instructions](../operations/pilot-controls.md)
  before setting the project, archive, digest and backup variables. No
  development or validation command targets the pilot.

Disposable checks use synthetic data and release their own containers on
exit. Keep ports 42881 and 42883 free. To rehearse the offline operator
procedure as a maintainer, pass a trusted package to the following script.
It creates temporary Compose projects and requires a local MinIO image.

```bash
bash ops/pilot-control-check.sh output/wiki-release/local-kaneo-wiki-0.3.0.tgz
```

## Release rehearsal

`make release-prepare` writes a local checklist and draft PR body to
`output/wiki-release/pull-request.md`. `make release-check` runs the full
local suite and prints the notes and checksum. On an ordinary branch it
previews Unreleased changes. A [release branch](../operations/releases.md#prepare-a-release)
requires the matching manifest version and changelog. Neither target pushes
commits, creates tags, opens PRs, deploys or publishes.

Return to the [documentation index](../README.md) for operator procedures.
