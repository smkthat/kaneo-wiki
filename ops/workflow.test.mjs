import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";

const workflow = load(readFileSync(new URL("../.github/workflows/wiki.yml", import.meta.url), "utf8"));

test("only PRs targeting develop can run checks, including retargeted PRs", () => {
  assert.deepEqual(Object.keys(workflow.on), ["pull_request"]);
  assert.deepEqual(workflow.on.pull_request.branches, ["develop"]);
  assert.deepEqual(workflow.on.pull_request.types, ["opened", "synchronize", "reopened", "edited", "closed"]);
  assert.match(workflow.jobs.check.if, /github\.event\.changes\.base\.ref\.from/);
  assert.match(workflow.jobs.publish.if, /github\.event\.pull_request\.merged_by\.login == github\.repository_owner/);
  assert.match(workflow.jobs.publish.if, /github\.base_ref == 'develop'/);
  assert.match(workflow.jobs.publish.if, /startsWith\(github\.head_ref, 'release\/wiki-'\)/);
});
