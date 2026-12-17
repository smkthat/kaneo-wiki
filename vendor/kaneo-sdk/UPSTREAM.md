# Kaneo SDK

The MIT-licensed source comes from
`usekaneo/kaneo@91e5d74fee1be5693c86c91e1328d32a2369b928`.
This directory includes `packages/plugin-sdk`, `packages/config`,
`packages/typescript-config`, and the original license. The official SDK
was still unavailable on the public npm registry at that revision.

The local build tool patch checks imports in the generated JavaScript
using a parser. This keeps Hono comment examples and AWS SDK JSON keys
from being interpreted as imports. The patch preserves the list of
allowed external modules.

The local package ID normalizer trims one separator at each end after collapsing
separator runs. It preserves upstream IDs and the 64-character cutoff.
