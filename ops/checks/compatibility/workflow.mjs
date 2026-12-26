/** Trusted GitHub Actions entry. No installation, build, candidate checkout or execution. */
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { api, readJournal, repository, saveJournal } from "./journal.mjs";
import { ReleaseHold, scan, summary, transition } from "./monitor.mjs";
import { commit } from "./upstream.mjs";

/** Recheck workflow provenance and pin the approved Wiki checkout before touching the journal. */
export async function run(env, transport) {
  const manual = env.GITHUB_EVENT_NAME === "workflow_dispatch";
  const enabled = env.WIKI_LEDGER === "true";
  assert.ok(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === "refs/heads/develop");
  assert.ok(manual ? env.GITHUB_ACTOR === "smkthat" : env.GITHUB_EVENT_NAME === "schedule");
  const request = api(repository, env.GITHUB_TOKEN, transport);
  const upstream = api("usekaneo/kaneo", env.GITHUB_TOKEN, transport);
  const wiki = commit(env.GITHUB_SHA);
  assert.equal((await request("git/ref/heads/develop")).data.object.sha, wiki, "Run the current develop workflow");
  assert.match(env.GITHUB_RUN_ID, /^\d+$/);
  const options = {
    now: Date.now(),
    wiki,
    report: "https://github.com/" + repository + "/actions/runs/" + env.GITHUB_RUN_ID,
    tag: env.WIKI_TAG,
    force: env.WIKI_FORCE === "true",
  };
  const worker = env.WIKI_WORKER;
  assert.ok(manual || !(worker || options.tag || options.force));
  assert.ok(!worker || (enabled && !options.tag && !options.force && worker.length <= 1024));
  const prior = enabled ? await readJournal(request) : { state: null };
  let state;
  try {
    state = worker
      ? await transition(upstream, prior.state, options, JSON.parse(worker))
      : await scan(upstream, prior.state, options);
  } catch (error) {
    if (enabled && error instanceof ReleaseHold) await saveJournal(request, prior, error.state);
    throw error;
  }
  if (enabled) await saveJournal(request, prior, state);
  return summary(state, enabled);
}

if (import.meta.main) {
  try {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, await run(process.env));
  } catch (error) {
    const reason =
      error instanceof ReleaseHold || (error instanceof Error && /^GitHub API returned \d+;/.test(error.message))
        ? error.message
        : "Check workflow inputs, release metadata and journal integrity.";
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, "Compatibility check incomplete. " + reason + "\n");
    process.exitCode = 1;
  }
}
