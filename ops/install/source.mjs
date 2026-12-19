import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  checkMigrationList,
  installMetadata,
  installMigrations,
} from "../../plugins/wiki/scripts/install-manifest.mjs";
import { packageName, engine } from "./policy.mjs";

const max = 32 * 1024 * 1024;
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function verifyPackage(bytes, digest) {
  assert.ok(bytes.length > 0 && bytes.length <= max && hash(bytes) === digest);
  const tar = (...args) => execFileSync("tar", args, { input: bytes, stdio: "pipe", encoding: "utf8", timeout: 10000 });
  const paths = tar("-tzf", "-").trim().split("\n");
  assert.ok(paths.every((p) => p.startsWith("package/") && !p.split("/").includes("..")));
  assert.equal(paths.length, new Set(paths).size);
  for (const file of [
    "package.json",
    "dist/index.js",
    "dist/server.js",
    "dist/web/index.js",
    "dist/migrate.mjs",
    "LICENSE",
    "THIRD_PARTY_NOTICES.txt",
  ])
    assert.ok(paths.includes("package/" + file));
  const names = paths
    .filter((path) => path.startsWith("package/migrations/") && path.endsWith(".sql"))
    .map((path) => path.slice("package/migrations/".length))
    .sort();
  checkMigrationList(names);
  for (const name of names) {
    assert.equal(
      hash(tar("-xOzf", "-", "package/migrations/" + name)),
      installMigrations[name],
      "Installation migration checksum mismatch",
    );
  }
  assert.ok(paths.includes("package/dist/install.json"), "Missing dist/install.json");
  assert.deepEqual(
    JSON.parse(tar("-xOzf", "-", "package/dist/install.json")),
    installMetadata(tar("-xOzf", "-", "package/dist/migrate.mjs")),
    "Incompatible migrator or mismatched digest",
  );
  const pkg = JSON.parse(tar("-xOzf", "-", "package/package.json"));
  assert.equal(pkg.name, packageName);
  assert.equal(pkg.kaneo.id, "wiki");
  assert.equal(pkg.engines.kaneo, engine);
  assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/);
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies", "bundledDependencies"])
    assert.equal(Object.keys(pkg[field] ?? {}).length, 0);
  return pkg;
}

async function download(url, request) {
  const response = await request(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok && response.body);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    assert.ok(size <= max);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function registryPackage(spec, registry, request = fetch) {
  const base = new URL(registry);
  assert.ok(
    (base.protocol === "https:" || (base.protocol === "http:" && base.hostname === "127.0.0.1")) &&
      base.href === base.origin + "/",
  );
  const version = spec.slice(packageName.length + 1);
  assert.equal(spec, packageName + "@" + version);
  assert.match(version, /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/);
  const metadata = async (name, v) =>
    JSON.parse((await download(base.origin + "/" + name.replaceAll("/", "%2f") + "/" + v, request)).toString());
  const pkg = await metadata(packageName, version);
  assert.equal(pkg.name, packageName);
  assert.equal(pkg.version, version);
  const archive = new URL(pkg.dist.tarball);
  assert.ok(archive.origin === base.origin && !archive.username && !archive.password);
  const config = await metadata("@kaneo/config", engine)
    .then((m) => m.name === "@kaneo/config" && m.version === engine)
    .catch(() => false);
  return { bytes: await download(archive.href, request), config };
}
