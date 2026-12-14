---
title: "Wiki documentation"
description: "Find the user guide, development setup, technical decisions and operator procedures."
status: ACTIVE
version: "1.1.0"
date: "2026-12-14"
reason: "Point operators to the host compatibility table before they install Wiki."
tags: [wiki, plugins, reference]
---

# Wiki documentation

Start with the [project overview](../README.md) for a preview of Wiki in
Kaneo. Choose a guide below for the task you want to complete.

## Use Wiki

- [Navigate pages and export materials](user/editor.md#navigation-and-links)
  or [choose a language](user/editor.md#interface-language).
- [Write with blocks](user/editor.md#write-and-arrange-blocks),
  [edit Markdown](user/editor.md#markdown-source) and
  [configure live cards](user/editor.md#card-display).
- [Work together and recover drafts](user/editor.md#live-editing-and-recovery),
  [review suggestions](user/editor.md#comments-and-suggestions) or
  [compare and restore revisions](user/editor.md#history-and-restore).

## Develop and test

- [Set up a checkout](development/setup.md) and check the supported host.
- [Look up a Make target](development/commands.md) and its prerequisites
  or [check the bilingual overview](development/commands.md#check-the-project-overview).
- [Test the packed plugin](development/host-check.md) in a disposable host.
- [Understand host integration](decisions/host-integration.md), SDK
  limitations and synchronization.
- [Review licenses and provenance](development/licensing.md) before
  changing bundled dependencies.
- [Contribute a change](../CONTRIBUTING.md) and record the checks you ran.

## Operate and release

- [Check compatibility and prerequisites](operations/compatibility.md) before choosing a build.
- [Install Wiki](operations/installation.md), [assign access](operations/installation.md#access)
  and [configure storage](operations/installation.md#storage).
- [Back up a Compose pilot](operations/pilot-controls.md),
  [upgrade an installation](operations/installation.md#upgrade-an-existing-pilot)
  or [roll back](operations/installation.md#rollback).
- [Move a project between workspaces](operations/transfer.md) or
  [import data from the legacy fork](operations/migration.md).
- [Prepare and verify a release](operations/releases.md), check the
  [changelog](../CHANGELOG.md) and review
  [repository publication](operations/publication.md) separately.

## Guide locations

Use this map to update bookmarks. The editor guide now covers readers and
authors. Its operating limits moved to
[host integration](decisions/host-integration.md#operating-limits)
and the acceptance checklist moved to [host checks](development/host-check.md#pilot-checks).

| Former location | Current guide |
| --- | --- |
| Root README, navigation and links | [Page controls](user/editor.md#navigation-and-links) |
| Root README, build and local setup | [Development setup](development/setup.md) |
| Root README, pilot and operations | [Installation and upgrades](operations/installation.md) |
| `docs/wiki-editor.md` | [Editor](user/editor.md) |
| `docs/wiki-host-check.md` | [Host checks](development/host-check.md) |
| `docs/wiki-transfer.md` | [Project transfer](operations/transfer.md) |
| `ops/migration.md` | [Legacy import](operations/migration.md) |
| `docs/wiki-releases.md` | [Releases](operations/releases.md) |
| `docs/superpowers/{plans,specs}/` | [Archive](#archive) |

## Archive

These records preserve the original designs, plans and checks. Use the
guides above for current behavior and contribution requirements.

- Editor [design](archive/specs/2026-12-13-wiki-editor.md) and
  [implementation plan](archive/plans/2026-12-13-wiki-editor.md).
- Card display [design](archive/specs/2026-12-13-wiki-card-display-design.md)
  and [implementation plan](archive/plans/2026-12-13-wiki-card-display.md).
- [Links and tree controls](archive/plans/2026-12-12-wiki-relations.md).

## Related documents

- [Support](../SUPPORT.md) explains how to ask questions and report bugs.
- [Security](../SECURITY.md) covers private reporting.
- [Code of conduct](../CODE_OF_CONDUCT.md) describes community expectations.
