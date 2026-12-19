import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { checkAccess, checkTransfer } from "./check-host-access.mjs";

if (process.env.WIKI_CHECK_HOST !== "1") {
  throw new Error("Run ops/checks/host/check-host.sh to set WIKI_CHECK_HOST=1 for the disposable host.");
}
const base = "http://127.0.0.1:42881";
const nonce = randomUUID().slice(0, 7);
const linkedTitle = "Training release procedure";

function session(apiKey) {
  const cookies = new Map();
  return async (method, path, body, expected) => {
    const response = await fetch(`${base}/api${path}`, {
      method,
      redirect: "error",
      headers: {
        origin: base,
        ...(apiKey
          ? { "x-api-key": apiKey }
          : { cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; ") }),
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
      throw new Error(`${method} ${path} returned HTTP ${response.status}`);
    }
    return raw && response.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : undefined;
  };
}

async function user(label) {
  const api = session();
  const email = `wiki-${label}-${nonce}@example.com`;
  const password = `pilot-${randomUUID()}-only`;
  await api("POST", "/auth/sign-up/email", { name: `Wiki ${label}`, email, password }, [200]);
  await api("POST", "/auth/sign-in/email", { email, password }, [200]);
  return { api, credentials: { email, password } };
}

async function project(api, slug, name) {
  const workspace = await api(
    "POST",
    "/auth/organization/create",
    { name: `Wiki ${name}`, slug: `${slug}-${nonce}` },
    [200, 201],
  );
  const project = await api("POST", "/project", { workspaceId: workspace.id, name, icon: "Layout", slug }, [200, 201]);
  return { workspace, project };
}

const { api, credentials: owner } = await user("owner");
const { api: viewerApi, credentials: viewer } = await user("viewer");
const { api: editorApi, credentials: editor } = await user("editor");
const { workspace, project: p } = await project(api, "lms", "Training");
const other = await project(api, "ops", "infra-local");
const projectPath = `/plugins/wiki/projects/${p.id}`;
const pages = `${projectPath}/pages`;
await api("GET", pages, undefined, [404]);
await api("PUT", `/plugins/wiki/workspace/${workspace.id}`, { enabled: true }, [200]);
await api("GET", `/plugins/wiki/projects/${other.project.id}/pages`, undefined, [404]);
await viewerApi("GET", pages, undefined, [403, 404]);
assert.deepEqual(await api("GET", `${projectPath}/access`, undefined, [200]), { canWrite: true, canRestore: true });

const first = await api(
  "POST",
  pages,
  { title: linkedTitle, content: "## Before release\n\n- Check the catalog and sign-in.\n", parentId: null },
  [200, 201],
);
const page = `${pages}/${first.id}`;
const next = await api(
  "PATCH",
  page,
  { title: linkedTitle, content: "## Release\n\nVerified in the test environment.", expectedRevision: first.revision },
  [200],
);
await api(
  "PATCH",
  page,
  { title: "Stale edit", content: "Another user's version", expectedRevision: first.revision },
  [409],
);
assert.equal((await api("GET", page, undefined, [200])).revision, next.revision);
assert.ok((await api("GET", `${page}/revisions`, undefined, [200])).length >= 2);

const columns = await api("GET", `/column/${p.id}`, undefined, [200, 404]);
const detail = await api("GET", `/project/${p.id}`, undefined, [200]);
const status = (Array.isArray(columns) ? columns[0]?.slug : undefined) ?? detail.columns?.[0]?.slug ?? "to-do";
const task = await api(
  "POST",
  `/task/${p.id}`,
  { title: "Verify the Wiki release", description: "Local plugin acceptance testing.", priority: "medium", status },
  [200, 201],
);
async function invite(client, email, role) {
  const invited = await api(
    "POST",
    "/auth/organization/invite-member",
    {
      organizationId: workspace.id,
      email,
      role,
      projectAccess: "selected",
      projectIds: [p.id],
    },
    [200, 201],
  );
  await client("POST", "/auth/organization/accept-invitation", { invitationId: invited.id }, [200]);
  const access = await client("GET", `${projectPath}/access`, undefined, [200]);
  assert.deepEqual(access, { canWrite: role === "member", canRestore: false });
}
await invite(viewerApi, viewer.email, "viewer");
await invite(editorApi, editor.email, "member");
assert.equal((await viewerApi("GET", page, undefined, [200])).id, first.id);
await viewerApi("PATCH", page, { title: linkedTitle, content: "Viewer", expectedRevision: next.revision }, [403]);
await viewerApi("POST", `${page}/sync/open`, {}, [403]);
await editorApi("POST", `${page}/revisions/${first.revision}/restore`, { expectedRevision: next.revision }, [403]);

const demoTitle = "Course launch checklist";
const demo = await api(
  "POST",
  pages,
  {
    title: demoTitle,
    content: "## Before launch\n\nCheck the course catalog and enrollment flow.",
    parentId: null,
  },
  [201],
);
const demoPath = `${pages}/${demo.id}`;
const content = `## Before launch

Open the **course catalog** as a learner and check the enrollment flow.

- Confirm the start date and time zone.
- Preview the first lesson on a phone.
- Send a test invitation to the review group.

> Keep enrollment closed until the review group can open every lesson.

## Release owners

| Area | Owner | Status |
| --- | --- | --- |
| Course content | Learning team | Approved |
| Enrollment | Support | In review |
| Invitations | Operations | Scheduled |

## Launch day

1. Enable enrollment.
2. Verify the welcome email.
3. Check the first completion report.`;
const edited = await editorApi(
  "PATCH",
  demoPath,
  {
    title: demoTitle,
    content,
    expectedRevision: demo.revision,
  },
  [200],
);
assert.equal(edited.revision, demo.revision + 1);
assert.equal((await viewerApi("GET", demoPath, undefined, [200])).content, content);
const path = `${projectPath}/tasks/${task.id}/pages`;
await api("PUT", `${path}/${first.id}`, undefined, [200, 204]);
assert.equal((await api("GET", path, undefined, [200]))[0]?.id, first.id);
if (process.env.WIKI_PILOT_FILES === "1") {
  function download(url) {
    if (new URL(url).origin !== "http://127.0.0.1:42883") throw new Error("Expected disposable host storage");
    return fetch(url, { headers: { origin: base }, redirect: "error", signal: AbortSignal.timeout(10_000) });
  }
  const bytes = Buffer.from("Sample attachment for verification");
  const stored = await api(
    "POST",
    `${page}/assets`,
    { filename: "sample.txt", mimeType: "text/plain", base64: bytes.toString("base64") },
    [201],
  );
  const downloadPath = `${page}/assets/${stored.id}/download`;
  const { url } = await api("GET", downloadPath, undefined, [200]);
  const file = await download(url);
  assert.equal(file.status, 200);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
  const document = await api("GET", page, undefined, [200]);
  await api(
    "PATCH",
    page,
    {
      title: linkedTitle,
      content: `${document.content}\n\n[Attachment](/api${downloadPath})`,
      expectedRevision: document.revision,
    },
    [200],
  );
  const archive = await api("POST", `${projectPath}/exports`, { pageId: first.id }, [200, 201]);
  assert.deepEqual(archive.skipped, []);
  const zip = await download(archive.url);
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get("access-control-allow-origin"), base);
  assert.equal(Buffer.from(await zip.arrayBuffer()).readUInt32LE(0), 0x04034b50);
  console.log("PASS: Attachment and ZIP downloads verified. CORS allows GET from the host origin.");
}
await api("PUT", `/plugins/wiki/workspace/${workspace.id}`, { enabled: false }, [200]);
await api("GET", page, undefined, [404]);
await api("PUT", `/plugins/wiki/workspace/${workspace.id}`, { enabled: true }, [200]);
assert.equal((await api("GET", page, undefined, [200])).title, linkedTitle);

await checkAccess({ api, viewerApi, session, projectPath, page, task, path, first });
await checkTransfer({ api, other, workspace });

if (process.argv[2]) {
  const fixture = {
    ...owner,
    owner,
    editor,
    viewer,
    workspaceId: workspace.id,
    projectId: p.id,
    pageId: first.id,
    demoPageId: demo.id,
    taskId: task.id,
  };
  await writeFile(process.argv[2], JSON.stringify(fixture), { mode: 0o600, flag: "wx" });
}
console.log(
  "PASS: Workspace opt-in, non-member denial, viewer read access, member editing, admin-only restore, stale revisions, task links and data retention verified.",
);
