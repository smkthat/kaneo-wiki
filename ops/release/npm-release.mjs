import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { hash, verifyPackage } from "../install/source.mjs";

const name = "kaneo-plugin-wiki";
const repository = "smkthat/kaneo-wiki";
const stableTag = /^wiki-v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;
const integrity = (bytes) => "sha512-" + createHash("sha512").update(bytes).digest("base64");

export function releaseIdentity(release, ref, tag) {
  const version = stableTag.exec(tag)?.[1];
  assert.ok(version, "Expected wiki-vX.Y.Z");
  assert.equal(release.tag_name, tag);
  assert.equal(release.draft, false);
  assert.equal(release.prerelease, false);
  const sha = ref.object.sha;
  assert.equal(ref.object.type, "commit");
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(release.target_commitish, sha, "Release and tag source differ");
  assert.ok(release.body.endsWith(`Commit: ${sha}\n`), "Release notes must identify the source commit");
  return { version, sha, archive: `${name}-${version}.tgz` };
}

export function dispatch(env, version) {
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_REPOSITORY, repository);
  assert.equal(env.GITHUB_ACTOR, repository.split("/")[0]);
  assert.ok(["false", "true"].includes(env.WIKI_NPM_PUBLISH));
  const publish = env.WIKI_NPM_PUBLISH === "true";
  const releaseRef = `refs/tags/wiki-v${version}`;
  assert.ok(
    env.GITHUB_REF === releaseRef || (!publish && env.GITHUB_REF === "refs/heads/master"),
    "Select the release tag for publication",
  );
  if (publish)
    assert.equal(env.WIKI_NPM_CONFIRM, `${name}@${version}`, "Explicit package/version confirmation required");
  return publish;
}

export function publicationArgs(archive, publish) {
  return [
    "publish",
    archive,
    "--ignore-scripts",
    "--access",
    "public",
    "--tag",
    "experimental",
    "--registry",
    "https://registry.npmjs.org",
    publish ? "--provenance" : "--dry-run",
  ];
}

export async function registryVersion(version, bytes, request = fetch) {
  const response = await request(`https://registry.npmjs.org/${name}/${version}`, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 404) return false;
  assert.ok(response.ok, `npm registry returned ${response.status}`);
  const pkg = await response.json();
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
  assert.equal(pkg.dist?.integrity, integrity(bytes), "Existing npm version contains different bytes");
  return true;
}

function bootstrapAuthentication(env, publish) {
  const mode = env.WIKI_NPM_BOOTSTRAP ?? "false";
  assert.ok(["false", "true"].includes(mode), "Invalid bootstrap mode");
  const bootstrap = mode === "true";
  assert.ok(!bootstrap || publish, "Bootstrap requires explicit publication");
  if (bootstrap) assert.ok(env.NODE_AUTH_TOKEN?.trim(), "Missing npm bootstrap token");
  else assert.ok(!env.NODE_AUTH_TOKEN, "OIDC mode must not receive token credentials");
  return bootstrap;
}

async function registryPackageExists() {
  const response = await fetch(`https://registry.npmjs.org/${name}`, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 404) return false;
  assert.ok(response.ok, `npm registry returned ${response.status}`);
  return true;
}

export function npmMetadata(pkg) {
  assert.equal(pkg.name, name);
  assert.equal(pkg.kaneo.id, "wiki");
  assert.equal(pkg.type, "module");
  assert.ok(pkg.keywords?.includes("kaneo-plugin"));
  assert.equal(pkg.repository?.url, `git+https://github.com/${repository}.git`);
  assert.ok(pkg.description && pkg.description.length <= 160);
  assert.equal(pkg.exports?.["."]?.types, "./dist/index.d.ts");
  assert.equal(pkg.exports?.["."]?.default, "./dist/index.js");
  assert.equal(pkg.exports?.["./server"], "./dist/server.js");
  assert.equal(pkg.exports?.["./web"], "./dist/web/index.js");
  for (const script of ["preinstall", "install", "postinstall"])
    assert.ok(!Object.hasOwn(pkg.scripts ?? {}, script), "Install scripts are forbidden");
}

async function github(path) {
  const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GH_TOKEN}` },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(response.ok, `GitHub returned ${response.status}`);
  return response.json();
}

async function asset(release, tag, file) {
  assert.equal(release.assets.filter((item) => item.name === file).length, 1, "Missing or duplicate release asset");
  const item = release.assets.find((entry) => entry.name === file);
  const url = `https://github.com/${repository}/releases/download/${tag}/${file}`;
  assert.equal(item.browser_download_url, url);
  assert.equal(item.state, "uploaded");
  assert.ok(item.size > 0 && item.size <= 32 * 1024 * 1024);
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  assert.ok(response.ok && response.body);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    assert.ok(length <= 32 * 1024 * 1024);
    chunks.push(chunk);
  }
  assert.equal(length, item.size);
  return Buffer.concat(chunks);
}

export async function main(env = process.env, io = {}) {
  const request = io.github ?? github;
  const download = io.asset ?? asset;
  const lookup = io.registryVersion ?? registryVersion;
  const run = io.run ?? execFileSync;
  const tag = env.WIKI_NPM_RELEASE;
  assert.ok(stableTag.test(tag), "Expected wiki-vX.Y.Z");
  const publish = dispatch(env, stableTag.exec(tag)[1]);
  const bootstrap = bootstrapAuthentication(env, publish);
  assert.match(env.WIKI_NPM_SHA256, /^[a-f0-9]{64}$/, "Supply the reviewed archive SHA-256");
  const release = await request(`/releases/tags/${tag}`);
  const ref = await request(`/git/ref/tags/${tag}`);
  const identity = releaseIdentity(release, ref, tag);
  const comparison = await request(`/compare/${identity.sha}...master`);
  assert.ok(
    ["ahead", "identical"].includes(comparison.status) && comparison.merge_base_commit?.sha === identity.sha,
    "Release source must belong to master",
  );
  const bytes = await download(release, tag, identity.archive);
  const sums = await download(release, tag, "SHA256SUMS");
  assert.equal(hash(bytes), env.WIKI_NPM_SHA256, "Archive differs from the approved digest");
  assert.equal(sums.toString(), `${hash(bytes)}  ${identity.archive}\n`);
  const pkg = verifyPackage(bytes, env.WIKI_NPM_SHA256);
  npmMetadata(pkg);
  assert.equal(pkg.version, identity.version);
  const readme = execFileSync("tar", ["-xOzf", "-", "package/README.md"], { input: bytes, encoding: "utf8" });
  assert.match(readme, /experimental/i);
  assert.match(readme, /docs\/operations\/installer\.md/);
  const directory = resolve(env.WIKI_NPM_DIRECTORY);
  mkdirSync(directory, { recursive: true });
  const archive = resolve(directory, identity.archive);
  writeFileSync(archive, bytes);
  if (publish) {
    assert.equal(env.GITHUB_SHA, identity.sha, "Workflow event must match the release source");
    const source = run("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    assert.equal(source, identity.sha, "Publishing checkout must match the release source");
  }
  const exists = await lookup(identity.version, bytes);
  if (!exists) {
    if (bootstrap) {
      assert.ok(!(await (io.registryPackageExists ?? registryPackageExists)()), "npm package already exists; use OIDC");
      const account = run("npm", ["whoami", "--registry", "https://registry.npmjs.org"], { encoding: "utf8" }).trim();
      assert.equal(account, repository.split("/")[0], "Bootstrap token must belong to smkthat");
    }
    run("npm", publicationArgs(archive, publish), { stdio: "inherit" });
    if (publish) {
      const now = io.now ?? (() => performance.now());
      const deadline = now() + 600_000;
      const sleep = io.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
      let visible = false;
      for (let attempt = 0; attempt <= 40; attempt++) {
        if (await lookup(identity.version, bytes)) {
          visible = true;
          break;
        }
        const remaining = deadline - now();
        if (remaining <= 0) break;
        if (attempt < 40) await sleep(Math.min(15_000, remaining));
      }
      assert.ok(
        visible,
        "Published npm version not visible after 10 minutes. Do not republish; inspect npm staging and registry status.",
      );
    }
  }
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `sha=${identity.sha}\nversion=${identity.version}\n`);
  console.log(
    `${name}@${identity.version}: ${exists ? "identical version already present" : publish ? "published" : "dry-run passed"}`,
  );
}

if (import.meta.main) await main();
