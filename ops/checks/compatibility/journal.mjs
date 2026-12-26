/** GitHub transport and a single-file, fast-forward-only Git journal. */
import assert from "node:assert/strict";
import { commit } from "./upstream.mjs";

export const repository = "smkthat/kaneo-wiki";
const branch = "heads/wiki-compatibility";

/** Use fixed GitHub endpoints. Never retry a write on an ambiguous response. */
export function api(repo, token, transport = fetch) {
  assert.ok([repository, "usekaneo/kaneo"].includes(repo) && token);
  return async (path, method = "GET", body, optional = false) => {
    const response = await transport("https://api.github.com/repos/" + repo + "/" + path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
    });
    if (optional && response.status === 404) return {};
    if (!response.ok)
      throw new Error("GitHub API returned " + response.status + "; retry after the rate limit or service recovers.");
    const length = Number(response.headers.get("content-length"));
    assert.ok(length < 16 * 1024 * 1024, "Oversized GitHub response");
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body ?? []) {
      bytes += chunk.length;
      assert.ok(bytes < 16 * 1024 * 1024, "Oversized GitHub response");
      chunks.push(chunk);
    }
    return {
      data: bytes ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null,
      next: /rel="next"/.test(response.headers.get("link") ?? ""),
    };
  };
}

/** A missing branch starts the journal. Missing or corrupt content on an existing branch fails closed. */
export async function readJournal(request) {
  const { data: head } = await request("git/ref/" + branch, "GET", undefined, true);
  if (!head) return { state: null };
  const parent = commit(head.object.sha);
  const { data } = await request("contents/results.json?ref=" + parent);
  assert.equal(data.encoding, "base64");
  const state = JSON.parse(Buffer.from(data.content, "base64").toString("utf8"));
  assert.ok(
    state.schema === 1 && Array.isArray(state.seed) && state.pairs && state.refs && state.holds,
    "Invalid journal",
  );
  return { state, parent };
}

/** One orphan branch, no checkout. A competing writer cannot fast-forward from another parent. */
export async function saveJournal(request, prior, state) {
  const content = JSON.stringify(state);
  if (content === JSON.stringify(prior.state)) return;
  assert.ok(Buffer.byteLength(content) < 1000000, "Review journal size before saving");
  const { data: tree } = await request("git/trees", "POST", {
    tree: [{ path: "results.json", mode: "100644", type: "blob", content }],
  });
  const { data: created } = await request("git/commits", "POST", {
    message: "ci(wiki): record Kaneo compatibility checks",
    tree: commit(tree.sha),
    parents: prior.parent ? [prior.parent] : [],
  });
  const sha = commit(created.sha);
  if (prior.parent) await request("git/refs/" + branch, "PATCH", { sha, force: false });
  else await request("git/refs", "POST", { sha, ref: "refs/" + branch });
}
