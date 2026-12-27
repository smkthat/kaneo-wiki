import { defineServer } from "@kaneo/plugin-sdk/server";
import wiki from "./index.js";
import { registerWikiEvents } from "./server/events.js";
import { registerWikiRoutes } from "./server/routes/wiki.js";
import { runCleanup } from "./server/storage/assets.js";
import { registerStorageRoutes } from "./server/storage/routes.js";
import { createPoolProvider } from "./server/store/db.js";

export { backfillDocumentTargets } from "./server/store/document-links.js";
export { splitWikiSource } from "./domain/source-body.js";
export { indexImportedPage } from "./server/store/tags.js";
export {
  runMarkdownMaintenance,
  previewMarkdownMaintenance,
  migrateMarkdownPage,
} from "./server/maintenance/markdown-maintenance.js";
export { rebuildTaskProjection } from "./server/store/task-projection.js";
export { generateWikiOpenApi } from "./server/openapi.js";
export { createPoolProvider, registerWikiEvents, registerWikiRoutes };

export default defineServer(wiki, {
  setup(kaneo) {
    const getPool = createPoolProvider(kaneo.options?.databaseUrl);
    registerWikiRoutes(kaneo, getPool);
    const objects = registerStorageRoutes(kaneo, getPool, kaneo.options?.storage);
    if (objects && kaneo.options?.databaseUrl) {
      kaneo.schedule("cleanup-objects", "*/5 * * * *", async () => {
        try {
          await runCleanup(getPool(), objects, kaneo.log);
        } catch {
          // Queue errors may contain storage keys, SQL or connection details.
          kaneo.log.error("Wiki object cleanup could not reach its queue");
        }
      });
    }
    if (kaneo.options?.databaseUrl) registerWikiEvents(kaneo, getPool);
  },
});
