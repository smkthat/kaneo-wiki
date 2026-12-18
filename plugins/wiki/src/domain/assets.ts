import { z } from "zod";
import { identifier } from "./input.js";

export const maxUploadBytes = 5 * 1024 * 1024;
export const maxBase64Length = Math.ceil(maxUploadBytes / 3) * 4;
export const uploadInput = z.strictObject({
  filename: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine(
      (name) =>
        name !== "." &&
        name !== ".." &&
        !/[\\/]/.test(name) &&
        Array.from(name).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127),
    ),
  mimeType: z
    .string()
    .max(200)
    .regex(/^[\w.+-]+\/[\w.+-]+$/),
  base64: z.string().max(maxBase64Length),
});
export const downloadQuery = z.strictObject({
  revision: z.coerce.number().int().positive().max(2147483647).optional(),
});
export const exportInput = z
  .strictObject({
    pageId: identifier.optional(),
    mode: z
      .enum(["page", "attachments"])
      .default("page")
      .describe("Attachments mode requires pageId and exports only files attached to that page"),
  })
  .refine((value) => value.mode !== "attachments" || Boolean(value.pageId));
export const assetSchema = z.object({
  id: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.int().nonnegative(),
});
export type Asset = z.infer<typeof assetSchema>;
export type StoredAsset = Asset & { objectKey: string; pageId: string };

export function assetPath(projectId: string, pageId: string, id: string) {
  return `/api/plugins/wiki/projects/${encodeURIComponent(projectId)}/pages/${encodeURIComponent(pageId)}/assets/${encodeURIComponent(id)}/download`;
}
