// Startup may initialize an empty database or reopen the exact current schema.
// Upgrades require a separate maintenance window and a verified backup.
export function verifyInstallTarget(state, files) {
  if (!state.owner || state.privileged || !state.publicSchema) throw new Error("Unsafe installation role or schema");
  if (state.applied === null && state.empty) return;
  if (!state.applied || state.applied.length !== files.length || !files.every((name) => state.applied.includes(name)))
    throw new Error("Database requires a maintenance review");
}

export async function inspectInstallTarget(client, files) {
  const {
    rows: [state],
  } = await client.query(`
 SELECT pg_get_userbyid(d.datdba)=current_user AS owner,
        r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls AS privileged,
        current_schema()='public' AS "publicSchema",
        NOT EXISTS(SELECT FROM pg_namespace n WHERE NOT starts_with(n.nspname,'pg_')
          AND n.nspname<>'information_schema' AND (n.nspname<>'public'
          OR EXISTS(SELECT FROM pg_class c WHERE c.relnamespace=n.oid)
          OR EXISTS(SELECT FROM pg_proc p WHERE p.pronamespace=n.oid)
          OR EXISTS(SELECT FROM pg_type t WHERE t.typnamespace=n.oid))) AS empty,
        to_regclass('public.wiki_migration') IS NOT NULL AS ledger
 FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()`);
  state.applied = state.ledger
    ? (await client.query("SELECT name FROM public.wiki_migration")).rows.map((row) => row.name)
    : null;
  verifyInstallTarget(state, files);
  if (state.ledger) {
    // An interrupted label transition requires the per-project maintenance procedure.
    const { rowCount } = await client.query("SELECT 1 FROM public.wiki_page WHERE body_offset IS NULL LIMIT 1");
    if (rowCount) throw new Error("Reconcile project labels before enabling Wiki");
    const {
      rows: [markdown],
    } = await client.query("SELECT version,completed_at FROM public.wiki_markdown_state WHERE version=1");
    verifyMarkdownReady(markdown);
  }
}

/** Refuse an incomplete data cutover on ordinary startup; explicit maintenance owns conversion. */
export function verifyMarkdownReady(row) {
  if (row?.version !== 1 || !row.completed_at)
    throw new Error("Complete Wiki Markdown maintenance before enabling Wiki");
}

export const requiredViews = ["wiki_material_head", "wiki_canonical_revision", "wiki_canonical_suggestion"];

// Column order matters for snapshots that select the material view as a row.
export const requiredColumns = {
  wiki_migration: "name,checksum",
  wiki_markdown_conversion:
    "workspace_id,project_id,page_id,source_hash,converter_version,original_content,content,status,diagnostic,created_at",
  wiki_markdown_cutover:
    "workspace_id,project_id,page_id,revision,previous_revision,source_hash,converter_version,before_page,after_page,previous_generation,previous_state,previous_vector,previous_body_only,created_at",
  wiki_markdown_state: "version,completed_at",
  wiki_canonical_revision:
    "workspace_id,project_id,page_id,revision,title,content,author_id,created_at,original_content,converted_from",
  wiki_canonical_suggestion:
    "workspace_id,project_id,page_id,id,author_id,created_at,base_revision,content,note,group_id,status,decided_by,decided_at,decision_revision,original_content",
  wiki_asset: "workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status,created_at,linked",
  wiki_card_default: "workspace_id,project_id,kind,version,preferences",
  wiki_collaboration: "workspace_id,project_id,page_id,generation,state,vector,body_only,verified_revision",
  wiki_collaboration_retained:
    "workspace_id,project_id,page_id,generation,source_revision,source_content,state,vector,body_only,reason,retained_at",
  wiki_comment: "workspace_id,project_id,page_id,thread_id,id,author_id,body,created_at,updated_at",
  wiki_document_link: "workspace_id,project_id,page_id,id,title,url,created_at,target_project_id,target_page_id",
  wiki_material_head: "workspace_id,project_id,page_id,revision,asset_ids,task_ids,documents",
  wiki_object_cleanup: "object_key,due_at,attempts,uncertain",
  wiki_page:
    "workspace_id,project_id,id,parent_id,position,title,content,revision,author_id,updated_at,deleted_at,deletion_root_id,body_offset",
  wiki_page_tag: "workspace_id,project_id,page_id,tag_id,position",
  wiki_page_task: "workspace_id,project_id,page_id,task_id",
  wiki_project_transfer:
    "ticket_hash,project_id,from_workspace_id,to_workspace_id,snapshot_hash,approved_by,approved_at,expires_at,accepted_by,accepted_at",
  wiki_revision: "workspace_id,project_id,page_id,revision,title,content,author_id,created_at",
  wiki_revision_material: "workspace_id,project_id,page_id,revision,asset_ids,task_ids,documents,restored_from,tags",
  wiki_suggestion:
    "workspace_id,project_id,page_id,id,author_id,created_at,base_revision,content,note,group_id,status,decided_by,decided_at,decision_revision",
  wiki_tag: "workspace_id,project_id,id,name,name_key,color,version",
  wiki_task_occurrence: "workspace_id,project_id,page_id,task_id,occurrences,ordinal",
  wiki_task_projection: "workspace_id,project_id,page_id,body_hash,parser_version,supported,current",
  wiki_thread:
    "workspace_id,project_id,page_id,id,author_id,created_at,suggestion_id,anchor_revision,anchor_from,anchor_to,quote,resolved_by,resolved_at,anchor_format,original_anchor",
};

// ON CONFLICT needs an immediate, valid unique index on the actual column set.
export const requiredKeys = {
  wiki_migration: ["p:name"],
  wiki_markdown_conversion: ["p:workspace_id,project_id,page_id,source_hash,converter_version"],
  wiki_markdown_cutover: ["p:workspace_id,project_id,page_id,revision"],
  wiki_markdown_state: ["p:version"],
  wiki_asset: ["p:workspace_id,project_id,page_id,id", "u:object_key"],
  wiki_card_default: ["p:workspace_id,project_id,kind"],
  wiki_collaboration: ["p:workspace_id,project_id,page_id", "u:generation"],
  wiki_collaboration_retained: ["p:workspace_id,project_id,page_id,generation"],
  wiki_comment: ["p:workspace_id,project_id,page_id,thread_id,id"],
  wiki_document_link: ["p:workspace_id,project_id,page_id,id"],
  wiki_object_cleanup: ["p:object_key"],
  wiki_page: ["p:workspace_id,project_id,id"],
  wiki_page_tag: ["p:workspace_id,project_id,page_id,tag_id", "u:workspace_id,project_id,page_id,position"],
  wiki_page_task: ["p:workspace_id,project_id,page_id,task_id"],
  wiki_project_transfer: ["p:ticket_hash", "u:project_id,from_workspace_id WHERE (accepted_at IS NULL)"],
  wiki_revision: ["p:workspace_id,project_id,page_id,revision"],
  wiki_revision_material: ["p:workspace_id,project_id,page_id,revision"],
  wiki_suggestion: ["p:workspace_id,project_id,page_id,id"],
  wiki_tag: ["p:workspace_id,project_id,id", "u:workspace_id,project_id,name_key"],
  wiki_task_occurrence: ["p:workspace_id,project_id,page_id,task_id"],
  wiki_task_projection: ["p:workspace_id,project_id,page_id"],
  wiki_thread: ["p:workspace_id,project_id,page_id,id"],
};

export function checkInstallSchema(rows) {
  const requiredTriggers = { wiki_page: "wiki_task_projection_changed", wiki_asset: "wiki_queue_deleted_asset" };
  for (const [name, columns] of Object.entries(requiredColumns)) {
    const row = rows.find((item) => item.name === name);
    const kind = requiredViews.includes(name) ? "v" : "r";
    if (
      row?.kind !== kind ||
      row.columns.join(",") !== columns ||
      requiredKeys[name]?.some((key) => !row.keys.includes(key)) ||
      (requiredTriggers[name] && !row.triggers.includes(requiredTriggers[name]))
    )
      throw new Error("Database requires a maintenance review");
  }
}

export async function inspectInstallSchema(client) {
  const { rows } = await client.query(
    `
    SELECT c.relname AS name, c.relkind AS kind,
      ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid
        AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
      ARRAY(SELECT CASE WHEN i.indisprimary THEN 'p:' ELSE 'u:' END ||
        (SELECT string_agg(a.attname, ',' ORDER BY k.ordinality)
          FROM unnest(i.indkey) WITH ORDINALITY AS k(num,ordinality)
          JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.num
          WHERE k.ordinality<=i.indnkeyatts) ||
        COALESCE(' WHERE ' || pg_get_expr(i.indpred, c.oid),'')
        FROM pg_index i WHERE i.indrelid=c.oid AND i.indisunique AND i.indisvalid
          AND i.indisready AND i.indimmediate AND i.indexprs IS NULL) AS keys,
      ARRAY(SELECT t.tgname::text FROM pg_trigger t WHERE t.tgrelid=c.oid
        AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal) AS triggers
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1::text[])`,
    [Object.keys(requiredColumns)],
  );
  checkInstallSchema(rows);
}
