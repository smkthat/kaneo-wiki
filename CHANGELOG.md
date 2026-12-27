---
title: "Wiki changelog"
description: "User-visible changes and upgrade notes for the Wiki plugin for Kaneo."
status: ACTIVE
version: "1.9.6"
date: "2026-12-27"
reason: "Bound malformed-card recognition and keep rich-node text literal in excerpts after the latest review."
tags: [technical, wiki, plugins]
---

# Changelog

Record user-visible changes to `kaneo-plugin-wiki` under **Unreleased**.
Link the PR and flag required upgrade steps.

Versions 0.1.0 through 0.3.0 were local pilot builds. Dates below refer to
Git history in Magadan (UTC+11). These builds had no release tags or GitHub
Releases. The document version in the header tracks edits to this log.

## Unreleased

### Changed

- Place icon-only Visual/Markdown controls in the header of new and existing
  page editors. Use a text cursor for Visual editor and retain the pencil for
  Suggest changes. Separate labels from the editor and linked tasks from attachments.
- Use compact C as the only supported entity grammar. Mention is valid only for
  users; inline references, text links and block cards support all entity kinds.
- Preserve rich content through explicit `:::wiki rich <JSON>` fallback and validate
  clipboard fields before normalization. Remove legacy writers, staged activation,
  client-codec negotiation and format-conversion controls.
- Automatically convert recognized old entity documents during explicit upgrade
  maintenance and legacy import. Append canonical heads, retain raw history and
  proposals, and use validated projections for visual history, review and restore.
  [PR #65](https://github.com/smkthat/kaneo-wiki/pull/65). Before upgrading, retain a
  complete matching database/object backup and use matching browser/server preview
  packages; follow [compact source recovery](docs/operations/maintenance.md#compact-source-recovery).
- Offer exact original Markdown downloads independently of the converted view.
  Retain previous collaboration state and dirty drafts; reject stale pre-cutover
  writes. Interrupted maintenance resumes safely and incomplete startup is refused.
  Malformed, unknown or ambiguous records retain source recovery and diagnostics;
  one deeply nested record cannot block unrelated conversion.
- Retain incompatible pre-C collaboration states before retiring their generations.
  Verify source/model correspondence before opening or applying updates, preserve
  matching sessions and keep ordinary polling free of Y.Doc allocation.
- Preserve full nested native link/image labels without false entity matches,
  adjacent atoms and their task occurrences. Rebuild parser6 projections to repair
  earlier cached matches. Keep highlighted atoms in source mode
  when the pinned manager cannot preserve their marks; rich fallback stays lossless.

### Added

- [Check stable Kaneo releases](docs/operations/compatibility-monitor.md) daily or on demand.
  Review the source report and optionally qualify the exact published Wiki 0.4.1 archive
  in an isolated disposable VM.

### Fixed

- Keep malformed-card recognition bounded without changing standalone boundaries.
  Preserve literal rich-node text in card excerpts while omitting entity metadata
  and fenced examples.
  [PR #65](https://github.com/smkthat/kaneo-wiki/pull/65)

- Revalidate old collaboration certificates after the stricter card grammar;
  retain unsupported generations before opening the Markdown recovery route.
  Preserve escaped literal card examples in excerpts.
  [PR #65](https://github.com/smkthat/kaneo-wiki/pull/65)

- Keep EOF syntax declarations reversible after adding content, reject malformed
  standalone card anchors, and omit compact entity metadata from card excerpts
  while retaining protected code examples. Deliver delete-only collaboration
  updates even when a material change made the revision certificate stale.
  [PR #65](https://github.com/smkthat/kaneo-wiki/pull/65)
- Restore verified old discussion positions during maintenance and retain their
  original coordinates before normalization. Show **Target needs verification**
  when an unmarked range could refer to different fragments in the old and C
  models; disable its navigation and highlights while preserving quotes, comments,
  authors and timestamps. Certify new anchored discussions as C. Some older C
  discussions without recorded provenance also require verification.
  [PR #65](https://github.com/smkthat/kaneo-wiki/pull/65)
- Keep newer edits and the warning about unsaved changes when an earlier
  save finishes after you reopen the same page in the Markdown editor.
  [PR #60](https://github.com/smkthat/kaneo-wiki/pull/60)
- Return focus to the opened article after saving Markdown or restoring
  from Trash. Escape closes the card field menu even while it opens.
- Prevent duplicate task links and conflicting document requests. Clear a
  failed revision reload notice on retry and dismiss stale review prompts
  after losing access. Readers can inspect historical labels.
  [PR #61](https://github.com/smkthat/kaneo-wiki/pull/61)
- Let Tab move from label suggestions to the page tree and Trash in the
  Pages drawer. Keep focus in search after selecting or removing filters.
- Keep the change counter and highlights aligned when a suggestion refreshes.
  If the selected position disappears, show the last remaining change.
- Task cards and linked rows show the calendar day chosen in Kaneo across time zones
  and daylight saving changes. Older timestamps without a zone still use local time.

### Breaking changes

- The development build targets [Kaneo main at `b93f839e`](docs/operations/compatibility.md#development-candidate)
  with engine `2.53.0`. Stable `v2.53.0` lacks Plugin Host. Keep published Wiki 0.4.0 and 0.4.1
  on `ed9a40fb` with their original installer. Test the new pair in a separate checkout.
  [Rehearse migration and rollback](docs/operations/maintenance.md#rehearse-a-host-change)
  before a host change. Kaneo applies two core migrations. Wiki adds no SQL.

## 0.4.1 - 2026-12-20

### Fixed

- Wait up to ten minutes for npm registry visibility after publishing without
  repeating publication. Increase the publish job timeout to allow verification.
  [PR #52](https://github.com/smkthat/kaneo-wiki/pull/52)

### Compatibility

Tested with usekaneo/kaneo@ed9a40fb66dfc2a756e1023b294033dfd0b57017 (main).
Experimental Plugin API v1 configuration, one process, Linux ARM64.
Runtime and migration bytes are unchanged from 0.4.0.

### Upgrade

Back up existing Wiki storage before maintenance and stop writes before replacing
the package. No new migrations. Use the verified 0.4.1 archive or exact npm version
with the existing installer and explicitly recreate the container when ready.

### Rollback

Restore the verified 0.4.0 package and previous configuration after stopping writes.
No schema downgrade is needed. Retain the checked backup.

## 0.4.0 - 2026-12-19

### Added

- The manual npm workflow supports an explicitly selected first-package token
  bootstrap with provenance; ordinary subsequent publications use OIDC.
- First experimental release for project Wiki pages, Markdown and visual editing,
  revision history, retained attachments, comments and suggestions, project labels,
  linked tasks and collaborative editing on a pinned Kaneo Plugin Host.
- Prepare new and existing compatible installations with a verified archive or
  exact npm package, dedicated PostgreSQL storage and optional private S3 storage.
  Package and image publication remain separate operations.

- The packed offline label reconciliation tool repairs YAML/BOM and trash indexes
  before guarded startup after old-schema upgrades. It previews changes by default
  and preserves source and history. See the [maintenance procedure][v040-1].

- The [installation decision][v040-2] records the first
  experimental configuration: a pinned Plugin Host, a dedicated Wiki database,
  optional S3 storage and single-process collaboration. Existing database upgrades
  remain an explicit maintenance step after stopping writes and verifying a backup.
  Disposable checks now cover concurrent migrations, checksum rejection, lock
  timeout, failed SQL and client interruption in addition to backup restore.

- Contributors and agents share a [Kaneo task label guide][v040-3]
  with combinable work types, areas, colors and scoped assignment checks.

- The Compose installer refuses `plan` and `prepare` when the selected host has
  `DISABLE_PLUGINS=true`, including repeat preparation. It stops before package
  access, image builds or output changes and leaves plugin settings to the operator.

- Fix npm workflow validation by evaluating the temporary path inside its steps.
  CI now validates workflow expressions with checksum-pinned actionlint.

- CI checks working PRs into `develop` and release PRs into protected `master`. Only an
  owner-merged release PR triggers GitHub Release publication; npm still requires
  a separate manual run from the verified release tag. See the
  [release branch procedure][v040-4].

- Prepare the public package as `kaneo-plugin-wiki`, retaining plugin ID `wiki`.
  Rebuild unpublished pilot archives and update imports and package paths.
  Follow the [npm release procedure][v040-5]
  for explicit dry-run and publication. Existing data and migration locks stay unchanged.

- The [Compose installer][v040-6] prepares a verified archive
  or pinned npm package for new and existing compatible hosts. When Wiki
  preparation fails, Kaneo starts with its original plugin configuration.
  Both sources use `--install` and require a package built with `dist/install.json`.
  The installer checks the active configuration path, SQL inventory and
  schema, reports database errors by category and verifies existing MinIO
  credentials and permissions before granting access.
- [Operations scripts][v040-7] are grouped by
  purpose. Use the updated guide paths for direct script calls. The `./wiki`
  and Make commands and the original pilot mounts are unchanged.

- [Typed translations][v040-8] catch missing keys and
  incorrect arguments in the editor. English and Russian stay complete. Additional languages
  can use Kaneo’s English fallback for individual messages.

- Contributors get [staged formatting and lint checks][v040-9].

- Both READMEs link to the localized feature catalog and the full promo video.

### Changed — Wiki materials and navigation

- Browse linked pages and tasks in one-line rows with their dates. Task rows
  include the ticket, priority, occurrence count and pin when available. Migration 011 adds
  optional target references to existing document links.
- Attachment rows show the filename, MIME type and file size. Download errors
  and the fallback link stay visible in the compact reader.
- Loading and retry feedback remains available while a section toggle is disabled.
- Expand or collapse materials sections individually or together. The contents
  menu links directly to populated sections. See [navigation][v040-10].
- Switch between **Page** and **Materials** on screens up to 390 px wide.
  Open the full-screen page tree from the same toolbar.
- Choose a project directly from the Wiki welcome screen. Use the
  [page label picker][v040-11] to assign and remove labels.

### Added — project labels

- [Assign and filter page labels][v040-11] using the
  project directory or Markdown. Rename and remove labels across the project.
  [PR #33][pr33]
- Restoring a revision from before migration 009 can reuse existing labels by name.
  Clearing labels in Markdown preserves the other metadata fields.
- Live editors confirm label changes with **Done**. A conflict lets them compare
  the saved and local labels while the body continues to sync. They can discard or
  retry a refused label change, and download a pending draft if a reopened page
  requires Markdown editing.
- Wiki asks you to reselect a label if its directory entry changed before saving.
  Concurrent selections of the same label ignore differences in case.
- Combined search keeps the typed text when choosing a different label and drops
  deleted labels after refresh. Independent review edits preserve Markdown line
  endings. Bulk label changes retain legacy page titles.
- Manual saves merge independent label and metadata edits. Reviewing a conflicting
  draft retains independent edits and the selected label color. A refused save
  refreshes label permissions. Matching label changes in manual edits and
  suggestions preserve independent metadata after label names are normalized
  or the last label is cleared. New label dialogs start with Stone.
- Review uses surrounding text to locate edits to repeated words. Draft downloads
  keep the original body for label-only changes. Visual edits can normalize
  Markdown markers and line endings. A leading horizontal rule stays in the
  body even when the following text looks like YAML.
- Accepting a suggestion that changes both labels and text keeps independent edits
  when its text is already present, including paragraphs appended after the edit.
  If both changes are present, acceptance uses the current revision.
- Before upgrading, follow the [migration 009 cutover][v040-12].

### Added — task references

- [Linked tasks][v040-13] combine saved mentions and
  manual pins in both directions. Use the count to navigate matching text and
  cards, including matches inside collapsed blocks. A formatted task link counts
  once, including a link with an inline code span. A code-only example is skipped.
  Moving a task keeps its pins dormant until it returns. Final deletion clears
  pins from its former projects in the same workspace. [PR #33][pr33]
- Typing with the task finder open keeps your place in the article. If task details
  fail to load, retry the affected row without leaving the page.
- Apply migration 010 with the packaged migrator to build the
  [task index][v040-14].

### Changed — local Kaneo builds

- New previews, the development environment, host checks and the pilot now use
  [Kaneo core `ed9a40fb`][v040-15]
  from `main`. Existing previews keep their cached image.

### Added — configuration

- [Find environment variables][v040-16] and templates for
  preview storage and the original Compose pilot.

### Added — local preview

- [Start a local preview][v040-17] with `./wiki`.
  Docker builds Kaneo and Wiki locally. Both databases persist across restarts. [PR #31][pr31]

### Changed — repository

- People without an invitation can email the maintainer about
  [security issues][v040-18] or
  [conduct concerns][v040-19]. [PR #32][pr32]
- [Host checks and package installs][v040-20]
  no longer default to the pilot when run directly. [PR #22][pr22]
- The original Compose pilot now requires [private credentials][v040-21]
  before recreating containers. Existing stores keep their credentials.
  The `./wiki` preview is unchanged. [PR #22][pr22]
- The repository is now [smkthat/kaneo-wiki](https://github.com/smkthat/kaneo-wiki).
  Update the URL of your Git remote. The plugin ID and package name are unchanged. [PR #25][pr25]

### Added — documentation

- The [English][v040-22] and [Russian][v040-23]
  overviews show how teams link guides and meeting notes to tasks. Both include
  a short preview and [host compatibility][v040-24].
  [PR #23][pr23] · [PR #28][pr28]
- The full tour in [English][v040-25] and [Russian][v040-26]
  follows a decision from review to its use in a later task. [PR #30][pr30]
- The [documentation index][v040-27] groups guides by task. [PR #27][pr27]

### Added — development and operations

- [Resume interrupted MinIO setup][v040-28]
  without replacing the Wiki account or its key. [PR #22][pr22]
- `make ci` checks [legacy imports][v040-29]
  on temporary PostgreSQL and S3 instances. [PR #22][pr22]
- Start an isolated development host, run the full suite locally and
  rehearse releases with the [Make commands][v040-30].
  The [pilot controls][v040-31] require an explicit
  installation and a verified cold backup before an update. [PR #22][pr22]
- The Wiki archive includes [third-party notices][v040-32]
  for bundled libraries, fonts, data and adapted code. [PR #22][pr22]

### Added — workspace transfers and host checks

- Moving a project retains its Wiki and current task links in the source
  workspace. Administrators can [transfer the Wiki][v040-33]
  using a short-lived approval and explicit destination acceptance.
  Apply migration 008 before starting this build. Back up the database
  and objects before transferring any data. [PR #21][pr21]
- Run a [disposable host check][v040-34] with scoped keys,
  a project handoff and optional S3 emulation.

### Fixed — checklists

- [Checklist items][v040-35] use Kaneo's
  checkbox in reading and editing modes. Wrapped labels align with their
  first line. Open subitems stay readable when a parent is checked. [PR #29][pr29]

### Fixed — access, collaboration and storage

- Reject stale UI writes after a workspace change and bound JSON request
  sizes before parsing. Existing API clients may send `expectedWorkspaceId`
  on writes to opt in to the workspace check.
- Protect other authors' replies when deleting discussions. Refresh linked
  materials after remote saves and skip unchanged review lists.
- Load only WOFF2 math fonts and warn when temporary file cleanup falls
  behind. Ready attachments remain protected, including historical files.

### Added — installation and releases

- Run database migrations directly from the installed package with Node.js.
  The archive includes `dist/migrate.mjs`, its PostgreSQL client and SQL
  files. Keep using a dedicated Wiki database.
- Review release notes and checksums before merging a [release PR][v040-36].
  After the repository owner merges it, the workflow verifies the package and
  publishes the archive and `SHA256SUMS`. Deployment is separate.

### Fixed — OpenAPI version

- The API contract now reports the installed plugin version instead of
  `0.1.0`. The OpenAPI specification stays at 3.1.0. [PR #20][pr20]

### Compatibility

Tested host target: usekaneo/kaneo@ed9a40fb66dfc2a756e1023b294033dfd0b57017 (main),
Plugin API v1, Linux ARM64 containers and one Kaneo process. The host internally
reports 2.50.0; this version string alone is not a compatibility guarantee.
Stable Kaneo 2.52.0 and 2.53.0 lack Plugin Host. Other revisions, architectures
and multiple replicas require separate qualification. The npm distribution channel
is `experimental`.
See the [compatibility matrix][v040-24].

### Upgrade

Rehearse on an isolated restore first. Stop all writers and Kaneo, preserve the
previous package and configuration, and verify a coordinated backup of both
databases and all objects, including files retained by history. Install the
matching package and explicitly run its SQL migrator, then the offline label
reconciliation preview and `--apply` before verifying `migrate.mjs --install`.
Do not use ordinary startup to upgrade an old schema. Save or download drafts
from older editor tabs before the migration 009 cutover. Optional document-link
backfill remains a separate maintenance operation.
Use the [maintenance procedure][v040-37]
and [offline label cutover][v040-1].
For the guarded Compose installer, `prepare` leaves an existing container unchanged;
first activation requires the generated recreation command. Subsequent restarts
use guarded Wiki startup. Workspace enablement remains separate.

### Rollback

Stop writers and preserve later edits separately. Restore the matching previous
package, configuration, both databases and retained objects from the same verified
backup. A snapshot rollback loses writes made after that backup. There is no
in-place SQL downgrade; never start an old writer against the upgraded schema.
Verify health, permissions, a page, history and attachments before resuming writes.
See the [rollback procedure][v040-38].

## 0.3.0 - 2026-12-13 (pilot)

### Added — personal settings and project defaults

- Choose which fields appear on task, project, page and user cards. Open
  **Card display** in an article, or use the gear beside the project picker
  for a preview and the full settings. Drag fields, use the keyboard or
  tap a handle to move them. Hidden fields keep their positions.
- Personal choices follow the current user, workspace and project in this
  browser. Administrators can save shared defaults. A conflicting save
  keeps the draft for review. Layout changes leave page history untouched.

### Changed — card content

- Task cards show live details, including labels, selected custom fields
  and separate subtask and checklist counts. Open each **+N** list for
  more values or open the task itself to edit it in Kaneo.
- Task, project and page cards can show two or three lines of text.
  User cards place the photo or initials beside the name and visible
  fields. Email stays hidden by default.

### Upgrade — migration 007

Apply migration `007_card_defaults.sql` for project defaults. Existing
pages and revisions need no conversion.

[Design #17][pr17] · [Implementation #18][pr18]

## 0.2.4 - 2026-12-13 (pilot)

### Fixed — pages panel controls

- Centered the pages toggle on the divider and kept both halves clickable
  when collapsed. Removed the old grip while preserving drag and keyboard
  resizing. [PR #16][pr16]
- Matched the Trash label to page links. Its icon and text turn red on
  hover. [Direct fix 33d45bd][trash]

## 0.2.3 - 2026-12-13 (intermediate pilot)

### Added — full-screen reading and panel collapse

- Readers can enter full screen from page details, including with read-only
  access. Collapse the pages panel independently of its saved width. The
  mobile drawer remains available.

This build was part of [PR #16][pr16]. The same PR brought 0.2.4 to
`develop`. [Intermediate commit 1e83b63][reader]

## 0.2.2 - 2026-12-13 (pilot)

### Added — full-screen editing

- Edit new and existing pages in full screen. Leaving full screen preserves
  the selection, scroll position and undo history. Escape closes an open
  menu or dialog first.

### Changed — page and review controls

- Moved review tools to the right of page details. The review icon indicates
  pending work. Formatting, reference and review menus use consistent
  selection controls. [PR #15][pr15]

## 0.2.1 - 2026-12-13 (pilot)

### Added — Kaneo language preferences

- Wiki follows the signed-in user's English or Russian language selection
  in Kaneo, including dates, plural forms and accessible labels. Switching
  languages preserves page content and drafts. English block commands
  also work in Russian. [PR #14][pr14]

## 0.2.0 - 2026-12-13 (pilot)

### Added — collaborative block editing and history

- Create and rearrange Tiptap 3 blocks with `/`, `\`, the **+** button or
  drag handles. Use the sticky toolbar, selection and table menus, search
  and replace, callouts, equations and code highlighting. [PR #6][pr6]
- Insert pages, tasks, projects and people as mentions, inline references,
  links or cards. Wiki resolves each target with the viewer's permissions.
  [PR #5][pr5]
- Edit a page together, see collaborators' cursors and follow autosaved
  revisions. Connection retries retain unsent changes in the open tab.
  Download a draft before reloading if a save fails.
  [PR #8][pr8] · [PR #11][pr11]
- Discuss selections in threads, reply, resolve or reopen comments, and
  review proposed edits individually or in groups. Only accepted suggestions
  change the published page. [PR #9][pr9] · [PR #12][pr12]
- Preview and compare any two revisions. Restoring a revision creates a new
  one and recovers recorded attachments, task links and related documents.
  Files needed by earlier revisions remain available.
  [PR #4][pr4] · [PR #7][pr7]

### Changed — permissions, Markdown and media

- Editing and review require project read and task update permissions.
  Restoring revisions requires project read and workspace settings
  management. Linking a task also requires access to it. [PR #2][pr2]
- Wiki preserves unchanged Markdown and uses validated `:::wiki` directives
  for rich blocks that ordinary Markdown cannot represent. Unsupported
  content remains editable in source mode. [PR #3][pr3]
- Remote media waits for a click and shows the destination domain before
  loading. Wiki attachments can preview immediately. [PR #6][pr6]

### Fixed — clean builds

- Restored the plugin CLI helpers needed to build from a clean checkout.
  [PR #1][pr1]

### Upgrade — migrations 004 to 006

Apply migrations `004` through `006` for revision materials, collaboration
and review. Only the current revision gets a material snapshot at upgrade.
Restoring an older revision with unknown membership keeps today's files
and links. See [history and restore](docs/user/editor.md#history-and-restore).

[Pilot checks #10][pr10] · [Editor and upgrade guide #13][pr13]

## 0.1.1 - 2026-12-13 (pilot)

### Added — related documents and navigation

- Attach related document links to a page and include them in its ZIP
  export. Download just the attachments as a separate ZIP.
- Resize the pages panel, save its width and collapse or expand the page
  tree. Use headings through H6 and navigate them in the table of contents.
  [First tracked snapshot 786725f][initial]

### Upgrade — migration 003

Apply migration `003_document_links.sql` for related documents.

## 0.1.0 - Local archive only

### Added — project pages and attachments

- Browse and search project pages, move them in the tree, recover pages
  from Trash, inspect revision history and restore earlier content.
- Link tasks, manage attachments and export page data as ZIP files.

The surviving package contains migrations `001` and `002`. The current Git
history starts at 0.1.1, so the exact source commit and date are unknown.

## Related documents

- [Maintenance](docs/operations/maintenance.md#upgrade-an-existing-pilot) covers
  backups, migrations, verification and rollback.
- [Editor guide](docs/user/editor.md) explains the features listed here.
- [Wiki releases](docs/operations/releases.md) describes the version policy
  and publication steps.

[initial]: https://github.com/smkthat/kaneo-wiki/commit/786725f3ba7d42888be3e4e432bd92d33c463c44
[reader]: https://github.com/smkthat/kaneo-wiki/commit/1e83b63316449daa40f4e6a83c10dd4384f3b6fd
[trash]: https://github.com/smkthat/kaneo-wiki/commit/33d45bdbe81683d27294fec4e4d7af136800b188
[pr1]: https://github.com/smkthat/kaneo-wiki/pull/1
[pr2]: https://github.com/smkthat/kaneo-wiki/pull/2
[pr3]: https://github.com/smkthat/kaneo-wiki/pull/3
[pr4]: https://github.com/smkthat/kaneo-wiki/pull/4
[pr5]: https://github.com/smkthat/kaneo-wiki/pull/5
[pr6]: https://github.com/smkthat/kaneo-wiki/pull/6
[pr7]: https://github.com/smkthat/kaneo-wiki/pull/7
[pr8]: https://github.com/smkthat/kaneo-wiki/pull/8
[pr9]: https://github.com/smkthat/kaneo-wiki/pull/9
[pr10]: https://github.com/smkthat/kaneo-wiki/pull/10
[pr11]: https://github.com/smkthat/kaneo-wiki/pull/11
[pr12]: https://github.com/smkthat/kaneo-wiki/pull/12
[pr13]: https://github.com/smkthat/kaneo-wiki/pull/13
[pr14]: https://github.com/smkthat/kaneo-wiki/pull/14
[pr15]: https://github.com/smkthat/kaneo-wiki/pull/15
[pr16]: https://github.com/smkthat/kaneo-wiki/pull/16
[pr17]: https://github.com/smkthat/kaneo-wiki/pull/17
[pr18]: https://github.com/smkthat/kaneo-wiki/pull/18
[pr20]: https://github.com/smkthat/kaneo-wiki/pull/20
[pr21]: https://github.com/smkthat/kaneo-wiki/pull/21
[pr22]: https://github.com/smkthat/kaneo-wiki/pull/22
[pr23]: https://github.com/smkthat/kaneo-wiki/pull/23
[pr25]: https://github.com/smkthat/kaneo-wiki/pull/25
[pr27]: https://github.com/smkthat/kaneo-wiki/pull/27
[pr28]: https://github.com/smkthat/kaneo-wiki/pull/28
[pr29]: https://github.com/smkthat/kaneo-wiki/pull/29
[pr30]: https://github.com/smkthat/kaneo-wiki/pull/30
[pr31]: https://github.com/smkthat/kaneo-wiki/pull/31
[pr32]: https://github.com/smkthat/kaneo-wiki/pull/32
[pr33]: https://github.com/smkthat/kaneo-wiki/pull/33
[v040-1]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/maintenance.md#reconcile-labels-before-startup
[v040-2]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/decisions/installation.md
[v040-3]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/task-labels.md
[v040-4]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/releases.md#branches-and-protection
[v040-5]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/releases.md#prepare-npm-publication
[v040-6]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/installer.md
[v040-7]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/setup.md#repository-map
[v040-8]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/commands.md#translate-wiki
[v040-9]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/commands.md#source-layout-and-checks
[v040-10]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/user/editor.md#navigation-and-links
[v040-11]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/user/editor.md#page-labels
[v040-12]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/compatibility.md#upgrade-to-the-build-with-project-labels
[v040-13]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/user/editor.md#link-a-task
[v040-14]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/maintenance.md#task-links-after-a-database-outage
[v040-15]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/compatibility.md#check-compatibility-first
[v040-16]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/reference/environment.md
[v040-17]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/installation.md
[v040-18]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/SECURITY.md#report-privately
[v040-19]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/CODE_OF_CONDUCT.md#raise-a-concern
[v040-20]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/commands.md#environments
[v040-21]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/pilot-controls.md#pilot-credentials
[v040-22]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/README.md
[v040-23]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/README.ru.md
[v040-24]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/compatibility.md
[v040-25]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/README.md#wiki-in-action
[v040-26]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/README.ru.md#вики-в-действии
[v040-27]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/README.md
[v040-28]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/pilot-controls.md#finish-an-interrupted-storage-setup
[v040-29]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/migration.md#inventory-and-target-verification
[v040-30]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/commands.md
[v040-31]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/pilot-controls.md
[v040-32]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/licensing.md
[v040-33]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/transfer.md
[v040-34]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/development/host-check.md
[v040-35]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/user/editor.md#write-and-arrange-blocks
[v040-36]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/releases.md
[v040-37]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/maintenance.md#upgrade-an-existing-pilot
[v040-38]: https://github.com/smkthat/kaneo-wiki/blob/wiki-v0.4.0/docs/operations/maintenance.md#rollback
