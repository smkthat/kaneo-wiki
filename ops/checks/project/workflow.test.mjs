import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";

const workflow = load(readFileSync(new URL("../../../.github/workflows/wiki.yml", import.meta.url), "utf8"));

test("only PRs targeting develop can run checks, including retargeted PRs", () => {
  assert.deepEqual(Object.keys(workflow.on), ["pull_request"]);
  assert.deepEqual(workflow.on.pull_request.branches, ["develop"]);
  assert.deepEqual(workflow.on.pull_request.types, ["opened", "synchronize", "reopened", "edited", "closed"]);
  assert.match(workflow.jobs.check.if, /github\.event\.changes\.base\.ref\.from/);
  assert.match(workflow.jobs.publish.if, /github\.event\.pull_request\.merged_by\.login == github\.repository_owner/);
  assert.match(workflow.jobs.publish.if, /github\.base_ref == 'develop'/);
  assert.match(workflow.jobs.publish.if, /startsWith\(github\.head_ref, 'release\/wiki-'\)/);
});

test("operations checks include nested suites and preserve pilot entry points", () => {
  const read = (file) => readFileSync(file, "utf8");
  const make = read("Makefile");
  assert.match(make, /^test-ops:/m);
  assert.ok(make.includes('node --test "ops/{checks,dev,host,install,pilot,preview,release}/**/*.test.mjs"'));
  assert.ok(workflow.jobs.check.steps.some((step) => step.run?.includes("make test-ops")));
  const pilot = read("ops/compose.yml");
  for (const mount of ["./runtime:", "./init-db.sql:", "./minio-policy.json:"]) assert.ok(pilot.includes(mount));
  assert.ok(read("ops/dev/compose.dev.yml").includes("../../output/dev/runtime:/kaneo:ro"));
  assert.ok(read("ops/preview/compose.preview.yml").includes("../../.wiki-local/storage.env"));
});
