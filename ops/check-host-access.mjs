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
  const tags = projectPath + "/tags";
  const label = {name:"Access fixture",color:"#123456"};
  await reader("POST",tags,label,[403]);
  await editor("POST",tags,label,[403]);
  const labelEditor = await scoped("Edit Wiki assignments", {...read, task:["update"],label:["update"]});
  const labelCreator = await scoped("Create Wiki labels", {...read, task:["update"],label:["create"]});
  const created = await labelCreator("POST", tags, label, [201]);
  const article = {title:"Label permissions",content:"---\ntags: [Access fixture]\n---\nbody",parentId:null};
  await labelCreator("POST",projectPath+"/pages",article,[403]);
  await editor("POST",projectPath+"/pages",article,[403]);
  await labelEditor("POST",projectPath+"/pages",{...article,content:article.content.replace("Access fixture","Missing entry")},[403]);
  const saved=await labelEditor("POST",projectPath+"/pages",article,[201]);
  assert.equal(saved.content,article.content);
  const savedPath = projectPath + "/pages/" + saved.id;
  const sync = savedPath + "/sync";
  const { generation, vector } = await editor("POST", sync + "/open", {}, [200]);
  const input = {
    generation, vector, revision: saved.revision,
    title: { expected: saved.title, value: "Live edit with retained labels" },
  };
  await editor("POST", sync, {
    ...input, labels: { base: "---\ntags: [Access fixture]\n---\n", names: [] },
  }, [403]);
  const denied = await editor("GET", savedPath, undefined, [200]);
  assert.equal(denied.revision, saved.revision);
  assert.equal(denied.title, saved.title);
  assert.equal(denied.content, saved.content);
  const retried = await editor("POST", sync, input, [200]);
  assert.equal(retried.page.revision, saved.revision + 1);
  assert.equal(retried.page.title, input.title.value);
  assert.equal(retried.page.content, saved.content);
  await reader("POST", sync, { generation, vector, revision: retried.page.revision }, [403]);
  console.log("PASS: A denied live label assignment leaves the revision intact; a page editor can retry without labels.");
  const labelPath=tags+"/"+created.id;
  const impact=await labelEditor("GET",labelPath+"/impact",undefined,[200]);
  assert.equal(impact.count,1);
  assert.deepEqual(impact.tag, created);
  await labelEditor("POST",labelPath+"/remove",{confirmation:impact.confirmation},[403]);
  assert.equal((await reader("GET",tags,undefined,[200])).find(row=>row.id===created.id).count,1);
  console.log("PASS: Real restricted keys for directory creation, existing assignments, unknown Markdown names and bulk delete.");
  const project = await api("GET", projectPath.replace("/plugins/wiki/projects/", "/project/"), undefined, [200]);
  const context = "?expectedWorkspaceId=" + encodeURIComponent(project.workspaceId);
  for (const route of [tags, tags + "/access", labelPath + "/impact", projectPath + "/pages", projectPath + "/pages?tags=" + created.id]) {
    const separator = route.includes("?") ? "&" : "?";
    await labelEditor("GET", route + separator + "expectedWorkspaceId=previous", undefined, [404]);
  }
  const related = page + "/related-tasks" + context;
  const reverse = projectPath + "/tasks/" + task.id + "/related-pages" + context;
  assert.deepEqual(await editor("GET", related, undefined, [200]), {items: [], nextOffset: null});
  assert.deepEqual(await reader("POST", page + "/readable-task-ids" + context, {ids:[task.id]}, [200]), []);
  await editor("GET", reverse, undefined, [403]);
  assert.ok((await api("GET", reverse, undefined, [200])).items.some(row=>row.id===first.id && row.manual));
  await api("GET", page + "/related-tasks?expectedWorkspaceId=previous", undefined, [404]);
  const target = await api("POST", "/project", {
    workspaceId: project.workspaceId, name: "Moved relations", icon: "Layout", slug: "moves",
  }, [200, 201]);
  const move = destinationProjectId => api("PUT", "/task/move/" + task.id, { destinationProjectId }, [200]);
  const pinnedRevision = (await api("GET", page, undefined, [200])).revision;
  await move(target.id);
  assert.deepEqual((await api("GET", related, undefined, [200])).items, []);
  await api("GET", reverse, undefined, [403, 404]);
  await move(project.id);
  assert.ok((await api("GET", related, undefined, [200])).items.some(row => row.manual && row.taskId === task.id));
  assert.ok((await api("GET", reverse, undefined, [200])).items.some(row => row.id === first.id && row.manual));
  assert.equal((await api("GET", page, undefined, [200])).revision, pinnedRevision);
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
  for (const route of [path, root + "/access"]) {
    await api("GET", route + "?expectedWorkspaceId=" + encodeURIComponent(fromWorkspaceId), undefined, [404]);
    await api("GET", route + "?expectedWorkspaceId=" + encodeURIComponent(toWorkspaceId), undefined, [200]);
  }
  console.log("PASS: Explicit project handoff, destination isolation, single use and page recovery.");
}
