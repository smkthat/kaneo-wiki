import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installMetadata } from "../../plugins/wiki/scripts/install-manifest.mjs";
import { releaseIdentity, registryVersion, publicationArgs, dispatch, npmMetadata, main } from "./npm-release.mjs";

const sha = "a".repeat(40);
const tag = "wiki-v0.4.0";
const release = {
  draft: false,
  prerelease: false,
  tag_name: tag,
  target_commitish: sha,
  body: `Notes\n\nCommit: ${sha}\n`,
};
const ref = { object: { type: "commit", sha } };

test("only a published Wiki release with matching immutable source can be selected", () => {
  assert.deepEqual(releaseIdentity(release, ref, tag), {
    version: "0.4.0",
    sha,
    archive: "kaneo-plugin-wiki-0.4.0.tgz",
  });
  for (const change of [
    { draft: true },
    { prerelease: true },
    { tag_name: "other" },
    { target_commitish: "develop" },
    { body: "Notes" },
  ])
    assert.throws(() => releaseIdentity({ ...release, ...change }, ref, tag));
  assert.throws(() => releaseIdentity(release, { object: { type: "tag", sha } }, tag));
  for (const name of ["v0.4.0", "wiki-v0.4.0-rc.1", "wiki-v00.4.0", "../wiki-v0.4.0"])
    assert.throws(() => releaseIdentity(release, ref, name));
});

test("publication requires the release tag, the repository owner and an exact confirmation", () => {
  const env = {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REPOSITORY: "smkthat/kaneo-wiki",
    GITHUB_ACTOR: "smkthat",
    GITHUB_REF: "refs/heads/master",
    WIKI_NPM_PUBLISH: "false",
  };
  assert.equal(dispatch(env, "0.4.0"), false);
  assert.throws(() => dispatch({ ...env, WIKI_NPM_PUBLISH: "true" }, "0.4.0"));
  assert.equal(
    dispatch(
      {
        ...env,
        GITHUB_REF: "refs/tags/wiki-v0.4.0",
        WIKI_NPM_PUBLISH: "true",
        WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0",
      },
      "0.4.0",
    ),
    true,
  );
  for (const change of [
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_ACTOR: "other" },
    { GITHUB_REF: "refs/heads/main" },
    { GITHUB_REPOSITORY: "fork/plugins" },
    { WIKI_NPM_PUBLISH: "yes" },
  ])
    assert.throws(() => dispatch({ ...env, ...change }, "0.4.0"));
});

test("npm always uses the exact archive, disables scripts and selects the experimental channel", () => {
  const args = publicationArgs("/tmp/candidate.tgz", false);
  assert.deepEqual(args, [
    "publish",
    "/tmp/candidate.tgz",
    "--ignore-scripts",
    "--access",
    "public",
    "--tag",
    "experimental",
    "--registry",
    "https://registry.npmjs.org",
    "--dry-run",
  ]);
  assert.deepEqual(publicationArgs("/tmp/candidate.tgz", true), [...args.slice(0, -1), "--provenance"]);
});

test("retry verifies exact registry bytes and refuses conflicts and registry errors", async () => {
  const bytes = Buffer.from("synthetic archive");
  const manifest = {
    name: "kaneo-plugin-wiki",
    version: "0.4.0",
    dist: { integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64") },
  };
  assert.equal(await registryVersion("0.4.0", bytes, async () => new Response(null, { status: 404 })), false);
  assert.equal(await registryVersion("0.4.0", bytes, async () => Response.json(manifest)), true);
  for (const value of [
    { ...manifest, name: "other" },
    { ...manifest, version: "0.3.0" },
    { ...manifest, dist: { integrity: "sha512-other" } },
  ])
    await assert.rejects(registryVersion("0.4.0", bytes, async () => Response.json(value)));
  await assert.rejects(registryVersion("0.4.0", bytes, async () => new Response(null, { status: 503 })));
  await assert.rejects(
    registryVersion("0.4.0", bytes, async () => {
      throw Error("offline");
    }),
    /offline/,
  );
});

test("npm metadata rejects install scripts, missing catalog fields and changed entry points", () => {
  const pkg = JSON.parse(readFileSync("plugins/wiki/package.json", "utf8"));
  npmMetadata(pkg);
  for (const change of [
    { keywords: [] },
    { repository: {} },
    { description: "" },
    { type: "commonjs" },
    { exports: {} },
    { kaneo: { id: "other" } },
    { scripts: { postinstall: "node evil.js" } },
  ])
    assert.throws(() => npmMetadata({ ...pkg, ...change }));
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "wiki-npm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "package");
  mkdirSync(join(root, "dist/web"), { recursive: true });
  mkdirSync(join(root, "migrations"));
  const pkg = JSON.parse(readFileSync("plugins/wiki/package.json", "utf8"));
  pkg.version = "0.4.0";
  writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
  for (const file of ["dist/index.js", "dist/server.js", "dist/web/index.js", "LICENSE", "THIRD_PARTY_NOTICES.txt"])
    writeFileSync(join(root, file), "synthetic fixture");
  writeFileSync(join(root, "README.md"), "Experimental. See docs/operations/installer.md");
  const migrator = "guarded --install";
  writeFileSync(join(root, "dist/migrate.mjs"), migrator);
  writeFileSync(join(root, "dist/install.json"), JSON.stringify(installMetadata(migrator)));
  for (const file of readdirSync("plugins/wiki/migrations").filter((file) => file.endsWith(".sql")))
    copyFileSync(join("plugins/wiki/migrations", file), join(root, "migrations", file));
  const bytes = execFileSync("tar", ["-czf", "-", "package"], { cwd: dir });
  const digest = createHash("sha256").update(bytes).digest("hex");
  const env = {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REPOSITORY: "smkthat/kaneo-wiki",
    GITHUB_ACTOR: "smkthat",
    GITHUB_REF: "refs/heads/master",
    WIKI_NPM_PUBLISH: "false",
    WIKI_NPM_RELEASE: tag,
    WIKI_NPM_SHA256: digest,
    WIKI_NPM_DIRECTORY: join(dir, "output"),
    GITHUB_OUTPUT: join(dir, "outputs"),
  };
  const commands = [];
  let published = false;
  const io = {
    github: async (path) =>
      path.startsWith("/compare/")
        ? { status: "ahead", merge_base_commit: { sha } }
        : path.startsWith("/releases/")
          ? release
          : ref,
    asset: async (_release, _tag, file) =>
      file === "SHA256SUMS" ? Buffer.from(`${digest}  kaneo-plugin-wiki-0.4.0.tgz\n`) : bytes,
    registryVersion: async () => published,
    run: (command, args) => {
      commands.push([command, args]);
      if (command === "git") return sha;
      assert.equal(command, "npm");
      if (args[0] === "whoami") return "smkthat\n";
      if (!args.includes("--dry-run")) published = true;
    },
  };
  return { env, io, commands };
}

test("dry-run validates a complete archive and never invokes real publication", async (t) => {
  const { env, io, commands } = fixture(t);
  await main(env, io);
  assert.equal(commands.length, 1);
  assert.ok(commands[0][1].includes("--dry-run"));
  assert.ok(!commands[0][1].includes("--provenance"));
  assert.match(readFileSync(env.GITHUB_OUTPUT, "utf8"), /sha=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/);
});

test("an npm release outside master is refused before downloading or publishing", async (t) => {
  const { env, io, commands } = fixture(t);
  for (const comparison of [
    { status: "behind", merge_base_commit: { sha } },
    { status: "diverged", merge_base_commit: { sha: "b".repeat(40) } },
    { status: "ahead", merge_base_commit: { sha: "b".repeat(40) } },
  ]) {
    await assert.rejects(
      main(env, {
        ...io,
        github: async (path) => (path.startsWith("/compare/") ? comparison : io.github(path)),
        asset: () => assert.fail("Must reject before downloading"),
      }),
      /belong to master/,
    );
  }
  assert.equal(commands.length, 0);
});

test("confirmed publication checks out the release source and repeats without publishing twice", async (t) => {
  const { env, io, commands } = fixture(t);
  const publish = {
    ...env,
    GITHUB_REF: "refs/tags/wiki-v0.4.0",
    GITHUB_SHA: sha,
    WIKI_NPM_PUBLISH: "true",
    WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0",
  };
  await main(publish, io);
  await main(publish, io);
  assert.equal(commands.filter(([command]) => command === "npm").length, 1);
  assert.ok(commands.find(([command]) => command === "npm")[1].includes("--provenance"));
});

test("digest drift, changed release assets, bad source and missing confirmation stop before npm", async (t) => {
  const { env, io, commands } = fixture(t);
  await assert.rejects(main({ ...env, WIKI_NPM_SHA256: "b".repeat(64) }, io), /digest/);
  await assert.rejects(main(env, { ...io, asset: async () => Buffer.from("changed") }));
  await assert.rejects(
    main({ ...env, GITHUB_REF: "refs/tags/wiki-v0.4.0", WIKI_NPM_PUBLISH: "true" }, io),
    /confirmation/,
  );
  const publish = { ...env, WIKI_NPM_PUBLISH: "true", WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0" };
  await assert.rejects(main(publish, io), /release tag/);
  await assert.rejects(main({ ...publish, GITHUB_REF: "refs/tags/wiki-v0.5.0" }, io), /release tag/);
  await assert.rejects(
    main({ ...publish, GITHUB_REF: "refs/tags/wiki-v0.4.0", GITHUB_SHA: "b".repeat(40) }, io),
    /event/,
  );
  await assert.rejects(
    main(
      {
        ...env,
        GITHUB_REF: "refs/tags/wiki-v0.4.0",
        GITHUB_SHA: sha,
        WIKI_NPM_PUBLISH: "true",
        WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0",
      },
      { ...io, run: () => "b".repeat(40) },
    ),
    /checkout/,
  );
  assert.equal(commands.length, 0);
});

function publishingEnv(env, extra = {}) {
  return {
    ...env,
    GITHUB_REF: "refs/tags/wiki-v0.4.0",
    GITHUB_SHA: sha,
    WIKI_NPM_PUBLISH: "true",
    WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0",
    ...extra,
  };
}

test("bootstrap refuses a missing token, a rehearsal and invalid mode before publication", async (t) => {
  const { env, io, commands } = fixture(t);
  await assert.rejects(main(publishingEnv(env, { WIKI_NPM_BOOTSTRAP: "true" }), io), /bootstrap token/);
  await assert.rejects(main({ ...env, WIKI_NPM_BOOTSTRAP: "true", NODE_AUTH_TOKEN: "synthetic" }, io), /publication/);
  await assert.rejects(main(publishingEnv(env, { WIKI_NPM_BOOTSTRAP: "yes" }), io), /bootstrap mode/);
  assert.equal(commands.length, 0);
});

test("OIDC refuses inherited token credentials instead of silently falling back", async (t) => {
  const { env, io, commands } = fixture(t);
  await assert.rejects(main(publishingEnv(env, { NODE_AUTH_TOKEN: "synthetic" }), io), /OIDC/);
  assert.equal(commands.length, 0);
});

test("bootstrap publishes a new package with provenance and retries identical bytes without publishing twice", async (t) => {
  const { env, io, commands } = fixture(t);
  const selected = publishingEnv(env, { WIKI_NPM_BOOTSTRAP: "true", NODE_AUTH_TOKEN: "synthetic" });
  let lookups = 0;
  const first = {
    ...io,
    registryPackageExists: async () => {
      lookups++;
      return false;
    },
  };
  await main(selected, first);
  assert.equal(lookups, 1);
  assert.equal(commands.filter(([command, args]) => command === "npm" && args[0] === "publish").length, 1);
  assert.ok(commands.find(([command, args]) => command === "npm" && args[0] === "publish")[1].includes("--provenance"));
  await main(selected, {
    ...io,
    registryPackageExists: async () => assert.fail("An identical retry needs no bootstrap"),
  });
  assert.equal(commands.filter(([command, args]) => command === "npm" && args[0] === "publish").length, 1);
});

test("bootstrap refuses an existing package and registry failures before invoking npm", async (t) => {
  const { env, io, commands } = fixture(t);
  const selected = publishingEnv(env, { WIKI_NPM_BOOTSTRAP: "true", NODE_AUTH_TOKEN: "synthetic" });
  await assert.rejects(main(selected, { ...io, registryPackageExists: async () => true }), /already exists/);
  await assert.rejects(
    main(selected, {
      ...io,
      registryPackageExists: async () => {
        throw new Error("Registry unavailable");
      },
    }),
    /Registry unavailable/,
  );
  assert.equal(commands.filter(([command, args]) => command === "npm" && args[0] === "publish").length, 0);
});

test("bootstrap rejects a token belonging to another npm account", async (t) => {
  const { env, io, commands } = fixture(t);
  await assert.rejects(
    main(publishingEnv(env, { WIKI_NPM_BOOTSTRAP: "true", NODE_AUTH_TOKEN: "synthetic" }), {
      ...io,
      registryPackageExists: async () => false,
      run: (command, args, options) =>
        command === "npm" && args[0] === "whoami" ? "other-account\n" : io.run(command, args, options),
    }),
    /belong to smkthat/,
  );
  assert.equal(commands.filter(([command, args]) => command === "npm" && args[0] === "publish").length, 0);
});

test("publication waits for registry visibility without publishing twice", async (t) => {
  const { env, io, commands } = fixture(t);
  let reads = 0;
  let waits = 0;
  await main(
    {
      ...env,
      GITHUB_REF: "refs/tags/wiki-v0.4.0",
      GITHUB_SHA: sha,
      WIKI_NPM_PUBLISH: "true",
      WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0",
    },
    {
      ...io,
      registryVersion: async () => ++reads >= 4,
      sleep: async () => {
        waits++;
      },
    },
  );
  assert.equal(waits, 2);
  assert.equal(commands.filter(([command]) => command === "npm").length, 1);
});

test("registry wait expires without republishing and rejects integrity errors immediately", async (t) => {
  for (const mismatch of [false, true]) {
    const { env, io, commands } = fixture(t);
    let reads = 0;
    let waits = 0;
    await assert.rejects(
      main(
        {
          ...env,
          GITHUB_REF: "refs/tags/wiki-v0.4.0",
          GITHUB_SHA: sha,
          WIKI_NPM_PUBLISH: "true",
          WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0",
        },
        {
          ...io,
          registryVersion: async () => {
            if (++reads > 1 && mismatch) throw new Error("integrity mismatch");
            return false;
          },
          sleep: async () => {
            waits++;
          },
        },
      ),
      mismatch ? /integrity mismatch/ : /10 minutes.*Do not republish/,
    );
    assert.equal(waits, mismatch ? 0 : 40);
    assert.equal(commands.filter(([command]) => command === "npm").length, 1);
  }
});

test("slow registry responses consume the visibility wait budget", async (t) => {
  const { env, io, commands } = fixture(t);
  let time = 0;
  let reads = 0;
  await assert.rejects(
    main(
      {
        ...env,
        GITHUB_REF: "refs/tags/wiki-v0.4.0",
        GITHUB_SHA: sha,
        WIKI_NPM_PUBLISH: "true",
        WIKI_NPM_CONFIRM: "kaneo-plugin-wiki@0.4.0",
      },
      {
        ...io,
        now: () => time,
        sleep: async (ms) => {
          time += ms;
        },
        registryVersion: async () => {
          if (++reads > 1) time += 14_000;
          return false;
        },
      },
    ),
    /10 minutes/,
  );
  assert.ok(time <= 615_000);
  assert.ok(reads < 41);
  assert.equal(commands.filter(([command]) => command === "npm").length, 1);
});
