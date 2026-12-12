-- A ready object stays immutable while current page membership can change.
-- Deleting the page still runs the original cleanup trigger on every object.
ALTER TABLE wiki_asset ADD COLUMN linked boolean NOT NULL DEFAULT true;

-- No row means the material history predates this migration. Empty arrays
-- describe a known empty set, which is different when restoring a revision.
CREATE TABLE wiki_revision_material (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  revision integer NOT NULL,
  asset_ids text[] NOT NULL,
  task_ids text[] NOT NULL,
  documents jsonb NOT NULL,
  restored_from integer CHECK (restored_from > 0 AND restored_from < revision),
  PRIMARY KEY (workspace_id, project_id, page_id, revision),
  FOREIGN KEY (workspace_id, project_id, page_id, revision)
    REFERENCES wiki_revision (workspace_id, project_id, page_id, revision) ON DELETE CASCADE
);

-- Use one projection during upgrade, import and online edits. Only the head
-- has known membership. Pending uploads are not yet part of the document.
CREATE VIEW wiki_material_head AS
SELECT p.workspace_id, p.project_id, p.id AS page_id, p.revision,
  ARRAY(SELECT a.id FROM wiki_asset a
    WHERE (a.workspace_id,a.project_id,a.page_id) = (p.workspace_id,p.project_id,p.id)
    AND a.status = 'ready' AND a.linked ORDER BY a.created_at,a.id) AS asset_ids,
  ARRAY(SELECT t.task_id FROM wiki_page_task t
    WHERE (t.workspace_id,t.project_id,t.page_id) = (p.workspace_id,p.project_id,p.id)
    ORDER BY t.task_id) AS task_ids,
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',d.id,'title',d.title,'url',d.url,'created_at',d.created_at) ORDER BY d.created_at,d.id)
    FROM wiki_document_link d
    WHERE (d.workspace_id,d.project_id,d.page_id) = (p.workspace_id,p.project_id,p.id)), '[]'::jsonb) AS documents
FROM wiki_page p;

-- Some legacy imports have a current page without a matching revision.
INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content,author_id,created_at)
  SELECT workspace_id,project_id,id,revision,title,content,author_id,updated_at FROM wiki_page
  ON CONFLICT DO NOTHING;
INSERT INTO wiki_revision_material (workspace_id,project_id,page_id,revision,asset_ids,task_ids,documents)
  SELECT * FROM wiki_material_head;
