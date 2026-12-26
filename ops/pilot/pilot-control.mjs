/** Operate only a named local pilot and preserve its offline recovery boundary. */
import { engine, matchesHostVersion, revision } from "../install/policy.mjs";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  closeSync,
  copyFileSync,
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

const ops = dirname(import.meta.dirname);
const root = dirname(ops);
const runtime = join(ops, "runtime");
const installedWiki = existsSync(join(runtime, "node_modules/kaneo-plugin-wiki/package.json"))
  ? join(runtime, "node_modules/kaneo-plugin-wiki")
  : join(runtime, "node_modules/@local/kaneo-wiki");
const sources = { postgres: "/var/lib/postgresql/data", minio: "/data", kaneo: "/kaneo" };
const services = Object.keys(sources);
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const sha = (data) => createHash("sha256").update(data).digest("hex");
const run = (command, args, options) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  })?.trim();
const docker = (...args) => run("docker", args);
const inspect = (id) => JSON.parse(docker("inspect", id))[0];

class Refusal extends Error {}
function requirePilot(condition, message) {
  if (!condition) throw new Refusal(message);
}

function packageVersion(manifest, legacy = false) {
  requirePilot(
    (manifest.name === "kaneo-plugin-wiki" ||
      (legacy && manifest.name === "@local/kaneo-wiki" && manifest.kaneo?.id === "wiki")) &&
      typeof manifest.version === "string" &&
      /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(manifest.version),
    "Expected a stable Wiki package.",
  );
  return manifest.version;
}

/** Reject mixed host and package versions before staging or starting any service. */
export function verifyCandidate(installed, archive, hostRevision) {
  requirePilot(hostRevision === revision, "Unsupported pilot host revision. Use the matching checkout and archive.");
  const member = (name) => execFileSync("tar", ["-xOzf", resolve(archive), `package/${name}`], { stdio: "pipe" });
  const current = packageVersion(json(join(installed, "package.json")), true);
  const pkg = JSON.parse(member("package.json"));
  requirePilot(pkg.engines?.kaneo === engine, "The Wiki archive must declare the exact pilot engine.");
  const version = packageVersion(pkg);
  requirePilot(version.localeCompare(current, "en", { numeric: true }) >= 0, "Refusing a Wiki downgrade.");
  const files = run("tar", ["-tzf", resolve(archive)]).split("\n");
  requirePilot(files.includes("package/dist/migrate.mjs"), "The packed Wiki migrator is missing.");
  const directory = join(installed, "migrations");
  const sql = (name) => /^\d+[^/]*\.sql$/.test(name);
  const installedFiles = readdirSync(directory).filter(sql).sort();
  const prefix = "package/migrations/";
  const candidate = files
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length))
    .filter(sql)
    .sort();
  requirePilot(
    installedFiles.length &&
      candidate.length === new Set(candidate).size &&
      installedFiles.every(
        (name, i) => name === candidate[i] && readFileSync(join(directory, name)).equals(member(`migrations/${name}`)),
      ),
    "Installed migrations must remain byte-identical and in order. Only append new migrations.",
  );
}

function exclusiveMounts(identity) {
  const mounts = {
    kaneo: runtime,
    postgres: `${identity.project}_pilot-pg`,
    minio: `${identity.project}_pilot-objects`,
  };
  for (const service of services) {
    const owners = docker("ps", "-aq", "--no-trunc", "--filter", `volume=${mounts[service]}`);
    requirePilot(owners === identity[service].id, `The ${service} mount must be exclusive to this pilot container.`);
  }
}

function installation(project, offline) {
  requirePilot(
    docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}").startsWith("unix://"),
    "Select a local Docker Engine.",
  );
  const ids = docker("ps", "-aq", "--no-trunc", "--filter", `label=com.docker.compose.project=${project}`).split("\n");
  requirePilot(ids.length === 3, "Select an existing, dedicated three-service pilot.");
  const containers = {};
  const identity = { project };
  for (const id of ids) {
    const container = inspect(id);
    const labels = container.Config.Labels;
    const service = labels["com.docker.compose.service"];
    const files = labels["com.docker.compose.project.config_files"];
    const compose = join(ops, "compose.yml");
    requirePilot(
      services.includes(service) &&
        !containers[service] &&
        container.HostConfig.NetworkMode === `${project}_default` &&
        [compose, `${compose},${join(ops, "compose.split.yml")}`].includes(files),
      "Expected this checkout's pilot Compose files and services.",
    );
    const mount = container.Mounts.find((m) => m.Destination === sources[service]);
    if (service === "kaneo") {
      requirePilot(
        mount?.Type === "bind" && !mount.RW && mount.Source === runtime && realpathSync(runtime) === runtime,
        "Wrong pilot runtime mount.",
      );
    } else {
      const suffix = service === "postgres" ? "pilot-pg" : "pilot-objects";
      requirePilot(mount?.Type === "volume" && mount.Name === `${project}_${suffix}`, "Wrong pilot data volume.");
    }
    if (offline)
      requirePilot(
        container.State.Status === "exited" && container.State.ExitCode === 0,
        "Stop the host and then both stores cleanly before backup or update.",
      );
    containers[service] = container;
    identity[service] = { id, image: container.Image, stopped: container.State.FinishedAt };
  }
  if (offline) exclusiveMounts(identity);
  const env = Object.fromEntries(
    containers.kaneo.Config.Env.map((v) => [v.split("=")[0], v.slice(v.indexOf("=") + 1)]),
  );
  for (const [key, name] of [
    ["DATABASE_URL", "kaneo"],
    ["WIKI_DATABASE_URL", "wiki"],
  ]) {
    const db = URL.parse(env[key]);
    requirePilot(
      db?.protocol === "postgresql:" &&
        db.host === "postgres" &&
        db.pathname === `/${name}` &&
        db.username === name &&
        !db.search &&
        !db.hash,
      "Unsupported database target.",
    );
  }
  requirePilot(
    env.KANEO_CONFIG === "/kaneo/kaneo.config.mjs" &&
      env.WIKI_S3_ENDPOINT === "http://minio:9000" &&
      env.WIKI_S3_BUCKET &&
      /^[a-z0-9][a-z0-9.-]+$/.test(env.WIKI_S3_BUCKET),
    "Unsupported storage or host configuration.",
  );
  const version = packageVersion(json(join(installedWiki, "package.json")), true);
  return { containers, identity, version, env };
}

async function digest(input) {
  const hash = createHash("sha256");
  await pipeline(input, hash);
  return hash.digest("hex");
}

// Read the actual stopped mounts again. A recent manifest alone cannot establish freshness.
async function liveDigest(source) {
  const child = spawn("docker", ["cp", source, "-"], { stdio: ["ignore", "pipe", "ignore"] });
  const [[code], hash] = await Promise.all([once(child, "close"), digest(child.stdout)]);
  requirePilot(code === 0, "Could not read the stopped pilot.");
  return hash;
}

export function verifyManifest(manifest, identity, now = Date.now()) {
  const age = now - manifest.created;
  requirePilot(
    manifest.format === 1 &&
      Number.isSafeInteger(manifest.created) &&
      age >= 0 &&
      age <= 3600000 &&
      isDeepStrictEqual(manifest.identity, identity),
    "Backup expired or belongs to a different installation or stop interval.",
  );
  for (const service of services) {
    requirePilot(/^[a-f0-9]{64}$/.test(manifest.hashes?.[service]), "Incomplete backup manifest.");
  }
}

async function snapshot(pilot, directory, create) {
  const { identity } = pilot;
  const file = join(directory, "manifest.json");
  requirePilot(create || (existsSync(file) && lstatSync(file).isFile()), "Missing backup manifest.");
  const manifest = create ? { format: 1, created: Date.now(), identity, hashes: {} } : json(file);
  if (create) mkdirSync(directory, { mode: 0o700 });
  else verifyManifest(manifest, identity);
  const markers = { postgres: "global/pg_control", minio: pilot.env.WIKI_S3_BUCKET, kaneo: "kaneo.config.mjs" };
  for (const service of services) {
    const source = `${identity[service].id}:${sources[service]}/.`;
    const path = join(directory, `${service}.tar`);
    if (create) {
      const fd = openSync(path, "wx", 0o600);
      try {
        run("docker", ["cp", source, "-"], { stdio: ["ignore", fd, "pipe"] });
      } finally {
        closeSync(fd);
      }
      run("tar", ["-tf", path, `./${markers[service]}`], { stdio: "ignore" });
    }
    requirePilot(existsSync(path) && lstatSync(path).isFile(), `Missing ${service} backup archive.`);
    const hash = await digest(createReadStream(path));
    if (create) manifest.hashes[service] = hash;
    requirePilot(
      hash === manifest.hashes[service] && hash === (await liveDigest(source)),
      `Stale or corrupt ${service} backup.`,
    );
  }
  verifyManifest(manifest, installation(identity.project, true).identity);
  if (create) writeFileSync(file, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
}

async function healthy(id) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const state = inspect(id).State;
    if (!state.Running) break;
    if (state.Health?.Status === "healthy") return;
    await delay(1000);
  }
  throw new Refusal("Service did not become healthy.");
}

/** Prove that the staged plugin loads on this exact image without exposing live mounts or credentials. */
function verifyStagedRuntime(image, next) {
  try {
    docker(
      "run",
      "--pull",
      "never",
      "--rm",
      "--network",
      "none",
      "--read-only",
      "--tmpfs",
      "/tmp",
      "--env",
      "KANEO_CONFIG=/kaneo/kaneo.config.mjs",
      "--env",
      "WIKI_DATABASE_URL=postgresql://wiki@db/wiki",
      "--mount",
      `type=bind,src=${next},dst=/kaneo,readonly`,
      "--mount",
      `type=bind,src=${join(ops, "install/policy.mjs")},dst=/opt/wiki/policy.mjs,readonly`,
      image,
      "node",
      "/opt/wiki/policy.mjs",
    );
  } catch {
    throw new Refusal("The staged runtime failed the offline plugin check. Keep the original pilot stopped.");
  }
}

/** Stage and verify the replacement before starting the stores or running the migrator. */
async function update(pilot, archive, checksum) {
  const { identity, env } = pilot;
  const network = `${identity.project}_default`;
  requirePilot(Object.keys(inspect(network).Containers).length === 0, "Expected a dedicated stopped pilot network.");
  requirePilot(
    env.DISABLE_PLUGINS !== "true" &&
      sha(readFileSync(join(ops, "host/kaneo.config.mjs"))) === sha(readFileSync(join(runtime, "kaneo.config.mjs"))),
    "Custom host configuration or disabled plugins require a manual upgrade.",
  );
  const output = join(root, "output");
  mkdirSync(output, { recursive: true });
  requirePilot(realpathSync(output) === output, "Use a local output directory.");
  const staging = mkdtempSync(join(output, "pilot-"));
  const next = join(staging, "runtime");
  const artifact = join(staging, "wiki.tgz");
  copyFileSync(archive, artifact);
  requirePilot(sha(readFileSync(artifact)) === checksum, "Archive changed during staging.");
  run("bash", [join(ops, "checks/host/install-packed.sh"), artifact], {
    env: { ...process.env, WIKI_CHECK_HOST: "1", CHECK_RUNTIME: next },
  });
  const version = packageVersion(json(join(next, "node_modules/kaneo-plugin-wiki/package.json")));
  verifyStagedRuntime(identity.kaneo.image, next);
  requirePilot(
    isDeepStrictEqual(identity, installation(identity.project, true).identity),
    "Pilot changed during staging.",
  );
  console.log("Backup verified. Starting the stores and applying Wiki migrations.");
  docker("start", identity.postgres.id, identity.minio.id);
  await healthy(identity.postgres.id);
  run(
    "docker",
    [
      "run",
      "--pull",
      "never",
      "--rm",
      "--network",
      network,
      "--env",
      "WIKI_DATABASE_URL",
      "--volume",
      `${next}:/kaneo:ro`,
      identity.kaneo.image,
      "node",
      "/kaneo/node_modules/kaneo-plugin-wiki/dist/migrate.mjs",
    ],
    { env: { ...process.env, WIKI_DATABASE_URL: env.WIKI_DATABASE_URL } },
  );
  exclusiveMounts(identity);
  renameSync(runtime, join(staging, "previous"));
  renameSync(next, runtime);
  console.log("Checking the updated host and plugin.");
  try {
    docker("start", identity.kaneo.id);
    await healthy(identity.kaneo.id);
    docker("exec", identity.kaneo.id, "kaneo", "plugin", "check");
    requirePilot(inspect(identity.minio.id).State.Running, "Storage stopped.");
  } catch (error) {
    docker("stop", identity.kaneo.id);
    throw error;
  }
  console.log(`Wiki ${version} installed. Host healthy. Verify history and downloads before allowing writes.`);
}

/** Keep status and cold backup available even when the checkout targets a newer host. */
async function main(
  command,
  { PILOT_PROJECT: project, PILOT_BACKUP: backup, PILOT_ARCHIVE: archive, PILOT_SHA256: checksum },
) {
  requirePilot(
    ["status", "backup", "update"].includes(command) && /^[a-z0-9][a-z0-9_-]*$/.test(project || ""),
    "Choose status, backup or update and set PILOT_PROJECT explicitly.",
  );
  if (command === "status") {
    const { version, containers } = installation(project, false);
    console.log(`${project} Wiki ${version}`);
    for (const service of services) {
      const { Status, Health, ExitCode } = containers[service].State;
      console.log(service, Status, Status === "exited" ? `exit=${ExitCode}` : (Health?.Status ?? "no healthcheck"));
    }
    return;
  }
  requirePilot(backup, "Set PILOT_BACKUP to a private backup directory.");
  const directory = resolve(backup);
  const parent = realpathSync(dirname(directory));
  requirePilot(
    parent === dirname(directory) &&
      parent !== root &&
      (!parent.startsWith(root + sep) || parent === join(root, "output")),
    "Use a private directory outside the checkout or under output/.",
  );
  if (command === "update") {
    requirePilot(
      archive && /^[a-f0-9]{64}$/.test(checksum) && sha(readFileSync(archive)) === checksum,
      "Set PILOT_ARCHIVE and its verified PILOT_SHA256.",
    );
    requirePilot(existsSync(directory) && lstatSync(directory).isDirectory(), "Missing backup directory.");
  }
  const pilot = installation(project, true);
  if (command === "update") {
    requirePilot(matchesHostVersion(pilot.env.KANEO_VERSION), "Conflicting KANEO_VERSION on the pilot host.");
    const image = inspect(pilot.identity.kaneo.image);
    verifyCandidate(installedWiki, archive, image.Config.Labels?.["org.opencontainers.image.revision"]);
  }
  await snapshot(pilot, directory, command === "backup");
  if (command === "backup")
    console.log("Verified cold backup of PostgreSQL, MinIO and runtime. Pilot remains stopped.");
  else await update(pilot, archive, checksum);
}

if (import.meta.main) {
  try {
    await main(process.argv[2], process.env);
  } catch (error) {
    // Docker inspection, npm and the migration client can all report credentials.
    console.error(
      error instanceof Refusal
        ? error.message
        : "Pilot operation failed. Check prerequisites, files and service states.",
    );
    if (process.argv[2] === "update")
      console.error("Keep writes suspended. Follow the pilot recovery guide before retrying.");
    process.exitCode = 1;
  }
}
