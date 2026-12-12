CREATE TABLE wiki_page (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  id text NOT NULL,
  parent_id text,
  position integer NOT NULL CHECK (position >= 0),
  title text NOT NULL,
  content text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  author_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  deletion_root_id text,
  PRIMARY KEY (workspace_id, project_id, id),
  FOREIGN KEY (workspace_id, project_id, parent_id)
    REFERENCES wiki_page (workspace_id, project_id, id),
  CHECK (parent_id IS DISTINCT FROM id),
  CHECK ((deleted_at IS NULL) = (deletion_root_id IS NULL))
);
CREATE INDEX wiki_parent_position_idx ON wiki_page (workspace_id, project_id, parent_id, position, id) WHERE deleted_at IS NULL;
CREATE INDEX wiki_trash_idx ON wiki_page (workspace_id, project_id, deletion_root_id) WHERE deleted_at IS NOT NULL;

CREATE TABLE wiki_revision (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  title text NOT NULL,
  content text NOT NULL,
  author_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, project_id, page_id, revision),
  FOREIGN KEY (workspace_id, project_id, page_id)
    REFERENCES wiki_page (workspace_id, project_id, id) ON DELETE CASCADE
);

CREATE TABLE wiki_page_task (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  task_id text NOT NULL,
  PRIMARY KEY (workspace_id, project_id, page_id, task_id),
  FOREIGN KEY (workspace_id, project_id, page_id)
    REFERENCES wiki_page (workspace_id, project_id, id) ON DELETE CASCADE
);
CREATE INDEX wiki_task_pages_idx ON wiki_page_task (workspace_id, project_id, task_id, page_id);
