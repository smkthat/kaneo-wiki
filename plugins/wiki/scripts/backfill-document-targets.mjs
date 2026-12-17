import pg from "pg";
import { backfillDocumentTargets } from "../src/server/store/document-links.ts";

const [workspaceId, projectId, mode] = process.argv.slice(2);
if (!workspaceId || !projectId || (mode !== undefined && mode !== "--apply")) {
	throw new Error(
		"Specify workspace ID and project ID; use --apply to persist verified references",
	);
}
const connectionString = process.env.WIKI_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL)
	throw new Error("Specify a dedicated Wiki database");
const origins = [
	process.env.KANEO_CLIENT_URL,
	process.env.KANEO_API_URL,
].filter(Boolean);
const pool = new pg.Pool({ connectionString });
try {
	const {
		rows: [shared],
	} = await pool.query("SELECT to_regclass('public.workspace') AS kaneo");
	if (shared.kaneo)
		throw new Error("Backfill requires a dedicated Wiki database");

	console.log(
		JSON.stringify(
			await backfillDocumentTargets(
				pool,
				{ workspaceId, projectId },
				origins,
				mode === "--apply",
			),
		),
	);
} catch {
	console.error(
		"Document target backfill failed; verify the dedicated Wiki database, migration and build",
	);
	process.exitCode = 1;
} finally {
	await pool.end();
}
