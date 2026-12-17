-- Targets are soft references: missing/deleted/moved pages retain their saved link.
ALTER TABLE wiki_document_link ADD COLUMN target_project_id text;
ALTER TABLE wiki_document_link ADD COLUMN target_page_id text;
ALTER TABLE wiki_document_link ADD CONSTRAINT wiki_document_target_pair
 CHECK ((target_project_id IS NULL) = (target_page_id IS NULL));
CREATE OR REPLACE VIEW wiki_material_head AS
SELECT p.workspace_id, p.project_id, p.id AS page_id, p.revision,
  ARRAY(SELECT a.id FROM wiki_asset a
    WHERE (a.workspace_id,a.project_id,a.page_id) = (p.workspace_id,p.project_id,p.id)
    AND a.status = 'ready' AND a.linked ORDER BY a.created_at,a.id) AS asset_ids,
  ARRAY(SELECT t.task_id FROM wiki_page_task t
    WHERE (t.workspace_id,t.project_id,t.page_id) = (p.workspace_id,p.project_id,p.id)
    ORDER BY t.task_id) AS task_ids,
  COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',d.id,'title',d.title,'url',d.url,'created_at',d.created_at,
      'target_workspace_id',CASE WHEN d.target_project_id IS NOT NULL THEN d.workspace_id END,
      'target_project_id',d.target_project_id,'target_page_id',d.target_page_id)) ORDER BY d.created_at,d.id)
    FROM wiki_document_link d
    WHERE (d.workspace_id,d.project_id,d.page_id) = (p.workspace_id,p.project_id,p.id)), '[]'::jsonb) AS documents
FROM wiki_page p;
