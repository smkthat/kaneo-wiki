-- A pending approval contains no bearer credential or project content.
-- Preserve accepted transfers as an audit trail independent of page deletion.
CREATE TABLE wiki_project_transfer (
  ticket_hash bytea PRIMARY KEY,
  project_id text NOT NULL,
  from_workspace_id text NOT NULL,
  to_workspace_id text NOT NULL,
  snapshot_hash bytea NOT NULL,
  approved_by text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT statement_timestamp() + interval '15 minutes',
  accepted_by text,
  accepted_at timestamptz,
  CHECK (from_workspace_id <> to_workspace_id),
  CHECK ((accepted_by IS NULL) = (accepted_at IS NULL))
);
CREATE UNIQUE INDEX wiki_pending_transfer ON wiki_project_transfer (project_id,from_workspace_id)
  WHERE accepted_at IS NULL;
