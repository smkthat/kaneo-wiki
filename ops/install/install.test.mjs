import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, readdirSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { verifyPackage, registryPackage } from "./source.mjs";
import { target, inventory, compare, connection, revision } from "./policy.mjs";
import { definitions } from "./compose.mjs";

const image = { Id: "sha256:test", Config: { Labels: { "org.opencontainers.image.revision": revision } } };
const running = {
  Image: image.Id,
  State: { Running: true },
  Config: {
    Env: ["KANEO_CONFIG=/kaneo/custom.mjs", "OTHER=private"],
    Cmd: ["/usr/local/bin/kaneo-entrypoint.sh"],
    Labels: { "com.docker.compose.project": "existing", "com.docker.compose.service": "api" },
  },
};
const goal = { id: "goals", packageName: "kaneo-plugin-goals", version: "1.2.1", status: "ok" };
const wiki = { id: "wiki", packageName: "kaneo-plugin-wiki", version: "0.3.0", status: "ok" };
const report = (...plugins) => ({ kaneoVersion: "2.53.0", kaneoVersionSource: "installation", failed: 0, plugins });

test("only the pinned main snapshot is eligible, even if a different host reports the same version", () => {
  const snapshot = (sha) => ({ ...image, Config: { Labels: { "org.opencontainers.image.revision": sha } } });
  assert.equal(target("fresh", snapshot("b93f839e648ecf644f1d4af6c4e1ce268ebb5b51")).existing, false);
  for (const sha of [
    "ed9a40fb66dfc2a756e1023b294033dfd0b57017",
    "784f16fa3cf7535efecbfe4ed31d44e2f1a327f3",
    "b93f839e648ecf644f1d4af6c4e1ce268ebb5b50",
  ]) {
    assert.throws(() => target("fresh", snapshot(sha)), assert.AssertionError);
    assert.throws(() => target("existing", snapshot(sha), running), assert.AssertionError);
  }
  assert.throws(() => inventory({ ...report(goal), kaneoVersion: "2.50.0" }), assert.AssertionError);
});

test("existing Compose targets refuse a server version that conflicts with the installed host", () => {
  for (const version of [undefined, "", "   ", " 2.53.0 ", "2.50.0", "2.53.0=other"]) {
    const current = structuredClone(running);
    if (version !== undefined) current.Config.Env.push("KANEO_VERSION=" + version);
    const select = () => target("existing", image, current);
    if (version === "2.50.0" || version === "2.53.0=other") assert.throws(select, /KANEO_VERSION/);
    else assert.equal(select().existing, true);
  }
});

test("refuse an unqualified image, wrong project, custom entry command or conflicting Wiki", () => {
  assert.throws(() => target("existing", { ...image, Config: { Labels: {} } }, running));
  assert.throws(() => target("existing", image, { ...running, Image: "other" }));
  assert.throws(() => target("other", image, running));
  for (const changes of [
    { Cmd: ["other"] },
    { Env: ["KANEO_CONFIG=/outside/file.mjs"] },
    { Env: ["KANEO_CONFIG=/kaneo/a.mjs", "WIKI_DATABASE_URL=private"] },
  ])
    assert.throws(() => target("existing", image, { ...running, Config: { ...running.Config, ...changes } }));
  assert.deepEqual(target("existing", image, running), {
    project: "existing",
    service: "api",
    config: "/kaneo/custom.mjs",
    existing: true,
  });
});

test("existing Compose overlay does not replace mounts, credentials or other services", () => {
  const spec = target("existing", image, running);
  const obj = definitions(spec, "test:local", false);
  assert.deepEqual(Object.keys(obj.services), ["api"]);
  assert.deepEqual(Object.keys(obj.services.api.environment), ["WIKI_DATABASE_URL"]);
  assert.equal(obj.services.api.volumes, undefined);
  assert.ok(!JSON.stringify(obj).includes("private"));
  const base = definitions(target("fresh", image), "test:local", false);
  assert.deepEqual(Object.keys(base.services).sort(), ["kaneo", "postgres"]);
  assert.ok(!JSON.stringify(base.services.kaneo).includes("POSTGRES_PASSWORD"));
  assert.deepEqual(definitions(target("fresh", image), "test:local", true).services.storage.profiles, ["files"]);
});

test("compare loader results including all original versions and package identities", () => {
  const original = inventory(report(goal));
  compare(original, inventory(report(wiki, goal)), "0.3.0");
  for (const changed of [
    [wiki],
    [goal],
    [goal, wiki, wiki],
    [goal, { ...wiki, version: "0.4.0" }],
    [{ ...goal, version: "2" }, wiki],
    [{ ...goal, packageName: "different" }, wiki],
  ])
    assert.throws(() => compare(original, inventory(report(...changed)), "0.3.0"));
  for (const kaneoVersionSource of [undefined, "config-package", "flag"])
    assert.throws(() => inventory({ ...report(goal), kaneoVersionSource }), assert.AssertionError);
  assert.throws(() => inventory({ ...report(goal), failed: 1 }));
  assert.throws(() => inventory({ ...report(goal), kaneoVersion: "2.51.0" }));
});

test("reject malformed settings, aliases to the same database name and partial S3", () => {
  const env = { DATABASE_URL: "postgres://core:secret@db/core", WIKI_DATABASE_URL: "postgres://wiki:secret@db/wiki" };
  connection(env);
  for (const url of [
    "",
    "bad",
    "postgres://wiki@alias/core",
    "postgres://wiki@db/postgres",
    "postgres://wiki@db/wiki?host=alias",
    "postgres://core@db/wiki",
  ])
    assert.throws(() => connection({ ...env, WIKI_DATABASE_URL: url }));
  assert.throws(() => connection({ ...env, WIKI_S3_REGION: "test" }));
  assert.throws(() => connection({ ...env, WIKI_S3_BUCKET: "bucket" }));
});

test("registry errors and metadata drift stop before installation", async () => {
  const spec = "kaneo-plugin-wiki@0.3.0";
  const unreachable = async () => {
    throw new Error("offline");
  };
  await assert.rejects(registryPackage(spec, "https://registry.npmjs.org", unreachable));
  await assert.rejects(registryPackage("wiki@latest", "https://registry.npmjs.org", unreachable));
  await assert.rejects(
    registryPackage(spec, "https://registry.npmjs.org", async () => Response.json({ name: "other", version: "0.3.0" })),
  );
  const requests = [];
  const fetcher = async (url) => {
    requests.push(url);
    return url.endsWith("/archive.tgz")
      ? new Response("fixture")
      : url.includes("config")
        ? new Response(null, { status: 404 })
        : Response.json({
            name: "kaneo-plugin-wiki",
            version: "0.3.0",
            dist: { tarball: "https://registry.npmjs.org/archive.tgz" },
          });
  };
  const result = await registryPackage(spec, "https://registry.npmjs.org", fetcher);
  assert.equal(result.config, false);
  assert.equal(result.bytes.toString(), "fixture");
  assert.deepEqual(requests, [
    "https://registry.npmjs.org/kaneo-plugin-wiki/0.3.0",
    "https://registry.npmjs.org/@kaneo%2fconfig/2.53.0",
    "https://registry.npmjs.org/archive.tgz",
  ]);
});

test("archive must match digest, identity, exact engine and required payload", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-package-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const root = join(cwd, "package");
  mkdirSync(join(root, "dist/web"), { recursive: true });
  mkdirSync(join(root, "migrations"));
  const manifest = {
    name: wiki.packageName,
    version: wiki.version,
    kaneo: { id: "wiki" },
    engines: { kaneo: "2.53.0" },
  };
  function check(overrides = {}) {
    writeFileSync(join(root, "package.json"), JSON.stringify({ ...manifest, ...overrides }));
    const bytes = execFileSync("tar", ["-czf", "-", "package"], { cwd });
    const digest = createHash("sha256").update(bytes).digest("hex");
    assert.throws(() => verifyPackage(bytes, "0".repeat(64)));
    return verifyPackage(bytes, digest);
  }
  assert.throws(() => check());
  for (const file of [
    "dist/index.js",
    "dist/server.js",
    "dist/web/index.js",
    "dist/migrate.mjs",
    "migrations/001_pages.sql",
    "LICENSE",
    "THIRD_PARTY_NOTICES.txt",
  ])
    writeFileSync(join(root, file), "test");
  assert.throws(() => check());
  writeFileSync(join(root, "dist/migrate.mjs"), "supports --install");
  const migrations = join(import.meta.dirname, "../../plugins/wiki/migrations");
  const files = readdirSync(migrations)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const last = files.pop();
  for (const file of files) copyFileSync(join(migrations, file), join(root, "migrations", file));
  assert.throws(() => check(), /migration/i);
  writeFileSync(join(root, "migrations", last), "SELECT 1;");
  assert.throws(() => check(), /migration/i);
  copyFileSync(join(migrations, last), join(root, "migrations", last));
  // A legacy bundle can contain the same public option but lack the startup guards.
  assert.throws(() => check(), /install.json/);
  const migrator = "guarded --install";
  const sha256 = createHash("sha256").update(migrator).digest("hex");
  const metadata = join(root, "dist/install.json");
  writeFileSync(metadata, JSON.stringify({ flag: "--install", sha256 }));
  assert.throws(() => check(), /migrator/i);
  writeFileSync(join(root, "dist/migrate.mjs"), migrator);
  writeFileSync(metadata, JSON.stringify({ flag: "--other", sha256 }));
  assert.throws(() => check(), /migrator/i);
  writeFileSync(metadata, JSON.stringify({ flag: "--install", sha256 }));
  assert.equal(check().version, "0.3.0");
  for (const mismatch of [
    { name: "other" },
    { engines: { kaneo: "2.51.0" } },
    { engines: { kaneo: "2.50.0" } },
    { engines: { kaneo: "^2.53.0" } },
    { kaneo: { id: "other" } },
    { dependencies: { extra: "*" } },
  ])
    assert.throws(() => check(mismatch));
});

test("repeat after activation recognizes only the exact prepared image and start command", () => {
  const active = {
    ...running,
    Image: "prepared",
    Config: {
      ...running.Config,
      Cmd: ["/bin/sh", "/opt/wiki/start.sh"],
      Env: [...running.Config.Env, "WIKI_DATABASE_URL=value"],
    },
  };
  assert.equal(target("existing", image, active, "prepared").service, "api");
  assert.throws(() => target("existing", image, active, "wrong"));
  assert.throws(() =>
    target("existing", image, { ...active, Config: { ...active.Config, Cmd: ["other"] } }, "prepared"),
  );
  const settings = definitions(target("existing", image, running), "example", false).services.api.environment;
  assert.equal(settings.WIKI_DATABASE_URL, "${WIKI_DATABASE_URL:-}");
});

test("Compose can wait for a successful storage setup and keeps the optional profile isolated", () => {
  const full = definitions(target("fresh", image), "example", true);
  assert.equal(full.services.kaneo.depends_on.bucket.condition, "service_completed_successfully");
  assert.equal(full.services.kaneo.depends_on.bucket.required, false);
  assert.ok(!JSON.stringify(full).includes("attach store readwrite"));
});

test("external storage preserves prefix and permits omitted endpoint overrides", async () => {
  const { optionsFor } = await import("./storage.mjs");
  const storage = optionsFor({
    WIKI_S3_ENDPOINT: "",
    WIKI_S3_PUBLIC_ENDPOINT: "",
    WIKI_S3_PREFIX: "tenant/wiki",
    WIKI_S3_BUCKET: "bucket",
    WIKI_S3_ACCESS_KEY_ID: "example",
    WIKI_S3_SECRET_ACCESS_KEY: "example",
  });
  assert.equal(storage.endpoint, undefined);
  assert.equal(storage.publicEndpoint, undefined);
  assert.equal(storage.prefix, "tenant/wiki");
  assert.equal(optionsFor({}), undefined);
});

test("the selected database topology cannot drift on a later Compose restart", () => {
  const spec = target("fresh", image);
  assert.match(
    definitions(spec, "example", false).services.kaneo.environment.WIKI_DATABASE_URL,
    /^postgresql:\/\/wiki:/,
  );
  assert.equal(
    definitions(spec, "example", false, {}, true).services.kaneo.environment.WIKI_DATABASE_URL,
    "${WIKI_DATABASE_URL:-}",
  );
});

test("target rejects only the exact disabled flag on original and prepared containers", () => {
  for (const prepared of [undefined, "prepared"]) {
    const container = structuredClone(running);
    if (prepared) {
      container.Image = prepared;
      container.Config.Cmd = ["/bin/sh", "/opt/wiki/start.sh"];
      container.Config.Env.push("WIKI_DATABASE_URL=private");
    }
    for (const flag of [undefined, "false", "true"]) {
      const current = structuredClone(container);
      if (flag !== undefined) current.Config.Env.push("DISABLE_PLUGINS=" + flag);
      const snapshot = structuredClone(current);
      if (flag === "true") assert.throws(() => target("existing", image, current, prepared), /DISABLE_PLUGINS=true/);
      else assert.equal(target("existing", image, current, prepared).config, "/kaneo/custom.mjs");
      assert.deepEqual(current, snapshot);
    }
  }
  assert.equal(target("fresh", image).existing, false);
});
