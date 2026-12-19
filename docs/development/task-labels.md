---
title: "Label tasks in Kaneo"
description: "Use the agreed, combinable task labels without replacing workflow fields or commit semantics."
status: ACTIVE
version: "1.0.0"
date: "2026-12-19"
reason: "Record the approved task label vocabulary, combinations and scoped assignment procedure."
tags: [development, reference]
---

# Label tasks in Kaneo

This guide is the canonical vocabulary for tracking Wiki work in Kaneo. It
defines task labels, not labels on Wiki pages. Label definitions belong to the
workspace; assigning them to another project requires an agreed scope.
Task status, priority, ownership and dependencies remain separate fields.

## Choose a combination

1. Read the current task, acceptance criteria, outcome comments and relations.
   Choose a primary work type by the actual result, rather than a verb in the title.
2. Add other work types when they represent independent deliverables. Ordinary
   tests and guidance accompanying a feature do not automatically require `test`
   and `docs`. A task can contain separate `refactor`, `build` and `ci` results.
3. Usually add one or two relevant `area:` labels, then any applicable flags.
   This is a practical default, not an enforced maximum label count. Prefixes
   provide human grouping; Kaneo does not enforce this taxonomy automatically.
4. Use `epic` for a substantial initiative with independently accepted work.
   Having a child task alone does not make a task an epic. Label each child by
   its own scope; do not copy all parent labels automatically.
5. Keep research separate from implementation. A proposed feature can remain
   `research` until its task actually includes implementation. Backlog does not
   mean `wontfix`. A `duplicate` must name its canonical task.
6. Preserve unrelated labels and workflow fields. Recheck labels when the scope
   changes, before handoff and when recording the outcome. Do not remove
   existing labels merely because they are absent from this vocabulary.

## Vocabulary and colors

Names are lowercase English. Prefer the type names below over parallel aliases
such as `bug`/`fix`, `feature`/`enhancement`/`feat` or `documentation`/`docs`.
Current Kaneo labels have name and color fields, without a description field.
The descriptions in this table therefore form the usage reference.

Most colors follow the Kaneo CLI palette. The existing epic violet and the
GitHub duplicate gray are intentional exceptions. Colors can repeat between
groups; always show the label name as well.

| Label               | Description                                                                    | Color     |
| ------------------- | ------------------------------------------------------------------------------ | --------- |
| `feat`              | New capability or expanded product behavior.                                   | `#00a63e` |
| `fix`               | Correction of a confirmed defect or unsafe behavior.                           | `#e7000b` |
| `docs`              | Documentation, instructions, policies and presentation material.               | `#155dfc` |
| `refactor`          | Code restructuring without an intended behavior change.                        | `#8e51ff` |
| `perf`              | Performance, resource use or download size work.                               | `#009966` |
| `test`              | Independent verification, acceptance, review or test development.              | `#e17100` |
| `build`             | Build system, dependencies, developer tools and package contents.              | `#f54900` |
| `ci`                | Automated checks and delivery workflows in CI.                                 | `#0092b8` |
| `chore`             | Operations, administration, releases and repository maintenance.               | `#62748e` |
| `research`          | Research, diagnosis, prototyping or choosing a solution before implementation. | `#c800de` |
| `area:web`          | Interface, editors, responsive behavior and accessibility.                     | `#00a6f4` |
| `area:api`          | Server handlers, validation and authorization.                                 | `#155dfc` |
| `area:data`         | Databases, migrations, files, history, import and export.                      | `#0092b8` |
| `area:infra`        | Servers, containers, networks, deployment and recovery.                        | `#62748e` |
| `area:tooling`      | SDK tooling, package managers, linters, hooks and utility scripts.             | `#e17100` |
| `area:integrations` | Kaneo, Orca, external APIs, events and plugin catalog integration.             | `#8e51ff` |
| `area:i18n`         | Translations, locales and typed translation catalogs.                          | `#c800de` |
| `area:media`        | Promotional material, video, screenshots, covers and feature catalogs.         | `#ec003f` |
| `area:process`      | Planning, policies, teamwork and community maintenance.                        | `#79716b` |
| `epic`              | A substantial initiative with multiple independently accepted outcomes.        | `#7c3aed` |
| `security`          | Security, permissions, privacy, vulnerabilities and hardening.                 | `#e7000b` |
| `duplicate`         | A confirmed duplicate with an identified canonical task.                       | `#cfd3d7` |

The current rollout applies assignments to the Wiki project only. A legacy
workspace label named `Эпик` can remain on other projects. Do not rename or
delete it during a Wiki-only rollout: changing a shared definition also changes
its other assignments. Use `epic` for Wiki; migrating legacy assignments in
other projects is a separate operation.

## Examples

These are synthetic scenarios, not records of work on a live installation.

| Task result                                     | Combination                                               |
| ----------------------------------------------- | --------------------------------------------------------- |
| Fix an authorization defect                     | `fix` + `area:api` + `security`                           |
| Build an installer and reorganize its scripts   | `feat` + `refactor` + `area:infra` + `area:tooling`       |
| Restructure code, configure tools and adjust CI | `refactor` + `build` + `ci` + `area:tooling` + `area:web` |
| Prepare a package and its publication workflow  | `build` + `ci` + `area:tooling`                           |
| Compare package managers before a decision      | `research` + `area:tooling`                               |
| Write a recovery procedure                      | `docs` + `area:infra` + `area:data`                       |
| Independently review an interface change        | `test` + `area:web`                                       |
| Organize a multi-stage installation initiative  | `feat` + `epic` + `area:infra`                            |

## Relation to Conventional Commits

[Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) specifies
commit messages, not issue labels or their colors. Work types share its common
names, but `research` is a task classification extension. A research report
committed to Git would normally use `docs`; manual checks and operational work
may produce no commit.

The commit or PR type describes its actual diff. A mixed task can have several
types while each commit uses the appropriate one, for example:

```text
build(tooling): configure staged checks
ci(checks): limit verification to pull requests
refactor(review): split comment controllers by operation
```

An area can suggest a scope, but a precise module is often more useful. A
`security` label does not replace `fix` or declare a breaking change. Determine
the release version from the actual changes and the
[release procedure](../operations/releases.md), never from task labels alone.
Reserve `style` for formatting-only commits, not interface design. Add unused
types or contribution flags only after a recurring need and an agreed change
to this vocabulary.

## Apply and verify labels

Use the [Kaneo CLI](https://kaneo.app/docs/cli/reference) or another authorized
client. Bots retain their own accounts and permissions. Inspect the active
context and existing directory before writing:

```bash
kaneo context --jq '{server: .server.url, workspace: .workspace.name}'
kaneo label list
kaneo task view PROJ-123
```

Expect the intended server, workspace and task. Replace the synthetic task ID
with an authorized target. Add only missing labels, without replacing the task:

```bash
kaneo task edit PROJ-123 --add-label fix --add-label area:api --add-label security
kaneo task view PROJ-123 --jq '{ticketId, status, labels}'
```

Expect all requested labels and the original workflow state. Missing canonical
definitions require an authorized directory change; do not silently create
alternate names or colors. Renaming or deleting a shared label needs its own
scope check because it affects other projects.

For project-wide work, enumerate every task page, including Planned, Archived,
completed tasks and subtasks. Follow related-data pagination for labels and
links as well. Keep private before/after evidence, re-read each target before
writing, and verify complete coverage afterward. Preserve concurrent changes;
do not replace full task payloads or roll back someone else's work.

Task labels do not enable GitHub synchronization. Keep the integration's
reserved `priority:` and `status:` prefixes out of manually managed task labels.
External synchronization or publication requires its own authorized scope.

## Related documents

- [Documentation index](../README.md) locates project guides.
- [Agent rules](../../AGENTS.md) define change and approval boundaries.
- [Contributing](../../CONTRIBUTING.md) explains the development workflow.
- [Kaneo workspace labels](https://kaneo.app/docs/core/functional/manage-workspace-labels)
  recommends consistent work types, domains and a manageable vocabulary.
- [Kaneo GitHub integration](https://kaneo.app/docs/core/integrations/github/configuration#label-synchronization)
  describes reserved integration labels and custom-label synchronization.
