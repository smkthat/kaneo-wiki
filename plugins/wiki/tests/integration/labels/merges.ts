import { assert, expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerLabelMergeTests({ call, root, pool }: DatabaseFixture) {
  it.each([false, true])(
    "merges manual label and version edits in either order (labels first: %s)",
    async (labelsFirst) => {
      const title = "Shared manual page";
      const base = "\ufeff---\r\n# Keep this\r\nversion: '1'\r\ntags: [Manual]\r\n---\r\nBody\r\n";
      const name = labelsFirst ? "Violet manual" : "Orange manual";
      const labels = base.replace("[Manual]", "['" + name + "']");
      const version = base.replace("'1'", "'2'").replace("Body", "Different body");
      const { id } = await (await call(root, "POST", { title, content: base })).json();
      const path = root + "/" + id;
      const write = (isLabels: boolean, key?: string) =>
        call(
          path,
          "PATCH",
          {
            title: isLabels ? title : "Renamed",
            content: isLabels ? labels : version,
            tagColors: isLabels ? [{ name, color: "#345678" }] : undefined,
            expectedRevision: 1,
          },
          isLabels ? "label-author" : "version-author",
          key,
        );
      expect((await write(labelsFirst)).status).toBe(200);
      if (!labelsFirst) {
        assert.strictEqual((await write(true, "update")).status, 403);
        assert.include(await (await call(path)).json(), { revision: 2, content: version });
      }
      const saved = await write(!labelsFirst);
      expect(saved.status).toBe(200);
      const merged = version.replace("[Manual]", "['" + name + "']");
      expect(await saved.json()).toMatchObject({
        revision: 3,
        title: "Renamed",
        content: merged,
      });
      const directory = await (await call("/projects/p1/tags")).json();
      expect(directory.find((tag: { name: string }) => tag.name === name)).toMatchObject({ color: "#345678" });
      for (const content of [base, base.replace("[Manual]", "[Other manual]"), base.replace("'1'", "'3'")]) {
        expect((await call(path, "PATCH", { title, content, expectedRevision: 1 })).status).toBe(409);
      }
      expect(await (await call(path)).json()).toMatchObject({
        revision: 3,
        content: merged,
      });
    },
  );
  it.each([
    { value: "[qa]", versionFirst: false, review: false },
    { value: "[qa]", versionFirst: true, review: true },
    { value: "[]", versionFirst: true, review: false },
    { value: "null", versionFirst: false, review: true },
  ])(
    "accepts the same label edit with an independent version ($value, version first: $versionFirst, review: $review)",
    async ({ value, versionFirst, review }) => {
      const title = "Agreed labels";
      const assigned = value === "[qa]";
      const prior = assigned ? "[QA]" : "[A]";
      const base = "\ufeff---\r\n# shared\r\ntags: " + prior + "\r\nversion: 1\r\n---\r\nBody\r\n";
      const labels = base.replace(prior, value);
      const both = labels.replace("version: 1", "version: 2");
      const edits = versionFirst ? [both, labels] : [labels, both];
      const { id } = await (await call(root, "POST", { title, content: base })).json();
      const path = root + "/" + id;
      const ids: string[] = [];
      if (review) {
        for (const [i, content] of edits.entries()) {
          const response = await call(
            path + "/review/suggestions",
            "POST",
            {
              baseRevision: 1,
              content,
            },
            "author-" + i,
          );
          assert.strictEqual(response.status, 201);
          ids.push((await response.json()).id);
        }
      }
      const apply = (i: number, key?: string) =>
        review
          ? call(
              path + "/review/decisions",
              "POST",
              {
                decision: "accept",
                ids: [ids[i]],
                expectedRevision: 1 + i,
              },
              "reviewer",
              key,
            )
          : call(path, "PATCH", { title, content: edits[i], expectedRevision: 1 }, "author-" + i, key);
      expect((await apply(0, "update")).status).toBe(403);
      expect(await (await call(path)).json()).toMatchObject({ revision: 1, content: base });
      expect((await apply(0)).status).toBe(200);
      // An editor without assignment access can keep the already published labels.
      expect((await apply(1, "update")).status).toBe(200);
      const revision = versionFirst ? 2 : 3;
      const published = both.replace("tags: " + value + "\r\n", assigned ? 'tags: ["QA"]\r\n' : "");
      const assignments = await pool.query(
        "SELECT t.name FROM wiki_page_tag pt JOIN wiki_tag t ON t.id=pt.tag_id WHERE pt.page_id=$1 ORDER BY pt.position",
        [id],
      );
      expect(assignments.rows).toEqual(assigned ? [{ name: "QA" }] : []);
      expect(await (await call(path)).json()).toMatchObject({
        content: published,
        revision,
      });
      if (!review) {
        const retry = (content: string, user?: string) =>
          call(path, "PATCH", { title, content, expectedRevision: 1 }, user);
        assert.strictEqual((await retry(both, "reader")).status, 403);
        assert.strictEqual((await retry(base)).status, 409);
        assert.strictEqual((await retry(both)).status, 200);
      }
      expect(await (await call(path + "/revisions")).json()).toHaveLength(revision);
      if (review) assert.include(await (await call(path + "/review/summary")).json(), { pending: 0, revision });
    },
  );
}
