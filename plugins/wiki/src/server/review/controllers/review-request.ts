import type { PluginEnv } from "@kaneo/plugin-sdk/server";
import type { Context } from "hono";
import type { ReviewSession } from "../session.js";

export type ReviewRequest = Context<PluginEnv>;
export type RunReview = <T>(c: ReviewRequest, fn: (session: ReviewSession) => Promise<T>) => Promise<T>;
