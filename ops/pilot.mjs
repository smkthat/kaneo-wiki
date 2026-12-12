import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";

const base = "http://127.0.0.1:41871";
const password = `pilot-${randomUUID()}-only`;
const nonce = randomUUID().slice(0, 7);
const linkedTitle = "Base LMS release procedure";

function session() {
  const cookies = new Map();
  return async (method, path, body, expected) => {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        origin: base,
        cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; "),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const i = pair.indexOf("=");
      cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const raw = await response.text();
    if (!expected.includes(response.status)) {
      throw new Error(`${method} ${path}: ${response.status} ${raw.slice(0, 300)}`);
    }
    return raw && response.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : undefined;
  };
}

async function user(label) {
  const api = session();
  const email = `wiki-${label}-${nonce}@example.com`;
  await api("POST", "/auth/sign-up/email", { name: `Wiki ${label}`, email, password }, [200]);
  await api("POST", "/auth/sign-in/email", { email, password }, [200]);
  return { api, email };
}

async function project(api, slug, name) {
  const workspace = await api("POST", "/auth/organization/create", { name: `Wiki ${name}`, slug: `${slug}-${nonce}` }, [200, 201]);
  const project = await api("POST", "/project", { workspaceId: workspace.id, name, icon: "Layout", slug }, [200, 201]);
  return { workspace, project };
}

const { api, email } = await user("owner");
const { api: foreignApi, email: viewerEmail } = await user("foreign");
const { workspace, project: p } = await project(api, "lms", "base-lms");
const other = await project(api, "ops", "infra-local");
const projectPath = `/plugins/wiki/projects/${p.id}`;
const pages = `${projectPath}/pages`;
await api("GET", pages, undefined, [404]);
await api("PUT", `/plugins/wiki/workspace/${workspace.id}`, { enabled: true }, [200]);
await api("GET", `/plugins/wiki/projects/${other.project.id}/pages`, undefined, [404]);
await foreignApi("GET", pages, undefined, [403, 404]);
assert.equal((await api("GET", `${projectPath}/access`, undefined, [200])).canWrite, true);

const first = await api("POST", pages, { title: linkedTitle, content: "## Before release\n\n- Check the catalog and sign-in.\n", parentId: null }, [200, 201]);
const page = `${pages}/${first.id}`;
const next = await api("PATCH", page, { title: linkedTitle, content: "## Release\n\nVerified in the test environment.", expectedRevision: first.revision }, [200]);
await api("PATCH", page, { title: "Stale edit", content: "Another user's version", expectedRevision: first.revision }, [409]);
assert.equal((await api("GET", page, undefined, [200])).revision, next.revision);
assert.ok((await api("GET", `${page}/revisions`, undefined, [200])).length >= 2);

const columns = await api("GET", `/column/${p.id}`, undefined, [200, 404]);
const detail = await api("GET", `/project/${p.id}`, undefined, [200]);
const status = (Array.isArray(columns) ? columns[0]?.slug : undefined) ?? detail.columns?.[0]?.slug ?? "to-do";
const task = await api("POST", `/task/${p.id}`, { title: "Verify the Wiki release", description: "Local plugin acceptance testing.", priority: "medium", status }, [200, 201]);
const invited = await api("POST", "/auth/organization/invite-member", {
  organizationId: workspace.id, email: viewerEmail, role: "viewer", projectAccess: "selected", projectIds: [p.id],
}, [200, 201]);
await foreignApi("POST", "/auth/organization/accept-invitation", { invitationId: invited.id }, [200]);
assert.equal((await foreignApi("GET", `${projectPath}/access`, undefined, [200])).canWrite, false);
assert.equal((await foreignApi("GET", page, undefined, [200])).id, first.id);
await foreignApi("PATCH", page, { title: linkedTitle, content: "Viewer", expectedRevision: next.revision }, [403]);
const path = `${projectPath}/tasks/${task.id}/pages`;
await api("PUT", `${path}/${first.id}`, undefined, [200, 204]);
assert.equal((await api("GET", path, undefined, [200]))[0]?.id, first.id);
if (process.env.WIKI_PILOT_FILES === "1") {
  const bytes = Buffer.from("Sample attachment for verification");
  const stored = await api("POST", `${page}/assets`, { filename: "sample.txt", mimeType: "text/plain", base64: bytes.toString("base64") }, [201]);
  const downloadPath = `${page}/assets/${stored.id}/download`;
  const { url } = await api("GET", downloadPath, undefined, [200]);
  const file = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  assert.equal(file.status, 200);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
  const document = await api("GET", page, undefined, [200]);
  await api("PATCH", page, { title: linkedTitle, content: `${document.content}\n\n[Attachment](/api${downloadPath})`, expectedRevision: document.revision }, [200]);
  const archive = await api("POST", `${projectPath}/exports`, { pageId: first.id }, [200, 201]);
  assert.deepEqual(archive.skipped, []);
  const zip = await fetch(archive.url, { headers: { origin: base }, signal: AbortSignal.timeout(10_000) });
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get("access-control-allow-origin"), base);
  assert.equal(Buffer.from(await zip.arrayBuffer()).readUInt32LE(0), 0x04034b50);
  console.log("PASS: Private attachment and ZIP available through a dedicated MinIO account. CORS allows GET from the host origin.");
}
await api("PUT", `/plugins/wiki/workspace/${workspace.id}`, { enabled: false }, [200]);
await api("GET", page, undefined, [404]);
await api("PUT", `/plugins/wiki/workspace/${workspace.id}`, { enabled: true }, [200]);
assert.equal((await api("GET", page, undefined, [200])).title, linkedTitle);

if (process.argv[2]) {
  await writeFile(process.argv[2], JSON.stringify({ email, password, workspaceId: workspace.id, projectId: p.id, pageId: first.id, taskId: task.id }), { mode: 0o600 });
}
console.log("PASS: Workspace opt-in verified across two workspaces. Non-members are denied, Viewers have read-only access, stale revisions return 409, task links work, and data survives disabling the plugin.");
