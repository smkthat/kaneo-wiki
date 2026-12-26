/** Exercise the real workflow entry and journal against an in-memory GitHub API. */
import { run } from "./workflow.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";

const env = {
  GITHUB_REPOSITORY: "smkthat/kaneo-wiki",
  GITHUB_REF: "refs/heads/develop",
  GITHUB_EVENT_NAME: "schedule",
  GITHUB_SHA: "2".repeat(40),
  GITHUB_RUN_ID: "100",
  GITHUB_TOKEN: "synthetic",
  WIKI_LEDGER: "true",
};
const tag = "v2.53.0";
const upstream = "784f16fa3cf7535efecbfe4ed31d44e2f1a327f3";

/** Simulate Git Data REST's ref and tree side effects. No outbound traffic. */
function server() {
  const api = {
    ref: null,
    writes: 0,
    listing: 0,
    fail: false,
    async fetch(url, options) {
      const { pathname, search } = new URL(url);
      const own = "/repos/smkthat/kaneo-wiki/";
      const path = pathname.slice(own.length) + search;
      const body = options.body && JSON.parse(options.body);
      if (options.method !== "GET") api.writes++;
      if (pathname.startsWith("/repos/usekaneo/kaneo/")) {
        if (pathname.endsWith("/releases")) {
          api.listing++;
          if (api.fail) return Response.json({}, { status: 429 });
          return Response.json([
            { id: 1, tag_name: tag, published_at: "2026-12-13T21:24:26Z", draft: false, prerelease: false },
          ]);
        }
        if (pathname.endsWith("/git/ref/tags/" + tag))
          return Response.json({ ref: "refs/tags/" + tag, object: { type: "commit", sha: upstream } });
        if (pathname.endsWith("/git/trees/" + upstream))
          return Response.json({ truncated: false, tree: [{ type: "blob", path: "package.json" }] });
      }
      if (!pathname.startsWith(own)) throw new Error("Wrong repository");
      if (path === "git/ref/heads/develop") return Response.json({ object: { sha: env.GITHUB_SHA } });
      if (path === "git/ref/heads/wiki-compatibility")
        return api.ref ? Response.json({ object: { sha: api.ref } }) : Response.json({}, { status: 404 });
      if (path === "contents/results.json?ref=" + api.ref)
        return Response.json({ encoding: "base64", content: Buffer.from(api.content).toString("base64") });
      if (path === "git/trees" && body.tree[0].path === "results.json") {
        api.tree = body.tree[0].content;
        return Response.json({ sha: "3".repeat(40) });
      }
      if (path === "git/commits") {
        api.parent = body.parents[0];
        return Response.json({ sha: "4".repeat(40) });
      }
      if (
        (path === "git/refs" && body.ref === "refs/heads/wiki-compatibility" && !api.ref) ||
        (path === "git/refs/heads/wiki-compatibility" && body.force === false && api.parent === api.ref && !api.race)
      ) {
        api.content = api.tree;
        api.ref = body.sha;
        return Response.json({ object: { sha: api.ref } });
      }
      return Response.json({}, { status: 422 });
    },
  };
  return api;
}

test("trusted scan journals JSON once, leaves the baseline intact on throttling and refuses a concurrent update", async () => {
  const api = server();
  const preview = await run({ ...env, WIKI_LEDGER: "" }, api.fetch);
  assert.match(preview, /persistence disabled/i);
  assert.equal(api.writes, 0);
  const report = await run(env, api.fetch);
  assert.ok(report.includes(upstream));
  assert.equal(Object.values(JSON.parse(api.content).pairs)[0].status, "incompatible");
  const saved = api.content;
  const writes = api.writes;
  await run(env, api.fetch);
  assert.equal(api.writes, writes);
  api.fail = true;
  await assert.rejects(run(env, api.fetch), /429/);
  assert.equal(api.content, saved);
  assert.equal(api.writes, writes);
  api.fail = false;
  api.race = true;
  const dispatch = {
    ...env,
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_ACTOR: "smkthat",
    WIKI_FORCE: "true",
    WIKI_TAG: tag,
  };
  await assert.rejects(run(dispatch, api.fetch), /422/);
  assert.equal(api.content, saved);
  api.race = false;
  await run(dispatch, api.fetch);
  assert.equal(Object.values(JSON.parse(api.content).pairs)[0].attempt, 2);
});

test("workflow skips untrusted refs, forks, nonowners and stale code before writing", async () => {
  const api = server();
  for (const overrides of [
    { GITHUB_REF: "refs/heads/main" },
    { GITHUB_REPOSITORY: "fork/kaneo-wiki" },
    { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_ACTOR: "other" },
    { GITHUB_SHA: "a".repeat(40) },
    { WIKI_WORKER: "{}" },
  ])
    await assert.rejects(run({ ...env, ...overrides }, api.fetch));
  assert.equal(api.writes, 0);
});

test("only short scheduled or manual trusted jobs can inspect releases", () => {
  const workflow = load(readFileSync(".github/workflows/compatibility.yml", "utf8"));
  assert.deepEqual(Object.keys(workflow.on).sort(), ["schedule", "workflow_dispatch"]);
  assert.deepEqual(workflow.on.schedule, [{ cron: "17 3 * * *" }]);
  assert.equal(workflow.concurrency["cancel-in-progress"], false);
  assert.deepEqual(workflow.permissions, { contents: "read" });
  for (const job of Object.values(workflow.jobs)) {
    assert.equal(job["runs-on"], "ubuntu-24.04");
    assert.ok(job["timeout-minutes"] <= 10);
    assert.match(job.if, /refs\/heads\/develop/);
    assert.match(job.if, /smkthat\/kaneo-wiki/);
    if (job.permissions?.contents === "write") assert.match(job.if, /vars.WIKI_COMPATIBILITY_LEDGER == 'true'/);
    assert.deepEqual(
      job.steps.filter((s) => s.run).map((s) => s.run),
      ["node ops/checks/compatibility/workflow.mjs"],
    );
    for (const step of job.steps.filter((s) => s.uses))
      assert.match(step.uses, /^actions\/(checkout|setup-node)@[0-9a-f]{40}$/);
  }
});
