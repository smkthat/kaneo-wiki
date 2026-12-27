---
title: "How Wiki integrates with Kaneo"
description: "Host and SDK choices, UI fallbacks, persistence and collaboration limits."
status: ACTIVE
version: "1.4.5"
date: "2026-12-27"
reason: "Document conservative unknown-origin discussion mapping and server-authored C provenance."
tags: [technical, wiki, plugins]
---

# How Wiki integrates with Kaneo

Wiki runs as one package inside Kaneo through Plugin API v1. Review each
build before installation because it inherits the host process's privileges.
The [server](../../plugins/wiki/src/server.ts) registers routes, events and
cleanup. The [web entry point](../../plugins/wiki/src/web.tsx) adds navigation,
task links and settings.

## Host and UI dependencies

The [supported host](../development/setup.md#compatibility) supplies
[React, React DOM and TanStack Query][shared].
Wiki bundles Tiptap 3.32.0 and the [Kaneo editor](../../vendor/kaneo-editor/UPSTREAM.md).
The compact reader uses the existing CommonMark parser for nested native link labels;
its bundled dependencies are covered by the generated third-party notices.
The local `parseWidth` checks the required digit capture before parsing it under
`noUncheckedIndexedAccess`. The [width regression](../../plugins/wiki/tests/index-access.test.ts)
covers pixel values, zero and other units. Remove the guard when the upstream
parser passes the same tests and strict type check unchanged.

The build uses the [vendored SDK](../../vendor/kaneo-sdk/UPSTREAM.md) because npm
lacked this revision. When updating the SDK, run the
[package manifest tests](../../vendor/kaneo-sdk/packages/plugin-sdk/src/package/parse-plugin-package.test.ts).
Drop the local ID normalization change once upstream trims the collapsed separators
in a single pass and produces the same IDs.

Buttons, inputs and loading indicators come from `@kaneo/plugin-sdk/ui`.
Menus, selection lists, editor tabs and dialogs use Kaneo's Base UI version
and theme tokens. Field sorting uses the board's dnd-kit packages.

### Compose installer

The [startup wrapper](../../ops/install/start.sh) selects the original or extended
configuration before the pinned host loads plugins. This avoids rewriting the
operator's project and works without a matching registry version of
`@kaneo/config`. The loader checks plugin identities and versions on both paths.
It tests the original file without installer settings and sets
`KANEO_CONFIG` to the wrapper when checking the candidate. A configuration
that resolves sibling files from this variable must fail the candidate
check if those files cannot be loaded from the wrapper directory.
Use `make test-ops` and [rehearse startup](../operations/installer.md#verify-activation)
with a second plugin and an unavailable Wiki database. Remove the wrapper when
the supported host can stage the same checks, isolate a failed initialization
and report its cause while serving the other plugins.

The local preview, development host and pilot template each declare only Wiki.
Their [preflight](../../ops/install/policy.mjs) checks the package engine and
the host CLI's installed version before Kaneo starts. It allows built-in plugins
such as Gantt and requires a successful result for every entry. The installer
checks the operator's complete inventory separately. Keep the preflight until
Kaneo validates the pair before running core migrations. Run
[the refusal tests](../../ops/host/preflight.test.mjs) when changing it.

### Task cards

The [task adapter](../../plugins/wiki/src/web/components/editor/entities/records.ts)
prefers valid SDK `startDay` and `dueDay` values. Raw board and task responses
can supply timestamps with `dueDateTimeZone` instead. For a dated range, Wiki
resolves both endpoints in that zone with the offset at each instant. Plain
calendar days stay fixed. Legacy timestamps and unknown zones use the viewer's
local day. Only the display changes.

Remove the conversion when both API paths consistently return calendar days.
Run the [projection tests](../../plugins/wiki/src/web/components/editor/entities/wiki-entity-card-data.test.ts),
[card tests](../../plugins/wiki/tests/wiki-entities-view.test.tsx) and
[linked row tests](../../plugins/wiki/tests/page-relations.test.tsx) in multiple time zones.
Include a Bangkok midnight and a Los Angeles daylight saving transition.

The SDK has no board card export. Wiki adapts the host styling. If the SDK
adds a card, compare permission filtering, keyboard interaction and project
layouts before switching.

The [adapter](../../plugins/wiki/src/web/lib/cards/personal.ts) reads only the
priority icon style from `user-preferences` and defaults to marks. Replace
this read when the SDK exposes the setting. Run the
[preference tests](../../plugins/wiki/tests/card-preferences.test.ts) for
classic icons and malformed storage, then check both styles on task cards.

### Checklist compatibility

The [pinned SDK](../development/setup.md#compatibility) does not export a checkbox.
Wiki bundles [Kaneo's Base UI checkbox](../../plugins/wiki/src/web/components/editor/kaneo-checkbox.tsx)
with the original classes. The [task item view](../../plugins/wiki/src/web/components/editor/task-item.tsx)
uses Wiki translations. The host strikes all paragraphs under a completed item, so
[Wiki's styles](../../plugins/wiki/src/web/components/editor/wiki-editor.css) clear that decoration
on the label of an open subitem.

Switch to the host component when the SDK exports it. Remove the style override
when the host handles nested states independently. Run the
[editor tests](../../plugins/wiki/tests/wiki-editor-view.test.tsx) and repeat the
[checklist checks](../development/host-check.md#pilot-checks) in English and Russian.

### ListView and stylesheet isolation

The vendored SDK has no ListView row export. Wiki renders related pages and
related tasks with [one row component](../../plugins/wiki/src/web/components/materials/related-list-row.tsx).
Tasks supply an identifier, priority and due date when available. Pages supply
their last update. A mentioned task has separate finder and pin controls.
Editor card preferences apply to mentions in the article.
Consider an SDK replacement when it supports both row types, independent actions
and narrow layouts that preserve the title.

Kaneo loads enabled plugins’ stylesheets in the host document, including on the
board. Wiki scopes its layout rules to plugin elements. Its math stylesheet
uses Wiki editor containers and private font family names. The
[browser comparison](../../ops/checks/browser/check-browser-board-css.mjs) switches the packaged
Wiki stylesheet on and off on the same board. It compares native row geometry,
typography and pixels after direct navigation and after returning from Wiki.

## Data ownership

Kaneo supplies identity, workspace membership, permissions and live task data.
Wiki stores pages, collaboration state, comments, suggestions and revision
materials in a separate PostgreSQL database with its own migrations.
[Back up databases and files together](../operations/maintenance.md#upgrade-an-existing-pilot).
A revision can still refer to files that no longer appear on the current page.

### Label metadata and editor generations

Migration 009 adds the project label directory, ordered page assignments,
revision identity evidence and a body-only generation marker. The authoritative
page source includes its leading YAML. The editor and ZIP link rewriter consume
the author body. Unknown metadata stays in the source prefix. The boundary uses
UTF-16 offsets. PostgreSQL body offsets count Unicode code points.
When the closing delimiter ends the file, the first body edit adds the header’s
line ending. The finder and review selections use positions in the body tree.
A bulk label rename or removal refreshes task coverage from the saved source
before recording the new revision.

Header parsing accepts at most 65,536 UTF-16 units and depth 32. Alias nodes,
duplicate keys and ambiguous headers require source repair. Automated label
edits support simple block mappings. Comments inside the owned pair can require
a source edit. Clearing a nonempty label list removes its YAML pair. An existing
empty pair survives body edits and exact revision restores. Repairing the
index leaves historical identity evidence unchanged. For pre-009 revisions,
choosing to recreate labels reuses current names and creates missing ones.
A recorded deleted ID whose name now belongs to another label requires omission.

Reverse task lists sort by the first 300 title characters and then the page ID.
Results include the full stored title, including longer titles from old releases.
Use the returned cursor to request the next page.

Before changing packages, quiesce writers and export unsent drafts from old
tabs. Older clients serialize the entire visual document and can normalize
handwritten Markdown. Opening a page retires its legacy generation before
serving the current body. A stale writer must reopen after saving its draft.
Retire this cutover once every supported installation has migrated its sessions.

The emoji extension skips its text conversion on Yjs transactions. Opening an
old document or receiving a peer update must preserve the authored Unicode text
and revision. Local typing still converts recognized emoji. The editor and
packed-browser tests cover both paths. Remove the guard when the bundled
extension preserves remote text on its own.

### ZIP exports

`POST /api/plugins/wiki/projects/{projectId}/exports` requires project read access
and [object storage](../operations/maintenance.md#storage). The
[export route](../../plugins/wiki/src/server/storage/routes.ts) allows one export
at a time per process. Concurrent requests return HTTP 429.

- `mode: "page"` (default) includes Markdown, a manifest and referenced files.
  Supply `pageId` for one page. Omitting it exports all active pages in the project.
- `mode: "attachments"` requires `pageId` and includes only that page's attachments,
  even those without a link in its text. An empty list returns HTTP 400.

The [archive builder](../../plugins/wiki/src/server/storage/archive.ts) accepts
up to 1,200 pages, 256 files and 32 MiB of input. Check `skipped` in the
response for unavailable files and files over 5 MiB.

## Operating limits

Under `/api/plugins/wiki/projects/{projectId}/pages/{pageId}`, editors open
a session at `/sync/open` and exchange Yjs updates and state vectors at `/sync`.
Both routes use authenticated HTTP POST. PostgreSQL stores the collaborative
state, readable Markdown and revision together. No socket server is required.

| Activity                                                                             | Interval, excluding network delays and browser throttling                                                                         |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| [Editor](../../plugins/wiki/src/web/lib/live/session.ts)                             | Sync within 400 ms of a local change when idle. Send pending edits 350 ms after a successful exchange. Retry delays grow to 15 s. |
| Idle editor                                                                          | 550 ms with peers, 1.2 s alone, 5 s in a hidden tab.                                                                              |
| Active reader                                                                        | 1.5 s.                                                                                                                            |
| [Closed review panel](../../plugins/wiki/src/web/hooks/queries/review/use-review.ts) | Fetch counts and anchor positions every 25 s.                                                                                     |
| Open review panel                                                                    | Load discussions and suggestions. Check for changes every 8 s and refresh affected lists.                                         |

Page revisions also refresh mapped discussions and linked materials.
[Presence](../../plugins/wiki/src/server/collaboration/presence.ts) tracks up to
64 clients per session and 512 sessions per process. It expires after 20 seconds
without updates and clears on restart.

| Data                                                                       | Limit                                                             |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Trimmed title                                                              | 1–300 characters.                                                 |
| Markdown including directives                                              | 200,000 characters.                                               |
| `/sync/open` and `/sync` bodies                                            | 1,024 and 1,600,000 bytes respectively.                           |
| [Base64 input](../../plugins/wiki/src/server/collaboration/protocol.ts)    | 1,500,000 characters per update and 64,000 per state vector.      |
| [Stored Yjs data](../../plugins/wiki/src/server/collaboration/document.ts) | 4,000,000 bytes for the document and 48,000 for its state vector. |

## Markdown codec admission

All supported source uses one C reader/writer. Runtime and generated OpenAPI request
schemas have no Markdown capability or activation fields. Source-only documents can
still be stored and downloaded for repair; live sessions and proposals require a
valid current model. Permissions, workspace ownership, revision preconditions and
live generations remain independent server checks before changes.

Thirteen entity combinations are supported: Mention for users, and inline/link/card
for every kind. The writer validates model equality, preserves unchanged source bytes
and uses explicit `:::wiki rich <JSON>` when native Markdown would lose information.
The optional current syntax header is metadata, not a document node or a legacy
reader selector. Clipboard validates raw fields before normalization and rejects
non-user Mention. Existing `body-v1` review anchors keep their positions.

The pinned Markdown manager applies `strong`, `em`, `del` and `highlight` only to text.
Wiki rejects C Inline/Mention tokens nested under those wrappers before parsing,
so they stay source-only instead of silently losing marks on a later edit.
Marked atoms in explicit rich fallback remain lossless, as do authored text-link
marks and protected literals. The regression lives in `compact-codec.test.ts`.
Remove this guard only after an SDK upgrade preserves atom marks and the same
native-source, rich-model and literal-boundary cases pass without it.

The migration-only legacy decoder validates the original model, normalizes only
non-user Mention, writes through C and verifies model equality. SQL012 stores scoped
hash/version/source projections and immutable before/after head provenance, including
previous Yjs state. Runtime history/review/restore query canonical views; raw revisions
and suggestions remain immutable. Exact originals are separate authorized API fields.
The decoder is absent from browser assets and request parsing. Stale manual bases
before cutover and old Yjs generations are rejected; dirty draft recovery remains.

SQL013 retains incompatible collaboration generations separately. Before reuse, an
unverified state is compared with the current C model. A matching state gains a
revision certificate; ordinary polling then needs no Y.Doc allocation. A mismatch
is retained before retirement and old clients receive the generation conflict.
Unsupported current source follows the existing Markdown route. A C head whose
state is retired keeps its source, revision and author. Updates independently verify
the stored model before applying incoming data. Future parser/schema changes must
invalidate existing revision certificates in their maintenance migration.
SQL015 performs this reset for the stricter standalone-card validation; matching
state/vector bytes and generations survive revalidation, and unsupported states
follow the existing retention/Markdown path.
Revalidation sends a delta when the page revision differs even if state vectors
match, because delete-only updates do not advance those vectors. The two-client
regression is in `coderabbit-review.test.ts`.

SQL014 retains a repaired thread's original anchor in `original_anchor`. Explicit
maintenance validates it against the pre-C model and maps only a verified unchanged
span into canonical coordinates. The original source, quote, author and timestamps
stay retained; ambiguous ranges are not guessed. Runtime review continues using C
without an old parser. C validity alone cannot establish the origin of an unmarked
range. Maintenance compares both models and archives divergent or unprovable targets
as ambiguous without changing their working coordinates. New discussions receive a
server-authored C record in the same JSONB column. The response exposes only an
optional `anchorStatus: "ambiguous"` and a null `mappedAnchor`, never the archive;
summaries omit these highlights while retaining their pending count. Poll signals
include provenance changes, so an open review refreshes after maintenance even if
the page revision stays unchanged. Remove this maintenance fallback only after all retained
installations have normalized their anchored history and recovery checks still pass.

Task parser version6 rebuilds derived rows under the existing locks after conversion,
including earlier matches from sources with malformed standalone card anchors.
Unsupported source hides automatic matches while retaining manual pins. Maintenance
and import share the same converter; import replay requires exact journal snapshots.
See [maintenance and recovery](../operations/maintenance.md#compact-source-recovery).
See [preview compatibility](../operations/compatibility.md#markdown-client-compatibility).

## Related documents

[Documentation index](../README.md) · [Host checks](../development/host-check.md) ·
[Bundled licenses](../development/licensing.md) ·
[Draft recovery](../user/editor.md#live-editing-and-recovery) ·
[Access](../operations/maintenance.md#access)

[shared]: ../../vendor/kaneo-sdk/packages/plugin-sdk/src/shared-modules.ts
