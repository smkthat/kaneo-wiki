import assert from "node:assert/strict";
import test from "node:test";
import { candidate, prepare, previousRelease, releaseEvent } from "./wiki-release.mjs";
import { publish } from "./publish-wiki.mjs";

const sha = "a".repeat(40);
const repo = "owner/plugins";
const pr = {
  merged: true,
  merged_by: { login: "owner" },
  merge_commit_sha: sha,
  head: { ref: "release/wiki-31-v0.3.1", repo: { full_name: repo } },
  base: { ref: "master", repo: { full_name: repo } },
};

test("direct pushes, manual runs and unmerged closures cannot replay an earlier release", () => {
  const event = { action: "closed", pull_request: pr };
  assert(releaseEvent("pull_request", event));
  assert(!releaseEvent("push", event));
  assert(!releaseEvent("workflow_dispatch", event));
  assert(!releaseEvent("pull_request", { ...event, action: "synchronize" }));
  assert(!releaseEvent("pull_request", { ...event, pull_request: { merged: false } }));
});

test("only the owner's merged release PR at this commit is eligible", () => {
  assert.equal(candidate(pr, repo, sha), "0.3.1");
  assert.equal(candidate(null, repo, sha), null);
  assert.equal(candidate({ ...pr, head: { ref: "feat/wiki-20" } }, repo, sha), null);
  assert.throws(
    () => candidate({ ...pr, head: { ...pr.head, ref: "Release/wiki-31-v0.3.1" } }, repo, sha),
    /Expected release/,
  );
  for (const change of [
    { merged: false },
    { merged_by: { login: "other" } },
    { merge_commit_sha: "b".repeat(40) },
    { base: { ...pr.base, ref: "main" } },
    { base: { ...pr.base, ref: "develop" } },
    { head: { ...pr.head, repo: { full_name: "fork/plugins" } } },
  ])
    assert.throws(() => candidate({ ...pr, ...change }, repo, sha));
});

const notes = `## Unreleased

_No pending changes._

## 0.3.1 - 2026-12-14

### Fixed

- Support [upgrades][pr20].

### Compatibility

usekaneo/kaneo@${sha}

### Upgrade

No new migrations.

### Rollback

Restore the backup.

## 0.3.0 - 2026-12-13 (pilot)

Older changes.

[pr20]: https://github.com/owner/plugins/pull/20`;
const versions = { version: "0.3.1", packed: "0.3.1", api: "0.3.1", previous: "0.3.0" };

test("prepare notes only for the matching new version and include referenced links", () => {
  const section = prepare(versions, notes, "0.3.1");
  assert.match(section, /https:\/\/github.com\/owner\/plugins\/pull\/20/);
  assert.doesNotMatch(section, /Older changes|Unreleased/);
  for (const key of Object.keys(versions)) {
    assert.throws(() => prepare({ ...versions, [key]: "0.4.0" }, notes, "0.3.1"));
  }
  assert.throws(() => prepare(versions, notes, "0.3.2"));
  assert.throws(() => prepare(versions, notes.replace("### Rollback", "### Other"), "0.3.1"));
  assert.throws(() => prepare(versions, notes.replace("\nNo new migrations.\n\n", ""), "0.3.1"));
  assert.throws(() => prepare(versions, notes.replace("### Fixed", "### Upgrade"), "0.3.1"));
  assert.throws(() => prepare(versions, notes.replace("## 0.3.0", "### Rollback\n\n## 0.3.0"), "0.3.1"));
  assert.throws(() => prepare(versions, notes.replace(/### Fixed[^#]+/, ""), "0.3.1"));
  assert.throws(() => prepare(versions, notes.replace("## 0.3.1", "## 0.3.0"), "0.3.1"));
  assert.throws(() => prepare(versions, notes.replace("## 0.3.1", "## 0.3.1 - 2026-12-13\n## 0.3.1"), "0.3.1"));
  assert.throws(() => prepare(versions, notes.replace("2026-12-14", "2026-02-31"), "0.3.1"));
  assert.match(prepare(versions, notes.replace("_No pending changes._", "Preview changes"), null), /Preview changes/);
});

test("pick the previous stable release, excluding the version being retried", () => {
  assert.equal(previousRelease(["v9.0.0", "wiki-v0.3.1"], "0.3.1"), "8ca49fb3e1f0729aa9f06924f21551ef9986a8a9");
  assert.equal(previousRelease(["wiki-v0.4.9", "wiki-v0.4.10", "wiki-v0.5.0-rc.1"], "0.5.0"), "wiki-v0.4.10");
});

test("publish via a draft, recover an interrupted upload and refuse conflicting content", async () => {
  const assets = new Map();
  let release,
    ref,
    writes = 0;
  const tag = "wiki-v0.3.1";
  const request = async (path, method = "GET", data) => {
    if (method !== "GET") writes++;
    if (path === `/git/ref/tags/${tag}`) return ref;
    if (path === "/releases?per_page=100&page=1") return release ? [release] : [];
    if (path === "/releases" && method === "POST") {
      assert.equal(data.target_commitish, sha);
      assert.equal(data.draft, true);
      release = { ...data, id: 1, assets: [] };
      return release;
    }
    if (method === "DELETE") {
      assert.equal(path, "/releases/assets/404");
      assert(release.draft);
      release.assets = release.assets.filter((asset) => asset.id !== 404);
      return;
    }
    if (path.startsWith("/releases/1/assets?name=")) {
      const name = path.split("=")[1];
      assert.ok(release.draft);
      const asset = { id: assets.size + 1, name };
      assets.set(asset.id, data);
      release.assets.push(asset);
      return asset;
    }
    if (path.startsWith("/releases/assets/")) return assets.get(Number(path.split("/").pop()));
    if (path === "/releases/1" && method === "PATCH") {
      assert.equal(assets.size, 2);
      assert.equal(data.draft, false);
      ref = { object: { sha, type: "commit" } };
      return Object.assign(release, data);
    }
    if (path === "/releases/1") return release;
    assert.fail(`Unexpected API call ${method} ${path}`);
  };
  const files = { "kaneo-plugin-wiki-0.3.1.tgz": Buffer.from("archive"), SHA256SUMS: Buffer.from("digest") };
  const run = () => publish(request, tag, sha, "Notes", files);
  await assert.rejects(
    publish(
      async (...args) => {
        if (args[0].endsWith("=SHA256SUMS")) {
          release.assets.push({ name: "SHA256SUMS", id: 404, state: "starter", size: 0 });
          throw Error("offline");
        }
        return request(...args);
      },
      tag,
      sha,
      "Notes",
      files,
    ),
    /offline/,
  );
  assert.equal(release.draft, true);
  await assert.rejects(
    publish(
      async (...args) => {
        if (args[0] === "/releases/1" && !args[1]) return { ...release, body: "Edited" };
        return request(...args);
      },
      tag,
      sha,
      "Notes",
      files,
    ),
    /notes changed/,
  );
  assert(release.draft);
  await run();
  assert.equal(release.draft, false);
  const count = writes;
  await run();
  assert.equal(writes, count);
  assets.set(1, Buffer.from("conflict"));
  await assert.rejects(run());
  ref.object.sha = "b".repeat(40);
  await assert.rejects(run(), /tag/i);
  assert.equal(writes, count);
});
