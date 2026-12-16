import assert from "node:assert/strict";

export function migrationName(name) {
  assert.match(name, /^\d+[\w-]*\.sql$/, `Expected a numbered SQL migration: ${name}`);
  return name;
}
