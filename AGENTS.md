---
title: "Working on Kaneo plugins"
description: "Project rules for agents and the people reviewing their changes."
status: ACTIVE
version: "1.2.5"
date: "2026-12-26"
reason: "Link the engineering criteria for Wiki changes and reviews."
tags: [development, plugins]
---

# Working on Kaneo plugins

Before editing, read the nearest instructions, [contribution guide](CONTRIBUTING.md)
and [relevant project guide](docs/README.md). The operator is responsible for the change.
Use the [engineering guide](docs/development/engineering.md) to design and review Wiki changes.

## Branch materials

Read [the branch workflow](docs/development/commands.md#branch-materials) before planning.
Use `.work/<full-branch-name>/` for shared specs and plans, even when a skill suggests
`docs/superpowers/`. Read inherited context and edit only your own folder.
Keep private files in `output/<full-branch-name>/`. If the first component is `dev` or
`wiki-release` (any case), use `output/.branches/<full-branch-name>/` to avoid overwriting
local development or release files. Never commit secrets or raw exports.

Before a PR into `develop` or `master`, run `make check-develop` on the full result.
Squash merge only after explicit approval. Follow the
[squash commit message procedure](docs/development/commands.md#squash-commit-messages).
Always supply an explicit subject and body, review them before merging, and verify
the published message afterward. Never accept an automatically generated commit list.

## Documentation

Document current behavior with the change. Verify commands, results and limits against
the implementation. Keep each procedure in one guide, link it from the
[index](docs/README.md) and point other guides to it. Keep plans in the tracker
and working files out of published links. Preserve recovery steps and compatibility
limits. Keep both root READMEs aligned and free of frontmatter. Run `make docs-check`.

## README and media

Start with the [media guide](docs/media/README.md) for illustrations, covers and video.
For a tour edit, update the affected chapters in the [screenplay](docs/media/screenplay.md)
and verify both languages against the [production checks](docs/media/production.md).
Keep the short preview and full film as separate deliverables. Change only the requested
assets. Keep recording sessions, raw frames and render intermediates out of published files.

## Rules for each change

Track each assignment in Kaneo and follow the
[task label guide](docs/development/task-labels.md). Read the current task,
comments and relations before work; keep its status and progress notes current.
Combine work types, areas and flags by the agreed scope. Preserve unrelated
labels and workflow fields, and recheck labels before handoff. Do not extend a
project-only assignment to other projects or rename shared definitions implicitly.

1. Inspect the worktree and branch. Preserve unrelated work. Keep parallel
   edits isolated. Never discard changes, delete user data or rewrite Git
   history without explicit authorization.
2. Agree on the outcome and acceptance checks first. Discuss architecture,
   storage and significant interface changes before implementing them.
   Working PRs target `develop`; release PRs target `master` under the
   [release procedure](docs/operations/releases.md). Branch from `develop` or
   the agreed parent of a stacked PR. Write English documentation,
   Conventional Commits and PRs. Keep translation catalogs localized.
3. Keep changes inside the plugin boundary. Use the supported Plugin API
   and SDK. Do not patch Kaneo core. Record each compatibility workaround,
   its regression check and when to remove it in
   [host integration](docs/decisions/host-integration.md).

4. Check permissions, workspace, project membership, resource ownership and
   API key restrictions on the server. Test denied and cross-workspace
   requests as well as successful requests.
5. Keep applied migrations immutable. Preserve legacy revisions, relations
   and files retained by history. For storage changes, rehearse a backup,
   upgrade and rollback on disposable data before touching an installation.
6. Use synthetic fixtures. Keep personal data, access tokens, private URLs,
   real exports and raw logs out of the repository, PRs and agent prompts.
   Follow [security reporting](SECURITY.md) for suspected vulnerabilities.
7. Reuse Kaneo components and design tokens. Keep English and Russian keys
   and placeholders aligned. Check keyboard, mobile, reader and failure
   states for interface changes.
8. For editor storage changes, test Markdown round trips and old revisions.
   For synchronization changes, use two clients, interrupt the connection
   and verify convergence and saved state after reconnecting.

9. Run focused tests during development, `make check` before handoff and
   [full local checks](docs/development/setup.md#full-local-checks) for
   trusted integration changes. Obtain independent review for significant
   changes. Distinguish passed, skipped, failed and unavailable checks.
10. Update guides and [Unreleased](CHANGELOG.md#unreleased) for visible
    changes. Verify [bundled rights](docs/development/licensing.md).
    Require explicit authorization for each merge, release, visibility
    change or deployment. Never infer deployment approval from a merge.
