/** Pull one waiting pair from the approved journal. Keep Actions credentials on the trusted dispatcher. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { api, readJournal, repository } from "./journal.mjs";
import { pairKey, profile } from "./monitor.mjs";
import { commit, validTag } from "./upstream.mjs";

/** Talk only to the operator's pinned local guest. No agent, terminal, user config, environment or port forwarding. */
function ssh(input) {
  const probe = input.startsWith("probe ");
  const result = spawnSync(
    "ssh",
    [
      "-F",
      "/dev/null",
      "-a",
      "-x",
      "-T",
      "-o",
      "BatchMode=yes",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "ClearAllForwardings=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      "UserKnownHostsFile=~/.ssh/wiki-compatibility_known_hosts",
      "-i",
      process.env.HOME + "/.ssh/wiki-compatibility",
      "-o",
      "ConnectTimeout=10",
      "-p",
      "42222",
      "wiki-check@127.0.0.1",
      "cd /opt/kaneo-wiki && env -i HOME=/home/wiki-check PATH=/usr/local/bin:/usr/bin:/bin bash ops/checks/compatibility/guest.sh",
    ],
    {
      input,
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin" },
      maxBuffer: 4096,
      timeout: probe ? 30000 : 90 * 60000,
      killSignal: "SIGKILL",
    },
  );
  return result.status === 0 ? result.stdout : null;
}

/** Confirm an exact state transition through the journal before running work or reporting success. */
async function submit(request, wait, message) {
  await request("actions/workflows/compatibility.yml/dispatches", "POST", {
    ref: "develop",
    inputs: { worker: JSON.stringify(message) },
  });
  for (let retry = 0; retry < 60; retry++) {
    await wait(10000);
    const { state } = await readJournal(request);
    assert.ok(!state.holds[message.tag], "Release held for provenance review");
    const pair = state.pairs[pairKey(message.sha)];
    assert.equal(pair?.attempt, message.attempt, "Journal attempt changed");
    if (pair.nonce !== message.nonce) continue;
    if (message.action === "claim") {
      assert.ok(pair.status === "running" && pair.until > Date.now() + 90 * 60000 && pair.wiki === message.wiki);
      return;
    }
    if (pair.status === message.action) return;
  }
  throw new Error("Unconfirmed journal transition");
}

/** A missing guest never claims a lease. Reject any extra bytes returned by candidate code. */
export async function dispatch({ wiki, request, guest = ssh, wait = sleep }) {
  assert.equal((await request("git/ref/heads/develop")).data.object.sha, commit(wiki));
  const { state } = await readJournal(request);
  const entry = Object.entries(state?.pairs ?? {}).find(
    ([key, pair]) =>
      pair.status === "waiting" &&
      key === pairKey(pair.sha) &&
      validTag(pair.tag) &&
      !state.holds[pair.tag] &&
      !state.errors.includes(pair.tag) &&
      pair.digest === profile.digest &&
      pair.revision === profile.revision &&
      pair.name === profile.name,
  );
  if (!entry) return "idle";
  if (guest("probe " + wiki + "\n") !== "ready\n") return "waiting";
  const { tag, sha, attempt } = entry[1];
  assert.ok(Number.isSafeInteger(attempt) && attempt > 0, "Invalid queued attempt");
  const job = { tag, sha, attempt, wiki, nonce: randomBytes(16).toString("hex") };
  await submit(request, wait, { ...job, action: "claim" });
  const output = guest([tag, sha, wiki].join(" ") + "\n");
  const receipt = output?.match(/^(linux\/(?:arm64|amd64)) (sha256:[0-9a-f]{64})\n$/);
  const result = receipt ? { action: "verified", arch: receipt[1], image: receipt[2] } : { action: "infra" };
  await submit(request, wait, { ...job, ...result });
  return result.action;
}

if (import.meta.main) {
  try {
    assert.ok(!process.env.GITHUB_ACTIONS && process.env.WIKI_DISPOSABLE_VM === "enabled");
    const wiki = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    assert.equal(execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" }), "");
    const result = await dispatch({ wiki, request: api(repository, process.env.WIKI_DISPATCH_TOKEN) });
    console.log(result);
    if (result === "infra") process.exitCode = 1;
  } catch {
    console.error("Dispatcher stopped. Verify the approved checkout, VM, authorization and journal before retrying.");
    process.exitCode = 1;
  }
}
