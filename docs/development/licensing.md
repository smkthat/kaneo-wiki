---
title: "Wiki licenses and attribution"
description: "Check source provenance and reproduce the notices for a packed Wiki plugin."
status: ACTIVE
version: "1.1.1"
date: "2026-12-16"
reason: "Distinguish archive verification from manual review of embedded sources and notices."
tags: [technical, wiki, plugins]
---

# Wiki licenses and attribution

The [root MIT license](../../LICENSE) covers original work by smkthat.
Upstream material retains its own terms. The [package license](../../plugins/wiki/LICENSE)
includes Andrej Acevski's 2024 notice. Distribute it together with
[THIRD_PARTY_NOTICES.txt](../../plugins/wiki/THIRD_PARTY_NOTICES.txt).

## Source provenance

The [editor](../../vendor/kaneo-editor/UPSTREAM.md) and
[SDK](../../vendor/kaneo-sdk/UPSTREAM.md) come from the same
[Kaneo revision][kaneo]. The [checkbox](../../plugins/wiki/src/web/editor/kaneo-checkbox.tsx)
also comes from this revision. Preserve both provenance records, the
[editor license](../../vendor/kaneo-editor/LICENSE), the
[SDK license](../../vendor/kaneo-sdk/LICENSE) and the separate notices for
[plugin-sdk](../../vendor/kaneo-sdk/packages/plugin-sdk/LICENSE) and
[config](../../vendor/kaneo-sdk/packages/config/LICENSE). The SDK record
describes the local change to its build tool.

## Verify the package

After [installing dependencies](setup.md#build), run this at the repository root.

```bash
make pack
```

The [build hook](../../plugins/wiki/scripts/license-inputs.mjs) records module IDs
and output digests for the server, web and migrator in `plugins/wiki/.cache/`.
The [checker](../../plugins/wiki/scripts/licenses.mjs) verifies those digests,
regenerates notices in memory and compares them with the committed file.
It checks the archive file list, the manifest license and every other file
byte for byte, including migrations. Expect the archive path and SHA-256.

The inventory includes modules emitted from development dependencies,
the Rolldown runtime and Vite's optional peer stub. It excludes the external
React, React DOM and TanStack Query imports provided by the host. Identical
license texts share a section with separate versions and build targets.

### Package notices

- AWS SDK and Smithy use [Apache 2.0][apache]. The server and its chunks
  identify the bundling changes, as does the browser entry. Keep the [Smithy][smithy] and
  [Lambda][lambda] NOTICE texts. The npm packages for the HTTP and login
  credential providers and nested clients omit LICENSE. The checker uses
  the [AWS SDK root license][aws] shipped verbatim in `@aws-sdk/core`.
- The `pg-types` and `pgpass` packages include MIT terms in their READMEs.
  Check source headers as well as root licenses for `pg-connection-string`,
  `split2` and Marked. Retain Lucide's Feather credits, Tiptap's
  ProseMirror notices and the BSD terms for both highlight.js versions.
- The [supplemental files](../../plugins/wiki/scripts/licenses/) include
  [Rolldown's dependencies][rolldown] and the [Koala Interactive MIT text][koala]
  added upstream after `is-emoji-supported@0.0.5` declared MIT. The emoji
  extension's `src/generate.ts` uses Emojibase, [emoji-data][emoji] and
  [Unicode data][unicode]. The package includes generated metadata. Wiki
  [removes image fallbacks](../../plugins/wiki/src/web/editor/rich-extensions.ts).
- KaTeX code uses MIT. Its fonts use [SIL OFL 1.1][ofl]. The 20 faces
  share copyright and reserved-name records across TTF, WOFF and WOFF2.
  Only unmodified WOFF2 bytes are embedded in CSS. The checker compares
  each data URL to the installed fonts and verifies a combined SHA-256
  over sorted filename and content pairs.

## Embedded sources

The checker adds credits for known fragments in bundled modules.

- Linkify's `stringToArray` credits [core-js at 2d69cf5][corejs].
  The `pg` escaping helpers credit [PostgreSQL 9.2.4][postgres].
  Preserve both the file header and the [distribution terms][pglicense].
- The highlight.js WebAssembly grammar credits Prism for two patterns.
  KaTeX credits Apache-licensed React for `hyphenate` and `escape`.
  Neither comment identifies an exact revision. The comparison sources
  are [Prism 1.29.0][prism], React 0.11.0's [hyphenation][hyphenate] and
  [escaping][escape] helpers, and their [Apache license][react]. These
  helpers are distinct from the host's runtime React imports.
- Micromark cites the [CommonMark HTML block rules][commonmark] for its
  tag lists. Zod cites Stack Overflow for [date and time][datetime] and
  [Base64][base64] patterns. The notices credit the original publications
  and link to their terms, using the [Stack Overflow revision dates][so].

Module IDs alone cannot identify uncredited code or establish rights to
adaptations. Review new sources and unresolved terms before redistribution.

## Review a change

1. Run `make install` with the updated lockfile, then `make build`.
   A stale notices error leaves the build inputs available. Investigate other
   errors before regenerating.
2. Check new code and data sources against the installed packages and the
   corresponding upstream revisions. Look for embedded third-party works,
   source headers, added or changed NOTICE files and local modifications.
   For changed fonts, inspect SFNT name records 0, 13 and 14 for each
   format and verify the reserved names before changing the digest.
3. Update supplemental texts, sources and the checker as needed. Regenerate
   notices, inspect the diff and verify a fresh package. Commit the reviewed
   notices with the dependency change.

```bash
node plugins/wiki/scripts/licenses.mjs --write
git diff -- plugins/wiki/THIRD_PARTY_NOTICES.txt
make pack
```

## Related documents

[Documentation index](../README.md) ·
[Shared modules](../decisions/host-integration.md#host-and-ui-dependencies) ·
[Release checks](../operations/releases.md)

[kaneo]: https://github.com/usekaneo/kaneo/tree/91e5d74fee1be5693c86c91e1328d32a2369b928
[apache]: https://www.apache.org/licenses/LICENSE-2.0#redistribution
[smithy]: https://github.com/smithy-lang/smithy-typescript/blob/e7ba54c424e56f587b547b0910ee53040d083a1d/NOTICE
[lambda]: https://github.com/awslabs/aws-lambda-invoke-store/blob/4b2c7152b3f48975059585a09a59c8007ab008fa/NOTICE
[aws]: https://github.com/aws/aws-sdk-js-v3/blob/main/LICENSE
[rolldown]: https://github.com/rolldown/rolldown/blob/v1.1.8/THIRD-PARTY-LICENSE
[koala]: https://github.com/koala-interactive/is-emoji-supported/blob/e944835ecf3754187de70fb73f889bd4104378be/LICENSE.md
[emoji]: https://github.com/iamcal/emoji-data/blob/v16.0.0/LICENSE
[unicode]: https://www.unicode.org/license.txt
[ofl]: https://openfontlicense.org/open-font-license-official-text/
[corejs]: https://github.com/zloirock/core-js/blob/2d69cf5f99ab3ea3463c395df81e5a15b68f49d9/packages/core-js/internals/string-multibyte.js
[postgres]: https://github.com/postgres/postgres/blob/REL9_2_4/src/interfaces/libpq/fe-exec.c
[pglicense]: https://github.com/postgres/postgres/blob/REL9_2_4/COPYRIGHT
[prism]: https://github.com/PrismJS/prism/blob/v1.29.0/components/prism-wasm.js
[hyphenate]: https://github.com/facebook/react/blob/v0.11.0/src/vendor/core/hyphenate.js
[escape]: https://github.com/facebook/react/blob/v0.11.0/src/utils/escapeTextForBrowser.js
[react]: https://github.com/facebook/react/blob/v0.11.0/LICENSE
[commonmark]: https://spec.commonmark.org/0.30/#html-blocks
[datetime]: https://stackoverflow.com/a/3143231
[base64]: https://stackoverflow.com/a/7874175
[so]: https://stackoverflow.com/help/licensing
