/** Accept a replay only when both sides exactly match a retained automatic conversion. */
export const migratedPageReplay = `EXISTS (
  SELECT 1 FROM wiki_markdown_cutover c
  WHERE (c.workspace_id,c.project_id,c.page_id)=(d.workspace_id,d.project_id,d.id)
    AND c.converter_version=1 AND c.revision=d.revision AND c.previous_revision=s.revision
    AND c.source_hash=encode(sha256(convert_to(s.content,'UTF8')),'hex')
    AND (c.before_page - 'body_offset')=(to_jsonb(s) - 'body_offset')
    AND (c.after_page - 'body_offset')=(to_jsonb(d) - 'body_offset')
)`;
