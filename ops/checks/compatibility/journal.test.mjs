/** Exercise the real workflow entry and journal against an in-memory GitHub API. */
import { pairKey } from "./monitor.mjs";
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
function server(tag = "v2.53.0", sha = upstream) {
  const api = {
    ref: null,
    sha,
    writes: 0,
    trees: 0,
    fail: false,
    additional: [],
    async fetch(url, options) {
      const { pathname, search } = new URL(url);
      const own = "/repos/smkthat/kaneo-wiki/";
      const path = pathname.slice(own.length) + search;
      const body = options.body && JSON.parse(options.body);
      if (options.method !== "GET") api.writes++;
      if (pathname.startsWith("/repos/usekaneo/kaneo/")) {
        if (pathname.endsWith("/releases")) {
          if (api.fail) return Response.json({}, { status: 429 });
          return Response.json([
            ...api.additional,
            { id: 1, tag_name: tag, published_at: "2026-12-13T21:24:26Z", draft: false, prerelease: false },
          ]);
        }
        if (pathname.endsWith("/git/ref/tags/v2.55.0") && api.additional.length) {
          return Response.json({ ref: "refs/tags/v2.55.0", object: { type: "commit", sha: "a".repeat(40) } });
        }
        if (pathname.endsWith("/git/ref/tags/" + tag)) {
          if (api.refFailure) return Response.json({}, { status: 503 });
          return Response.json({ ref: "refs/tags/" + tag, object: { type: "commit", sha: api.sha } });
        }
        if (pathname.endsWith("/git/trees/" + upstream)) {
          api.trees++;
          return Response.json({ truncated: false, tree: [{ type: "blob", path: "package.json" }] });
        }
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

for (const action of ["claim", "verified"]) {
  test("a moved SHA during " + action + " persists the hold even after the original SHA returns", async () => {
    const candidate = "v2.55.0";
    const sha = "a".repeat(40);
    const api = server(candidate, sha);
    const key = pairKey(sha);
    api.ref = "1".repeat(40);
    api.content = JSON.stringify({
      schema: 1,
      seed: [],
      refs: { [candidate]: sha },
      holds: {},
      errors: [],
      pairs: { [key]: { status: "waiting", tag: candidate, sha, id: 1, attempt: 1 } },
    });
    const worker = { tag: candidate, sha, wiki: env.GITHUB_SHA, attempt: 1, nonce: "b".repeat(32) };
    const dispatch = (payload) =>
      run(
        {
          ...env,
          GITHUB_EVENT_NAME: "workflow_dispatch",
          GITHUB_ACTOR: "smkthat",
          WIKI_WORKER: JSON.stringify({ ...worker, ...payload }),
        },
        api.fetch,
      );
    if (action === "verified") await dispatch({ action: "claim" });
    api.sha = "c".repeat(40);
    const payload = { action, arch: "linux/arm64", image: "sha256:" + "d".repeat(64) };
    await assert.rejects(dispatch(payload));
    const held = JSON.parse(api.content);
    assert.equal(held.pairs[key].status, "hold");
    assert.ok(held.holds[candidate]);
    api.sha = sha;
    await assert.rejects(dispatch(payload));
    await assert.rejects(dispatch({ action: "claim" }));
    assert.deepEqual(JSON.parse(api.content), held);
  });
}

test("a forced retry survives repeated tag lookup failures and is consumed by exactly one new attempt", async () => {
  const api = server();
  await run(env, api.fetch);
  api.refFailure = true;
  await run(
    { ...env, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_ACTOR: "smkthat", WIKI_FORCE: "true", WIKI_TAG: tag },
    api.fetch,
  );
  await run(env, api.fetch);
  assert.equal(api.trees, 1);
  assert.deepEqual(JSON.parse(api.content).errors, [tag]);
  api.refFailure = false;
  await run(env, api.fetch);
  assert.equal(api.trees, 2);
  assert.equal(JSON.parse(api.content).pairs[pairKey(upstream)].attempt, 2);
  assert.deepEqual(JSON.parse(api.content).errors, []);
  await run(env, api.fetch);
  assert.equal(api.trees, 2);
});

test("a manual request for a withdrawn release saves the hold and processes other tags before refusal", async () => {
  const api = server();
  const candidate = "v2.55.0",
    sha = "a".repeat(40),
    key = pairKey(sha);
  api.ref = "1".repeat(40);
  api.content = JSON.stringify({
    schema: 1,
    seed: [],
    ids: { [candidate]: 2 },
    refs: { [candidate]: sha },
    holds: {},
    errors: [],
    pairs: { [key]: { status: "waiting", tag: candidate, sha, id: 2, attempt: 1 } },
  });
  const manual = { ...env, GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_ACTOR: "smkthat" };
  await assert.rejects(run({ ...manual, WIKI_TAG: candidate, WIKI_FORCE: "true" }, api.fetch));
  const held = JSON.parse(api.content);
  assert.ok(held.holds[candidate]);
  assert.equal(held.pairs[key].status, "hold");
  assert.equal(held.pairs[pairKey(upstream)].status, "incompatible");
  api.additional = [
    { id: 2, tag_name: candidate, published_at: "2026-12-14T21:24:26Z", draft: false, prerelease: false },
  ];
  await run(env, api.fetch);
  const claim = { tag: candidate, sha, wiki: env.GITHUB_SHA, attempt: 1, nonce: "b".repeat(32), action: "claim" };
  await assert.rejects(run({ ...manual, WIKI_WORKER: JSON.stringify(claim) }, api.fetch));
  assert.equal(JSON.parse(api.content).pairs[key].status, "hold");
});
