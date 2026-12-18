import { z } from "zod";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH } from "../contracts.js";

export const identifier = z
  .string()
  .min(1)
  .max(256)
  .refine((s) => !s.includes("\0"));
export const parent = identifier.nullable();
const text = z.string().refine((s) => !s.includes("\0"));
const title = text.transform((s) => s.trim()).pipe(z.string().min(1));
export const documentInput = z.strictObject({ title, content: text });
export const tagColors = z
  .array(
    z.strictObject({
      id: identifier.optional(),
      name: z.string().trim().min(1),
      color: z.string().regex(/^#[\da-f]{6}$/i),
    }),
  )
  .max(32768)
  .refine((labels) => labels.filter((label) => !label.id).length <= 256)
  .describe("Include the selected directory ID for existing labels. At most 256 new colors without IDs are allowed.")
  .optional();
export type LabelValue = NonNullable<z.infer<typeof tagColors>>[number];
export const createInput = documentInput.extend({
  tagColors,
  parentId: parent.default(null),
});
export const updateInput = documentInput.extend({
  tagColors,
  expectedRevision: z.int().positive(),
});
export const moveInput = z.strictObject({
  parentId: parent,
  position: z.int().nonnegative(),
});
export const restoreInput = z.strictObject({ parentId: parent.optional() });
export const restoreRevisionInput = z.strictObject({
  deletedTags: z.enum(["omit", "recreate"]).optional(),
  expectedRevision: z.int().positive(),
});
export const historyQuery = z.strictObject({
  before: z.coerce.number().int().positive().max(2147483647).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function withinLimits(doc: { title: string; content: string }) {
  return Array.from(doc.title).length <= MAX_TITLE_LENGTH && Array.from(doc.content).length <= MAX_CONTENT_LENGTH;
}
