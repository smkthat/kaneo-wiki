import { tagGuards } from "./tags.js";
import type { PluginEnv } from "@kaneo/plugin-sdk/server";
import type { Context } from "hono";
import { z } from "zod";
import { batchInput, commentInput, decisionInput, resolveInput, suggestionInput, threadInput } from "../../review.js";
import type { GetPool } from "../store/db.js";
import {
  addComment,
  addThread,
  changeComment,
  decide,
  deleteThread,
  getReviewChanges,
  listSuggestions,
  listThreads,
  type ReviewSession,
  resolveThread,
  reviewSummary,
  suggest,
  withReview,
} from "../store/review.js";
import { boundedBody, controlBody } from "./body-limit.js";
import { inExpectedWorkspace, writeProject } from "./guards.js";
import { database, paging, param, parse, readBody, scopeOf, type WikiContext } from "./support.js";

export const threadQuery = paging.extend({
  limit: z.coerce.number().int().min(1).max(100).default(100),
});
export const suggestionQuery = paging.extend({
  limit: z.coerce.number().int().min(1).max(50).default(50),
});

export function registerReviewRoutes({ routes, guard }: WikiContext, getPool: GetPool, page: string) {
  const tagAuthority = tagGuards(guard);
  const allowed = inExpectedWorkspace(guard.project("projectId", writeProject));
  const smallBody = boundedBody(32 * 1024);
  const review = `${page}/review`;
  const threads = `${review}/threads`;
  const thread = `${threads}/:threadId`;
  const comments = `${thread}/comments`;
  const comment = `${comments}/:commentId`;
  const suggestions = `${review}/suggestions`;

  function run<T>(c: Context<PluginEnv>, fn: (session: ReviewSession) => Promise<T>) {
    return database(() =>
      withReview(
        getPool(),
        scopeOf(c),
        param(c, "pageId"),
        c.get("userId"),
        fn,
        c.req.method === "GET" || c.req.method === "HEAD" ? "snapshot" : "project",
      ),
    );
  }
  routes.get(`${review}/changes`, allowed, async (c) =>
    c.json(await database(() => getReviewChanges(getPool(), scopeOf(c), param(c, "pageId")))),
  );
  routes.get(`${review}/summary`, allowed, async (c) => c.json(await run(c, reviewSummary)));
  routes.get(threads, allowed, async (c) => {
    const options = parse(threadQuery, c.req.query());
    return c.json(await run(c, (s) => listThreads(s, options)));
  });
  routes.post(threads, smallBody, allowed, async (c) => {
    const input = await readBody(c, threadInput);
    return c.json(await run(c, (s) => addThread(s, input)), 201);
  });
  routes.patch(thread, controlBody, allowed, async (c) => {
    const { resolved } = await readBody(c, resolveInput);
    await run(c, (s) => resolveThread(s, param(c, "threadId"), resolved));
    return c.body(null, 204);
  });
  routes.delete(thread, controlBody, allowed, async (c) => {
    await run(c, (s) => deleteThread(s, param(c, "threadId")));
    return c.body(null, 204);
  });
  routes.post(comments, smallBody, allowed, async (c) => {
    const { body } = await readBody(c, commentInput);
    return c.json(await run(c, (s) => addComment(s, param(c, "threadId"), body)), 201);
  });
  routes.patch(comment, smallBody, allowed, async (c) => {
    const { body } = await readBody(c, commentInput);
    await run(c, (s) => changeComment(s, param(c, "threadId"), param(c, "commentId"), body));
    return c.body(null, 204);
  });
  routes.delete(comment, controlBody, allowed, async (c) => {
    await run(c, (s) => changeComment(s, param(c, "threadId"), param(c, "commentId")));
    return c.body(null, 204);
  });
  routes.get(suggestions, allowed, async (c) => {
    const options = parse(suggestionQuery, c.req.query());
    return c.json(await run(c, (s) => listSuggestions(s, options)));
  });
  routes.post(suggestions, boundedBody(2 * 1024 * 1024), allowed, async (c) => {
    const input = await readBody(c, suggestionInput);
    const [id] = await run(c, (s) => suggest(s, input));
    return c.json({ id }, 201);
  });
  routes.post(`${suggestions}/batch`, boundedBody(4 * 1024 * 1024), allowed, async (c) => {
    const input = await readBody(c, batchInput);
    const ids = await run(c, (s) => suggest(s, input));
    return c.json({ ids }, 201);
  });
  routes.post(`${review}/decisions`, smallBody, allowed, async (c) => {
    const input = await readBody(c, decisionInput);
    return c.json(await run(c, (s) => decide(s, input, tagAuthority(c))));
  });
}
