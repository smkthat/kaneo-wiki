import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const pilot = "8ca49fb3e1f0729aa9f06924f21551ef9986a8a9";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

export function branchVersion(branch) {
  // Actions selects candidates case-insensitively. Reject near matches instead of previewing them.
  if (!branch?.toLowerCase().startsWith("release/wiki-")) return null;
  const version = /^release\/wiki-[1-9]\d*-v(.+)$/.exec(branch)?.[1];
  assert(stable.test(version), "Expected release/wiki-<ticket>-vX.Y.Z");
  return version;
}

export function candidate(pr, repo, sha) {
  const version = branchVersion(pr?.head.ref);
  if (!version) return null;
  assert(pr.merged && pr.merge_commit_sha === sha, "PR does not match the pushed commit");
  assert(
    pr.base.ref === "develop" && pr.base.repo.full_name === repo && pr.head.repo?.full_name === repo,
    "Only same-repository releases into develop are allowed",
  );
  assert.equal(pr.merged_by?.login, repo.split("/")[0], "The repository owner must merge the release");
  return version;
}

export function releaseEvent(name, event) {
  return name === "pull_request" && event.action === "closed" && event.pull_request?.merged === true;
}

function confirmMerge(repo, sha, event) {
  const expected = candidate(event.pull_request, repo, sha);
  assert(expected && Number.isSafeInteger(event.number));
  const pr = JSON.parse(execFileSync("gh", ["api", `repos/${repo}/pulls/${event.number}`], { encoding: "utf8" }));
  assert.equal(pr.number, event.number);
  assert.equal(candidate(pr, repo, sha), expected, "GitHub PR differs from the merge event");
  return expected;
}

const compare = (a, b) => a.localeCompare(b, "en", { numeric: true });

export function previousRelease(tags, version) {
  return (
    tags
      .filter((tag) => tag.startsWith("wiki-v") && stable.test(tag.slice(6)) && tag !== `wiki-v${version}`)
      .sort(compare)
      .at(-1) ?? pilot
  );
}

export function prepare({ version, packed, api, previous }, changelog, target) {
  assert(stable.test(version), "Expected a stable version in the plugin manifest");
  assert.equal(packed, version, "Archive and manifest versions differ");
  assert.equal(api, version, "OpenAPI and manifest versions differ");
  const sections = changelog.split(/^## /m).slice(1);
  const pending = sections[0].trim();
  assert(pending.startsWith("Unreleased\n"), "Missing Unreleased section");
  let notes = pending;
  if (target) {
    assert.equal(target, version, "Branch and manifest versions differ");
    assert(stable.test(previous) && compare(version, previous) > 0, "Version must increase");
    assert.equal(pending, "Unreleased\n\n_No pending changes._", "Move pending changes into the release");
    const header = sections[1].split("\n")[0];
    const date = header.split(" - ")[1];
    assert.equal(header, `${version} - ${new Date(date).toISOString().slice(0, 10)}`, "Invalid release heading");
    assert.equal(sections.filter((s) => s.startsWith(`${version} - `)).length, 1, "Duplicate release heading");
    notes = sections[1].slice(header.length).trim();
    const headings = notes.split(/^### +/m).slice(1);
    for (const name of ["Compatibility", "Upgrade", "Rollback"]) {
      const matches = headings.filter((text) => text.split("\n", 1)[0].trim() === name);
      assert.equal(matches.length, 1, `Expected one ${name} heading`);
      const body = matches[0].split("\n").slice(1).join("\n").trim();
      assert(body, `Empty ${name} section`);
      if (name === "Compatibility") assert.match(body, /usekaneo\/kaneo@[\da-f]{40}\b/);
    }
    assert(
      headings.some((text) =>
        /^(Added|Changed|Deprecated|Removed|Fixed|Security|Breaking changes)\b[^\n]*\n\s*\S/.test(text),
      ),
      "Describe at least one change",
    );
  }
  const links = changelog.split("\n").filter((line) => {
    const key = /^\[([^\]]+)\]: https:\/\//.exec(line)?.[1];
    return key && notes.includes(`][${key}]`) && !notes.includes(line);
  });
  return [notes, links.join("\n")].filter(Boolean).join("\n\n");
}

function main() {
  const env = process.env;
  const sha = git("rev-parse", "HEAD");
  const event = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : {};
  const publish = !process.argv.includes("--dry-run") && releaseEvent(env.GITHUB_EVENT_NAME, event);
  if (publish) assert.equal(sha, env.GITHUB_SHA);
  const target = publish
    ? confirmMerge(env.GITHUB_REPOSITORY, sha, event)
    : branchVersion(env.GITHUB_HEAD_REF || git("branch", "--show-current"));

  const manifest = "plugins/wiki/package.json";
  const { version } = JSON.parse(readFileSync(manifest, "utf8"));
  assert(stable.test(version));
  const baseline = previousRelease(git("tag", "--list", "wiki-v*").split("\n"), target);
  const previous = JSON.parse(git("show", `${baseline}:${manifest}`)).version;
  if (baseline !== pilot) assert.equal(baseline, `wiki-v${previous}`, "Previous tag does not match the manifest");
  if (target && env.GITHUB_EVENT_NAME === "pull_request") {
    assert.equal(
      JSON.parse(git("show", `HEAD^1:${manifest}`)).version,
      previous,
      "Bump the previous release version only in the release PR",
    );
  }
  const archive = `kaneo-plugin-wiki-${version}.tgz`;
  const file = `output/wiki-release/${archive}`;
  const member = (name) =>
    execFileSync("tar", ["-xOzf", file, `package/${name}`], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
  const json = (name) => JSON.parse(member(name));
  const css = member("dist/web/index.css");
  assert.match(css, /data:font\/woff2;/, "Missing embedded math fonts");
  assert.doesNotMatch(css, /data:font\/(woff|ttf);/, "Unexpected legacy font formats in the bundle");
  const packed = json("package.json");
  assert.equal(packed.name, "kaneo-plugin-wiki");
  const api = json("dist/openapi.json").info.version;
  const notes = prepare(
    { version, packed: packed.version, api, previous },
    readFileSync("CHANGELOG.md", "utf8"),
    target,
  );
  const checksum = createHash("sha256").update(readFileSync(file)).digest("hex");
  const summary = `Wiki ${version} · ${sha}\n\n${checksum}  ${archive}\n\n${notes}\n`;
  console.log(summary);
  const sums = "output/wiki-release/SHA256SUMS";
  const expected = `${checksum}  ${archive}\n`;
  if (publish || process.argv.includes("--verify")) {
    assert.equal(readFileSync(sums, "utf8"), expected, "The tested archive changed after packing");
  } else {
    writeFileSync(sums, expected);
  }
  writeFileSync("output/wiki-release/notes.md", `${notes}\n\nCommit: ${sha}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, `baseline=${baseline}\narchive=${archive}\n`);
    if (publish) appendFileSync(env.GITHUB_OUTPUT, `release=${target}\n`);
  }
}

if (import.meta.main) main();
