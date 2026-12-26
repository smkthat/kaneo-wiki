---
title: "Wiki engineering guide"
description: "Review responsibilities, dependency boundaries, contracts and test evidence for Wiki changes."
status: ACTIVE
version: "1.0.2"
date: "2026-12-26"
reason: "Apply strict indexed access to Wiki code and tests."
tags: [development, wiki, plugins]
---

# Wiki engineering guide

Use this guide to design and review Wiki changes. See the [development commands](commands.md#source-layout-and-checks)
for executable checks, file limits and staged validation.

## Responsibilities

Give each function or component one responsibility. Group files by role, then feature, using Kaneo naming.
Keep helpers near their callers until another caller needs them. Use named exports and narrow public entry points.
Avoid blanket barrels that expose internal modules.

Use SDK controls and host tokens. Keep UI state in components and hooks, cache updates in mutation hooks,
transport in fetchers, request validation and authorization on the server, business rules in domain modules,
and persistence in storage adapters. Share a business rule's definition and enforce it independently where
input crosses a trust boundary. Keep permission checks on the server.

For example, the [comment thread UI](../../plugins/wiki/src/web/components/review/threads.tsx) submits through
[its mutation hook](../../plugins/wiki/src/web/hooks/mutations/review/use-comment-mutations.ts).
The hook handles pending state, cache invalidation and access errors. The
[fetcher](../../plugins/wiki/src/web/fetchers/review/create-comment.ts) posts the comment. The
[controller](../../plugins/wiki/src/server/review/controllers/create-comment.ts) validates the request with
[the shared comment schema](../../plugins/wiki/src/shared/review/contracts.ts) and passes the write through the
server's review context.

Justify each new abstraction or dependency with a current need. Verify host compatibility and
[licensing](licensing.md) for new dependencies. Avoid N+1 queries, unbounded fan-out and unbounded buffers.

## Dependency boundaries

Web and server code may use their own layer and shared code. Shared code, including domain code,
stays independent of web and server adapters and React or React DOM. Use the SDK's web and UI subpaths
in web sources and its server subpaths in server sources. Keep Node built-ins, `pg` and
`@aws-sdk/client-s3` in the server layer. Keep fetchers independent of components and hooks.
Shared Markdown processing may use the approved editor package `@local/kaneo-editor`.

Use named SDK imports and the [typed Wiki translator](commands.md#translate-wiki). Outside its wrapper,
web code must avoid the raw `useT` hook and runtime namespace imports, star re-exports, dynamic imports
and external import aliases from `@kaneo/plugin-sdk/web`. Type-only references still follow layer boundaries.

The [structure check](../../ops/checks/project/check-structure.mjs) inspects direct literal module references
in production TypeScript. It covers imports, re-exports, type references, lazy imports and TypeScript
`import = require(...)` references. Parenthesized literals and template literals without substitutions
are included. Relative paths are normalized. Tests are subject to file limits only under this check.
Review computed specifiers, path aliases, ordinary `require(...)` calls and transitive dependencies by hand.

## Contracts and documentation

Use English TSDoc or JSDoc on new or changed handwritten modules, classes, methods, named functions,
components, hooks and extracted callbacks. State the purpose briefly. Document inputs, errors, side effects,
ownership, access, atomicity and retry guarantees where they matter to callers. Skip trivial inline callbacks,
generated and upstream code. Apply this to the changed declarations and modules without bulk backfill.

Treat external input as `unknown` and validate it at the boundary before using it as a domain value.
Narrow caught errors before reading their fields. Wiki enables `noUncheckedIndexedAccess` for source
and tests. Check a lookup before using it. Preserve valid zero offsets and distinguish missing required
rows from empty results. Use tuples for fixed pairs and assert required fixtures in tests. Favor narrow,
justified casts and typed failures that callers can handle. Redact private data from errors and logs.
Mark type-only imports explicitly and check them during review. Require a separately approved cleanup and
a clean lint rerun before making the type-import rule blocking. For a closed union, handle every member.
The [lint command](commands.md#source-layout-and-checks) enforces exhaustive switches over those known variants.

## Behavior tests

Write and run tests for the current behavior before refactoring. Run them again after the change.
Keep pure tests next to their modules and group
[integration scenarios](../../plugins/wiki/tests/integration) by feature. Use independent synthetic fixtures and
unconditional assertions. Assert the error type and check the message when callers rely on it.
Exercise failure, retry and rollback where applicable. Drive UI tests through accessible actions and meaningful
labels. Avoid assertions on decorative copy, DOM snapshots and minimum coverage percentages.

## Review evidence

For a changed function flagged by the [complexity report](commands.md#review-complexity), explain why the branches
belong together or extract a responsibility that can be tested independently. Review both functions afterward
and preserve the existing scenarios and assertions. Reject filler, disabled checks and empty abstractions.

A narrow change to [`LiveSession`](../../plugins/wiki/src/web/lib/live/session.ts) illustrates the file limit.
From a 294-line starting point, four new comment lines for `sync` and three for `flush` would bring the file to
301 lines if the edit adds no other lines. Count physical lines in the formatted file, including comments and
blank lines.
If the change exceeds the 300-line cap, revisit its scope or extract and test a coherent responsibility.
Preserve the [adjacent behavior tests](../../plugins/wiki/src/web/lib/live/live-session.test.ts).

List affected contracts and focused checks with their results. Record omissions and why they were skipped or
unavailable, including database, storage or two-client checks when relevant. Obtain independent review for
significant changes even when automation passes.

## Related documents

- [Contribution guide](../../CONTRIBUTING.md) for proposing and submitting a change.
- [Development commands](commands.md) for file limits, formatting and verification.
- [Host integration](../decisions/host-integration.md) for compatibility and synchronization boundaries.
