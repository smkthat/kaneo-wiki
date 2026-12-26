/** Check import planning, revision consistency and rewriting of managed asset links. */
import { splitWikiSource } from "../src/domain/source-body.js";
import { assert, expect, test } from "vitest";
import { planImport } from "../scripts/plan-import.mjs";
import { rewriteAssetLinks } from "../scripts/import-objects.mjs";

const stamp = "2026-01-02T03:04:05.000Z";
const projectId = "project-a";
const workspaceId = "workspace-a";
const root = {
  id: "root",
  workspace_id: workspaceId,
  project_id: projectId,
  parent_id: null,
  title: "Release procedure",
  revision: 1,
  content: "[File](/api/wiki/assets/document)",
  author_id: null,
  updated_at: stamp,
  position: 0,
  deleted_at: stamp,
  deletion_group_id: "old-group",
};

const manifest = { projects: [{ workspaceId, projectId }], tasks: [{ id: "task-a", projectId }] };

test("preserves IDs, order, the trash group, and links in the allowed project", () => {
  const child = { ...root, id: "child", parent_id: root.id, position: 1 };
  const plan = planImport(
    {
      format: 1,
      pages: [child, root, { ...root, id: "general", project_id: null }],
      revisions: [{ ...root, page_id: root.id, created_at: stamp }],
      links: [
        { page_id: root.id, task_id: "task-a" },
        { page_id: root.id, task_id: "task-other" },
      ],
      assets: [
        {
          id: "document",
          page_id: root.id,
          published_object_key: "old/key",
          filename: "doc.txt",
          mime_type: "text/plain",
          size: 2,
        },
      ],
    },
    manifest,
  );

  expect(plan.pages.map((page: { id: string }) => page.id)).toEqual([root.id, child.id]);
  expect(plan.pages.map((page: { deletion_root_id: string }) => page.deletion_root_id)).toEqual([root.id, root.id]);
  expect(plan.skipped.workspacePages).toEqual(["general"]);
  expect(plan.links).toHaveLength(1);
  expect(plan.skipped.taskLinks).toEqual([{ pageId: root.id, taskId: "task-other" }]);
  rewriteAssetLinks(plan, plan.assets, splitWikiSource);
  expect(plan.pages[0].content).toContain("/api/plugins/wiki/projects/project-a/pages/root/assets/document/download");
  const [revision] = plan.revisions;
  assert.isDefined(revision, "Missing imported revision");
  expect(revision.content).toBe(plan.pages[0].content);
});

test("rejects a cycle in the page tree before writing to PostgreSQL", () => {
  const plan = {
    format: 1,
    pages: [
      { ...root, parent_id: "child" },
      { ...root, id: "child", parent_id: root.id },
    ],
    revisions: [],
    links: [],
    assets: [],
  };
  expect(() => planImport(plan, manifest)).toThrow("Cycle in the Wiki tree");
});

test("rewrites managed links and preserves code examples", () => {
  const content = [
    "[Attachment][doc]",
    "",
    "[doc]: /api/wiki/assets/document",
    "",
    "[Résumé](/dashboard/workspace/workspace-a/wiki/root)",
    "",
    "[Other site](https://elsewhere.test/api/wiki/assets/document)",
    "",
    "```md",
    "[Example](/api/wiki/assets/document)",
    "```",
  ].join("\n");
  const plan = { pages: [{ ...root, content }], revisions: [] };
  rewriteAssetLinks(plan, [{ page_id: root.id, project_id: projectId, id: "document" }], splitWikiSource);
  const [rewritten] = plan.pages;
  assert.isDefined(rewritten, "Missing rewritten page");
  expect(rewritten.content).toContain(
    "[doc]: /api/plugins/wiki/projects/project-a/pages/root/assets/document/download",
  );
  expect(rewritten.content).toContain(
    "[Résumé](/dashboard/workspace/workspace-a/plugin/wiki/docs#project=project-a&page=root)",
  );
  expect(rewritten.content).toContain("https://elsewhere.test/api/wiki/assets/document");
  expect(rewritten.content).toContain("[Example](/api/wiki/assets/document)");
});

test.each([{ revision: 1, title: "Mismatch" }, { revision: 1, content: "Mismatch" }, { revision: 2 }])(
  "rejects incoherent imported history before staging objects: %j",
  (change) => {
    const snapshot = {
      format: 1,
      pages: [root],
      links: [],
      assets: [],
      revisions: [{ ...root, page_id: root.id, created_at: stamp, ...change }],
    };
    expect(() => planImport(snapshot, manifest)).toThrow("Inconsistent revision history");
  },
);
