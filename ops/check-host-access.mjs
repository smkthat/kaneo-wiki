import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// These fixtures must never run on an operator's database.
function postgres(command, args, input) {
  assert.match(process.env.COMPOSE_PROJECT_NAME ?? "", /^wiki-check-[0-9a-f]{12}$/);
  assert.equal(process.env.COMPOSE_FILE, `${process.cwd()}/ops/compose.check.yml`);
  return execFileSync("docker", [
    "compose", "exec", "-T", "postgres", command, "-U", "kaneo", ...args,
  ], { input });
}

export async function checkAccess({ api, session, projectPath, page, task, path, first }) {
  // The host UI creates an account key. Narrow only this new fixture's
  // permissions in the disposable database, then exercise the real guards.
  async function scoped(name, permissions) {
    const { id, key } = await api("POST", "/auth/api-key/create", { name }, [200, 201]);
    assert.ok(id && key);
    const changed = postgres("psql", [
      "-XAtq", "-v", "ON_ERROR_STOP=1", "-v", `id=${id}`, "-v", `scopes=${JSON.stringify(permissions)}`,
    ], "UPDATE apikey SET permissions=:'scopes' WHERE id=:'id' RETURNING 1;");
    assert.equal(changed.toString().trim(), "1");
    return session(key);
  }

  const read = { project: ["read"] };
  const editor = await scoped("Update without task read", { ...read, task: ["update"] });
  const reader = await scoped("Read only", read);
  const admin = await scoped("Restore without task read", { ...read, workspace: ["manage_settings"] });
  const access = `${projectPath}/access`;
  assert.deepEqual(await reader("GET", access, undefined, [200]), { canWrite: false, canRestore: false });
  assert.deepEqual(await editor("GET", access, undefined, [200]), { canWrite: true, canRestore: false });
  assert.deepEqual(await admin("GET", access, undefined, [200]), { canWrite: false, canRestore: true });
  await editor("GET", path, undefined, [403]);
  await editor("DELETE", `${path}/${first.id}`, undefined, [403]);
  await editor("PUT", `${path}/${first.id}`, undefined, [403]);
  assert.deepEqual(await editor("GET", `${page}/tasks`, undefined, [200]), []);
  const [head] = await admin("GET", `${page}/revisions`, undefined, [200]);
  assert.deepEqual(head.materials.taskIds, []);
  assert.equal(head.materials.unavailableTasks, 1);
  const restore = `${page}/revisions/${first.revision}/restore`;
  await editor("POST", restore, { expectedRevision: head.revision }, [403]);
  await admin("POST", restore, { expectedRevision: head.revision }, [200]);
  assert.deepEqual(await api("GET", `${page}/tasks`, undefined, [200]), [{ taskId: task.id }]);
  await api("POST", `${page}/sync/open`, { extra: "x".repeat(1024) }, [413]);
  console.log("PASS: Real key scopes, filtered history, protected task links, restore and JSON limits.");
}

export async function checkTransfer({ api, other, workspace }) {
  const fromWorkspaceId = other.workspace.id;
  const toWorkspaceId = workspace.id;
  const id = other.project.id;
  const root = `/plugins/wiki/projects/${id}`;
  const pair = { fromWorkspaceId, toWorkspaceId };
  await api("PUT", `/plugins/wiki/workspace/${fromWorkspaceId}`, { enabled: true }, [200]);
  const page = await api("POST", `${root}/pages`, {
    title: "Transfer fixture", content: "Check history", parentId: null,
  }, [201]);
  const preview = await api("POST", `${root}/transfer/approve`, { ...pair, dryRun: true }, [200]);
  assert.equal(preview.pages, 1);
  const backup = postgres("pg_dump", ["-Fc", "wiki"]);
  assert.equal(backup.subarray(0, 5).toString(), "PGDMP");
  const { ticket } = await api("POST", `${root}/transfer/approve`, { ...pair, backupVerified: true }, [200]);
  await api("PUT", `/project/${id}/move`, { workspaceId: toWorkspaceId }, [200]);
  const path = `${root}/pages/${page.id}`;
  await api("GET", path, undefined, [404]);
  // The same person has access to both workspaces. A stale browser must
  // still be unable to publish its draft to the new audience.
  await api("POST", `${root}/pages?expectedWorkspaceId=${encodeURIComponent(fromWorkspaceId)}`, {
    title: "Stale draft", content: "From another workspace", parentId: null,
  }, [404]);
  const accept = `${root}/transfer/accept`;
  await api("POST", accept, { ...pair, ticket, dryRun: true }, [200]);
  await api("POST", accept, { ...pair, ticket }, [200]);
  await api("POST", accept, { ...pair, ticket }, [409]);
  assert.equal((await api("GET", path, undefined, [200])).content, "Check history");
  console.log("PASS: Explicit project handoff, destination isolation, single use and page recovery.");
}
