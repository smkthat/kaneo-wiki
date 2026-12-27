import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createDatabaseFixture } from "./integration/database.js";
import { inspectWikiBody } from "../src/shared/document/markdown.js";
import { splitWikiSource } from "../src/domain/source-body.js";
import { runMarkdownMaintenance, previewMarkdownMaintenance } from "../src/server/maintenance/markdown-maintenance.js";

const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("Automatic Markdown maintenance", () => {
  const db = createDatabaseFixture(dsn);
  const source =
    '\uFEFF---\r\ncustom: original\r\ntags: []\r\n---\r\n:::wiki {"type":"paragraph","content":[{"type":"wikiEntityMention","attrs":{"kind":"task","id":"t1"}}]}\r\n';
  async function create(content = source) {
    const response = await db.call(db.root, "POST", { title: "Conversion " + randomUUID(), content });
    expect(response.status).toBe(201);
    return response.json();
  }
  it("retains originals, material snapshots and proposals while appending exactly one canonical head", async () => {
    const page = await create();
    const path = `${db.root}/${page.id}`;
    expect((await db.call(`/projects/p1/tasks/t1/pages/${page.id}`, "PUT")).status).toBe(204);
    const before = await (await db.call(path)).json();
    const revisions = (await db.pool.query("SELECT * FROM wiki_revision WHERE page_id=$1 ORDER BY revision", [page.id]))
      .rows;
    const suggestion = randomUUID();
    await db.pool.query(
      "INSERT INTO wiki_suggestion(workspace_id,project_id,page_id,id,author_id,base_revision,content,note) VALUES('w1','p1',$1,$2,'editor',$3,$4,'original note')",
      [page.id, suggestion, before.revision, source + "\r\nProposal"],
    );
    const preview = await previewMarkdownMaintenance(db.pool);
    expect(preview.convertedPages).toBeGreaterThan(0);
    expect((await (await db.call(path)).json()).content).toBe(source);
    const report = await runMarkdownMaintenance(db.pool);
    expect(report.convertedPages).toBe(1);
    const current = await (await db.call(path)).json();
    expect(current.revision).toBe(before.revision + 1);
    expect(splitWikiSource(current.content).prefix).toBe(splitWikiSource(source).prefix);
    expect(current.content).toContain("[[task:t1]]");
    expect(
      (
        await db.pool.query("SELECT * FROM wiki_revision WHERE page_id=$1 AND revision<=$2 ORDER BY revision", [
          page.id,
          before.revision,
        ])
      ).rows,
    ).toEqual(revisions);
    expect(
      (await db.pool.query("SELECT content,note,status FROM wiki_suggestion WHERE id=$1", [suggestion])).rows,
    ).toEqual([{ content: source + "\r\nProposal", note: "original note", status: "pending" }]);
    const projected = (
      await db.pool.query(
        "SELECT content,original_content FROM wiki_canonical_revision WHERE page_id=$1 AND revision=$2",
        [page.id, before.revision],
      )
    ).rows[0];
    expect(projected.original_content).toBe(source);
    expect(inspectWikiBody(splitWikiSource(projected.content).body)).not.toBeNull();
    expect(
      (
        await db.pool.query("SELECT task_ids FROM wiki_revision_material WHERE page_id=$1 AND revision=$2", [
          page.id,
          current.revision,
        ])
      ).rows[0].task_ids,
    ).toEqual(["t1"]);
    const again = await runMarkdownMaintenance(db.pool);
    expect(again.convertedPages).toBe(0);
    expect((await (await db.call(path)).json()).revision).toBe(current.revision);
    expect((await db.pool.query("SELECT 1 FROM wiki_markdown_cutover WHERE page_id=$1", [page.id])).rowCount).toBe(1);
    expect(
      (
        await db.pool.query("SELECT 1 FROM wiki_canonical_revision WHERE workspace_id='other' AND page_id=$1", [
          page.id,
        ])
      ).rowCount,
    ).toBe(0);
  });
  it("leaves malformed legacy pages unchanged with bounded diagnostics", async () => {
    const content = ':::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"bad.id"}}';
    const page = await create(content);
    expect((await runMarkdownMaintenance(db.pool)).unsupportedSources).toBeGreaterThan(0);
    const current = await (await db.call(`${db.root}/${page.id}`)).json();
    expect(current.content).toBe(content);
    expect(current.revision).toBe(page.revision);
    expect(
      (
        await db.pool.query("SELECT status,content,diagnostic FROM wiki_markdown_conversion WHERE page_id=$1", [
          page.id,
        ])
      ).rows,
    ).toEqual([{ status: "unsupported", content: null, diagnostic: "invalid_legacy" }]);
  });
  it("rolls back an interrupted page and resumes without duplicate source records or cutovers", async () => {
    const page = await create();
    await db.pool.query(
      "CREATE FUNCTION reject_cutover() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_cutover_failure'; END $$; CREATE TRIGGER reject_cutover BEFORE INSERT ON wiki_markdown_cutover FOR EACH ROW EXECUTE FUNCTION reject_cutover()",
    );
    try {
      await expect(runMarkdownMaintenance(db.pool)).rejects.toThrow("synthetic_cutover_failure");
    } finally {
      await db.pool.query("DROP TRIGGER reject_cutover ON wiki_markdown_cutover; DROP FUNCTION reject_cutover()");
    }
    expect((await (await db.call(`${db.root}/${page.id}`)).json()).revision).toBe(page.revision);
    expect((await db.pool.query("SELECT 1 FROM wiki_markdown_conversion WHERE page_id=$1", [page.id])).rowCount).toBe(
      0,
    );
    expect(
      (await db.pool.query("SELECT completed_at FROM wiki_markdown_state WHERE version=1")).rows[0].completed_at,
    ).toBeNull();
    expect((await runMarkdownMaintenance(db.pool)).convertedPages).toBe(1);
    expect(
      (await db.pool.query("SELECT completed_at FROM wiki_markdown_state WHERE version=1")).rows[0].completed_at,
    ).not.toBeNull();
  });
  it("retains trash state and leaves canonical heads and generations byte-unchanged", async () => {
    const trash = await create();
    await db.pool.query("UPDATE wiki_page SET deleted_at=now(),deletion_root_id=id WHERE id=$1", [trash.id]);
    const deleted = (
      await db.pool.query("SELECT deleted_at,deletion_root_id,position,parent_id FROM wiki_page WHERE id=$1", [
        trash.id,
      ])
    ).rows[0];
    const pair = await db.openPair("Unchanged canonical generation");
    const before = await pair.open();
    await runMarkdownMaintenance(db.pool);
    expect(
      (
        await db.pool.query("SELECT deleted_at,deletion_root_id,position,parent_id FROM wiki_page WHERE id=$1", [
          trash.id,
        ])
      ).rows[0],
    ).toEqual(deleted);
    expect((await db.pool.query("SELECT content FROM wiki_page WHERE id=$1", [trash.id])).rows[0].content).toContain(
      "[[task:t1]]",
    );
    const after = await pair.open();
    expect(after).toEqual(before);
  });
  it("serializes overlapping runs, retains old Yjs state and rejects the pre-conversion generation", async () => {
    const pair = await db.openPair("Conversion generation");
    const id = pair.initial.page.id;
    await db.pool.query("UPDATE wiki_page SET content=$2 WHERE id=$1", [id, source]);
    await db.pool.query("UPDATE wiki_revision SET content=$2 WHERE page_id=$1", [id, source]);
    const reports = await Promise.all([runMarkdownMaintenance(db.pool), runMarkdownMaintenance(db.pool)]);
    expect(reports.reduce((sum, report) => sum + report.convertedPages, 0)).toBe(1);
    expect((await pair.submit({})).status).toBe(409);
    const fresh = await pair.open();
    expect(fresh.generation).not.toBe(pair.initial.generation);
    expect(fresh.page.content).toContain("[[task:t1]]");
    const journal = (
      await db.pool.query("SELECT previous_state,previous_generation FROM wiki_markdown_cutover WHERE page_id=$1", [id])
    ).rows[0];
    expect(journal.previous_generation).toBe(pair.initial.generation);
    expect(journal.previous_state.length).toBeGreaterThan(0);
  });
});
