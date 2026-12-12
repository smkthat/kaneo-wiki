CREATE TABLE wiki_asset (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  id text NOT NULL,
  filename text NOT NULL,
  mime_type text NOT NULL,
  size integer NOT NULL CHECK (size >= 0),
  object_key text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('pending', 'ready')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, project_id, page_id, id),
  FOREIGN KEY (workspace_id, project_id, page_id)
    REFERENCES wiki_page (workspace_id, project_id, id) ON DELETE CASCADE
);

-- No FK: cleanup must survive deletion of the page, asset or imported project.
CREATE TABLE wiki_object_cleanup (
  object_key text PRIMARY KEY,
  due_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  uncertain boolean NOT NULL DEFAULT true
);
CREATE INDEX wiki_cleanup_due_idx ON wiki_object_cleanup (due_at);

CREATE FUNCTION wiki_queue_deleted_asset() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO wiki_object_cleanup (object_key, due_at, uncertain)
    VALUES (OLD.object_key,
      CASE WHEN OLD.status = 'ready' THEN now() ELSE now() + interval '10 minutes' END,
      OLD.status = 'pending')
    ON CONFLICT (object_key) DO NOTHING;
  RETURN OLD;
END $$;
CREATE TRIGGER wiki_queue_deleted_asset AFTER DELETE ON wiki_asset
  FOR EACH ROW EXECUTE FUNCTION wiki_queue_deleted_asset();
