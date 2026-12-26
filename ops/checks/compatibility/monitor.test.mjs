/** Synthetic GitHub boundary, with public pins and path facts from the compatibility guide. */
import { scan, summary, transition, profile, pairKey } from "./monitor.mjs";
import { dispatch } from "./dispatch.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stable = "784f16fa3cf7535efecbfe4ed31d44e2f1a327f3";
const prev = "57391ee3129f1ed846aa431f01350ac8ab212918";
const first = "a".repeat(40);
const second = "b".repeat(40);
const digest = "0e8e63cd76e6d5e0d6cdc6bcc9c8bb34fd619384ce8504a990b4b7c729c22c2a";
const now = Date.parse("2026-12-26T08:30:00Z");
const base = { now, report: "https://github.com/smkthat/kaneo-wiki/actions/runs/123", wiki: "d".repeat(40) };

/** Create a release without storing real account or asset metadata. */
function release(id, tag_name, published_at = "2026-12-21T00:00:00Z") {
  return { id, tag_name, published_at, draft: false, prerelease: false };
}
const history = release(52, "v2.52.0", "2026-12-10T15:43:44Z");
const control = release(53, "v2.53.0", "2026-12-13T21:24:26Z");
const recent = release(54, "v2.54.0");
const patch = release(55, "v2.52.1");
const deps = { "@kaneo/plugin-loader": "workspace:*", "@kaneo/plugin-sdk": "workspace:*", semver: "^7.8.5" };

/** Mirror the structural contracts in the upstream tree without executing source. */
function sources() {
  return {
    "package.json": { version: "2.50.0" },
    "Dockerfile.kaneo": "COPY packages/cli ./packages/cli",
    "apps/api/src/plugin-host/index.ts": "",
    "apps/api/src/plugin-host/loader/load-plugins.ts": "",
    "apps/api/src/index.ts": "await loadConfiguredPlugins();",
    "apps/api/src/authenticated-routes.ts": 'const pluginApi = api.route("/plugins", pluginRoutes);',
    "apps/web/src/lib/plugins/host/plugin-host.ts": "",
    "packages/plugin-sdk/src/api-version.ts": "export const PLUGIN_API_VERSION = 1;",
    "packages/plugin-loader/src/loader/check-compatibility.ts": "",
    "packages/plugin-loader/package.json": { dependencies: deps },
    "packages/config/package.json": {},
    "packages/cli/src/commands/plugin/check.ts": "",
    "packages/cli/src/commands/plugin/index.ts":
      "Command.withSubcommands([pluginList, pluginAdd, pluginCheck, pluginPurge]),",
    "packages/cli/src/plugins/check-project.ts": "",
    "packages/cli/package.json": { devDependencies: deps },
  };
}

/** Exercise pagination, annotated tags, immutable tree and source reads through a fake transport only. */
function upstream() {
  const files = sources();
  const refs = { "v2.52.0": prev, "v2.53.0": stable, "v2.54.0": first, "v2.52.1": second };
  const pages = [
    [
      recent,
      { ...release(61, "v2.56.0"), draft: true },
      release(62, "cli-v0.2.0"),
      { ...release(63, "v2.57.0"), prerelease: true },
      release(64, "v3.0.0-rc"),
      release(65, "v2.01.4"),
      release(66, "v2.59.0", null),
    ],
    [recent, patch, control, history],
  ];
  const fixture = {
    files,
    pages,
    refs,
    truncated: false,
    async get(path) {
      const page = Number(path.match(/^releases\?per_page=100&page=(\d+)$/)?.[1]);
      if (page) return { data: pages[page - 1], next: page < pages.length };
      if (path.startsWith("git/ref/tags/")) {
        const name = path.slice(13);
        const type = name === recent.tag_name ? "tag" : "commit";
        return {
          data: { ref: "refs/tags/" + name, object: { type, sha: type === "tag" ? "f".repeat(40) : refs[name] } },
        };
      }
      if (path === "git/tags/" + "f".repeat(40))
        return { data: { object: { type: "commit", sha: refs[recent.tag_name] } } };
      const tree = path.match(/^git\/trees\/([a-f0-9]{40})\?recursive=1$/);
      if (tree)
        return {
          data: {
            truncated: fixture.truncated,
            tree: ([stable, prev].includes(tree[1]) ? ["package.json", "Dockerfile.kaneo"] : Object.keys(files)).map(
              (path) => ({ path, type: "blob" }),
            ),
          },
        };
      const file = path.match(/^contents\/(.+)\?ref=([a-f0-9]{40})$/);
      if (!file || !Object.values(refs).includes(file[2])) throw new Error("Unpinned source");
      const value = files[file[1]];
      return {
        data: {
          type: "file",
          encoding: "base64",
          content: Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64"),
        },
      };
    },
  };
  return fixture;
}

test("all stable pages feed a durable deduplicated queue with a pinned negative control", async () => {
  const { get, pages, refs } = upstream();
  const state = await scan(get, null, base);
  assert.deepEqual(state.seed, [52]);
  const entries = Object.values(state.pairs);
  assert.equal(entries.length, 3);
  assert.deepEqual(
    entries
      .filter((r) => r.status === "waiting")
      .map((r) => r.sha)
      .sort(),
    [first, second],
  );
  assert.equal(entries.find((r) => r.sha === stable).reason, "no-plugin-host");
  for (const record of entries) assert.equal(record.digest, digest);
  assert.ok(readFileSync("docs/operations/compatibility.md", "utf8").includes(digest));
  const text = summary(state, false);
  assert.match(text, /Incompatible.*no-plugin-host/);
  assert.match(text, /Unverified.*waiting/);
  assert.match(text, /persistence disabled/i);
  assert.ok(text.includes(first) && text.includes(digest));
  const saved = JSON.parse(JSON.stringify(state));
  assert.deepEqual(await scan(get, saved, { ...base, now: now + 1000 }), state);
  pages[1].push(release(71, "v2.51.1", "2026-12-09T15:43:44Z"));
  refs["v2.51.1"] = "c".repeat(40);
  const late = await scan(get, saved, base);
  assert.equal(Object.keys(late.pairs).length, 4);
  const old = await scan(get, late, { ...base, tag: "v2.52.0" });
  assert.equal(Object.keys(old.pairs).length, 5);
});

test("partial pages, bad dispatch and missing historical control cannot seed or replace the journal", async () => {
  const { get, pages } = upstream();
  const state = await scan(get, null, base);
  const copy = structuredClone(state);
  for (const tag of ["v2.00.0", "v1.2.3\n", "v2.53.0;echo hi", "v3.0.0-rc", "v2.57.0", "v2.99.0"])
    await assert.rejects(scan(get, state, { ...base, tag }));
  await assert.rejects(scan(get, state, { ...base, force: true }));
  pages[1] = null;
  await assert.rejects(scan(get, state, base));
  assert.deepEqual(state, copy);
  pages[1] = [history];
  await assert.rejects(scan(get, null, base));
});

test("incomplete trees and faults remain retryable and unknown layouts require review", async () => {
  const fixture = upstream();
  fixture.truncated = true;
  const failed = await scan(fixture.get, null, base);
  assert.ok(Object.values(failed.pairs).every((r) => r.status === "infra"));
  fixture.truncated = false;
  assert.deepEqual(await scan(fixture.get, failed, { ...base, now: now + 60_000 }), failed);
  const next = await scan(fixture.get, failed, { ...base, now: now + 86_400_000 });
  assert.equal(Object.values(next.pairs).filter((r) => r.status === "waiting").length, 2);
  for (const path of [
    "apps/api/src/plugin-host/index.ts",
    "apps/api/src/authenticated-routes.ts",
    "packages/cli/src/commands/plugin/check.ts",
    "packages/cli/package.json",
    "packages/plugin-loader/package.json",
    "apps/web/src/lib/plugins/host/plugin-host.ts",
    "packages/plugin-sdk/src/api-version.ts",
  ]) {
    const u = upstream();
    if (path.endsWith("package.json")) u.files[path] = { devDependencies: { semver: "^7" } };
    else if (path.endsWith("api-version.ts")) u.files[path] = "export const PLUGIN_API_VERSION = 2;";
    else delete u.files[path];
    const state = await scan(u.get, null, base);
    assert.equal(Object.values(state.pairs).find((r) => r.sha === first).status, "inconclusive", path);
  }
  fixture.files["package.json"].version = "2.53.0";
  const mismatch = await scan(fixture.get, null, base);
  assert.equal(Object.values(mismatch.pairs).find((r) => r.sha === first).reason, "engine-mismatch");
});

test("retries, digest and profile changes create new attempts, moved tags block even forced work", async () => {
  const { get, refs } = upstream();
  const state = await scan(get, null, base);
  const key = pairKey(stable);
  assert.equal(state.pairs[key].attempt, 1);
  const repeat = await scan(get, state, { ...base, tag: control.tag_name, force: true });
  assert.equal(repeat.pairs[key].attempt, 2);
  for (const changed of [{ digest: "3".repeat(64) }, { revision: 123 }, { name: "s3-only" }]) {
    const alternate = await scan(get, state, { ...base, profile: { ...profile, ...changed } });
    assert.equal(Object.keys(alternate.pairs).length, 6);
  }
  refs["v2.54.0"] = "7".repeat(40);
  const held = await scan(get, state, { ...base, tag: recent.tag_name, force: true });
  assert.ok(held.holds[recent.tag_name]);
  assert.equal(Object.keys(held.pairs).length, 3);
  assert.equal(held.pairs[pairKey(first)].status, "hold");
});

test("only one active lease may return a result for a pinned, still published release", async () => {
  const { get, refs } = upstream();
  const state = await scan(get, null, base);
  const claim = {
    tag: recent.tag_name,
    sha: first,
    attempt: 1,
    nonce: "1".repeat(32),
    action: "claim",
    wiki: base.wiki,
  };
  const key = pairKey(first);
  const active = await transition(get, state, base, claim);
  assert.equal(active.pairs[key].status, "running");
  await assert.rejects(transition(get, active, base, { ...claim, nonce: "2".repeat(32) }));
  assert.equal((await scan(get, active, { ...base, tag: recent.tag_name, force: true })).pairs[key].status, "running");
  const result = { ...claim, action: "verified", arch: "linux/arm64", image: "sha256:" + "a".repeat(64) };
  await assert.rejects(transition(get, state, base, result));
  for (const changed of [
    { nonce: "0".repeat(32) },
    { arch: "linux/arm64\n" },
    { image: "mutable:latest" },
    { wiki: "0".repeat(40) },
    { sha: second },
  ])
    await assert.rejects(transition(get, active, base, { ...result, ...changed }));
  const later = { ...base, now: now + 86_400_000 };
  await assert.rejects(transition(get, active, later, result));
  assert.equal((await scan(get, active, later)).pairs[key].attempt, 2);
  const badRun = await transition(get, active, base, { ...claim, action: "infra" });
  assert.equal(badRun.pairs[key].status, "infra");
  assert.equal((await scan(get, badRun, later)).pairs[key].status, "waiting");
  const done = await transition(get, active, base, result);
  assert.match(summary(done, true), /Tested.*linux\/arm64/);
  assert.equal((await scan(get, done, later)).pairs[key].status, "verified");
  refs[recent.tag_name] = "7".repeat(40);
  await assert.rejects(transition(get, active, base, result));
  await assert.rejects(transition(get, state, base, claim));
});

test("discovery to dispatch leaves work waiting without a VM and accepts only a bounded guest receipt", async () => {
  const { get } = upstream();
  const key = pairKey(first);
  const options = { ...base, now: Date.now() };
  let state = await scan(get, null, options);
  let staleAcknowledgement;
  const request = async (path, method, body) => {
    if (path === "git/ref/heads/develop") return { data: { object: { sha: base.wiki } } };
    if (path === "git/ref/heads/wiki-compatibility") return { data: { object: { sha: "9".repeat(40) } } };
    if (path === "contents/results.json?ref=" + "9".repeat(40))
      return { data: { encoding: "base64", content: Buffer.from(JSON.stringify(state)).toString("base64") } };
    if (path === "actions/workflows/compatibility.yml/dispatches" && method === "POST" && body.ref === "develop") {
      const message = JSON.parse(body.inputs.worker);
      state = await transition(get, state, options, message);
      if (staleAcknowledgement === message.action) state.pairs[key].attempt++;
      return {};
    }
    throw new Error("Untrusted operation");
  };
  const runner = { wiki: base.wiki, request, wait: async () => {} };
  assert.equal(await dispatch({ ...runner, guest: () => null }), "waiting");
  assert.equal(state.pairs[key].status, "waiting");
  await assert.rejects(dispatch({ ...runner, wiki: "1".repeat(40), guest: () => null }));
  const image = "sha256:" + "d".repeat(64);
  const guest = (input) => {
    if (input === "probe " + base.wiki + "\n") return "ready\n";
    assert.equal(input, [recent.tag_name, first, base.wiki].join(" ") + "\n");
    assert.equal(state.pairs[key].status, "running");
    return "linux/arm64 " + image + "\n";
  };
  const queued = state;
  for (staleAcknowledgement of ["claim", "verified"]) {
    await assert.rejects(dispatch({ ...runner, guest }), /attempt/i);
    state = queued;
  }
  staleAcknowledgement = undefined;
  assert.equal(await dispatch({ ...runner, guest }), "verified");
  assert.equal(state.pairs[key].image, image);
  assert.equal(state.pairs[key].status, "verified");
  assert.equal(
    await dispatch({
      ...runner,
      guest: (input) => (input.startsWith("probe") ? "ready\n" : "linux/arm64 " + image + "\nextra"),
    }),
    "infra",
  );
  assert.equal(state.pairs[pairKey(second)].status, "infra");
  assert.equal(await dispatch({ ...runner, guest }), "idle");
});

test("withdrawn releases cannot block the queue and lookup errors retry historical requests", async () => {
  const { get, refs, pages } = upstream();
  const state = await scan(get, null, base);
  for (let i = 0; i < pages.length; i++) pages[i] = pages[i].filter((item) => item.id !== recent.id);
  const withdrawn = await scan(get, state, base);
  assert.equal(withdrawn.pairs[pairKey(first)].status, "hold");
  assert.equal(withdrawn.pairs[pairKey(second)].status, "waiting");
  delete refs[history.tag_name];
  const failed = await scan(get, withdrawn, { ...base, tag: history.tag_name });
  assert.deepEqual(failed.errors, [history.tag_name]);
  refs[history.tag_name] = prev;
  const recovered = await scan(get, failed, base);
  assert.equal(recovered.pairs[pairKey(prev)].status, "incompatible");
});

test("replacing a release ID holds its tag across force, a new profile and an ID rollback", async () => {
  const { get, pages } = upstream();
  const state = await scan(get, null, base);
  const tag = patch.tag_name;
  const key = pairKey(second);
  const replacement = { ...patch, id: 900 };
  const index = pages[1].indexOf(patch);
  pages[1][index] = replacement;
  const held = await scan(get, state, base);
  const changed = { ...profile, revision: profile.revision + 1 };
  const bumped = await scan(get, held, { ...base, profile: changed });
  assert.equal(bumped.pairs[pairKey(second, changed)], undefined);
  assert.ok(held.holds[tag]);
  assert.equal(held.ids[tag], patch.id);
  for (const entry of [replacement, patch]) {
    pages[1][index] = entry;
    const forced = await scan(get, held, { ...base, tag, force: true });
    assert.equal(forced.pairs[key].status, "hold");
    assert.equal(forced.pairs[key].attempt, 1);
  }
});

test("a tag keeps the first release ID even when its initial SHA lookup fails", async () => {
  const { get, pages, refs } = upstream();
  delete refs[patch.tag_name];
  const failed = await scan(get, null, base);
  refs[patch.tag_name] = second;
  pages[1][pages[1].indexOf(patch)] = { ...patch, id: 901 };
  const next = await scan(get, failed, base);
  assert.equal(next.pairs[pairKey(second)], undefined);
  assert.ok(next.holds[patch.tag_name]);
});

test("replayed claim and receipt cannot qualify a later attempt for the same SHA", async () => {
  const { get } = upstream();
  const key = pairKey(first);
  const claim = {
    tag: recent.tag_name,
    sha: first,
    nonce: "1".repeat(32),
    action: "claim",
    wiki: base.wiki,
    attempt: 1,
  };
  const result = { ...claim, action: "verified", arch: "linux/arm64", image: "sha256:" + "a".repeat(64) };
  const initial = await scan(get, null, base);
  const running = await transition(get, initial, base, claim);
  const verified = await transition(get, running, base, result);
  assert.equal(verified.pairs[key].status, "verified");
  const repeat = await scan(get, verified, { ...base, tag: claim.tag, force: true });
  assert.equal(repeat.pairs[key].attempt, 2);
  for (const message of [claim, result, { ...claim, attempt: undefined }, { ...claim, attempt: "2" }]) {
    await assert.rejects(transition(get, repeat, base, message), /attempt/i);
    assert.equal(repeat.pairs[key].status, "waiting");
  }
  const next = await transition(get, repeat, base, { ...claim, attempt: 2 });
  await assert.rejects(transition(get, next, base, result), /attempt/i);
  await assert.rejects(transition(get, next, base, { ...claim, action: "infra" }), /attempt/i);
  assert.equal((await transition(get, next, base, { ...result, attempt: 2 })).pairs[key].status, "verified");
});

test("the historical cutoff is needed only for initialization and its withdrawal cannot block new releases", async () => {
  const { pages, get, refs } = upstream();
  const state = await scan(get, null, base);
  const delayed = release(73, "v2.49.1", "2026-12-01T10:00:00Z");
  const sha = "e".repeat(40);
  refs[delayed.tag_name] = sha;
  pages[1] = [patch, history, delayed];
  await assert.rejects(scan(get, null, base));
  const next = await scan(get, state, base);
  assert.deepEqual(next.seed, [52]);
  assert.ok(next.holds[control.tag_name]);
  assert.equal(next.pairs[pairKey(stable)].status, "hold");
  assert.equal(next.pairs[pairKey(sha)].status, "waiting");
  pages[1].push(control);
  const restored = await scan(get, next, { ...base, tag: control.tag_name, force: true });
  assert.equal(restored.pairs[pairKey(stable)].status, "hold");
  assert.equal(restored.pairs[pairKey(stable)].attempt, 1);
});
