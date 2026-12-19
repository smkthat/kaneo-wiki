import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  renameSync,
  mkdirSync,
  lstatSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { registryPackage, verifyPackage, hash } from "./source.mjs";
import {
  loaderEnv,
  candidate,
  host,
  revision,
  target,
  engine,
  inventory,
  compare,
  PluginsDisabledError,
} from "./policy.mjs";
import { definitions } from "./compose.mjs";

const here = import.meta.dirname;
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", timeout: 30000, stdio: "pipe" }).trim();
const inspect = (type, id) => JSON.parse(docker(type, "inspect", id))[0];
const read = (file) => readFileSync(join(here, file));
const write = (dir, file, data) => writeFileSync(join(dir, file), data, { flag: "wx", mode: 0o600 });
let step = "options";

function options() {
  const string = { type: "string" },
    flag = { type: "boolean" };
  const {
    values,
    positionals: [action, ...rest],
  } = parseArgs({
    allowPositionals: true,
    options: {
      project: string,
      existing: string,
      output: string,
      archive: string,
      npm: string,
      registry: string,
      sha256: string,
      files: flag,
      "external-files": flag,
      "external-db": flag,
    },
  });
  assert.ok(["plan", "prepare"].includes(action) && !rest.length);
  const { project, existing, output, archive, npm, sha256, registry, files } = values;
  assert.ok(project && output && Boolean(archive) !== Boolean(npm) && (!registry || npm));
  assert.match(sha256, /^[a-f0-9]{64}$/);
  assert.ok(!existing || !values["external-db"]);
  assert.ok(!files || (!existing && !values["external-files"]));
  if (existing !== undefined) assert.match(existing, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/);
  return { ...values, output: resolve(output), action };
}

function unused(project) {
  for (const [kind, extra] of [
    ["container", ["-a"]],
    ["network", []],
    ["volume", []],
  ]) {
    assert.equal(docker(kind, "ls", ...extra, "-q", "--filter", "label=com.docker.compose.project=" + project), "");
  }
  for (const name of ["data", "objects"])
    assert.equal(docker("volume", "ls", "-q", "--filter", "name=^" + project + "_" + name + "$"), "");
}

function build(bytes, base) {
  const context = mkdtempSync(join(tmpdir(), "wiki-build-"));
  try {
    for (const file of ["Dockerfile", "policy.mjs", "startup.mjs", "start.sh", "storage.mjs", "kaneo.config.mjs"])
      write(context, file, read(file));

    write(context, "wiki.tgz", bytes);
    write(context, "base.mjs", "export default { plugins: [] };\n");
    write(context, "package.json", JSON.stringify({ name: "wiki-runtime", private: true, type: "module" }));
    const id = execFileSync("docker", ["build", "--network=none", "--pull=false", "-q", context], {
      encoding: "utf8",
      timeout: 120000,
      stdio: "pipe",
    }).trim();
    assert.match(id, /^sha256:[a-f0-9]{64}$/);
    console.log("Built local image", id);
    const image = inspect("image", id);
    assert.deepEqual(image.RootFS.Layers.slice(0, base.RootFS.Layers.length), base.RootFS.Layers);
    return id;
  } finally {
    rmSync(context, { recursive: true, force: true });
  }
}

export function verifyLoader(id, spec, mount, version, run = docker) {
  const args = ["run", "--rm", "--network", "none", "--read-only", "--tmpfs", "/tmp"];
  if (mount) args.push("--mount", "type=bind,src=" + mount + ",dst=/kaneo,readonly");
  const check = (config) => {
    const env = loaderEnv({ KANEO_CONFIG: spec.config, WIKI_DATABASE_URL: "postgresql://wiki@db/wiki" }, config);
    const report = JSON.parse(
      run(
        ...args,
        ...Object.entries(env).flatMap(([name, value]) => ["-e", name + "=" + value]),
        id,
        "kaneo",
        "plugin",
        "check",
        "--project",
        "/kaneo",
        "--config",
        config,
      ),
    );
    assert.equal(report.configPath, config);
    return inventory(report);
  };
  step = "plugin check (original)";
  const before = check(spec.config);
  step = "plugin check (candidate or changed inventory)";
  compare(before, check(candidate), version);
  console.log("Plugin check passed. Preserved IDs:", before.map(([key]) => key).join(", ") || "none");
}

function packageSettings(external) {
  if (!external) return {};
  return Object.fromEntries(
    ["BUCKET", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "ENDPOINT", "PUBLIC_ENDPOINT", "REGION", "PREFIX"].map((name) => {
      const key = "WIKI_S3_" + name;
      return [key, "${" + key + ":-}"];
    }),
  );
}

async function main() {
  const opts = options();
  const { existing, project, output, sha256 } = opts;
  step = "local Docker engine";
  execFileSync("bash", [join(here, "../host/check-engine.sh")], { stdio: "pipe", timeout: 10000 });
  step = "host revision, project or active plugin directory";
  const base = inspect("image", host);
  const container = existing ? inspect("container", existing) : undefined;
  let record;
  if (existsSync(output)) {
    assert.ok(lstatSync(output).isDirectory());
    record = JSON.parse(readFileSync(join(output, "receipt.json"), "utf8"));
    assert.equal(inspect("image", record.image).Id, record.id);
  }
  const spec = target(project, base, container, record?.id);
  let mount;
  if (existing) {
    const runtime = container.Mounts.find((m) => m.Destination === "/kaneo");
    assert.ok(runtime?.Type === "bind" && !runtime.RW && !runtime.Source.includes(","));
    assert.ok(!container.Mounts.some((m) => m.Destination.startsWith("/kaneo/") || m.Destination.startsWith("/opt")));
    assert.deepEqual(container.Config.Entrypoint, base.Config.Entrypoint);
    mount = runtime.Source;
  }
  console.log("Project", project, "service", spec.service, "config", spec.config, "output", output);
  console.log("Host", revision, "Plugin API v1 required. Kaneo", engine);
  step = "npm registry or pinned version";
  const source = opts.npm ? await registryPackage(opts.npm, opts.registry ?? "https://registry.npmjs.org") : null;
  console.log(
    "@kaneo/config " +
      engine +
      ": " +
      (source ? (source.config ? "available" : "unavailable or unverified") : "not queried offline") +
      ". Explicit registration bypasses plugin add.",
  );
  step = "archive, checksum or compatibility";
  const bytes = source?.bytes ?? readFileSync(opts.archive);
  const pkg = verifyPackage(bytes, sha256);
  if (source) assert.equal(opts.npm, pkg.name + "@" + pkg.version);
  const files = Boolean(opts.files),
    external = Boolean(opts["external-files"]);
  const externalDB = Boolean(opts["external-db"]);
  const intent = hash(JSON.stringify({ spec, base: base.Id, mount, sha256, files, external, externalDB }));
  const file = existing ? "wiki.override.yaml" : "compose.yaml";
  console.log(
    "Wiki",
    pkg.version,
    sha256,
    "Storage:",
    files ? "local profile" : external ? "external S3" : "text only",
  );
  console.log(
    existing
      ? "Keep the original runtime. Supply WIKI_DATABASE_URL for a dedicated database and login."
      : externalDB
        ? "Prepare core PostgreSQL and use WIKI_DATABASE_URL for an external Wiki database."
        : "Prepare two PostgreSQL databases with separate logins.",
  );
  console.log("Prepare a local image, check registration and save Compose. No automatic restart.");
  console.log(
    "On every start check plugins and PostgreSQL, initialize only an empty database or verify current migrations. On failure keep Wiki offline.",
  );
  console.log("After startup verify host health, enable Wiki in workspace settings and test permissions.");
  step = "destination or changed installation";
  if (record) {
    assert.equal(record.intent, intent);
    for (const name of existing ? [file] : [file, "init.sql"])
      assert.equal(hash(readFileSync(join(output, name))), record.files[name]);
    console.log("Already prepared. No changes.");
    return;
  }
  if (!existing) unused(project);
  if (opts.action === "plan") return;
  step = "offline build and guarded installer support";
  const id = build(bytes, base);
  verifyLoader(id, spec, mount, pkg.version);
  step = "save isolated Compose project";
  const image = "local/wiki-" + project + ":" + id.slice(7, 31);
  docker("image", "tag", id, image);
  const definition = definitions(spec, image, files, packageSettings(external), externalDB);
  const pending = mkdtempSync(join(dirname(output), ".wiki-stage-"));
  try {
    write(pending, ".gitignore", "*\n");
    const contents = { [file]: JSON.stringify(definition, null, 2) + "\n" };
    if (!existing)
      contents["init.sql"] =
        read("core.sql").toString() +
        (externalDB ? "" : read("provision.sql").toString().replace("ON_ERROR_STOP on", "ON_ERROR_STOP off"));
    for (const [name, data] of Object.entries(contents)) write(pending, name, data);
    if (!existing) chmodSync(join(pending, "init.sql"), 0o644);
    write(
      pending,
      "receipt.json",
      JSON.stringify({
        intent,
        image,
        id,
        files: Object.fromEntries(Object.entries(contents).map(([name, data]) => [name, hash(data)])),
      }) + "\n",
    );
    mkdirSync(output, { mode: 0o700 });
    renameSync(pending, output);
  } finally {
    rmSync(pending, { recursive: true, force: true });
  }
  console.log(
    "Prepared",
    join(output, file),
    ". Choose when to recreate the service. Any subsequent boot of that service attempts Wiki.",
  );
}
if (import.meta.main)
  main().catch((error) => {
    if (error instanceof PluginsDisabledError)
      console.error("The selected host has DISABLE_PLUGINS=true. Review its plugin settings before retrying.");
    console.error("Installation stopped at " + step + ". Check the operator guide. No running service was restarted.");
    process.exitCode = 1;
  });
