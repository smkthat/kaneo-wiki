import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { migrationName } from "../../../plugins/wiki/scripts/migration-name.mjs";
import { branchVersion } from "../../release/wiki-release.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const manifest = "plugins/wiki/package.json";
const version = (rev) => JSON.parse(git("show", `${rev}:${manifest}`)).version;
const migrations = (rev) => git("ls-tree", "-rz", `${rev}:plugins/wiki/migrations`).split("\0").filter(Boolean);

const hasWork = () => git("ls-tree", "-z", "HEAD", "--", ".work").length > 0;
const cleanMessage = "Run make prepare-develop and commit the removal of .work/ before merging into develop or master";
const syncBranch = (ref) => ref === "master" || /^sync\/wiki-[1-9]\d*-master$/.test(ref);

function releasedNotes(text, releaseVersion) {
  // Ignore fenced examples when finding ATX headings and reference definitions.
  let fence;
  const markdown = text
    .split("\n")
    .map((line) => {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
          fence = undefined;
        }
        return " ".repeat(line.length);
      }
      if (!marker) return line;
      fence = marker[1];
      return " ".repeat(line.length);
    })
    .join("\n");
  const headings = [...markdown.matchAll(/^ {0,3}##[ \t]+(\S+)[^\n]*$/gm)];
  const matches = headings.filter((heading) => heading[1] === releaseVersion);
  assert.equal(matches.length, 1, "Expected exactly one released changelog section");
  const start = matches[0].index;
  const end = headings[headings.indexOf(matches[0]) + 1]?.index ?? text.length;
  const normalize = (label) => label.trim().replace(/\s+/g, " ").toLowerCase();
  const definitions = new Map();
  const definition = /^ {0,3}\[([^\]\n]+)\]:([^\n]*)$/gm;
  const destination = /^[ \t]*(?:<([^>\n]+)>|([^\s<>]+))(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?[ \t]*$/;
  const entries = [];
  const lineDefinition = new RegExp(definition.source);
  let boundary = true;
  for (const line of markdown.matchAll(/^.*$/gm)) {
    const match = lineDefinition.exec(line[0]);
    if (boundary && match) {
      match.index = line.index;
      entries.push(match);
      boundary = destination.test(match[2]);
    } else boundary = !line[0].trim() || /^ {0,3}#{1,6}(?:[ \t]+|$)/.test(line[0]);
  }
  for (const match of entries) {
    const id = normalize(match[1]);
    const urls = definitions.get(id) ?? new Set();
    // An unsupported continuation or invalid title must not hide a changed URL.
    const parsed = destination.exec(match[2]);
    urls.add(parsed ? (parsed[1] ?? parsed[2]) : null);
    definitions.set(id, urls);
  }
  const blocks = [];
  for (const match of entries) {
    if (!destination.test(match[2])) continue;
    const finish = match.index + match[0].length;
    const lineEnd = finish + (text[finish] === "\n" ? 1 : 0);
    if (blocks.at(-1)?.end === match.index) blocks.at(-1).end = lineEnd;
    else blocks.push({ start: match.index, end: lineEnd });
  }
  const withoutBlocks = (source) => {
    let section = source.slice(start, end);
    for (const block of blocks.toReversed()) {
      if (block.start < start || block.start >= end) continue;
      // Remove one separator belonging to the block, preserving other blank lines.
      const separator = /^[ \t]*\r?\n/.exec(source.slice(block.end))?.[0].length ?? 0;
      const finish = Math.min(end, block.end + separator);
      section = section.slice(0, block.start - start) + section.slice(finish - start);
    }
    return section.trimEnd();
  };
  const section = withoutBlocks(text);
  const linkedText = withoutBlocks(markdown)
    .replace(definition, (line, label, tail) => {
      // A visible definition-like paragraph can contain real links in its tail.
      const urls = definitions.get(normalize(label));
      return urls && !urls.has(null) ? line : tail;
    })
    .trim();
  const references = new Map();
  // Resolve full, collapsed and shortcut references against the whole changelog.
  for (const match of linkedText.matchAll(/\[([^\]\n]+)\](?:\[([^\]\n]*)\])?/g)) {
    if (match[2] === undefined && linkedText[match.index + match[0].length] === "(") continue;
    const id = normalize(match[2] || match[1]);
    const urls = definitions.get(id);
    if (match[2] === undefined && !urls) continue;
    assert(urls?.size, `Missing released changelog reference: ${id}`);
    assert(!urls.has(null), `Invalid released changelog reference: ${id}`);
    assert.equal(urls.size, 1, `Conflicting released changelog reference: ${id}`);
    references.set(id, [...urls][0]);
  }
  return { section, references: [...references].sort(([a], [b]) => a.localeCompare(b, "en")) };
}

export function checkChange(base, head, releaseBranch, target, masterVersion) {
  if (["develop", "master"].includes(target)) assert(!head.hasWork, cleanMessage);
  // git ls-tree includes the file mode and blob ID. Compare bytes as well as order.
  assert(base.sql.length, "Missing base migrations");
  assert.deepEqual(head.sql.slice(0, base.sql.length), base.sql, "Only append new migrations");
  for (const entry of head.sql.slice(base.sql.length)) {
    migrationName(entry.slice(entry.indexOf("\t") + 1));
  }
  const release = branchVersion(releaseBranch);
  if (target === "master") assert(release, "Only release PRs may target master");
  if (release) {
    assert.equal(target, "master", "Release PRs must target master");
    assert.equal(head.version, release, "Branch and manifest versions differ");
    assert(head.version.localeCompare(base.version, "en", { numeric: true }) > 0, "Release version must increase");
  } else if (target === "develop" && syncBranch(releaseBranch) && masterVersion) {
    assert.equal(head.version, masterVersion, "Sync must retain the master version");
    assert(head.version.localeCompare(base.version, "en", { numeric: true }) >= 0, "Refusing a version downgrade");
  } else assert.equal(head.version, base.version, "Change the package version in a release PR");
}

export function codeChanged(paths) {
  return paths.some(
    (path) =>
      !/^(?:docs\/|[^/]+\.md$|\.github\/(?:ISSUE_TEMPLATE\/|PULL_REQUEST_TEMPLATE\.md$|CODEOWNERS$))/.test(path),
  );
}

const noticeInputs = new Set([
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "package.json",
  "LICENSE",
  "plugins/wiki/package.json",
  "plugins/wiki/LICENSE",
  "plugins/wiki/THIRD_PARTY_NOTICES.txt",
  "plugins/wiki/vite.config.ts",
  "plugins/wiki/scripts/build-migrator.mjs",
  "plugins/wiki/scripts/migrate.mjs",
  "plugins/wiki/scripts/install-target.mjs",
  "plugins/wiki/scripts/install-manifest.mjs",
  "plugins/wiki/scripts/license-inputs.mjs",
  "plugins/wiki/scripts/licenses.mjs",
]);

export function noticesChanged(paths) {
  return paths.some(
    (path) =>
      noticeInputs.has(path) ||
      (path.startsWith("vendor/") && !/\/(README|UPSTREAM)\.md$/.test(path)) ||
      path.startsWith("plugins/wiki/scripts/licenses/"),
  );
}

if (import.meta.main && process.argv[2] === "--develop") {
  assert(!hasWork() && !git("ls-files", "-z", "--", ".work"), cleanMessage);
} else if (import.meta.main) {
  const base = process.env.BASE_SHA;
  assert(/^[a-f0-9]{40}$/.test(base));
  const read = (rev) => ({ sql: migrations(rev), version: version(rev) });
  const releaseBranch = process.env.GITHUB_HEAD_REF;
  const pr = process.env.GITHUB_EVENT_PATH
    ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")).pull_request
    : null;
  if (process.env.GITHUB_BASE_REF === "master") {
    assert(
      pr?.base.ref === "master" &&
        pr.head.ref === releaseBranch &&
        pr.head.repo?.full_name === process.env.GITHUB_REPOSITORY &&
        pr.base.repo?.full_name === process.env.GITHUB_REPOSITORY,
      "Release PRs must come from the same repository",
    );
  }
  const sync =
    process.env.GITHUB_BASE_REF === "develop" &&
    syncBranch(releaseBranch) &&
    pr?.head.ref === releaseBranch &&
    pr.base.ref === "develop" &&
    pr.head.repo?.full_name === process.env.GITHUB_REPOSITORY &&
    pr.base.repo?.full_name === process.env.GITHUB_REPOSITORY;
  let masterVersion;
  if (sync) {
    const masterSha = git("rev-parse", "refs/remotes/origin/master").trim();
    const ancestry = spawnSync("git", ["merge-base", "--is-ancestor", masterSha, pr.head.sha]);
    assert.equal(ancestry.status, 0, "Sync must include current master");
    masterVersion = version(masterSha);
    assert.deepEqual(
      releasedNotes(git("show", "HEAD:CHANGELOG.md"), masterVersion),
      releasedNotes(git("show", `${masterSha}:CHANGELOG.md`), masterVersion),
      "Sync must preserve the released changelog section",
    );
  }
  checkChange(
    read(base),
    { ...read("HEAD"), hasWork: hasWork() },
    releaseBranch,
    process.env.GITHUB_BASE_REF,
    masterVersion,
  );
  const paths = git("diff", "--no-renames", "--name-only", "-z", base, "HEAD").split("\0").filter(Boolean);
  appendFileSync(process.env.GITHUB_OUTPUT, `code=${codeChanged(paths)}\nnotices=${noticesChanged(paths)}\n`);
}
