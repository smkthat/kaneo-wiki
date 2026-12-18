import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerLabelMergeTests({ call, root, pool }: DatabaseFixture) {
  async function manualPage(labelsFirst: boolean) {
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

    async function verifyMerge() {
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
    }
    const initial = await write(labelsFirst);
    return { path, write, initial, version, verifyMerge };
  }

  it("merges manual label and version edits when labels arrive first", async () => {
    const page = await manualPage(true);
    expect(page.initial.status).toBe(200);
    await page.verifyMerge();
  });

  it("rejects unauthorized labels after a version edit, then merges an authorized retry", async () => {
    const page = await manualPage(false);
    expect(page.initial.status).toBe(200);
    expect((await page.write(true, "update")).status).toBe(403);
    expect(await (await call(page.path)).json()).toMatchObject({ revision: 2, content: page.version });
    await page.verifyMerge();
  });

  async function agreedPage({ value, versionFirst }: { value: string; versionFirst: boolean }) {
    const title = "Agreed labels";
    const assigned = value === "[qa]";
    const prior = assigned ? "[QA]" : "[A]";
    const base = "\ufeff---\r\n# shared\r\ntags: " + prior + "\r\nversion: 1\r\n---\r\nBody\r\n";
    const labels = base.replace(prior, value);
    const both = labels.replace("version: 1", "version: 2");
    const edits: [string, string] = versionFirst ? [both, labels] : [labels, both];
    const { id } = await (await call(root, "POST", { title, content: base })).json();
    const path = root + "/" + id;

    const revision = versionFirst ? 2 : 3;
    const verifyEdits = async (apply: (index: 0 | 1, key?: string) => ReturnType<typeof call>) => {
      expect((await apply(0, "update")).status).toBe(403);
      expect(await (await call(path)).json()).toMatchObject({ revision: 1, content: base });
      expect((await apply(0)).status).toBe(200);
      // An editor without assignment access can keep the already published labels.
      expect((await apply(1, "update")).status).toBe(200);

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
    };
    return { title, path, base, both, edits, revision, verifyEdits };
  }

  it.each([
    { value: "[qa]", versionFirst: false },
    { value: "[]", versionFirst: true },
  ])("accepts independent edits via PATCH and checks retries ($value, version first: $versionFirst)", async (input) => {
    const { path, title, edits, base, both, revision, verifyEdits } = await agreedPage(input);
    const patch = (content: string, user?: string, key?: string) =>
      call(path, "PATCH", { title, content, expectedRevision: 1 }, user, key);
    await verifyEdits((i, key) => patch(edits[i], "author-" + i, key));
    expect((await patch(both, "reader")).status).toBe(403);
    expect((await patch(base)).status).toBe(409);
    expect((await patch(both)).status).toBe(200);
    expect(await (await call(path + "/revisions")).json()).toHaveLength(revision);
  });

  it.each([
    { value: "[qa]", versionFirst: true },
    { value: "null", versionFirst: false },
  ])(
    "accepts independent edits via review and clears pending suggestions ($value, version first: $versionFirst)",
    async (input) => {
      const { path, edits, revision, verifyEdits } = await agreedPage(input);
      const ids: string[] = [];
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
        expect(response.status).toBe(201);
        ids.push((await response.json()).id);
      }

      expect(ids).toHaveLength(2);
      await verifyEdits((i, key) =>
        call(
          path + "/review/decisions",
          "POST",
          {
            decision: "accept",
            ids: [ids[i]],
            expectedRevision: 1 + i,
          },
          "reviewer",
          key,
        ),
      );
      expect(await (await call(path + "/revisions")).json()).toHaveLength(revision);
      expect(await (await call(path + "/review/summary")).json()).toMatchObject({ pending: 0, revision });
    },
  );
}
