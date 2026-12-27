ALTER TABLE wiki_thread ADD COLUMN original_anchor jsonb
  CHECK (original_anchor IS NULL OR jsonb_typeof(original_anchor) = 'object');
