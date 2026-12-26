/** Shared host and package checks for the installer and single-plugin Compose runtimes. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

export const revision = "b93f839e648ecf644f1d4af6c4e1ce268ebb5b51";
export const host = "kaneo-wiki-host:" + revision.slice(0, 8);
export const engine = "2.53.0";
export const packageName = "kaneo-plugin-wiki";
export const defaultConfig = "/kaneo/kaneo.config.mjs";

export class PluginsDisabledError extends Error {
  constructor() {
    super("DISABLE_PLUGINS=true");
  }
}

/** The server prefers a nonempty override even when the CLI reports the installed version. */
export function matchesHostVersion(value) {
  const override = value?.trim();
  return !override || override === engine;
}

export function target(project, image, container, prepared) {
  assert.match(project, /^[a-z0-9][a-z0-9_-]*$/);
  assert.equal(image.Config.Labels["org.opencontainers.image.revision"], revision);
  if (!container) return { project, service: "kaneo", config: defaultConfig, existing: false };
  if (container.Config.Env.includes("DISABLE_PLUGINS=true")) throw new PluginsDisabledError();
  const managed = Boolean(prepared && container.Image === prepared);
  if (!managed) assert.equal(container.Image, image.Id);
  assert.ok(container.State.Running);
  const { Cmd, Labels, Env } = container.Config;
  for (const entry of Env) {
    if (entry.startsWith("KANEO_VERSION="))
      assert.ok(matchesHostVersion(entry.slice("KANEO_VERSION=".length)), "Conflicting KANEO_VERSION");
  }
  assert.deepEqual(Cmd, managed ? ["/bin/sh", "/opt/wiki/start.sh"] : ["/usr/local/bin/kaneo-entrypoint.sh"]);
  assert.equal(Labels["com.docker.compose.project"], project);
  const service = Labels["com.docker.compose.service"];
  assert.match(service, /^[A-Za-z0-9][A-Za-z0-9_.-]*$/);
  const config = Env.find((value) => value.startsWith("KANEO_CONFIG="))?.slice("KANEO_CONFIG=".length);
  assert.match(config, /^\/kaneo\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.mjs$/);
  if (!managed) assert.ok(!Env.some((value) => value.startsWith("WIKI_")));
  return { project, service, config, existing: true };
}

export const candidate = "/opt/wiki/kaneo.config.mjs";

// The CLI's --config selects a file, but imported plugins can also read the environment.
export function loaderEnv(env, config) {
  if (config === candidate) return { ...env, WIKI_ORIGINAL_CONFIG: env.KANEO_CONFIG, KANEO_CONFIG: candidate };
  return Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("WIKI_")));
}

/** Accept the CLI's installed version only and check every plugin, including built-ins. */
export function inventory(report) {
  assert.equal(report.kaneoVersionSource, "installation");
  assert.equal(report.kaneoVersion, engine);
  assert.equal(report.failed, 0);
  const entries = report.plugins.map(({ id, packageName, version, status }) => {
    assert.equal(status, "ok");
    assert.ok(id && version && packageName);
    return [id, packageName, version];
  });
  assert.equal(new Set(entries.map(([id]) => id)).size, entries.length);
  return entries.sort();
}

export function compare(before, after, version) {
  assert.ok(!before.some(([id]) => id === "wiki"));
  assert.deepEqual(after, [...before, ["wiki", packageName, version]].sort());
}

export function connection(env) {
  function parse(value) {
    const url = new URL(value);
    assert.match(url.protocol, /^postgres(ql)?:$/);
    assert.ok(url.username && url.hostname && !url.hash);
    assert.match(url.pathname, /^\/[A-Za-z0-9_-]+$/);
    for (const key of url.searchParams.keys()) assert.equal(key, "sslmode");
    return url;
  }
  const core = parse(env.DATABASE_URL);
  const wiki = parse(env.WIKI_DATABASE_URL);
  assert.notEqual(decodeURIComponent(core.username), decodeURIComponent(wiki.username));
  assert.ok(![core.pathname, "/postgres", "/template0", "/template1"].includes(wiki.pathname));
  if (Object.keys(env).some((k) => k.startsWith("WIKI_S3_") && env[k])) {
    assert.ok(env.WIKI_S3_BUCKET && env.WIKI_S3_ACCESS_KEY_ID && env.WIKI_S3_SECRET_ACCESS_KEY);
    for (const key of ["WIKI_S3_ENDPOINT", "WIKI_S3_PUBLIC_ENDPOINT"]) {
      if (!env[key]) continue;
      const url = new URL(env[key]);
      assert.ok(/^https?:$/.test(url.protocol) && !url.username && !url.password);
    }
  }
}

/** Fail before Kaneo can migrate a persistent database with a mismatched runtime. */
function checkRuntime(config) {
  assert.ok(matchesHostVersion(process.env.KANEO_VERSION));
  const project = dirname(config);
  const pkg = JSON.parse(readFileSync(join(project, "node_modules", packageName, "package.json"), "utf8"));
  assert.equal(pkg.name, packageName);
  assert.equal(pkg.kaneo.id, "wiki");
  assert.equal(pkg.engines.kaneo, engine);
  const result = execFileSync("kaneo", ["plugin", "check", "--project", project, "--config", config], {
    encoding: "utf8",
    stdio: "pipe",
    timeout: 30000,
  });
  const report = JSON.parse(result);
  assert.equal(report.configPath, config);
  inventory(report);
  assert.equal(report.declared, 1);
  const external = report.plugins.filter(({ official }) => official !== true);
  assert.equal(external.length, 1);
  const [wiki] = external;
  assert.equal(wiki.official, false);
  assert.equal(wiki.id, "wiki");
  assert.equal(wiki.packageName, pkg.name);
  assert.equal(wiki.version, pkg.version);
  console.log("Wiki", pkg.version, "passed plugin check on Kaneo", engine);
}

if (import.meta.main) {
  try {
    checkRuntime(process.env.KANEO_CONFIG);
  } catch {
    console.error("Wiki runtime check failed. Verify the pinned host, package and configuration before starting.");
    process.exitCode = 1;
  }
}
