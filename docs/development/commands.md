---
title: "Development commands"
description: "Choose a Make target, understand its data boundary and locate its output."
status: ACTIVE
version: "1.4.11"
date: "2026-12-26"
reason: "Link the engineering guide and document shared formatting, dependency checks, exhaustive switches and complexity reporting."
tags: [technical, wiki, plugins]
---

# Development commands

Run GNU Make 3.81 or later at the repository root. Plain `make` prints help.
See [setup](setup.md) for prerequisites and [ops](../../ops) for the scripts.

## Routine work

| Command                | Result                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| `make help`            | List targets and their purpose.                                                                         |
| `make doctor`          | Check tools, Docker, the host image revision and local ports. Busy ports are informational.             |
| `make install`         | Install locked dependencies and enable Husky in a Git checkout.                                         |
| `make build`           | Build the SDK, plugin, OpenAPI contract and migrator. Verify bundled notices.                           |
| `make typecheck`       | Build SDK declarations and check the plugin.                                                            |
| `make lint`            | Run Oxlint, verify exhaustive switches and check Wiki file sizes and imports.                           |
| `make complexity`      | Report Wiki source functions above cyclomatic complexity 12.                                            |
| `make format`          | Format project files with Oxfmt.                                                                        |
| `make format-check`    | Check formatting without writing files.                                                                 |
| `make test`            | Run Node tests for tools and fast Vitest tests for Wiki. Skip database and S3 scenarios.                |
| `make docs-check`      | Check Markdown style, metadata, headings, links and issue forms. External URLs are syntax-checked only. |
| `make prepare-develop` | Stage removal of tracked `.work/` files while keeping local copies.                                     |
| `make check-develop`   | Verify that HEAD and the index contain no `.work/` entries.                                             |
| `make check`           | Run documentation, format, type, lint and fast test checks together.                                    |
| `make pack`            | Build and verify the archive. Print its SHA-256 and path under `output/wiki-release/`.                  |

Use `make test TEST=tests/rich-content.test.ts` to select one plugin test file.
The Node tests still run.

## Source layout and checks

See the [engineering guide](engineering.md) for source layout, dependency boundaries
and review criteria. See [formatting](#formatting) for staged checks.

The [structure check](../../ops/checks/project/check-structure.mjs) counts comments and blank lines
in handwritten Wiki source and tests. Apply the first matching limit in the table.

| File                    | Maximum lines |
| ----------------------- | ------------: |
| Tests and test fixtures |           600 |
| UI (`.tsx`)             |           400 |
| Server TypeScript       |           450 |
| Other TypeScript        |           300 |

The full lint command runs the strict workspace checks first. A separate type-aware
Oxlint pass checks only `typescript/switch-exhaustiveness-check` in Wiki sources and tests.
The same command runs in code PR checks. A staged lint pass alone cannot verify the
callers of a changed type.

### Review complexity

Run `make complexity` to review functions above cyclomatic complexity 12. The report scans
handwritten `.ts` and `.tsx` files in `plugins/wiki/src` and excludes declarations, `*.test.*`,
`*.spec.*` and `*.typecheck.ts` files. Complexity findings are warnings. Lint errors still fail
the command. The report is opt-in and runs separately from routine lint and CI.

Use the [review criteria](engineering.md#review-evidence) to assess a complexity finding.

## Formatting

[EditorConfig](../../.editorconfig) sets UTF-8, LF, final newlines and two-space indentation.
It preserves Makefile recipe tabs and Markdown hard breaks. [Oxfmt](../../.oxfmtrc.json)
formats supported files at a target width of 120. [Markdownlint](../../.markdownlint-cli2.jsonc)
checks breakable prose at 120 and allows long links, unbreakable text, tables and code blocks.
[Vite+](../../vite.config.ts) loads the shared Oxfmt settings. Oxlint checks code correctness.

Open the repository root in VS Code with the EditorConfig and Oxc extensions enabled.
The [workspace settings](../../.vscode/settings.json) set a 120-column ruler and select
Oxc as the format-on-save provider. They use the Oxfmt and Oxlint binaries installed
by the pnpm lockfile so the extension can find them in this workspace. Check the
**Format Document With...** menu for TSX, CSS, YAML and Markdown files. If a language
override selects a different formatter, select Oxc for that
language in the workspace. Keep Markdown hard breaks by leaving **Trim Trailing Whitespace**
disabled for Markdown. Use `make format-check` to check the resulting files with the CLI.

The [pre-commit hook](../../.husky/pre-commit) uses [lint-staged](../../lint-staged.config.mjs)
to format staged files, run lint on staged scripts and check affected Wiki modules.
Review the staged diff after a failed check. Unstaged edits stay out of the commit.
Keep vendored code, generated output, the lockfile and applied SQL migrations
out of formatting changes. CI disables Husky and runs checks independently.
Run `make check` before handing off.

## Translate Wiki

Add the English message to the owning [module](../../plugins/wiki/src/web/translations.ts).
Keep the English object literal with `as const`. Use `defineLocale(english)` for the
complete Russian catalog. Both languages must cover every key before fallback.
Preserve names inside `{{...}}`. Their order can change.

```ts
const english = { restoreRevisionConfirm: "Restore {{source}} after {{head}}?" } as const;
const russian = defineLocale(english)({
  restoreRevisionConfirm: "После версии {{head}} вернуть версию {{source}}?",
});
```

In a component, use [useWikiT](../../plugins/wiki/src/web/hooks/use-wiki-t.ts).
Use named SDK imports to keep the raw hook inside the wrapper. For helpers, accept
`WikiTranslate`. A dynamic key must accept the same arguments in every branch.
Otherwise, call the translator separately in each branch.
The English literals supply the keys and variable
names. The hook specifies which variables are numeric. When adding a numeric variable,
update its type there. Use the plural base key with numeric `count` even if the
message omits the number. Keep the `_one`, `_few`, `_many` and `_other` forms in both
catalogs. Leave the base key out of the dictionaries.

```ts
const t = useWikiT();
t("restoreRevisionConfirm", { source: 2, head: 5 });
t("editorWords", { count: 21 });
```

For a partial language, import `assembleLocale` and [definePartialLocale](../../plugins/wiki/src/shared/i18n/locale.ts)
in `src/web/translations.ts` and extend the exported catalogs as shown below. Omit
untranslated keys. Use a valid language tag for each catalog. The checks reject
equivalent identifiers such as `ru-RU` and `ru-ru` to prevent accidental replacement.
Include a valid language tag such as `fr-FR` in `locale` to
format dates in the selected language.

```ts
const english = messages("en-US");
const partialFrench = definePartialLocale(english);
const french = assembleLocale("fr-FR", {
  coreFrench: partialFrench({ locale: "fr-FR", save: "Enregistrer" }),
  documentFrench: partialFrench({ unlinkDocument: "Détacher {{title}}" }),
});

export const translations = {
  "en-US": english,
  "ru-RU": messages("ru-RU"),
  "fr-FR": french,
};
```

Pass the original named fragments to `assembleLocale` for every language. Do not
merge fragments with object spread first: that would erase duplicate keys before
validation. Assembly rejects a repeated own key even when both values are identical,
and reports the locale, key and both module names. The same key in separate languages
is valid. Keep fragment validation with `defineLocale` or `definePartialLocale` before
assembly; the assembler checks collisions, not message content.

Kaneo uses English for each missing key and interpolates the supplied values.
An empty string stays empty. A template without `{{title}}` silently drops the title.
Checks reject both mistakes, unknown keys and unexpected variables, even for partial
languages. Omitting `head` from the restore call would leave a visible placeholder.
The typed hook catches that mistake before runtime and delegates lookup to the SDK.

Run `pnpm typecheck` after building the SDK to check the calls and
[negative examples](../../plugins/wiki/src/web/translations.typecheck.ts).
Run `pnpm test src/web/translations.test.ts` for completeness, collisions between
modules, raw templates, interpolation and plural fallback.

## Branch materials

Use the full name from `git branch --show-current`, including slashes. If HEAD is
detached, switch to the intended branch before writing shared notes.
For example, on `feat/page-links` create these files as needed.

- `.work/feat/page-links/` holds optional specs, plans and review notes safe to share.
  Commit selected files explicitly. For a child branch, record the parent branch and
  starting commit in the spec. Read inherited notes in place and edit only your own
  folder. A PR into another working branch can carry both folders.
- `output/feat/page-links/` holds ignored prototypes, test evidence and local drafts.
  Reserve `output/dev/` for the local host and `output/wiki-release/` for the release tools.
  If the first component of a branch name is `dev` or `wiki-release` (any case), put its
  files under `output/.branches/<full-branch-name>/`. For example, on `wiki-release` use
  `output/.branches/wiki-release/pull-request.md` so `make release-prepare` cannot overwrite it.
  Copy anything you need before removing the worktree. Leave other output folders alone.
- `docs/` describes current behavior and constraints. Include the relevant guidance
  in the same change. `make docs-check` rejects Markdown and HTML links to `.work/` and
  `output/`, even when the files exist locally. Use the changelog for user-visible changes.

### Prepare a PR into develop

Review the full diff, including inherited changes, before opening or retargeting
a PR to `develop` or `master`. Keep private material out of every commit. Pushed notes can
remain visible through a PR.

1. On the source branch, run `make prepare-develop`. It stages removal of all
   tracked `.work/` files and leaves them on disk. It stops on staged changes
   or modified tracked notes.
2. Review `git diff --cached --stat` and commit any removals. Move notes you need
   into the ignored branch directory before switching branches. A blanket add
   can stage them again.
3. Run `make check-develop` and `make check`. The first checks HEAD and the index.
   The [PR workflow](../../.github/workflows/wiki.yml) checks the proposed merge
   tree for `.work/` whenever the base is `develop` or `master`.
   Fix failures before merging.
4. After explicit approval, use **Squash and merge** to keep intermediate commits
   out of protected branches. Squashing retains every file in the final tree.
   GitHub rulesets enforce PRs and the successful `check` status. Follow the
   [message procedure](#squash-commit-messages) for every squash merge.

For release PRs into `master`, use the same commands above and follow the
[release branch procedure](../operations/releases.md#branches-and-protection).
Ordinary work targets `develop`. Only a release PR may target `master`; its
version must match the manifest and dated changelog.

### Squash commit messages

For every squash merge into `develop` or `master`, including release and
synchronization PRs, prepare and review an explicit subject and body.

- Write a concise English Conventional Commit subject describing the final PR result.
- Write a short body explaining the result and relevant task or PR references.
  For a trivial change, a task reference is sufficient.
- Replace GitHub's generated body. Do not copy lists of commits, merge messages or
  inherited release history into it. Summarize the final diff.
- With GitHub CLI, always pass `--subject` and `--body-file` (or an explicit
  `--body`). Keep multiline text in an ignored file under the current branch's
  output directory. Review the exact text before submitting the merge.
- Keep `--match-head-commit` bound to the reviewed SHA and retain the existing CI
  and owner approval requirements. In GitHub's UI, edit and review both message
  fields before confirming.
- After merging, read the resulting commit subject and body and verify they match
  the reviewed text. Record its SHA in the task. If the published message is wrong,
  report it; rewriting protected history requires separate owner authorization.

A synchronization message can use the following form.

```text
chore(release): synchronize published Wiki 0.4.1

Synchronize the published release from master into develop.
Preserve release notes and migration files.

Refs: WIKI-165
```

See the [GitHub CLI merge reference](https://cli.github.com/manual/gh_pr_merge)
for message and reviewed-SHA options.

## Check the project overview

For both READMEs, `make docs-check` also compares the names of linked WebP and MP4
files and verifies their language folders. For visual changes, start with the
[media guide](../media/README.md) and
[review the overview](../media/production.md#review-the-overview).

## Environments

- `make dev` builds the package and starts a [persistent workspace](setup.md#start-a-development-host)
  with PostgreSQL and optional MinIO. `make dev-logs` shows recent logs.
  `make dev-stop` keeps volumes. Preserve `output/dev/.env` and the checkout path,
  which determines the Compose project.
- `make smoke` tests the package without object storage. `make smoke-files` adds
  an isolated Moto S3 service. Both require the [pinned image](host-check.md#build-the-host).
- `make upgrade-check` uses temporary PostgreSQL 16, the packaged migrator
  and the [migration baseline](../operations/releases.md#migration-baseline).
  It exercises guarded startup, missing SQL, incomplete restores, repeat
  migrations and recovery on disposable databases only. The packed migration
  safety check also forces two simultaneous fresh/upgrade runs, rejects changed
  checksums, and rehearses lock timeout, failed SQL and a killed client with a
  bounded server-side timeout. It compares retained data after each rejection.
  The label cutover check upgrades old YAML/BOM and trash pages, verifies dry-run
  rollback and retries, and reaches guarded startup after offline reconciliation.
  When adding a SQL
  migration, update the [manifest](../../plugins/wiki/scripts/install-manifest.mjs)
  and [schema checks](../../plugins/wiki/scripts/install-target.mjs) together.
  Preserve every applied SQL file and digest.
- `make ci` runs the [full local suite](setup.md#full-local-checks), including
  packaging, integration, [legacy import](../operations/migration.md#inventory-and-target-verification),
  migration, both host checks and Chromium. Run it only
  on trusted changes with local Docker.
- Only `make pilot-status`, `make pilot-backup` and `make pilot-update` target
  an existing pilot. Follow the [operator instructions](../operations/pilot-controls.md)
  for project, backup, archive and digest variables.

Use the Make targets above for host checks. The fixture script
`ops/checks/host/host-fixture.mjs` requires `WIKI_CHECK_HOST=1` and uses only the test ports.
`ops/checks/host/install-packed.sh` requires the same flag and an explicit `CHECK_RUNTIME`
directory. It writes the config and package there.

To rehearse the offline operator procedure on synthetic data, pass a trusted
archive to the script below. It creates temporary Compose projects and uses
local PostgreSQL 16, MinIO and pinned Kaneo images.

```bash
bash ops/checks/host/pilot-control-check.sh output/wiki-release/kaneo-plugin-wiki-0.4.0.tgz
```

## Release rehearsal

`make release-prepare` writes a local checklist and draft PR body to
`output/wiki-release/pull-request.md`. `make release-check` runs the full
local suite and prints the notes and checksum. On an ordinary branch it
previews Unreleased changes. A [release branch](../operations/releases.md#prepare-a-release)
requires the matching manifest version and changelog. Neither target pushes
commits, creates tags, opens PRs, deploys or publishes.

Return to the [documentation index](../README.md) for operator procedures.
