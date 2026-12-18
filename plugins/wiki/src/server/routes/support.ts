import type { PluginEnv, ServerContext } from "@kaneo/plugin-sdk/server";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { identifier } from "../../domain/input.js";
import { invalid, unavailable } from "../store/db.js";

export type WikiContext = Pick<
  ServerContext<unknown, Record<string, never>>,
  "guard" | "routes" | "storage" | "on" | "log"
>;
export const paging = z.strictObject({
  limit: z.coerce.number().int().min(1).max(1000).default(1000),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
});
export const workspaceQuery = z.strictObject({
  expectedWorkspaceId: identifier.optional(),
});
export const pageQuery = paging.extend({
  ...workspaceQuery.shape,
  tags: z.string().max(4096).optional(),
  match: z.enum(["any", "all"]).default("any"),
  q: z.string().max(512).default(""),
});
export const linkedTasksQuery = paging.extend({
  cursor: z.literal("true").optional(),
});

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid("Invalid Wiki request");
  return parsed.data;
}

export async function readBody<T>(c: Context<PluginEnv>, schema: z.ZodType<T>, optional = false): Promise<T> {
  const raw = await c.req.text();
  if (optional && !raw) return parse(schema, {});
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw invalid("Invalid Wiki JSON");
  }
  return parse(schema, json);
}

export const param = (c: Context<PluginEnv>, name: string) => parse(identifier, c.req.param(name));
export function scopeOf(c: Context<PluginEnv>) {
  const workspaceId = c.get("workspaceId");
  if (!workspaceId || !c.get("userId")) throw new HTTPException(401);
  return { workspaceId, projectId: param(c, "projectId") };
}

export async function database<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (
      /^(08|53|57|58|28)/.test(code) ||
      ["3D000", "42P01", "42501", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "ECONNRESET", "EHOSTUNREACH"].includes(
        code,
      ) ||
      (error instanceof Error && /timeout|connection terminated/i.test(error.message))
    )
      throw unavailable();
    // SQL errors may contain database addresses, credentials or user content.
    throw new HTTPException(500, { message: "Wiki database operation failed" });
  }
}
