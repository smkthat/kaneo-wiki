/** Validate review requests and responses, keeping coordinate provenance server-authored. */
import { z } from "zod";
import { MAX_CONTENT_LENGTH } from "../../contracts.js";

const revision = z.int().positive().max(2147483647);
const text = z.string().refine((value) => !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value));
const message = text.trim().min(1).max(4000);
const id = z.uuid();
export const reviewId = z.object({ id });
export const reviewChanges = z.object({
  revision,
  threads: z.string(),
  suggestions: z.string(),
});
export const reviewAnchor = z.strictObject({
  format: z.literal("body-v1").optional(),
  revision,
  from: z.int().nonnegative(),
  to: z.int().positive(),
  quote: text.max(512).default(""),
});
export const commentInput = z.strictObject({ body: message });
export const threadInput = commentInput.extend({
  anchor: reviewAnchor.nullish(),
  suggestionId: id.nullish(),
});
export const resolveInput = z.strictObject({ resolved: z.boolean() });
const groupId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const suggestionInput = z.strictObject({
  baseRevision: revision,
  content: text.refine((value) => Array.from(value).length <= MAX_CONTENT_LENGTH),
  note: text.trim().max(4000).default(""),
  groupId: groupId.nullish(),
});
export const batchInput = suggestionInput.omit({ content: true }).extend({
  contents: z
    .array(suggestionInput.shape.content)
    .min(1)
    .max(20)
    .refine((values) => new Set(values).size === values.length),
  groupId,
});
export const decisionInput = z.strictObject({
  expectedRevision: revision,
  ids: z
    .array(id)
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length),
  decision: z.enum(["accept", "reject"]),
});
const authored = reviewId.extend({
  authorId: z.string(),
  createdAt: z.iso.datetime(),
});
const comment = authored.extend({
  body: z.string(),
  updatedAt: z.iso.datetime(),
});
export const thread = authored.extend({
  resolvedAt: z.iso.datetime().nullable(),
  resolvedBy: z.string().nullable(),
  anchor: reviewAnchor.nullable(),
  mappedAnchor: reviewAnchor.nullable(),
  anchorStatus: z.literal("ambiguous").optional(),
  suggestionId: id.nullable(),
  comments: z.array(comment),
});
export const suggestion = authored.extend({
  baseRevision: revision,
  baseContent: z.string(),
  baseOriginalContent: z.string().optional(),
  originalContent: z.string().optional(),
  content: z.string(),
  note: z.string(),
  groupId: z.string().nullable(),
  status: z.enum(["pending", "accepted", "rejected"]),
  decidedBy: z.string().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  decisionRevision: revision.nullable(),
});

export type ReviewAnchor = z.infer<typeof reviewAnchor>;
export type ReviewChanges = z.infer<typeof reviewChanges>;
export type ReviewComment = z.infer<typeof comment>;
export type ReviewThread = z.infer<typeof thread>;
export type ReviewSuggestion = z.infer<typeof suggestion>;
export type NewThread = z.infer<typeof threadInput>;
export type NewSuggestion = z.infer<typeof suggestionInput>;
export type NewBatch = z.infer<typeof batchInput>;
export type ReviewDecision = z.infer<typeof decisionInput>;
