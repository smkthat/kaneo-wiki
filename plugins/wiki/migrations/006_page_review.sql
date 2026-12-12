CREATE TABLE wiki_suggestion (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  id text NOT NULL,
  author_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  base_revision integer NOT NULL,
  content text NOT NULL,
  note text NOT NULL,
  group_id text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  decided_by text,
  decided_at timestamptz,
  decision_revision integer,
  PRIMARY KEY (workspace_id, project_id, page_id, id),
  FOREIGN KEY (workspace_id, project_id, page_id, base_revision)
    REFERENCES wiki_revision (workspace_id, project_id, page_id, revision) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, project_id, page_id, decision_revision)
    REFERENCES wiki_revision (workspace_id, project_id, page_id, revision) ON DELETE CASCADE,
  CHECK ((status = 'pending' AND num_nonnulls(decided_by, decided_at, decision_revision) = 0)
     OR (status <> 'pending' AND num_nonnulls(decided_by, decided_at, decision_revision) = 3))
);
CREATE INDEX wiki_suggestion_page ON wiki_suggestion (workspace_id, project_id, page_id, created_at DESC, id);

CREATE TABLE wiki_thread (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  id text NOT NULL,
  author_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  suggestion_id text,
  anchor_revision integer,
  anchor_from integer,
  anchor_to integer,
  quote text,
  resolved_by text,
  resolved_at timestamptz,
  PRIMARY KEY (workspace_id, project_id, page_id, id),
  FOREIGN KEY (workspace_id, project_id, page_id)
    REFERENCES wiki_page (workspace_id, project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, project_id, page_id, anchor_revision)
    REFERENCES wiki_revision (workspace_id, project_id, page_id, revision) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, project_id, page_id, suggestion_id)
    REFERENCES wiki_suggestion (workspace_id, project_id, page_id, id) ON DELETE CASCADE,
  CHECK ((resolved_by IS NULL) = (resolved_at IS NULL)),
  CHECK (num_nonnulls(anchor_revision, anchor_from, anchor_to, quote) IN (0, 4)),
  CHECK (anchor_from >= 0 AND anchor_to > anchor_from)
);
CREATE INDEX wiki_thread_page ON wiki_thread (workspace_id, project_id, page_id, created_at DESC, id);

CREATE TABLE wiki_comment (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  thread_id text NOT NULL,
  id text NOT NULL,
  author_id text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (workspace_id, project_id, page_id, thread_id, id),
  FOREIGN KEY (workspace_id, project_id, page_id, thread_id)
    REFERENCES wiki_thread (workspace_id, project_id, page_id, id) ON DELETE CASCADE
);
