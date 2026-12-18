import { tagColors } from "../../domain/input.js";
import { z } from "zod";
import { MAX_TITLE_LENGTH } from "../../contracts.js";
import type { SyncInput } from "../../sync.js";

const clientId = z.int().min(0).max(0xffffffff);
const id = z.strictObject({ client: clientId, clock: z.int().nonnegative() });
const position = z
  .strictObject({
    type: id.nullish(),
    tname: z.literal("default").nullish(),
    item: id.nullish(),
    assoc: z.int().min(-1).max(1).optional(),
  })
  .refine((value) => value.item != null || value.type != null || value.tname != null);
const cursor = z.strictObject({ anchor: position, head: position }).nullable();
const presence = z.strictObject({ clientId, cursor });
const title = z
  .string()
  .min(1)
  .max(MAX_TITLE_LENGTH * 2)
  .refine((t) => !t.includes("\0"));
export const binary = z.string().min(4).max(1_500_000);
export const vectorSchema = z.string().min(4).max(64_000);
export const syncInput = z.strictObject({
  generation: z.uuid(),
  revision: z.int().positive(),
  vector: vectorSchema,
  update: binary.optional(),
  labels: z
    .strictObject({
      base: z.string().max(65600),
      names: z.array(z.string().max(512)).max(32768),
      colors: tagColors,
    })
    .optional(),
  title: z.strictObject({ expected: title, value: title.trim().min(1) }).optional(),
  presence: presence.extend({ leave: z.boolean().optional() }).optional(),
}) satisfies z.ZodType<SyncInput>;
export const peerSchema = presence.extend({
  userId: z.string(),
  color: z.string(),
});
