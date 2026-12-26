/** Read only stable Kaneo release metadata, pinned source files and complete Git trees. */
import assert from "node:assert/strict";

/** Validate the full tag before using it as a ref or rendering it. */
export function validTag(value) {
  return typeof value === "string" && value.length <= 64 && /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value);
}

/** Refuse abbreviated hashes and branch names on all immutable reads. */
export function commit(value) {
  assert.ok(typeof value === "string" && /^[0-9a-f]{40}$/.test(value), "Expected an immutable source SHA");
  return value;
}

/** Page by number on a fixed endpoint. Never follow URLs supplied by a response. */
export async function releases(get) {
  const result = new Map();
  const seen = new Map();
  for (let page = 1; page <= 100; page++) {
    const { data, next } = await get("releases?per_page=100&page=" + page);
    assert.ok(Array.isArray(data) && data.length > 0, "Incomplete release listing");
    for (const item of data) {
      const { id, draft, prerelease, published_at: date, tag_name: tag } = item;
      assert.ok(
        Number.isSafeInteger(id) &&
          id > 0 &&
          typeof draft === "boolean" &&
          typeof prerelease === "boolean" &&
          typeof tag === "string",
        "Invalid release record",
      );
      if (draft || prerelease || date === null || !validTag(tag)) continue;
      assert.ok(typeof date === "string" && Number.isFinite(Date.parse(date)), "Invalid release date");
      assert.ok(
        (!seen.has(id) || seen.get(id) === tag) && (!result.has(tag) || result.get(tag).id === id),
        "Conflicting release IDs",
      );
      seen.set(id, tag);
      result.set(tag, { id, tag, published: Date.parse(date) });
    }
    if (!next) return result;
  }
  throw new Error("Too many release pages");
}

/** Follow annotated tag objects only to a commit in the same repository. */
export async function resolveTag(get, tag) {
  assert.ok(validTag(tag));
  const { data } = await get("git/ref/tags/" + tag);
  assert.equal(data.ref, "refs/tags/" + tag);
  let target = data.object;
  for (let depth = 0; depth < 5 && target.type === "tag"; depth++)
    target = (await get("git/tags/" + commit(target.sha))).data.object;
  assert.equal(target.type, "commit");
  return commit(target.sha);
}

const required = [
  "package.json",
  "Dockerfile.kaneo",
  "apps/api/src/plugin-host/index.ts",
  "apps/api/src/plugin-host/loader/load-plugins.ts",
  "apps/api/src/index.ts",
  "apps/api/src/authenticated-routes.ts",
  "apps/web/src/lib/plugins/host/plugin-host.ts",
  "packages/plugin-sdk/src/api-version.ts",
  "packages/plugin-loader/src/loader/check-compatibility.ts",
  "packages/plugin-loader/package.json",
  "packages/config/package.json",
  "packages/cli/src/commands/plugin/check.ts",
  "packages/cli/src/commands/plugin/index.ts",
  "packages/cli/src/plugins/check-project.ts",
  "packages/cli/package.json",
];

/** Reviewed negative controls. A directory move in a new build is inconclusive. */
export const controls = {
  "v2.52.0": "57391ee3129f1ed846aa431f01350ac8ab212918",
  "v2.53.0": "784f16fa3cf7535efecbfe4ed31d44e2f1a327f3",
};

/** Read bounded text as data. Never load a candidate module. */
async function source(get, sha, path) {
  const { data } = await get("contents/" + path + "?ref=" + commit(sha));
  assert.ok(
    data.type === "file" &&
      data.encoding === "base64" &&
      typeof data.content === "string" &&
      data.content.length < 500000,
  );
  return Buffer.from(data.content, "base64").toString("utf8");
}

/** Check known wiring and the exact published engine. Runtime behavior needs the VM. */
export async function inspect(get, sha, engine) {
  const { data } = await get("git/trees/" + commit(sha) + "?recursive=1");
  assert.ok(data.truncated === false && Array.isArray(data.tree) && data.tree.length, "Incomplete source tree");
  const files = new Set(data.tree.filter((entry) => entry.type === "blob").map((entry) => entry.path));
  if (
    Object.values(controls).includes(sha) &&
    files.has("package.json") &&
    !files.has("apps/api/src/plugin-host/index.ts") &&
    !files.has("packages/plugin-loader/package.json")
  )
    return { status: "incompatible", reason: "no-plugin-host" };
  const missing = required.find((path) => !files.has(path));
  if (missing) return { status: "inconclusive", reason: "missing-" + missing };
  const read = (path) => source(get, sha, path);
  const markers = [
    ["apps/api/src/index.ts", /await\s+loadConfiguredPlugins\s*\(/],
    ["apps/api/src/authenticated-routes.ts", /\.route\(\s*["']\/plugins["']\s*,\s*pluginRoutes\s*\)/],
    ["packages/plugin-sdk/src/api-version.ts", /export\s+const\s+PLUGIN_API_VERSION\s*=\s*1\s*;/],
    ["packages/cli/src/commands/plugin/index.ts", /withSubcommands\(\[[^\]]*\bpluginCheck\b/],
  ];
  for (const [path, pattern] of markers)
    if (!pattern.test(await read(path))) return { status: "inconclusive", reason: "inspect-" + path };
  for (const name of ["cli", "plugin-loader"]) {
    const manifest = JSON.parse(await read("packages/" + name + "/package.json"));
    const dependencies = { ...manifest.devDependencies, ...manifest.dependencies };
    const needed = ["@kaneo/plugin-sdk", "semver"];
    if (name === "cli") needed.push("@kaneo/plugin-loader");
    if (!needed.every((id) => typeof dependencies[id] === "string" && dependencies[id]))
      return { status: "inconclusive", reason: name + "-dependencies" };
  }
  const { version } = JSON.parse(await read("package.json"));
  if (typeof version !== "string" || !validTag("v" + version))
    return { status: "inconclusive", reason: "unknown-engine" };
  const facts = { version, api: 1 };
  if (version !== engine) return { ...facts, status: "incompatible", reason: "engine-mismatch" };
  return { ...facts, status: "waiting", reason: "disposable-vm-required" };
}
