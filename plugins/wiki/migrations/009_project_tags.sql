CREATE TABLE wiki_tag (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  id text NOT NULL DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  name_key text COLLATE "C" NOT NULL,
  color text NOT NULL DEFAULT '#78716c' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (workspace_id, project_id, id),
  UNIQUE (workspace_id, project_id, name_key)
);
CREATE TABLE wiki_page_tag (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  tag_id text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  PRIMARY KEY (workspace_id, project_id, page_id, tag_id),
  UNIQUE (workspace_id, project_id, page_id, position),
  FOREIGN KEY (workspace_id, project_id, page_id) REFERENCES wiki_page ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, project_id, tag_id) REFERENCES wiki_tag
);
CREATE INDEX wiki_tag_pages_idx ON wiki_page_tag (workspace_id, project_id, tag_id, page_id);
-- PostgreSQL substring positions count Unicode code points.
ALTER TABLE wiki_page ADD COLUMN body_offset integer CHECK (body_offset >= 0);
UPDATE wiki_page SET body_offset=0 WHERE left(content,3)<>'---' AND left(content,1)<>chr(65279);
ALTER TABLE wiki_revision_material ADD COLUMN tags jsonb;
-- Legacy clients must reopen before sending any further updates.
ALTER TABLE wiki_collaboration ADD COLUMN body_only boolean NOT NULL DEFAULT false;
ALTER TABLE wiki_thread ADD COLUMN anchor_format text CHECK (anchor_format = 'body-v1');
