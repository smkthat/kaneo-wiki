---
title: "Wiki documentation"
description: "Find the user guide, development setup, technical decisions and operator procedures."
status: ACTIVE
version: "1.4.1"
date: "2026-12-16"
reason: "Separate the local preview from pilot maintenance and optional file storage."
tags: [wiki, plugins, reference]
---

# Wiki documentation

Start with the [project overview](../README.md) for a preview of Wiki in
Kaneo. The [product principles](product-principles.md) explain how to decide
which features belong in Wiki.

## Use Wiki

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

- [Keep working notes separate](development/commands.md#branch-materials) from current guides.
- [Set up a checkout](development/setup.md) and check the supported host.
- [Look up a Make target](development/commands.md) and its prerequisites.
- [Plan README visuals](media/README.md), follow the [film screenplay](media/screenplay.md)
  or [check the bilingual overview](media/production.md#review-the-overview).
- [Test the packed plugin](development/host-check.md) in a disposable host.
- [Understand host integration](decisions/host-integration.md), SDK
  limitations and synchronization.
- [Review licenses and provenance](development/licensing.md) before
  changing bundled dependencies.
- [Contribute a change](../CONTRIBUTING.md) and record the checks you ran.

## Operate and release

- [Check compatibility and prerequisites](operations/compatibility.md) before choosing a build.
- [Try Wiki locally](operations/installation.md) or
  [back up the preview](operations/maintenance.md#back-up-the-local-preview).
- [Assign access](operations/maintenance.md#access)
  and [configure storage](operations/maintenance.md#storage).
- [Back up a Compose pilot](operations/pilot-controls.md),
  [upgrade an installation](operations/maintenance.md#upgrade-an-existing-pilot)
  or [roll back](operations/maintenance.md#rollback).
- [Move a project between workspaces](operations/transfer.md) or
  [import data from the legacy fork](operations/migration.md).
- [Prepare and verify a release](operations/releases.md), check the
  [changelog](../CHANGELOG.md) and review
  [repository publication](operations/publication.md) separately.

## Related documents

- [Support](../SUPPORT.md) explains how to ask questions and report bugs.
- [Security](../SECURITY.md) covers private reporting.
- [Code of conduct](../CODE_OF_CONDUCT.md) describes community expectations.
