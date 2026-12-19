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
  }
}
