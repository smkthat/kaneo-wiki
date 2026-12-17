CREATE TABLE wiki_task_projection (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  body_hash text NOT NULL,
  parser_version integer NOT NULL,
  supported boolean NOT NULL,
  current boolean NOT NULL,
  PRIMARY KEY (workspace_id, project_id, page_id),
  FOREIGN KEY (workspace_id, project_id, page_id)
    REFERENCES wiki_page (workspace_id, project_id, id) ON DELETE CASCADE
);

CREATE TABLE wiki_task_occurrence (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  task_id text NOT NULL,
  occurrences integer NOT NULL CHECK (occurrences > 0),
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY (workspace_id, project_id, page_id, task_id),
  FOREIGN KEY (workspace_id, project_id, page_id)
    REFERENCES wiki_task_projection ON DELETE CASCADE
);
CREATE INDEX wiki_occurrence_task_pages ON wiki_task_occurrence (workspace_id, project_id, task_id, page_id);
CREATE INDEX wiki_relation_page_order ON wiki_page (workspace_id, project_id, left(title,300), id) WHERE deleted_at IS NULL;

-- Direct legacy writes also invalidate coverage. The application refreshes it before commit.
CREATE FUNCTION wiki_invalidate_task_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE wiki_task_projection SET current=false WHERE
    (workspace_id,project_id,page_id)=(NEW.workspace_id,NEW.project_id,NEW.id) AND current;
  RETURN NEW;
END $$;
CREATE TRIGGER wiki_task_projection_changed AFTER UPDATE OF content ON wiki_page
  FOR EACH ROW WHEN (OLD.content IS DISTINCT FROM NEW.content) EXECUTE FUNCTION wiki_invalidate_task_projection();
