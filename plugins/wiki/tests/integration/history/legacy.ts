import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerLegacyHistoryTests({ call, taskProjects, root, make, pool, schema, dsn }: DatabaseFixture) {
  it("allows an editor to save and an administrator to restore the previous revision", async () => {
    const { id } = await make("Access");
    const path = `${root}/${id}`;
    const edit = await call(
      path,
      "PATCH",
      {
        title: "Edited",
        content: "Published by an editor",
        expectedRevision: 1,
      },
      "editor",
    );
    expect(edit.status).toBe(200);
    expect(await edit.json()).toMatchObject({
      authorId: "editor",
      revision: 2,
    });
    const restore = `${path}/revisions/1/restore`;
    const input = { expectedRevision: 2 };
    expect((await call(restore, "POST", input, "editor")).status).toBe(403);
    expect(await (await call(path, "GET", undefined, "reader")).json()).toMatchObject({ title: "Edited", revision: 2 });
    expect(await (await call(restore, "POST", input)).json()).toMatchObject({
      title: "Access",
      revision: 3,
    });
  });

  it("backfills only the known head and preserves materials on a legacy restore", async () => {
    taskProjects.set("old-task", "p1");
    const page = `${root}/legacy`;
    const history = async () => (await call(`${page}/revisions`)).json();
    const [head, previous] = await history();
    expect(previous.materials).toBeNull();
    expect(head.materials).toEqual({
      assets: [{ id: "file", filename: "file.txt", size: 0, mimeType: "text/plain" }],
      taskIds: ["old-task"],
      unavailableTasks: 0,
      documents: [{ id: "guide", title: "Guide", url: "/guide" }],
    });
    const restore = await call(`${page}/revisions/1/restore`, "POST", {
      expectedRevision: 2,
    });
    expect(await restore.json()).toMatchObject({
      revision: 3,
      title: "Earlier",
      content: "Old text",
    });
    expect((await history())[0]).toMatchObject({
      restoredFrom: 1,
      materials: head.materials,
    });
    expect((await call(`${page}/assets/file/download?revision=1`)).status).toBe(404);
  });

  it("replays the legacy importer without duplicating history or inventing earlier materials", async () => {
    assert.isDefined(dsn, "Missing test database");
    const folder = await mkdtemp(join(tmpdir(), "wiki-material-import-"));
    const snapshot = join(folder, "snapshot.json");
    const manifest = join(folder, "manifest.json");
    const stamp = "2026-01-02T03:04:05.000Z";
    const projectId = "p1",
      workspaceId = "w1";
    const body = {
      page_id: "imported",
      title: "Import",
      content: "Imported",
      author_id: null,
      revision: 2,
    };
    const url = new URL(dsn);
    url.searchParams.set("options", `-c search_path=${schema}`);
    taskProjects.set("imported-task", projectId);
    try {
      await writeFile(
        snapshot,
        JSON.stringify({
          format: 1,
          pages: [
            {
              ...body,
              id: body.page_id,
              workspace_id: workspaceId,
              project_id: projectId,
              parent_id: null,
              position: 0,
              updated_at: stamp,
              deleted_at: null,
              deletion_group_id: null,
            },
          ],
          revisions: [
            { ...body, revision: 1, content: "Previous", created_at: stamp },
            { ...body, created_at: stamp },
          ],
          links: [{ page_id: body.page_id, task_id: "imported-task" }],
          assets: [],
        }),
      );
      await writeFile(
        manifest,
        JSON.stringify({
          projects: [{ projectId, workspaceId }],
          tasks: [
            { id: "imported-task", projectId },
            { id: "extra-task", projectId },
          ],
        }),
      );
      const apply = () =>
        execFileSync(
          process.execPath,
          [
            fileURLToPath(new URL("../../../scripts/import-legacy.mjs", import.meta.url)),
            snapshot,
            manifest,
            "--apply",
          ],
          {
            env: { ...process.env, WIKI_DATABASE_URL: url.toString() },
            timeout: 10000,
            stdio: "pipe",
          },
        );
      apply();
      apply();
      const changed = JSON.parse(await readFile(snapshot, "utf8"));
      changed.links.push({ page_id: body.page_id, task_id: "extra-task" });
      await writeFile(snapshot, JSON.stringify(changed));
      expect(apply).toThrow("Import would change the materials of an existing revision");
      expect((await pool.query("SELECT task_id FROM wiki_page_task WHERE page_id='imported'")).rows).toEqual([
        { task_id: "imported-task" },
      ]);
      const rows = await (await call(`${root}/imported/revisions`)).json();
      expect(rows).toMatchObject([
        { revision: 2, materials: { taskIds: ["imported-task"] } },
        { revision: 1, materials: null },
      ]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
}
