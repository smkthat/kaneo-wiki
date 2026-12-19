import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// This job reads the checked files as bytes. Never import or unpack the plugin here.
async function github(path, method = "GET", data) {
  const upload = Buffer.isBuffer(data);
  const download = path.startsWith("/releases/assets/");
  const host = upload ? "uploads.github.com" : "api.github.com";
  const response = await fetch(`https://${host}/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      Accept: download ? "application/octet-stream" : "application/vnd.github+json",
      "Content-Type": upload ? "application/octet-stream" : "application/json",
    },
    body: upload ? data : JSON.stringify(data),
  });
  if (response.status === 404 && path.startsWith("/git/ref/tags/")) return null;
  assert(response.ok, `GitHub returned ${response.status} for ${method} ${path}`);
  if (response.status === 204) return;
  return download ? Buffer.from(await response.arrayBuffer()) : response.json();
}

// A tag lookup alone cannot find an unpublished draft.
async function findRelease(request, tag) {
  let found;
  for (let page = 1; ; page++) {
    const releases = await request(`/releases?per_page=100&page=${page}`);
    for (const release of releases) {
      if (release.tag_name !== tag) continue;
      assert(!found, "Several releases use this tag");
      found = release;
    }
    if (releases.length < 100) return found;
  }
}

export async function publish(request, tag, sha, notes, files) {
  const title = `Wiki ${tag.slice(6)}`;
  const checked = new Map();
  function validate(release, draft, complete) {
    assert.equal(release.target_commitish, sha, "Unexpected release commit");
    assert.equal(release.body.trim(), notes.trim(), "Release notes changed");
    assert.equal(release.name, title);
    assert(!release.prerelease && release.tag_name === tag && release.draft === draft);
    assert(
      release.assets.every((asset) => Object.hasOwn(files, asset.name)),
      "Unexpected release asset",
    );
    if (complete) {
      assert.equal(release.assets.length, checked.size);
      for (const asset of release.assets) assert.equal(asset.id, checked.get(asset.name), "Asset changed");
    }
  }
  async function checkTag() {
    const ref = await request(`/git/ref/tags/${tag}`);
    if (ref) assert(ref.object.type === "commit" && ref.object.sha === sha, "Conflicting release tag");
    return ref;
  }
  async function verify(asset, bytes) {
    const uploaded = await request(`/releases/assets/${asset.id}`);
    assert(uploaded.equals(bytes), `Content mismatch for ${asset.name}`);
  }

  let release = await findRelease(request, tag);
  const ref = await checkTag();
  if (!release) {
    assert(!ref, "Tag already exists without a matching release");
    release = await request("/releases", "POST", {
      tag_name: tag,
      target_commitish: sha,
      name: title,
      body: notes,
      draft: true,
    });
  }
  validate(release, release.draft, false);

  for (const [name, bytes] of Object.entries(files)) {
    let asset = release.assets.find((item) => item.name === name);
    // GitHub may reserve the name with an empty starter after an interrupted upload.
    if (release.draft && asset?.state === "starter" && asset.size === 0) {
      await request(`/releases/assets/${asset.id}`, "DELETE");
      asset = undefined;
    }
    if (!asset) {
      assert(release.draft, "Cannot change published files");
      asset = await request(`/releases/${release.id}/assets?name=${name}`, "POST", bytes);
    }
    await verify(asset, bytes);
    checked.set(name, asset.id);
  }
  if (release.draft) {
    await checkTag();
    validate(await request(`/releases/${release.id}`), true, true);
    await request(`/releases/${release.id}`, "PATCH", { draft: false });
    release = await request(`/releases/${release.id}`);
    validate(release, false, true);
    for (const [name, bytes] of Object.entries(files)) {
      await verify(
        release.assets.find((item) => item.name === name),
        bytes,
      );
    }
  }
  assert(await checkTag(), "Published tag missing");
  return release.html_url;
}

if (import.meta.main) {
  const { GITHUB_SHA: sha, WIKI_VERSION: version, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH } = process.env;
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"));
  assert(GITHUB_EVENT_NAME === "pull_request" && event.action === "closed" && event.pull_request.merged);
  assert.equal(event.pull_request.merge_commit_sha, sha);
  assert(/^\d+\.\d+\.\d+$/.test(version) && /^[a-f0-9]{40}$/.test(sha));
  const name = `kaneo-plugin-wiki-${version}.tgz`;
  const archive = readFileSync(`release/${name}`);
  const sums = readFileSync("release/SHA256SUMS");
  const notes = readFileSync("release/notes.md", "utf8");
  assert.equal(sums.toString(), `${createHash("sha256").update(archive).digest("hex")}  ${name}\n`);
  assert(notes.endsWith(`Commit: ${sha}\n`));
  console.log(await publish(github, `wiki-v${version}`, sha, notes, { [name]: archive, SHA256SUMS: sums }));
}
