import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createDatabaseFixture } from "./integration/database.js";
import { inspectWikiBody } from "../src/shared/document/markdown.js";
import { splitWikiSource } from "../src/domain/source-body.js";
import { rebuildTaskProjection } from "../src/server/store/task-projection.js";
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
    const history = await (await db.call(`${path}/revisions`)).json();
    const old = history.find((row: { revision: number }) => row.revision === before.revision);
    expect(old.originalContent).toBe(source);
    expect(inspectWikiBody(splitWikiSource(old.content).body)).not.toBeNull();
    expect(history[0].convertedFrom).toBe(before.revision);
    const proposals = await (await db.call(`${path}/review/suggestions`)).json();
    expect(proposals[0].originalContent).toBe(source + "\r\nProposal");
    expect(proposals[0].baseOriginalContent).toBe(source);
    expect(inspectWikiBody(splitWikiSource(proposals[0].baseContent).body)).not.toBeNull();
    expect(inspectWikiBody(splitWikiSource(proposals[0].content).body)).not.toBeNull();
    const ready = (
      await db.pool.query("SELECT completed_at::text AS completed_at FROM wiki_markdown_state WHERE version=1")
    ).rows;
    const again = await runMarkdownMaintenance(db.pool);
    expect(
      (await db.pool.query("SELECT completed_at::text AS completed_at FROM wiki_markdown_state WHERE version=1")).rows,
    ).toEqual(ready);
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
  it("keeps body anchors and old proposal decisions usable and restores canonical content with original materials", async () => {
    const raw = source + "\r\nReview anchor";
    const page = await create(raw);
    const path = `${db.root}/${page.id}`;
    const proposal = randomUUID(),
      thread = randomUUID();
    const body = inspectWikiBody("[[task:t1]]\n\nReview anchor");
    if (!body) throw new Error("Missing synthetic anchor model");
    let from = 0;
    body.descendants((node, pos) => {
      if (node.isText && node.text === "Review anchor") from = pos;
    });
    await db.pool.query(
      "INSERT INTO wiki_thread(workspace_id,project_id,page_id,id,author_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format) VALUES('w1','p1',$1,$2,'writer',1,$3,$4,'Review','body-v1')",
      [page.id, thread, from, from + 6],
    );
    await db.pool.query(
      "INSERT INTO wiki_comment(workspace_id,project_id,page_id,thread_id,id,author_id,body) VALUES('w1','p1',$1,$2,$3,'writer','Keep this comment')",
      [page.id, thread, randomUUID()],
    );
    await db.pool.query(
      "INSERT INTO wiki_suggestion(workspace_id,project_id,page_id,id,author_id,base_revision,content,note) VALUES('w1','p1',$1,$2,'editor',1,$3,'Keep note')",
      [page.id, proposal, raw + "\r\n\r\nProposed"],
    );
    const rejected = randomUUID();
    await db.pool.query(
      "INSERT INTO wiki_suggestion(workspace_id,project_id,page_id,id,author_id,base_revision,content,note) SELECT workspace_id,project_id,page_id,$2,author_id,base_revision,content,note FROM wiki_suggestion WHERE id=$1",
      [proposal, rejected],
    );
    await runMarkdownMaintenance(db.pool);
    const migrated = await (await db.call(path)).json();
    const threads = await (await db.call(`${path}/review/threads`)).json();
    expect(threads[0].mappedAnchor).toMatchObject({ from, to: from + 6, revision: migrated.revision, quote: "Review" });
    expect(threads[0].comments[0].body).toBe("Keep this comment");
    const stale = await db.call(path, "PATCH", {
      title: page.title,
      content: raw + "\n\nOld draft",
      expectedRevision: 1,
    });
    expect(stale.status).toBe(409);
    expect(
      (
        await db.call(
          `${path}/review/decisions`,
          "POST",
          { expectedRevision: migrated.revision, ids: [rejected], decision: "reject" },
          "editor",
        )
      ).status,
    ).toBe(200);
    const decision = await db.call(
      `${path}/review/decisions`,
      "POST",
      { expectedRevision: migrated.revision, ids: [proposal], decision: "accept" },
      "editor",
    );
    expect(decision.status).toBe(200);
    const accepted = await decision.json();
    expect(accepted.content).toContain("Proposed");
    const decided = await (await db.call(`${path}/review/suggestions`)).json();
    expect(decided.find((row: { id: string }) => row.id === proposal)).toMatchObject({
      status: "accepted",
      originalContent: raw + "\r\n\r\nProposed",
      baseOriginalContent: raw,
    });
    expect(decided.find((row: { id: string }) => row.id === rejected)).toMatchObject({
      status: "rejected",
      originalContent: raw + "\r\n\r\nProposed",
      baseOriginalContent: raw,
    });
    const restored = await db.call(`${path}/revisions/1/restore`, "POST", { expectedRevision: accepted.revision });
    expect(restored.status).toBe(200);
    expect((await restored.json()).content).toContain("[[task:t1]]");
    expect(
      (await db.pool.query("SELECT content,note,status FROM wiki_suggestion WHERE id=$1", [proposal])).rows[0],
    ).toEqual({ content: raw + "\r\n\r\nProposed", note: "Keep note", status: "accepted" });
    const history = await (await db.call(`${path}/revisions`)).json();
    expect(history.at(-1).originalContent).toBe(raw);
    expect((await db.call(`/projects/p2/pages/${page.id}/revisions`)).status).toBe(404);
    expect(
      (await db.call(`${path}/revisions/1/restore`, "POST", { expectedRevision: history[0].revision }, "reader"))
        .status,
    ).toBe(403);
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
      (await db.pool.query("SELECT completed_at::text AS completed_at FROM wiki_markdown_state WHERE version=1"))
        .rows[0].completed_at,
    ).toBeNull();
    expect((await runMarkdownMaintenance(db.pool)).convertedPages).toBe(1);
    expect(
      (await db.pool.query("SELECT completed_at::text AS completed_at FROM wiki_markdown_state WHERE version=1"))
        .rows[0].completed_at,
    ).not.toBeNull();
  });
  it("keeps readiness incomplete when the final derived maintenance step fails", async () => {
    const page = await create();
    await expect(
      runMarkdownMaintenance(db.pool, async () => {
        throw new Error("synthetic_final_maintenance_failure");
      }),
    ).rejects.toThrow("synthetic_final_maintenance_failure");
    expect((await db.pool.query("SELECT completed_at FROM wiki_markdown_state")).rows[0].completed_at).toBeNull();
    const converted = (await db.pool.query("SELECT revision,content FROM wiki_page WHERE id=$1", [page.id])).rows;
    await runMarkdownMaintenance(db.pool);
    expect((await db.pool.query("SELECT revision,content FROM wiki_page WHERE id=$1", [page.id])).rows).toEqual(
      converted,
    );
  });
  it("completes dry-run and apply around a deeply nested revision and unknown declarations", async () => {
    const page = await create("Ordinary current content");
    const bad = "> ".repeat(10000) + 'Example\n\n:::wiki {"type":"paragraph"}';
    await db.pool.query("UPDATE wiki_revision SET content=$2 WHERE page_id=$1", [page.id, bad]);
    const valid = await create();
    const unknown = await create(":::wiki syntax 9");
    expect((await previewMarkdownMaintenance(db.pool)).unsupportedSources).toBeGreaterThan(0);
    expect((await runMarkdownMaintenance(db.pool)).convertedPages).toBe(1);
    expect((await db.pool.query("SELECT content FROM wiki_revision WHERE page_id=$1", [page.id])).rows[0].content).toBe(
      bad,
    );
    expect((await db.pool.query("SELECT content FROM wiki_page WHERE id=$1", [valid.id])).rows[0].content).toContain(
      "[[task:t1]]",
    );
    expect((await db.pool.query("SELECT content FROM wiki_page WHERE id=$1", [unknown.id])).rows[0].content).toBe(
      ":::wiki syntax 9",
    );
    expect(
      (await db.pool.query("SELECT diagnostic FROM wiki_markdown_conversion WHERE page_id=$1", [unknown.id])).rows[0]
        .diagnostic,
    ).toBe("unknown_directive");
    expect((await db.pool.query("SELECT completed_at FROM wiki_markdown_state")).rows[0].completed_at).not.toBeNull();
    expect((await runMarkdownMaintenance(db.pool)).convertedPages).toBe(0);
  });
  it("rebuilds prior parser4 native-label false matches even when the head is unchanged", async () => {
    const page = await create("[[[task:t1]]](https://example.test/a)");
    await db.pool.query("UPDATE wiki_task_projection SET parser_version=4,current=true WHERE page_id=$1", [page.id]);
    await db.pool.query(
      "INSERT INTO wiki_task_occurrence(workspace_id,project_id,page_id,task_id,occurrences,ordinal) VALUES('w1','p1',$1,'t1',1,0)",
      [page.id],
    );
    await rebuildTaskProjection(db.pool);
    expect((await db.pool.query("SELECT 1 FROM wiki_task_occurrence WHERE page_id=$1", [page.id])).rowCount).toBe(0);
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
    const oldClient = pair.connect();
    oldClient.body.insert(0, "Unsaved pre-conversion draft ");
    await db.pool.query("UPDATE wiki_page SET content=$2 WHERE id=$1", [id, source]);
    await db.pool.query("UPDATE wiki_revision SET content=$2 WHERE page_id=$1", [id, source]);
    const reports = await Promise.all([runMarkdownMaintenance(db.pool), runMarkdownMaintenance(db.pool)]);
    expect(reports.reduce((sum, report) => sum + report.convertedPages, 0)).toBe(1);
    expect((await pair.submit({})).status).toBe(409);
    expect((await pair.submit({ update: oldClient.update(), vector: oldClient.vector() })).status).toBe(409);
    oldClient.doc.destroy();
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
