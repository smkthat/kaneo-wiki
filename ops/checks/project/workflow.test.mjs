import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";

const workflow = load(readFileSync(new URL("../../../.github/workflows/wiki.yml", import.meta.url), "utf8"));
const npm = load(readFileSync(new URL("../../../.github/workflows/npm.yml", import.meta.url), "utf8"));

test("runner paths are evaluated inside steps and workflow syntax is checked in CI", () => {
  for (const job of Object.values(npm.jobs)) {
    assert.ok(!JSON.stringify(job.env ?? {}).includes("runner."));
    const step = job.steps.find((entry) => entry.run === "node ops/release/npm-release.mjs");
    assert.equal(step.env.WIKI_NPM_DIRECTORY, "${{ runner.temp }}/wiki-npm");
  }
  assert.ok(workflow.jobs.check.steps.some((step) => step.run?.includes("actionlint")));
});

test("npm publication is manual, owner-only and defaults to an unprivileged rehearsal", () => {
  assert.deepEqual(Object.keys(npm.on), ["workflow_dispatch"]);
  assert.equal(npm.on.workflow_dispatch.inputs.publish.default, false);
  assert.deepEqual(npm.permissions, { contents: "read" });
  assert.ok(!npm.jobs.prepare.permissions?.["id-token"]);
  assert.equal(npm.jobs.prepare.steps.find((step) => step.id === "prepare").env.WIKI_NPM_PUBLISH, "false");
  for (const job of [npm.jobs.prepare, npm.jobs.publish]) {
    assert.ok(job.if.includes("github.ref == format('refs/tags/{0}', inputs.release)"));
    assert.ok(job.if.includes("github.actor == github.repository_owner"));
    assert.ok(job.if.includes("github.repository == 'smkthat/kaneo-wiki'"));
  }
  assert.ok(npm.jobs.publish.if.includes("inputs.publish"));
  assert.ok(!npm.jobs.publish.if.includes("refs/heads/develop"));
  assert.ok(npm.jobs.prepare.if.includes("refs/heads/master"));
  assert.equal(npm.jobs.publish.environment, "npm");
  assert.deepEqual(npm.jobs.publish.permissions, { contents: "read", "id-token": "write" });
  assert.equal(npm.jobs.publish.steps[0].with.ref, "${{ needs.prepare.outputs.sha }}");
  assert.equal(npm.concurrency["cancel-in-progress"], false);
});

test("PRs targeting develop and master run checks, while only master releases publish", () => {
  assert.deepEqual(Object.keys(workflow.on), ["pull_request"]);
  assert.deepEqual(workflow.on.pull_request.branches, ["develop", "master"]);
  assert.deepEqual(workflow.on.pull_request.types, ["opened", "synchronize", "reopened", "edited", "closed"]);
  assert.match(workflow.jobs.check.if, /github\.event\.changes\.base\.ref\.from/);
  assert.match(workflow.jobs.publish.if, /github\.event\.pull_request\.merged_by\.login == github\.repository_owner/);
  assert.match(workflow.jobs.publish.if, /github\.base_ref == 'master'/);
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

test("the temporary bootstrap token is opt-in and confined to the protected publish step", () => {
  assert.equal(npm.on.workflow_dispatch.inputs.bootstrap.default, false);
  assert.ok(!JSON.stringify(npm.jobs.prepare).includes("NPM_BOOTSTRAP_TOKEN"));
  const steps = npm.jobs.publish.steps;
  const publish = steps.find((step) => step.run === "node ops/release/npm-release.mjs");
  assert.equal(publish.env.WIKI_NPM_BOOTSTRAP, "${{ inputs.bootstrap }}");
  assert.equal(publish.env.NODE_AUTH_TOKEN, "${{ inputs.bootstrap && secrets.NPM_BOOTSTRAP_TOKEN || '' }}");
  assert.equal(
    steps.find((step) => step.uses?.startsWith("actions/setup-node@")).with["registry-url"],
    "${{ inputs.bootstrap && 'https://registry.npmjs.org' || '' }}",
  );
  assert.equal(steps.filter((step) => JSON.stringify(step).includes("secrets.NPM_BOOTSTRAP_TOKEN")).length, 1);
});
