CREATE TABLE wiki_collaboration (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  generation uuid NOT NULL UNIQUE,
  state bytea NOT NULL,
  vector bytea NOT NULL,
  PRIMARY KEY (workspace_id, project_id, page_id),
  FOREIGN KEY (workspace_id, project_id, page_id)
    REFERENCES wiki_page (workspace_id, project_id, id) ON DELETE CASCADE
);
