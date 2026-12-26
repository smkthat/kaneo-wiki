/** Plan exact host/archive attempts. Only a trusted writer persists a completed scan. */
import assert from "node:assert/strict";
import { commit, controls, inspect, releases, resolveTag, validTag } from "./upstream.mjs";

/** Freeze the tested release independently of the working plugin manifest or npm tags. */
export const profile = Object.freeze({
  name: "linux-both-s3-chromium",
  revision: 2,
  referenceSource: "ed9a40fb66dfc2a756e1023b294033dfd0b57017",
  browserSource: "df24e686b137245fc95bb606f6a77cdcf3cca65e",
  digest: "0e8e63cd76e6d5e0d6cdc6bcc9c8bb34fd619384ce8504a990b4b7c729c22c2a",
  engine: "2.50.0",
  wikiVersion: "0.4.1",
});

/** Bump the revision whenever qualification semantics change. */
export function pairKey(sha, p = profile) {
  return [commit(sha), p.digest, p.name, p.revision].join(":");
}

/** Save a single attempt. Failed reads must not turn a candidate into a known incompatibility. */
async function examine(get, state, release, sha, options) {
  const { now, wiki, report, force, profile: p = profile } = options;
  const key = pairKey(sha, p);
  const old = state.pairs[key];
  if (old?.status === "running" && old.until > now) return;
  if (old && !force && old.status !== "running" && !(old.status === "infra" && now >= old.retryAt)) return;
  let outcome;
  try {
    outcome = await inspect(get, sha, p.engine);
  } catch {
    outcome = { status: "infra", reason: "source-read-failed", retryAt: now + 6 * 3600_000 };
  }
  state.pairs[key] = { ...release, sha, ...p, wiki, report, at: now, attempt: (old?.attempt ?? 0) + 1, ...outcome };
}

/** Validate a full listing before seeding history. Compare each selected tag to its first SHA, even for retries. */
export async function scan(get, previous, options) {
  const { tag, force } = options;
  assert.ok((!tag || validTag(tag)) && (!force || tag), "Retry requires a stable release tag");
  const all = await releases(get);
  const cutoff = all.get("v2.53.0");
  assert.ok(cutoff && (!tag || all.has(tag)), "Missing requested release or historical control");
  const seed = [...all.values()]
    .filter((r) => r.published < cutoff.published)
    .map((r) => r.id)
    .sort((a, b) => a - b);
  const state = structuredClone(previous ?? { schema: 1, seed, refs: {}, pairs: {}, holds: {} });
  const selected = [...all.values()].filter(
    (r) => !state.seed.includes(r.id) || r.tag === tag || state.refs[r.tag] || state.errors?.includes(r.tag),
  );
  state.errors = [];
  for (const record of Object.values(state.pairs)) {
    if (all.get(record.tag)?.id !== record.id) {
      record.status = "hold";
      record.reason = "release-withdrawn-or-replaced";
    }
  }
  for (const release of selected) {
    const name = release.tag;
    let sha;
    try {
      sha = await resolveTag(get, name);
    } catch {
      state.errors.push(name);
      continue;
    }
    const pinned = state.refs[name] ?? controls[name] ?? sha;
    state.refs[name] = pinned;
    if (sha !== pinned || state.holds[name]) {
      state.holds[name] = sha;
      for (const record of Object.values(state.pairs))
        if (record.tag === name) {
          record.status = "hold";
          record.reason = "tag-moved";
        }
      continue;
    }
    await examine(get, state, release, sha, { ...options, force: force && tag === name });
  }
  return state;
}

/** Fixed matrix wording separates source findings from runtime qualification. */
export function summary(state, enabled) {
  const rows = [
    "## Proposed compatibility entries for Wiki " + profile.wikiVersion,
    enabled
      ? "Journal enabled. Waiting pairs require a disposable VM."
      : "Preview only. Persistence disabled. No VM will run.",
    "",
    "| Kaneo tag and SHA | Wiki SHA-256 | Checks | Result | Evidence |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const item of Object.values(state.pairs)) {
    const result =
      { verified: "Tested", incompatible: "Incompatible", infra: "Infrastructure failure" }[item.status] ??
      "Unverified";
    const evidence = [
      item.status,
      item.reason,
      item.version && "engine " + item.version,
      item.api && "API v" + item.api,
      item.arch,
      item.image,
    ]
      .filter(Boolean)
      .join(", ");
    rows.push(
      "| " +
        item.tag +
        " " +
        item.sha +
        " | " +
        item.digest +
        " | " +
        item.name +
        " r" +
        item.revision +
        " | " +
        result +
        " | [" +
        evidence +
        "](" +
        item.report +
        ") |",
    );
  }
  for (const [tag, sha] of Object.entries(state.holds))
    rows.push("", "Hold " + tag + " (changed SHA " + sha + "). Review provenance.");
  for (const tag of state.errors)
    rows.push("", "Infrastructure failure resolving " + tag + ". Retry at the next scan.");
  return rows.join("\n") + "\n";
}

/** Bind each VM result to the current release identity, trusted checkout and unexpired unique lease. */
export async function transition(get, previous, { now, wiki, report }, message) {
  const { tag, sha, nonce, action, arch, image } = message;
  assert.ok(
    validTag(tag) && message.wiki === wiki && typeof nonce === "string" && /^[0-9a-f]{32}$/.test(nonce),
    "Invalid worker request",
  );
  const state = structuredClone(previous);
  const pair = state.pairs[pairKey(sha)];
  assert.ok(pair?.tag === tag && !state.holds[tag] && state.refs[tag] === sha, "Unrecognized release");
  const all = await releases(get);
  assert.ok(all.get(tag)?.id === pair.id && (await resolveTag(get, tag)) === sha, "Release identity changed");
  if (action === "claim") {
    assert.equal(pair.status, "waiting");
    Object.assign(pair, {
      status: "running",
      reason: "vm-lease",
      until: now + 2 * 3600_000,
      nonce,
      wiki,
      report,
      at: now,
    });
    return state;
  }
  assert.ok(
    pair.status === "running" && pair.nonce === nonce && pair.wiki === wiki && pair.until > now,
    "Stale worker result",
  );
  if (action === "verified") {
    assert.ok(
      ["linux/amd64", "linux/arm64"].includes(arch) && typeof image === "string" && /^sha256:[0-9a-f]{64}$/.test(image),
    );
    Object.assign(pair, { arch, image, reason: "both-storage-modes-and-chromium" });
  } else {
    assert.equal(action, "infra");
    Object.assign(pair, { retryAt: now + 6 * 3600_000, reason: "vm-or-check-failed" });
  }
  Object.assign(pair, { status: action, report, at: now });
  return state;
}
