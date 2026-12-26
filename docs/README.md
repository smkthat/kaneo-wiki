---
title: "Wiki documentation"
description: "Find the user guide, development setup, technical decisions and operator procedures."
status: ACTIVE
version: "1.4.14"
date: "2026-12-26"
reason: "Link the stable Kaneo release monitor and isolated VM procedure."
tags: [wiki, plugins, reference]
---

# Wiki documentation

[Try Wiki locally](operations/installation.md) · [User guide](user/editor.md) ·
[Project overview](../README.md) · [Product principles](product-principles.md)

## Use Wiki

- Browse the feature catalog in [English](features/README.md) or [Russian](features/README.ru.md).
- [Assign project labels and filter pages](user/editor.md#page-labels).
- [Navigate pages](user/editor.md#navigation-and-links) or
  [choose a language](user/editor.md#interface-language).
- [Link a task](user/editor.md#link-a-task), [add a document](user/editor.md#link-a-document)
  or [export materials](user/editor.md#export-materials).
- [Write with blocks](user/editor.md#write-and-arrange-blocks),
  [edit Markdown](user/editor.md#markdown-source) and
  [configure live cards](user/editor.md#card-display).
- [Work together and recover drafts](user/editor.md#live-editing-and-recovery),
  [review suggestions](user/editor.md#comments-and-suggestions) or
  [compare and restore revisions](user/editor.md#history-and-restore).

## Develop and test

- [Label tasks in Kaneo](development/task-labels.md) with the shared vocabulary,
  combinations and scope checks.
- [Design and review Wiki changes](development/engineering.md).
- [Set up a checkout](development/setup.md), review the [source layout](development/commands.md#source-layout-and-checks)
  and [run checks](development/commands.md).
- [Add or check Wiki translations](development/commands.md#translate-wiki).
- [Contribute a change](../CONTRIBUTING.md), [manage branch notes](development/commands.md#branch-materials)
  or [review the agent rules](../AGENTS.md).
- [Plan README visuals](media/README.md), follow the [film screenplay](media/screenplay.md)
  or [check the bilingual overview](media/production.md#review-the-overview).
- [Test the packed plugin](development/host-check.md) and
  [check SDK and synchronization limits](decisions/host-integration.md).
- [Review licenses and provenance](development/licensing.md).

## Operate and release

- [Understand installation and storage boundaries](decisions/installation.md)
  before choosing a first-release configuration.
- [Find environment variables and templates](reference/environment.md).

- [Install a verified Wiki package](operations/installer.md) on a new or existing Compose host.
- [Monitor stable Kaneo releases](operations/compatibility-monitor.md) and review proposed compatibility entries.
- [Check compatibility](operations/compatibility.md) and
  [verify the installed plugin](operations/maintenance.md#check-the-installed-plugin).
- [Back up the local preview](operations/maintenance.md#back-up-the-local-preview).
- [Assign access](operations/maintenance.md#access)
  and [configure storage](operations/maintenance.md#storage).
- [Back up a Compose pilot](operations/pilot-controls.md),
  [upgrade an installation](operations/maintenance.md#upgrade-an-existing-pilot)
  or [roll back](operations/maintenance.md#rollback).
- [Finish an interrupted MinIO setup](operations/pilot-controls.md#finish-an-interrupted-storage-setup).
- [Move a project between workspaces](operations/transfer.md) or
  [import data from the legacy fork](operations/migration.md).
- [Prepare npm publication](operations/releases.md#prepare-npm-publication) with an explicit dry-run.
- [Prepare and verify a release](operations/releases.md), check the
  [changelog](../CHANGELOG.md) and review
  [repository publication](operations/publication.md) separately.

## Related documents

[Support](../SUPPORT.md) · [Private security reports](../SECURITY.md) ·
[Code of conduct](../CODE_OF_CONDUCT.md)
