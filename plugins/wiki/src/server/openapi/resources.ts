import { z } from "zod";
import { cardKinds, defaultCardView, maxCardFields } from "../../card-preferences.js";
import { assetSchema } from "../../domain/assets.js";
import { documentLinkSchema } from "../../domain/document-links.js";

export const summary = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  title: z.string(),
  position: z.int().nonnegative(),
  revision: z.int().positive(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
});
export const page = summary.extend({
  content: z.string(),
  authorId: z.string().nullable(),
});
export const revisions = z.array(
  z.object({
    revision: z.int().positive(),
    title: z.string(),
    content: z.string(),
    authorId: z.string().nullable(),
    createdAt: z.iso.datetime(),
    missingTags: z.boolean().optional(),
    originalContent: z.string().optional(),
    convertedFrom: z.int().positive().optional(),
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
export const project = "/projects/{projectId}";
export const cardDefaults = `${project}/card-defaults`;
const orderedFields = cardKinds.flatMap((kind) => defaultCardView(kind, []).order).join("|");
const fieldId = z
  .string()
  .max(263)
  .regex(new RegExp(`^(${orderedFields}|done|custom:[A-Za-z0-9_-]{1,256})$`));
const orderedId = z
  .string()
  .max(263)
  .regex(new RegExp(`^(${orderedFields}|custom:[A-Za-z0-9_-]{1,256})$`));
export const preferences = z
  .strictObject({
    visible: z.record(fieldId, z.boolean()).meta({ maxProperties: maxCardFields }).optional(),
    lines: z.literal([0, 2, 3]).optional().describe("Only 0 is valid for user cards."),
    order: z.array(orderedId).max(maxCardFields).meta({ uniqueItems: true }).optional(),
  })
  .describe("Use field IDs for this card kind. Send {} to reset this kind.");
export const cardDefault = z.strictObject({
  version: z.int().positive().max(2147483647),
  preferences,
});
export const pages = `${project}/pages`;
export const document = `${pages}/{pageId}`;
export const linked = `${project}/tasks/{taskId}/pages`;
export const assetList = `${document}/assets`;
export const review = `${document}/review`;
export const threads = `${review}/threads`;
export const threadPath = `${threads}/{threadId}`;
export const comments = `${threadPath}/comments`;
export const commentPath = `${comments}/{commentId}`;
export const suggestions = `${review}/suggestions`;
export const taskRows = z.array(z.object({ taskId: z.string() }));
export type Operation = {
  path: string;
  method: string;
  id: string;
  result?: z.ZodType;
  request?: z.ZodType;
  query?: z.ZodObject;
  status?: number;
  optionalBody?: boolean;
};
