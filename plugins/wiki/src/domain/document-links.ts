import { z } from "zod";

import { isDocumentUrl } from "./document-url.js";

export { MAX_DOCUMENT_LINKS } from "./document-url.js";
export const documentLinkInput = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((value) => !Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)),
  url: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine(isDocumentUrl)
    .describe("HTTP(S) URL without credentials, or an internal path starting with a single slash"),
});
export const documentLinkSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  target: z
    .object({
      projectId: z.string(),
      pageId: z.string(),
      updatedAt: z.iso.datetime(),
      labels: z.array(z.object({ id: z.string(), name: z.string(), color: z.string() })),
    })
    .optional(),
});
export function relatedDocumentsMarkdown(links: { title: string; url: string }[]) {
  if (!links.length) return "";
  const rows = links.map((link) => {
    const title = link.title.replace(/[\\[\]]/g, "\\$&");
    const url = link.url.replace(/[<>]/g, (char) => encodeURIComponent(char));
    return `- [${title}](<${url}>)`;
  });
  return `\n\n## Related documents\n\n${rows.join("\n")}\n`;
}
