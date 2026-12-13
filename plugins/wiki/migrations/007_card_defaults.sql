CREATE TABLE wiki_card_default (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('task', 'project', 'page', 'user')),
  version integer NOT NULL CHECK (version > 0),
  preferences jsonb NOT NULL CHECK (jsonb_typeof(preferences) = 'object'),
  PRIMARY KEY (workspace_id, project_id, kind)
);
