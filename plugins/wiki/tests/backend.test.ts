import { describe } from "vitest";
import { createDatabaseFixture } from "./integration/database.js";
import { registerApiContractTests } from "./integration/api-contracts.js";
import { registerRequestLimitTests } from "./integration/request-limits.js";
import { registerPermissionTests } from "./integration/permissions.js";
import { registerDocumentTargetTests } from "./integration/documents/targets.js";
import { registerLegacyTitleAndLabelAutosaveTests } from "./integration/labels/legacy-and-autosave.js";
import { registerParagraphReviewTests } from "./integration/review/paragraphs.js";
import { registerLabelAssignmentTests } from "./integration/labels/assignments.js";
import { registerTaskCursorAndMoveTests } from "./integration/tasks/cursors-and-moves.js";
import { registerLabelLifecycleTests } from "./integration/labels/lifecycle.js";
import { registerLabelMergeTests } from "./integration/labels/merges.js";
import { registerMixedProposalTests } from "./integration/review/mixed-proposals.js";
import { registerLabelConflictTests } from "./integration/labels/conflicts.js";
import { registerCardDefaultTests } from "./integration/card-defaults.js";
import { registerCollaborationTests } from "./integration/collaboration.js";
import { registerReviewThreadTests } from "./integration/review/threads.js";
import { registerReviewDecisionTests } from "./integration/review/decisions.js";
import { registerLegacyHistoryTests } from "./integration/history/legacy.js";
import { registerMaterialHistoryTests } from "./integration/history/materials.js";
import { registerTaskProjectionTests } from "./integration/tasks/projection.js";
import { registerTaskRelationTests } from "./integration/tasks/relations.js";
import { registerDocumentLinkTests } from "./integration/documents/links.js";
import { registerStorageTests } from "./integration/storage.js";
import { registerPageTests } from "./integration/pages.js";

registerApiContractTests();
registerRequestLimitTests();
registerPermissionTests();

// Explicit test-only DSN. The suite creates and drops its own randomized schema.
const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("PostgreSQL Wiki API", () => {
  // Keep the shared host state, schema and object prefix in one ordered suite.
  const db = createDatabaseFixture(dsn);
  registerDocumentTargetTests(db);
  registerLegacyTitleAndLabelAutosaveTests(db);
  registerParagraphReviewTests(db);
  registerLabelAssignmentTests(db);
  registerTaskCursorAndMoveTests(db);
  registerLabelLifecycleTests(db);
  registerLabelMergeTests(db);
  registerMixedProposalTests(db);
  registerLabelConflictTests(db);
  registerCardDefaultTests(db);
  registerCollaborationTests(db);
  registerReviewThreadTests(db);
  registerReviewDecisionTests(db);
  registerLegacyHistoryTests(db);
  registerMaterialHistoryTests(db);
  registerTaskProjectionTests(db);
  registerTaskRelationTests(db);
  registerDocumentLinkTests(db);
  registerStorageTests(db);
  registerPageTests(db);
});
