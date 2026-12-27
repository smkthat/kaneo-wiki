CREATE TABLE wiki_markdown_conversion (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  source_hash text NOT NULL CHECK (source_hash ~ '^[0-9a-f]{64}$'),
  converter_version integer NOT NULL CHECK (converter_version > 0),
  original_content text NOT NULL,
  content text,
  status text NOT NULL CHECK (status IN ('converted','unsupported')),
  diagnostic text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,project_id,page_id,source_hash,converter_version),
  FOREIGN KEY (workspace_id,project_id,page_id) REFERENCES wiki_page(workspace_id,project_id,id) ON DELETE CASCADE,
  CHECK ((status='converted' AND content IS NOT NULL AND diagnostic IS NULL)
    OR (status='unsupported' AND content IS NULL AND diagnostic IS NOT NULL))
);
CREATE TABLE wiki_markdown_cutover (
  workspace_id text NOT NULL,
  project_id text NOT NULL,
  page_id text NOT NULL,
  revision integer NOT NULL,
  previous_revision integer NOT NULL,
  source_hash text NOT NULL,
  converter_version integer NOT NULL,
  before_page jsonb NOT NULL,
  after_page jsonb NOT NULL,
  previous_generation uuid,
  previous_state bytea,
  previous_vector bytea,
  previous_body_only boolean,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,project_id,page_id,revision),
  FOREIGN KEY (workspace_id,project_id,page_id,revision) REFERENCES wiki_revision(workspace_id,project_id,page_id,revision) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,project_id,page_id,source_hash,converter_version)
    REFERENCES wiki_markdown_conversion(workspace_id,project_id,page_id,source_hash,converter_version) ON DELETE CASCADE,
  CHECK (revision=previous_revision+1),
  CHECK (num_nonnulls(previous_generation,previous_state,previous_vector,previous_body_only) IN (0,4))
);
CREATE TABLE wiki_markdown_state (
  version integer PRIMARY KEY CHECK (version > 0),
  completed_at timestamptz
);
INSERT INTO wiki_markdown_state(version) VALUES(1);

CREATE VIEW wiki_canonical_revision AS
SELECT r.workspace_id,r.project_id,r.page_id,r.revision,r.title,
  COALESCE(c.content,r.content) AS content,r.author_id,r.created_at,
  CASE WHEN c.status='converted' THEN r.content ELSE j.before_page->>'content' END AS original_content,
  j.previous_revision AS converted_from
FROM wiki_revision r
LEFT JOIN wiki_markdown_conversion c ON
  (c.workspace_id,c.project_id,c.page_id)=(r.workspace_id,r.project_id,r.page_id)
  AND c.source_hash=encode(sha256(convert_to(r.content,'UTF8')),'hex')
  AND c.original_content=r.content AND c.converter_version=1 AND c.status='converted'
LEFT JOIN wiki_markdown_cutover j ON
  (j.workspace_id,j.project_id,j.page_id,j.revision)=(r.workspace_id,r.project_id,r.page_id,r.revision)
  AND j.after_page->>'content'=r.content AND j.after_page->>'title'=r.title;

CREATE VIEW wiki_canonical_suggestion AS
SELECT s.workspace_id,s.project_id,s.page_id,s.id,s.author_id,s.created_at,s.base_revision,
  COALESCE(c.content,s.content) AS content,s.note,s.group_id,s.status,s.decided_by,s.decided_at,s.decision_revision,
  CASE WHEN c.status='converted' THEN s.content END AS original_content
FROM wiki_suggestion s
LEFT JOIN wiki_markdown_conversion c ON
  (c.workspace_id,c.project_id,c.page_id)=(s.workspace_id,s.project_id,s.page_id)
  AND c.source_hash=encode(sha256(convert_to(s.content,'UTF8')),'hex')
  AND c.original_content=s.content AND c.converter_version=1 AND c.status='converted';
