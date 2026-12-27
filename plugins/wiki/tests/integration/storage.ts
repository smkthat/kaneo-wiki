import { assert, expect, it } from "vitest";
import { assetPath } from "../../src/domain/assets.js";
import { runCleanup, uploadAsset } from "../../src/server/storage/assets.js";
import { createObjects } from "../../src/server/storage/objects.js";
import { splitWikiSource } from "../../src/domain/source-body.js";
import type { DatabaseFixture } from "./database.js";

export function registerStorageTests({ call, root, make, pool, options }: DatabaseFixture) {
  it.skipIf(!options)(
    "exports owned assets in mixed v2 source without rewriting source or disclosing another page",
    async () => {
      const { id } = await make("Compact export");
      const other = await make("Foreign export");
      async function upload(pageId: string, value: string) {
        const response = await call(`${root}/${pageId}/assets`, "POST", {
          filename: "fixture.txt",
          mimeType: "text/plain",
          base64: Buffer.from(value).toString("base64"),
        });
        expect(response.status).toBe(201);
        return (await response.json()).id as string;
      }
      const owned = assetPath("p1", id, await upload(id, "Owned compact bytes"));
      const foreign = assetPath("p1", other.id, await upload(other.id, "Foreign compact bytes"));
      const source = `---\ntags: []\n---\n:::wiki syntax 2\n\n[[task:t1]] @[user:U1]\n\n[file](<${owned}>)\n\n:::wiki rich {"type":"image","attrs":{"src":"[asset](<${owned}>)"}}\n\n\`[literal](<${owned}>)\`\n\n[foreign](<${foreign}>)\n\n[missing](/api/wiki/assets/missing)`;
      // Model an existing compact installation without activating production writes.
      await pool.query("UPDATE wiki_page SET content=$2,body_offset=$3 WHERE id=$1", [
        id,
        source,
        Array.from(splitWikiSource(source).prefix).length,
      ]);
      const before = (await pool.query("SELECT content,revision FROM wiki_page WHERE id=$1", [id])).rows[0];
      const response = await call("/projects/p1/exports", "POST", { pageId: id });
      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result.skipped).toEqual(["missing"]);
      const zip = Buffer.from(await (await fetch(result.url)).arrayBuffer());
      expect(zip.includes(Buffer.from("Owned compact bytes"))).toBe(true);
      expect(zip.includes(Buffer.from("Foreign compact bytes"))).toBe(false);
      expect(zip.includes(Buffer.from(":::wiki syntax 2\n\n[[task:t1]] @[user:U1]"))).toBe(true);
      expect(zip.includes(Buffer.from(`[foreign](<${foreign}>)`))).toBe(true);
      expect(zip.includes(Buffer.from(`\`[literal](<${owned}>)\``))).toBe(true);
      expect(zip.includes(Buffer.from('"src":"[asset](<../assets/'))).toBe(true);
      expect((await pool.query("SELECT content,revision FROM wiki_page WHERE id=$1", [id])).rows[0]).toEqual(before);
    },
  );
  async function expectMissingObject(url: string) {
    // Moto checks signed response metadata against headers for missing keys.
    const disposition = new URL(url).searchParams.get("response-content-disposition");
    const headers = new Headers();
    if (disposition) headers.set("Content-Disposition", disposition);
    expect((await fetch(url, { headers })).status).toBe(404);
  }
  it.skipIf(!options)("exports only the selected page’s attachments in the attachments ZIP", async () => {
    const { id } = await make("Attachments archive");
    const other = await make("Other attachments");
    const upload = async (page: string, name: string, value: string) => {
      const response = await call(`${root}/${page}/assets`, "POST", {
        filename: name,
        mimeType: "text/plain",
        base64: Buffer.from(value).toString("base64"),
      });
      expect(response.status).toBe(201);
      return response.json();
    };
    const first = await upload(id, "linked.txt", "Linked attachment bytes");
    await upload(id, "unlinked.txt", "Unlinked attachment bytes");
    await upload(other.id, "foreign.txt", "Foreign attachment bytes");
    expect(
      (
        await call(`${root}/${id}`, "PATCH", {
          title: "Attachments archive",
          content: `Markdown sentinel [file](${assetPath("p1", id, first.id)})`,
          expectedRevision: 3,
        })
      ).status,
    ).toBe(200);
    const response = await call("/projects/p1/exports", "POST", {
      pageId: id,
      mode: "attachments",
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    const zip = Buffer.from(await (await fetch(result.url)).arrayBuffer());
    expect(zip.includes(Buffer.from("Linked attachment bytes"))).toBe(true);
    expect(zip.includes(Buffer.from("Unlinked attachment bytes"))).toBe(true);
    expect(zip.includes(Buffer.from("Foreign attachment bytes"))).toBe(false);
    expect(zip.includes(Buffer.from("Markdown sentinel"))).toBe(false);
    expect(zip.includes(Buffer.from("manifest.json"))).toBe(false);
    expect((await call("/projects/p1/exports", "POST", { mode: "attachments" })).status).toBe(400);
    expect(
      (
        await call("/projects/p2/exports", "POST", {
          pageId: id,
          mode: "attachments",
        })
      ).status,
    ).toBe(404);
    expect((await call(`${root}/${id}/trash`, "POST")).status).toBe(200);
    expect(
      (
        await call("/projects/p1/exports", "POST", {
          pageId: id,
          mode: "attachments",
        })
      ).status,
    ).toBe(404);
    expect((await call(`${root}/${id}/restore`, "POST")).status).toBe(200);
  });

  it.skipIf(!options)(
    "uploads immutable private files, exports linked bytes, and cleans objects after cascade",
    async () => {
      assert.isDefined(options, "Missing test S3 endpoint");
      const { id } = await make("Exported page");
      const path = `${root}/${id}`;
      const payload = {
        filename: "résumé.txt",
        mimeType: "text/plain",
        base64: Buffer.from("Wiki fixture bytes").toString("base64"),
      };
      const response = await call(`${path}/assets`, "POST", payload);
      assert.strictEqual(response.status, 201, await response.clone().text());
      const asset = await response.json();
      expect(asset).toMatchObject({
        filename: payload.filename,
        size: Buffer.byteLength("Wiki fixture bytes"),
      });
      const link = assetPath("p1", id, asset.id);
      const url = (await (await call(link.replace("/api/plugins/wiki", ""))).json()).url;
      expect((await fetch(new URL(url).origin + new URL(url).pathname)).status).toBe(403);
      expect(await (await fetch(url)).text()).toBe("Wiki fixture bytes");
      expect((await call(`/projects/p2/pages/${id}/assets/${asset.id}/download`)).status).toBe(404);
      const yaml = "\uFEFF---\r\ntags: []\r\nexample: '[sample](" + link + ")'\r\n---\r\n";
      const content =
        yaml +
        [
          `[download](<${link}>)`,
          "![image][ref]",
          `[ref]: <${link}> "Caption"`,
          `<kaneo-attachment filename="legacy" url="/api/wiki/assets/${asset.id}" />`,
          "`[not a link](/api/wiki/assets/unavailable-code)`",
        ].join("\n\n");
      expect(
        (
          await call(path, "PATCH", {
            title: "Exported page",
            content,
            expectedRevision: 2,
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await call(`${path}/documents`, "POST", {
            title: "Reference",
            url: "https://example.com/related",
          })
        ).status,
      ).toBe(201);
      const archive = await call("/projects/p1/exports", "POST", {
        pageId: id,
      });
      assert.strictEqual(archive.status, 200, await archive.clone().text());
      const { url: zipUrl, skipped } = await archive.json();
      expect(skipped).toEqual([]);
      const zipResponse = await fetch(zipUrl);
      expect(zipResponse.status).toBe(200);
      const zip = Buffer.from(await zipResponse.arrayBuffer());
      expect(zip.readUInt32LE(0)).toBe(0x04034b50);
      expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
      expect(zip.includes(Buffer.from("Wiki fixture bytes"))).toBe(true);
      expect(zip.includes(Buffer.from("## Related documents"))).toBe(true);
      expect(zip.includes(Buffer.from("https://example.com/related"))).toBe(true);
      expect(zip.includes(Buffer.from('"relatedDocuments"'))).toBe(true);
      expect(zip.includes(Buffer.from("[download](<../assets/"))).toBe(true);
      expect(zip.includes(Buffer.from("[ref]: <../assets/"))).toBe(true);
      expect(zip.includes(Buffer.from("[legacy](<../assets/"))).toBe(true);
      expect(zip.includes(Buffer.from("`[not a link](/api/wiki/assets/unavailable-code)`"))).toBe(true);
      expect(zip.includes(Buffer.from(yaml))).toBe(true);
      expect(zip.toString().split(link)).toHaveLength(2);
      expect(
        (
          await call(path, "PATCH", {
            title: "Exported page",
            content: "",
            expectedRevision: 4,
          })
        ).status,
      ).toBe(200);
      expect(await (await fetch(url)).text()).toBe("Wiki fixture bytes");
      expect(
        (
          await call(`${path}/revisions/3/restore`, "POST", {
            expectedRevision: 5,
          })
        ).status,
      ).toBe(200);
      const objects = createObjects(options);
      // Legacy imports can contain blobs above both the upload and archive caps.
      await pool.query("UPDATE wiki_asset SET size=$2 WHERE id=$1", [asset.id, 40 * 1024 * 1024]);
      const oversized = await call("/projects/p1/exports", "POST", {
        pageId: id,
      });
      expect(oversized.status).toBe(200);
      expect((await oversized.json()).skipped).toEqual([payload.filename]);
      await pool.query("UPDATE wiki_asset SET size=$2 WHERE id=$1", [asset.id, asset.size]);
      const stored = (await pool.query("SELECT object_key FROM wiki_asset WHERE id=$1", [asset.id])).rows[0];
      await objects.remove(stored.object_key);
      const partial = await (await call("/projects/p1/exports", "POST", { pageId: id })).json();
      expect(partial.skipped).toEqual([payload.filename]);
      await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
      await pool.query("UPDATE wiki_object_cleanup SET due_at=now()");
      await runCleanup(pool, objects);
      expect((await pool.query("SELECT * FROM wiki_object_cleanup")).rowCount).toBe(0);
      await expectMissingObject(zipUrl);
    },
  );

  it.skipIf(!options)(
    "reclaims a late S3 PUT after purge and first cleanup, without republishing the asset",
    async () => {
      assert.isDefined(options, "Missing test S3 endpoint");
      const { id } = await make("Purge during upload");
      const objects = createObjects(options);
      let started!: () => void;
      let resume!: () => void;
      const inFlight = new Promise<void>((resolve) => {
        started = resolve;
      });
      const release = new Promise<void>((resolve) => {
        resume = resolve;
      });
      const delayed = {
        ...objects,
        put: async (...args: Parameters<typeof objects.put>) => {
          started();
          await release;
          await objects.put(...args);
        },
      };
      const scope = { workspaceId: "w1", projectId: "p1" };
      const upload = uploadAsset(
        pool,
        delayed,
        scope,
        id,
        "race.txt",
        "text/plain",
        Buffer.from("late bytes"),
        "writer",
      );
      await inFlight;
      const key = (await pool.query("SELECT object_key FROM wiki_asset WHERE page_id=$1", [id])).rows[0].object_key;
      const link = await objects.sign(key, "race.txt");
      try {
        await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
        await pool.query("UPDATE wiki_object_cleanup SET due_at=now() WHERE object_key=$1", [key]);
        await runCleanup(pool, objects);
        await expectMissingObject(link);
      } finally {
        resume();
      }
      await expect(upload).rejects.toMatchObject({ status: 404 });
      expect(await (await fetch(link)).text()).toBe("late bytes");
      expect((await pool.query("SELECT * FROM wiki_asset WHERE page_id=$1", [id])).rowCount).toBe(0);
      await pool.query("UPDATE wiki_object_cleanup SET due_at=now() WHERE object_key=$1", [key]);
      await runCleanup(pool, createObjects(options));
      await expectMissingObject(link);
      const tombstone = await pool.query("SELECT attempts,uncertain FROM wiki_object_cleanup WHERE object_key=$1", [
        key,
      ]);
      expect(tombstone.rows).toEqual([{ attempts: 2, uncertain: true }]);
    },
  );
}
