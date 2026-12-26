# Kaneo editor

`src/` contains the runtime TypeScript from the MIT-licensed
`usekaneo/kaneo` repository, `packages/editor/src/` at commit
[`91e5d74fee1be5693c86c91e1328d32a2369b928`](https://github.com/usekaneo/kaneo/tree/91e5d74fee1be5693c86c91e1328d32a2369b928/packages/editor/src).
The upstream MIT notice is in [LICENSE](./LICENSE).

The only local change is a guard for the required digit capture in
[`parseWidth`](./src/parse-width.ts). See the [integration notes](../../docs/decisions/host-integration.md#host-and-ui-dependencies).
