-- Retain pre-C derived generations before retiring them; page source and revisions remain unchanged.
ALTER TABLE wiki_collaboration ADD COLUMN verified_revision integer CHECK (verified_revision > 0);

CREATE TABLE wiki_collaboration_retained (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  generation uuid NOT NULL,
  source_revision integer NOT NULL CHECK (source_revision > 0),
  source_content text NOT NULL,
  state bytea NOT NULL,
  vector bytea NOT NULL,
  body_only boolean NOT NULL,
  reason text NOT NULL CHECK (reason IN ('model_mismatch','unsupported_source','full_source')),
  retained_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,project_id,page_id,generation),
  FOREIGN KEY (workspace_id,project_id,page_id) REFERENCES wiki_page(workspace_id,project_id,id) ON DELETE CASCADE
);
