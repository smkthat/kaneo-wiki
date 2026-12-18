import { definePlugin } from "@kaneo/plugin-sdk";
import { z } from "zod";

export default definePlugin(import.meta.url, {
  options: z.object({
    databaseUrl: z
      .string()
      .regex(/^postgres(?:ql)?:\/\//)
      .optional(),
    storage: z
      .object({
        endpoint: z.url({ protocol: /^https?$/ }).optional(),
        publicEndpoint: z.url({ protocol: /^https?$/ }).optional(),
        region: z.string().min(1),
        bucket: z.string().min(1),
        accessKeyId: z.string().min(1),
        secretAccessKey: z.string().min(1),
        prefix: z
          .string()
          .regex(/^[a-zA-Z0-9._/-]+$/)
          .default("wiki"),
        forcePathStyle: z.boolean().default(true),
      })
      .optional(),
  }),
});
