CREATE TABLE wiki_document_link (
 workspace_id text NOT NULL,
 project_id text NOT NULL,
 page_id text NOT NULL,
 id text NOT NULL,
 title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
 url text NOT NULL CHECK (char_length(url) BETWEEN 1 AND 2048),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (workspace_id, project_id, page_id, id),
 FOREIGN KEY (workspace_id, project_id, page_id)
  REFERENCES wiki_page (workspace_id, project_id, id) ON DELETE CASCADE
);
