import { tagInput, editTagInput, confirmationInput } from "./routes/tags.js";
import { forwardQuery, reverseQuery, taskIdBatch, taskScopeQuery } from "./routes/task-relations.js";
import { z } from "zod";
import manifest from "../../package.json" with { type: "json" };
import { cardKinds, defaultCardView, maxCardFields } from "../card-preferences.js";
import { assetSchema, downloadQuery, exportInput, uploadInput } from "../domain/assets.js";
import { documentLinkInput, documentLinkSchema } from "../domain/document-links.js";
import {
  createInput,
  historyQuery,
  moveInput,
  restoreInput,
  restoreRevisionInput,
  updateInput,
} from "../domain/input.js";
import {
  batchInput,
  commentInput,
  decisionInput,
  resolveInput,
  reviewAnchor,
  reviewChanges,
  reviewId,
  suggestion,
  suggestionInput,
  thread,
  threadInput,
} from "../review.js";
import { peerSchema, syncInput, vectorSchema } from "./collaboration/protocol.js";
import { cardDefaultInput, cardKind } from "./routes/card-defaults.js";
import { suggestionQuery, threadQuery } from "./routes/review.js";
import { linkedTasksQuery, pageQuery, paging, workspaceQuery } from "./routes/support.js";
import { transferAcceptance, transferApproval, transferApprovalResult, transferSummary } from "./routes/transfer.js";

const summary = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  title: z.string(),
  position: z.int().nonnegative(),
  revision: z.int().positive(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
});
const page = summary.extend({
  content: z.string(),
  authorId: z.string().nullable(),
});
const revisions = z.array(
  z.object({
    revision: z.int().positive(),
    title: z.string(),
    content: z.string(),
    authorId: z.string().nullable(),
    createdAt: z.iso.datetime(),
    missingTags: z.boolean().optional(),
    restoredFrom: z.int().positive().nullable(),
    materials: z
      .object({
        assets: z.array(assetSchema),
        documents: z.array(documentLinkSchema),
        taskIds: z.array(z.string()),
        unavailableTasks: z.int().nonnegative(),
      })
      .nullable()
      .describe("Null for legacy text-only snapshots. Restoring those keeps the current materials."),
  }),
);
const project = "/projects/{projectId}";
const cardDefaults = `${project}/card-defaults`;
const orderedFields = cardKinds.flatMap((kind) => defaultCardView(kind, []).order).join("|");
const fieldId = z
  .string()
  .max(263)
  .regex(new RegExp(`^(${orderedFields}|done|custom:[A-Za-z0-9_-]{1,256})$`));
const orderedId = z
  .string()
  .max(263)
  .regex(new RegExp(`^(${orderedFields}|custom:[A-Za-z0-9_-]{1,256})$`));
const preferences = z
  .strictObject({
    visible: z.record(fieldId, z.boolean()).meta({ maxProperties: maxCardFields }).optional(),
    lines: z.literal([0, 2, 3]).optional().describe("Only 0 is valid for user cards."),
    order: z.array(orderedId).max(maxCardFields).meta({ uniqueItems: true }).optional(),
  })
  .describe("Use field IDs for this card kind. Send {} to reset this kind.");
const cardDefault = z.strictObject({
  version: z.int().positive().max(2147483647),
  preferences,
});
const pages = `${project}/pages`;
const document = `${pages}/{pageId}`;
const linked = `${project}/tasks/{taskId}/pages`;
const assetList = `${document}/assets`;
const review = `${document}/review`;
const threads = `${review}/threads`;
const threadPath = `${threads}/{threadId}`;
const comments = `${threadPath}/comments`;
const commentPath = `${comments}/{commentId}`;
const suggestions = `${review}/suggestions`;
const taskRows = z.array(z.object({ taskId: z.string() }));
type Operation = {
  path: string;
  method: string;
  id: string;
  result?: z.ZodType;
  request?: z.ZodType;
  query?: z.ZodObject;
  status?: number;
  optionalBody?: boolean;
};

const tags = project + "/tags";
const tag = tags + "/{tagId}";
const tagResult = tagInput.extend({
  id: z.string(),
  version: z.int().positive(),
});
const operations: Operation[] = [
  {
    path: tags + "/access",
    method: "get",
    id: "getWikiLabelAccess",
    query: workspaceQuery,
    result: z.object({
      create: z.boolean(),
      update: z.boolean(),
      remove: z.boolean(),
    }),
  },
  {
    path: tags,
    method: "get",
    id: "listWikiLabels",
    query: workspaceQuery,
    result: z.array(tagResult.extend({ count: z.int() })),
  },
  {
    path: tags,
    method: "post",
    id: "createWikiLabel",
    request: tagInput,
    result: tagResult,
    status: 201,
  },
  {
    path: tags + "/reconcile",
    method: "post",
    id: "reconcileWikiLabels",
    request: z.strictObject({}),
    status: 204,
  },
  {
    path: tag + "/impact",
    method: "get",
    id: "previewWikiLabelChange",
    query: workspaceQuery,
    result: confirmationInput.extend({ count: z.int(), tag: tagResult }),
  },
  {
    path: tag,
    method: "put",
    id: "updateWikiLabel",
    request: editTagInput,
    status: 204,
  },
  {
    path: tag + "/remove",
    method: "post",
    id: "removeWikiLabel",
    request: confirmationInput,
    status: 204,
  },
  {
    path: `${project}/transfer/approve`,
    method: "post",
    id: "approveWikiTransfer",
    result: transferApprovalResult,
    request: transferApproval,
  },
  {
    path: `${project}/transfer/accept`,
    method: "post",
    id: "acceptWikiTransfer",
    result: transferSummary,
    request: transferAcceptance,
  },
  {
    path: `${review}/changes`,
    method: "get",
    id: "getWikiReviewChanges",
    result: reviewChanges,
  },
  {
    path: `${review}/summary`,
    method: "get",
    id: "getWikiReviewSummary",
    result: z.object({
      revision: z.int().positive(),
      pending: z.int().nonnegative(),
      anchors: z.array(
        reviewId.extend({
          mappedAnchor: reviewAnchor.extend({ quote: z.literal("") }),
        }),
      ),
    }),
  },
  {
    path: threads,
    method: "get",
    id: "listWikiThreads",
    query: threadQuery,
    result: z.array(thread),
  },
  {
    path: threads,
    method: "post",
    id: "createWikiThread",
    request: threadInput,
    result: reviewId,
    status: 201,
  },
  {
    path: threadPath,
    method: "patch",
    id: "resolveWikiThread",
    request: resolveInput,
    status: 204,
  },
  { path: threadPath, method: "delete", id: "deleteWikiThread", status: 204 },
  {
    path: comments,
    method: "post",
    id: "replyToWikiThread",
    request: commentInput,
    result: reviewId,
    status: 201,
  },
  {
    path: commentPath,
    method: "patch",
    id: "editWikiComment",
    request: commentInput,
    status: 204,
  },
  { path: commentPath, method: "delete", id: "deleteWikiComment", status: 204 },
  {
    path: suggestions,
    method: "get",
    id: "listWikiSuggestions",
    query: suggestionQuery,
    result: z.array(suggestion),
  },
  {
    path: suggestions,
    method: "post",
    id: "createWikiSuggestion",
    request: suggestionInput,
    result: reviewId,
    status: 201,
  },
  {
    path: `${suggestions}/batch`,
    method: "post",
    id: "createWikiSuggestions",
    request: batchInput,
    result: z.object({ ids: z.array(reviewId.shape.id) }),
    status: 201,
  },
  {
    path: `${review}/decisions`,
    method: "post",
    id: "decideWikiSuggestions",
    request: decisionInput,
    result: page,
  },
  {
    path: `${document}/sync/open`,
    method: "post",
    id: "openWikiCollaboration",
    request: z.strictObject({}),
    result: z.object({
      generation: z.uuid(),
      vector: vectorSchema,
      update: z.string(),
      page,
    }),
  },
  {
    path: `${document}/sync`,
    method: "post",
    id: "syncWikiCollaboration",
    request: syncInput,
    result: z.object({
      generation: z.uuid(),
      vector: vectorSchema,
      update: z.string().optional(),
      page: page.optional(),
      peers: z.array(peerSchema),
    }),
  },
  {
    path: `${document}/documents`,
    method: "get",
    id: "listWikiDocumentLinks",
    query: workspaceQuery,
    result: z.array(documentLinkSchema),
  },
  {
    path: `${document}/documents`,
    method: "post",
    id: "addWikiDocumentLink",
    request: documentLinkInput,
    result: documentLinkSchema,
    status: 201,
  },
  {
    path: `${document}/documents/{linkId}`,
    method: "delete",
    id: "removeWikiDocumentLink",
    status: 204,
  },
  {
    path: assetList,
    method: "get",
    id: "listWikiAssets",
    query: paging,
    result: z.array(assetSchema),
  },
  {
    path: assetList,
    method: "post",
    id: "uploadWikiAsset",
    request: uploadInput,
    result: assetSchema,
    status: 201,
  },
  {
    path: `${assetList}/{assetId}`,
    method: "delete",
    id: "unlinkWikiAsset",
    status: 204,
  },
  {
    path: `${assetList}/{assetId}/download`,
    method: "get",
    id: "downloadWikiAsset",
    query: downloadQuery,
    result: z.object({ url: z.url() }),
  },
  {
    path: `${project}/exports`,
    method: "post",
    id: "exportWikiPages",
    request: exportInput,
    optionalBody: true,
    result: z.object({ url: z.url(), skipped: z.array(z.string()) }),
  },
  {
    path: `${project}/access`,
    method: "get",
    id: "getWikiProjectAccess",
    query: workspaceQuery,
    result: z.object({ canWrite: z.boolean(), canRestore: z.boolean() }),
  },
  {
    path: cardDefaults,
    method: "get",
    id: "listWikiCardDefaults",
    result: z.partialRecord(cardKind, cardDefault),
  },
  {
    path: `${cardDefaults}/{kind}`,
    method: "put",
    id: "saveWikiCardDefault",
    request: cardDefaultInput.extend({ preferences }),
    result: cardDefault,
  },
  {
    path: pages,
    method: "get",
    id: "listWikiPages",
    query: pageQuery,
    result: z.array(summary),
  },
  {
    path: pages,
    method: "post",
    id: "createWikiPage",
    request: createInput,
    result: page,
    status: 201,
  },
  {
    path: `${project}/trash`,
    method: "get",
    id: "listWikiTrash",
    query: paging,
    result: z.array(summary),
  },
  {
    path: document,
    method: "get",
    id: "getWikiPage",
    query: workspaceQuery,
    result: page,
  },
  {
    path: document,
    method: "patch",
    id: "saveWikiPage",
    request: updateInput,
    result: page,
  },
  {
    path: `${document}/move`,
    method: "post",
    id: "moveWikiPage",
    request: moveInput,
    result: page,
  },
  {
    path: `${document}/trash`,
    method: "post",
    id: "trashWikiPage",
    result: page,
  },
  {
    path: `${document}/restore`,
    method: "post",
    id: "restoreWikiPage",
    request: restoreInput,
    optionalBody: true,
    result: page,
  },
  {
    path: `${document}/revisions`,
    method: "get",
    id: "listWikiRevisions",
    query: historyQuery,
    result: revisions,
  },
  {
    path: `${document}/revisions/{revision}/restore`,
    method: "post",
    id: "restoreWikiRevision",
    request: restoreRevisionInput,
    result: page,
  },
  {
    path: `${document}/tasks`,
    method: "get",
    id: "listWikiPageTasks",
    query: linkedTasksQuery,
    result: z.union([taskRows, z.object({ items: taskRows, nextOffset: z.int().nullable() })]),
  },
  {
    path: `${document}/related-tasks`,
    method: "get",
    id: "listRelatedWikiTasks",
    query: forwardQuery,
    result: z.object({
      items: z.array(
        z.object({
          taskId: z.string(),
          manual: z.boolean(),
          count: z.int().nonnegative(),
        }),
      ),
      nextOffset: z.int().nullable(),
    }),
  },
  {
    path: `${document}/readable-task-ids`,
    method: "post",
    id: "readableWikiTasks",
    query: taskScopeQuery,
    request: taskIdBatch,
    result: z.array(z.string()),
  },
  {
    path: `${project}/tasks/{taskId}/related-pages`,
    method: "get",
    id: "listRelatedWikiPages",
    query: reverseQuery,
    result: z.object({
      items: z.array(summary.extend({ manual: z.boolean(), count: z.int().nonnegative() })),
      next: z.object({ title: z.string(), id: z.string() }).nullable(),
    }),
  },

  {
    path: linked,
    method: "get",
    id: "listTaskWikiPages",
    query: paging,
    result: z.array(summary),
  },
  {
    path: `${linked}/{pageId}`,
    method: "put",
    id: "linkWikiTask",
    status: 204,
  },
  {
    path: `${linked}/{pageId}`,
    method: "delete",
    id: "unlinkWikiTask",
    status: 204,
  },
];

function jsonSchema(schema: z.ZodType) {
  const { $schema: _, ...result } = z.toJSONSchema(schema, { io: "input" });
  return result;
}
const json = (schema: z.ZodType) => ({
  "application/json": { schema: jsonSchema(schema) },
});

export function generateWikiOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of operations) {
    const parameters: unknown[] = Array.from(op.path.matchAll(/\{(\w+)\}/g), ([, name]) => ({
      in: "path",
      name,
      required: true,
      schema:
        name === "revision"
          ? { type: "integer", minimum: 1 }
          : name === "kind"
            ? jsonSchema(cardKind)
            : { type: "string" },
    }));
    if (op.query) {
      const { properties: fields = {}, required = [] } = jsonSchema(op.query);
      parameters.push(
        ...Object.entries(fields).map(([name, schema]) => ({
          in: "query",
          name,
          required: required.includes(name),
          schema,
        })),
      );
    }
    const responses: Record<string, unknown> = {
      [op.status ?? 200]: {
        description: "Success",
        ...(op.result && { content: json(op.result) }),
      },
      "400": { description: "Invalid request" },
      "401": { description: "Authentication required" },
      "403": { description: "Insufficient permissions" },
      "404": {
        description: "Resource unavailable in this project or plugin disabled",
      },
      "503": { description: "Wiki database or host unavailable" },
    };
    if (op.method !== "get") {
      if (!op.query?.shape.expectedWorkspaceId)
        parameters.push({
          in: "query",
          name: "expectedWorkspaceId",
          required: false,
          schema: { type: "string", minLength: 1 },
          description: "Workspace in which the operation started. A moved project returns 404.",
        });
      responses["408"] = { description: "Request body timed out" };
      responses["409"] = { description: "Revision or tree conflict" };
      responses["413"] = { description: "Request body exceeds the byte limit" };
    }
    if (op.id === "saveWikiCardDefault") responses["409"] = { description: "wiki_card_default_conflict" };
    if (op.id === "saveWikiPage" || op.id === "createWikiPage")
      responses["409"] = {
        description:
          "Revision or tree conflict, or wiki_label_selection_changed. Refresh the directory and reselect the changed label.",
      };
    if (op.id === "openWikiCollaboration")
      responses["422"] = {
        description: "This page requires Markdown source editing.",
      };
    if (op.id === "syncWikiCollaboration")
      responses["409"] = {
        description:
          "wiki_generation_conflict, wiki_title_conflict, wiki_label_conflict or wiki_label_selection_changed. For a label conflict, sync without labels to read the saved set. For a changed selection, refresh the directory and reselect the label.",
      };
    paths[op.path] ??= {};
    paths[op.path][op.method] = {
      operationId: op.id,
      parameters,
      responses,
      ...(op.request && {
        requestBody: { required: !op.optionalBody, content: json(op.request) },
      }),
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Kaneo Wiki", version: manifest.version },
    servers: [{ url: "/api/plugins/wiki" }],
    paths,
  };
}
