import assert from "node:assert/strict";

export const revision = "ed9a40fb66dfc2a756e1023b294033dfd0b57017";
export const host = "kaneo-wiki-host:" + revision.slice(0, 8);
export const engine = "2.50.0";
export const packageName = "kaneo-plugin-wiki";
export const defaultConfig = "/kaneo/kaneo.config.mjs";

export class PluginsDisabledError extends Error {
  constructor() {
    super("DISABLE_PLUGINS=true");
  }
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

export function inventory(report) {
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
